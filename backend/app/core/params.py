import copy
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


@lru_cache
def _load_domain_params_cached(path_str: str) -> dict[str, Any]:
    return _read_yaml_file(Path(path_str))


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
