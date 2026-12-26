"""Pesanan dual-mode dan state machine pesanan (BR-01, BR-15, BR-16, BR-17, BR-23; §4.1).

* ``REGULER``: semua item <= stok katalog. Lead time = nilai terbesar antarkategori.
  Alokasi FEFO dari batch yang layak pada ``delivery_date``; langsung ``LUNAS``.
* ``PRE_ORDER``: ada item melebihi stok; semua item harus ``PREMIUM``. Tanpa alokasi sampai
  ``confirm-negotiation``; kekurangan diisi *backfill*.
* ``subtotal = ROUND_HALF_UP(kg x harga)``.
"""

from datetime import timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_params
from app.domain.errors import DomainRuleError
from app.domain.pricing import round_half_up
from app.models import Buyer, DeliveryLocation, Order, OrderItem, OrderItemAllocation
from app.models.enums import (
    BatchLocation,
    BatchStatus,
    DeliveryStatus,
    LocationType,
    OrderType,
    PaymentStatus,
    ProductCategory,
)
from app.repositories import batch as batch_repo
from app.repositories import order as order_repo
from app.schemas.order import NegotiationIn, OrderCreateIn, OrderOut
from app.services import catalog, order_view, stock
from app.services.backfill import backfill_preorders, shortage
from app.services.errors import InputError, NotFoundError
from app.services.locking import serialized
from app.services.planning import request_auto_plan
from app.services.weather import get_weather

_LABEL = {ProductCategory.PREMIUM: "Premium", ProductCategory.FLASH_SALE: "Flash Sale"}
_NO_STOCK = "Stok layak jual untuk tanggal kirim tersebut tidak mencukupi."


def _require_order(db: Session, order_id: str) -> Order:
    order = order_repo.get(db, order_id)
    if order is None:
        raise NotFoundError(f"Pesanan {order_id} tidak ditemukan.")
    return order


def _finish(db: Session, order: Order, trigger: str | None) -> OrderOut:
    db.flush()
    if trigger:
        request_auto_plan(db, trigger)
    db.commit()
    return order_view.to_out(db, order)


def _buyer(db: Session, data: OrderCreateIn) -> Buyer:
    """Pembeli dikenali dari nama; dibuat otomatis bila belum ada (§5.6)."""
    buyer = order_repo.buyer_by_name(db, data.buyer_name)
    if buyer is None:
        buyer = Buyer(
            name=data.buyer_name,
            buyer_type=data.buyer_type,
            phone=data.recipient_phone,
            default_location_id=data.delivery_location_id,
            created_at=clock.now(),
        )
        db.add(buyer)
        db.flush()
    return buyer


def _allocate(db: Session, item: OrderItem, batches: list, qty: Decimal) -> None:
    now = clock.now()
    need = qty
    for batch in batches:
        take = min(need, stock.kg(batch.available_kg))
        batch.available_kg = stock.kg(batch.available_kg) - take
        batch.updated_at = now
        db.add(
            OrderItemAllocation(
                order_item_id=item.id, batch_id=batch.batch_id, qty_kg=take, created_at=now
            )
        )
        need -= take
        if need <= 0:
            return


def _draft_message(data: OrderCreateIn, order_id: str, items: list[OrderItem]) -> str:
    summary = ", ".join(f"{float(i.qty_kg):g} kg {i.title}" for i in items)
    return (
        f"Halo {data.recipient_name} ({data.buyer_name}), kami menerima pengajuan Pre-Order "
        f"{order_id} untuk {summary} (target kirim {data.delivery_date.isoformat()}). Mari kita "
        "diskusikan jumlah, harga, dan jadwal pengirimannya."
    )


