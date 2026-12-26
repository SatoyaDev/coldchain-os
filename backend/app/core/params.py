import copy
import math
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path
from typing import TYPE_CHECKING, Any

import yaml

from app.core.config import get_settings

if TYPE_CHECKING:
    from app.domain.config import DomainConfig


def _read_yaml_file(path: Path) -> dict[str, Any]:
    """Membaca berkas YAML menjadi dict read-only tanpa validasi aturan bisnis."""
    with path.open("r", encoding="utf-8") as handle:
        data = yaml.safe_load(handle)
    if not isinstance(data, dict):
        raise ValueError(f"Isi YAML pada {path} harus berupa mapping tingkat atas.")
    return data


_ROUTE_NAMES = frozenset({"LANGSUNG_JUAL", "COLD_STORAGE", "EKSPOR"})
_MATURITY_NAMES = ("SANGAT_MATANG", "CUKUP_MATANG", "SIAP_EKSPOR")


def _dec(raw: Any) -> Decimal:
    return Decimal(str(raw))


def _validate_forecast(pricing: dict[str, Any]) -> None:
    """Aturan: 0 <= p_premium <= 1 - p_susut (p_premium = hasil forecast), plus rentang input."""
    # Impor di dalam fungsi agar ``app.core.params`` tidak memuat ``app.domain`` saat modul
    # diimpor (``domain`` boleh mengimpor ``app.core.clock``, tetapi bukan ``core.params``).
    from app.domain.pricing import exponential_smoothing, forecast_premium_share

    history = [_dec(x) for x in pricing["sales_forecast"]["premium_share_history"]["values"]]
    if not history or any(x < 0 or x > 1 for x in history):
        raise ValueError(
            "premium_share_history harus berisi minimal satu nilai "
            "dan setiap nilai di antara 0 dan 1."
        )
    alpha = _dec(pricing["sales_forecast"]["alpha"]["value"])
    if not (0 < alpha <= 1):
        raise ValueError("alpha harus lebih dari 0 dan paling besar 1.")
    p_susut = _dec(pricing["upper_bound_formula"]["p_susut"]["value"])
    if not (0 <= p_susut <= 1):
        raise ValueError("p_susut harus di antara 0 dan 1.")
    # Dicek pada nilai mentah DAN nilai terbulat (yang dipakai rumus): 0,90004 dibulatkan
    # menjadi 0,9000 sehingga lolos bila hanya nilai terbulat yang diperiksa.
    raw = exponential_smoothing(history, alpha)
    rounded = forecast_premium_share(history, alpha)
    upper = 1 - p_susut
    if not (0 <= raw <= upper and 0 <= rounded <= upper):
        raise ValueError(
            f"Prakiraan p_premium ({raw}) harus berada di antara 0 dan 1 - p_susut ({upper})."
        )


def _validate_tiers(params: dict[str, Any]) -> None:
    """Aturan: max_hours > 0 tanpa duplikat, diskon 0..100, tier tertinggi = ambang flash sale."""
    tiers = params["pricing"]["flash_sale_discount_tiers"]["tiers"]
    if not tiers:
        raise ValueError("flash_sale_discount_tiers.tiers tidak boleh kosong.")
    max_hours = [_dec(t["max_hours"]) for t in tiers]
    if any(h <= 0 for h in max_hours):
        raise ValueError("max_hours pada flash_sale_discount_tiers harus lebih dari 0.")
    if len(set(max_hours)) != len(max_hours):
        raise ValueError("max_hours pada flash_sale_discount_tiers tidak boleh duplikat.")
    if any(not (0 <= _dec(t["discount_percent"]) <= 100) for t in tiers):
        raise ValueError(
            "discount_percent pada flash_sale_discount_tiers harus di antara 0 dan 100."
        )
    threshold = _dec(params["shelf_life"]["flash_sale_threshold_hours"]["value"])
    if max(max_hours) != threshold:
        raise ValueError(
            f"max_hours tertinggi pada flash_sale_discount_tiers ({max(max_hours)}) harus sama "
            f"dengan flash_sale_threshold_hours ({threshold})."
        )


