"""Endpoint simulator (kontrak §6.1)."""

from fastapi import APIRouter

from app.api.deps import Db
from app.schemas.batch import BatchOut
from app.schemas.environment import AdvanceTimeIn, TemperatureIn
from app.services import simulation

router = APIRouter(prefix="/simulate", tags=["simulate"])


@router.post("/temperature", response_model=list[BatchOut])
def temperature(db: Db, data: TemperatureIn):
    """Mengubah suhu cold storage (BR-06)."""
    return simulation.set_temperature(db, data.storage_temp_c)


@router.post("/advance-time", response_model=list[BatchOut])
def advance_time(db: Db, data: AdvanceTimeIn):
    """Memajukan jam simulasi (BR-06, BR-16)."""
    return simulation.advance_time(db, data.hours)
