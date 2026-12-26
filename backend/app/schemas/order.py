"""Skema ``Order`` dan masukan endpoint pesanan (kontrak §5.6, §6.4)."""

from datetime import date
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.models.enums import BuyerType, DeliveryStatus
from app.schemas.common import Kg, Money, PositiveKg, WitaDateTime

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
# 8-15 digit, boleh diawali "+", antar digit boleh satu spasi atau "-".
Phone = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=30, pattern=r"^\+?\d(?:[ -]?\d){7,14}$"),
]
Notes = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]


class CancelIn(BaseModel):
    reason: Notes | None = None


class OrderItemIn(BaseModel):
    product_id: str
    qty_kg: PositiveKg


class OrderCreateIn(BaseModel):
    buyer_name: Name
    buyer_type: BuyerType
    recipient_name: Name
    recipient_phone: Phone
    delivery_location_id: str
    delivery_date: date
    items: list[OrderItemIn] = Field(min_length=1)


class AgreedItemIn(BaseModel):
    product_id: str
    agreed_qty_kg: PositiveKg
    agreed_price_per_kg: Money


class NegotiationIn(BaseModel):
    items: list[AgreedItemIn] = Field(min_length=1)
    agreed_delivery_date: date
    negotiation_notes: Notes | None = None


class OrderStatusIn(BaseModel):
    delivery_status: DeliveryStatus


class ReceiptIn(BaseModel):
    receipt_notes: Notes | None = None


class AllocationOut(BaseModel):
    batch_id: str
    qty_kg: Kg


class OrderItemOut(BaseModel):
    product_id: str
    title: str
    qty_kg: Kg
    actual_qty_kg: Kg | None
    price_per_kg: int
    subtotal: int
    allocations: list[AllocationOut]


class TrackingStepOut(BaseModel):
    step: str
    label: str
    done: bool
    time: str | None


class OrderOut(BaseModel):
    order_id: str
    order_type: str
    payment_status: str
    buyer_name: str
    buyer_type: str
    recipient_name: str
    recipient_phone: str
    delivery_location_id: str
    delivery_location_name: str
    requested_delivery_date: date
    delivery_date: date | None
    created_at: WitaDateTime
    items: list[OrderItemOut]
    total_amount: int
    delivery_status: str
    delivery_leg: str | None
    trip_recommendation_id: str | None
    ready_to_ship_at: WitaDateTime | None
    dispatched_at: WitaDateTime | None
    arrived_at: WitaDateTime | None
    received_at: WitaDateTime | None
    receipt_notes: str | None
    cancelled_at: WitaDateTime | None
    cancel_reason: str | None
    negotiation_notes: str | None
    whatsapp_draft_message: str | None
    whatsapp_url: str | None
    tracking_steps: list[TrackingStepOut]
