"""Tes mesin harga: floor BR-01, rekomendasi BR-18, margin BR-09, jadwal flash sale BR-21."""

import dataclasses
from decimal import Decimal

import pytest

from app.domain.config import DiscountTier, DomainConfig
from app.domain.errors import DomainRuleError
from app.domain.pricing import (
    PriceBelowFloorError,
    build_flash_sale_schedule,
    escalate_market_price,
    evaluate_final_price,
    exponential_smoothing,
    flash_tier_for,
    floor_price,
    forecast_premium_share,
    format_rupiah,
    hub_net_margin,
    recommend_price,
    round_half_up,
    selling_price,
)
from app.models.enums import Grade, ProductCategory

FLOOR_A = 35000  # 28000 + 7000 (farmer_price_reference A)
FLOOR_B = 27500  # 22000 + 5500 (farmer_price_reference B)


# --- pembulatan & format -------------------------------------------------------------------


def test_round_half_up_is_not_bankers_rounding() -> None:
    assert round_half_up(Decimal("0.5")) == 1
    assert round_half_up(Decimal("1.5")) == 2
    assert round_half_up(Decimal("2.5")) == 3  # pembulatan bankir akan menghasilkan 2
    assert round_half_up(2.5) == 3
    assert round_half_up("703.5") == 704
    assert round_half_up(Decimal("2.4999")) == 2


def test_format_rupiah_uses_dot_thousands() -> None:
    assert format_rupiah(35000) == "Rp35.000"
    assert format_rupiah(1234567) == "Rp1.234.567"
    assert format_rupiah(500) == "Rp500"


# --- floor & margin ------------------------------------------------------------------------


def test_floor_price_is_cost_plus_farmer_margin() -> None:
    assert floor_price(28000, 7000) == 35000


@pytest.mark.parametrize(("cost", "margin"), [(0, 7000), (28000, 0), (-1, 7000), (28000, -5)])
def test_floor_price_rejects_non_positive_inputs(cost: int, margin: int) -> None:
    with pytest.raises(DomainRuleError):
        floor_price(cost, margin)


def test_hub_net_margin_matches_contract_example() -> None:
    assert hub_net_margin(55000, 35000, 5000) == 15000


def test_hub_net_margin_may_be_negative() -> None:
    assert hub_net_margin(38000, 35000, 5000) == -2000


# --- forecast exponential smoothing --------------------------------------------------------


def test_exponential_smoothing_exact_value(cfg: DomainConfig) -> None:
    pr = cfg.pricing
    got = exponential_smoothing(pr.premium_share_history, pr.forecast_alpha)
    assert got == Decimal("0.597613")


def test_forecast_premium_share_is_rounded_to_4_decimals(cfg: DomainConfig) -> None:
    pr = cfg.pricing
    assert forecast_premium_share(pr.premium_share_history, pr.forecast_alpha) == Decimal("0.5976")


def test_exponential_smoothing_edge_cases() -> None:
    assert exponential_smoothing((Decimal("0.4"),), Decimal("0.3")) == Decimal("0.4")
    history = (Decimal("0.1"), Decimal("0.9"))
    assert exponential_smoothing(history, Decimal("1")) == Decimal(
        "0.9"
    )  # alpha 1 = nilai terakhir


# --- mekanisme eskalasi (satu fungsi, placeholder Yogi) ------------------------------------


def test_escalate_market_price_compounds() -> None:
    assert escalate_market_price(Decimal("1000"), 0, Decimal("5")) == Decimal("1000")
    assert escalate_market_price(Decimal("1000"), 2, Decimal("5")) == Decimal("1102.5")


# --- rekomendasi BR-18 ---------------------------------------------------------------------


