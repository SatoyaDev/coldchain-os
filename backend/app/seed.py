from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import to_wita
from app.core.database import get_session_factory
from app.core.params import load_domain_params, load_route_matrix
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
    PredictionMethod,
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
    ToolCallStatus,
    TripLeg,
    TripRecommendation,
    TripStop,
    TripStopCargo,
    Vehicle,
    WeatherSource,
)

TWO_DP = Decimal("0.01")


def _q(value: Decimal | float | int | str) -> Decimal:
    return Decimal(str(value)).quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _round_rupiah(value: Decimal) -> int:
    return int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _build_flash_sale_schedule(
    normal_price: int,
    floor_price: int,
    tiers: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], int]:
    schedule: list[dict[str, Any]] = []
    for tier in sorted(tiers, key=lambda item: item["max_hours"]):
        discount_pct = int(tier["discount_percent"])
        raw_price = Decimal(normal_price) * (Decimal(100 - discount_pct) / Decimal(100))
        computed = _round_rupiah(raw_price)
        final_price = max(computed, floor_price)
        schedule.append(
            {
                "max_hours": int(tier["max_hours"]),
                "discount_percent": discount_pct,
                "price_per_kg": final_price,
                "is_at_floor_price": final_price == floor_price,
            }
        )
    highest_tier_price = schedule[-1]["price_per_kg"]
    return schedule, highest_tier_price


def _compact_routing_rec(route: StorageRoute, generated_at: datetime, note: str) -> dict[str, Any]:
    return {
        "recommended_route": route.value,
        "allowed_routes": [route.value],
        "options": [],
        "summary": note,
        "analysis_status": "SELESAI",
        "generated_at": to_wita(generated_at).isoformat(timespec="seconds"),
    }


def _full_routing_rec_pending(
    params: dict[str, Any],
    generated_at: datetime,
    net_margin_cs: int,
    remaining_cs_capacity: Decimal,
) -> dict[str, Any]:
    allowed = list(params["allocation"]["allowed_routes"]["CUKUP_MATANG"])
    lead_premium = int(params["orders"]["min_lead_time_days"]["PREMIUM"]["value"])
    return {
        "recommended_route": StorageRoute.COLD_STORAGE.value,
        "allowed_routes": allowed,
        "options": [
            {
                "route": StorageRoute.COLD_STORAGE.value,
                "feasible": True,
                "projected_remaining_hours_at_sale": 170.0,
                "estimated_net_margin_per_kg": net_margin_cs,
                "risk": "RENDAH",
                "blockers": [],
                "notes": [f"Kapasitas cold storage tersisa {float(remaining_cs_capacity):g} kg."],
            },
            {
                "route": StorageRoute.LANGSUNG_JUAL.value,
                "feasible": False,
                "projected_remaining_hours_at_sale": -70.6,
                "estimated_net_margin_per_kg": None,
                "risk": "TINGGI",
                "blockers": [
                    f"Sisa umur di suhu hub tidak memenuhi lead time Premium (H+{lead_premium})."
                ],
                "notes": [],
            },
        ],
        "summary": (
            "Disarankan Cold Storage: di suhu hub stok ini tidak lagi layak jual pada "
            f"H+{lead_premium}, sedangkan di cold storage sisa umurnya tetap panjang."
        ),
        "analysis_status": "SELESAI",
        "generated_at": to_wita(generated_at).isoformat(timespec="seconds"),
    }


def _upsert_farmer(session: Session, name: str, phone: str, created_at: datetime) -> Farmer:
    existing = session.execute(
        select(Farmer).where(Farmer.name == name, Farmer.phone == phone)
    ).scalar_one_or_none()
    if existing is not None:
        return existing
    farmer = Farmer(name=name, phone=phone, created_at=created_at)
    session.add(farmer)
    session.flush()
    return farmer


def _upsert_buyer(
    session: Session,
    name: str,
    buyer_type: BuyerType,
    phone: str,
    default_location_id: str,
    created_at: datetime,
) -> Buyer:
    existing = session.execute(select(Buyer).where(Buyer.name == name)).scalar_one_or_none()
    if existing is not None:
        return existing
    buyer = Buyer(
        name=name,
        buyer_type=buyer_type,
        phone=phone,
        default_location_id=default_location_id,
        created_at=created_at,
    )
    session.add(buyer)
    session.flush()
    return buyer


