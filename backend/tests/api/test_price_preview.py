"""POST /api/batches/price-preview (BR-01, BR-18, BR-21); tidak menyimpan apa pun."""

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.params import load_domain_config
from app.models import Batch, Farmer
from app.services import pricing_preview

URL = "/api/batches/price-preview"
BASE = {"grade": "A", "production_cost_per_kg": 28000, "farmer_margin_per_kg": 7000}


def test_contract_example(client: TestClient) -> None:
    body = client.post(URL, json={**BASE, "final_price_per_kg": 55000}).json()
    assert body["floor_price_per_kg"] == 35000
    assert body["market_reference_price_per_kg"] == 55000
    assert body["recommended_price_per_kg"] == 38010
    assert body["final_price_per_kg"] == 55000
    assert body["is_feasible"] is True
    assert body["breakdown"] == {
        "forecast_method": "SIMPLE_EXPONENTIAL_SMOOTHING",
        "p_premium": 0.5976,
        "p_flash": 0.3024,
        "p_susut": 0.1,
        "adjusted_market_price_per_kg": 55000,
        "p_flash_price_per_kg": 38500,
        "c_logistik_per_kg": 5000,
        "c_operasional_per_kg": 1500,
        "escalation_steps": 0,
    }
    assert [t["price_per_kg"] for t in body["flash_sale_schedule"]] == [35000, 38500, 44000]
    assert body["warnings"] == ["Harga final Rp55.000 berada di atas rekomendasi Rp38.010."]
    assert body["farmer_whatsapp_draft_message"] is None
    assert body["farmer_whatsapp_url"] is None


def test_fractions_are_json_numbers(client: TestClient) -> None:
    breakdown = client.post(URL, json=BASE).json()["breakdown"]
    for key in ("p_premium", "p_flash", "p_susut"):
        assert isinstance(breakdown[key], float)


def test_grade_b_escalates_once(client: TestClient) -> None:
    body = client.post(
        URL, json={"grade": "B", "production_cost_per_kg": 22000, "farmer_margin_per_kg": 5500}
    ).json()
    assert body["recommended_price_per_kg"] == 29189
    assert body["final_price_per_kg"] == 29189
    assert body["breakdown"]["escalation_steps"] == 1


def test_below_floor_is_400_and_non_positive_is_422(client: TestClient) -> None:
    low = client.post(URL, json={**BASE, "final_price_per_kg": 34999})
    assert low.status_code == 400
    assert low.json() == {
        "detail": "Harga jual tidak boleh di bawah harga dasar petani (Rp35.000)."
    }
    for field, value in (
        ("final_price_per_kg", 0),
        ("production_cost_per_kg", 0),
        ("farmer_margin_per_kg", -1),
        ("grade", "C"),
    ):
        assert client.post(URL, json={**BASE, field: value}).status_code == 422


def test_infeasible_without_final_price_merges_warnings(client: TestClient, monkeypatch) -> None:
    from dataclasses import replace

    cfg = load_domain_config()
    capped = replace(cfg, pricing=replace(cfg.pricing, escalation_max_iterations=0))
    monkeypatch.setattr(pricing_preview, "load_domain_config", lambda: capped)
    body = client.post(
        URL, json={"grade": "B", "production_cost_per_kg": 40000, "farmer_margin_per_kg": 5000}
    ).json()
    assert body["is_feasible"] is False
    assert body["final_price_per_kg"] == 45000
    assert len(body["warnings"]) == 1
    assert "harga dasar" in body["warnings"][0]


def test_whatsapp_draft_when_phone_given(client: TestClient) -> None:
    body = client.post(
        URL,
        json={**BASE, "farmer_name": "I Wayan Sudarma", "farmer_phone": "081200000101"},
    ).json()
    assert body["farmer_whatsapp_url"].startswith("https://wa.me/6281200000101?text=")
    message = body["farmer_whatsapp_draft_message"]
    assert "I Wayan Sudarma" in message
    assert "20% / 30% / 40%" in message


def test_preview_saves_nothing(client: TestClient, db_session: Session) -> None:
    client.post(URL, json={**BASE, "farmer_name": "X", "farmer_phone": "081200000199"})
    assert db_session.scalar(select(func.count()).select_from(Batch)) == 0
    assert db_session.scalar(select(func.count()).select_from(Farmer)) == 0
