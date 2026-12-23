"""Endpoint lingkungan (kontrak §5.8)."""

from fastapi import APIRouter

from app.api.deps import Db
from app.schemas.environment import EnvironmentOut
from app.services.environment import read_environment

router = APIRouter(tags=["environment"])


@router.get("/environment", response_model=EnvironmentOut)
def get_environment(db: Db):
    """Cuaca BMKG (atau fallback), suhu cold storage, dan jam simulasi (BR-06)."""
    return read_environment(db)
