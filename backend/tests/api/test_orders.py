"""Tes pesanan dual-mode dan state machine §4.1 (BR-15, BR-16, BR-17, BR-19, BR-23)."""

from decimal import Decimal
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core import clock
from app.models import Batch, BatchWeightLog, Order
from app.models.enums import DeliveryStatus

from .conftest import assert_br19, get_batch


def payload(items: list[tuple[str, float]], **overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "buyer_name": "Dapur MBG Denpasar Barat",
        "buyer_type": "DAPUR_MBG",
        "recipient_name": "Pak Made",
        "recipient_phone": "081200000001",
        "delivery_location_id": "LOC-PBL-01",
        "delivery_date": "2026-12-21",
        "items": [{"product_id": p, "qty_kg": q} for p, q in items],
    }
    body.update(overrides)
    return body


def order_ok(client: TestClient, items: list[tuple[str, float]], **kw: Any) -> dict[str, Any]:
    response = client.post("/api/orders", json=payload(items, **kw))
    assert response.status_code == 201, response.text
    return response.json()


def confirm(client: TestClient, order_id: str, qty: float, price: int = 52000) -> Any:
    return client.post(
        f"/api/orders/{order_id}/confirm-negotiation",
        json={
            "items": [
                {"product_id": "CAT-PREM-A", "agreed_qty_kg": qty, "agreed_price_per_kg": price}
            ],
            "agreed_delivery_date": "2026-12-21",
        },
    )


def test_reguler_lunas_alokasi_fefo(seeded: TestClient, db_session: Session) -> None:
    order = order_ok(seeded, [("CAT-PREM-A", 10.0)])
    assert order["order_type"] == "REGULER"
    assert order["payment_status"] == "LUNAS"
    assert order["delivery_status"] == "SEDANG_DISIAPKAN"
    assert order["total_amount"] == 550000
    assert order["items"][0]["allocations"] == [{"batch_id": "BATCH-BDG-001", "qty_kg": 10.0}]
    assert get_batch(seeded, "BATCH-BDG-001")["available_kg"] == 15.0
    assert [s["step"] for s in order["tracking_steps"]][0] == "SEDANG_DISIAPKAN"
    assert_br19(db_session, "BATCH-BDG-001")


def test_subtotal_round_half_up(seeded: TestClient) -> None:
    order = order_ok(seeded, [("CAT-PREM-A", 0.33)])
    assert order["total_amount"] == 18150


def test_lead_time_premium(seeded: TestClient) -> None:
    response = seeded.post(
        "/api/orders", json=payload([("CAT-PREM-A", 1.0)], delivery_date="2026-12-20")
    )
    assert response.status_code == 400
    assert response.json()["detail"] == (
        "Pengiriman minimal H+2 dari hari ini untuk produk Premium."
    )


def test_stok_tidak_layak_pada_tanggal_kirim(seeded: TestClient) -> None:
    response = seeded.post(
        "/api/orders", json=payload([("CAT-PREM-A", 1.0)], delivery_date="2026-12-30")
    )
    assert response.status_code == 400
    assert "Stok layak jual" in response.json()["detail"]


def test_flash_melebihi_stok_ditolak(seeded: TestClient) -> None:
    response = seeded.post("/api/orders", json=payload([("CAT-FLASH-A", 5.0)]))
    assert response.status_code == 400
    assert "pre-order hanya untuk produk Premium" in response.json()["detail"]


def test_pre_order_tanpa_alokasi_dengan_wa(seeded: TestClient) -> None:
    order = order_ok(seeded, [("CAT-PREM-A", 50.0)], delivery_date="2026-12-20")
    assert order["order_type"] == "PRE_ORDER"
    assert order["payment_status"] == "MENUNGGU_KESEPAKATAN"
    assert order["delivery_status"] == "MENUNGGU_NEGOSIASI"
    assert order["delivery_date"] is None
    assert order["requested_delivery_date"] == "2026-12-20"
    assert order["items"][0]["allocations"] == []
    assert order["whatsapp_url"].startswith("https://wa.me/6281200000001?text=")
    assert len(order["tracking_steps"]) == 5
    assert get_batch(seeded, "BATCH-BDG-001")["available_kg"] == 25.0


