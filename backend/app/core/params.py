import copy
from decimal import Decimal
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
    # Impor di dalam fungsi: domain tidak mengimpor core, jadi arah core -> domain aman.
    from app.domain.pricing import forecast_premium_share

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
    p_premium = forecast_premium_share(history, alpha)
    if not (0 <= p_premium <= 1 - p_susut):
        raise ValueError(
            f"Prakiraan p_premium ({p_premium}) harus berada di antara 0 dan 1 - p_susut "
            f"({1 - p_susut})."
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
    for maturity in _MATURITY_NAMES:
        routes = allowed[maturity]
        if not routes:
            raise ValueError(f"allocation.allowed_routes[{maturity}] tidak boleh kosong.")
        unknown = sorted(set(routes) - _ROUTE_NAMES)
        if unknown:
            raise ValueError(
                f"allocation.allowed_routes[{maturity}] memuat rute tidak dikenal: "
                f"{', '.join(unknown)}."
            )


def validate_domain_params(params: dict[str, Any]) -> None:
    """Memvalidasi aturan antar-parameter ``domain_params.yaml``; melempar ``ValueError``.

    Tidak mengubah ``params``. Dipanggil oleh loader sehingga YAML yang melanggar aturan
    gagal sejak aplikasi dimulai, bukan diam-diam menghasilkan harga yang salah.
    """
    _validate_forecast(params["pricing"])
    _validate_tiers(params)
    _validate_routes(params)


@lru_cache
def _load_domain_params_cached(path_str: str) -> dict[str, Any]:
    data = _read_yaml_file(Path(path_str))
    validate_domain_params(data)
    return data


@lru_cache
def _load_route_matrix_cached(path_str: str) -> dict[str, Any]:
    data = _read_yaml_file(Path(path_str))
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
