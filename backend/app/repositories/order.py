"""Akses pesanan, alokasi, dan log susut yang dipakai backfill dan timbang ulang."""

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import BatchWeightLog, Order, OrderItem, OrderItemAllocation
from app.models.enums import DeliveryStatus, OrderType


def get(db: Session, order_id: str) -> Order | None:
    return db.get(Order, order_id, with_for_update=True)


def preorders_to_fill(db: Session) -> list[Order]:
    """PRE_ORDER terkonfirmasi dan belum masuk rencana, terlama dulu (BR-16)."""
    query = (
        select(Order)
        .where(
            Order.order_type == OrderType.PRE_ORDER,
            Order.delivery_status.in_(
                [DeliveryStatus.SEDANG_DISIAPKAN, DeliveryStatus.SIAP_DIKIRIM]
            ),
            Order.trip_recommendation_id.is_(None),
        )
        .order_by(Order.created_at, Order.order_id)
        .with_for_update()
    )
    return list(db.execute(query).scalars())


def items_of(db: Session, order_id: str) -> list[OrderItem]:
    query = select(OrderItem).where(OrderItem.order_id == order_id).order_by(OrderItem.id)
    return list(db.execute(query).scalars())


def allocations_of_item(db: Session, item_id: int) -> list[OrderItemAllocation]:
    query = (
        select(OrderItemAllocation)
        .where(OrderItemAllocation.order_item_id == item_id)
        .order_by(OrderItemAllocation.id)
    )
    return list(db.execute(query).scalars())


def shrinkage_total(db: Session, order_id: str, batch_ids: list[str]) -> Decimal:
    """Total susut yang tercatat untuk pesanan pada batch tertentu (dijumlah di Python)."""
    query = select(BatchWeightLog.shrinkage_kg).where(
        BatchWeightLog.order_id == order_id, BatchWeightLog.batch_id.in_(batch_ids)
    )
    return sum((Decimal(str(v)) for v in db.execute(query).scalars()), Decimal("0"))
