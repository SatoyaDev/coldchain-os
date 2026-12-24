from datetime import date, datetime
from decimal import Decimal

import pytest
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import WITA_TZ, to_wita
from app.core.database import Base, build_engine
from app.models import (
    AiToolLog,
    Batch,
    BatchLocation,
    BatchStatus,
    BatchWeightLog,
    Buyer,
    BuyerType,
    CargoAction,
    CargoType,
    CategoryCode,
    ColdStorage,
    DeliveryLocation,
    DeliveryStatus,
    Farmer,
    Grade,
    LocationType,
    MaturityLevel,
    Order,
    OrderItem,
    OrderItemAllocation,
    OrderType,
    PaymentStatus,
    PriceSource,
    ProductCategory,
    RecommendationCreatedBy,
    RecommendationStatus,
    RecommendationTrigger,
    RecordedLocation,
    RoutingDecisionStatus,
    ShrinkageReason,
    StopStatus,
    StorageRoute,
    TripLeg,
    TripRecommendation,
    TripStop,
    TripStopCargo,
    Vehicle,
)

SIM_NOW = datetime(2026, 12, 19, 12, 0, tzinfo=WITA_TZ)


def _create_base_entities(db: Session) -> dict[str, object]:
    farmer = Farmer(name="I Wayan Sudarma", phone="081200000101", created_at=SIM_NOW)
    hub = DeliveryLocation(
        location_id="LOC-HUB-01",
        name="Hub Stroberi Bedugul",
        area="Bedugul",
        location_type=LocationType.HUB,
        latitude=-8.2833,
        longitude=115.1667,
    )
    cs_loc = DeliveryLocation(
        location_id="LOC-CS-01",
        name="Cold Storage Mitra Tabanan",
        area="Tabanan",
        location_type=LocationType.COLD_STORAGE,
        latitude=-8.5333,
        longitude=115.1333,
    )
    buyer_loc = DeliveryLocation(
        location_id="LOC-PBL-01",
        name="Dapur MBG Denpasar Barat",
        area="Denpasar",
        location_type=LocationType.PEMBELI,
        latitude=-8.65,
        longitude=115.2,
    )
    buyer = Buyer(
        name="Dapur MBG Denpasar Barat",
        buyer_type=BuyerType.DAPUR_MBG,
        phone="081200000001",
        default_location_id="LOC-PBL-01",
        created_at=SIM_NOW,
    )
    storage = ColdStorage(
        cold_storage_id="CS-01",
        location_id="LOC-CS-01",
        partner_name="Cold Storage Mitra Tabanan",
        current_temp_c=2.0,
        safe_min_temp_c=0.0,
        safe_max_temp_c=4.0,
        capacity_total_kg=Decimal("200.00"),
        capacity_used_kg=Decimal("0.00"),
    )
    vehicle = Vehicle(
        vehicle_id="VEH-02",
        vendor_name="Mitra Sewa Bali Fresh Trans",
        vehicle_type="Pick-up Box Termal",
        plate_number="DK 9021 FC",
        capacity_kg=Decimal("150.00"),
        has_thermal_box=True,
        base_fee=150000,
        per_km_fee=2500,
        is_available=True,
    )
    db.add_all([farmer, hub, cs_loc, buyer_loc, buyer, storage, vehicle])
    db.flush()
    return {
        "farmer": farmer,
        "hub": hub,
        "cs_loc": cs_loc,
        "buyer_loc": buyer_loc,
        "buyer": buyer,
        "storage": storage,
        "vehicle": vehicle,
    }


