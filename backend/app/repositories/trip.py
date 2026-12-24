"""Akses tabel rencana perjalanan (``trip_recommendations`` dan turunannya)."""

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.models import (
    AiToolLog,
    BatchWeightLog,
    TripRecommendation,
    TripStop,
    TripStopCargo,
)


def list_all(db: Session, **filters: object) -> list[TripRecommendation]:
    query = select(TripRecommendation).filter_by(
        **{k: v for k, v in filters.items() if v is not None}
    )
    return list(db.execute(query.order_by(TripRecommendation.recommendation_id)).scalars())


def stops_of(db: Session, rec_id: str) -> list[TripStop]:
    query = (
        select(TripStop).where(TripStop.trip_recommendation_id == rec_id).order_by(TripStop.stop_no)
    )
    return list(db.execute(query).scalars())


def cargos_of(db: Session, stop_id: int) -> list[TripStopCargo]:
    query = select(TripStopCargo).where(TripStopCargo.trip_stop_id == stop_id)
    return list(db.execute(query.order_by(TripStopCargo.id)).scalars())


def tool_logs_of(db: Session, rec_id: str) -> list[AiToolLog]:
    query = select(AiToolLog).where(AiToolLog.trip_recommendation_id == rec_id)
    return list(db.execute(query.order_by(AiToolLog.step, AiToolLog.id)).scalars())


def next_id(db: Session) -> str:
    """``REC-AI-NNN`` berikutnya (mulai 101)."""
    ids = db.execute(select(TripRecommendation.recommendation_id)).scalars()
    numbers = [int(i.rsplit("-", 1)[1]) for i in ids if i.startswith("REC-AI-")]
    return f"REC-AI-{max(numbers, default=100) + 1}"


def clear_route(db: Session, rec_id: str) -> None:
    """Menghapus stop, muatan, dan log *tool* draf sebelum disusun ulang.

    Log timbang ulang tetap disimpan; hanya tautannya ke stop/muatan lama yang dikosongkan.
    """
    stop_ids = [s.id for s in stops_of(db, rec_id)]
    cargo_ids = [c.id for i in stop_ids for c in cargos_of(db, i)]
    db.execute(
        update(BatchWeightLog)
        .where(BatchWeightLog.trip_stop_cargo_id.in_(cargo_ids))
        .values(trip_stop_cargo_id=None)
    )
    db.execute(
        update(BatchWeightLog)
        .where(BatchWeightLog.trip_stop_id.in_(stop_ids))
        .values(trip_stop_id=None)
    )
    db.execute(delete(TripStopCargo).where(TripStopCargo.trip_stop_id.in_(stop_ids)))
    db.execute(delete(TripStop).where(TripStop.trip_recommendation_id == rec_id))
    db.execute(delete(AiToolLog).where(AiToolLog.trip_recommendation_id == rec_id))
