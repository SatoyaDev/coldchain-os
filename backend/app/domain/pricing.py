"""Mesin harga: harga dasar, rekomendasi BR-18, margin BR-09, dan jadwal flash sale BR-21.

Fungsi murni (tanpa I/O). Semua parameter berasal dari ``PricingConfig`` (YAML).
Uang selalu ``int`` rupiah; hitungan antara memakai ``Decimal`` yang dibuat dari string
agar pembulatan ``ROUND_HALF_UP`` deterministik (kontrak §1, BR-14).

Alur harga (BR-01, BR-18): ``floor`` (batas bawah mutlak) -> ``rekomendasi`` -> ``harga final``.

* **Floor (BR-01):** ``floor = biaya_produksi + margin_petani``. Margin petani ditentukan
  sepenuhnya oleh petani dan membentuk floor; sistem tidak mengubah atau menyarankannya.
* **Rekomendasi / batas atas (BR-18)**::

      upper_bound = P_premium*p_premium + P_flash*p_flash - C_logistik - C_operasional
      P_flash     = P_premium * (1 - diskon_referensi/100)
      p_premium   = forecast exponential smoothing (dibulatkan 4 desimal)
      p_flash     = 1 - p_premium - p_susut

  Bila ``upper_bound < floor``, ``P_premium`` dinaikkan bertahap (``escalate_market_price``)
  dan semuanya (termasuk ``P_flash``) dihitung ulang. Bila iterasi habis: ``is_feasible=False``
  dan rekomendasi = floor. Mekanisme kenaikan itu **placeholder** menunggu Yogi dan hanya
  berada di satu fungsi.
* **Harga final:** bebas, satu-satunya batas keras adalah floor; di atas rekomendasi hanya
  ``warnings``.
* **Jadwal flash sale (BR-21):** ``harga_tier = max(ROUND_HALF_UP(final*(1-diskon/100)), floor)``.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from app.domain.config import DiscountTier, PricingConfig, ShelfLifeConfig
from app.domain.errors import DomainRuleError
from app.domain.shelf_life import categorize
from app.models.enums import Grade, ProductCategory

FORECAST_METHOD = "SIMPLE_EXPONENTIAL_SMOOTHING"
_FOUR_PLACES = Decimal("0.0001")


class PriceBelowFloorError(DomainRuleError):
    """Harga di bawah harga dasar petani (BR-01); pesan mengikuti kontrak §6.2."""

    def __init__(self, floor_price_per_kg: int) -> None:
        floor_text = format_rupiah(floor_price_per_kg)
        super().__init__(f"Harga jual tidak boleh di bawah harga dasar petani ({floor_text}).")
        self.floor_price_per_kg = floor_price_per_kg


@dataclass(frozen=True)
class PriceRecommendation:
    """Hasil rekomendasi harga + rincian ``breakdown`` untuk ``price-preview`` (kontrak §6.2)."""

    grade: Grade
    floor_price_per_kg: int
    market_reference_price_per_kg: int
    adjusted_market_price_per_kg: int
    p_flash_price_per_kg: int
    recommended_price_per_kg: int
    p_premium: Decimal
    p_flash: Decimal
    p_susut: Decimal
    c_logistik_per_kg: int
    c_operasional_per_kg: int
    escalation_steps: int
    is_feasible: bool
    is_at_floor_price: bool
    forecast_method: str
    warnings: tuple[str, ...]


@dataclass(frozen=True)
class FinalPriceCheck:
    """Hasil pengecekan harga final terhadap floor dan rekomendasi."""

    final_price_per_kg: int
    is_at_floor_price: bool
    warnings: tuple[str, ...]


@dataclass(frozen=True)
class FlashSaleTier:
    """Satu baris ``flash_sale_schedule`` (snapshot per batch, BR-21)."""

    max_hours: float
    discount_percent: Decimal
    price_per_kg: int
    is_at_floor_price: bool


# --- utilitas uang -------------------------------------------------------------------------


def round_half_up(value: Decimal | float | int | str) -> int:
    """Membulatkan ke rupiah utuh dengan ``ROUND_HALF_UP`` (2,5 -> 3; bukan pembulatan bankir).

    Angka negatif dibulatkan menjauhi nol (``-2.5 -> -3``); aman untuk harga yang selalu positif.
    """
    return int(Decimal(str(value)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def format_rupiah(amount: int) -> str:
    """Format rupiah berpemisah titik, mis. ``35000`` -> ``"Rp35.000"``."""
    return f"Rp{amount:,}".replace(",", ".")


# --- floor & margin ------------------------------------------------------------------------


def floor_price(production_cost_per_kg: int, farmer_margin_per_kg: int) -> int:
    """Harga dasar petani (BR-01): ``biaya_produksi + margin_petani``.

    Margin petani ditentukan petani; sistem hanya menjumlahkannya, tidak menyarankannya.
    """
    if production_cost_per_kg <= 0 or farmer_margin_per_kg <= 0:
        raise DomainRuleError("Biaya produksi dan margin petani harus lebih dari 0.")
    return production_cost_per_kg + farmer_margin_per_kg


def hub_net_margin(price_per_kg: int, floor_price_per_kg: int, cost_per_kg: int) -> int:
    """Margin bersih hub per kg (BR-09): ``harga - floor - biaya_per_kg``; boleh negatif.

    Ini estimasi tambahan **kas kelompok tani** di atas floor. Floor diperlakukan sebagai
    biaya tetap (hak petani); angka ini bukan saran untuk mengubah margin petani.
    """
    return price_per_kg - floor_price_per_kg - cost_per_kg


# --- forecast p_premium --------------------------------------------------------------------


def exponential_smoothing(history: Sequence[Decimal], alpha: Decimal) -> Decimal:
    """Simple exponential smoothing: ``s1 = x1; st = alpha*xt + (1-alpha)*s(t-1)``.

    Prakiraan = nilai ``s`` terakhir. ``alpha = 1`` berarti hanya nilai terakhir yang dipakai.
    """
    if not history:
        raise DomainRuleError("Riwayat penjualan premium tidak boleh kosong.")
    smoothed = history[0]
    for observed in history[1:]:
        smoothed = alpha * observed + (Decimal(1) - alpha) * smoothed
    return smoothed


def forecast_premium_share(history: Sequence[Decimal], alpha: Decimal) -> Decimal:
    """``p_premium`` untuk rumus BR-18, dibulatkan 4 desimal (``ROUND_HALF_UP``).

    Dibulatkan agar nilai pada ``breakdown`` (mis. 0,5976) cukup untuk mereproduksi
    rekomendasi persis seperti contoh kontrak §6.2 (Rp38.010).
    """
    return exponential_smoothing(history, alpha).quantize(_FOUR_PLACES, rounding=ROUND_HALF_UP)


# --- rekomendasi BR-18 ---------------------------------------------------------------------


def escalate_market_price(base_price: Decimal, step: int, step_percent: Decimal) -> Decimal:
    """MEKANISME KENAIKAN P_premium (PLACEHOLDER menunggu mekanisme final Yogi).

    Bertingkat majemuk: ``P = base * (1 + step_percent/100) ** step``. Hanya fungsi ini yang
    diganti bila Yogi menetapkan mekanisme lain; kontrak dan pemanggilnya tidak berubah.
    """
    return base_price * (Decimal(1) + step_percent / Decimal(100)) ** step


def recommend_price(
    grade: Grade, floor_price_per_kg: int, cfg: PricingConfig
) -> PriceRecommendation:
    """Rekomendasi harga premium per grade (BR-18) dengan pengecekan floor (BR-01).

    ``upper_bound`` dihitung dari ``Decimal`` penuh sebelum pembulatan, dan ``p_premium``
    sudah dibulatkan 4 desimal. Pada eskalasi >= 2 langkah, hasilnya bisa berselisih Rp1
    dari hitungan tangan yang memakai angka tampilan (``adjusted_market_price_per_kg`` dan
    ``p_flash_price_per_kg`` yang sudah dibulatkan ke rupiah).
    """
    p_premium = forecast_premium_share(cfg.premium_share_history, cfg.forecast_alpha)
    p_flash = Decimal(1) - p_premium - cfg.p_susut
    flash_factor = Decimal(1) - cfg.p_flash_reference_discount_percent / Decimal(100)
    overhead = cfg.c_logistik_per_kg + cfg.c_operasional_per_kg
    base_price = Decimal(cfg.normal_price_per_kg[grade])
    floor_dec = Decimal(floor_price_per_kg)

    step = 0
    while True:
        market = escalate_market_price(base_price, step, cfg.escalation_step_percent)
        flash_price = market * flash_factor
        upper_bound = market * p_premium + flash_price * p_flash - overhead
        if upper_bound >= floor_dec:
            is_feasible = True
            break
        if step >= cfg.escalation_max_iterations:
            is_feasible = False
            break
        step += 1

    warnings: tuple[str, ...] = ()
    if is_feasible:
        recommended = round_half_up(upper_bound)  # upper_bound >= floor (bilangan bulat)
    else:
        recommended = floor_price_per_kg
        warnings = (
            f"Rekomendasi tidak dapat mencapai harga dasar setelah {step} kali kenaikan harga "
            f"acuan; rekomendasi dinaikkan ke harga dasar {format_rupiah(floor_price_per_kg)}.",
        )

    return PriceRecommendation(
        grade=grade,
        floor_price_per_kg=floor_price_per_kg,
        market_reference_price_per_kg=cfg.normal_price_per_kg[grade],
        adjusted_market_price_per_kg=round_half_up(market),
        p_flash_price_per_kg=round_half_up(flash_price),
        recommended_price_per_kg=recommended,
        p_premium=p_premium,
        p_flash=p_flash,
        p_susut=cfg.p_susut,
        c_logistik_per_kg=cfg.c_logistik_per_kg,
        c_operasional_per_kg=cfg.c_operasional_per_kg,
        escalation_steps=step,
        is_feasible=is_feasible,
        is_at_floor_price=recommended == floor_price_per_kg,
        forecast_method=FORECAST_METHOD,
        warnings=warnings,
    )


def evaluate_final_price(
    final_price_per_kg: int | None, rec: PriceRecommendation
) -> FinalPriceCheck:
    """Memeriksa harga final (BR-01, BR-18).

    ``None`` -> ``max(rekomendasi, floor)``. Di bawah floor -> ``PriceBelowFloorError``.
    Di atas rekomendasi diizinkan dan hanya memberi ``warnings``.
    """
    final = (
        max(rec.recommended_price_per_kg, rec.floor_price_per_kg)
        if final_price_per_kg is None
        else final_price_per_kg
    )
    if final < rec.floor_price_per_kg:
        raise PriceBelowFloorError(rec.floor_price_per_kg)
    warnings: tuple[str, ...] = ()
    if final > rec.recommended_price_per_kg:
        warnings = (
            f"Harga final {format_rupiah(final)} berada di atas rekomendasi "
            f"{format_rupiah(rec.recommended_price_per_kg)}.",
        )
    return FinalPriceCheck(
        final_price_per_kg=final,
        is_at_floor_price=final == rec.floor_price_per_kg,
        warnings=warnings,
    )


# --- jadwal flash sale BR-21 ---------------------------------------------------------------


def build_flash_sale_schedule(
    final_price_per_kg: int, floor_price_per_kg: int, tiers: Sequence[DiscountTier]
) -> tuple[FlashSaleTier, ...]:
    """Jadwal harga flash sale (snapshot per batch, BR-21), urut naik menurut ``max_hours``.

    ``price = max(ROUND_HALF_UP(final * (1 - diskon/100)), floor)``; ``is_at_floor_price``
    bernilai true bila harga ditahan di floor. ``tiers`` kosong -> ``DomainRuleError``.
    """
    if not tiers:
        raise DomainRuleError("Tier diskon flash sale tidak tersedia.")
    schedule: list[FlashSaleTier] = []
    for tier in sorted(tiers, key=lambda t: t.max_hours):
        raw = Decimal(final_price_per_kg) * (Decimal(100) - tier.discount_percent) / Decimal(100)
        price = max(round_half_up(raw), floor_price_per_kg)
        schedule.append(
            FlashSaleTier(
                max_hours=tier.max_hours,
                discount_percent=tier.discount_percent,
                price_per_kg=price,
                is_at_floor_price=price == floor_price_per_kg,
            )
        )
    return tuple(schedule)


def flash_tier_for(remaining_hours: float, schedule: Sequence[FlashSaleTier]) -> FlashSaleTier:
    """Tier dengan ``max_hours`` terkecil yang ``>= sisa jam`` (BR-02/BR-21).

    Sisa umur <= 0 memakai tier terkecil; sisa umur di atas semua tier (batch masih PREMIUM)
    memakai tier tertinggi (sesuai ``flash_sale_price_per_kg`` pada kontrak §5.1).
    """
    if not schedule:
        raise DomainRuleError("Jadwal flash sale tidak tersedia.")
    ordered = sorted(schedule, key=lambda t: t.max_hours)  # tidak bergantung urutan masukan
    for tier in ordered:
        if tier.max_hours >= remaining_hours:
            return tier
    return ordered[-1]


def selling_price(
    remaining_hours: float,
    final_price_per_kg: int,
    schedule: Sequence[FlashSaleTier],
    shelf_life_cfg: ShelfLifeConfig,
) -> tuple[ProductCategory, int]:
    """Kategori dan harga jual per kg untuk sisa umur tertentu (BR-02).

    ``PREMIUM`` = harga final; ``FLASH_SALE`` = harga tier pada jadwal.
    """
    category = categorize(remaining_hours, shelf_life_cfg)
    if category == ProductCategory.PREMIUM:
        return category, final_price_per_kg
    return category, flash_tier_for(remaining_hours, schedule).price_per_kg
