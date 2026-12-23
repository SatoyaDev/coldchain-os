"""Tes mesin umur simpan Q10 dua fase, kategori BR-02, dan umur layak jual BR-23."""

import dataclasses
from datetime import UTC, datetime, timedelta

import pytest

from app.core.clock import WITA_TZ
from app.domain.config import DomainConfig
from app.domain.shelf_life import (
    Phase,
    categorize,
    decay_rate,
    hours_between,
    is_sellable,
    project_remaining,
    remaining_after_phases,
    sellable_until,
)
from app.models.enums import MaturityLevel, ProductCategory

AMBIENT = 21.5  # suhu fallback BMKG (YAML bmkg_fallback)
RATE_AMBIENT = 2.5**1.95  # = 5.9701...
NOW = datetime(2026, 12, 19, 12, 0, tzinfo=WITA_TZ)


def test_decay_rate_is_one_at_reference_temp(cfg: DomainConfig) -> None:
    assert decay_rate(2.0, cfg.shelf_life) == pytest.approx(1.0)


def test_decay_rate_multiplies_by_q10_per_10_degrees(cfg: DomainConfig) -> None:
    assert decay_rate(12.0, cfg.shelf_life) == pytest.approx(2.5)
    assert decay_rate(AMBIENT, cfg.shelf_life) == pytest.approx(5.9701, rel=1e-4)


def test_remaining_without_phases_equals_base(cfg: DomainConfig) -> None:
    assert remaining_after_phases(MaturityLevel.CUKUP_MATANG, [], cfg.shelf_life) == 216.0


def test_remaining_two_phases(cfg: DomainConfig) -> None:
    phases = [Phase(hours=3.5, temp_c=AMBIENT), Phase(hours=10.0, temp_c=2.0)]
    expected = 216.0 - 3.5 * RATE_AMBIENT - 10.0 * 1.0
    got = remaining_after_phases(MaturityLevel.CUKUP_MATANG, phases, cfg.shelf_life)
    assert got == pytest.approx(expected)


def test_project_remaining_is_not_clamped(cfg: DomainConfig) -> None:
    # Kontrak BR-24: LANGSUNG_JUAL CUKUP_MATANG pada H+2 di suhu hub = sekitar -70,6 jam.
    got = project_remaining(216.0, 48.0, AMBIENT, cfg.shelf_life)
    assert got == pytest.approx(-70.57, abs=0.01)


def test_categorize_boundaries(cfg: DomainConfig) -> None:
    sl = cfg.shelf_life
    assert categorize(96.0, sl) == ProductCategory.FLASH_SALE  # tepat 96 jam: <= ambang
    assert categorize(96.01, sl) == ProductCategory.PREMIUM
    assert categorize(0.0, sl) == ProductCategory.FLASH_SALE
    assert categorize(-5.0, sl) == ProductCategory.FLASH_SALE


def test_is_sellable_boundary(cfg: DomainConfig) -> None:
    # sisa - susut transit (8) harus >= 24, jadi batas = 32 jam.
    assert is_sellable(32.0, cfg.shelf_life) is True
    assert is_sellable(31.99, cfg.shelf_life) is False
    assert is_sellable(-70.6, cfg.shelf_life) is False


def test_sellable_until_at_hub_consistent_with_is_sellable(cfg: DomainConfig) -> None:
    sl = cfg.shelf_life
    until = sellable_until(NOW, 72.0, AMBIENT, sl)
    assert until is not None
    hours = hours_between(NOW, until)
    assert hours == pytest.approx((72.0 - 8.0 - 24.0) / RATE_AMBIENT)
    assert is_sellable(project_remaining(72.0, hours - 0.01, AMBIENT, sl), sl)
    assert not is_sellable(project_remaining(72.0, hours + 0.01, AMBIENT, sl), sl)


def test_sellable_until_in_cold_storage_is_much_later(cfg: DomainConfig) -> None:
    until = sellable_until(NOW, 170.0, 2.0, cfg.shelf_life)
    assert until == NOW + timedelta(hours=170.0 - 8.0 - 24.0)


def test_sellable_until_none_when_already_not_sellable(cfg: DomainConfig) -> None:
    assert sellable_until(NOW, 31.0, AMBIENT, cfg.shelf_life) is None


def test_sellable_until_is_wita_and_accepts_naive_now(cfg: DomainConfig) -> None:
    naive = datetime(2026, 12, 19, 12, 0)
    until = sellable_until(naive, 170.0, 2.0, cfg.shelf_life)
    assert until is not None
    assert until.utcoffset() == timedelta(hours=8)


def test_hours_between() -> None:
    assert hours_between(NOW, NOW + timedelta(minutes=90)) == pytest.approx(1.5)
    assert hours_between(NOW, NOW - timedelta(hours=2)) == pytest.approx(-2.0)


# =============================================================================================
# Pass perbaikan tinjauan Gemini
# =============================================================================================


def test_behavior_follows_replaced_config_values(cfg: DomainConfig) -> None:
    sl = cfg.shelf_life
    assert decay_rate(12.0, dataclasses.replace(sl, q10_coefficient=3.0)) == pytest.approx(3.0)
    assert decay_rate(12.0, dataclasses.replace(sl, reference_temp_c=12.0)) == pytest.approx(1.0)

    no_loss = dataclasses.replace(sl, transit_shelf_life_loss_hours=0.0)
    assert is_sellable(24.0, no_loss) is True
    assert is_sellable(24.0, sl) is False

    strict = dataclasses.replace(sl, min_remaining_on_arrival_hours=48.0)  # batas = 56 jam
    assert is_sellable(56.0, strict) is True
    assert is_sellable(55.99, strict) is False

    wide = dataclasses.replace(sl, flash_sale_threshold_hours=120.0)
    assert categorize(100.0, wide) == ProductCategory.FLASH_SALE
    assert categorize(100.0, sl) == ProductCategory.PREMIUM


def test_sellable_until_treats_naive_as_wita_not_utc(cfg: DomainConfig) -> None:
    naive = datetime(2026, 12, 19, 12, 0)
    as_wita = sellable_until(naive, 170.0, 2.0, cfg.shelf_life)
    as_utc = sellable_until(naive.replace(tzinfo=UTC), 170.0, 2.0, cfg.shelf_life)
    assert as_wita == datetime(2026, 12, 19, 12, 0, tzinfo=WITA_TZ) + timedelta(hours=138)
    assert as_utc == datetime(2026, 12, 19, 20, 0, tzinfo=WITA_TZ) + timedelta(hours=138)
    assert as_wita != as_utc


@pytest.mark.parametrize("bad_q10", [0.0, -2.5, float("inf"), float("nan")])
def test_decay_rate_rejects_invalid_q10(cfg: DomainConfig, bad_q10: float) -> None:
    broken = dataclasses.replace(cfg.shelf_life, q10_coefficient=bad_q10)
    with pytest.raises(ValueError, match="q10_coefficient"):
        decay_rate(AMBIENT, broken)
