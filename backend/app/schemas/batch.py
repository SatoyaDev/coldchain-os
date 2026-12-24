"""Skema request/response batch (kontrak §5.1, §5.2, §6.2)."""

from datetime import date
from decimal import Decimal
from typing import Annotated, Any

from pydantic import AwareDatetime, BaseModel, Field, StringConstraints

from app.models.enums import (
    Grade,
    MaturityLevel,
    RecordedLocation,
    ShrinkageReason,
    StorageRoute,
)
from app.schemas.common import Hours, Kg, Money, PositiveKg, WitaDateTime
from app.schemas.order import OrderOut

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
# Minimal satu digit agar tautan wa.me tidak kosong.
Phone = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=30, pattern=r"\d"),
]


class PricePreviewIn(BaseModel):
    grade: Grade
    production_cost_per_kg: Money
    farmer_margin_per_kg: Money
    final_price_per_kg: Money | None = None
    farmer_name: Name | None = None
    farmer_phone: Phone | None = None


class BreakdownOut(BaseModel):
    forecast_method: str
    p_premium: float
    p_flash: float
    p_susut: float
    adjusted_market_price_per_kg: int
    p_flash_price_per_kg: int
    c_logistik_per_kg: int
    c_operasional_per_kg: int
    escalation_steps: int


class PricePreviewOut(BaseModel):
    grade: Grade
    floor_price_per_kg: int
    market_reference_price_per_kg: int
    recommended_price_per_kg: int
    final_price_per_kg: int
    is_feasible: bool
    breakdown: BreakdownOut
    flash_sale_schedule: list[dict[str, Any]]
    warnings: list[str]
    farmer_whatsapp_draft_message: str | None
    farmer_whatsapp_url: str | None


class BatchCreateIn(BaseModel):
    farmer_name: Name
    farmer_phone: Phone
    weight_kg: PositiveKg
    grade: Grade
    maturity_level: MaturityLevel
    maturity_percent_assumption: int | None = Field(default=None, ge=0, le=100)
    production_cost_per_kg: Money
    farmer_margin_per_kg: Money
    floor_price_per_kg: int | None = None
    normal_price_per_kg: Money | None = None
    farmer_price_confirmed: bool
    farmer_price_confirmation_notes: str | None = Field(default=None, max_length=500)
    export_handover_date: date | None = None
    intake_time: AwareDatetime | None = None


class RoutingDecisionIn(BaseModel):
    batch_id: str
    route: StorageRoute
    reason: str | None = Field(default=None, max_length=300)


class RoutingDecisionsIn(BaseModel):
    decisions: list[RoutingDecisionIn] = Field(min_length=1)


class PriceUpdateIn(BaseModel):
    price_per_kg: Money
    farmer_price_confirmed: bool


class OfflineSaleIn(BaseModel):
    qty_kg: PositiveKg
    notes: str | None = Field(default=None, max_length=500)


class ReweighIn(BaseModel):
    order_id: str | None = None
    trip_stop_id: int | None = None
    trip_stop_cargo_id: int | None = None
    recorded_location: RecordedLocation
    expected_kg: PositiveKg
    actual_kg: Decimal = Field(ge=0, le=Decimal("1000000"), decimal_places=2)
    reason: ShrinkageReason
    notes: str | None = Field(default=None, max_length=500)


class Phase1Out(BaseModel):
    source: str
    ambient_temp_c: float
    humidity_percent: float
    hours_outside: Hours
    estimated_shelf_life_after_phase_1_hours: Hours


class Phase2Out(BaseModel):
    cold_storage_partner: str
    storage_temp_c: float
    hours_in_storage: Hours
    prediction_method: str
    remaining_shelf_life_hours: Hours | None


class BatchOut(BaseModel):
    batch_id: str
    farmer_name: str
    farmer_phone: str
    intake_time: WitaDateTime
    weight_kg: Kg
    total_shrinkage_kg: Kg
    total_offline_sold_kg: Kg
    available_kg: Kg
    grade: str
    maturity_level: str
    maturity_percent_assumption: int | None
    production_cost_per_kg: int
    farmer_margin_per_kg: int
    floor_price_per_kg: int
    upper_bound_price_per_kg: int | None
    normal_price_per_kg: int
    flash_sale_price_per_kg: int | None
    recommended_price_per_kg: int
    price_source: str
    flash_sale_schedule: list[dict[str, Any]] | None
    farmer_price_confirmed_at: WitaDateTime | None
    farmer_price_confirmation_notes: str | None
    estimated_logistics_and_storage_cost_per_kg: int
    hub_net_margin_per_kg: int
    is_at_floor_price: bool
    storage_route: str | None
    routing_note: str | None
    current_location: str
    trip_recommendation_id: str | None
    monitoring_phase_1_outside: Phase1Out | None
    monitoring_phase_2_cold_storage: Phase2Out | None
    remaining_shelf_life_hours: Hours | None
    category: str | None
    status: str
    routing_decision_status: str
    routing_decision_reason: str | None
    routing_decided_at: WitaDateTime | None
    export_handover_date: date | None
    pickup_deadline: WitaDateTime | None
    is_sellable: bool
    sellable_until: WitaDateTime | None
    routing_recommendation: dict[str, Any] | None
    hub_advisory: str | None
    hub_advisory_message: str | None


class WeightLogOut(BaseModel):
    log_id: int
    batch_id: str
    order_id: str | None
    order_item_id: int | None
    trip_stop_id: int | None
    trip_stop_cargo_id: int | None
    recorded_location: str
    expected_kg: Kg
    actual_kg: Kg
    shrinkage_kg: Kg
    reason: str
    notes: str | None
    recorded_at: WitaDateTime


class ReweighOut(BaseModel):
    log: WeightLogOut
    batch: BatchOut
    order: OrderOut | None
    shortage_kg: Kg
    warnings: list[str]
