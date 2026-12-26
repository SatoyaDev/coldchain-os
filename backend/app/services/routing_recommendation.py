"""Membangun ``routing_recommendation`` dari ``app.domain.allocation`` (BR-24, BR-26).

Seluruh hitungan (kelayakan, margin, skor) ada di domain; modul ini hanya menyiapkan masukan
(waktu tempuh dari ``route_matrix.yaml``), membentuk JSON, dan menulis ringkasan
deterministik. Ringkasan tidak pernah menyarankan perubahan margin petani. LLM menyusul di S8,
sehingga ``analysis_status`` di S4 adalah ``FALLBACK``.
"""

from dataclasses import replace
from datetime import datetime
from decimal import Decimal
from typing import Any

from app.core import clock
from app.core.params import load_domain_config, load_route_matrix
from app.domain.allocation import AllocationInput, RoutingRecommendation, recommend_routing
from app.models import Batch, ColdStorage
from app.models.enums import LocationType, StorageRoute
from app.services.shelf_state import current_remaining, new_schedule, stored_schedule

ROUTE_LABELS = {
    StorageRoute.COLD_STORAGE: "Cold Storage",
    StorageRoute.LANGSUNG_JUAL: "Langsung Jual",
    StorageRoute.EKSPOR: "Ekspor",
}


def transit_minutes(destination: LocationType) -> float:
    """Waktu tempuh hub -> lokasi pertama bertipe ``destination``."""
    matrix = load_route_matrix()
    ids = {loc["location_type"]: loc["location_id"] for loc in reversed(matrix["locations"])}
    return matrix["route_lookup"][(ids["HUB"], ids[destination.value])]["duration_minutes"]


def _warn_near_full(
    result: RoutingRecommendation, cold_storage: ColdStorage, booked_kg: Decimal
) -> RoutingRecommendation:
    """Catatan "hampir penuh" bila (terpakai + dipesan) / total >= batas YAML."""
    taken = cold_storage.capacity_used_kg + booked_kg
    percent = taken * 100 / cold_storage.capacity_total_kg
    if percent < load_domain_config().planning.cold_storage_warning_percent:
        return result
    note = f"Penyimpanan cold storage hampir penuh ({percent:.0f}% terpakai atau dipesan)."
    options = tuple(
        replace(o, notes=(*o.notes, note)) if o.route == StorageRoute.COLD_STORAGE else o
        for o in result.options
    )
    return replace(result, options=options)


def compute(
    batch: Batch,
    cold_storage: ColdStorage,
    ambient_temp_c: float,
    now: datetime,
    booked_kg: Decimal = Decimal("0"),
) -> RoutingRecommendation:
    """Menjalankan rekomendasi domain dengan suhu dan jam saat ini.

    ``booked_kg`` = berat batch lain yang sudah diputuskan ke cold storage tetapi belum
    tiba. Sisa kapasitas pada catatan = ``total - terpakai - booked_kg`` (tidak di bawah 0).
    Kapasitas hanya peringatan: rute tetap boleh dipilih, perencana yang menahan muatan.
    """
    schedule = batch.flash_sale_schedule or new_schedule(
        batch.normal_price_per_kg, batch.floor_price_per_kg
    )
    result = recommend_routing(
        AllocationInput(
            grade=batch.grade,
            maturity_level=batch.maturity_level,
            intake_time=batch.intake_time,
            now=now,
            # Stok bebas: saat keputusan ulang sebagian bisa sudah terjual atau susut.
            weight_kg=batch.available_kg,
            floor_price_per_kg=batch.floor_price_per_kg,
            final_price_per_kg=batch.normal_price_per_kg,
            flash_sale_schedule=stored_schedule(schedule),
            ambient_temp_c=ambient_temp_c,
            cold_storage_temp_c=cold_storage.current_temp_c,
            transit_minutes_to_cold_storage=transit_minutes(LocationType.COLD_STORAGE),
            transit_minutes_to_export=transit_minutes(LocationType.ARMADA_EKSPOR),
            cold_storage_free_kg=max(
                cold_storage.capacity_total_kg - cold_storage.capacity_used_kg - booked_kg,
                Decimal("0"),
            ),
            export_handover_date=batch.export_handover_date,
            # Sisa umur tersimpan sudah memuat riwayat suhu (BR-06).
            current_remaining_hours=current_remaining(batch),
        ),
        load_domain_config(),
    )
    return _warn_near_full(result, cold_storage, booked_kg)


def _summary(result: RoutingRecommendation) -> str:
    if result.recommended_route is None:
        return (
            "Tidak ada rute yang aman untuk setoran ini. Periksa kondisi fisik stroberi "
            "sebelum mengambil tindakan."
        )
    best = next(o for o in result.options if o.route == result.recommended_route)
    return (
        f"Disarankan {ROUTE_LABELS[best.route]}: sisa umur saat dijual diperkirakan "
        f"{best.projected_remaining_hours_at_sale:.0f} jam dengan risiko {best.risk.value.lower()}."
    )


def to_json(
    result: RoutingRecommendation, generated_at: datetime, status: str = "FALLBACK"
) -> dict[str, Any]:
    """Bentuk ``routing_recommendation`` sesuai kontrak §5.1."""
    return {
        "recommended_route": result.recommended_route.value if result.recommended_route else None,
        "allowed_routes": [r.value for r in result.allowed_routes],
        "options": [
            {
                "route": o.route.value,
                "feasible": o.feasible,
                "projected_remaining_hours_at_sale": round(o.projected_remaining_hours_at_sale, 1),
                "estimated_net_margin_per_kg": o.estimated_net_margin_per_kg,
                "risk": o.risk.value,
                "blockers": list(o.blockers),
                "notes": list(o.notes),
            }
            for o in result.options
        ],
        "summary": _summary(result),
        "analysis_status": status,
        "generated_at": clock.to_iso(generated_at),
    }
