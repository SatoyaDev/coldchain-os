"""Tes validasi aturan YAML pada loader (catatan Gemini no. 4 + tambahan Parama)."""

import copy
from typing import Any

import pytest

from app.core.params import (
    clear_params_cache,
    load_domain_params,
    validate_domain_params,
)


@pytest.fixture
def params() -> dict[str, Any]:
    clear_params_cache()
    return load_domain_params()


def test_shipped_yaml_is_valid(params: dict[str, Any]) -> None:
    validate_domain_params(params)  # tidak boleh melempar


def test_validation_does_not_mutate_input(params: dict[str, Any]) -> None:
    snapshot = copy.deepcopy(params)
    validate_domain_params(params)
    assert params == snapshot


# --- forecast p_premium -------------------------------------------------------------------


def test_history_value_above_one_is_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["sales_forecast"]["premium_share_history"]["values"] = [0.5, 1.2]
    with pytest.raises(ValueError, match="premium_share_history"):
        validate_domain_params(params)


def test_history_negative_value_is_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["sales_forecast"]["premium_share_history"]["values"] = [-0.1, 0.5]
    with pytest.raises(ValueError, match="premium_share_history"):
        validate_domain_params(params)


def test_empty_history_is_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["sales_forecast"]["premium_share_history"]["values"] = []
    with pytest.raises(ValueError, match="premium_share_history"):
        validate_domain_params(params)


@pytest.mark.parametrize("alpha", [0, -0.2, 1.5])
def test_alpha_out_of_range_is_rejected(params: dict[str, Any], alpha: float) -> None:
    params["pricing"]["sales_forecast"]["alpha"]["value"] = alpha
    with pytest.raises(ValueError, match="alpha"):
        validate_domain_params(params)


def test_p_premium_above_one_minus_p_susut_is_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["upper_bound_formula"]["p_susut"]["value"] = 0.5
    params["pricing"]["sales_forecast"]["premium_share_history"]["values"] = [0.9, 0.9]
    with pytest.raises(ValueError, match="p_premium"):
        validate_domain_params(params)


def test_p_susut_out_of_range_is_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["upper_bound_formula"]["p_susut"]["value"] = 1.2
    with pytest.raises(ValueError, match="p_susut"):
        validate_domain_params(params)


# --- tier diskon -------------------------------------------------------------------------


def test_top_tier_must_equal_flash_sale_threshold(params: dict[str, Any]) -> None:
    params["shelf_life"]["flash_sale_threshold_hours"]["value"] = 120.0
    with pytest.raises(ValueError, match="flash_sale_threshold_hours"):
        validate_domain_params(params)


def test_duplicate_tier_max_hours_is_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["flash_sale_discount_tiers"]["tiers"][1]["max_hours"] = 24
    with pytest.raises(ValueError, match="duplikat"):
        validate_domain_params(params)


@pytest.mark.parametrize("bad", [0, -24])
def test_tier_max_hours_must_be_positive(params: dict[str, Any], bad: int) -> None:
    params["pricing"]["flash_sale_discount_tiers"]["tiers"][0]["max_hours"] = bad
    with pytest.raises(ValueError, match="lebih dari 0"):
        validate_domain_params(params)


def test_tier_discount_out_of_range_is_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["flash_sale_discount_tiers"]["tiers"][0]["discount_percent"] = 120
    with pytest.raises(ValueError, match="discount_percent"):
        validate_domain_params(params)


def test_empty_tiers_are_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["flash_sale_discount_tiers"]["tiers"] = []
    with pytest.raises(ValueError, match="tidak boleh kosong"):
        validate_domain_params(params)


# --- allowed_routes ----------------------------------------------------------------------


def test_unknown_route_is_rejected(params: dict[str, Any]) -> None:
    params["allocation"]["allowed_routes"]["CUKUP_MATANG"] = ["COLD_STORAGE", "TERBANG"]
    with pytest.raises(ValueError, match="tidak dikenal"):
        validate_domain_params(params)


def test_empty_route_list_is_rejected(params: dict[str, Any]) -> None:
    params["allocation"]["allowed_routes"]["SIAP_EKSPOR"] = []
    with pytest.raises(ValueError, match="tidak boleh kosong"):
        validate_domain_params(params)


def test_missing_maturity_key_is_rejected(params: dict[str, Any]) -> None:
    del params["allocation"]["allowed_routes"]["SANGAT_MATANG"]
    with pytest.raises(ValueError, match="harus memuat"):
        validate_domain_params(params)


def test_loader_rejects_invalid_file(tmp_path: Any) -> None:
    """Validasi dijalankan oleh loader, bukan hanya oleh pemanggil manual."""
    import yaml

    from app.core.params import load_domain_params as load

    data = load_domain_params()
    data["allocation"]["allowed_routes"]["CUKUP_MATANG"] = []
    target = tmp_path / "bad.yaml"
    target.write_text(yaml.safe_dump(data), encoding="utf-8")
    clear_params_cache()
    with pytest.raises(ValueError, match="allowed_routes"):
        load(target)


# =============================================================================================
# Pass perbaikan tinjauan Gemini
# =============================================================================================


def test_nan_value_is_rejected(params: dict[str, Any]) -> None:
    params["shelf_life"]["q10_coefficient"]["value"] = float("nan")
    with pytest.raises(ValueError, match="tidak hingga"):
        validate_domain_params(params)


