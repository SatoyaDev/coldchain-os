"""``GET /api/ai/recommendations`` (kontrak §6.3). ``generate``/``approve``/dst. menyusul S8."""

from fastapi import APIRouter

from app.api.deps import Db
from app.models.enums import RecommendationStatus
from app.schemas.recommendation import RecommendationOut
from app.services import recommendation_view

router = APIRouter(prefix="/ai/recommendations", tags=["recommendations"])


@router.get("", response_model=list[RecommendationOut])
def get_recommendations(db: Db, status: RecommendationStatus | None = None):
    """Daftar rencana perjalanan."""
    return recommendation_view.list_recommendations(db, status)
