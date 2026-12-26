"""``generate`` / "Susun Ulang": draf buatan pengelola (BR-12, BR-13, BR-20, BR-25).

Muatan: daftar yang diminta, atau batch menunggu angkut dan pesanan bertanggal kirim sama
dengan ``trip_date`` ditambah isi rencana yang diganti; muatan draf lain tidak ikut diambil saat
mengganti. Muatan yang ditahan ikut terpilih
(tindakan pengelola melepas tahanan). Hasilnya draf beku sampai disetujui atau ditolak.
Jalur ini deterministik (``is_fallback_mode: true``); ``instruction`` dicatat, belum ditafsirkan.
"""

from datetime import date

from sqlalchemy.orm import Session

from app.core import clock
from app.domain import routing
from app.domain.errors import DomainRuleError
from app.models import Batch, Order, TripRecommendation, Vehicle
from app.models.enums import (
    RecommendationCreatedBy,
    RecommendationStatus,
    RecommendationTrigger,
)
from app.repositories import trip as trip_repo
from app.schemas.recommendation import GenerateIn, RecommendationOut
from app.services import planning, recommendation_view
from app.services.errors import NotFoundError
from app.services.locking import serialized

_EDITABLE = (RecommendationStatus.MENUNGGU_PERSETUJUAN, RecommendationStatus.DIREVISI_AI)
_COMMITTED = (RecommendationStatus.DISETUJUI, RecommendationStatus.BERJALAN)
_EMPTY = "Tidak ada muatan yang perlu diangkut untuk tanggal tersebut."


def _replaced(db: Session, rec_id: str | None) -> TripRecommendation | None:
    if rec_id is None:
        return None
    rec = db.get(TripRecommendation, rec_id)
    if rec is None:
        raise NotFoundError(f"Rencana {rec_id} tidak ditemukan.")
    if rec.status not in _EDITABLE and not rec.holds_cargo:
        raise DomainRuleError("Hanya draf atau rencana yang muatannya ditahan yang bisa diganti.")
    return rec


def _active(db: Session, skip: TripRecommendation | None) -> dict[planning.Key, str]:
    """Muatan yang dipegang rencana disetujui, berjalan, atau draf beku lain."""
    found: dict[planning.Key, str] = {}
    for rec in trip_repo.list_all(db):
        if rec is not skip and (rec.status in _COMMITTED or planning.is_frozen(rec)):
            found |= {k: rec.recommendation_id for k in planning.stored_cargo(db, rec)}
    return found


def _in_other_drafts(db: Session, old: TripRecommendation) -> set[planning.Key]:
    """Muatan draf sistem lain: tetap di sana saat satu rencana disusun ulang."""
    return {
        k
        for rec in trip_repo.list_all(db)
        if rec is not old and rec.status in _EDITABLE
        for k in planning.stored_cargo(db, rec)
    }


def _requested(db: Session, data: GenerateIn) -> list[planning.Key]:
    keys = []
    for kind, model, ids in (("BATCH", Batch, data.batch_ids), ("ORDER", Order, data.order_ids)):
        for item_id in ids:
            if db.get(model, item_id) is None:
                raise NotFoundError(f"{item_id} tidak ditemukan.")
            keys.append((kind, item_id))
    return keys


def _day(db: Session, data: GenerateIn, old: TripRecommendation | None, today: date) -> date:
    if data.trip_date:
        if data.trip_date < today:
            raise DomainRuleError("trip_date tidak boleh sebelum hari ini.")
        return data.trip_date
    if old is not None:
        return max(old.trip_date, today)
    dates = [
        db.get(Order, key[1]).delivery_date
        for key in planning.candidates_now(db, clock.now())
        if key[0] == "ORDER"
    ]
    return min((d for d in dates if d and d >= today), default=today)


@serialized
def generate(db: Session, data: GenerateIn) -> RecommendationOut:
    now = clock.now()
    old = _replaced(db, data.replace_recommendation_id)
    requested = _requested(db, data)
    active = _active(db, old)
    for key in requested:
        if key in active:
            raise DomainRuleError(f"{key[1]} sudah termasuk dalam rencana {active[key]}.")
    day = _day(db, data, old, now.date())
    candidates = {k: c for k, c in planning.candidates_now(db, now).items() if k not in active}
    if requested:
        missing = [k[1] for k in requested if k not in candidates]
        if missing:
            raise DomainRuleError(f"{', '.join(missing)} belum bisa diangkut.")
        members = {k: candidates[k] for k in requested}
    else:
        kept = set(planning.stored_cargo(db, old)) if old else set()
        elsewhere = _in_other_drafts(db, old) if old else set()
        members = {
            k: c
            for k, c in candidates.items()
            if k in kept
            or (
                k not in elsewhere and (k[0] == "BATCH" or db.get(Order, k[1]).delivery_date == day)
            )
        }
    vehicles = planning.available_vehicles(db, day)
    if data.vehicle_id:
        if db.get(Vehicle, data.vehicle_id) is None:
            raise NotFoundError(f"Armada {data.vehicle_id} tidak ditemukan.")
        vehicles = [v for v in vehicles if v.vehicle_id == data.vehicle_id]
        if not vehicles:
            raise DomainRuleError(f"Armada {data.vehicle_id} tidak tersedia pada tanggal itu.")
    booked = planning.booked_cold_kg(db, trip_repo.list_all(db))
    plan = logs = None
    if members:
        plan, logs = planning.build_plan(db, day, members, now, booked, vehicles=vehicles)
    if plan is None or not plan.stops:
        reasons = " ".join(u.reason for u in plan.unassigned) if plan else ""
        raise DomainRuleError(f"{_EMPTY} {reasons}".strip())
    rec = planning.new_record(db, RecommendationCreatedBy.PENGELOLA, now)
    rec.trigger = RecommendationTrigger.MANUAL
    rec.trip_date = day
    if data.instruction:
        planning.add_note(rec, "HUB", data.instruction, now)
        planning.add_note(rec, "AI", "Instruksi dicatat, belum ditafsirkan (mode tanpa LLM).", now)
    db.add(rec)
    cold = any(
        c.cargo_type == routing.CargoType.KE_COLD_STORAGE for s in plan.stops for c in s.cargos
    )
    if old is not None:
        old.status = RecommendationStatus.DITOLAK
        old.holds_cargo = False
        old.updated_at = now
        planning.add_note(old, "AI", "Disusun ulang.", now)
    planning.write_plan(db, rec, plan, logs, cold, now)
    used = set(planning.stored_cargo(db, rec))
    for other in trip_repo.list_all(db):
        if other.holds_cargo and set(planning.stored_cargo(db, other)) <= used:
            other.holds_cargo = False
    db.flush()
    planning.request_auto_plan(db, "MANUAL")
    db.commit()
    return recommendation_view.to_out(db, rec)
