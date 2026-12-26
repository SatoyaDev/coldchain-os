"""GET /api/environment, simulate/temperature, simulate/advance-time (BR-06)."""

from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core import clock
from app.models import ColdStorage
from tests.api.conftest import HUB_RATE, batch_payload, get_batch

CS_RATE_6C = 2.5**0.4


def test_environment_shape(seeded: TestClient) -> None:
    body = seeded.get("/api/environment").json()
    assert body["weather_bmkg"] == {
        "region": "Kecamatan Baturiti (Bedugul), Tabanan, Bali",
        "temperature_c": 21.5,
        "humidity_percent": 82.0,
        "condition": "Berawan Tebal",
        "is_fallback_static": True,
        "last_updated": "2026-12-19T12:00:00+08:00",
        "wind_speed_kmh": None,
        "wind_direction": None,
        "attribution": None,  # data statis bukan milik BMKG
    }
    assert body["cold_storage_simulator"] == {
        "partner_name": "Cold Storage Mitra Tabanan",
        "current_temp_c": 2.0,
        "safe_min_temp_c": 0.0,
        "safe_max_temp_c": 4.0,
        "capacity_used_kg": 65.0,
        "capacity_total_kg": 200.0,
    }
    assert body["simulated_now"] == "2026-12-19T12:00:00+08:00"
    assert body["capacity_warning"] is None


def test_temperature_range(seeded: TestClient) -> None:
    for value in (-5.1, 40.1):
        response = seeded.post("/api/simulate/temperature", json={"storage_temp_c": value})
        assert response.status_code == 422
        assert response.json() == {"detail": "Suhu harus antara -5 dan 40 °C."}


def test_temperature_applies_to_the_future_only(seeded: TestClient) -> None:
    before = get_batch(seeded, "BATCH-BDG-001")["remaining_shelf_life_hours"]
    response = seeded.post("/api/simulate/temperature", json={"storage_temp_c": 6})
    assert response.status_code == 200 and len(response.json()) == 6
    env = seeded.get("/api/environment").json()
    assert env["cold_storage_simulator"]["current_temp_c"] == 6.0
    assert get_batch(seeded, "BATCH-BDG-001")["remaining_shelf_life_hours"] == before


def test_new_recommendation_uses_new_temperature(seeded: TestClient) -> None:
    def projected() -> float:
        body = seeded.post("/api/batches", json=batch_payload()).json()
        return body["routing_recommendation"]["options"][0]["projected_remaining_hours_at_sale"]

    cold = projected()
    seeded.post("/api/simulate/temperature", json={"storage_temp_c": 6})
    assert projected() < cold


def test_advance_time_uses_rate_per_location(seeded: TestClient) -> None:
    seeded.post("/api/simulate/temperature", json={"storage_temp_c": 6})
    hub = get_batch(seeded, "BATCH-BDG-002")
    cold = get_batch(seeded, "BATCH-BDG-001")
    assert cold["category"] == "PREMIUM"

    seeded.post("/api/simulate/advance-time", json={"hours": 12})
    hub_after = get_batch(seeded, "BATCH-BDG-002")
    cold_after = get_batch(seeded, "BATCH-BDG-001")

    assert hub_after["remaining_shelf_life_hours"] == pytest.approx(
        hub["remaining_shelf_life_hours"] - 12 * HUB_RATE, abs=0.1
    )
    assert cold_after["remaining_shelf_life_hours"] == pytest.approx(
        cold["remaining_shelf_life_hours"] - 12 * CS_RATE_6C, abs=0.1
    )
    assert cold_after["category"] == "FLASH_SALE"
    assert cold_after["recommended_price_per_kg"] == 44000
    phase_1 = hub_after["monitoring_phase_1_outside"]
    assert phase_1["hours_outside"] == 14.0
    assert cold_after["monitoring_phase_1_outside"] == cold["monitoring_phase_1_outside"]
    assert cold_after["monitoring_phase_2_cold_storage"]["hours_in_storage"] == pytest.approx(
        cold["monitoring_phase_2_cold_storage"]["hours_in_storage"] + 12, abs=0.1
    )


def test_advance_time_limits(seeded: TestClient) -> None:
    for hours in (0, -1, 168.1):
        response = seeded.post("/api/simulate/advance-time", json={"hours": hours})
        assert response.status_code == 422
    assert seeded.post("/api/simulate/advance-time", json={"hours": 168}).status_code == 200


def test_clock_recovers_after_restart(seeded: TestClient) -> None:
    seeded.post("/api/simulate/advance-time", json={"hours": 12})
    clock.reset()  # meniru restart server
    body = seeded.get("/api/environment").json()
    assert body["simulated_now"] == "2026-12-20T00:00:00+08:00"


def test_empty_database_starts_at_initial_clock(client: TestClient) -> None:
    client.get("/api/batches")
    assert clock.to_iso() == "2026-12-19T12:00:00+08:00"


@pytest.mark.parametrize(
    ("total", "expected"),
    [
        ("200", None),  # (65 + 25) / 200 = 45%
        ("113", None),  # 79,6%: masih di bawah ambang 80
        ("100", "hampir penuh: 90% terpakai atau sudah dipesan (sisa 10 kg)"),
        ("90", "cold storage penuh: 100%"),
        ("80", "cold storage penuh: 112%"),
    ],
)
def test_capacity_warning_menghitung_stok_yang_dipesan(
    seeded: TestClient, db_session: Session, total: str, expected: str | None
) -> None:
    db_session.query(ColdStorage).one().capacity_total_kg = Decimal(total)
    db_session.commit()
    body = seeded.get("/api/environment").json()
    if expected is None:
        assert body["capacity_warning"] is None
    else:
        assert expected in body["capacity_warning"]
