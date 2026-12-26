"""Serialisasi ``AiRecommendation``; ``batch_ids``/``order_ids`` diturunkan dari muatan (§8)."""

from sqlalchemy.orm import Session

from app.models import TripRecommendation
from app.models.enums import CargoAction, RecommendationStatus
from app.repositories import trip as trip_repo
from app.schemas.recommendation import (
    CargoOut,
    MetricsOut,
    RecommendationOut,
    ToolCallOut,
    TripStopOut,
    TripVehicleOut,
)


def _fields(model, row, **extra):
    values = {n: getattr(row, n) for n in model.model_fields if n not in extra and hasattr(row, n)}
    return model(**values, **extra)


def to_out(db: Session, rec: TripRecommendation) -> RecommendationOut:
    stops, batch_ids, order_ids = [], {}, {}
    for stop in trip_repo.stops_of(db, rec.recommendation_id):
        sides: dict[CargoAction, list[CargoOut]] = {CargoAction.LOAD: [], CargoAction.UNLOAD: []}
        for cargo in trip_repo.cargos_of(db, stop.id):
            batch_ids[cargo.batch_id] = None
            if cargo.order_id:
                order_ids[cargo.order_id] = None
            sides[cargo.action].append(_fields(CargoOut, cargo, cargo_id=cargo.id))
        stops.append(
            _fields(
                TripStopOut,
                stop,
                stop_id=stop.id,
                location_name=stop.location.name,
                loads=sides[CargoAction.LOAD],
                unloads=sides[CargoAction.UNLOAD],
            )
        )
    return _fields(
        RecommendationOut,
        rec,
        batch_ids=list(batch_ids),
        order_ids=list(order_ids),
        cargo_held=rec.holds_cargo,
        vehicle=_fields(TripVehicleOut, rec.vehicle),
        stops=stops,
        metrics=_fields(MetricsOut, rec),
        tool_calls=[
            _fields(ToolCallOut, t) for t in trip_repo.tool_logs_of(db, rec.recommendation_id)
        ],
    )


def list_recommendations(
    db: Session, status: RecommendationStatus | None
) -> list[RecommendationOut]:
    return [to_out(db, rec) for rec in trip_repo.list_all(db, status=status)]