def _make_batch(farmer_id: int, **overrides: object) -> Batch:
    defaults: dict[str, object] = {
        "batch_id": "BATCH-TEST-001",
        "farmer_id": farmer_id,
        "intake_time": SIM_NOW,
        "weight_kg": Decimal("25.50"),
        "available_kg": Decimal("25.50"),
        "total_shrinkage_kg": Decimal("0.00"),
        "total_offline_sold_kg": Decimal("0.00"),
        "grade": Grade.A,
        "maturity_level": MaturityLevel.CUKUP_MATANG,
        "production_cost_per_kg": 28000,
        "farmer_margin_per_kg": 7000,
        "floor_price_per_kg": 35000,
        "normal_price_per_kg": 55000,
        "recommended_price_per_kg": 55000,
        "price_source": PriceSource.AUTO,
        "storage_route": StorageRoute.COLD_STORAGE,
        "current_location": BatchLocation.HUB,
        "category": ProductCategory.PREMIUM,
        "status": BatchStatus.MENUNGGU_LOGISTIK,
        "routing_decision_status": RoutingDecisionStatus.DISETUJUI,
        "created_at": SIM_NOW,
        "updated_at": SIM_NOW,
    }
    defaults.update(overrides)
    return Batch(**defaults)


def _make_trip(vehicle_id: str, **overrides: object) -> TripRecommendation:
    defaults: dict[str, object] = {
        "recommendation_id": "REC-TEST-001",
        "created_by": RecommendationCreatedBy.SISTEM,
        "trigger": RecommendationTrigger.ALOKASI_BATCH,
        "status": RecommendationStatus.MENUNGGU_PERSETUJUAN,
        "trip_date": date(2026, 12, 19),
        "vehicle_id": vehicle_id,
        "departure_time": SIM_NOW,
        "estimated_return_time": SIM_NOW,
        "total_distance_km": 64,
        "total_cost": 310000,
        "cost_per_kg": 12400,
        "outbound_load_utilization_percent": 17,
        "return_load_utilization_percent": 0,
        "peak_load_kg": Decimal("25.50"),
        "ai_explanation": "Uji rencana",
        "is_fallback_mode": False,
        "created_at": SIM_NOW,
        "updated_at": SIM_NOW,
    }
    defaults.update(overrides)
    return TripRecommendation(**defaults)


def test_expected_14_tables_and_normalized_columns(db_session: Session) -> None:
    expected_tables = {
        "farmers",
        "delivery_locations",
        "buyers",
        "cold_storages",
        "vehicles",
        "trip_recommendations",
        "batches",
        "orders",
        "order_items",
        "order_item_allocations",
        "trip_stops",
        "trip_stop_cargos",
        "ai_tool_logs",
        "batch_weight_logs",
    }
    assert set(Base.metadata.tables.keys()) == expected_tables

    inspector = inspect(db_session.bind)
    batch_cols = {col["name"] for col in inspector.get_columns("batches")}
    for forbidden in (
        "farmer_name",
        "farmer_phone",
        "pickup_deadline",
        "is_sellable",
        "sellable_until",
        "hub_advisory",
        "hub_advisory_message",
        "hub_net_margin_per_kg",
        "is_at_floor_price",
    ):
        assert forbidden not in batch_cols

    order_cols = {col["name"] for col in inspector.get_columns("orders")}
    assert "whatsapp_url" not in order_cols

    trip_cols = {col["name"] for col in inspector.get_columns("trip_recommendations")}
    assert "batch_ids" not in trip_cols
    assert "order_ids" not in trip_cols

    cargo_cols = {col["name"] for col in inspector.get_columns("trip_stop_cargos")}
    assert "action" in cargo_cols
    assert "actual_qty_kg" in cargo_cols


