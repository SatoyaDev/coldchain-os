"""Sisa umur tersimpan per batch dan penentuan ulang harga (BR-02, BR-06, BR-21).

Sisa umur dimajukan bertahap: ``sisa_baru = sisa - jam * q10^((suhu - ref)/10)`` dengan suhu
sesuai lokasi saat jam itu berlalu (hub/perjalanan = cuaca; cold storage = suhu fasilitas).
Batch ``EKSPOR`` menampilkan ``remaining_shelf_life_hours = null`` tetapi tetap dilacak di
``phase_1_estimated_remaining_hours``.

Harga: ``PREMIUM`` = harga final; ``FLASH_SALE`` = tier jadwal. Harga ``MANUAL`` tidak ditimpa.
"""

from collections.abc import Sequence
from decimal import Decimal
from typing import Any

from app.core.params import load_domain_config
from app.domain.pricing import (
    FlashSaleTier,
    build_flash_sale_schedule,
    flash_tier_for,
    selling_price,
)
from app.domain.shelf_life import categorize, project_remaining
from app.models import Batch
from app.models.enums import BatchLocation, PredictionMethod, PriceSource, StorageRoute

_AT_AMBIENT = (BatchLocation.HUB, BatchLocation.DALAM_PERJALANAN)


def _number(value: float | Decimal) -> int | float:
    number = float(value)
    return int(number) if number.is_integer() else number


def tier_to_dict(tier: FlashSaleTier) -> dict[str, Any]:
    return {
        "max_hours": _number(tier.max_hours),
        "discount_percent": _number(tier.discount_percent),
        "price_per_kg": tier.price_per_kg,
        "is_at_floor_price": tier.is_at_floor_price,
    }


def new_schedule(final_price: int, floor_price: int) -> list[dict[str, Any]]:
    """Snapshot ``flash_sale_schedule`` dari harga final (BR-21)."""
    tiers = load_domain_config().pricing.flash_sale_tiers
    return [tier_to_dict(t) for t in build_flash_sale_schedule(final_price, floor_price, tiers)]


def stored_schedule(rows: Sequence[dict[str, Any]]) -> list[FlashSaleTier]:
    """Jadwal tersimpan -> objek domain, diurutkan naik (syarat ``flash_tier_for``)."""
    tiers = [
        FlashSaleTier(
            max_hours=float(row["max_hours"]),
            discount_percent=Decimal(str(row["discount_percent"])),
            price_per_kg=int(row["price_per_kg"]),
            is_at_floor_price=bool(row["is_at_floor_price"]),
        )
        for row in rows
    ]
    return sorted(tiers, key=lambda t: t.max_hours)


def current_remaining(batch: Batch) -> float:
    """Sisa umur saat ini (jam), termasuk untuk batch EKSPOR."""
    if batch.remaining_shelf_life_hours is not None:
        return batch.remaining_shelf_life_hours
    return batch.phase_1_estimated_remaining_hours or 0.0


def location_temp(batch: Batch, ambient_temp_c: float) -> float:
    """Suhu lingkungan batch saat ini."""
    if batch.current_location == BatchLocation.COLD_STORAGE and batch.cold_storage:
        return batch.cold_storage.current_temp_c
    return ambient_temp_c


def reprice(batch: Batch) -> None:
    """Menyetel kategori, harga flash sale, dan harga jual sesuai sisa umur."""
    if batch.storage_route == StorageRoute.EKSPOR:
        batch.category = None
        batch.flash_sale_price_per_kg = None
        batch.flash_sale_schedule = None
        batch.recommended_price_per_kg = batch.normal_price_per_kg
        return
    cfg = load_domain_config().shelf_life
    remaining = current_remaining(batch)
    if not batch.flash_sale_schedule:
        batch.flash_sale_schedule = new_schedule(
            batch.normal_price_per_kg, batch.floor_price_per_kg
        )
    schedule = stored_schedule(batch.flash_sale_schedule)
    batch.category = categorize(remaining, cfg)
    batch.flash_sale_price_per_kg = flash_tier_for(remaining, schedule).price_per_kg
    if batch.price_source != PriceSource.MANUAL:
        _, batch.recommended_price_per_kg = selling_price(
            remaining, batch.normal_price_per_kg, schedule, cfg
        )


def advance(batch: Batch, hours: float, ambient_temp_c: float) -> None:
    """Mengurangi sisa umur sesuai lokasi selama ``hours`` jam (BR-06)."""
    cfg = load_domain_config().shelf_life
    at_ambient = batch.current_location in _AT_AMBIENT
    if not at_ambient and batch.current_location != BatchLocation.COLD_STORAGE:
        return  # sudah di pembeli/armada: tidak lagi dipantau
    temp = location_temp(batch, ambient_temp_c)
    remaining = project_remaining(current_remaining(batch), hours, temp, cfg)
    if at_ambient:
        batch.phase_1_hours_outside = (batch.phase_1_hours_outside or 0.0) + hours
        batch.phase_1_estimated_remaining_hours = remaining
    else:
        batch.phase_2_hours_in_storage = (batch.phase_2_hours_in_storage or 0.0) + hours
        batch.phase_2_prediction_method = PredictionMethod.Q10_FORMULA
    if batch.storage_route != StorageRoute.EKSPOR:
        batch.remaining_shelf_life_hours = remaining
    reprice(batch)
