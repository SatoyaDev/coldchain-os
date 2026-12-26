"""Rekomendasi alokasi batch (BR-24, BR-26) dan batas angkut ``pickup_deadline`` (BR-25).

Fungsi murni (tanpa I/O): jam dan suhu dioper sebagai argumen; parameter dari YAML lewat
``DomainConfig``. LLM tidak ada di sini: kode ini menghitung opsi, kelayakan, risiko, skor,
rute rekomendasi, dan *pagar* untuk LLM (``tie_candidates`` + ``enforce_llm_choice``).

**Penegasan margin:** ``farmer_margin_per_kg`` ditentukan sepenuhnya oleh petani dan
membentuk floor. Sistem tidak mengubah atau menyarankannya. ``estimated_net_margin_per_kg``
hanyalah estimasi tambahan **kas kelompok tani** per kg di atas floor, dipakai semata untuk
membandingkan rute. Floor diperlakukan sebagai biaya tetap.

Model proyeksi per rute (``now`` = ``max(now, intake)``, batch diasumsikan di hub sejak intake)::

    sisa_kini        = current_remaining_hours            bila diberikan (mis. suhu berubah
                                                          sejak intake; dihitung service), atau
                     = basis - jam_sejak_intake * laju_hub   bila None (suhu konstan)
    kategori         = categorize(sisa_kini)                  # kategori saat setoran
    target_jual      = intake_time + min_lead_time_days[kategori]        (BR-24/BR-26)

    LANGSUNG_JUAL    sisa_jual = sisa_kini - max(0, jam(now -> max(target_jual, now))) * laju_hub
    COLD_STORAGE     tiba      = now + transit_hub_ke_CS                  (dwell = now - intake)
                     sisa_jual = sisa_kini - transit*laju_hub - jam_di_CS*laju_CS
                     jam_di_CS = max(target_jual, tiba) - tiba
    EKSPOR           serah     = export_handover_date + export_handover_time
                     sisa_jual = sisa_kini - max(0, jam(now -> serah)) * laju_hub
                                 (tanpa susut transit pembeli)

Seluruh proyeksi berangkat dari ``sisa_kini`` (bukan dari basis) sehingga suhu yang berubah
setelah waktu maju (``advance-time``) ikut terhitung. Serah ekspor yang sudah lewat
diproyeksikan sebagai ``sisa_kini`` (tidak pernah melebihi sisa saat ini) dan tetap tidak
layak karena blocker waktu serah (``export_blockers``).

Kelayakan (BR-23): ``sisa_jual - transit_shelf_life_loss >= min_remaining_on_arrival``;
EKSPOR memakai ``sisa_serah >= min_remaining_on_arrival`` karena tujuannya titik serah
armada, bukan pembeli, dan serah harus masih dapat dikejar.

Margin per kg (``estimated_net_margin_per_kg``; PLACEHOLDER, tanpa ``c_operasional``,
menunggu konfirmasi Yogi)::

    LANGSUNG_JUAL = harga_jual - floor - c_logistik
    COLD_STORAGE  = harga_jual - floor - (c_logistik + biaya_simpan_per_hari * hari_simpan)
    EKSPOR        = harga_ekspor[grade] - floor - c_logistik

``harga_jual`` = harga final bila sisa > ambang (PREMIUM), selain itu harga tier jadwal.
``hari_simpan`` = ``ceil(jam_di_CS / 24)``.

Skor = ``margin * risk_multiplier[risk]`` hanya bila margin > 0; margin <= 0 dibiarkan apa
adanya (mengalikan angka negatif dengan faktor < 1 malah "memperbaikinya").
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal

from app.core.clock import WITA_TZ, to_wita
from app.domain.config import (
    AllocationConfig,
    DomainConfig,
    OrdersConfig,
    PlanningConfig,
    RouteRisk,
    ShelfLifeConfig,
)
from app.domain.pricing import FlashSaleTier, hub_net_margin, selling_price
from app.domain.shelf_life import categorize, decay_rate, hours_between, is_sellable
from app.models.enums import Grade, MaturityLevel, ProductCategory, StorageRoute

_ONE_DAY = timedelta(days=1)


@dataclass(frozen=True)
class AllocationInput:
    """Masukan rekomendasi alokasi untuk satu batch (semua waktu diperlakukan sebagai WITA)."""

    grade: Grade
    maturity_level: MaturityLevel
    intake_time: datetime
    now: datetime
    weight_kg: Decimal
    floor_price_per_kg: int
    final_price_per_kg: int
    flash_sale_schedule: Sequence[FlashSaleTier]
    ambient_temp_c: float  # suhu hub (BMKG atau fallback)
    cold_storage_temp_c: float  # suhu fasilitas
    transit_minutes_to_cold_storage: float  # dari route_matrix.yaml (hub -> cold storage)
    transit_minutes_to_export: float  # dari route_matrix.yaml (hub -> titik serah ekspor)
    cold_storage_free_kg: Decimal | None = None  # sisa kapasitas; hanya untuk catatan
    export_handover_date: date | None = None  # None -> default dari YAML (BR-25)
    # Sisa umur saat ini bila service sudah menghitungnya dari riwayat suhu (BR-06). None ->
    # dihitung dari basis dan suhu hub konstan sejak intake (perilaku lama).
    current_remaining_hours: float | None = None


@dataclass(frozen=True)
class RouteOption:
    """Satu opsi rute pada ``routing_recommendation.options`` (kontrak §5.1)."""

    route: StorageRoute
    feasible: bool
    projected_remaining_hours_at_sale: float
    estimated_net_margin_per_kg: (
        int | None
    )  # None bila tidak layak; kas kelompok, bukan margin petani
    risk: RouteRisk
    blockers: tuple[str, ...]
    notes: tuple[str, ...]
    score: Decimal | None  # None bila tidak layak


@dataclass(frozen=True)
class RoutingRecommendation:
    """Hasil deterministik rekomendasi alokasi; ``summary`` dan ``analysis_status`` milik S8."""

    recommended_route: StorageRoute | None  # None bila tidak ada rute layak
    allowed_routes: tuple[StorageRoute, ...]
    options: tuple[RouteOption, ...]
    tie_candidates: tuple[StorageRoute, ...]  # satu-satunya pilihan yang boleh diambil LLM


# --- risiko, skor, rentang seri ------------------------------------------------------------


def classify_risk(projected_remaining_hours: float, cfg: AllocationConfig) -> RouteRisk:
    """Risiko dari sisa umur saat jual (RENDAH >= low, SEDANG >= medium, selain itu TINGGI)."""
    if projected_remaining_hours >= cfg.risk_low_min_hours:
        return RouteRisk.RENDAH
    if projected_remaining_hours >= cfg.risk_medium_min_hours:
        return RouteRisk.SEDANG
    return RouteRisk.TINGGI


def score_route(margin_per_kg: int, risk: RouteRisk, cfg: AllocationConfig) -> Decimal:
    """Skor = ``margin * risk_multiplier`` untuk margin positif; margin <= 0 apa adanya."""
    if margin_per_kg > 0:
        return Decimal(margin_per_kg) * cfg.risk_multiplier[risk]
    return Decimal(margin_per_kg)


def tie_candidates(
    options: Sequence[RouteOption], cfg: AllocationConfig
) -> tuple[StorageRoute, ...]:
    """Rute layak yang skornya dalam ``tie_margin_percent`` dari skor terbaik (pagar LLM).

    Skor terbaik > 0: ``skor >= terbaik * (1 - tie/100)``. Skor terbaik <= 0: hanya yang sama
    persis. Rute ``feasible: false`` tidak pernah masuk. Urutan mengikuti ``options``.
    """
    scored = [o for o in options if o.feasible and o.score is not None]
    if not scored:
        return ()
    best = max(o.score for o in scored if o.score is not None)
    margin_factor = Decimal(1) - cfg.tie_margin_percent / Decimal(100)
    threshold = best * margin_factor if best > 0 else best
    return tuple(o.route for o in scored if o.score is not None and o.score >= threshold)


def enforce_llm_choice(
    recommendation: RoutingRecommendation, picked: StorageRoute | None
) -> StorageRoute | None:
    """Menegakkan pagar BR-24: pilihan LLM hanya sah bila ada di ``tie_candidates``.

    Selain itu dipakai rute rekomendasi deterministik (skor tertinggi).
    """
    if picked is not None and picked in recommendation.tie_candidates:
        return picked
    return recommendation.recommended_route


# --- batas angkut BR-25 --------------------------------------------------------------------


def default_export_handover_date(intake_time: datetime, cfg: PlanningConfig) -> date:
    """Tanggal serah ekspor default = tanggal(intake) + ``export_default_handover_days``."""
    return to_wita(intake_time).date() + timedelta(days=cfg.export_default_handover_days)


def export_handover_datetime(handover_date: date, cfg: PlanningConfig) -> datetime:
    """Waktu serah ekspor = tanggal serah + ``export_handover_time`` (WITA)."""
    return datetime.combine(handover_date, cfg.export_handover_time, tzinfo=WITA_TZ)


def pickup_deadline_to_buyer(
    delivery_date: date, travel_minutes: float, cfg: OrdersConfig
) -> datetime:
    """Ke pembeli: ``delivery_date + route_delivery_deadline - waktu tempuh`` (BR-25)."""
    arrival = datetime.combine(delivery_date, cfg.route_delivery_deadline, tzinfo=WITA_TZ)
    return arrival - timedelta(minutes=travel_minutes)


def pickup_deadline_to_cold_storage(
    intake_time: datetime, now: datetime, cfg: ShelfLifeConfig
) -> datetime:
    """Ke cold storage: ``intake + max_hours_before_cold_storage``; ``now`` bila sudah lewat."""
    deadline = to_wita(intake_time) + timedelta(hours=cfg.max_hours_before_cold_storage)
    return max(deadline, to_wita(now))


def pickup_deadline_to_export(
    intake_time: datetime,
    handover_date: date | None,
    travel_minutes: float,
    cfg: PlanningConfig,
) -> datetime:
    """Ke ekspor: ``waktu serah - waktu tempuh``; tanggal default dari YAML bila ``None``."""
    chosen = handover_date or default_export_handover_date(intake_time, cfg)
    return export_handover_datetime(chosen, cfg) - timedelta(minutes=travel_minutes)


# --- kelayakan rute EKSPOR -----------------------------------------------------------------


def export_blockers(
    remaining_at_handover_hours: float,
    now: datetime,
    handover: datetime,
    transit_minutes: float,
    cfg: ShelfLifeConfig,
) -> list[str]:
    """Alasan rute EKSPOR tidak layak (daftar kosong = layak). Fungsi murni.

    Aturan (susut transit pembeli 8 jam TIDAK dipakai; tujuannya titik serah armada):

    1. waktu serah masih terkejar: ``handover - transit >= now``;
    2. sisa umur saat serah ``>= min_remaining_on_arrival_hours``.

    Teks dan urutan pesan dipertahankan karena pesan pertama tampil ke pengguna lewat
    ``routing-decisions``. Batas eksak (sama dengan) dinyatakan layak.
    """
    blockers: list[str] = []
    pickup = to_wita(handover) - timedelta(minutes=transit_minutes)
    if pickup < to_wita(now):
        blockers.append("Waktu serah ke armada ekspor tidak dapat dipenuhi.")
    if remaining_at_handover_hours < cfg.min_remaining_on_arrival_hours:
        blockers.append("Sisa umur saat serah ke armada ekspor di bawah batas minimum.")
    return blockers


def is_export_feasible(
    remaining_at_handover_hours: float,
    now: datetime,
    handover: datetime,
    transit_minutes: float,
    cfg: ShelfLifeConfig,
) -> bool:
    """True bila rute EKSPOR layak (tidak ada ``export_blockers``)."""
    return not export_blockers(remaining_at_handover_hours, now, handover, transit_minutes, cfg)


# --- rekomendasi alokasi -------------------------------------------------------------------


def _format_kg(value: Decimal) -> str:
    """Berat tanpa nol di belakang: ``135.00`` -> ``'135'``, ``100.50`` -> ``'100.5'``."""
    return format(value.normalize(), "f")


def _lead_label(category: ProductCategory, lead_days: int) -> str:
    name = "Premium" if category == ProductCategory.PREMIUM else "Flash Sale"
    return f"{name} (H+{lead_days})"


def recommend_routing(inp: AllocationInput, cfg: DomainConfig) -> RoutingRecommendation:
    """Menghitung ``routing_recommendation`` deterministik untuk satu batch (BR-24, BR-26).

    Mengembalikan opsi untuk tiap rute di ``allocation.allowed_routes[kematangan]`` (urutan
    YAML), rute rekomendasi (skor tertinggi; seri -> urutan YAML), dan ``tie_candidates``.
    """
    sl = cfg.shelf_life
    intake = to_wita(inp.intake_time)
    now = max(to_wita(inp.now), intake)
    base = sl.base_shelf_life_hours[inp.maturity_level]
    hub_rate = decay_rate(inp.ambient_temp_c, sl)
    cs_rate = decay_rate(inp.cold_storage_temp_c, sl)

    if inp.current_remaining_hours is None:
        remaining_now = base - hours_between(intake, now) * hub_rate
    else:
        remaining_now = inp.current_remaining_hours
    category = categorize(remaining_now, sl)
    lead_days = cfg.orders.min_lead_time_days[category]
    sale_target = intake + timedelta(days=lead_days)

    def build(
        route: StorageRoute,
        remaining_at_sale: float,
        feasible: bool,
        margin: int | None,
        blockers: list[str],
        notes: list[str],
    ) -> RouteOption:
        risk = classify_risk(remaining_at_sale, cfg.allocation)
        score = (
            score_route(margin, risk, cfg.allocation) if feasible and margin is not None else None
        )
        return RouteOption(
            route=route,
            feasible=feasible,
            projected_remaining_hours_at_sale=remaining_at_sale,
            estimated_net_margin_per_kg=margin if feasible else None,
            risk=risk,
            blockers=tuple(blockers),
            notes=tuple(notes),
            score=score,
        )

    def direct_sale() -> RouteOption:
        sale_time = max(sale_target, now)
        remaining = remaining_now - max(0.0, hours_between(now, sale_time)) * hub_rate
        feasible = is_sellable(remaining, sl)
        margin = None
        blockers: list[str] = []
        if feasible:
            _, price = selling_price(remaining, inp.final_price_per_kg, inp.flash_sale_schedule, sl)
            margin = hub_net_margin(price, inp.floor_price_per_kg, cfg.pricing.c_logistik_per_kg)
        else:
            label = _lead_label(category, lead_days)
            blockers.append(f"Sisa umur di suhu hub tidak memenuhi lead time {label}.")
        return build(StorageRoute.LANGSUNG_JUAL, remaining, feasible, margin, blockers, [])

    def cold_storage() -> RouteOption:
        transit_hours = inp.transit_minutes_to_cold_storage / 60.0
        arrival = now + timedelta(minutes=inp.transit_minutes_to_cold_storage)
        remaining_on_arrival = remaining_now - transit_hours * hub_rate
        sale_time = max(sale_target, arrival)
        stored = sale_time - arrival
        remaining = remaining_on_arrival - (stored.total_seconds() / 3600.0) * cs_rate
        storage_days = -((-stored) // _ONE_DAY)  # ceil(jam_di_CS / 24) tanpa galat float
        feasible = is_sellable(remaining, sl)
        margin = None
        blockers: list[str] = []
        if feasible:
            _, price = selling_price(remaining, inp.final_price_per_kg, inp.flash_sale_schedule, sl)
            cost = cfg.pricing.c_logistik_per_kg + (
                cfg.pricing.cold_storage_fee_per_kg_per_day * storage_days
            )
            margin = hub_net_margin(price, inp.floor_price_per_kg, cost)
        else:
            blockers.append(
                "Sisa umur saat dijual dari cold storage tidak memenuhi batas layak jual."
            )
        notes: list[str] = []
        free = inp.cold_storage_free_kg
        if free is not None:
            notes.append(f"Kapasitas cold storage tersisa {_format_kg(free)} kg.")
            if inp.weight_kg > free:
                notes.append("Berat setoran melebihi sisa kapasitas cold storage.")
        return build(StorageRoute.COLD_STORAGE, remaining, feasible, margin, blockers, notes)

    def export() -> RouteOption:
        handover_date = inp.export_handover_date or default_export_handover_date(
            intake, cfg.planning
        )
        handover = export_handover_datetime(handover_date, cfg.planning)
        remaining = remaining_now - max(0.0, hours_between(now, handover)) * hub_rate
        blockers = export_blockers(remaining, now, handover, inp.transit_minutes_to_export, sl)
        feasible = not blockers
        margin = None
        if feasible:
            margin = hub_net_margin(
                cfg.pricing.export_price_per_kg[inp.grade],
                inp.floor_price_per_kg,
                cfg.pricing.c_logistik_per_kg,
            )
        return build(StorageRoute.EKSPOR, remaining, feasible, margin, blockers, [])

    builders = {
        StorageRoute.LANGSUNG_JUAL: direct_sale,
        StorageRoute.COLD_STORAGE: cold_storage,
        StorageRoute.EKSPOR: export,
    }
    allowed = cfg.allocation.allowed_routes[inp.maturity_level]
    options = tuple(builders[route]() for route in allowed)

    best: RouteOption | None = None
    for opt in options:
        if not (opt.feasible and opt.score is not None):
            continue
        if best is None or (best.score is not None and opt.score > best.score):
            best = opt  # seri dimenangkan rute yang lebih dulu di urutan YAML

    return RoutingRecommendation(
        recommended_route=best.route if best else None,
        allowed_routes=allowed,
        options=options,
        tie_candidates=tie_candidates(options, cfg.allocation),
    )


__all__ = [
    "AllocationInput",
    "RouteOption",
    "RoutingRecommendation",
    "classify_risk",
    "default_export_handover_date",
    "enforce_llm_choice",
    "export_blockers",
    "export_handover_datetime",
    "is_export_feasible",
    "pickup_deadline_to_buyer",
    "pickup_deadline_to_cold_storage",
    "pickup_deadline_to_export",
    "recommend_routing",
    "score_route",
    "tie_candidates",
]
