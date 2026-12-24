"""``GET /api/catalog`` (kontrak §6.4; BR-10, BR-26)."""

from datetime import date

from fastapi import APIRouter

from app.api.deps import Db
from app.schemas.catalog import CatalogProductOut
from app.services import catalog

router = APIRouter(prefix="/catalog", tags=["catalog"])


@router.get("", response_model=list[CatalogProductOut])
def get_catalog(db: Db, delivery_date: date | None = None):
    """Empat produk e-katalog."""
    return catalog.list_catalog(db, delivery_date)