def test_validasi_masukan(seeded: TestClient) -> None:
    assert seeded.post("/api/orders", json=payload([])).status_code == 422
    assert seeded.post("/api/orders", json=payload([("CAT-PREM-A", 0)])).status_code == 422
    assert seeded.post("/api/orders", json=payload([("CAT-X", 1.0)])).status_code == 404
    bad_location = payload([("CAT-PREM-A", 1.0)], delivery_location_id="LOC-CS-01")
    assert seeded.post("/api/orders", json=bad_location).status_code == 404
    twice = payload([("CAT-PREM-A", 1.0), ("CAT-PREM-A", 1.0)])
    assert seeded.post("/api/orders", json=twice).status_code == 422


def test_confirm_negotiation_parsial(seeded: TestClient, db_session: Session) -> None:
    order = order_ok(seeded, [("CAT-PREM-A", 50.0)])
    response = confirm(seeded, order["order_id"], 40.0)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["payment_status"] == "LUNAS"
    assert body["delivery_status"] == "SEDANG_DISIAPKAN"
    assert body["delivery_date"] == "2026-12-21"
    assert body["total_amount"] == 40 * 52000
    assert body["items"][0]["allocations"] == [{"batch_id": "BATCH-BDG-001", "qty_kg": 25.0}]
    assert body["whatsapp_url"] is None
    assert_br19(db_session, "BATCH-BDG-001")
    ready = seeded.patch(
        f"/api/orders/{order['order_id']}/status", json={"delivery_status": "SIAP_DIKIRIM"}
    )
    assert ready.status_code == 400
    assert ready.json()["detail"] == "Pesanan belum memiliki stok teralokasi penuh."
    assert confirm(seeded, order["order_id"], 40.0).status_code == 400


def test_harga_kesepakatan_di_bawah_floor(seeded: TestClient) -> None:
    order = order_ok(seeded, [("CAT-PREM-A", 50.0)])
    response = confirm(seeded, order["order_id"], 50.0, price=34999)
    assert response.status_code == 400
    assert response.json()["detail"] == (
        "Harga kesepakatan tidak boleh di bawah harga dasar petani."
    )


def test_item_negosiasi_harus_lengkap(seeded: TestClient) -> None:
    order = order_ok(seeded, [("CAT-PREM-A", 50.0), ("CAT-PREM-B", 1.0)])
    assert confirm(seeded, order["order_id"], 50.0).status_code == 400


def test_status_lalu_terima(seeded: TestClient, db_session: Session) -> None:
    order_id = order_ok(seeded, [("CAT-PREM-A", 25.0)])["order_id"]
    url = f"/api/orders/{order_id}"
    early = seeded.post(f"{url}/confirm-receipt", json={})
    assert early.status_code == 400
    ready = seeded.patch(f"{url}/status", json={"delivery_status": "SIAP_DIKIRIM"})
    assert ready.status_code == 200
    assert ready.json()["ready_to_ship_at"] is not None
    assert seeded.patch(f"{url}/status", json={"delivery_status": "SELESAI"}).status_code == 400
    # dispatch dan kedatangan baru ada di S8b; di sini disetel langsung
    row = db_session.get(Order, order_id)
    row.delivery_status = DeliveryStatus.SEDANG_DIKIRIM
    db_session.commit()
    assert seeded.post(f"{url}/confirm-receipt", json={}).status_code == 400
    row.arrived_at = clock.now()
    db_session.commit()
    done = seeded.post(f"{url}/confirm-receipt", json={"receipt_notes": "Sesuai."})
    assert done.status_code == 200, done.text
    assert done.json()["delivery_status"] == "SELESAI"
    assert done.json()["received_at"] is not None
    # 001 masih punya alokasi pesanan seed yang belum selesai
    assert db_session.get(Batch, "BATCH-BDG-001").status == "TERSEDIA_DI_KATALOG"


