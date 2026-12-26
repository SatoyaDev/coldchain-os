"""Tes pembangunan DomainConfig dari YAML (tidak ada angka domain tertanam di kode)."""

import copy
import dataclasses
from datetime import time
from decimal import Decimal

import pytest

from app.core.params import load_domain_params
from app.domain.config import DomainConfig, RouteRisk
from app.models.enums import Grade, MaturityLevel, ProductCategory, StorageRoute


def test_shelf_life_values_come_from_yaml(cfg: DomainConfig) -> None:
    sl = cfg.shelf_life
    assert sl.q10_coefficient == 2.5
    assert sl.reference_temp_c == 2.0
    assert sl.base_shelf_life_hours[MaturityLevel.SANGAT_MATANG] == 72.0
    assert sl.base_shelf_life_hours[MaturityLevel.CUKUP_MATANG] == 216.0
    assert sl.base_shelf_life_hours[MaturityLevel.SIAP_EKSPOR] == 240.0
    assert sl.flash_sale_threshold_hours == 96.0
    assert sl.min_remaining_on_arrival_hours == 24.0
    assert sl.max_hours_before_cold_storage == 6.0
    assert sl.transit_shelf_life_loss_hours == 8.0


def test_pricing_values_and_sorted_tiers(cfg: DomainConfig) -> None:
    pr = cfg.pricing
    assert pr.normal_price_per_kg[Grade.A] == 55000
    assert pr.export_price_per_kg[Grade.B] == 36000
    assert [(t.max_hours, t.discount_percent) for t in pr.flash_sale_tiers] == [
        (24.0, Decimal("40")),
        (48.0, Decimal("30")),
        (96.0, Decimal("20")),
    ]
    assert pr.p_susut == Decimal("0.10")
    assert pr.c_logistik_per_kg == 5000
    assert pr.c_operasional_per_kg == 1500
    assert pr.cold_storage_fee_per_kg_per_day == 2000
    assert pr.forecast_alpha == Decimal("0.3")
    assert pr.premium_share_history == tuple(
        Decimal(x) for x in ("0.55", "0.62", "0.58", "0.65", "0.60")
    )
    assert pr.escalation_step_percent == Decimal("5.0")
    assert pr.escalation_max_iterations == 20


def test_tiers_sorted_even_if_yaml_unsorted() -> None:
    params = load_domain_params()
    params["pricing"]["flash_sale_discount_tiers"]["tiers"].reverse()
    built = DomainConfig.from_params(params)
    assert [t.max_hours for t in built.pricing.flash_sale_tiers] == [24.0, 48.0, 96.0]


def test_allocation_orders_planning_values(cfg: DomainConfig) -> None:
    al = cfg.allocation
    assert al.allowed_routes[MaturityLevel.SANGAT_MATANG] == (
        StorageRoute.LANGSUNG_JUAL,
        StorageRoute.COLD_STORAGE,
    )
    assert al.allowed_routes[MaturityLevel.CUKUP_MATANG][0] == StorageRoute.COLD_STORAGE
    assert al.allowed_routes[MaturityLevel.SIAP_EKSPOR] == (
        StorageRoute.EKSPOR,
        StorageRoute.COLD_STORAGE,
    )
    assert al.tie_margin_percent == Decimal("5.0")
    assert al.risk_low_min_hours == 96.0
    assert al.risk_medium_min_hours == 48.0
    assert al.risk_multiplier[RouteRisk.RENDAH] == Decimal("1.0")
    assert al.risk_multiplier[RouteRisk.SEDANG] == Decimal("0.8")
    assert al.risk_multiplier[RouteRisk.TINGGI] == Decimal("0.5")

    assert cfg.orders.default_delivery_time == time(9, 0)
    assert cfg.orders.route_delivery_deadline == time(17, 0)
    assert cfg.orders.min_lead_time_days[ProductCategory.PREMIUM] == 2
    assert cfg.orders.min_lead_time_days[ProductCategory.FLASH_SALE] == 0
    assert cfg.planning.export_default_handover_days == 1
    assert cfg.planning.export_handover_time == time(10, 0)
    assert cfg.planning.planning_horizon_hours == 24.0


def test_config_is_frozen(cfg: DomainConfig) -> None:
    with pytest.raises(dataclasses.FrozenInstanceError):
        cfg.shelf_life.q10_coefficient = 1.0  # type: ignore[misc]


def test_from_params_changes_follow_yaml_and_do_not_mutate_input() -> None:
    params = load_domain_params()
    params["shelf_life"]["q10_coefficient"]["value"] = 3.0
    snapshot = copy.deepcopy(params)

    built = DomainConfig.from_params(params)

    assert built.shelf_life.q10_coefficient == 3.0
    assert params == snapshot
