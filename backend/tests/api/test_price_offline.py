"""PATCH .../price (BR-01, BR-21) dan POST .../offline-sale (BR-19, BR-22)."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from tests.api.conftest import assert_br19, get_batch


def patch_price(client: TestClient, batch_id: str, **body):
    return client.patch(f"/api/batches/{batch_id}/price", json=body)


def test_manual_price_survives_flash_sale(seeded: TestClient) -> None:
    response = patch_price(seeded, "BATCH-BDG-001", price_per_kg=40000, farmer_price_confirmed=True)
    assert response.status_code == 200
    assert response.json()["price_source"] == "MANUAL"
    assert response.json()["recommended_price_per_kg"] == 40000
    assert response.json()["normal_price_per_kg"] == 55000

    seeded.post("/api/simulate/advance-time", json={"hours": 24})
    after = get_batch(seeded, "BATCH-BDG-001")
    assert after["category"] == "FLASH_SALE"
    assert after["recommended_price_per_kg"] == 40000
    assert after["flash_sale_price_per_kg"] == 44000


def test_price_errors(seeded: TestClient) -> None:
    low = patch_price(seeded, "BATCH-BDG-001", price_per_kg=34000, farmer_price_confirmed=True)
    assert low.json() == {
        "detail": "Harga jual tidak boleh di bawah harga dasar petani (Rp35.000)."
    }
    unconfirmed = patch_price(
        seeded, "BATCH-BDG-001", price_per_kg=40000, farmer_price_confirmed=False
    )
    assert unconfirmed.json() == {"detail": "Perubahan harga belum dikonfirmasi petani."}
    assert patch_price(seeded, "BATCH-BDG-001", price_per_kg=40000).status_code == 422
    export = patch_price(seeded, "BATCH-BDG-004", price_per_kg=50000, farmer_price_confirmed=True)
    assert export.json() == {"detail": "Batch ekspor tidak dijual lewat katalog."}
    missing = patch_price(seeded, "BATCH-X", price_per_kg=50000, farmer_price_confirmed=True)
    assert missing.status_code == 404


def test_offline_sale(seeded: TestClient, db_session: Session) -> None:
    url = "/api/batches/BATCH-BDG-002/offline-sale"
    body = seeded.post(url, json={"qty_kg": 5, "notes": "Pasar."}).json()
    assert body["available_kg"] == 20.0 and body["total_offline_sold_kg"] == 5.0
    assert "notes" not in body  # catatan tidak disimpan (tidak ada kolom)
    assert_br19(db_session, "BATCH-BDG-002")

    over = seeded.post(url, json={"qty_kg": 20.01})
    assert over.json() == {"detail": "Jumlah melebihi stok bebas."}
    assert seeded.post(url, json={"qty_kg": 0}).status_code == 422

    sold_out = seeded.post(url, json={"qty_kg": 20}).json()
    assert sold_out["status"] == "HABIS_TERJUAL"
    assert_br19(db_session, "BATCH-BDG-002")


def test_offline_sale_only_at_hub(seeded: TestClient) -> None:
    response = seeded.post("/api/batches/BATCH-BDG-001/offline-sale", json={"qty_kg": 1})
    assert response.status_code == 400
    assert seeded.post("/api/batches/X/offline-sale", json={"qty_kg": 1}).status_code == 404
