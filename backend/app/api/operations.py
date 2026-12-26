"""``GET /api/operations`` (kontrak §6.3; BR-15, BR-19)."""

from datetime import date

from fastapi import APIRouter

from app.api.deps import Db
from app.models.enums import DeliveryStatus
from app.schemas.operation import OperationTaskOut
from app.services import operations, trip_progress

router = APIRouter(tags=["operations"])


@router.get("/operations", response_model=list[OperationTaskOut])
def get_operations(
    db: Db,
    trip_date: date | None = None,
    trip_recommendation_id: str | None = None,
    delivery_status: DeliveryStatus | None = None,
):
    """Tugas operasional per pesanan."""
    trip_progress.settle_due(db)
    return operations.list_tasks(db, trip_date, trip_recommendation_id, delivery_status)