def test_tidak_ditemukan(seeded: TestClient) -> None:
    assert seeded.post("/api/orders/ORD-X/confirm-receipt", json={}).status_code == 404


def test_daftar_dan_filter(seeded: TestClient) -> None:
    assert len(seeded.get("/api/orders").json()) == 4
    waiting = seeded.get("/api/orders", params={"delivery_status": "MENUNGGU_NEGOSIASI"}).json()
    assert [o["order_type"] for o in waiting] == ["PRE_ORDER"]


def test_susut_item_lain_tidak_dihitung(seeded: TestClient, db_session: Session) -> None:
    """``shrinkage_total`` disaring per item pesanan."""
    from app.repositories import order as order_repo

    items = order_repo.items_of(db_session, "ORD-20261219-04")
    log = db_session.query(BatchWeightLog).one()
    log.order_item_id = items[0].id
    db_session.commit()
    args = (db_session, "ORD-20261219-04", ["BATCH-BDG-001"])
    assert order_repo.shrinkage_total(*args, items[0].id) == Decimal("0.5")
    assert order_repo.shrinkage_total(*args, items[0].id + 999) == Decimal("0")


def test_floor_tetap_berlaku_saat_kategori_tidak_punya_stok(
    seeded: TestClient, db_session: Session
) -> None:
    order = order_ok(seeded, [("CAT-PREM-B", 500.0)], delivery_date="2026-12-25")
    assert seeded.post("/api/simulate/advance-time", json={"hours": 100}).status_code == 200
    body = {
        "items": [{"product_id": "CAT-PREM-B", "agreed_qty_kg": 500.0, "agreed_price_per_kg": 1}],
        "agreed_delivery_date": "2026-12-25",
    }
    response = seeded.post(f"/api/orders/{order['order_id']}/confirm-negotiation", json=body)
    assert response.status_code == 400, response.text


def test_floor_memakai_acuan_bila_tanpa_batch_sama_sekali(
    seeded: TestClient, db_session: Session
) -> None:
    order = order_ok(seeded, [("CAT-PREM-B", 500.0)], delivery_date="2026-12-25")
    db_session.query(Batch).filter(Batch.grade == "B").update({"status": "HABIS_TERJUAL"})
    db_session.commit()
    body = {
        "items": [
            {"product_id": "CAT-PREM-B", "agreed_qty_kg": 500.0, "agreed_price_per_kg": 27499}
        ],
        "agreed_delivery_date": "2026-12-25",
    }
    response = seeded.post(f"/api/orders/{order['order_id']}/confirm-negotiation", json=body)
    assert response.status_code == 400, response.text


def test_pesanan_berat_nol_tidak_bisa_siap_dikirim(seeded: TestClient, db_session: Session) -> None:
    order = order_ok(seeded, [("CAT-PREM-A", 5.0)])
    from app.models import OrderItem

    # Meniru hasil timbang ulang: seluruh berat item susut habis.
    db_session.query(OrderItem).filter_by(order_id=order["order_id"]).one().actual_qty_kg = Decimal(
        "0"
    )
    db_session.commit()
    response = seeded.patch(
        f"/api/orders/{order['order_id']}/status", json={"delivery_status": "SIAP_DIKIRIM"}
    )
    assert response.status_code == 400, response.text


def test_confirm_receipt_tanpa_body(seeded: TestClient, db_session: Session) -> None:
    order = order_ok(seeded, [("CAT-PREM-A", 5.0)])
    row = db_session.get(Order, order["order_id"])
    row.delivery_status = DeliveryStatus.SEDANG_DIKIRIM
    row.arrived_at = clock.now()
    db_session.commit()
    response = seeded.post(f"/api/orders/{order['order_id']}/confirm-receipt")
    assert response.status_code == 200, response.text
