"""Akses pesanan, alokasi, dan log susut yang dipakai backfill dan timbang ulang."""

from datetime import date
from decimal import Decimal

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import BatchWeightLog, Buyer, Order, OrderItem, OrderItemAllocation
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


def shrinkage_total(db: Session, order_id: str, batch_ids: list[str], item_id: int) -> Decimal:
    """Total susut satu item pesanan (dijumlah di Python).

    Log tanpa ``order_item_id`` (log lama, atau satu timbang ulang yang memotong beberapa
    item) tetap dihitung bila batch-nya dipakai item ini.
    """
    query = select(BatchWeightLog.shrinkage_kg).where(
        BatchWeightLog.order_id == order_id,
        BatchWeightLog.batch_id.in_(batch_ids),
        or_(BatchWeightLog.order_item_id == item_id, BatchWeightLog.order_item_id.is_(None)),
    )
    return sum((Decimal(str(v)) for v in db.execute(query).scalars()), Decimal("0"))


def list_all(db: Session, **filters: object) -> list[Order]:
    """Semua pesanan (filter kolom opsional), terbaru dulu."""
    query = select(Order).filter_by(**{k: v for k, v in filters.items() if v is not None})
    return list(
        db.execute(query.order_by(Order.created_at.desc(), Order.order_id.desc())).scalars()
    )


def next_order_id(db: Session, day: date) -> str:
    """``ORD-YYYYMMDD-NN`` berikutnya untuk tanggal ``day``."""
    prefix = f"ORD-{day:%Y%m%d}-"
    ids = db.execute(select(Order.order_id).where(Order.order_id.startswith(prefix))).scalars()
    numbers = [int(i.rsplit("-", 1)[1]) for i in ids]
    return f"{prefix}{max(numbers, default=0) + 1:02d}"


def buyer_by_name(db: Session, name: str) -> Buyer | None:
    return db.execute(select(Buyer).where(Buyer.name == name)).scalar_one_or_none()
