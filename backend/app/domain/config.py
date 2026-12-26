"""Konfigurasi domain bertipe (beku) yang dibangun dari ``domain_params.yaml``.

Tujuan: fungsi di ``app/domain`` tetap *murni* (tanpa I/O, tanpa membaca YAML sendiri).
Service membaca YAML lewat ``app.core.params.load_domain_config()`` lalu mengoper objek
``DomainConfig`` ini ke fungsi domain. Dengan begitu:

* tidak ada angka domain yang tertanam di kode (aturan AGENTS.md §5);
* tes dapat mengubah satu parameter dengan ``dataclasses.replace`` tanpa menyentuh file;
* semua dataclass ``frozen`` sehingga tidak bisa tercemar secara tidak sengaja.

Konversi tipe: uang = ``int`` rupiah, persentase/pecahan = ``Decimal`` (dari string, bukan
float, agar pembulatan ``ROUND_HALF_UP`` deterministik), jam = ``float``.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import time
from decimal import Decimal
from enum import StrEnum
from types import MappingProxyType
from typing import Any

from app.models.enums import Grade, MaturityLevel, ProductCategory, StorageRoute


class RouteRisk(StrEnum):
    """Tingkat risiko rute alokasi (kontrak ``routing_recommendation.options[].risk``)."""

    RENDAH = "RENDAH"
    SEDANG = "SEDANG"
    TINGGI = "TINGGI"


@dataclass(frozen=True)
class DiscountTier:
    """Satu tier diskon flash sale: berlaku bila sisa umur <= ``max_hours`` (BR-21)."""

    max_hours: float
    discount_percent: Decimal


@dataclass(frozen=True)
class ShelfLifeConfig:
    """Parameter umur simpan (YAML ``shelf_life``; BR-02, BR-06, BR-23)."""

    q10_coefficient: float
    reference_temp_c: float
    base_shelf_life_hours: Mapping[MaturityLevel, float]
    flash_sale_threshold_hours: float
    min_remaining_on_arrival_hours: float
    sangat_matang_max_hours_at_hub: float
    max_hours_before_cold_storage: float
    transit_shelf_life_loss_hours: float


@dataclass(frozen=True)
class PricingConfig:
    """Parameter harga (YAML ``pricing``; BR-01, BR-18, BR-21)."""

    normal_price_per_kg: Mapping[Grade, int]
    flash_sale_tiers: tuple[DiscountTier, ...]  # urut naik menurut max_hours
    export_price_per_kg: Mapping[Grade, int]
    cold_storage_fee_per_kg_per_day: int
    p_susut: Decimal
    p_flash_reference_discount_percent: Decimal
    c_logistik_per_kg: int
    c_operasional_per_kg: int
    forecast_alpha: Decimal
    premium_share_history: tuple[Decimal, ...]
    escalation_step_percent: Decimal
    escalation_max_iterations: int


@dataclass(frozen=True)
class AllocationConfig:
    """Parameter rekomendasi alokasi (YAML ``allocation``; BR-24)."""

    allowed_routes: Mapping[MaturityLevel, tuple[StorageRoute, ...]]
    tie_margin_percent: Decimal
    risk_low_min_hours: float
    risk_medium_min_hours: float
    risk_multiplier: Mapping[RouteRisk, Decimal]


@dataclass(frozen=True)
class OrdersConfig:
    """Parameter pesanan yang dipakai domain (YAML ``orders``; BR-17, BR-23, BR-25)."""

    default_delivery_time: time
    route_delivery_deadline: time
    min_lead_time_days: Mapping[ProductCategory, int]


@dataclass(frozen=True)
class PlanningConfig:
    """Parameter rencana otomatis (YAML ``planning``; BR-25)."""

    planning_horizon_hours: float
    export_default_handover_days: int
    export_handover_time: time
    dispatch_preparation_minutes: int
    earliest_departure_time: time
    cold_storage_warning_percent: int


def _value(node: Mapping[str, Any]) -> Any:
    """Mengambil field ``value`` dari simpul YAML berformat ``{value, unit, source, status}``."""
    return node["value"]


def _dec(raw: Any) -> Decimal:
    """Decimal dari representasi string agar tidak membawa galat biner float."""
    return Decimal(str(raw))


def _frozen_map(data: Mapping[Any, Any]) -> Mapping[Any, Any]:
    return MappingProxyType(dict(data))


@dataclass(frozen=True)
class DomainConfig:
    """Kumpulan seluruh konfigurasi domain yang dibutuhkan fungsi murni S2/S3."""

    shelf_life: ShelfLifeConfig
    pricing: PricingConfig
    allocation: AllocationConfig
    orders: OrdersConfig
    planning: PlanningConfig

    @classmethod
    def from_params(cls, params: Mapping[str, Any]) -> "DomainConfig":
        """Membangun konfigurasi dari dict hasil ``load_domain_params()``.

        Dict masukan tidak diubah. Validasi aturan YAML dilakukan di loader
        (``validate_domain_params``), bukan di sini.
        """
        sl = params["shelf_life"]
        pr = params["pricing"]
        al = params["allocation"]
        od = params["orders"]
        pl = params["planning"]

        shelf_life = ShelfLifeConfig(
            q10_coefficient=float(_value(sl["q10_coefficient"])),
            reference_temp_c=float(_value(sl["reference_temp_c"])),
            base_shelf_life_hours=_frozen_map(
                {MaturityLevel(k): float(_value(v)) for k, v in sl["base_shelf_life_hours"].items()}
            ),
            flash_sale_threshold_hours=float(_value(sl["flash_sale_threshold_hours"])),
            min_remaining_on_arrival_hours=float(_value(sl["min_remaining_on_arrival_hours"])),
            sangat_matang_max_hours_at_hub=float(_value(sl["sangat_matang_max_hours_at_hub"])),
            max_hours_before_cold_storage=float(_value(sl["max_hours_before_cold_storage"])),
            transit_shelf_life_loss_hours=float(_value(sl["transit_shelf_life_loss_hours"])),
        )

        tiers = sorted(
            (
                DiscountTier(float(t["max_hours"]), _dec(t["discount_percent"]))
                for t in pr["flash_sale_discount_tiers"]["tiers"]
            ),
            key=lambda t: t.max_hours,
        )
        formula = pr["upper_bound_formula"]
        forecast = pr["sales_forecast"]
        escalation = pr["price_escalation"]
        pricing = PricingConfig(
            normal_price_per_kg=_frozen_map(
                {Grade(k): int(_value(v)) for k, v in pr["normal_price_per_kg"].items()}
            ),
            flash_sale_tiers=tuple(tiers),
            export_price_per_kg=_frozen_map(
                {Grade(k): int(_value(v)) for k, v in pr["export_price_per_kg"].items()}
            ),
            cold_storage_fee_per_kg_per_day=int(_value(pr["cold_storage_fee_per_kg_per_day"])),
            p_susut=_dec(_value(formula["p_susut"])),
            p_flash_reference_discount_percent=_dec(
                _value(formula["p_flash_reference_discount_percent"])
            ),
            c_logistik_per_kg=int(_value(formula["c_logistik_per_kg"])),
            c_operasional_per_kg=int(_value(formula["c_operasional_per_kg"])),
            forecast_alpha=_dec(_value(forecast["alpha"])),
            premium_share_history=tuple(
                _dec(x) for x in forecast["premium_share_history"]["values"]
            ),
            escalation_step_percent=_dec(_value(escalation["step_percent"])),
            escalation_max_iterations=int(_value(escalation["max_iterations"])),
        )

        allocation = AllocationConfig(
            allowed_routes=_frozen_map(
                {
                    MaturityLevel(k): tuple(StorageRoute(r) for r in routes)
                    for k, routes in al["allowed_routes"].items()
                }
            ),
            tie_margin_percent=_dec(_value(al["tie_margin_percent"])),
            risk_low_min_hours=float(_value(al["risk_levels"]["low_min_hours"])),
            risk_medium_min_hours=float(_value(al["risk_levels"]["medium_min_hours"])),
            risk_multiplier=_frozen_map(
                {RouteRisk(k): _dec(_value(v)) for k, v in al["risk_multiplier"].items()}
            ),
        )

        orders = OrdersConfig(
            default_delivery_time=time.fromisoformat(_value(od["default_delivery_time"])),
            route_delivery_deadline=time.fromisoformat(_value(od["route_delivery_deadline"])),
            min_lead_time_days=_frozen_map(
                {ProductCategory(k): int(_value(v)) for k, v in od["min_lead_time_days"].items()}
            ),
        )

        handover = pl["export_handover"]
        planning = PlanningConfig(
            planning_horizon_hours=float(_value(pl["planning_horizon_hours"])),
            export_default_handover_days=int(_value(handover["export_default_handover_days"])),
            export_handover_time=time.fromisoformat(_value(handover["export_handover_time"])),
            dispatch_preparation_minutes=int(_value(pl["dispatch_preparation_minutes"])),
            earliest_departure_time=time.fromisoformat(_value(pl["earliest_departure_time"])),
            cold_storage_warning_percent=int(_value(pl["cold_storage_warning_percent"])),
        )

        return cls(
            shelf_life=shelf_life,
            pricing=pricing,
            allocation=allocation,
            orders=orders,
            planning=planning,
        )