def _validate_routes(params: dict[str, Any]) -> None:
    """Aturan: tiap kematangan punya daftar rute tidak kosong, anggota {LANGSUNG_JUAL, ...}."""
    allowed = params["allocation"]["allowed_routes"]
    if not set(_MATURITY_NAMES) <= set(allowed):
        raise ValueError(f"allocation.allowed_routes harus memuat {', '.join(_MATURITY_NAMES)}.")
    foreign = sorted(set(allowed) - set(_MATURITY_NAMES))
    if foreign:
        raise ValueError(
            "allocation.allowed_routes memuat kunci kematangan tidak dikenal: "
            f"{', '.join(foreign)}."
        )
    for maturity in _MATURITY_NAMES:
        routes = allowed[maturity]
        if not routes:
            raise ValueError(f"allocation.allowed_routes[{maturity}] tidak boleh kosong.")
        if len(set(routes)) != len(routes):
            raise ValueError(f"allocation.allowed_routes[{maturity}] memuat rute duplikat.")
        unknown = sorted(set(routes) - _ROUTE_NAMES)
        if unknown:
            raise ValueError(
                f"allocation.allowed_routes[{maturity}] memuat rute tidak dikenal: "
                f"{', '.join(unknown)}."
            )


def _find_non_finite(node: Any, path: str = "") -> str | None:
    """Mencari nilai float NaN/Inf di seluruh pohon YAML; string (mis. adm4_code) diabaikan."""
    if isinstance(node, float):
        return None if math.isfinite(node) else path
    if isinstance(node, dict):
        for key, value in node.items():
            found = _find_non_finite(value, f"{path}.{key}" if path else str(key))
            if found:
                return found
    elif isinstance(node, list | tuple):
        for index, value in enumerate(node):
            found = _find_non_finite(value, f"{path}[{index}]")
            if found:
                return found
    return None


def _validate_numeric_ranges(params: dict[str, Any]) -> None:
    """Aturan rentang angka tunggal (positif, non-negatif, persentase 0..100)."""
    shelf = params["shelf_life"]
    pricing = params["pricing"]
    allocation = params["allocation"]
    if _dec(shelf["q10_coefficient"]["value"]) <= 0:
        raise ValueError("q10_coefficient harus lebih dari 0.")
    for maturity, node in shelf["base_shelf_life_hours"].items():
        if _dec(node["value"]) <= 0:
            raise ValueError(f"base_shelf_life_hours[{maturity}] harus lebih dari 0.")
    if _dec(allocation["tie_margin_percent"]["value"]) < 0:
        raise ValueError("tie_margin_percent tidak boleh negatif.")
    reference_discount = _dec(
        pricing["upper_bound_formula"]["p_flash_reference_discount_percent"]["value"]
    )
    if not (0 <= reference_discount <= 100):
        raise ValueError("p_flash_reference_discount_percent harus di antara 0 dan 100.")
    if _dec(pricing["price_escalation"]["step_percent"]["value"]) < 0:
        raise ValueError("escalation_step_percent tidak boleh negatif.")
    if _dec(pricing["price_escalation"]["max_iterations"]["value"]) < 0:
        raise ValueError("escalation_max_iterations tidak boleh negatif (0 berarti dimatikan).")


def _validate_risk(allocation: dict[str, Any]) -> None:
    """Aturan: low_min_hours >= medium_min_hours; pengali risiko > 0 (hingga dicek terpisah)."""
    levels = allocation["risk_levels"]
    if _dec(levels["low_min_hours"]["value"]) < _dec(levels["medium_min_hours"]["value"]):
        raise ValueError(
            "risk_levels.low_min_hours harus lebih besar atau sama dengan medium_min_hours."
        )
    for name in ("RENDAH", "SEDANG", "TINGGI"):
        if _dec(allocation["risk_multiplier"][name]["value"]) <= 0:
            raise ValueError(f"risk_multiplier[{name}] harus lebih dari 0.")


def _validate_forecast_method(pricing: dict[str, Any]) -> None:
    """Aturan: metode forecast di YAML harus yang benar-benar diimplementasikan kode."""
    from app.domain.pricing import FORECAST_METHOD

    method = pricing["sales_forecast"]["method"]
    if method != FORECAST_METHOD:
        raise ValueError(f"sales_forecast.method harus {FORECAST_METHOD}, bukan {method}.")


# Satu-satunya kunci YAML yang memang bertipe boolean.
_BOOL_KEYS = frozenset({"has_thermal_box", "is_available", "must_return_to_hub"})


