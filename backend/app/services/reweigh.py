"""Timbang ulang dan log susut (BR-19).

Invarian: ``weight = available + alokasi + shrinkage + offline``. ``susut = expected - actual``.
Dengan pesanan: alokasi dikurangi susut, ``actual_qty = actual_qty|qty - susut``,
``subtotal = ROUND_HALF_UP(actual_qty * harga)``, tanpa top-up. Tanpa pesanan: stok bebas
dikurangi. Lokasi timbang harus sama dengan lokasi batch.
Timbang ulang hanya sebelum muatan berangkat. Tanpa ``trip_stop_cargo_id``, baris muatan
pasangan batch-pesanan dicari sendiri dan berat aktualnya diperbarui.
``capacity_used_kg`` hanya berkurang untuk stok di cold storage (minimal 0).
"""

from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.domain.errors import DomainRuleError
from app.domain.pricing import round_half_up
from app.models import Batch, BatchWeightLog, Order, TripRecommendation, TripStop, TripStopCargo
from app.models.enums import (
    BatchLocation,
    BatchStatus,
    CargoAction,
    DeliveryStatus,
    RecommendationStatus,
    StopStatus,
)
from app.repositories import batch as batch_repo
from app.repositories import order as order_repo
from app.repositories import trip as trip_repo
from app.schemas.batch import ReweighIn, ReweighOut, WeightLogOut
from app.services import order_view, trip_progress
from app.services.batch import require_batch, views
from app.services.errors import NotFoundError
from app.services.locking import serialized
from app.services.planning import request_auto_plan
from app.services.stock import kg


def log_out(log: BatchWeightLog) -> WeightLogOut:
    columns = {name: getattr(log, name) for name in WeightLogOut.model_fields if name != "log_id"}
    return WeightLogOut(log_id=log.id, **columns)


def weight_logs(db: Session, batch_id: str) -> list[WeightLogOut]:
    require_batch(db, batch_id)
    return [log_out(log) for log in batch_repo.weight_logs(db, batch_id)]


def _links(db: Session, batch: Batch, data: ReweighIn) -> tuple[Order | None, TripStopCargo | None]:
    """Memeriksa keberadaan dan kecocokan pesanan, stop, dan muatan."""
    order = cargo = None
    if data.order_id is not None:
        order = order_repo.get(db, data.order_id)
        if order is None:
            raise NotFoundError(f"Pesanan {data.order_id} tidak ditemukan.")
    if data.trip_stop_id is not None and db.get(TripStop, data.trip_stop_id) is None:
        raise NotFoundError("Titik pemberhentian tidak ditemukan.")
    if data.trip_stop_cargo_id is not None:
        cargo = db.get(TripStopCargo, data.trip_stop_cargo_id)
        if cargo is None:
            raise NotFoundError("Muatan tidak ditemukan.")
        if (
            cargo.batch_id != batch.batch_id
            or cargo.order_id != data.order_id
            or (data.trip_stop_id is not None and cargo.trip_stop_id != data.trip_stop_id)
        ):
            raise DomainRuleError("Muatan tidak cocok dengan batch atau pesanan.")
    return order, cargo


def _planned_cargos(
    db: Session, batch_id: str, order_id: str | None
) -> list[tuple[TripRecommendation, TripStopCargo]]:
    """Baris ``LOAD`` pasangan batch-pesanan di draf, rencana aktif, atau muatan ditahan."""
    found = []
    for rec in trip_repo.list_all(db):
        if rec.status == RecommendationStatus.DITOLAK and not rec.holds_cargo:
            continue
        for stop in trip_repo.stops_of(db, rec.recommendation_id):
            found += [
                (rec, c)
                for c in trip_repo.cargos_of(db, stop.id)
                if c.action == CargoAction.LOAD
                and c.batch_id == batch_id
                and c.order_id == order_id
            ]
    return found


def _departed(db: Session, rec: TripRecommendation, cargo: TripStopCargo) -> bool:
    """Muatan pesanan: sudah dimuat. Muatan batch: sedang di perjalanan (belum dibongkar)."""
    if rec.status not in (RecommendationStatus.BERJALAN, RecommendationStatus.SELESAI):
        return False
    if cargo.trip_stop.status != StopStatus.SELESAI:
        return False
    if cargo.order_id:
        return True
    return rec.status == RecommendationStatus.BERJALAN and any(
        c.action == CargoAction.UNLOAD
        and c.batch_id == cargo.batch_id
        and c.order_id is None
        and stop.status != StopStatus.SELESAI
        for stop in trip_repo.stops_of(db, rec.recommendation_id)
        for c in trip_repo.cargos_of(db, stop.id)
    )


