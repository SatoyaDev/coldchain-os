"""Keputusan rute pengelola (BR-03, BR-04, BR-24): semua atau tidak sama sekali.

Urutan cek: rute diizinkan untuk kematangan, batch masih bisa dialihkan, lalu kelayakan
dihitung ulang dengan jam dan suhu sekarang. ``routing_recommendation`` tersimpan tidak diubah.
"""

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_config
from app.domain.errors import DomainRuleError
from app.models import Batch, ColdStorage
from app.models.enums import (
    BatchLocation,
    BatchStatus,
    RoutingDecisionStatus,
    StorageRoute,
)
from app.repositories import batch as batch_repo
from app.repositories import master as master_repo
from app.schemas.batch import BatchOut, RoutingDecisionIn
from app.services import routing_recommendation
from app.services.backfill import backfill_preorders
from app.services.batch import require_batch, views
from app.services.errors import InputError, NotFoundError
from app.services.locking import serialized
from app.services.planning import request_auto_plan
from app.services.shelf_state import current_remaining, reprice
from app.services.weather import get_weather

_STATUS = {
    StorageRoute.LANGSUNG_JUAL: BatchStatus.TERSEDIA_DI_KATALOG,
    StorageRoute.COLD_STORAGE: BatchStatus.MENUNGGU_LOGISTIK,
    StorageRoute.EKSPOR: BatchStatus.DIALOKASIKAN_EKSPOR,
}


def _check(db: Session, batch: Batch, route: StorageRoute, cs: ColdStorage, ambient: float) -> None:
    if route not in load_domain_config().allocation.allowed_routes[batch.maturity_level]:
        raise DomainRuleError("Rute tidak diizinkan untuk tingkat kematangan ini.")
    if (
        batch.current_location != BatchLocation.HUB
        or batch.trip_recommendation_id is not None
        or batch.status == BatchStatus.HABIS_TERJUAL
        or batch_repo.has_active_allocation(db, batch.batch_id)
    ):
        raise DomainRuleError(
            "Batch tidak dapat dialihkan: masih ada pesanan aktif atau sudah masuk rencana."
        )
    booked = batch_repo.booked_for_cold_storage(db, batch.batch_id)
    result = routing_recommendation.compute(batch, cs, ambient, clock.now(), booked)
    option = next(o for o in result.options if o.route == route)
    if not option.feasible:
        raise DomainRuleError(f"Rute tidak aman: {option.blockers[0].rstrip('.')}.")


def _apply(batch: Batch, decision: RoutingDecisionIn) -> None:
    now = clock.now()
    route = decision.route
    remaining = current_remaining(batch)
    recommended = (batch.routing_recommendation or {}).get("recommended_route")
    batch.storage_route = route
    batch.status = _STATUS[route]
    batch.routing_decision_status = (
        RoutingDecisionStatus.DISETUJUI
        if recommended == route.value
        else RoutingDecisionStatus.DIUBAH
    )
    batch.routing_decision_reason = decision.reason
    batch.routing_decided_at = now
    label = routing_recommendation.ROUTE_LABELS[route]
    batch.routing_note = f"Diputuskan pengelola: {label}."
    batch.phase_1_estimated_remaining_hours = remaining
    batch.remaining_shelf_life_hours = None if route == StorageRoute.EKSPOR else remaining
    batch.updated_at = now
    reprice(batch)


@serialized
def decide(db: Session, decisions: list[RoutingDecisionIn]) -> list[BatchOut]:
    ids = [d.batch_id for d in decisions]
    if len(set(ids)) != len(ids):
        raise InputError("Satu batch hanya boleh punya satu keputusan.")
    cs = master_repo.cold_storage(db)
    if cs is None:
        raise NotFoundError("Data cold storage belum tersedia.")
    ambient = get_weather(clock.now()).temperature_c
    # Dikunci berurutan agar dua request silang tidak saling tunggu (deadlock PostgreSQL).
    locked = {i: require_batch(db, i, for_update=True) for i in sorted(ids)}
    batches = [locked[batch_id] for batch_id in ids]
    for batch, decision in zip(batches, decisions, strict=True):
        _check(db, batch, decision.route, cs, ambient)
    for batch, decision in zip(batches, decisions, strict=True):
        _apply(batch, decision)
    db.flush()
    if any(d.route == StorageRoute.LANGSUNG_JUAL for d in decisions):
        backfill_preorders(db)
    request_auto_plan(db, "ALOKASI_BATCH")
    db.commit()
    return views(db, batches)
