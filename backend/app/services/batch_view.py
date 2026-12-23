"""Serialisasi ``Batch`` beserta field yang dihitung saat dibaca (BR-09, BR-22, BR-23, BR-25).

* ``is_sellable`` (non-ekspor): ``kirim = max(sekarang, hari_ini + lead_time, jam_kirim)``;
  ``sisa_kirim = sisa - jam(sekarang -> kirim) * laju``. Susut transit 8 jam dipotong sekali
  saja, di dalam ``domain.is_sellable``.
* ``is_sellable`` (ekspor): serah armada masih terkejar dan ``sisa saat serah >= minimum``;
  tanpa lead time dan tanpa susut transit (tujuannya titik serah, bukan pembeli). Aturan ini
  menyalin pemeriksaan di dalam ``domain.recommend_routing`` yang belum diekspos.
* ``hub_net_margin = harga_jual - floor - biaya`` (BR-09).
"""

from datetime import datetime, timedelta

from app.core import clock
from app.core.params import load_domain_config
from app.domain.allocation import (
    default_export_handover_date,
    export_handover_datetime,
    pickup_deadline_to_cold_storage,
    pickup_deadline_to_export,
)
from app.domain.pricing import hub_net_margin, recommend_price
from app.domain.shelf_life import (
    categorize,
    hours_between,
    is_sellable,
    project_remaining,
    sellable_until,
)
from app.models import Batch
from app.models.enums import (
    BatchLocation,
    BatchStatus,
    LocationType,
    MaturityLevel,
    StorageRoute,
)
from app.schemas.batch import BatchOut, Phase1Out, Phase2Out
from app.services.routing_recommendation import transit_minutes
from app.services.shelf_state import current_remaining, location_temp

ADVISORY = "SEGERA_PINDAH_COLD_STORAGE"
_GONE = (BatchLocation.PEMBELI, BatchLocation.ARMADA_EKSPOR)


def _sellability(batch: Batch, temp: float, now: datetime) -> tuple[bool, datetime | None]:
    cfg = load_domain_config()
    if batch.current_location in _GONE:
        return False, None
    remaining = current_remaining(batch)
    if batch.storage_route == StorageRoute.EKSPOR:
        day = batch.export_handover_date or default_export_handover_date(
            batch.intake_time, cfg.planning
        )
        handover = export_handover_datetime(day, cfg.planning)
        pickup = handover - timedelta(minutes=transit_minutes(LocationType.ARMADA_EKSPOR))
        at_handover = project_remaining(
            remaining, hours_between(now, handover), temp, cfg.shelf_life
        )
        ok = pickup >= now and at_handover >= cfg.shelf_life.min_remaining_on_arrival_hours
        return ok, None
    lead = cfg.orders.min_lead_time_days[categorize(remaining, cfg.shelf_life)]
    delivery = datetime.combine(
        now.date() + timedelta(days=lead), cfg.orders.default_delivery_time, tzinfo=clock.WITA_TZ
    )
    hours = hours_between(now, max(now, delivery))
    at_delivery = project_remaining(remaining, hours, temp, cfg.shelf_life)
    return is_sellable(at_delivery, cfg.shelf_life), sellable_until(
        now, remaining, temp, cfg.shelf_life
    )


def _pickup_deadline(batch: Batch, now: datetime) -> datetime | None:
    cfg = load_domain_config()
    if batch.current_location != BatchLocation.HUB:
        return None
    if (
        batch.storage_route == StorageRoute.COLD_STORAGE
        and batch.status == BatchStatus.MENUNGGU_LOGISTIK
    ):
        return pickup_deadline_to_cold_storage(batch.intake_time, now, cfg.shelf_life)
    if batch.storage_route == StorageRoute.EKSPOR:
        return pickup_deadline_to_export(
            batch.intake_time,
            batch.export_handover_date,
            transit_minutes(LocationType.ARMADA_EKSPOR),
            cfg.planning,
        )
    return None


def _advisory(batch: Batch, now: datetime) -> tuple[str | None, str | None]:
    limit = load_domain_config().shelf_life.sangat_matang_max_hours_at_hub
    due = (
        batch.maturity_level == MaturityLevel.SANGAT_MATANG
        and batch.status == BatchStatus.TERSEDIA_DI_KATALOG
        and batch.current_location == BatchLocation.HUB
        and batch.available_kg > 0
        and hours_between(batch.intake_time, now) >= limit
    )
    if not due:
        return None, None
    return ADVISORY, (
        f"Stok sangat matang sudah {limit:g} jam atau lebih di hub. Pindahkan ke cold storage, "
        "catat penjualan offline, atau biarkan bila segera terjual."
    )


def to_out(batch: Batch, ambient_temp_c: float) -> BatchOut:
    """Membentuk respons ``Batch`` lengkap (kontrak §5.1)."""
    cfg = load_domain_config()
    now = clock.now()
    temp = location_temp(batch, ambient_temp_c)
    sellable, until = _sellability(batch, temp, now)
    advisory, message = _advisory(batch, now)
    phase_1 = phase_2 = None
    if batch.phase_1_source is not None:
        phase_1 = Phase1Out(
            source=batch.phase_1_source,
            ambient_temp_c=batch.phase_1_ambient_temp_c,
            humidity_percent=batch.phase_1_humidity_percent,
            hours_outside=batch.phase_1_hours_outside,
            estimated_shelf_life_after_phase_1_hours=batch.phase_1_estimated_remaining_hours,
        )
    if batch.phase_2_hours_in_storage is not None and batch.cold_storage is not None:
        phase_2 = Phase2Out(
            cold_storage_partner=batch.cold_storage.partner_name,
            storage_temp_c=batch.cold_storage.current_temp_c,
            hours_in_storage=batch.phase_2_hours_in_storage,
            prediction_method=batch.phase_2_prediction_method,
            remaining_shelf_life_hours=batch.remaining_shelf_life_hours,
        )
    columns = {name: getattr(batch, name) for name in BatchOut.model_fields if hasattr(batch, name)}
    columns.update(
        farmer_name=batch.farmer.name,
        farmer_phone=batch.farmer.phone,
        upper_bound_price_per_kg=recommend_price(
            batch.grade, batch.floor_price_per_kg, cfg.pricing
        ).recommended_price_per_kg,
        hub_net_margin_per_kg=hub_net_margin(
            batch.recommended_price_per_kg,
            batch.floor_price_per_kg,
            batch.estimated_logistics_and_storage_cost_per_kg,
        ),
        is_at_floor_price=batch.recommended_price_per_kg == batch.floor_price_per_kg,
        monitoring_phase_1_outside=phase_1,
        monitoring_phase_2_cold_storage=phase_2,
        pickup_deadline=_pickup_deadline(batch, now),
        is_sellable=sellable,
        sellable_until=until,
        hub_advisory=advisory,
        hub_advisory_message=message,
    )
    return BatchOut(**columns)
