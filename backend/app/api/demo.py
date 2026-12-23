"""Reset data demo (kontrak §6.1). Tanpa autentikasi (MVP)."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.environment import DemoResetOut
from app.services.demo_reset import reset_demo

router = APIRouter(prefix="/demo", tags=["demo"])


@router.post("/reset", response_model=DemoResetOut)
def demo_reset(db: Annotated[Session, Depends(get_db)]):
    """Mengembalikan basis data dan jam simulasi ke kondisi awal."""
    reset_demo(db)
    return DemoResetOut(status="ok", message="Data demo dikembalikan ke kondisi awal.")
