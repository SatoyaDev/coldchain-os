"""Memberangkatkan rencana yang sudah disetujui, mode ketat (BR-15).

``geser = sekarang - departure_time``; semua ETA dan jam kembali digeser sebesar itu. Stop hub
pertama langsung ``SELESAI``: muatan batch menjadi ``DALAM_PENGIRIMAN_*`` dan pesanan yang
dimuat di hub menjadi ``SEDANG_DIKIRIM``.
"""

from sqlalchemy.orm import Session

from app.core import clock
from app.domain.errors import DomainRuleError
from app.models.enums import CargoAction, DeliveryStatus, RecommendationStatus
from app.repositories import order as order_repo
from app.repositories import trip as trip_repo
from app.schemas.recommendation import RecommendationOut
from app.services import recommendation_view, trip_progress
from app.services.approval import require_plan
from app.services.locking import serialized


@serialized
def dispatch(db: Session, rec_id: str) -> RecommendationOut:
    rec = require_plan(db, rec_id)
    if rec.status != RecommendationStatus.DISETUJUI:
        raise DomainRuleError("Rencana belum disetujui.")
    running = trip_repo.list_all(db, status=RecommendationStatus.BERJALAN)
    if any(r.vehicle_id == rec.vehicle_id for r in running):
        raise DomainRuleError(f"Armada {rec.vehicle_id} masih dalam perjalanan lain.")
    stops = trip_repo.stops_of(db, rec_id)
    hub_orders = {
        c.order_id
        for c in trip_repo.cargos_of(db, stops[0].id)
        if c.action == CargoAction.LOAD and c.order_id
    }
    waiting = sorted(
        i
        for i in hub_orders
        if order_repo.get(db, i).delivery_status != DeliveryStatus.SIAP_DIKIRIM
    )
    if waiting:
        raise DomainRuleError(
            f"Masih ada pesanan muatan hub yang belum berstatus Siap Dikirim: {', '.join(waiting)}."
        )
    now = clock.now()
    shift = now - clock.to_wita(rec.departure_time)
    for stop in stops:
        stop.eta = clock.to_wita(stop.eta) + shift
    rec.estimated_return_time = clock.to_wita(rec.estimated_return_time) + shift
    rec.status = RecommendationStatus.BERJALAN
    rec.dispatched_at = rec.updated_at = now
    db.flush()
    trip_progress.settle(db)
    db.commit()
    return recommendation_view.to_out(db, rec)