def seed(session: Session) -> dict[str, int]:
    """Mengisi data dummy v5.0 secara idempoten dari YAML (tanpa angka domain tertanam)."""
    params = load_domain_params()
    matrix = load_route_matrix()

    sim_now = to_wita(datetime.fromisoformat(params["simulation"]["initial_simulated_now"]))
    date_tag = sim_now.strftime("%Y%m%d")

    # 1. Delivery locations dari route_matrix.yaml
    for loc in matrix["locations"]:
        if session.get(DeliveryLocation, loc["location_id"]) is None:
            session.add(
                DeliveryLocation(
                    location_id=loc["location_id"],
                    name=loc["name"],
                    area=loc["area"],
                    location_type=LocationType(loc["location_type"]),
                    latitude=float(loc["latitude"]),
                    longitude=float(loc["longitude"]),
                )
            )
    session.flush()

    # 2. Vehicles dari domain_params.yaml
    vehicles_by_id: dict[str, dict[str, Any]] = {}
    for v_cfg in params["vehicles"]["items"]:
        vehicles_by_id[v_cfg["vehicle_id"]] = v_cfg
        if session.get(Vehicle, v_cfg["vehicle_id"]) is None:
            session.add(
                Vehicle(
                    vehicle_id=v_cfg["vehicle_id"],
                    vendor_name=v_cfg["vendor_name"],
                    vehicle_type=v_cfg["vehicle_type"],
                    plate_number=v_cfg["plate_number"],
                    capacity_kg=_q(v_cfg["capacity_kg"]),
                    has_thermal_box=bool(v_cfg["has_thermal_box"]),
                    base_fee=int(v_cfg["base_fee"]),
                    per_km_fee=int(v_cfg["per_km_fee"]),
                    is_available=bool(v_cfg["is_available"]),
                )
            )
    session.flush()

    # 3. Cold storages dari domain_params.yaml
    cs_cfg = params["cold_storages"]["items"][0]
    cs_id = str(cs_cfg["cold_storage_id"])
    cs_row = session.get(ColdStorage, cs_id)
    if cs_row is None:
        cs_row = ColdStorage(
            cold_storage_id=cs_id,
            location_id=cs_cfg["location_id"],
            partner_name=cs_cfg["partner_name"],
            current_temp_c=float(cs_cfg["current_temp_c"]),
            safe_min_temp_c=float(cs_cfg["safe_min_temp_c"]),
            safe_max_temp_c=float(cs_cfg["safe_max_temp_c"]),
            capacity_total_kg=_q(cs_cfg["capacity_total_kg"]),
            capacity_used_kg=_q(cs_cfg["capacity_used_kg_initial"]),
        )
        session.add(cs_row)
    session.flush()

    # 4. Farmers & Buyers dummy (nomor telepon sintetis sesuai kesepakatan §5)
    farmer_wayan = _upsert_farmer(session, "I Wayan Sudarma", "081200000101", sim_now)
    farmer_sari = _upsert_farmer(session, "Ni Luh Made Sari", "081200000102", sim_now)
    farmer_komang = _upsert_farmer(session, "I Komang Astawa", "081200000103", sim_now)

    buyer_mbg = _upsert_buyer(
        session,
        "Dapur MBG Denpasar Barat",
        BuyerType.DAPUR_MBG,
        "081200000001",
        "LOC-PBL-01",
        sim_now,
    )
    buyer_hotel = _upsert_buyer(
        session,
        "Hotel Contoh Bedugul",
        BuyerType.HOTEL_RITEL,
        "081200000002",
        "LOC-PBL-02",
        sim_now,
    )
    buyer_kafe = _upsert_buyer(
        session,
        "Kafe Kopi Senja Seminyak",
        BuyerType.KAFE_BAKERY,
        "081200000003",
        "LOC-PBL-03",
        sim_now,
    )

    # Harga acuan, tier diskon, dan cuaca fallback dari YAML
    pricing_cfg = params["pricing"]
    farmer_ref = pricing_cfg["farmer_price_reference"]
    normal_ref = pricing_cfg["normal_price_per_kg"]
    export_ref = pricing_cfg["export_price_per_kg"]
    tiers = pricing_cfg["flash_sale_discount_tiers"]["tiers"]
    est_logistics_per_kg = int(pricing_cfg["upper_bound_formula"]["c_logistik_per_kg"]["value"])
    ambient_temp = float(params["bmkg_fallback"]["temperature_c"]["value"])
    ambient_humidity = float(params["bmkg_fallback"]["humidity_percent"]["value"])

    def _prices_for(grade: Grade, is_export: bool = False) -> dict[str, Any]:
        g_key = grade.value
        prod_cost = int(farmer_ref[g_key]["production_cost_per_kg"])
        margin = int(farmer_ref[g_key]["farmer_margin_per_kg"])
        floor_price = prod_cost + margin
        if is_export:
            final_price = max(int(export_ref[g_key]["value"]), floor_price)
            return {
                "production_cost_per_kg": prod_cost,
                "farmer_margin_per_kg": margin,
                "floor_price_per_kg": floor_price,
                "upper_bound_price_per_kg": None,
                "normal_price_per_kg": final_price,
                "flash_sale_price_per_kg": None,
                "recommended_price_per_kg": final_price,
                "flash_sale_schedule": None,
            }
        normal_price = max(int(normal_ref[g_key]["value"]), floor_price)
        schedule, flash_price = _build_flash_sale_schedule(normal_price, floor_price, tiers)
        return {
            "production_cost_per_kg": prod_cost,
            "farmer_margin_per_kg": margin,
            "floor_price_per_kg": floor_price,
            "upper_bound_price_per_kg": None,
            "normal_price_per_kg": normal_price,
            "flash_sale_price_per_kg": flash_price,
            "recommended_price_per_kg": normal_price,
            "flash_sale_schedule": schedule,
        }

    intake_hub = sim_now - timedelta(hours=2)
    intake_cs_001 = sim_now - timedelta(days=4)
    intake_cs_005 = sim_now - timedelta(days=1)

    p_a = _prices_for(Grade.A)
    p_b = _prices_for(Grade.B)
    p_exp_a = _prices_for(Grade.A, is_export=True)
    net_margin_a = p_a["normal_price_per_kg"] - p_a["floor_price_per_kg"] - est_logistics_per_kg
    cs_cap_remaining = _q(cs_cfg["capacity_total_kg"]) - _q(cs_cfg["capacity_used_kg_initial"])

    # 5. 6 Batch BATCH-BDG-001..006 (nilai fase/sisa umur hanya contoh §5.1; rumus S2)
    batch_specs: list[dict[str, Any]] = [
        {
            "batch_id": "BATCH-BDG-001",
            "farmer_id": farmer_wayan.id,
            "intake_time": intake_cs_001,
            "weight_kg": _q("50.00"),
            "available_kg": _q("25.00"),
            "total_shrinkage_kg": _q("0.50"),
            "total_offline_sold_kg": _q("0.00"),
            "grade": Grade.A,
            "maturity_level": MaturityLevel.CUKUP_MATANG,
            "maturity_percent_assumption": 85,
            **p_a,
            "price_source": PriceSource.AUTO,
            "farmer_price_confirmed_at": intake_cs_001 + timedelta(minutes=15),
            "farmer_price_confirmation_notes": "Disetujui petani via WA.",
            "estimated_logistics_and_storage_cost_per_kg": est_logistics_per_kg,
            "storage_route": StorageRoute.COLD_STORAGE,
            "routing_note": "Cukup matang: disimpan di Cold Storage Mitra Tabanan.",
            "current_location": BatchLocation.COLD_STORAGE,
            "trip_recommendation_id": None,
            "category": ProductCategory.PREMIUM,
            "status": BatchStatus.TERSEDIA_DI_KATALOG,
            "routing_decision_status": RoutingDecisionStatus.DISETUJUI,
            "routing_recommendation": _compact_routing_rec(
                StorageRoute.COLD_STORAGE,
                intake_cs_001 + timedelta(minutes=5),
                "Snapshot awal: dialokasikan ke Cold Storage.",
            ),
            "routing_decided_at": intake_cs_001 + timedelta(minutes=20),
            "export_handover_date": None,
            "cold_storage_id": cs_id,
            "phase_1_source": WeatherSource.STATIC_FALLBACK,
            "phase_1_ambient_temp_c": ambient_temp,
            "phase_1_humidity_percent": ambient_humidity,
            "phase_1_hours_outside": 3.5,
            "phase_1_estimated_remaining_hours": 180.0,
            "phase_2_hours_in_storage": 10.0,
            "phase_2_prediction_method": PredictionMethod.Q10_FORMULA,
            "remaining_shelf_life_hours": 170.0,
            "created_at": intake_cs_001,
            "updated_at": sim_now,
        },
        {
            "batch_id": "BATCH-BDG-002",
            "farmer_id": farmer_sari.id,
            "intake_time": intake_hub,
            "weight_kg": _q("25.00"),
            "available_kg": _q("25.00"),
            "total_shrinkage_kg": _q("0.00"),
            "total_offline_sold_kg": _q("0.00"),
            "grade": Grade.B,
            "maturity_level": MaturityLevel.CUKUP_MATANG,
            "maturity_percent_assumption": 82,
            **p_b,
            "price_source": PriceSource.AUTO,
            "farmer_price_confirmed_at": intake_hub + timedelta(minutes=15),
            "farmer_price_confirmation_notes": "Disetujui petani via WA.",
            "estimated_logistics_and_storage_cost_per_kg": est_logistics_per_kg,
            "storage_route": StorageRoute.COLD_STORAGE,
            "routing_note": "Menunggu penjemputan ke Cold Storage.",
            "current_location": BatchLocation.HUB,
            "trip_recommendation_id": None,
            "category": ProductCategory.PREMIUM,
            "status": BatchStatus.MENUNGGU_LOGISTIK,
            "routing_decision_status": RoutingDecisionStatus.DISETUJUI,
            "routing_recommendation": _compact_routing_rec(
                StorageRoute.COLD_STORAGE,
                intake_hub + timedelta(minutes=5),
                "Snapshot awal: disarankan masuk Cold Storage.",
            ),
            "routing_decided_at": intake_hub + timedelta(minutes=20),
            "export_handover_date": None,
            "cold_storage_id": None,
            "phase_1_source": WeatherSource.STATIC_FALLBACK,
            "phase_1_ambient_temp_c": ambient_temp,
            "phase_1_humidity_percent": ambient_humidity,
            "phase_1_hours_outside": 2.0,
            "phase_1_estimated_remaining_hours": 195.0,
            "phase_2_hours_in_storage": None,
            "phase_2_prediction_method": None,
            "remaining_shelf_life_hours": 195.0,
            "created_at": intake_hub,
            "updated_at": sim_now,
        },
        {
            "batch_id": "BATCH-BDG-003",
            "farmer_id": farmer_wayan.id,
            "intake_time": intake_hub,
            "weight_kg": _q("18.00"),
            "available_kg": _q("0.00"),
            "total_shrinkage_kg": _q("0.00"),
            "total_offline_sold_kg": _q("0.00"),
            "grade": Grade.A,
            "maturity_level": MaturityLevel.SANGAT_MATANG,
            "maturity_percent_assumption": 95,
            **p_a,
            "price_source": PriceSource.AUTO,
            "farmer_price_confirmed_at": intake_hub + timedelta(minutes=15),
            "farmer_price_confirmation_notes": "Disetujui petani via WA.",
            "estimated_logistics_and_storage_cost_per_kg": est_logistics_per_kg,
            "storage_route": StorageRoute.LANGSUNG_JUAL,
            "routing_note": "Sangat matang: langsung jual sebagai Flash Sale.",
            "current_location": BatchLocation.HUB,
            "trip_recommendation_id": None,
            "category": ProductCategory.FLASH_SALE,
            "status": BatchStatus.TERSEDIA_DI_KATALOG,
            "routing_decision_status": RoutingDecisionStatus.DISETUJUI,
            "routing_recommendation": _compact_routing_rec(
                StorageRoute.LANGSUNG_JUAL,
                intake_hub + timedelta(minutes=5),
                "Snapshot awal: disarankan langsung jual.",
            ),
            "routing_decided_at": intake_hub + timedelta(minutes=20),
            "export_handover_date": None,
            "cold_storage_id": None,
            "phase_1_source": WeatherSource.STATIC_FALLBACK,
            "phase_1_ambient_temp_c": ambient_temp,
            "phase_1_humidity_percent": ambient_humidity,
            "phase_1_hours_outside": 2.0,
            "phase_1_estimated_remaining_hours": 50.0,
            "phase_2_hours_in_storage": None,
            "phase_2_prediction_method": None,
            "remaining_shelf_life_hours": 50.0,
            "created_at": intake_hub,
            "updated_at": sim_now,
        },
        {
            "batch_id": "BATCH-BDG-004",
            "farmer_id": farmer_komang.id,
            "intake_time": intake_hub,
            "weight_kg": _q("30.00"),
            "available_kg": _q("30.00"),
            "total_shrinkage_kg": _q("0.00"),
            "total_offline_sold_kg": _q("0.00"),
            "grade": Grade.A,
            "maturity_level": MaturityLevel.SIAP_EKSPOR,
            "maturity_percent_assumption": 75,
            **p_exp_a,
            "price_source": PriceSource.AUTO,
            # Mengikuti Rev. 3: konfirmasi harga petani tetap terisi untuk batch EKSPOR.
            "farmer_price_confirmed_at": intake_hub + timedelta(minutes=15),
            "farmer_price_confirmation_notes": "Harga ekspor disetujui petani via WA.",
            "estimated_logistics_and_storage_cost_per_kg": est_logistics_per_kg,
            "storage_route": StorageRoute.EKSPOR,
            "routing_note": "Siap ekspor: dijadwalkan serah ke armada ekspor.",
            "current_location": BatchLocation.HUB,
            "trip_recommendation_id": None,
            "category": None,
            "status": BatchStatus.DIALOKASIKAN_EKSPOR,
            "routing_decision_status": RoutingDecisionStatus.DISETUJUI,
            "routing_recommendation": _compact_routing_rec(
                StorageRoute.EKSPOR,
                intake_hub + timedelta(minutes=5),
                "Snapshot awal: dialokasikan ke rute ekspor.",
            ),
            "routing_decided_at": intake_hub + timedelta(minutes=20),
            "export_handover_date": sim_now.date(),
            "cold_storage_id": None,
            "phase_1_source": WeatherSource.STATIC_FALLBACK,
            "phase_1_ambient_temp_c": ambient_temp,
            "phase_1_humidity_percent": ambient_humidity,
            "phase_1_hours_outside": 2.0,
            "phase_1_estimated_remaining_hours": 220.0,
            "phase_2_hours_in_storage": None,
            "phase_2_prediction_method": None,
            "remaining_shelf_life_hours": None,
            "created_at": intake_hub,
            "updated_at": sim_now,
        },
        {
            "batch_id": "BATCH-BDG-005",
            "farmer_id": farmer_sari.id,
            "intake_time": intake_cs_005,
            "weight_kg": _q("25.00"),
            "available_kg": _q("25.00"),
            "total_shrinkage_kg": _q("0.00"),
            "total_offline_sold_kg": _q("0.00"),
            "grade": Grade.B,
            "maturity_level": MaturityLevel.CUKUP_MATANG,
            "maturity_percent_assumption": 80,
            **p_b,
            "price_source": PriceSource.AUTO,
            "farmer_price_confirmed_at": intake_cs_005 + timedelta(minutes=15),
            "farmer_price_confirmation_notes": "Disetujui petani via WA.",
            "estimated_logistics_and_storage_cost_per_kg": est_logistics_per_kg,
            "storage_route": StorageRoute.COLD_STORAGE,
            "routing_note": "Cukup matang Grade B di Cold Storage.",
            "current_location": BatchLocation.COLD_STORAGE,
            "trip_recommendation_id": None,
            "category": ProductCategory.PREMIUM,
            "status": BatchStatus.TERSEDIA_DI_KATALOG,
            "routing_decision_status": RoutingDecisionStatus.DISETUJUI,
            "routing_recommendation": _compact_routing_rec(
                StorageRoute.COLD_STORAGE,
                intake_cs_005 + timedelta(minutes=5),
                "Snapshot awal: dialokasikan ke Cold Storage.",
            ),
            "routing_decided_at": intake_cs_005 + timedelta(minutes=20),
            "export_handover_date": None,
            "cold_storage_id": cs_id,
            "phase_1_source": WeatherSource.STATIC_FALLBACK,
            "phase_1_ambient_temp_c": ambient_temp,
            "phase_1_humidity_percent": ambient_humidity,
            "phase_1_hours_outside": 2.5,
            "phase_1_estimated_remaining_hours": 188.0,
            "phase_2_hours_in_storage": 21.5,
            "phase_2_prediction_method": PredictionMethod.Q10_FORMULA,
            "remaining_shelf_life_hours": 166.5,
            "created_at": intake_cs_005,
            "updated_at": sim_now,
        },
        {
            "batch_id": "BATCH-BDG-006",
            "farmer_id": farmer_komang.id,
            "intake_time": intake_hub,
            "weight_kg": _q("20.00"),
            "available_kg": _q("20.00"),
            "total_shrinkage_kg": _q("0.00"),
            "total_offline_sold_kg": _q("0.00"),
            "grade": Grade.A,
            "maturity_level": MaturityLevel.CUKUP_MATANG,
            "maturity_percent_assumption": 84,
            **p_a,
            "price_source": PriceSource.AUTO,
            "farmer_price_confirmed_at": intake_hub + timedelta(minutes=15),
            "farmer_price_confirmation_notes": "Disetujui petani via WA.",
            "estimated_logistics_and_storage_cost_per_kg": est_logistics_per_kg,
            "storage_route": None,
            "routing_note": None,
            "current_location": BatchLocation.HUB,
            "trip_recommendation_id": None,
            "category": ProductCategory.PREMIUM,
            "status": BatchStatus.MENUNGGU_KEPUTUSAN_ALOKASI,
            "routing_decision_status": RoutingDecisionStatus.MENUNGGU_KEPUTUSAN,
            "routing_recommendation": _full_routing_rec_pending(
                params,
                intake_hub + timedelta(minutes=5),
                net_margin_a,
                cs_cap_remaining,
            ),
            "routing_decided_at": None,
            "export_handover_date": None,
            "cold_storage_id": None,
            "phase_1_source": WeatherSource.STATIC_FALLBACK,
            "phase_1_ambient_temp_c": ambient_temp,
            "phase_1_humidity_percent": ambient_humidity,
            "phase_1_hours_outside": 2.0,
            "phase_1_estimated_remaining_hours": 195.0,
            "phase_2_hours_in_storage": None,
            "phase_2_prediction_method": None,
            "remaining_shelf_life_hours": 195.0,
            "created_at": intake_hub,
            "updated_at": sim_now,
        },
    ]
    for spec in batch_specs:
        if session.get(Batch, spec["batch_id"]) is None:
            session.add(Batch(**spec))
    session.flush()

    # 6. 4 Pesanan (pemetaan ID tetap sesuai kontrak §7 rev. 4)
    ord_01_id = f"ORD-{date_tag}-01"  # PRE_ORDER MENUNGGU_NEGOSIASI
    ord_02_id = f"ORD-{date_tag}-02"  # REGULER flash sale 18 kg dari 003 (REC-AI-101)
    ord_03_id = f"ORD-{date_tag}-03"  # REGULER Premium 15 kg dari 001 (REC-AI-101)
    ord_04_id = f"ORD-{date_tag}-04"  # REGULER historis SELESAI dari 001 (10 -> 9.50)

    def _ensure_order_with_item(
        order_kwargs: dict[str, Any],
        item_kwargs: dict[str, Any],
        allocation_spec: tuple[str, Decimal, datetime] | None,
    ) -> Order:
        order = session.get(Order, order_kwargs["order_id"])
        if order is None:
            order = Order(**order_kwargs)
            session.add(order)
            session.flush()
        item = session.execute(
            select(OrderItem).where(
                OrderItem.order_id == order.order_id,
                OrderItem.product_id == item_kwargs["product_id"],
            )
        ).scalar_one_or_none()
        if item is None:
            item = OrderItem(order_id=order.order_id, **item_kwargs)
            session.add(item)
            session.flush()
        if allocation_spec is not None:
            alloc_batch_id, alloc_qty, alloc_created = allocation_spec
            existing_alloc = session.execute(
                select(OrderItemAllocation).where(
                    OrderItemAllocation.order_item_id == item.id,
                    OrderItemAllocation.batch_id == alloc_batch_id,
                )
            ).scalar_one_or_none()
            if existing_alloc is None:
                session.add(
                    OrderItemAllocation(
                        order_item_id=item.id,
                        batch_id=alloc_batch_id,
                        qty_kg=alloc_qty,
                        created_at=alloc_created,
                    )
                )
                session.flush()
        return order

    prem_a_price = p_a["normal_price_per_kg"]
    flash_a_price = int(p_a["flash_sale_price_per_kg"])
    ord_01_qty = _q("50.00")
    ord_02_qty = _q("18.00")
    ord_03_qty = _q("15.00")
    ord_04_qty = _q("10.00")
    ord_04_actual = _q("9.50")

    _ensure_order_with_item(
        {
            "order_id": ord_01_id,
            "buyer_id": buyer_kafe.id,
            "order_type": OrderType.PRE_ORDER,
            "payment_status": PaymentStatus.MENUNGGU_KESEPAKATAN,
            "recipient_name": "Bu Kadek Rina",
            "recipient_phone": buyer_kafe.phone,
            "delivery_location_id": "LOC-PBL-03",
            "requested_delivery_date": sim_now.date() + timedelta(days=3),
            "delivery_date": None,
            "total_amount": _round_rupiah(ord_01_qty * Decimal(prem_a_price)),
            "delivery_status": DeliveryStatus.MENUNGGU_NEGOSIASI,
            "delivery_leg": None,
            "trip_recommendation_id": None,
            "whatsapp_draft_message": (
                f"Halo Tim Hub Bedugul, saya mengajukan pre-order {ord_01_id}: "
                f"{float(ord_01_qty):g} kg Stroberi Premium Grade A."
            ),
            "created_at": sim_now - timedelta(hours=1),
            "updated_at": sim_now - timedelta(hours=1),
        },
        {
            "product_id": "CAT-PREM-A",
            "category_code": CategoryCode.PREMIUM_GRADE_A,
            "title": "Stroberi Premium — Grade A",
            "qty_kg": ord_01_qty,
            "actual_qty_kg": None,
            "price_per_kg": prem_a_price,
            "subtotal": _round_rupiah(ord_01_qty * Decimal(prem_a_price)),
        },
        None,
    )

    ord_02_created = sim_now - timedelta(minutes=90)
    ord_02_sub = _round_rupiah(ord_02_qty * Decimal(flash_a_price))
    _ensure_order_with_item(
        {
            "order_id": ord_02_id,
            "buyer_id": buyer_mbg.id,
            "order_type": OrderType.REGULER,
            "payment_status": PaymentStatus.LUNAS,
            "recipient_name": "Pak Made Santosa",
            "recipient_phone": buyer_mbg.phone,
            "delivery_location_id": "LOC-PBL-01",
            "requested_delivery_date": sim_now.date(),
            "delivery_date": sim_now.date(),
            "total_amount": ord_02_sub,
            "delivery_status": DeliveryStatus.SEDANG_DISIAPKAN,
            "delivery_leg": None,
            "trip_recommendation_id": None,
            "created_at": ord_02_created,
            "updated_at": ord_02_created,
        },
        {
            "product_id": "CAT-FLASH-A",
            "category_code": CategoryCode.FLASH_SALE_GRADE_A,
            "title": "Flash Sale — Grade A",
            "qty_kg": ord_02_qty,
            "actual_qty_kg": None,
            "price_per_kg": flash_a_price,
            "subtotal": ord_02_sub,
        },
        ("BATCH-BDG-003", ord_02_qty, ord_02_created),
    )

    ord_03_created = sim_now - timedelta(days=2)
    ord_03_sub = _round_rupiah(ord_03_qty * Decimal(prem_a_price))
    _ensure_order_with_item(
        {
            "order_id": ord_03_id,
            "buyer_id": buyer_hotel.id,
            "order_type": OrderType.REGULER,
            "payment_status": PaymentStatus.LUNAS,
            "recipient_name": "Pak Nyoman Darma",
            "recipient_phone": buyer_hotel.phone,
            "delivery_location_id": "LOC-PBL-02",
            "requested_delivery_date": sim_now.date(),
            "delivery_date": sim_now.date(),
            "total_amount": ord_03_sub,
            "delivery_status": DeliveryStatus.SEDANG_DISIAPKAN,
            "delivery_leg": None,
            "trip_recommendation_id": None,
            "created_at": ord_03_created,
            "updated_at": ord_03_created,
        },
        {
            "product_id": "CAT-PREM-A",
            "category_code": CategoryCode.PREMIUM_GRADE_A,
            "title": "Stroberi Premium — Grade A",
            "qty_kg": ord_03_qty,
            "actual_qty_kg": None,
            "price_per_kg": prem_a_price,
            "subtotal": ord_03_sub,
        },
        ("BATCH-BDG-001", ord_03_qty, ord_03_created),
    )

    ord_04_created = sim_now - timedelta(days=3)
    ord_04_sub = _round_rupiah(ord_04_actual * Decimal(prem_a_price))
    _ensure_order_with_item(
        {
            "order_id": ord_04_id,
            "buyer_id": buyer_hotel.id,
            "order_type": OrderType.REGULER,
            "payment_status": PaymentStatus.LUNAS,
            "recipient_name": "Pak Nyoman Darma",
            "recipient_phone": buyer_hotel.phone,
            "delivery_location_id": "LOC-PBL-02",
            "requested_delivery_date": sim_now.date() - timedelta(days=1),
            "delivery_date": sim_now.date() - timedelta(days=1),
            "total_amount": ord_04_sub,
            "delivery_status": DeliveryStatus.SELESAI,
            "delivery_leg": None,
            "trip_recommendation_id": None,
            "ready_to_ship_at": ord_04_created + timedelta(hours=18),
            "dispatched_at": sim_now - timedelta(days=1, hours=5),
            "arrived_at": sim_now - timedelta(days=1, hours=4),
            "received_at": sim_now - timedelta(days=1, hours=3),
            "receipt_notes": "Barang diterima baik sesuai berat timbang ulang.",
            "created_at": ord_04_created,
            "updated_at": sim_now - timedelta(days=1, hours=3),
        },
        {
            "product_id": "CAT-PREM-A",
            "category_code": CategoryCode.PREMIUM_GRADE_A,
            "title": "Stroberi Premium — Grade A",
            "qty_kg": ord_04_qty,
            "actual_qty_kg": ord_04_actual,
            "price_per_kg": prem_a_price,
            "subtotal": ord_04_sub,
        },
        ("BATCH-BDG-001", ord_04_actual, ord_04_created),
    )

    # 7. Sinkronisasi kapasitas fisik cold storage (BR-19 / §7 rev. 4)
    # Fisik = SUM(available_kg + alokasi pesanan belum SELESAI) untuk batch di COLD_STORAGE
    cs_batches = (
        session.execute(
            select(Batch).where(
                Batch.cold_storage_id == cs_id,
                Batch.current_location == BatchLocation.COLD_STORAGE,
            )
        )
        .scalars()
        .all()
    )
    physical_used = Decimal("0.00")
    for b in cs_batches:
        physical_used += _q(b.available_kg)
        alloc_rows = (
            session.execute(
                select(OrderItemAllocation, Order)
                .join(OrderItem, OrderItemAllocation.order_item_id == OrderItem.id)
                .join(Order, OrderItem.order_id == Order.order_id)
                .where(
                    OrderItemAllocation.batch_id == b.batch_id,
                    Order.delivery_status != DeliveryStatus.SELESAI,
                )
            )
            .scalars()
            .all()
        )
        for alloc in alloc_rows:
            physical_used += _q(alloc.qty_kg)
    physical_used = _q(physical_used)
    expected_used = _q(cs_cfg["capacity_used_kg_initial"])
    if physical_used != expected_used:
        raise ValueError(
            f"Kapasitas fisik cold storage seed ({physical_used}) != "
            f"YAML capacity_used_kg_initial ({expected_used})."
        )
    cs_row.capacity_used_kg = physical_used

    # 8. 1 baris batch_weight_logs untuk pesanan historis SELESAI (-04)
    existing_log = session.execute(
        select(BatchWeightLog).where(
            BatchWeightLog.batch_id == "BATCH-BDG-001",
            BatchWeightLog.order_id == ord_04_id,
        )
    ).scalar_one_or_none()
    if existing_log is None:
        session.add(
            BatchWeightLog(
                batch_id="BATCH-BDG-001",
                order_id=ord_04_id,
                trip_stop_id=None,
                trip_stop_cargo_id=None,
                recorded_location=RecordedLocation.COLD_STORAGE,
                expected_kg=ord_04_qty,
                actual_kg=ord_04_actual,
                shrinkage_kg=_q(ord_04_qty - ord_04_actual),
                reason=ShrinkageReason.PENYUSUTAN_ALAMI,
                notes="Susut penguapan normal sebelum pengemasan ulang pesanan historis.",
                recorded_at=sim_now - timedelta(days=1, hours=6),
            )
        )
    session.flush()

    # 9. REC-AI-101 (7 stop, 8 cargo) — jarak, biaya, dan ETA dihitung dari YAML
    rec_id = "REC-AI-101"
    dwell_minutes = int(matrix["metadata"]["default_stop_dwell_minutes"])
    route_lookup = matrix["route_lookup"]
    veh_cfg = vehicles_by_id["VEH-02"]
    departure_time = sim_now + timedelta(hours=1)

    stop_definitions: list[dict[str, Any]] = [
        {
            "stop_no": 1,
            "leg": TripLeg.OUTBOUND,
            "stop_type": LocationType.HUB,
            "location_id": "LOC-HUB-01",
            "cargos": [
                (CargoAction.LOAD, CargoType.KE_PEMBELI, "BATCH-BDG-003", ord_02_id, _q("18.00")),
                (CargoAction.LOAD, CargoType.KE_COLD_STORAGE, "BATCH-BDG-002", None, _q("25.00")),
                (CargoAction.LOAD, CargoType.KE_ARMADA_EKSPOR, "BATCH-BDG-004", None, _q("30.00")),
            ],
        },
        {
            "stop_no": 2,
            "leg": TripLeg.OUTBOUND,
            "stop_type": LocationType.COLD_STORAGE,
            "location_id": "LOC-CS-01",
            "cargos": [
                (CargoAction.UNLOAD, CargoType.KE_COLD_STORAGE, "BATCH-BDG-002", None, _q("25.00")),
            ],
        },
        {
            "stop_no": 3,
            "leg": TripLeg.OUTBOUND,
            "stop_type": LocationType.PEMBELI,
            "location_id": "LOC-PBL-01",
            "cargos": [
                (CargoAction.UNLOAD, CargoType.KE_PEMBELI, "BATCH-BDG-003", ord_02_id, _q("18.00")),
            ],
        },
        {
            "stop_no": 4,
            "leg": TripLeg.OUTBOUND,
            "stop_type": LocationType.ARMADA_EKSPOR,
            "location_id": "LOC-EXP-01",
            "cargos": [
                (
                    CargoAction.UNLOAD,
                    CargoType.KE_ARMADA_EKSPOR,
                    "BATCH-BDG-004",
                    None,
                    _q("30.00"),
                ),
            ],
        },
        {
            "stop_no": 5,
            "leg": TripLeg.RETURN,
            "stop_type": LocationType.COLD_STORAGE,
            "location_id": "LOC-CS-01",
            "cargos": [
                (
                    CargoAction.LOAD,
                    CargoType.DARI_COLD_STORAGE_KE_PEMBELI,
                    "BATCH-BDG-001",
                    ord_03_id,
                    _q("15.00"),
                ),
            ],
        },
        {
            "stop_no": 6,
            "leg": TripLeg.RETURN,
            "stop_type": LocationType.PEMBELI,
            "location_id": "LOC-PBL-02",
            "cargos": [
                (
                    CargoAction.UNLOAD,
                    CargoType.DARI_COLD_STORAGE_KE_PEMBELI,
                    "BATCH-BDG-001",
                    ord_03_id,
                    _q("15.00"),
                ),
            ],
        },
        {
            "stop_no": 7,
            "leg": TripLeg.RETURN,
            "stop_type": LocationType.HUB,
            "location_id": "LOC-HUB-01",
            "cargos": [],
        },
    ]

    # Hitung jarak, ETA, beban puncak, dan biaya dengan penjumlahan sederhana dari YAML
    total_distance_km = 0
    etas: list[datetime] = []
    current_eta = departure_time
    outbound_peak = Decimal("0.00")
    return_peak = Decimal("0.00")
    running_load = Decimal("0.00")
    total_carried_kg = Decimal("0.00")

    for idx, stop_def in enumerate(stop_definitions):
        if idx > 0:
            prev_loc = stop_definitions[idx - 1]["location_id"]
            curr_loc = stop_def["location_id"]
            segment = route_lookup[(prev_loc, curr_loc)]
            total_distance_km += int(segment["distance_km"])
            dwell = 0 if idx == 1 else dwell_minutes
            current_eta = current_eta + timedelta(minutes=dwell + int(segment["duration_minutes"]))
        etas.append(current_eta)
        for action, _ctype, _bid, _oid, qty in stop_def["cargos"]:
            if action == CargoAction.LOAD:
                running_load += qty
                total_carried_kg += qty
            else:
                running_load -= qty
        if stop_def["leg"] == TripLeg.OUTBOUND:
            outbound_peak = max(outbound_peak, running_load)
        else:
            return_peak = max(return_peak, running_load)

    vehicle_cap = _q(veh_cfg["capacity_kg"])
    total_cost = int(veh_cfg["base_fee"]) + int(veh_cfg["per_km_fee"]) * total_distance_km
    cost_per_kg = _round_rupiah(Decimal(total_cost) / total_carried_kg)
    peak_load = max(outbound_peak, return_peak)
    outbound_util = _round_rupiah((outbound_peak / vehicle_cap) * Decimal(100))
    return_util = _round_rupiah((return_peak / vehicle_cap) * Decimal(100))

    rec = session.get(TripRecommendation, rec_id)
    if rec is None:
        rec = TripRecommendation(
            recommendation_id=rec_id,
            created_by=RecommendationCreatedBy.SISTEM,
            trigger=RecommendationTrigger.ALOKASI_BATCH,
            status=RecommendationStatus.MENUNGGU_PERSETUJUAN,
            trip_date=sim_now.date(),
            vehicle_id=veh_cfg["vehicle_id"],
            departure_time=departure_time,
            estimated_return_time=etas[-1],
            total_distance_km=total_distance_km,
            total_cost=total_cost,
            cost_per_kg=cost_per_kg,
            outbound_load_utilization_percent=outbound_util,
            return_load_utilization_percent=return_util,
            peak_load_kg=_q(peak_load),
            savings_vs_separate_trips_percent=None,
            ai_explanation=(
                "Satu perjalanan menggabungkan 3 tujuan berangkat (cold storage, flash sale, "
                "serah ekspor) dan 1 pengantaran pulang dari cold storage."
            ),
            warnings=[],
            unassigned_items=[],
            is_fallback_mode=False,
            quick_reject_reasons=[
                "Biaya terlalu mahal",
                "Jadwal berangkat tidak cocok",
                "Urutan pemberhentian kurang sesuai",
                "Kapasitas atau jenis kendaraan kurang sesuai",
            ],
            discussion_history=[],
            created_at=sim_now,
            updated_at=sim_now,
        )
        session.add(rec)
        session.flush()

    for stop_def, eta in zip(stop_definitions, etas, strict=True):
        stop = session.execute(
            select(TripStop).where(
                TripStop.trip_recommendation_id == rec_id,
                TripStop.stop_no == stop_def["stop_no"],
            )
        ).scalar_one_or_none()
        if stop is None:
            stop = TripStop(
                trip_recommendation_id=rec_id,
                stop_no=stop_def["stop_no"],
                leg=stop_def["leg"],
                stop_type=stop_def["stop_type"],
                location_id=stop_def["location_id"],
                eta=eta,
                status=StopStatus.MENUNGGU,
            )
            session.add(stop)
            session.flush()
        for action, cargo_type, batch_id, order_id, qty in stop_def["cargos"]:
            existing_cargo = session.execute(
                select(TripStopCargo).where(
                    TripStopCargo.trip_stop_id == stop.id,
                    TripStopCargo.action == action,
                    TripStopCargo.cargo_type == cargo_type,
                    TripStopCargo.batch_id == batch_id,
                    TripStopCargo.order_id == order_id,
                )
            ).scalar_one_or_none()
            if existing_cargo is None:
                session.add(
                    TripStopCargo(
                        trip_stop_id=stop.id,
                        action=action,
                        cargo_type=cargo_type,
                        batch_id=batch_id,
                        order_id=order_id,
                        qty_kg=qty,
                        actual_qty_kg=None,
                    )
                )
    session.flush()

    # 10. 5 baris ai_tool_logs seperti contoh §5.4
    tool_log_specs = [
        (1, "get_pending_cargo", f"4 batch dan 2 pesanan untuk {sim_now.date()}.", 31),
        (2, "list_vehicles", f"{len(vehicles_by_id)} armada tersedia.", 12),
        (3, "plan_route", f"Rute awal gabungan, jarak {total_distance_km} km.", 87),
        (4, "check_constraints", "Kapasitas dan sisa umur saat tiba memenuhi syarat.", 22),
        (5, "compute_cost", f"Total Rp{total_cost:,}, Rp{cost_per_kg:,}/kg.".replace(",", "."), 9),
    ]
    for step, tool_name, summary, duration_ms in tool_log_specs:
        existing_tool = session.execute(
            select(AiToolLog).where(
                AiToolLog.trip_recommendation_id == rec_id,
                AiToolLog.step == step,
                AiToolLog.tool_name == tool_name,
            )
        ).scalar_one_or_none()
        if existing_tool is None:
            session.add(
                AiToolLog(
                    trip_recommendation_id=rec_id,
                    step=step,
                    tool_name=tool_name,
                    summary=summary,
                    status=ToolCallStatus.OK,
                    duration_ms=duration_ms,
                    created_at=sim_now,
                )
            )
    session.commit()

    return {
        "farmers": len(session.execute(select(Farmer)).scalars().all()),
        "delivery_locations": len(session.execute(select(DeliveryLocation)).scalars().all()),
        "buyers": len(session.execute(select(Buyer)).scalars().all()),
        "cold_storages": len(session.execute(select(ColdStorage)).scalars().all()),
        "vehicles": len(session.execute(select(Vehicle)).scalars().all()),
        "trip_recommendations": len(session.execute(select(TripRecommendation)).scalars().all()),
        "batches": len(session.execute(select(Batch)).scalars().all()),
        "orders": len(session.execute(select(Order)).scalars().all()),
        "order_items": len(session.execute(select(OrderItem)).scalars().all()),
        "order_item_allocations": len(session.execute(select(OrderItemAllocation)).scalars().all()),
        "trip_stops": len(session.execute(select(TripStop)).scalars().all()),
        "trip_stop_cargos": len(session.execute(select(TripStopCargo)).scalars().all()),
        "ai_tool_logs": len(session.execute(select(AiToolLog)).scalars().all()),
        "batch_weight_logs": len(session.execute(select(BatchWeightLog)).scalars().all()),
    }


def main() -> None:
    session_factory = get_session_factory()
    with session_factory() as session:
        counts = seed(session)
    print("Seed selesai:", counts)


if __name__ == "__main__":
    main()