def _find_stray_bool(node: Any, path: str = "") -> str | None:
    """``True`` lolos sebagai angka 1 di Python, jadi bool ditolak di luar kunci boolean."""
    if isinstance(node, dict):
        items = [(f"{path}.{k}" if path else str(k), k, v) for k, v in node.items()]
    elif isinstance(node, list | tuple):
        items = [(f"{path}[{i}]", None, v) for i, v in enumerate(node)]
    else:
        return None
    for child_path, key, value in items:
        if isinstance(value, bool) and key not in _BOOL_KEYS:
            return child_path
        found = _find_stray_bool(value, child_path)
        if found:
            return found
    return None


# (jalur, batas bawah, boleh sama dengan batas bawah)
_BOUNDS: tuple[tuple[str, int, bool], ...] = (
    ("shelf_life.flash_sale_threshold_hours.value", 0, False),
    ("shelf_life.min_remaining_on_arrival_hours.value", 0, True),
    ("shelf_life.sangat_matang_max_hours_at_hub.value", 0, False),
    ("shelf_life.max_hours_before_cold_storage.value", 0, False),
    ("shelf_life.transit_shelf_life_loss_hours.value", 0, True),
    ("pricing.normal_price_per_kg.A.value", 0, False),
    ("pricing.normal_price_per_kg.B.value", 0, False),
    ("pricing.export_price_per_kg.A.value", 0, False),
    ("pricing.export_price_per_kg.B.value", 0, False),
    ("pricing.cold_storage_fee_per_kg_per_day.value", 0, True),
    ("pricing.upper_bound_formula.c_logistik_per_kg.value", 0, True),
    ("pricing.upper_bound_formula.c_operasional_per_kg.value", 0, True),
    ("orders.min_lead_time_days.PREMIUM.value", 0, True),
    ("orders.min_lead_time_days.FLASH_SALE.value", 0, True),
    ("planning.planning_horizon_hours.value", 0, False),
    ("planning.export_handover.export_default_handover_days.value", 0, True),
    ("planning.dispatch_preparation_minutes.value", 0, True),
    ("planning.cold_storage_warning_percent.value", 0, False),
    ("routing.max_intermediate_stops.value", 0, False),
    ("simulation.advance_time_max_hours", 0, False),
    ("external_services.bmkg.timeout_seconds", 0, False),
    ("external_services.bmkg.max_retries", 0, True),
    ("external_services.bmkg.max_slot_gap_hours", 0, False),
    ("external_services.llm.timeout_seconds", 0, False),
    ("external_services.llm.max_retries", 0, True),
)


def _validate_bounds(params: dict[str, Any]) -> None:
    for path, minimum, inclusive in _BOUNDS:
        node: Any = params
        for key in path.split("."):
            node = node[key]
        if not isinstance(node, int | float):
            raise ValueError(f"{path} harus berupa angka.")
        if node < minimum or (node == minimum and not inclusive):
            rule = "tidak boleh negatif" if inclusive else "harus lebih dari 0"
            raise ValueError(f"{path} {rule}.")
    simulation = params["simulation"]
    if _dec(simulation["storage_temp_min_c"]) >= _dec(simulation["storage_temp_max_c"]):
        raise ValueError("simulation.storage_temp_min_c harus lebih kecil dari storage_temp_max_c.")


def _require_number(value: Any, label: str, *, positive: bool = True) -> None:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        raise ValueError(f"route_matrix.yaml: {label} harus berupa angka.")
    if value < 0 or (positive and value == 0):
        rule = "harus lebih dari 0" if positive else "tidak boleh negatif"
        raise ValueError(f"route_matrix.yaml: {label} {rule}.")


def validate_route_matrix(data: dict[str, Any]) -> None:
    """Lokasi unik; rute berjarak dan berdurasi positif antara lokasi dikenal, tanpa duplikat."""
    try:
        meta = data["metadata"]
        _require_number(meta["default_stop_dwell_minutes"], "dwell", positive=False)
        _require_number(meta["fallback_circuity_factor"], "fallback_circuity_factor")
        _require_number(meta["fallback_average_speed_kmh"], "fallback_average_speed_kmh")
        ids = [str(location["location_id"]) for location in data["locations"]]
        if len(set(ids)) != len(ids):
            raise ValueError("route_matrix.yaml: location_id duplikat.")
        pairs: set[frozenset[str]] = set()
        for route in data["routes"]:
            origin, destination = str(route["from"]), str(route["to"])
            if origin == destination or not {origin, destination} <= set(ids):
                raise ValueError(
                    f"route_matrix.yaml: rute {origin} ke {destination} tidak menghubungkan "
                    "dua lokasi yang dikenal."
                )
            pair = frozenset((origin, destination))
            if pair in pairs:
                raise ValueError(f"route_matrix.yaml: rute {origin}-{destination} duplikat.")
            pairs.add(pair)
            _require_number(route["distance_km"], "distance_km")
            _require_number(route["duration_minutes"], "duration_minutes")
    except (KeyError, TypeError) as exc:
        raise ValueError(f"Struktur route_matrix.yaml tidak valid: {exc}.") from exc