def _apply_to_order(
    db: Session, batch: Batch, order: Order, expected: Decimal, shrink: Decimal
) -> tuple[str, int | None]:
    """Mengurangi alokasi dan tagihan; mengembalikan peringatan dan item (bila hanya satu)."""
    if order.delivery_status == DeliveryStatus.DIBATALKAN:
        raise DomainRuleError("Pesanan sudah dibatalkan; berat tidak dapat diubah.")
    if order.delivery_status == DeliveryStatus.SELESAI:
        raise DomainRuleError("Pesanan sudah selesai; berat tidak dapat diubah.")
    pairs = [
        (item, row)
        for item in order_repo.items_of(db, order.order_id)
        for row in order_repo.allocations_of_item(db, item.id)
        if row.batch_id == batch.batch_id
    ]
    if sum((kg(row.qty_kg) for _, row in pairs), Decimal("0")) != expected:
        raise DomainRuleError("Berat tercatat tidak sama dengan alokasi pesanan saat ini.")
    left = shrink
    messages = []
    cut_items: list[int] = []
    for item, row in pairs:
        cut = min(left, kg(row.qty_kg))
        if cut <= 0:
            continue
        row.qty_kg = kg(row.qty_kg) - cut
        base = item.actual_qty_kg if item.actual_qty_kg is not None else item.qty_kg
        item.actual_qty_kg = kg(base) - cut
        item.subtotal = round_half_up(kg(item.actual_qty_kg) * item.price_per_kg)
        left -= cut
        cut_items.append(item.id)
        allocated = sum(
            (kg(r.qty_kg) for r in order_repo.allocations_of_item(db, item.id)), Decimal("0")
        )
        waiting = kg(item.actual_qty_kg) - allocated
        if waiting > 0:  # PRE_ORDER yang baru terisi sebagian
            messages.append(
                f"Pesanan {order.order_id}: susut {float(cut):g} kg. "
                f"{float(allocated):g} kg sudah teralokasi, {float(waiting):g} kg menunggu "
                f"backfill (dipesan {float(item.qty_kg):g} kg). Tagihan disesuaikan."
            )
        else:
            messages.append(
                f"Pesanan {order.order_id} menerima {float(item.actual_qty_kg)} kg dari "
                f"{float(item.qty_kg)} kg dipesan (susut {float(cut)} kg). Tagihan disesuaikan."
            )
    db.flush()
    order.total_amount = sum(i.subtotal for i in order_repo.items_of(db, order.order_id))
    order.updated_at = clock.now()
    return " ".join(messages), cut_items[0] if len(set(cut_items)) == 1 else None


@serialized
def reweigh(db: Session, batch_id: str, data: ReweighIn) -> ReweighOut:
    batch = require_batch(db, batch_id, for_update=True)
    expected, actual = kg(data.expected_kg), kg(data.actual_kg)
    if actual > expected:
        raise DomainRuleError("Berat aktual tidak boleh melebihi berat tercatat.")
    if actual == expected:
        raise DomainRuleError("Tidak ada selisih berat untuk dicatat.")
    trip_progress.settle(db)
    planned = _planned_cargos(db, batch_id, data.order_id)
    if any(_departed(db, rec, row) for rec, row in planned):
        raise DomainRuleError("Timbang ulang hanya bisa sebelum muatan berangkat.")
    # recorded_location hanya HUB/COLD_STORAGE, jadi batch di PEMBELI/ARMADA_EKSPOR ikut ditolak.
    if batch.current_location != BatchLocation(data.recorded_location):
        raise DomainRuleError("Lokasi timbang tidak sesuai dengan lokasi batch saat ini.")
    order, cargo = _links(db, batch, data)
    if cargo is not None and actual > kg(cargo.qty_kg):
        raise DomainRuleError("Berat aktual melebihi berat muatan.")
    if cargo is not None:
        # Satu muatan per pasangan batch-pesanan: berat tercatat = hasil timbang terakhir muatan.
        cargo_kg = cargo.actual_qty_kg if cargo.actual_qty_kg is not None else cargo.qty_kg
        if expected != kg(cargo_kg):
            raise DomainRuleError("Berat tercatat tidak sama dengan berat muatan.")
    if cargo is None:
        cargo = next(
            (
                row
                for rec, row in planned
                if rec.status != RecommendationStatus.SELESAI
                and kg(row.actual_qty_kg if row.actual_qty_kg is not None else row.qty_kg)
                == expected
            ),
            None,
        )
    shrink = expected - actual
    now = clock.now()
    warnings = []
    order_item_id = None
    if order is not None:
        message, order_item_id = _apply_to_order(db, batch, order, expected, shrink)
        warnings.append(message)
    else:
        if expected > kg(batch.available_kg):
            raise DomainRuleError("Berat tercatat melebihi stok bebas.")
        batch.available_kg = kg(batch.available_kg) - shrink
    db.flush()
    if batch.available_kg == 0 and not batch_repo.has_active_allocation(db, batch_id):
        batch.status = BatchStatus.HABIS_TERJUAL
    batch.total_shrinkage_kg = kg(batch.total_shrinkage_kg) + shrink
    batch.updated_at = now
    if batch.current_location == BatchLocation.COLD_STORAGE and batch.cold_storage:
        used = kg(batch.cold_storage.capacity_used_kg)
        batch.cold_storage.capacity_used_kg = max(used - shrink, Decimal("0.00"))
    if cargo is not None:
        cargo.actual_qty_kg = actual
    log = BatchWeightLog(
        batch_id=batch_id,
        order_id=data.order_id,
        order_item_id=order_item_id,
        trip_stop_id=cargo.trip_stop_id if cargo else data.trip_stop_id,
        trip_stop_cargo_id=cargo.id if cargo else None,
        recorded_location=data.recorded_location,
        expected_kg=expected,
        actual_kg=actual,
        shrinkage_kg=shrink,
        reason=data.reason,
        notes=data.notes,
        recorded_at=now,
    )
    db.add(log)
    request_auto_plan(db, "ALOKASI_BATCH")
    db.commit()
    return ReweighOut(
        log=log_out(log),
        batch=views(db, [batch])[0],
        order=order_view.to_out(db, order) if order else None,
        shortage_kg=shrink if order else Decimal("0.00"),
        warnings=warnings,
    )
