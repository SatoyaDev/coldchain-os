"""Serialisasi ``Order`` (kontrak §5.6): tracking 4 langkah, PRE_ORDER 5 langkah,
pesanan dibatalkan 2 langkah."""

from sqlalchemy.orm import Session

from app.core.clock import to_wita
from app.models import Order
from app.models.enums import DeliveryStatus, OrderType
from app.repositories import order as order_repo
from app.schemas.order import AllocationOut, OrderItemOut, OrderOut, TrackingStepOut
from app.services.whatsapp import whatsapp_url

_LABELS = {
    DeliveryStatus.MENUNGGU_NEGOSIASI: "Menunggu Negosiasi",
    DeliveryStatus.SEDANG_DISIAPKAN: "Pesanan Sedang Disiapkan",
    DeliveryStatus.SIAP_DIKIRIM: "Pesanan Siap Dikirim",
    DeliveryStatus.SEDANG_DIKIRIM: "Pesanan dalam Proses Pengiriman",
    DeliveryStatus.SELESAI: "Pesanan Selesai",
}
_CANCELLED_LABEL = "Pesanan Dibatalkan"


def _cancelled_tracking(order: Order, first: DeliveryStatus) -> list[TrackingStepOut]:
    """Dua langkah saja: awal pesanan lalu pembatalan."""
    return [
        TrackingStepOut(
            step=step,
            label=label,
            done=True,
            time=to_wita(stamp).strftime("%H:%M") if stamp else None,
        )
        for step, label, stamp in (
            (first, _LABELS[first], order.created_at),
            (DeliveryStatus.DIBATALKAN, _CANCELLED_LABEL, order.cancelled_at),
        )
    ]


def _tracking(order: Order) -> list[TrackingStepOut]:
    preorder = order.order_type == OrderType.PRE_ORDER
    steps = list(_LABELS)[0 if preorder else 1 :]
    if order.delivery_status == DeliveryStatus.DIBATALKAN:
        return _cancelled_tracking(order, steps[0])
    times = {
        steps[0]: order.created_at,
        DeliveryStatus.SIAP_DIKIRIM: order.ready_to_ship_at,
        DeliveryStatus.SEDANG_DIKIRIM: order.dispatched_at,
        DeliveryStatus.SELESAI: order.received_at,
    }
    current = steps.index(order.delivery_status)
    result = []
    for index, step in enumerate(steps):
        done = index <= current
        stamp = times.get(step)
        result.append(
            TrackingStepOut(
                step=step,
                label=_LABELS[step],
                done=done,
                time=to_wita(stamp).strftime("%H:%M") if done and stamp else None,
            )
        )
    return result


def to_out(db: Session, order: Order) -> OrderOut:
    items = [
        OrderItemOut(
            product_id=item.product_id,
            title=item.title,
            qty_kg=item.qty_kg,
            actual_qty_kg=item.actual_qty_kg,
            price_per_kg=item.price_per_kg,
            subtotal=item.subtotal,
            allocations=[
                AllocationOut(batch_id=a.batch_id, qty_kg=a.qty_kg)
                for a in order_repo.allocations_of_item(db, item.id)
            ],
        )
        for item in order_repo.items_of(db, order.order_id)
    ]
    waiting = order.delivery_status == DeliveryStatus.MENUNGGU_NEGOSIASI
    message = order.whatsapp_draft_message if waiting else None
    columns = {name: getattr(order, name) for name in OrderOut.model_fields if hasattr(order, name)}
    columns.update(
        buyer_name=order.buyer.name,
        buyer_type=order.buyer.buyer_type,
        delivery_location_name=order.delivery_location.name,
        items=items,
        whatsapp_draft_message=message,
        whatsapp_url=whatsapp_url(order.recipient_phone, message) if message else None,
        tracking_steps=_tracking(order),
    )
    return OrderOut(**columns)
