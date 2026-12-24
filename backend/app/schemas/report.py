"""Skema nota petani dan ringkasan dampak (kontrak §6.5; BR-27)."""

from pydantic import BaseModel

from app.schemas.common import Kg, WitaDateTime


class StatementLineOut(BaseModel):
    batch_id: str
    grade: str
    sold_kg: Kg
    floor_price_per_kg: int
    amount: int


class FarmerStatementOut(BaseModel):
    farmer_name: str
    intake_kg: Kg
    sold_kg: Kg
    total_shrinkage_kg: Kg
    farmer_payable_amount: int
    lines: list[StatementLineOut]
    note: str


class KasOut(BaseModel):
    gross_surplus: int
    logistics_cost_total: int
    net: int


class ImpactSummaryOut(BaseModel):
    as_of: WitaDateTime
    intake_kg: Kg
    sold_kg: Kg
    total_shrinkage_kg: Kg
    total_offline_sold_kg: Kg
    food_loss_rate_percent: float
    baseline_food_loss_rate_percent: float
    food_loss_avoided_kg: Kg
    gross_revenue: int
    farmer_payable_total: int
    kas_kelompok_tani: KasOut
    kas_per_kg_potential: int | None
    avg_farmer_price_per_kg: int | None
    baseline_farmer_price_per_kg: int
    farmer_price_uplift_percent: float | None
    logistics_cost_per_kg: int | None
    savings_vs_separate_trips_percent: int | None
    note: str
