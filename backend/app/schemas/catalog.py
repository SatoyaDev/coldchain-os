"""Skema ``CatalogProduct`` (kontrak §5.5). Sengaja tanpa field harga dasar (BR-10)."""

from pydantic import BaseModel

from app.schemas.common import Hours, Kg, WitaDateTime


class CatalogProductOut(BaseModel):
    product_id: str
    category_code: str
    title: str
    tier: str
    grade: str
    price_per_kg: int
    original_price_per_kg: int
    available_stock_kg: Kg
    min_remaining_shelf_life_hours: Hours | None
    sellable_until: WitaDateTime | None
    min_lead_time_days: int
    preorder_allowed: bool
    origin_tag: str
    highlights: list[str]
    transparency_note: str
    source_batch_ids: list[str]
