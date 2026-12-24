"""Tes ``GET /api/catalog`` (BR-01, BR-10, BR-23, BR-26) pada data seed."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Batch

FORBIDDEN = {
    "floor_price_per_kg",
    "upper_bound_price_per_kg",
    "production_cost_per_kg",
    "farmer_margin_per_kg",
}


def _catalog(client: TestClient, **params: str) -> dict[str, dict]:
    response = client.get("/api/catalog", params=params)
    assert response.status_code == 200, response.text
    return {p["product_id"]: p for p in response.json()}


def test_selalu_empat_produk_tanpa_field_rahasia(seeded: TestClient) -> None:
    products = _catalog(seeded)
    assert set(products) == {"CAT-PREM-A", "CAT-PREM-B", "CAT-FLASH-A", "CAT-FLASH-B"}
    for product in products.values():
        assert not FORBIDDEN & set(product)


def test_premium_dari_cold_storage_flash_kosong(seeded: TestClient) -> None:
    products = _catalog(seeded)
    premium = products["CAT-PREM-A"]
    assert premium["available_stock_kg"] == 25.0
    assert premium["price_per_kg"] == 55000
    assert premium["source_batch_ids"] == ["BATCH-BDG-001"]
    assert premium["min_lead_time_days"] == 2
    assert premium["preorder_allowed"] is True
    empty = products["CAT-FLASH-A"]
    assert empty["available_stock_kg"] == 0.0
    assert empty["sellable_until"] is None
    assert empty["min_remaining_shelf_life_hours"] is None
    assert empty["price_per_kg"] == 44000
    assert empty["preorder_allowed"] is False


def test_tanggal_jauh_menghabiskan_stok_layak(seeded: TestClient) -> None:
    assert _catalog(seeded, delivery_date="2026-12-30")["CAT-PREM-A"]["available_stock_kg"] == 0.0


def test_tanggal_lampau_ditolak(seeded: TestClient) -> None:
    assert seeded.get("/api/catalog", params={"delivery_date": "2026-12-18"}).status_code == 400


def test_harga_rata_rata_tidak_di_bawah_floor_batch_termahal(
    seeded: TestClient, db_session: Session
) -> None:
    """Keputusan Parama: tidak ada batch terjual di bawah harga dasarnya (BR-01)."""
    cheap, dear = db_session.get(Batch, "BATCH-BDG-001"), db_session.get(Batch, "BATCH-BDG-005")
    dear.grade = cheap.grade
    dear.production_cost_per_kg, dear.farmer_margin_per_kg = 48000, 12000
    dear.floor_price_per_kg = dear.normal_price_per_kg = dear.recommended_price_per_kg = 60000
    dear.flash_sale_schedule = None
    cheap.normal_price_per_kg = cheap.recommended_price_per_kg = 40000
    db_session.commit()
    # rata-rata tertimbang = 50.000, tetapi floor tertinggi 60.000
    assert _catalog(seeded)["CAT-PREM-A"]["price_per_kg"] == 60000
