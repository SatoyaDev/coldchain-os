"""Penolakan rencana dengan cadangan deterministik (BR-05, BR-12, BR-25).

Alasan dipetakan lewat kata kunci ke satu tindakan:

* biaya: armada lain yang lebih murah (bertermal didahulukan);
* jadwal: geser berangkat ``dispatch_preparation_minutes`` lebih awal, atau lebih lambat bila
  sudah paling awal atau alasannya menyebut "pagi";
* urutan: urutan pemberhentian peringkat berikutnya;
* kapasitas/kendaraan: armada berkapasitas lebih besar.

Revisi harus mengangkut semua muatan yang sama. Bila tidak ada alternatif atau alasan tidak
dikenali, rencana ``DITOLAK`` dan muatannya ditahan sampai "Susun Ulang".
"""

import re
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_config
from app.domain import routing
from app.domain.errors import DomainRuleError
from app.domain.pricing import format_rupiah
from app.models import TripRecommendation
from app.models.enums import RecommendationStatus
from app.repositories import trip as trip_repo
from app.schemas.recommendation import RecommendationOut
from app.services import planning, recommendation_view
from app.services.approval import require_plan
from app.services.locking import serialized

_EDITABLE = (RecommendationStatus.MENUNGGU_PERSETUJUAN, RecommendationStatus.DIREVISI_AI)
# Diperiksa berurutan: "jadwal berangkat" harus kena jadwal sebelum kata lain.
_KEYWORDS = (
    ("cost", ("biaya", "mahal", "ongkos")),
    ("schedule", ("jadwal", "jam", "berangkat", "pagi", "siang", "sore", "malam")),
    ("sequence", ("urutan", "pemberhentian", "rute")),
    ("vehicle", ("kapasitas", "kendaraan", "armada", "truk", "mobil")),
)


def _topic(reason: str) -> str | None:
    words = set(re.findall(r"\w+", reason.lower()))
    return next((topic for topic, keys in _KEYWORDS if words & set(keys)), None)


class _Draft:
    """Muatan rencana lama yang masih bisa diangkut beserta alat untuk menghitung ulang."""

    def __init__(self, db: Session, rec: TripRecommendation, now: datetime) -> None:
        self.db, self.rec, self.now = db, rec, now
        stored = planning.stored_cargo(db, rec)
        candidates = planning.candidates_now(db, now)
        self.members = {k: candidates[k] for k in stored if k in candidates}
        self.complete = len(self.members) == len(stored) and all(
            c.job and planning.job_lots(c.job) == stored[k] for k, c in self.members.items()
        )
        self.day = max(rec.trip_date, now.date())
        self.vehicles = {v.vehicle_id: v for v in planning.available_vehicles(db, self.day)}
        self.booked = planning.booked_cold_kg(db, trip_repo.list_all(db))

    def plan(self, vehicle_ids: list[str], **options):
        """(rencana, jejak) bila semua muatan terangkut dengan armada itu, selain itu ``None``."""
        vehicles = [self.vehicles[i] for i in vehicle_ids if i in self.vehicles]
        if not (self.complete and vehicles):
            return None
        plan, logs = planning.build_plan(
            self.db, self.day, self.members, self.now, self.booked, vehicles=vehicles, **options
        )
        return (plan, logs) if plan.stops and not plan.unassigned else None


def _cheaper(draft: _Draft, reason: str):
    found = []
    for vehicle_id in draft.vehicles:
        if vehicle_id == draft.rec.vehicle_id:
            continue
        result = draft.plan([vehicle_id])
        if result and result[0].total_cost < draft.rec.total_cost:
            thermal = draft.vehicles[vehicle_id].has_thermal_box
            found.append(((not thermal, result[0].total_cost, vehicle_id), result))
    if not found:
        return None
    result = min(found)[1]
    saved = draft.rec.total_cost - result[0].total_cost
    return result, f"Armada diganti ke {result[0].vehicle_id}, hemat {format_rupiah(saved)}."


def _shifted(draft: _Draft, reason: str):
    step = timedelta(minutes=load_domain_config().planning.dispatch_preparation_minutes)
    current = clock.to_wita(draft.rec.departure_time)
    earliest = planning.earliest_departure(draft.day, draft.now)
    later = "pagi" in reason.lower() or current - step < earliest
    target = max(current + step if later else current - step, earliest)
    result = draft.plan([draft.rec.vehicle_id], departure_at=target)
    if not result or target == current:
        return None
    return result, f"Jam berangkat digeser menjadi {target:%d/%m %H.%M}."


def _next_sequence(draft: _Draft, reason: str):
    stops = trip_repo.stops_of(draft.db, draft.rec.recommendation_id)
    current = [s.location_id for s in stops[1:-1]]
    result = draft.plan([draft.rec.vehicle_id], after_sequence=current)
    if not result or [s.location_id for s in result[0].stops[1:-1]] == current:
        return None
    return result, "Urutan pemberhentian diganti dengan urutan terbaik berikutnya."


def _bigger(draft: _Draft, reason: str):
    current = draft.vehicles.get(draft.rec.vehicle_id)
    if current is None:
        return None
    larger = [i for i, v in draft.vehicles.items() if v.capacity_kg > current.capacity_kg]
    result = draft.plan(larger)
    if not result:
        return None
    return result, f"Armada diganti ke {result[0].vehicle_id} yang lebih besar."


_ACTIONS = {
    "cost": _cheaper,
    "schedule": _shifted,
    "sequence": _next_sequence,
    "vehicle": _bigger,
}


@serialized
def reject(db: Session, rec_id: str, reason: str) -> RecommendationOut:
    rec = require_plan(db, rec_id)
    if rec.status == RecommendationStatus.DITOLAK:
        raise DomainRuleError("Rencana ini sudah ditolak.")
    if rec.status not in _EDITABLE:
        raise DomainRuleError("Rencana yang sudah disetujui tidak bisa ditolak.")
    now = clock.now()
    topic = _topic(reason)
    outcome = _ACTIONS[topic](_Draft(db, rec, now), reason) if topic else None
    planning.add_note(rec, "HUB", reason, now)
    rec.updated_at = now
    if outcome:
        (plan, logs), message = outcome
        rec.status = RecommendationStatus.DIREVISI_AI
        rec.trip_date = max(rec.trip_date, now.date())
        cold = any(
            c.cargo_type == routing.CargoType.KE_COLD_STORAGE for s in plan.stops for c in s.cargos
        )
        planning.write_plan(db, rec, plan, logs, cold, now)
        planning.add_note(rec, "AI", message, now)
    else:
        rec.status = RecommendationStatus.DITOLAK
        rec.holds_cargo = True
        planning.add_note(
            rec,
            "AI",
            "Tidak ada alternatif otomatis untuk alasan ini. Muatan ditahan sampai "
            'pengelola menekan "Susun Ulang".',
            now,
        )
    db.flush()
    planning.request_auto_plan(db, "MANUAL")
    db.commit()
    return recommendation_view.to_out(db, rec)
