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
from app.core.params import load_domain_config
from app.domain.shelf_life import hours_between, is_sellable, project_remaining
from app.models import Batch, Order, OrderItem, OrderItemAllocation
from app.models.enums import BatchStatus, CategoryCode
from app.repositories import batch as batch_repo
from app.repositories import order as order_repo
from app.services.shelf_state import current_remaining, location_temp
from app.services.weather import get_weather

_CENT = Decimal("0.01")


def kg(value: Decimal | float) -> Decimal:
    """Kuantisasi berat ke 0,01 kg (SQLite membaca Numeric sebagai float)."""
    return Decimal(str(value)).quantize(_CENT)


def _shortage(db: Session, order: Order, item: OrderItem) -> Decimal:
    rows = order_repo.allocations_of_item(db, item.id)
    allocated = sum((kg(r.qty_kg) for r in rows), Decimal("0"))
    if item.actual_qty_kg is not None:
        target = kg(item.actual_qty_kg)
    else:
        lost = order_repo.shrinkage_total(db, order.order_id, [r.batch_id for r in rows])
        target = kg(item.qty_kg) - kg(lost)
    return max(target - allocated, Decimal("0"))


def _candidates(db: Session, order: Order, item: OrderItem, ambient: float) -> list[Batch]:
    cfg = load_domain_config()
    category, grade = CategoryCode(item.category_code).value.rsplit("_GRADE_", 1)
    day = order.delivery_date or order.requested_delivery_date
    delivery = datetime.combine(day, cfg.orders.default_delivery_time, tzinfo=clock.WITA_TZ)
    hours = max(hours_between(clock.now(), delivery), 0.0)
    found = [
        b
        for b in batch_repo.list_all(db, status=BatchStatus.TERSEDIA_DI_KATALOG)
        if b.available_kg > 0
        and b.category == category
        and b.grade == grade
        and b.floor_price_per_kg <= item.price_per_kg
        and is_sellable(
            project_remaining(
                current_remaining(b), hours, location_temp(b, ambient), cfg.shelf_life
            ),
            cfg.shelf_life,
        )
    ]
    return sorted(found, key=lambda b: (current_remaining(b), b.batch_id))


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
            need = _shortage(db, order, item)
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
