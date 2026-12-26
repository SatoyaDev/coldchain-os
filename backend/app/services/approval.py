"""Persetujuan rencana oleh pengelola (BR-05, BR-12, BR-13, BR-25).

Sebelum disetujui, rencana diperiksa ulang: jam berangkat belum lewat, isi muatan masih sama
dengan stok sekarang, armada bebas, muatan puncak <= kapasitas, dan sisa cold storage
(``total - terpakai - dipesan rencana lain``) >= kg yang akan dibongkar.

Batch hanya ditandai masuk rencana bila diangkut sebagai muatan batch, atau stoknya habis
terbawa di perjalanan ini. Batch yang hanya terpakai sebagian tetap bebas (stoknya tidak ikut).
"""

from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.domain.errors import DomainRuleError
from app.models import Batch, TripRecommendation
from app.models.enums import CargoAction, CargoType, RecommendationStatus, TripLeg
from app.repositories import batch as batch_repo
from app.repositories import master as master_repo
from app.repositories import order as order_repo
from app.repositories import trip as trip_repo
from app.schemas.recommendation import RecommendationOut
from app.services import planning, recommendation_view
from app.services.errors import NotFoundError
from app.services.locking import serialized
from app.services.stock import kg

_EDITABLE = (RecommendationStatus.MENUNGGU_PERSETUJUAN, RecommendationStatus.DIREVISI_AI)


def require_plan(db: Session, rec_id: str) -> TripRecommendation:
    rec = db.get(TripRecommendation, rec_id, with_for_update=True)
    if rec is None:
        raise NotFoundError(f"Rencana {rec_id} tidak ditemukan.")
    return rec


def _check(db: Session, rec: TripRecommendation) -> None:
    now = clock.now()
    redo = "Susun ulang rencana ini."
    if clock.to_wita(rec.departure_time) < now:
        raise DomainRuleError(f"Jam berangkat sudah lewat. {redo}")
    stored = planning.stored_cargo(db, rec)
    candidates = planning.candidates_now(db, now)
    for key, lots in stored.items():
        candidate = candidates.get(key)
        if candidate is None or candidate.job is None or planning.job_lots(candidate.job) != lots:
            raise DomainRuleError(f"Muatan {key[1]} sudah berubah. {redo}")
    vehicles = {v.vehicle_id: v for v in planning.available_vehicles(db, rec.trip_date)}
    if rec.vehicle_id not in vehicles:
        raise DomainRuleError(f"Armada {rec.vehicle_id} tidak tersedia pada tanggal itu. {redo}")
    if kg(rec.peak_load_kg) > vehicles[rec.vehicle_id].capacity_kg:
        raise DomainRuleError(f"Muatan melebihi kapasitas armada. {redo}")
    cs = master_repo.cold_storage(db)
    incoming = sum(
        (
            kg(c.qty_kg)
            for stop in trip_repo.stops_of(db, rec.recommendation_id)
            for c in trip_repo.cargos_of(db, stop.id)
            if c.action == CargoAction.LOAD and c.cargo_type == CargoType.KE_COLD_STORAGE
        ),
        Decimal("0"),
    )
    booked = planning.booked_cold_kg(db, trip_repo.list_all(db))
    free = kg(cs.capacity_total_kg) - kg(cs.capacity_used_kg) - booked
    if incoming > free:
        raise DomainRuleError(f"Kapasitas cold storage tidak cukup. {redo}")


def _taken_entirely(db: Session, batch: Batch, order_ids: set[str]) -> bool:
    """Stok bebas habis dan semua alokasi aktifnya ada di pesanan perjalanan ini."""
    if batch.available_kg > 0:
        return False
    return not batch_repo.has_active_allocation_outside(db, batch.batch_id, order_ids)


@serialized
def approve(db: Session, rec_id: str) -> RecommendationOut:
    rec = require_plan(db, rec_id)
    if rec.status == RecommendationStatus.DITOLAK:
        raise DomainRuleError("Rencana ini sudah ditolak.")
    if rec.status not in _EDITABLE:
        raise DomainRuleError("Rencana ini sudah disetujui.")
    _check(db, rec)
    now = clock.now()
    cargos = [
        c
        for stop in trip_repo.stops_of(db, rec_id)
        for c in trip_repo.cargos_of(db, stop.id)
        if c.action == CargoAction.LOAD
    ]
    order_ids = {c.order_id for c in cargos if c.order_id}
    for order_id in order_ids:
        order = order_repo.get(db, order_id)
        cold = any(
            c.cargo_type == CargoType.DARI_COLD_STORAGE_KE_PEMBELI
            for c in cargos
            if c.order_id == order_id
        )
        order.delivery_leg = TripLeg.RETURN if cold else TripLeg.OUTBOUND
        order.trip_recommendation_id = rec_id
        order.updated_at = now
    for cargo in cargos:
        batch = batch_repo.get(db, cargo.batch_id, for_update=True)
        if cargo.order_id is None or _taken_entirely(db, batch, order_ids):
            batch.trip_recommendation_id = rec_id
            batch.updated_at = now
    rec.status = RecommendationStatus.DISETUJUI
    rec.updated_at = now
    db.flush()
    planning.request_auto_plan(db, "MANUAL")
    db.commit()
    return recommendation_view.to_out(db, rec)
