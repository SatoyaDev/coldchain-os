"""Data master, demo/reset, dan status BMKG di health (S5)."""

import httpx
from fastapi.testclient import TestClient

from app.services import weather
from tests.api.conftest import batch_payload


def test_vehicles_and_locations(seeded: TestClient) -> None:
    vehicles = seeded.get("/api/vehicles").json()
    assert [v["vehicle_id"] for v in vehicles] == ["VEH-01", "VEH-02", "VEH-03"]
    assert vehicles[1]["capacity_kg"] == 150.0 and vehicles[1]["per_km_fee"] == 2500
    assert len(seeded.get("/api/delivery-locations").json()) == 6
    buyers = seeded.get("/api/delivery-locations", params={"location_type": "PEMBELI"}).json()
    assert len(buyers) == 3
    bad = seeded.get("/api/delivery-locations", params={"location_type": "X"})
    assert bad.status_code == 422


def test_demo_reset_restores_data_and_clock(seeded: TestClient) -> None:
    before = seeded.get("/api/batches").json()
    seeded.post("/api/batches", json=batch_payload())
    seeded.post("/api/simulate/temperature", json={"storage_temp_c": 9})
    seeded.post("/api/simulate/advance-time", json={"hours": 30})

    response = seeded.post("/api/demo/reset")
    assert response.json() == {
        "status": "ok",
        "message": "Data demo dikembalikan ke kondisi awal.",
    }
    assert seeded.get("/api/batches").json() == before
    env = seeded.get("/api/environment").json()
    assert env["simulated_now"] == "2026-12-19T12:00:00+08:00"
    assert env["cold_storage_simulator"]["current_temp_c"] == 2.0
    assert seeded.post("/api/demo/reset").status_code == 200
    assert seeded.get("/api/batches").json() == before


def test_demo_reset_fills_empty_database(client: TestClient) -> None:
    assert client.post("/api/demo/reset").status_code == 200
    assert len(client.get("/api/batches").json()) == 6


def test_health_reports_last_bmkg_status(client: TestClient, monkeypatch) -> None:
    assert client.get("/api/health").json()["bmkg"] == "fallback"
    data = {"data": [{"cuaca": [[{"datetime": "2026-12-19T03:00:00Z", "t": 19, "hu": 80}]]}]}
    monkeypatch.setattr(
        weather,
        "_build_client",
        lambda timeout: httpx.Client(
            transport=httpx.MockTransport(lambda request: httpx.Response(200, json=data))
        ),
    )
    client.get("/api/environment")
    assert client.get("/api/health").json()["bmkg"] == "ok"
