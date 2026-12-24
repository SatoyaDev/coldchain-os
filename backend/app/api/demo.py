"""Reset data demo (kontrak §6.1). Tanpa autentikasi; ``ENABLE_DEMO_RESET=false`` menutupnya."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.schemas.environment import DemoResetOut
from app.services.demo_reset import reset_demo

router = APIRouter(prefix="/demo", tags=["demo"])


@router.post("/reset", response_model=DemoResetOut)
def demo_reset(db: Annotated[Session, Depends(get_db)]):
    """Mengembalikan basis data dan jam simulasi ke kondisi awal."""
    if not get_settings().enable_demo_reset:
        raise HTTPException(403, "Reset data demo dinonaktifkan di server ini.")
    reset_demo(db)
    return DemoResetOut(status="ok", message="Data demo dikembalikan ke kondisi awal.")
