"""Tes nota petani dan ringkasan dampak (BR-27) pada data seed."""

from fastapi.testclient import TestClient


def test_nota_petani(seeded: TestClient) -> None:
    rows = seeded.get("/api/farmer-statements").json()
    sold = [r for r in rows if r["sold_kg"] > 0]
    assert len(sold) == 1
    assert sold[0]["sold_kg"] == 9.5
    assert sold[0]["farmer_payable_amount"] == 332500
    assert sold[0]["lines"][0]["floor_price_per_kg"] == 35000
    one = seeded.get("/api/farmer-statements", params={"farmer_name": sold[0]["farmer_name"]})
    assert [r["farmer_name"] for r in one.json()] == [sold[0]["farmer_name"]]


def test_ringkasan_dampak(seeded: TestClient) -> None:
    body = seeded.get("/api/impact-summary").json()
    assert body["sold_kg"] == 9.5
    assert body["farmer_payable_total"] == 332500
    kas = body["kas_kelompok_tani"]
    assert kas["gross_surplus"] == body["gross_revenue"] - 332500
    assert kas["logistics_cost_total"] == 0
    assert body["avg_farmer_price_per_kg"] == 35000
    assert body["farmer_price_uplift_percent"] == 16.7
    assert body["savings_vs_separate_trips_percent"] is None


def test_tanpa_penjualan_nilai_null(client: TestClient) -> None:
    body = client.get("/api/impact-summary").json()
    assert body["sold_kg"] == 0
    assert body["avg_farmer_price_per_kg"] is None
    assert body["kas_per_kg_potential"] is None