def test_batch_floor_and_price_check_constraints(db_session: Session) -> None:
    refs = _create_base_entities(db_session)
    farmer_id = refs["farmer"].id  # type: ignore[attr-defined]

    # floor != production_cost + farmer_margin
    db_session.add(_make_batch(farmer_id, batch_id="B-BAD-FLOOR", floor_price_per_kg=34000))
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    refs = _create_base_entities(db_session)
    farmer_id = refs["farmer"].id  # type: ignore[attr-defined]
    # production_cost <= 0
    db_session.add(
        _make_batch(
            farmer_id,
            batch_id="B-BAD-COST",
            production_cost_per_kg=0,
            farmer_margin_per_kg=7000,
            floor_price_per_kg=7000,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    refs = _create_base_entities(db_session)
    farmer_id = refs["farmer"].id  # type: ignore[attr-defined]
    # farmer_margin <= 0
    db_session.add(
        _make_batch(
            farmer_id,
            batch_id="B-BAD-MARGIN",
            production_cost_per_kg=28000,
            farmer_margin_per_kg=0,
            floor_price_per_kg=28000,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    refs = _create_base_entities(db_session)
    farmer_id = refs["farmer"].id  # type: ignore[attr-defined]
    # recommended < floor
    db_session.add(_make_batch(farmer_id, batch_id="B-BAD-REC", recommended_price_per_kg=34999))
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    refs = _create_base_entities(db_session)
    farmer_id = refs["farmer"].id  # type: ignore[attr-defined]
    # normal < floor (termasuk untuk batch EKSPOR)
    db_session.add(
        _make_batch(
            farmer_id,
            batch_id="B-BAD-EXPORT-NORM",
            maturity_level=MaturityLevel.SIAP_EKSPOR,
            storage_route=StorageRoute.EKSPOR,
            category=None,
            status=BatchStatus.DIALOKASIKAN_EKSPOR,
            normal_price_per_kg=34000,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    # Batch EKSPOR valid menyimpan harga final di atas floor (tidak dipaksa = floor)
    refs = _create_base_entities(db_session)
    farmer_id = refs["farmer"].id  # type: ignore[attr-defined]
    export_batch = _make_batch(
        farmer_id,
        batch_id="B-OK-EXPORT",
        maturity_level=MaturityLevel.SIAP_EKSPOR,
        storage_route=StorageRoute.EKSPOR,
        category=None,
        status=BatchStatus.DIALOKASIKAN_EKSPOR,
        normal_price_per_kg=48000,
        recommended_price_per_kg=48000,
    )
    db_session.add(export_batch)
    db_session.commit()
    assert export_batch.normal_price_per_kg == 48000
    assert export_batch.normal_price_per_kg > export_batch.floor_price_per_kg


def test_batch_weight_check_constraints(db_session: Session) -> None:
    refs = _create_base_entities(db_session)
    farmer_id = refs["farmer"].id  # type: ignore[attr-defined]

    invalid_cases = [
        {"weight_kg": Decimal("0.00"), "available_kg": Decimal("0.00")},
        {"available_kg": Decimal("-0.01")},
        {"available_kg": Decimal("25.51")},
        {"total_shrinkage_kg": Decimal("-0.01")},
        {"total_offline_sold_kg": Decimal("-0.01")},
    ]
    for idx, patch in enumerate(invalid_cases):
        if idx > 0:
            refs = _create_base_entities(db_session)
            farmer_id = refs["farmer"].id  # type: ignore[attr-defined]
        db_session.add(_make_batch(farmer_id, batch_id=f"B-WT-{idx}", **patch))
        with pytest.raises(IntegrityError):
            db_session.flush()
        db_session.rollback()


def test_weight_log_check_constraints_without_exact_subtraction_sql(db_session: Session) -> None:
    refs = _create_base_entities(db_session)
    batch = _make_batch(refs["farmer"].id)  # type: ignore[attr-defined]
    db_session.add(batch)
    db_session.flush()

    # shrinkage_kg <= 0 ditolak
    db_session.add(
        BatchWeightLog(
            batch_id=batch.batch_id,
            recorded_location=RecordedLocation.HUB,
            expected_kg=Decimal("10.00"),
            actual_kg=Decimal("10.00"),
            shrinkage_kg=Decimal("0.00"),
            reason=ShrinkageReason.PENYUSUTAN_ALAMI,
            recorded_at=SIM_NOW,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    refs = _create_base_entities(db_session)
    batch = _make_batch(refs["farmer"].id)  # type: ignore[attr-defined]
    db_session.add(batch)
    db_session.flush()
    # actual_kg > expected_kg ditolak
    db_session.add(
        BatchWeightLog(
            batch_id=batch.batch_id,
            recorded_location=RecordedLocation.HUB,
            expected_kg=Decimal("10.00"),
            actual_kg=Decimal("10.50"),
            shrinkage_kg=Decimal("0.50"),
            reason=ShrinkageReason.KOREKSI_TIMBANG,
            recorded_at=SIM_NOW,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    # Pastikan tidak ada CHECK shrinkage_kg = expected_kg - actual_kg di definisi SQL
    ddl_sql = str(
        db_session.execute(
            text("SELECT sql FROM sqlite_master WHERE type='table' AND name='batch_weight_logs'")
        ).scalar_one()
    ).lower()
    assert "expected_kg - actual_kg" not in ddl_sql
    assert "expected_kg-actual_kg" not in ddl_sql


def test_enum_check_constraints_reject_invalid_values(db_session: Session) -> None:
    refs = _create_base_entities(db_session)
    farmer_id = refs["farmer"].id  # type: ignore[attr-defined]
    db_session.add(_make_batch(farmer_id))
    db_session.add(_make_trip("VEH-02"))
    db_session.commit()

    with pytest.raises(IntegrityError):
        db_session.execute(
            text("UPDATE batches SET status = 'STATUS_NGARANG' WHERE batch_id = 'BATCH-TEST-001'")
        )
        db_session.flush()
    db_session.rollback()

    with pytest.raises(IntegrityError):
        db_session.execute(
            text(
                "UPDATE trip_recommendations SET created_by = 'ROBOT' "
                "WHERE recommendation_id = 'REC-TEST-001'"
            )
        )
        db_session.flush()
    db_session.rollback()

    with pytest.raises(IntegrityError):
        db_session.execute(
            text(
                "UPDATE trip_recommendations SET trigger = 'OTOMATIS_LIAR' "
                "WHERE recommendation_id = 'REC-TEST-001'"
            )
        )
        db_session.flush()
    db_session.rollback()


def test_decimal_round_trip_and_to_wita_helper(db_session: Session) -> None:
    refs = _create_base_entities(db_session)
    batch = _make_batch(
        refs["farmer"].id,  # type: ignore[attr-defined]
        weight_kg=Decimal("40.25"),
        available_kg=Decimal("15.75"),
        total_shrinkage_kg=Decimal("0.50"),
        total_offline_sold_kg=Decimal("1.25"),
    )
    trip = _make_trip("VEH-02", peak_load_kg=Decimal("73.35"))
    order = Order(
        order_id="ORD-20261219-99",
        buyer_id=refs["buyer"].id,  # type: ignore[attr-defined]
        order_type=OrderType.REGULER,
        payment_status=PaymentStatus.LUNAS,
        recipient_name="Pak Made",
        recipient_phone="081200000001",
        delivery_location_id="LOC-PBL-01",
        requested_delivery_date=date(2026, 12, 19),
        delivery_date=date(2026, 12, 19),
        total_amount=585000,
        delivery_status=DeliveryStatus.SEDANG_DISIAPKAN,
        created_at=SIM_NOW,
        updated_at=SIM_NOW,
    )
    item = OrderItem(
        order_id=order.order_id,
        product_id="CAT-PREM-A",
        category_code=CategoryCode.PREMIUM_GRADE_A,
        title="Stroberi Premium — Grade A",
        qty_kg=Decimal("10.15"),
        actual_qty_kg=Decimal("9.85"),
        price_per_kg=55000,
        subtotal=541750,
    )
    stop = TripStop(
        trip_recommendation_id=trip.recommendation_id,
        stop_no=1,
        leg=TripLeg.OUTBOUND,
        stop_type=LocationType.HUB,
        location_id="LOC-HUB-01",
        eta=SIM_NOW,
        status=StopStatus.MENUNGGU,
    )
    db_session.add_all([batch, trip, order, item, stop])
    db_session.flush()

    alloc = OrderItemAllocation(
        order_item_id=item.id,
        batch_id=batch.batch_id,
        qty_kg=Decimal("9.85"),
        created_at=SIM_NOW,
    )
    cargo = TripStopCargo(
        trip_stop_id=stop.id,
        action=CargoAction.LOAD,
        cargo_type=CargoType.KE_PEMBELI,
        batch_id=batch.batch_id,
        order_id=order.order_id,
        qty_kg=Decimal("10.15"),
        actual_qty_kg=Decimal("9.85"),
    )
    log = BatchWeightLog(
        batch_id=batch.batch_id,
        order_id=order.order_id,
        recorded_location=RecordedLocation.COLD_STORAGE,
        expected_kg=Decimal("10.15"),
        actual_kg=Decimal("9.85"),
        shrinkage_kg=Decimal("0.30"),
        reason=ShrinkageReason.PENYUSUTAN_ALAMI,
        recorded_at=SIM_NOW,
    )
    tool_log = AiToolLog(
        trip_recommendation_id=trip.recommendation_id,
        step=1,
        tool_name="get_pending_cargo",
        summary="1 batch",
        status="OK",
        duration_ms=12,
        created_at=SIM_NOW,
    )
    db_session.add_all([alloc, cargo, log, tool_log])
    db_session.commit()
    db_session.expire_all()

    loaded_batch = db_session.get(Batch, "BATCH-TEST-001")
    loaded_trip = db_session.get(TripRecommendation, "REC-TEST-001")
    loaded_item = db_session.get(OrderItem, item.id)
    loaded_cargo = db_session.get(TripStopCargo, cargo.id)
    loaded_log = db_session.get(BatchWeightLog, log.id)
    assert loaded_batch is not None
    assert loaded_trip is not None
    assert loaded_item is not None
    assert loaded_cargo is not None
    assert loaded_log is not None

    assert loaded_batch.weight_kg == Decimal("40.25")
    assert isinstance(loaded_batch.weight_kg, Decimal)
    assert loaded_batch.available_kg == Decimal("15.75")
    assert loaded_batch.total_shrinkage_kg == Decimal("0.50")
    assert loaded_batch.total_offline_sold_kg == Decimal("1.25")
    assert loaded_trip.peak_load_kg == Decimal("73.35")
    assert loaded_item.qty_kg == Decimal("10.15")
    assert loaded_item.actual_qty_kg == Decimal("9.85")
    assert loaded_cargo.qty_kg == Decimal("10.15")
    assert loaded_cargo.actual_qty_kg == Decimal("9.85")
    assert loaded_log.shrinkage_kg == Decimal("0.30")

    # JSON default list callable tidak berbagi referensi antar instance
    assert loaded_trip.warnings == []
    assert loaded_trip.unassigned_items == []
    assert loaded_trip.quick_reject_reasons == []
    assert loaded_trip.discussion_history == []

    # to_wita menormalisasi datetime naive dari SQLite ke Asia/Makassar (+08:00)
    normalized = to_wita(loaded_batch.intake_time)
    assert normalized.tzinfo == WITA_TZ
    assert normalized == SIM_NOW


def test_foreign_keys_on_and_allocation_restrict(db_session: Session) -> None:
    fk_enabled = db_session.execute(text("PRAGMA foreign_keys")).scalar_one()
    assert fk_enabled == 1

    refs = _create_base_entities(db_session)
    # FK invalid ditolak
    db_session.add(_make_batch(999999, batch_id="B-BAD-FK"))
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    # RESTRICT pada order_item_allocations
    refs = _create_base_entities(db_session)
    batch = _make_batch(refs["farmer"].id)  # type: ignore[attr-defined]
    order = Order(
        order_id="ORD-RESTRICT-01",
        buyer_id=refs["buyer"].id,  # type: ignore[attr-defined]
        order_type=OrderType.REGULER,
        payment_status=PaymentStatus.LUNAS,
        recipient_name="Pak Made",
        recipient_phone="081200000001",
        delivery_location_id="LOC-PBL-01",
        requested_delivery_date=date(2026, 12, 19),
        delivery_date=date(2026, 12, 19),
        total_amount=550000,
        delivery_status=DeliveryStatus.SEDANG_DISIAPKAN,
        created_at=SIM_NOW,
        updated_at=SIM_NOW,
    )
    item = OrderItem(
        order_id=order.order_id,
        product_id="CAT-PREM-A",
        category_code=CategoryCode.PREMIUM_GRADE_A,
        title="Stroberi Premium — Grade A",
        qty_kg=Decimal("10.00"),
        price_per_kg=55000,
        subtotal=550000,
    )
    db_session.add_all([batch, order, item])
    db_session.flush()
    alloc = OrderItemAllocation(
        order_item_id=item.id,
        batch_id=batch.batch_id,
        qty_kg=Decimal("10.00"),
        created_at=SIM_NOW,
    )
    db_session.add(alloc)
    db_session.commit()

    with pytest.raises(IntegrityError):
        db_session.execute(text("DELETE FROM batches WHERE batch_id = 'BATCH-TEST-001'"))
        db_session.flush()
    db_session.rollback()

    with pytest.raises(IntegrityError):
        db_session.execute(text("DELETE FROM order_items WHERE id = :id"), {"id": item.id})
        db_session.flush()
    db_session.rollback()


def test_phone_not_null_constraints(db_session: Session) -> None:
    refs = _create_base_entities(db_session)
    db_session.add(
        Buyer(
            name="Pembeli Tanpa HP",
            buyer_type=BuyerType.LAINNYA,
            phone=None,  # type: ignore[arg-type]
            created_at=SIM_NOW,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    refs = _create_base_entities(db_session)
    db_session.add(
        Order(
            order_id="ORD-NO-PHONE",
            buyer_id=refs["buyer"].id,  # type: ignore[attr-defined]
            order_type=OrderType.REGULER,
            payment_status=PaymentStatus.LUNAS,
            recipient_name="Tanpa HP",
            recipient_phone=None,  # type: ignore[arg-type]
            delivery_location_id="LOC-PBL-01",
            requested_delivery_date=date(2026, 12, 19),
            delivery_date=date(2026, 12, 19),
            total_amount=0,
            delivery_status=DeliveryStatus.SEDANG_DISIAPKAN,
            created_at=SIM_NOW,
            updated_at=SIM_NOW,
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


def test_build_engine_enables_sqlite_foreign_keys(tmp_path) -> None:
    """S3.1-04: FK aktif dari ``build_engine`` sendiri, bukan hanya dari fixture tes."""
    engine = build_engine(f"sqlite:///{tmp_path / 'fk.db'}")
    try:
        with engine.connect() as connection:
            assert connection.execute(text("PRAGMA foreign_keys")).scalar_one() == 1
    finally:
        engine.dispose()


def test_foreign_key_columns_are_indexed(db_session: Session) -> None:
    inspector = inspect(db_session.bind)
    for table in Base.metadata.sorted_tables:
        indexed = [tuple(i["column_names"]) for i in inspector.get_indexes(table.name)]
        indexed += [tuple(u["column_names"]) for u in inspector.get_unique_constraints(table.name)]
        for fk in table.foreign_keys:
            column = fk.parent.name
            assert any(cols[0] == column for cols in indexed), f"{table.name}.{column}"


def _order_with_item(db: Session, **item_overrides: object) -> tuple[Batch, OrderItem]:
    refs = _create_base_entities(db)
    batch = _make_batch(refs["farmer"].id)  # type: ignore[attr-defined]
    db.add(batch)
    order = Order(
        order_id="ORD-TEST-001",
        buyer_id=refs["buyer"].id,  # type: ignore[attr-defined]
        order_type=OrderType.REGULER,
        payment_status=PaymentStatus.LUNAS,
        recipient_name="Pak Made",
        recipient_phone="081200000001",
        delivery_location_id="LOC-PBL-01",
        requested_delivery_date=date(2026, 12, 21),
        total_amount=0,
        delivery_status=DeliveryStatus.SEDANG_DISIAPKAN,
        created_at=SIM_NOW,
        updated_at=SIM_NOW,
    )
    db.add(order)
    db.flush()
    values: dict[str, object] = {
        "order_id": order.order_id,
        "product_id": "CAT-PREM-A",
        "category_code": CategoryCode.PREMIUM_GRADE_A,
        "title": "Premium A",
        "qty_kg": Decimal("10.00"),
        "price_per_kg": 55000,
        "subtotal": 550000,
    }
    values.update(item_overrides)
    item = OrderItem(**values)
    db.add(item)
    return batch, item


def test_actual_qty_cannot_exceed_ordered_qty(db_session: Session) -> None:
    _order_with_item(db_session, actual_qty_kg=Decimal("10.01"))
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


def test_allocation_is_unique_per_item_and_batch(db_session: Session) -> None:
    batch, item = _order_with_item(db_session)
    db_session.flush()
    for _ in range(2):
        db_session.add(
            OrderItemAllocation(
                order_item_id=item.id,
                batch_id=batch.batch_id,
                qty_kg=Decimal("1.00"),
                created_at=SIM_NOW,
            )
        )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


def test_weight_log_order_item_is_optional_foreign_key(db_session: Session) -> None:
    batch, item = _order_with_item(db_session)
    db_session.flush()

    def _log(order_item_id: int | None) -> BatchWeightLog:
        return BatchWeightLog(
            batch_id=batch.batch_id,
            order_item_id=order_item_id,
            recorded_location=RecordedLocation.HUB,
            expected_kg=Decimal("10.00"),
            actual_kg=Decimal("9.00"),
            shrinkage_kg=Decimal("1.00"),
            reason=ShrinkageReason.PENYUSUTAN_ALAMI,
            recorded_at=SIM_NOW,
        )

    db_session.add_all([_log(None), _log(item.id)])
    db_session.commit()
    db_session.add(_log(item.id + 999))
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


@pytest.mark.parametrize("percent", [-1, 101])
def test_maturity_percent_must_be_within_0_100(db_session: Session, percent: int) -> None:
    refs = _create_base_entities(db_session)
    db_session.add(
        _make_batch(refs["farmer"].id, maturity_percent_assumption=percent)  # type: ignore[attr-defined]
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


@pytest.mark.parametrize(
    "column",
    [
        "outbound_load_utilization_percent",
        "return_load_utilization_percent",
        "savings_vs_separate_trips_percent",
    ],
)
def test_trip_percent_must_be_within_0_100(db_session: Session, column: str) -> None:
    _create_base_entities(db_session)
    db_session.add(_make_trip("VEH-02", **{column: 101}))
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


def test_farmer_name_phone_pair_is_unique(db_session: Session) -> None:
    for _ in range(2):
        db_session.add(Farmer(name="Sama", phone="0812", created_at=SIM_NOW))
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


def test_cargo_actual_qty_cannot_exceed_planned_qty(db_session: Session) -> None:
    refs = _create_base_entities(db_session)
    batch = _make_batch(refs["farmer"].id)  # type: ignore[attr-defined]
    trip = _make_trip("VEH-02")
    db_session.add_all([batch, trip])
    db_session.flush()
    stop = TripStop(
        trip_recommendation_id=trip.recommendation_id,
        stop_no=1,
        leg=TripLeg.OUTBOUND,
        stop_type=LocationType.HUB,
        location_id="LOC-HUB-01",
        eta=SIM_NOW,
        status=StopStatus.MENUNGGU,
    )
    db_session.add(stop)
    db_session.flush()
    db_session.add(
        TripStopCargo(
            trip_stop_id=stop.id,
            action=CargoAction.LOAD,
            cargo_type=CargoType.KE_PEMBELI,
            batch_id=batch.batch_id,
            qty_kg=Decimal("5.00"),
            actual_qty_kg=Decimal("5.01"),
        )
    )
    with pytest.raises(IntegrityError, match="ck_trip_stop_cargos_actual_le_qty"):
        db_session.flush()
    db_session.rollback()
