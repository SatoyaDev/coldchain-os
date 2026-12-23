import pytest

from app.core.params import clear_params_cache, load_domain_params, load_route_matrix


@pytest.fixture(autouse=True)
def _bersihkan_cache_params():
    """Pastikan modifikasi di satu tes tidak bocor ke tes lain lewat cache YAML."""
    clear_params_cache()
    yield
    clear_params_cache()


def test_load_domain_params_sections() -> None:
    params = load_domain_params()

    assert params["meta"]["version"].startswith("5.0")
    assert len(params["vehicles"]["items"]) == 3
    assert len(params["cold_storages"]["items"]) == 1
    assert params["cold_storages"]["items"][0]["capacity_used_kg_initial"] == 65.0
    assert params["simulation"]["initial_simulated_now"] == "2026-12-19T12:00:00+08:00"
    assert "A" in params["pricing"]["farmer_price_reference"]
    assert "B" in params["pricing"]["farmer_price_reference"]
    assert "impact" in params
    assert "baseline_food_loss_rate_percent" in params["impact"]
    assert "baseline_farmer_price_per_kg" in params["impact"]


def test_load_route_matrix_sections() -> None:
    matrix = load_route_matrix()

    assert matrix["metadata"]["default_stop_dwell_minutes"] == 15
    assert len(matrix["locations"]) == 6
    assert len(matrix["routes"]) == 15
    location_ids = {loc["location_id"] for loc in matrix["locations"]}
    assert {
        "LOC-HUB-01",
        "LOC-CS-01",
        "LOC-EXP-01",
        "LOC-PBL-01",
        "LOC-PBL-02",
        "LOC-PBL-03",
    } == location_ids


def test_route_matrix_symmetric_lookup() -> None:
    matrix = load_route_matrix()
    lookup = matrix["route_lookup"]

    forward = lookup[("LOC-HUB-01", "LOC-CS-01")]
    reverse = lookup[("LOC-CS-01", "LOC-HUB-01")]
    assert forward == reverse
    assert forward["distance_km"] == 32
    assert forward["duration_minutes"] == 55


def test_load_domain_params_returns_independent_copy() -> None:
    """Catatan Gemini no. 1: memodifikasi hasil tidak boleh mencemari cache @lru_cache."""
    first = load_domain_params()
    first["shelf_life"]["q10_coefficient"]["value"] = 99.0
    first["vehicles"]["items"].clear()

    second = load_domain_params()

    assert second is not first
    assert second["shelf_life"]["q10_coefficient"]["value"] == 2.5
    assert len(second["vehicles"]["items"]) == 3


def test_load_route_matrix_returns_independent_copy() -> None:
    first = load_route_matrix()
    first["route_lookup"][("LOC-HUB-01", "LOC-CS-01")]["distance_km"] = 999
    first["locations"].pop()
    first["metadata"]["default_stop_dwell_minutes"] = 0

    second = load_route_matrix()

    assert second["route_lookup"][("LOC-HUB-01", "LOC-CS-01")]["distance_km"] == 32
    assert second["route_lookup"][("LOC-CS-01", "LOC-HUB-01")]["distance_km"] == 32
    assert len(second["locations"]) == 6
    assert second["metadata"]["default_stop_dwell_minutes"] == 15
