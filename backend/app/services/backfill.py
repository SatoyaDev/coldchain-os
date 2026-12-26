"""Backfill alokasi PRE_ORDER terkonfirmasi (BR-16, BR-19, BR-23).

Urutan: pesanan terlama dulu; batch dengan sisa umur terpendek dulu (FEFO). Syarat batch:
di katalog, grade dan kategori sama dengan item, ``floor <= harga kesepakatan``, dan layak
jual pada tanggal kirim. Kebutuhan item = ``(berat aktual, atau pesanan - susut) - alokasi``,
sehingga susut timbang ulang tidak pernah diisi kembali (tanpa top-up).
"""

from datetime import datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.models import Batch, Order, OrderItem, OrderItemAllocation
from app.repositories import order as order_repo
from app.services.stock import kg, sellable_batches
from app.services.weather import get_weather


def shortage(db: Session, order: Order, item: OrderItem) -> Decimal:
    """Berat item yang masih harus dialokasikan (0 bila sudah penuh)."""
    rows = order_repo.allocations_of_item(db, item.id)
    allocated = sum((kg(r.qty_kg) for r in rows), Decimal("0"))
    if item.actual_qty_kg is not None:
        target = kg(item.actual_qty_kg)
    else:
        batch_ids = [r.batch_id for r in rows]
        lost = order_repo.shrinkage_total(db, order.order_id, batch_ids, item.id)
        target = kg(item.qty_kg) - kg(lost)
    return max(target - allocated, Decimal("0"))


def _candidates(db: Session, order: Order, item: OrderItem, ambient: float) -> list[Batch]:
    day = order.delivery_date or order.requested_delivery_date
    if day < clock.now().date():
        return []  # tanggal kirim sudah lewat: stok baru tidak boleh tersangkut di pesanan ini
    found = sellable_batches(db, item.category_code, day, ambient)
    return [b for b in found if b.floor_price_per_kg <= item.price_per_kg]


def _allocate(db: Session, item: OrderItem, batch: Batch, take: Decimal, now: datetime) -> None:
    """Satu baris per (item, batch): tambah ke baris lama bila sudah ada."""
    for row in order_repo.allocations_of_item(db, item.id):
        if row.batch_id == batch.batch_id:
            row.qty_kg = kg(row.qty_kg) + take
            return
    db.add(
        OrderItemAllocation(
            order_item_id=item.id, batch_id=batch.batch_id, qty_kg=take, created_at=now
        )
    )


def backfill_preorders(db: Session) -> None:
    """Mengalokasikan stok bebas ke PRE_ORDER yang belum penuh. Pemanggil yang commit."""
    now = clock.now()
    ambient = get_weather(now).temperature_c
    for order in order_repo.preorders_to_fill(db):
        for item in order_repo.items_of(db, order.order_id):
            need = shortage(db, order, item)
            if need <= 0:
                continue
            for batch in _candidates(db, order, item, ambient):
                take = min(need, kg(batch.available_kg))
                batch.available_kg = kg(batch.available_kg) - take
                batch.updated_at = now
                _allocate(db, item, batch, take, now)
                db.flush()
                need -= take
                if need <= 0:
                    break
