from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.schemas.health import HealthResponse
from app.services import weather

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def get_health(db: Annotated[Session, Depends(get_db)]) -> HealthResponse:
    """Memeriksa kesiapan database, konfigurasi LLM, dan status sumber BMKG."""
    settings = get_settings()

    try:
        db.execute(text("SELECT 1"))
        database_status = "ok"
    except SQLAlchemyError:
        database_status = "unavailable"

    llm_status = "ok" if settings.gemini_api_key.strip() else "unavailable"
    # Status percobaan BMKG terakhir; health tidak memanggil jaringan.
    bmkg_status = weather.last_status()
    overall_status = "ok" if database_status == "ok" else "degraded"

    return HealthResponse(
        status=overall_status,
        database=database_status,
        llm=llm_status,
        bmkg=bmkg_status,
    )
