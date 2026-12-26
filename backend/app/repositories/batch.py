"""Akses tabel ``batches`` dan relasinya; tanpa aturan bisnis."""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Batch, BatchWeightLog, Farmer, Order, OrderItem, OrderItemAllocation
from app.models.enums import BatchStatus, DeliveryStatus, StorageRoute


def all_updated_at(db: Session) -> list[datetime]:
    return list(db.execute(select(Batch.updated_at)).scalars())


def list_all(db: Session, **filters: object) -> list[Batch]:
    """Semua batch (filter kolom opsional)."""
    query = select(Batch).filter_by(**{k: v for k, v in filters.items() if v is not None})
    return list(db.execute(query).scalars())


def get(db: Session, batch_id: str, *, for_update: bool = False) -> Batch | None:
    """Satu batch; ``for_update`` mengunci baris di PostgreSQL untuk mutasi."""
    return db.get(Batch, batch_id, with_for_update=for_update or None)


def next_batch_id(db: Session) -> str:
    """``BATCH-BDG-NNN`` berikutnya (nomor terbesar + 1)."""
    ids = db.execute(select(Batch.batch_id)).scalars()
    numbers = [int(i.rsplit("-", 1)[1]) for i in ids if i.startswith("BATCH-BDG-")]
    return f"BATCH-BDG-{max(numbers, default=0) + 1:03d}"


def upsert_farmer(db: Session, name: str, phone: str, now: datetime) -> Farmer:
    """Petani dikenali dari pasangan (nama, telepon)."""
    farmer = db.execute(
        select(Farmer).where(Farmer.name == name, Farmer.phone == phone)
    ).scalar_one_or_none()
    if farmer is None:
        farmer = Farmer(name=name, phone=phone, created_at=now)
        db.add(farmer)
        db.flush()
    return farmer


def has_active_allocation(db: Session, batch_id: str) -> bool:
    """Ada alokasi > 0 pada pesanan yang belum ``SELESAI`` dan tidak ``DIBATALKAN``."""
    query = (
        select(OrderItemAllocation.id)
        .join(OrderItem, OrderItemAllocation.order_item_id == OrderItem.id)
        .join(Order, OrderItem.order_id == Order.order_id)
        .where(
            OrderItemAllocation.batch_id == batch_id,
            OrderItemAllocation.qty_kg > 0,
            Order.delivery_status.not_in([DeliveryStatus.SELESAI, DeliveryStatus.DIBATALKAN]),
        )
        .limit(1)
    )
    return db.execute(query).first() is not None


def weight_logs(db: Session, batch_id: str) -> list[BatchWeightLog]:
    """Log timbang ulang, terbaru dulu."""
    query = (
        select(BatchWeightLog)
        .where(BatchWeightLog.batch_id == batch_id)
        .order_by(BatchWeightLog.recorded_at.desc(), BatchWeightLog.id.desc())
    )
    return list(db.execute(query).scalars())


def booked_for_cold_storage(db: Session, exclude_batch_id: str | None = None) -> Decimal:
    """Kg yang sudah diputuskan ke cold storage tetapi belum tiba (dijumlah di Python)."""
    query = select(Batch.batch_id, Batch.available_kg).where(
        Batch.storage_route == StorageRoute.COLD_STORAGE,
        Batch.status.in_(
            [BatchStatus.MENUNGGU_LOGISTIK, BatchStatus.DALAM_PENGIRIMAN_KE_COLD_STORAGE]
        ),
    )
    return sum(
        (Decimal(str(kg)) for batch_id, kg in db.execute(query) if batch_id != exclude_batch_id),
        Decimal("0"),
    )


def has_active_allocation_outside(db: Session, batch_id: str, order_ids: set[str]) -> bool:
    """Ada alokasi aktif milik pesanan di luar ``order_ids``."""
    query = (
        select(Order.order_id)
        .join(OrderItem, OrderItem.order_id == Order.order_id)
        .join(OrderItemAllocation, OrderItemAllocation.order_item_id == OrderItem.id)
        .where(
            OrderItemAllocation.batch_id == batch_id,
            OrderItemAllocation.qty_kg > 0,
            Order.delivery_status.not_in([DeliveryStatus.SELESAI, DeliveryStatus.DIBATALKAN]),
            Order.order_id.not_in(order_ids),
        )
        .limit(1)
    )
    return db.execute(query).first() is not None
