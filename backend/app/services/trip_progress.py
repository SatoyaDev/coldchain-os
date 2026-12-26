"""Penyelesaian stop perjalanan ``BERJALAN`` (BR-13, BR-15, BR-16).

Stop selesai saat ``jam >= eta``; efeknya per muatan (kontrak §4.2):

* bongkar cold storage: batch masuk katalog, ``terpakai += kg``, fase 2 mulai, *backfill*;
* muat cold storage: ``terpakai -= kg``, pesanan ``SEDANG_DIKIRIM``;
* bongkar pembeli: ``arrived_at = eta`` (status pesanan tidak berubah);
* serah ekspor: batch ``DISERAHKAN_KE_ARMADA_EKSPOR``;
* hub terakhir: rencana ``SELESAI``.

Lokasi batch hanya berubah bila batch ikut seluruhnya (``trip_recommendation_id``).
"""

from datetime import datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.models import TripRecommendation, TripStop, TripStopCargo
from app.models.enums import (
    BatchLocation,
    BatchStatus,
    CargoAction,
    CargoType,
    DeliveryStatus,
    PredictionMethod,
    RecommendationStatus,
    StopStatus,
)
from app.repositories import batch as batch_repo
from app.repositories import master as master_repo
from app.repositories import order as order_repo
from app.repositories import trip as trip_repo
from app.services.backfill import backfill_preorders
from app.services.locking import serialized
from app.services.shelf_state import reprice
from app.services.stock import kg

_MOVING_STATUS = {
    CargoType.KE_COLD_STORAGE: BatchStatus.DALAM_PENGIRIMAN_KE_COLD_STORAGE,
    CargoType.KE_ARMADA_EKSPOR: BatchStatus.DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR,
}


def _weight(cargo: TripStopCargo) -> Decimal:
    return kg(cargo.actual_qty_kg if cargo.actual_qty_kg is not None else cargo.qty_kg)


def _load(db: Session, rec: TripRecommendation, cargo: TripStopCargo, at: datetime) -> None:
    batch = batch_repo.get(db, cargo.batch_id, for_update=True)
    if cargo.cargo_type == CargoType.DARI_COLD_STORAGE_KE_PEMBELI:
        cs = master_repo.cold_storage(db)
        cs.capacity_used_kg = max(kg(cs.capacity_used_kg) - _weight(cargo), Decimal("0.00"))
    if cargo.order_id:
        order = order_repo.get(db, cargo.order_id)
        if order.delivery_status != DeliveryStatus.SEDANG_DIKIRIM:
            order.delivery_status = DeliveryStatus.SEDANG_DIKIRIM
            order.dispatched_at = order.updated_at = at
    else:
        batch.status = _MOVING_STATUS[cargo.cargo_type]
    if batch.trip_recommendation_id == rec.recommendation_id:
        batch.current_location = BatchLocation.DALAM_PERJALANAN
        batch.updated_at = at


def _unload(db: Session, rec: TripRecommendation, cargo: TripStopCargo, at: datetime) -> bool:
    """Mengembalikan ``True`` bila ada stok baru di cold storage (perlu *backfill*)."""
    batch = batch_repo.get(db, cargo.batch_id, for_update=True)
    if cargo.cargo_type == CargoType.KE_COLD_STORAGE:
        cs = master_repo.cold_storage(db)
        cs.capacity_used_kg = kg(cs.capacity_used_kg) + _weight(cargo)
        batch.cold_storage = cs
        batch.current_location = BatchLocation.COLD_STORAGE
        batch.status = BatchStatus.TERSEDIA_DI_KATALOG
        batch.phase_2_hours_in_storage = 0.0
        batch.phase_2_prediction_method = PredictionMethod.Q10_FORMULA
        batch.updated_at = at
        reprice(batch)
        return True
    if cargo.cargo_type == CargoType.KE_ARMADA_EKSPOR:
        batch.current_location = BatchLocation.ARMADA_EKSPOR
        batch.status = BatchStatus.DISERAHKAN_KE_ARMADA_EKSPOR
        batch.updated_at = at
        return False
    order = order_repo.get(db, cargo.order_id)
    if order.arrived_at is None:
        order.arrived_at = order.updated_at = at
    if batch.trip_recommendation_id == rec.recommendation_id:
        batch.current_location = BatchLocation.PEMBELI
        batch.updated_at = at
    return False


def _finish_stop(db: Session, rec: TripRecommendation, stop: TripStop, last: bool) -> bool:
    at = clock.to_wita(stop.eta)
    cargos = trip_repo.cargos_of(db, stop.id)
    stored = False
    for cargo in cargos:
        if cargo.action == CargoAction.UNLOAD:
            stored = _unload(db, rec, cargo, at) or stored
    for cargo in cargos:
        if cargo.action == CargoAction.LOAD:
            _load(db, rec, cargo, at)
    stop.status = StopStatus.SELESAI
    if last:
        rec.status = RecommendationStatus.SELESAI
        rec.completed_at = rec.updated_at = at
    db.flush()
    return stored


def pending_etas(db: Session) -> list[datetime]:
    """ETA semua stop yang belum selesai pada rencana ``BERJALAN``."""
    return [
        clock.to_wita(stop.eta)
        for rec in trip_repo.list_all(db, status=RecommendationStatus.BERJALAN)
        for stop in trip_repo.stops_of(db, rec.recommendation_id)
        if stop.status == StopStatus.MENUNGGU
    ]


def settle(db: Session) -> bool:
    """Menyelesaikan semua stop yang jatuh tempo. Pemanggil yang ``commit``."""
    now = clock.now()
    due = []
    for rec in trip_repo.list_all(db, status=RecommendationStatus.BERJALAN):
        stops = trip_repo.stops_of(db, rec.recommendation_id)
        due += [
            (clock.to_wita(s.eta), s.stop_no, rec, s, s is stops[-1])
            for s in stops
            if s.status == StopStatus.MENUNGGU and clock.to_wita(s.eta) <= now
        ]
    stored = False
    for _, _, rec, stop, last in sorted(due, key=lambda d: (d[0], d[1])):
        stored = _finish_stop(db, rec, stop, last) or stored
    if stored:
        backfill_preorders(db)
    return bool(due)


@serialized
def settle_due(db: Session) -> None:
    """Evaluasi malas pada ``GET`` (kontrak §4.2)."""
    if settle(db):
        db.commit()