def validate_domain_params(params: dict[str, Any]) -> None:
    """Memvalidasi aturan antar-parameter ``domain_params.yaml``; melempar ``ValueError``.

    Tidak mengubah ``params``. Dipanggil oleh loader sehingga YAML yang melanggar aturan
    gagal sejak aplikasi dimulai, bukan diam-diam menghasilkan harga yang salah.
    ``KeyError``/``TypeError`` akibat struktur YAML yang rusak dibungkus menjadi
    ``ValueError`` berbahasa Indonesia. Tidak ada kunci wajib baru yang diperkenalkan.
    """
    try:
        non_finite = _find_non_finite(params)
        if non_finite:
            raise ValueError(
                f"domain_params.yaml memuat nilai tidak hingga (NaN/Inf) pada '{non_finite}'."
            )
        stray = _find_stray_bool(params)
        if stray:
            raise ValueError(f"domain_params.yaml memuat boolean sebagai angka pada '{stray}'.")
        _validate_numeric_ranges(params)
        _validate_bounds(params)
        _validate_forecast(params["pricing"])
        _validate_forecast_method(params["pricing"])
        _validate_tiers(params)
        _validate_routes(params)
        _validate_risk(params["allocation"])
    except KeyError as exc:
        raise ValueError(
            f"Struktur domain_params.yaml tidak valid atau kunci wajib hilang: kunci {exc}."
        ) from exc
    except (TypeError, AttributeError, InvalidOperation) as exc:
        raise ValueError(
            f"Struktur domain_params.yaml tidak valid atau kunci wajib hilang: {exc}."
        ) from exc


@lru_cache
def _load_domain_params_cached(path_str: str) -> dict[str, Any]:
    data = _read_yaml_file(Path(path_str))
    validate_domain_params(data)
    return data


@lru_cache
def _load_route_matrix_cached(path_str: str) -> dict[str, Any]:
    data = _read_yaml_file(Path(path_str))
    validate_route_matrix(data)
    # Bangun indeks simetris (A, B) dan (B, A) agar pembaca jarak/durasi konsisten.
    lookup: dict[tuple[str, str], dict[str, Any]] = {}
    for route in data.get("routes", []):
        origin = str(route["from"])
        destination = str(route["to"])
        entry = {
            "distance_km": int(route["distance_km"]),
            "duration_minutes": int(route["duration_minutes"]),
        }
        lookup[(origin, destination)] = entry
        lookup[(destination, origin)] = entry
    data["route_lookup"] = lookup
    return data


def load_domain_params(path: Path | None = None) -> dict[str, Any]:
    """Memuat backend/config/domain_params.yaml (termasuk bagian impact).

    Mengembalikan salinan dalam (deepcopy) agar cache ``lru_cache`` tidak tercemar bila
    pemanggil mengubah hasilnya.
    """
    target = (path or get_settings().resolved_domain_params_path).resolve()
    return copy.deepcopy(_load_domain_params_cached(str(target)))


def load_route_matrix(path: Path | None = None) -> dict[str, Any]:
    """Memuat backend/config/route_matrix.yaml beserta route_lookup simetris (salinan dalam)."""
    target = (path or get_settings().resolved_route_matrix_path).resolve()
    return copy.deepcopy(_load_route_matrix_cached(str(target)))


def load_domain_config(path: Path | None = None) -> "DomainConfig":
    """Memuat YAML domain lalu membangun ``DomainConfig`` bertipe untuk fungsi murni."""
    # Impor di dalam fungsi menjaga arah dependensi core -> domain tanpa siklus saat impor.
    from app.domain.config import DomainConfig

    return DomainConfig.from_params(load_domain_params(path))


def clear_params_cache() -> None:
    """Membersihkan cache loader YAML (berguna saat pengujian)."""
    _load_domain_params_cached.cache_clear()
    _load_route_matrix_cached.cache_clear()