def test_inf_value_in_list_is_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["sales_forecast"]["premium_share_history"]["values"] = [0.5, float("inf")]
    with pytest.raises(ValueError, match="tidak hingga"):
        validate_domain_params(params)


def test_inf_price_is_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["normal_price_per_kg"]["A"]["value"] = float("inf")
    with pytest.raises(ValueError, match="tidak hingga"):
        validate_domain_params(params)


def test_string_fields_are_not_checked_for_finiteness(params: dict[str, Any]) -> None:
    params["bmkg_fallback"]["adm4_code"]["value"] = "nan"
    validate_domain_params(params)  # string bukan nilai numerik


@pytest.mark.parametrize("bad", [0, -1.5])
def test_q10_must_be_positive(params: dict[str, Any], bad: float) -> None:
    params["shelf_life"]["q10_coefficient"]["value"] = bad
    with pytest.raises(ValueError, match="q10_coefficient"):
        validate_domain_params(params)


def test_base_shelf_life_must_be_positive(params: dict[str, Any]) -> None:
    params["shelf_life"]["base_shelf_life_hours"]["CUKUP_MATANG"]["value"] = 0
    with pytest.raises(ValueError, match="base_shelf_life_hours"):
        validate_domain_params(params)


def test_negative_tie_margin_is_rejected(params: dict[str, Any]) -> None:
    params["allocation"]["tie_margin_percent"]["value"] = -1
    with pytest.raises(ValueError, match="tie_margin_percent"):
        validate_domain_params(params)


@pytest.mark.parametrize("bad", [-1, 100.5])
def test_reference_flash_discount_must_be_within_0_100(params: dict[str, Any], bad: float) -> None:
    params["pricing"]["upper_bound_formula"]["p_flash_reference_discount_percent"]["value"] = bad
    with pytest.raises(ValueError, match="p_flash_reference_discount_percent"):
        validate_domain_params(params)


def test_negative_escalation_step_is_rejected(params: dict[str, Any]) -> None:
    params["pricing"]["price_escalation"]["step_percent"]["value"] = -1
    with pytest.raises(ValueError, match="escalation_step_percent"):
        validate_domain_params(params)


def test_negative_escalation_iterations_rejected_but_zero_is_valid(params: dict[str, Any]) -> None:
    params["pricing"]["price_escalation"]["max_iterations"]["value"] = 0
    validate_domain_params(params)  # nol sah: eskalasi dimatikan
    params["pricing"]["price_escalation"]["max_iterations"]["value"] = -1
    with pytest.raises(ValueError, match="escalation_max_iterations"):
        validate_domain_params(params)


def test_duplicate_routes_are_rejected(params: dict[str, Any]) -> None:
    params["allocation"]["allowed_routes"]["CUKUP_MATANG"] = ["COLD_STORAGE", "COLD_STORAGE"]
    with pytest.raises(ValueError, match="duplikat"):
        validate_domain_params(params)


def test_foreign_maturity_key_is_rejected(params: dict[str, Any]) -> None:
    params["allocation"]["allowed_routes"]["MATANG_PALSU"] = ["COLD_STORAGE"]
    with pytest.raises(ValueError, match="tidak dikenal"):
        validate_domain_params(params)


def test_risk_levels_must_be_ordered(params: dict[str, Any]) -> None:
    params["allocation"]["risk_levels"]["low_min_hours"]["value"] = 40.0  # < medium (48)
    with pytest.raises(ValueError, match="risk_levels"):
        validate_domain_params(params)


@pytest.mark.parametrize("bad", [0, -0.5])
def test_risk_multiplier_must_be_positive(params: dict[str, Any], bad: float) -> None:
    params["allocation"]["risk_multiplier"]["SEDANG"]["value"] = bad
    with pytest.raises(ValueError, match="risk_multiplier"):
        validate_domain_params(params)


def test_forecast_method_must_match_implementation(params: dict[str, Any]) -> None:
    params["pricing"]["sales_forecast"]["method"] = "HOLT_WINTERS"
    with pytest.raises(ValueError, match="sales_forecast.method"):
        validate_domain_params(params)


def test_missing_required_key_becomes_indonesian_value_error(params: dict[str, Any]) -> None:
    del params["allocation"]["tie_margin_percent"]
    with pytest.raises(ValueError, match="kunci wajib"):
        validate_domain_params(params)


def test_wrong_type_in_history_becomes_indonesian_value_error(params: dict[str, Any]) -> None:
    params["pricing"]["sales_forecast"]["premium_share_history"]["values"] = 5
    with pytest.raises(ValueError, match="tidak valid"):
        validate_domain_params(params)


def test_wrong_type_in_allowed_routes_becomes_indonesian_value_error(
    params: dict[str, Any],
) -> None:
    params["allocation"]["allowed_routes"] = None
    with pytest.raises(ValueError, match="tidak valid"):
        validate_domain_params(params)


def test_forecast_uses_unrounded_value_for_upper_bound(params: dict[str, Any]) -> None:
    """0,90004 dibulatkan 0,9000 (lolos) padahal melebihi 1 - p_susut = 0,9: harus ditolak."""
    params["pricing"]["sales_forecast"]["premium_share_history"]["values"] = [0.90004, 0.90004]
    with pytest.raises(ValueError, match="p_premium"):
        validate_domain_params(params)