def test_recommend_grade_a_matches_contract(cfg: DomainConfig) -> None:
    rec = recommend_price(Grade.A, FLOOR_A, cfg.pricing)
    assert rec.p_premium == Decimal("0.5976")
    assert rec.p_flash == Decimal("0.3024")
    assert rec.p_susut == Decimal("0.10")
    assert rec.market_reference_price_per_kg == 55000
    assert rec.adjusted_market_price_per_kg == 55000
    assert rec.p_flash_price_per_kg == 38500
    assert rec.recommended_price_per_kg == 38010  # contoh kontrak §6.2
    assert rec.escalation_steps == 0
    assert rec.is_feasible is True
    assert rec.is_at_floor_price is False
    assert rec.warnings == ()


def test_recommend_grade_b_triggers_escalation(cfg: DomainConfig) -> None:
    rec = recommend_price(Grade.B, FLOOR_B, cfg.pricing)
    assert rec.escalation_steps == 1  # tanpa eskalasi: 27.489,76 < 27.500
    assert rec.adjusted_market_price_per_kg == 44100  # 42000 * 1,05
    assert rec.p_flash_price_per_kg == 30870  # P_flash ikut dihitung ulang dari P baru
    assert rec.recommended_price_per_kg == 29189
    assert rec.recommended_price_per_kg >= FLOOR_B
    assert rec.is_feasible is True


def test_escalation_step_comes_from_yaml_config(cfg: DomainConfig) -> None:
    custom = dataclasses.replace(cfg.pricing, escalation_step_percent=Decimal("10"))
    rec = recommend_price(Grade.B, FLOOR_B, custom)
    assert rec.escalation_steps == 1
    assert rec.adjusted_market_price_per_kg == 46200  # 42000 * 1,10
    assert rec.recommended_price_per_kg > 29189


def test_escalation_exhausted_is_infeasible_and_clamped_to_floor(cfg: DomainConfig) -> None:
    custom = dataclasses.replace(cfg.pricing, escalation_max_iterations=0)
    rec = recommend_price(Grade.B, FLOOR_B, custom)
    assert rec.is_feasible is False
    assert rec.recommended_price_per_kg == FLOOR_B
    assert rec.is_at_floor_price is True
    assert rec.escalation_steps == 0
    assert rec.warnings
    assert "Rp27.500" in rec.warnings[0]


def test_escalation_exhausted_after_several_steps(cfg: DomainConfig) -> None:
    custom = dataclasses.replace(
        cfg.pricing,
        escalation_step_percent=Decimal("0.01"),  # +~Rp3,4 per langkah < selisih Rp10,24
        escalation_max_iterations=2,
    )
    rec = recommend_price(Grade.B, FLOOR_B, custom)
    assert rec.is_feasible is False
    assert rec.escalation_steps == 2
    assert rec.recommended_price_per_kg == FLOOR_B


@pytest.mark.parametrize("floor", range(20000, 70001, 5000))
def test_recommendation_is_never_below_floor(cfg: DomainConfig, floor: int) -> None:
    for grade in (Grade.A, Grade.B):
        rec = recommend_price(grade, floor, cfg.pricing)
        assert rec.recommended_price_per_kg >= floor


# --- harga final -------------------------------------------------------------------------


def test_final_price_below_floor_is_rejected_with_contract_message(cfg: DomainConfig) -> None:
    rec = recommend_price(Grade.A, FLOOR_A, cfg.pricing)
    with pytest.raises(PriceBelowFloorError) as exc:
        evaluate_final_price(34999, rec)
    assert str(exc.value) == "Harga jual tidak boleh di bawah harga dasar petani (Rp35.000)."
    assert isinstance(exc.value, DomainRuleError)


def test_final_price_equal_to_floor_is_accepted_and_flagged(cfg: DomainConfig) -> None:
    rec = recommend_price(Grade.A, FLOOR_A, cfg.pricing)
    check = evaluate_final_price(FLOOR_A, rec)
    assert check.final_price_per_kg == FLOOR_A
    assert check.is_at_floor_price is True


