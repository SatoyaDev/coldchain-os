"""Setoran batch, daftar batch, dan harga manual (BR-01, BR-18, BR-21, BR-24)."""

from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_config
from app.domain.errors import DomainRuleError
from app.domain.pricing import (
    PriceBelowFloorError,
    evaluate_final_price,
    floor_price,
    recommend_price,
)
from app.domain.shelf_life import Phase, hours_between, remaining_after_phases
from app.models import Batch
from app.models.enums import (
    BatchLocation,
    BatchStatus,
    PriceSource,
    ProductCategory,
    RoutingDecisionStatus,
    StorageRoute,
    WeatherSource,
)
from app.repositories import batch as batch_repo
from app.repositories import master as master_repo
from app.schemas.batch import BatchCreateIn, BatchOut, PriceUpdateIn
from app.services import routing_recommendation
from app.services.batch_view import to_out
from app.services.errors import InputError, NotFoundError
from app.services.locking import serialized
from app.services.shelf_state import new_schedule, reprice
from app.services.weather import get_weather


def require_batch(db: Session, batch_id: str, *, for_update: bool = False) -> Batch:
    batch = batch_repo.get(db, batch_id, for_update=for_update)
    if batch is None:
        raise NotFoundError(f"Batch {batch_id} tidak ditemukan.")
    return batch


def views(db: Session, batches: list[Batch]) -> list[BatchOut]:
    ambient = get_weather(clock.now()).temperature_c
    return [to_out(batch, ambient) for batch in batches]


def list_batches(
    db: Session,
    category: ProductCategory | None,
    status: BatchStatus | None,
    current_location: BatchLocation | None,
) -> list[BatchOut]:
    """Terbaru dulu."""
    found = batch_repo.list_all(
        db, category=category, status=status, current_location=current_location
    )
    found.sort(key=lambda b: (clock.to_wita(b.intake_time), b.batch_id), reverse=True)
    return views(db, found)


@serialized
def create_batch(db: Session, data: BatchCreateIn) -> BatchOut:
    """Batch baru menunggu keputusan alokasi; diasumsikan di hub sejak ``intake_time``."""
    now = clock.now()
    cfg = load_domain_config()
    if not data.farmer_price_confirmed:
        raise DomainRuleError("Harga belum dikonfirmasi petani.")
    floor = floor_price(data.production_cost_per_kg, data.farmer_margin_per_kg)
    if data.floor_price_per_kg is not None and data.floor_price_per_kg != floor:
        raise InputError("floor_price_per_kg harus sama dengan biaya produksi + margin petani.")
    intake = clock.to_wita(data.intake_time) if data.intake_time else now
    if intake > now:
        raise InputError("intake_time tidak boleh di masa depan.")
    if data.export_handover_date and data.export_handover_date < now.date():
        raise InputError("export_handover_date tidak boleh sebelum hari ini.")
    rec = recommend_price(data.grade, floor, cfg.pricing)
    final = evaluate_final_price(data.normal_price_per_kg, rec).final_price_per_kg

    cold_storage = master_repo.cold_storage(db)
    if cold_storage is None:
        raise NotFoundError("Data cold storage belum tersedia.")
    weather = get_weather(now)
    hours = hours_between(intake, now)
    remaining = remaining_after_phases(
        data.maturity_level, [Phase(hours, weather.temperature_c)], cfg.shelf_life
    )
    farmer = batch_repo.upsert_farmer(db, data.farmer_name, data.farmer_phone, now)
    weight = data.weight_kg.quantize(Decimal("0.01"))
    batch = Batch(
        batch_id=batch_repo.next_batch_id(db),
        farmer_id=farmer.id,
        intake_time=intake,
        weight_kg=weight,
        available_kg=weight,
        total_shrinkage_kg=Decimal("0.00"),
        total_offline_sold_kg=Decimal("0.00"),
        grade=data.grade,
        maturity_level=data.maturity_level,
        maturity_percent_assumption=data.maturity_percent_assumption,
        production_cost_per_kg=data.production_cost_per_kg,
        farmer_margin_per_kg=data.farmer_margin_per_kg,
        floor_price_per_kg=floor,
        normal_price_per_kg=final,
        recommended_price_per_kg=final,
        price_source=PriceSource.AUTO,
        flash_sale_schedule=new_schedule(final, floor),
        farmer_price_confirmed_at=now,
        farmer_price_confirmation_notes=data.farmer_price_confirmation_notes,
        estimated_logistics_and_storage_cost_per_kg=cfg.pricing.c_logistik_per_kg,
        current_location=BatchLocation.HUB,
        status=BatchStatus.MENUNGGU_KEPUTUSAN_ALOKASI,
        routing_decision_status=RoutingDecisionStatus.MENUNGGU_KEPUTUSAN,
        export_handover_date=data.export_handover_date,
        phase_1_source=(
            WeatherSource.STATIC_FALLBACK if weather.is_fallback else WeatherSource.BMKG_API
        ),
        phase_1_ambient_temp_c=weather.temperature_c,
        phase_1_humidity_percent=weather.humidity_percent,
        phase_1_hours_outside=hours,
        phase_1_estimated_remaining_hours=remaining,
        remaining_shelf_life_hours=remaining,
        created_at=now,
        updated_at=now,
    )
    reprice(batch)
    result = routing_recommendation.compute(
        batch,
        cold_storage,
        weather.temperature_c,
        now,
        batch_repo.booked_for_cold_storage(db),
    )
    batch.routing_recommendation = routing_recommendation.to_json(result, now)
    db.add(batch)
    db.commit()
    return views(db, [batch])[0]


@serialized
def update_price(db: Session, batch_id: str, data: PriceUpdateIn) -> BatchOut:
    """Harga manual: butuh konfirmasi petani lagi dan tidak boleh di bawah floor."""
    batch = require_batch(db, batch_id, for_update=True)
    if not data.farmer_price_confirmed:
        raise DomainRuleError("Perubahan harga belum dikonfirmasi petani.")
    if batch.storage_route == StorageRoute.EKSPOR:
        raise DomainRuleError("Batch ekspor tidak dijual lewat katalog.")
    if batch.status == BatchStatus.MENUNGGU_KEPUTUSAN_ALOKASI:
        raise DomainRuleError("Harga belum bisa diubah: alokasi batch belum diputuskan.")
    if batch.status == BatchStatus.HABIS_TERJUAL:
        raise DomainRuleError("Batch sudah habis terjual.")
    if batch.current_location in (BatchLocation.PEMBELI, BatchLocation.ARMADA_EKSPOR):
        raise DomainRuleError("Batch sudah sampai di tujuan akhir.")
    if data.price_per_kg < batch.floor_price_per_kg:
        raise PriceBelowFloorError(batch.floor_price_per_kg)
    now = clock.now()
    batch.price_source = PriceSource.MANUAL
    batch.recommended_price_per_kg = data.price_per_kg
    batch.farmer_price_confirmed_at = now
    batch.updated_at = now
    db.commit()
    return views(db, [batch])[0]
