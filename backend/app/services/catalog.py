"""``GET /api/catalog``: empat produk dari stok layak jual (BR-10, BR-23, BR-26).

Tanpa ``delivery_date``, tiap produk dihitung pada tanggal kirim paling awal kategorinya
(``hari ini + min_lead_time_days``). Dengan ``delivery_date``, semua dihitung pada tanggal
itu; kategori yang lead time-nya belum terpenuhi menampilkan stok 0. Tanggal yang sudah
lewat ditolak ``400``.

Produk tanpa stok memakai harga acuan YAML (Flash Sale: acuan dipotong diskon tier
tertinggi, tidak di bawah harga dasar referensi).
"""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_config, load_domain_params
from app.domain.errors import DomainRuleError
from app.domain.pricing import round_half_up
from app.domain.shelf_life import sellable_until
from app.models.enums import BatchLocation, CategoryCode, Grade, ProductCategory
from app.schemas.catalog import CatalogProductOut
from app.services import stock
from app.services.shelf_state import current_remaining, location_temp
from app.services.weather import get_weather


@dataclass(frozen=True)
class Product:
    product_id: str
    code: CategoryCode
    title: str
    highlights: tuple[str, str]

    @property
    def category(self) -> ProductCategory:
        return stock.split_category(self.code)[0]

    @property
    def grade(self) -> Grade:
        return stock.split_category(self.code)[1]


PRODUCTS = {
    p.product_id: p
    for p in (
        Product(
            "CAT-PREM-A",
            CategoryCode.PREMIUM_GRADE_A,
            "Stroberi Premium — Grade A",
            ("Ukuran besar dan bentuk mulus", "Daya simpan panjang (> {threshold} jam)"),
        ),
        Product(
            "CAT-PREM-B",
            CategoryCode.PREMIUM_GRADE_B,
            "Stroberi Premium — Grade B",
            ("Rasa manis segar dengan ukuran bervariasi", "Daya simpan > {threshold} jam"),
        ),
        Product(
            "CAT-FLASH-A",
            CategoryCode.FLASH_SALE_GRADE_A,
            "Flash Sale — Grade A",
            ("Harga hemat untuk stok <= {threshold} jam", "Cocok untuk jus dan pastry hari ini"),
        ),
        Product(
            "CAT-FLASH-B",
            CategoryCode.FLASH_SALE_GRADE_B,
            "Flash Sale — Grade B",
            ("Harga ekonomis untuk olahan selai dan minuman", "Dipantau dengan urutan FEFO"),
        ),
    )
}


def lead_days(category: ProductCategory) -> int:
    return load_domain_config().orders.min_lead_time_days[category]


def earliest_date(category: ProductCategory) -> date:
    """Tanggal kirim paling awal kategori (BR-17, BR-26)."""
    return clock.now().date() + timedelta(days=lead_days(category))


def reference_prices(product: Product) -> tuple[int, int]:
    """(harga jual, harga normal) acuan YAML untuk produk tanpa stok."""
    cfg = load_domain_config().pricing
    normal = cfg.normal_price_per_kg[product.grade]
    if product.category == ProductCategory.PREMIUM:
        return normal, normal
    discount = cfg.flash_sale_tiers[-1].discount_percent
    ref = load_domain_params()["pricing"]["farmer_price_reference"][product.grade.value]
    floor = ref["production_cost_per_kg"] + ref["farmer_margin_per_kg"]
    price = round_half_up(Decimal(normal) * (1 - discount / Decimal(100)))
    return max(price, floor), normal


def _build(db: Session, product: Product, day: date, ambient: float) -> CatalogProductOut:
    cfg = load_domain_config().shelf_life
    now = clock.now()
    batches = []
    if day >= earliest_date(product.category):
        batches = stock.sellable_batches(db, product.code, day, ambient)
    in_cold = bool(batches) and all(
        b.current_location == BatchLocation.COLD_STORAGE for b in batches
    )
    if not batches:
        in_cold = product.category == ProductCategory.PREMIUM
    remaining = min((current_remaining(b) for b in batches), default=None)
    until = [
        sellable_until(now, current_remaining(b), location_temp(b, ambient), cfg) for b in batches
    ]
    if batches:
        price = stock.weighted_price(batches, "recommended_price_per_kg")
        original = stock.weighted_price(batches, "normal_price_per_kg")
        place = "Disimpan stabil di cold storage mitra." if in_cold else "Siap dikirim dari hub."
        note = f"{place} Prediksi sisa kesegaran: {round(remaining, 1):g} jam."
    else:
        price, original = reference_prices(product)
        note = f"Belum ada stok {product.title} yang layak jual untuk tanggal {day.isoformat()}."
    threshold = f"{cfg.flash_sale_threshold_hours:g}"
    return CatalogProductOut(
        product_id=product.product_id,
        category_code=product.code.value,
        title=product.title,
        tier=product.category.value,
        grade=product.grade.value,
        price_per_kg=price,
        original_price_per_kg=original,
        available_stock_kg=sum((stock.kg(b.available_kg) for b in batches), Decimal("0.00")),
        min_remaining_shelf_life_hours=remaining,
        sellable_until=min((u for u in until if u is not None), default=None),
        min_lead_time_days=lead_days(product.category),
        preorder_allowed=product.category.value
        in load_domain_params()["orders"]["preorder_allowed_categories"],
        origin_tag="Cold Storage Terpantau" if in_cold else "Langsung dari Hub Bedugul",
        highlights=[h.format(threshold=threshold) for h in product.highlights],
        transparency_note=note,
        source_batch_ids=[b.batch_id for b in batches],
    )


def product_view(db: Session, product: Product, day: date | None = None) -> CatalogProductOut:
    ambient = get_weather(clock.now()).temperature_c
    return _build(db, product, day or earliest_date(product.category), ambient)


def list_catalog(db: Session, delivery_date: date | None) -> list[CatalogProductOut]:
    if delivery_date is not None and delivery_date < clock.now().date():
        raise DomainRuleError("Tanggal kirim tidak boleh sebelum hari ini.")
    return [product_view(db, p, delivery_date) for p in PRODUCTS.values()]
