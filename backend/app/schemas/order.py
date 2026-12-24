"""Skema ``Order`` (kontrak §5.6); di S4 dipakai oleh respons timbang ulang."""

from datetime import date

from pydantic import BaseModel

from app.schemas.common import Kg, WitaDateTime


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
    negotiation_notes: str | None
    whatsapp_draft_message: str | None
    whatsapp_url: str | None
    tracking_steps: list[TrackingStepOut]