@serialized
def create_order(db: Session, data: OrderCreateIn) -> OrderOut:
    now = clock.now()
    today = now.date()
    location = db.get(DeliveryLocation, data.delivery_location_id)
    if location is None or location.location_type != LocationType.PEMBELI:
        raise NotFoundError("Lokasi pengiriman tidak ditemukan.")
    if len({i.product_id for i in data.items}) != len(data.items):
        raise InputError("Satu produk hanya boleh dicantumkan sekali.")
    if data.delivery_date < today:
        raise InputError("delivery_date tidak boleh sebelum hari ini.")
    lines = []
    for item in data.items:
        product = catalog.PRODUCTS.get(item.product_id)
        if product is None:
            raise NotFoundError(f"Produk {item.product_id} tidak ditemukan.")
        lines.append((product, item.qty_kg, catalog.product_view(db, product)))

    over = [(p, view) for p, qty, view in lines if qty > view.available_stock_kg]
    preorder = bool(over)
    if preorder:
        for product, view in over:
            if not view.preorder_allowed:
                raise DomainRuleError(
                    f"Stok {product.title} tidak cukup (tersedia "
                    f"{float(view.available_stock_kg)} kg); pre-order hanya untuk produk Premium."
                )
        if any(not view.preorder_allowed for _, _, view in lines):
            raise DomainRuleError("Pre-order hanya boleh berisi produk Premium.")
    else:
        slowest = max((p for p, _, _ in lines), key=lambda p: catalog.lead_days(p.category))
        lead = catalog.lead_days(slowest.category)
        if data.delivery_date < today + timedelta(days=lead):
            raise DomainRuleError(
                f"Pengiriman minimal H+{lead} dari hari ini untuk produk "
                f"{_LABEL[slowest.category]}."
            )

    ambient = get_weather(now).temperature_c
    priced = []
    for product, qty, view in lines:
        batches: list = []
        price = view.price_per_kg
        if not preorder:
            batches = stock.sellable_batches(db, product.code, data.delivery_date, ambient)
            if sum((stock.kg(b.available_kg) for b in batches), Decimal("0")) < qty:
                raise DomainRuleError(_NO_STOCK)
            price = stock.weighted_price(batches, "recommended_price_per_kg")
        priced.append((product, stock.kg(qty), price, batches))

    order = Order(
        order_id=order_repo.next_order_id(db, today),
        buyer_id=_buyer(db, data).id,
        order_type=OrderType.PRE_ORDER if preorder else OrderType.REGULER,
        payment_status=(PaymentStatus.MENUNGGU_KESEPAKATAN if preorder else PaymentStatus.LUNAS),
        recipient_name=data.recipient_name,
        recipient_phone=data.recipient_phone,
        delivery_location_id=location.location_id,
        requested_delivery_date=data.delivery_date,
        delivery_date=None if preorder else data.delivery_date,
        total_amount=sum(round_half_up(qty * price) for _, qty, price, _ in priced),
        delivery_status=(
            DeliveryStatus.MENUNGGU_NEGOSIASI if preorder else DeliveryStatus.SEDANG_DISIAPKAN
        ),
        created_at=now,
        updated_at=now,
    )
    db.add(order)
    db.flush()
    items = []
    for product, qty, price, batches in priced:
        item = OrderItem(
            order_id=order.order_id,
            product_id=product.product_id,
            category_code=product.code,
            title=product.title,
            qty_kg=qty,
            price_per_kg=price,
            subtotal=round_half_up(qty * price),
        )
        db.add(item)
        db.flush()
        if batches:
            _allocate(db, item, batches, qty)
        items.append(item)
    if preorder:
        order.whatsapp_draft_message = _draft_message(data, order.order_id, items)
    return _finish(db, order, None if preorder else "PESANAN")


def _highest_floor(db: Session, item: OrderItem) -> int:
    """Harga terendah yang boleh disepakati untuk item (BR-01, BR-16).

    Floor tertinggi batch aktif (sudah diputuskan alokasinya) pada grade dan kategori item.
    Bila kategori itu sedang tanpa batch aktif (mis. semua sudah menjadi ``FLASH_SALE``),
    dipakai floor tertinggi dari semua batch grade tersebut; bila belum pernah ada batch,
    ``biaya produksi + margin petani`` acuan YAML. Hasilnya tidak pernah 0, sehingga pre-order
    tidak bisa disepakati di bawah harga dasar.
    """
    category, grade = stock.split_category(item.category_code)
    gone = (BatchLocation.PEMBELI, BatchLocation.ARMADA_EKSPOR)
    active = [
        b.floor_price_per_kg
        for b in batch_repo.list_all(db, grade=grade, category=category)
        if b.status not in (BatchStatus.HABIS_TERJUAL, BatchStatus.MENUNGGU_KEPUTUSAN_ALOKASI)
        and b.current_location not in gone
    ]
    if active:
        return max(active)
    history = [b.floor_price_per_kg for b in batch_repo.list_all(db, grade=grade)]
    if history:
        return max(history)
    ref = load_domain_params()["pricing"]["farmer_price_reference"][grade.value]
    return ref["production_cost_per_kg"] + ref["farmer_margin_per_kg"]


