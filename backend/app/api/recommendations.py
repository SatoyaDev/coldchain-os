"""Endpoint rencana perjalanan (kontrak §6.3; BR-05, BR-15, BR-25).

``GET`` mengevaluasi stop yang jatuh tempo.
"""

from fastapi import APIRouter

from app.api.deps import Db
from app.models.enums import RecommendationStatus
from app.schemas.recommendation import GenerateIn, RecommendationOut, RejectIn
from app.services import (
    approval,
    dispatch,
    generate,
    recommendation_view,
    rejection,
    trip_progress,
)

router = APIRouter(prefix="/ai/recommendations", tags=["recommendations"])


@router.get("", response_model=list[RecommendationOut])
def get_recommendations(db: Db, status: RecommendationStatus | None = None):
    """Daftar rencana perjalanan."""
    trip_progress.settle_due(db)
    return recommendation_view.list_recommendations(db, status)


@router.post("/generate", response_model=RecommendationOut, status_code=201)
def post_generate(db: Db, data: GenerateIn | None = None):
    """ "Susun Ulang": draf baru dari pengelola."""
    return generate.generate(db, data or GenerateIn())


@router.post("/{recommendation_id}/approve", response_model=RecommendationOut)
def post_approve(db: Db, recommendation_id: str):
    return approval.approve(db, recommendation_id)


@router.post("/{recommendation_id}/reject", response_model=RecommendationOut)
def post_reject(db: Db, recommendation_id: str, data: RejectIn):
    return rejection.reject(db, recommendation_id, data.reason)


@router.post("/{recommendation_id}/dispatch", response_model=RecommendationOut)
def post_dispatch(db: Db, recommendation_id: str):
    return dispatch.dispatch(db, recommendation_id)
