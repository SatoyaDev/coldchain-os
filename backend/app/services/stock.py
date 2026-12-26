"""Stok layak jual per produk dan harga satuannya (BR-01, BR-23, BR-26).

Dipakai bersama oleh katalog, pesanan reguler, dan *backfill* ``PRE_ORDER``.

* Sisa umur diproyeksikan ke ``tanggal kirim + default_delivery_time`` pada suhu lokasi
  batch sekarang, lalu diuji ``is_sellable`` (yang memotong susut transit).
* Urutan FEFO: sisa umur terpendek dulu, lalu ``batch_id``.
* Harga satuan = ``max(rata-rata tertimbang stok, floor tertinggi batch sumber)``. Rata-rata
  saja bisa jatuh di bawah floor batch termahal, sehingga batch itu terjual rugi bagi petani.
"""

from collections.abc import Sequence
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_config
from app.domain.pricing import round_half_up
from app.domain.shelf_life import hours_between, is_sellable, project_remaining
from app.models import Batch
from app.models.enums import BatchStatus, CategoryCode, Grade, ProductCategory
from app.repositories import batch as batch_repo
from app.services.shelf_state import current_remaining, location_temp

_CENT = Decimal("0.01")


def kg(value: Decimal | float) -> Decimal:
    """Kuantisasi berat ke 0,01 kg (SQLite membaca Numeric sebagai float)."""
    return Decimal(str(value)).quantize(_CENT)


def split_category(code: CategoryCode) -> tuple[ProductCategory, Grade]:
    """``PREMIUM_GRADE_A`` -> (``PREMIUM``, ``A``)."""
    category, grade = CategoryCode(code).value.rsplit("_GRADE_", 1)
    return ProductCategory(category), Grade(grade)


def sellable_batches(db: Session, code: CategoryCode, day: date, ambient: float) -> list[Batch]:
    """Batch katalog yang masih layak jual bila diantar pada ``day``, urut FEFO."""
    cfg = load_domain_config()
    category, grade = split_category(code)
    delivery = datetime.combine(day, cfg.orders.default_delivery_time, tzinfo=clock.WITA_TZ)
    hours = max(hours_between(clock.now(), delivery), 0.0)
    found = [
        b
        for b in batch_repo.list_all(db, status=BatchStatus.TERSEDIA_DI_KATALOG)
        if b.available_kg > 0
        and b.category == category
        and b.grade == grade
        and is_sellable(
            project_remaining(
                current_remaining(b), hours, location_temp(b, ambient), cfg.shelf_life
            ),
            cfg.shelf_life,
        )
    ]
    return sorted(found, key=lambda b: (current_remaining(b), b.batch_id))


def weighted_price(batches: Sequence[Batch], column: str) -> int:
    """Harga tertimbang stok bebas, tidak pernah di bawah floor tertinggi sumbernya (BR-01)."""
    total = sum((kg(b.available_kg) for b in batches), Decimal("0"))
    value = sum((kg(b.available_kg) * getattr(b, column) for b in batches), Decimal("0"))
    floor = max(b.floor_price_per_kg for b in batches)
    return max(round_half_up(value / total), floor)
