"""Endpoint pesanan (kontrak §6.4). Router tipis; aturan ada di ``app/services/order.py``."""

from fastapi import APIRouter

from app.api.deps import Db
from app.models.enums import DeliveryStatus, OrderType
from app.schemas.order import (
    CancelIn,
    NegotiationIn,
    OrderCreateIn,
    OrderOut,
    OrderStatusIn,
    ReceiptIn,
)
from app.services import order, trip_progress

router = APIRouter(prefix="/orders", tags=["orders"])


@router.post("", response_model=OrderOut, status_code=201)
def create_order(db: Db, data: OrderCreateIn):
    """``REGULER`` atau ``PRE_ORDER`` (BR-16, BR-17)."""
    return order.create_order(db, data)


@router.get("", response_model=list[OrderOut])
def get_orders(
    db: Db,
    buyer_name: str | None = None,
    delivery_status: DeliveryStatus | None = None,
    order_type: OrderType | None = None,
):
    """Daftar pesanan, terbaru dulu."""
    trip_progress.settle_due(db)
    return order.list_orders(db, buyer_name, delivery_status, order_type)


@router.post("/{order_id}/confirm-negotiation", response_model=OrderOut)
def confirm_negotiation(db: Db, order_id: str, data: NegotiationIn):
    """Kesepakatan pre-order (BR-16)."""
    return order.confirm_negotiation(db, order_id, data)


@router.patch("/{order_id}/status", response_model=OrderOut)
def update_status(db: Db, order_id: str, data: OrderStatusIn):
    """Hanya ``SEDANG_DISIAPKAN`` ke ``SIAP_DIKIRIM`` (BR-15)."""
    return order.update_status(db, order_id, data.delivery_status)


@router.post("/{order_id}/cancel", response_model=OrderOut)
def cancel_order(db: Db, order_id: str, data: CancelIn | None = None):
    """Pembeli membatalkan pesanan yang belum siap dikirim (BR-15)."""
    return order.cancel_order(db, order_id, data.reason if data else None)


@router.post("/{order_id}/confirm-receipt", response_model=OrderOut)
def confirm_receipt(db: Db, order_id: str, data: ReceiptIn | None = None):
    """Konfirmasi terima oleh pembeli (BR-15)."""
    return order.confirm_receipt(db, order_id, data.receipt_notes if data else None)
