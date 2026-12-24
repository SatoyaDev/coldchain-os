"""Kasus batas domain (S5-09): pembulatan, pickup, kategori, dan layak jual."""

from datetime import datetime, timedelta
from decimal import Decimal

from app.core.clock import WITA_TZ
from app.domain.allocation import pickup_deadline_to_cold_storage
from app.domain.config import DomainConfig
from app.domain.pricing import round_half_up
from app.domain.shelf_life import (
    Phase,
    categorize,
    remaining_after_phases,
    sellable_until,
)
from app.models.enums import MaturityLevel, ProductCategory

NOW = datetime(2026, 12, 19, 12, 0, tzinfo=WITA_TZ)


def test_round_half_up_moves_negative_half_away_from_zero() -> None:
    assert round_half_up(Decimal("-2.5")) == -3
    assert round_half_up(Decimal("2.5")) == 3


def test_pickup_to_cold_storage_is_exactly_six_hours_after_intake(cfg: DomainConfig) -> None:
    assert cfg.shelf_life.max_hours_before_cold_storage == 6.0
    deadline = pickup_deadline_to_cold_storage(NOW, NOW, cfg.shelf_life)
    assert deadline == NOW + timedelta(hours=6)
    late = NOW + timedelta(hours=6, minutes=1)
    assert pickup_deadline_to_cold_storage(NOW, late, cfg.shelf_life) == late


def test_remaining_hours_crosses_flash_sale_threshold(cfg: DomainConfig) -> None:
    shelf = cfg.shelf_life
    ref = shelf.reference_temp_c
    base = shelf.base_shelf_life_hours[MaturityLevel.CUKUP_MATANG]
    threshold = shelf.flash_sale_threshold_hours

    def _after(hours: float) -> float:
        return remaining_after_phases(MaturityLevel.CUKUP_MATANG, [Phase(hours, ref)], shelf)

    assert categorize(_after(base - threshold - 0.1), shelf) == ProductCategory.PREMIUM
    assert categorize(_after(base - threshold), shelf) == ProductCategory.FLASH_SALE
    assert _after(base + 5) <= 0


def test_sellable_until_at_exactly_32_hours_is_now(cfg: DomainConfig) -> None:
    """32 jam = sisa minimum saat tiba (24) + susut perjalanan (8)."""
    shelf = cfg.shelf_life
    assert shelf.min_remaining_on_arrival_hours + shelf.transit_shelf_life_loss_hours == 32.0
    assert sellable_until(NOW, 32.0, shelf.reference_temp_c, shelf) == NOW
    assert sellable_until(NOW, 31.9, shelf.reference_temp_c, shelf) is None