@serialized
def confirm_negotiation(db: Session, order_id: str, data: NegotiationIn) -> OrderOut:
    order = _require_order(db, order_id)
    if (
        order.order_type != OrderType.PRE_ORDER
        or order.delivery_status != DeliveryStatus.MENUNGGU_NEGOSIASI
    ):
        raise DomainRuleError("Negosiasi hanya untuk pre-order yang masih menunggu.")
    if data.agreed_delivery_date < clock.now().date():
        raise InputError("agreed_delivery_date tidak boleh sebelum hari ini.")
    items = {i.product_id: i for i in order_repo.items_of(db, order_id)}
    agreed = {a.product_id: a for a in data.items}
    if len(agreed) != len(data.items) or set(agreed) != set(items):
        raise DomainRuleError("Semua item pesanan harus dicantumkan tepat satu kali.")
    for product_id, deal in agreed.items():
        if deal.agreed_price_per_kg < _highest_floor(db, items[product_id]):
            raise DomainRuleError("Harga kesepakatan tidak boleh di bawah harga dasar petani.")
    for product_id, deal in agreed.items():
        item = items[product_id]
        item.qty_kg = stock.kg(deal.agreed_qty_kg)
        item.price_per_kg = deal.agreed_price_per_kg
        item.subtotal = round_half_up(item.qty_kg * item.price_per_kg)
    order.total_amount = sum(i.subtotal for i in items.values())
    order.payment_status = PaymentStatus.LUNAS
    order.delivery_status = DeliveryStatus.SEDANG_DISIAPKAN
    order.delivery_date = data.agreed_delivery_date
    order.negotiation_notes = data.negotiation_notes
    order.updated_at = clock.now()
    db.flush()
    backfill_preorders(db)
    return _finish(db, order, "PESANAN")


@serialized
def update_status(db: Session, order_id: str, target: DeliveryStatus) -> OrderOut:
    order = _require_order(db, order_id)
    if (
        order.delivery_status != DeliveryStatus.SEDANG_DISIAPKAN
        or target != DeliveryStatus.SIAP_DIKIRIM
    ):
        raise DomainRuleError("Transisi status tidak diizinkan.")
    items = order_repo.items_of(db, order_id)
    if all(item.actual_qty_kg == 0 for item in items):
        raise DomainRuleError("Seluruh isi pesanan sudah susut, tidak ada yang bisa dikirim.")
    if any(shortage(db, order, item) > 0 for item in items):
        raise DomainRuleError("Pesanan belum memiliki stok teralokasi penuh.")
    order.delivery_status = target
    order.ready_to_ship_at = order.updated_at = clock.now()
    return _finish(db, order, None)


@serialized
def cancel_order(db: Session, order_id: str, reason: str | None) -> OrderOut:
    """Pembatalan oleh pembeli, hanya sebelum ``SIAP_DIKIRIM`` dan sebelum masuk rencana (BR-15).

    Tiap alokasi dikembalikan: ``batch.available_kg += qty`` dan baris alokasi menjadi 0 kg
    (baris tidak dihapus, sehingga invarian BR-19 tetap berlaku). Stok yang bebas langsung
    mengisi pre-order lain. Tagihan dan ``payment_status`` tidak diubah; pengembalian dana
    diurus di luar sistem (di luar MVP).
    """
    order = _require_order(db, order_id)
    open_states = (DeliveryStatus.MENUNGGU_NEGOSIASI, DeliveryStatus.SEDANG_DISIAPKAN)
    if order.delivery_status not in open_states or order.trip_recommendation_id is not None:
        raise DomainRuleError(
            "Pesanan tidak bisa dibatalkan: sudah siap dikirim, masuk rencana pengiriman, "
            "selesai, atau sudah dibatalkan."
        )
    now = clock.now()
    for item in order_repo.items_of(db, order_id):
        for row in order_repo.allocations_of_item(db, item.id):
            if row.qty_kg <= 0:
                continue
            batch = batch_repo.get(db, row.batch_id)
            batch.available_kg = stock.kg(batch.available_kg) + stock.kg(row.qty_kg)
            batch.updated_at = now
            row.qty_kg = Decimal("0.00")
    order.delivery_status = DeliveryStatus.DIBATALKAN
    order.cancelled_at = order.updated_at = now
    order.cancel_reason = reason
    db.flush()
    backfill_preorders(db)
    return _finish(db, order, "ALOKASI_BATCH")


@serialized
def confirm_receipt(db: Session, order_id: str, notes: str | None) -> OrderOut:
    order = _require_order(db, order_id)
    if order.delivery_status != DeliveryStatus.SEDANG_DIKIRIM or order.arrived_at is None:
        raise DomainRuleError("Pesanan belum tiba, belum bisa dikonfirmasi.")
    now = clock.now()
    order.delivery_status = DeliveryStatus.SELESAI
    order.received_at = order.updated_at = now
    order.receipt_notes = notes
    db.flush()
    for item in order_repo.items_of(db, order_id):
        for row in order_repo.allocations_of_item(db, item.id):
            batch = batch_repo.get(db, row.batch_id, for_update=True)
            if batch.available_kg == 0 and not batch_repo.has_active_allocation(db, row.batch_id):
                batch.status = BatchStatus.HABIS_TERJUAL
                batch.updated_at = now
    return _finish(db, order, None)


def list_orders(
    db: Session,
    buyer_name: str | None,
    delivery_status: DeliveryStatus | None,
    order_type: OrderType | None,
) -> list[OrderOut]:
    found = order_repo.list_all(db, delivery_status=delivery_status, order_type=order_type)
    return [
        order_view.to_out(db, o) for o in found if buyer_name is None or o.buyer.name == buyer_name
    ]