def test_final_price_above_recommendation_only_warns(cfg: DomainConfig) -> None:
    rec = recommend_price(Grade.A, FLOOR_A, cfg.pricing)
    check = evaluate_final_price(55000, rec)
    assert check.final_price_per_kg == 55000
    assert check.is_at_floor_price is False
    assert check.warnings == ("Harga final Rp55.000 berada di atas rekomendasi Rp38.010.",)


def test_final_price_below_recommendation_is_free_without_warning(cfg: DomainConfig) -> None:
    rec = recommend_price(Grade.A, FLOOR_A, cfg.pricing)
    check = evaluate_final_price(36000, rec)
    assert check.final_price_per_kg == 36000
    assert check.warnings == ()


def test_final_price_defaults_to_max_of_recommendation_and_floor(cfg: DomainConfig) -> None:
    rec = recommend_price(Grade.A, FLOOR_A, cfg.pricing)
    assert evaluate_final_price(None, rec).final_price_per_kg == 38010
    custom = dataclasses.replace(cfg.pricing, escalation_max_iterations=0)
    infeasible = recommend_price(Grade.B, FLOOR_B, custom)
    assert evaluate_final_price(None, infeasible).final_price_per_kg == FLOOR_B


# --- jadwal flash sale BR-21 ---------------------------------------------------------------


def test_flash_sale_schedule_matches_contract_example(cfg: DomainConfig) -> None:
    schedule = build_flash_sale_schedule(55000, FLOOR_A, cfg.pricing.flash_sale_tiers)
    got = [(t.max_hours, t.discount_percent, t.price_per_kg, t.is_at_floor_price) for t in schedule]
    assert got == [
        (24.0, Decimal("40"), 35000, True),  # 33.000 ditahan di floor
        (48.0, Decimal("30"), 38500, False),
        (96.0, Decimal("20"), 44000, False),
    ]


def test_schedule_never_below_floor_even_with_high_floor(cfg: DomainConfig) -> None:
    schedule = build_flash_sale_schedule(55000, 50000, cfg.pricing.flash_sale_tiers)
    assert all(t.price_per_kg >= 50000 for t in schedule)
    assert schedule[0].is_at_floor_price is True


def test_schedule_rounds_half_up() -> None:
    tiers = (DiscountTier(96.0, Decimal("30")),)
    schedule = build_flash_sale_schedule(1015, 1, tiers)  # 1015 * 0,7 = 710,5
    assert schedule[0].price_per_kg == 711  # pembulatan bankir akan menghasilkan 710


def test_flash_tier_for_picks_smallest_tier_at_or_above_remaining(cfg: DomainConfig) -> None:
    schedule = build_flash_sale_schedule(55000, FLOOR_A, cfg.pricing.flash_sale_tiers)
    assert flash_tier_for(24.0, schedule).max_hours == 24.0
    assert flash_tier_for(24.01, schedule).max_hours == 48.0
    assert flash_tier_for(48.0, schedule).max_hours == 48.0
    assert flash_tier_for(96.0, schedule).max_hours == 96.0
    assert flash_tier_for(-10.0, schedule).max_hours == 24.0
    assert flash_tier_for(200.0, schedule).max_hours == 96.0  # PREMIUM: tier tertinggi


def test_selling_price_by_remaining_life(cfg: DomainConfig) -> None:
    schedule = build_flash_sale_schedule(55000, FLOOR_A, cfg.pricing.flash_sale_tiers)

    def at(hours: float) -> tuple[ProductCategory, int]:
        return selling_price(hours, 55000, schedule, cfg.shelf_life)

    assert at(96.01) == (ProductCategory.PREMIUM, 55000)
    assert at(96.0) == (ProductCategory.FLASH_SALE, 44000)
    assert at(48.01) == (ProductCategory.FLASH_SALE, 44000)
    assert at(48.0) == (ProductCategory.FLASH_SALE, 38500)
    assert at(24.01) == (ProductCategory.FLASH_SALE, 38500)
    assert at(24.0) == (ProductCategory.FLASH_SALE, 35000)
    assert at(-3.0) == (ProductCategory.FLASH_SALE, 35000)
