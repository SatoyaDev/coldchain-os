"""Nota petani dan ringkasan dampak, hanya baca (kontrak §6.5; BR-27)."""

from fastapi import APIRouter

from app.api.deps import Db
from app.schemas.report import FarmerStatementOut, ImpactSummaryOut
from app.services import report

router = APIRouter(tags=["reports"])


@router.get("/farmer-statements", response_model=list[FarmerStatementOut])
def get_farmer_statements(db: Db, farmer_name: str | None = None):
    """Hak petani per batch yang terjual."""
    return report.farmer_statements(db, farmer_name)


@router.get("/impact-summary", response_model=ImpactSummaryOut)
def get_impact_summary(db: Db):
    """Kas kelompok dan dampak (estimasi simulasi)."""
    return report.impact_summary(db)
