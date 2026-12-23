import ast
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import to_wita
from app.core.params import load_domain_config, load_domain_params, load_route_matrix
from app.domain.allocation import export_handover_datetime
from app.domain.shelf_life import Phase, hours_between, remaining_after_phases
from app.models import (
    Batch,
    BatchLocation,
    BatchStatus,
    BatchWeightLog,
    ColdStorage,
    DeliveryStatus,
    Order,
    OrderItem,
    OrderItemAllocation,
    OrderType,
    RecommendationCreatedBy,
    RecommendationStatus,
    RoutingDecisionStatus,
    StorageRoute,
    TripRecommendation,
    TripStop,
    TripStopCargo,
)
from app.seed import seed


def _quant(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"))


def test_seed_is_idempotent_across_all_14_tables(db_session: Session) -> None:
    first_counts = seed(db_session)
    second_counts = seed(db_session)

    assert first_counts == second_counts
    assert first_counts == {
        "farmers": 3,
        "delivery_locations": 6,
        "buyers": 3,
        "cold_storages": 1,
        "vehicles": 3,
        "trip_recommendations": 1,
        "batches": 6,
        "orders": 4,
        "order_items": 4,
        "order_item_allocations": 3,
        "trip_stops": 7,
        "trip_stop_cargos": 8,
        "ai_tool_logs": 5,
        "batch_weight_logs": 1,
    }


def test_seed_satisfies_br19_and_cold_storage_physical_capacity(db_session: Session) -> None:
    params = load_domain_params()
    seed(db_session)

    batches = db_session.execute(select(Batch)).scalars().all()
    assert len(batches) == 6
    for batch in batches:
        assert batch.floor_price_per_kg == batch.production_cost_per_kg + batch.farmer_margin_per_kg
        allocs = (
            db_session.execute(
                select(OrderItemAllocation).where(OrderItemAllocation.batch_id == batch.batch_id)
            )
            .scalars()
            .all()
        )
        alloc_sum = sum((_quant(a.qty_kg) for a in allocs), Decimal("0.00"))
        total = (
            _quant(batch.available_kg)
            + alloc_sum
            + _quant(batch.total_shrinkage_kg)
            + _quant(batch.total_offline_sold_kg)
        )
        assert total == _quant(batch.weight_kg), f"BR-19 gagal pada {batch.batch_id}"

    # Kapasitas fisik CS = Σ(available_kg + alokasi pesanan belum SELESAI) di COLD_STORAGE
    cs = db_session.get(ColdStorage, "CS-01")
    assert cs is not None
    expected_yaml = _quant(
        Decimal(str(params["cold_storages"]["items"][0]["capacity_used_kg_initial"]))
    )
    physical = Decimal("0.00")
    for b in batches:
        if b.current_location == BatchLocation.COLD_STORAGE:
            physical += _quant(b.available_kg)
            active_allocs = (
                db_session.execute(
                    select(OrderItemAllocation)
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
            physical += sum((_quant(a.qty_kg) for a in active_allocs), Decimal("0.00"))

    assert _quant(cs.capacity_used_kg) == Decimal("65.00")
    assert physical == Decimal("65.00")
    assert physical == expected_yaml


def test_seed_relative_dates_orders_export_and_weight_log(db_session: Session) -> None:
    params = load_domain_params()
    matrix = load_route_matrix()
    sim_now = to_wita(datetime.fromisoformat(params["simulation"]["initial_simulated_now"]))
    date_tag = sim_now.strftime("%Y%m%d")

    seed(db_session)

    # Batch tanggal relatif & status khusus
    b1 = db_session.get(Batch, "BATCH-BDG-001")
    b2 = db_session.get(Batch, "BATCH-BDG-002")
    b3 = db_session.get(Batch, "BATCH-BDG-003")
    b4 = db_session.get(Batch, "BATCH-BDG-004")
    b5 = db_session.get(Batch, "BATCH-BDG-005")
    b6 = db_session.get(Batch, "BATCH-BDG-006")
    assert all(b is not None for b in (b1, b2, b3, b4, b5, b6))

    assert to_wita(b1.intake_time) == sim_now - timedelta(days=4)  # type: ignore[union-attr]
    assert to_wita(b5.intake_time) == sim_now - timedelta(days=1)  # type: ignore[union-attr]
    for hub_batch in (b2, b3, b4, b6):
        assert to_wita(hub_batch.intake_time) == sim_now - timedelta(hours=2)  # type: ignore[union-attr]

    # Batch 001..005 DISETUJUI dengan snapshot routing_recommendation; 006 MENUNGGU_KEPUTUSAN
    for b in (b1, b2, b3, b4, b5):
        assert b.routing_decision_status == RoutingDecisionStatus.DISETUJUI  # type: ignore[union-attr]
        assert b.routing_recommendation is not None  # type: ignore[union-attr]
        assert b.routing_recommendation["recommended_route"] == b.storage_route.value  # type: ignore[union-attr]
        assert b.routing_recommendation["analysis_status"] == "SELESAI"  # type: ignore[union-attr]
        assert b.trip_recommendation_id is None  # type: ignore[union-attr]

    assert b6.status == BatchStatus.MENUNGGU_KEPUTUSAN_ALOKASI  # type: ignore[union-attr]
    assert b6.storage_route is None  # type: ignore[union-attr]
    assert b6.routing_decision_status == RoutingDecisionStatus.MENUNGGU_KEPUTUSAN  # type: ignore[union-attr]
    assert b6.routing_recommendation is not None  # type: ignore[union-attr]
    assert len(b6.routing_recommendation["options"]) == 2  # type: ignore[union-attr]

    # Batch EKSPOR tetap menyimpan farmer_price_confirmed_at (Rev. 3)
    assert b4.storage_route == StorageRoute.EKSPOR  # type: ignore[union-attr]
    assert b4.category is None  # type: ignore[union-attr]
    assert b4.flash_sale_schedule is None  # type: ignore[union-attr]
    assert b4.farmer_price_confirmed_at is not None  # type: ignore[union-attr]
    assert b4.export_handover_date == sim_now.date() + timedelta(days=1)  # type: ignore[union-attr]

    # Pemetaan ID pesanan tetap kontrak §7 rev. 4
    o1 = db_session.get(Order, f"ORD-{date_tag}-01")
    o2 = db_session.get(Order, f"ORD-{date_tag}-02")
    o3 = db_session.get(Order, f"ORD-{date_tag}-03")
    o4 = db_session.get(Order, f"ORD-{date_tag}-04")
    assert all(o is not None for o in (o1, o2, o3, o4))

    assert o1.order_type == OrderType.PRE_ORDER  # type: ignore[union-attr]
    assert o1.delivery_status == DeliveryStatus.MENUNGGU_NEGOSIASI  # type: ignore[union-attr]
    assert o1.delivery_date is None  # type: ignore[union-attr]
    assert o1.whatsapp_draft_message is not None  # type: ignore[union-attr]
    assert o1.trip_recommendation_id is None  # type: ignore[union-attr]

    assert o2.delivery_date == sim_now.date()  # type: ignore[union-attr]
    assert o2.trip_recommendation_id is None  # type: ignore[union-attr]
    assert o3.delivery_date == sim_now.date()  # type: ignore[union-attr]
    assert o3.trip_recommendation_id is None  # type: ignore[union-attr]
    assert to_wita(o3.created_at) >= to_wita(b1.intake_time)  # type: ignore[union-attr]

    assert o4.delivery_status == DeliveryStatus.SELESAI  # type: ignore[union-attr]
    assert o4.delivery_leg is None  # type: ignore[union-attr]
    assert o4.trip_recommendation_id is None  # type: ignore[union-attr]
    assert o4.arrived_at is not None and o4.received_at is not None  # type: ignore[union-attr]
    assert to_wita(o4.created_at) >= to_wita(b1.intake_time)  # type: ignore[union-attr]

    # Weight log 1 baris terpasang ke -04 tanpa trip_stop_id/trip_stop_cargo_id
    logs = db_session.execute(select(BatchWeightLog)).scalars().all()
    assert len(logs) == 1
    log = logs[0]
    assert log.order_id == o4.order_id  # type: ignore[union-attr]
    assert log.trip_stop_id is None
    assert log.trip_stop_cargo_id is None
    assert _quant(log.expected_kg) == Decimal("10.00")
    assert _quant(log.actual_kg) == Decimal("9.50")
    assert _quant(log.shrinkage_kg) == Decimal("0.50")

    # REC-AI-101: 7 stop, 8 cargo, jarak/biaya cocok hasil YAML
    rec = db_session.get(TripRecommendation, "REC-AI-101")
    assert rec is not None
    assert rec.created_by == RecommendationCreatedBy.SISTEM
    assert rec.status == RecommendationStatus.MENUNGGU_PERSETUJUAN
    assert rec.trip_date == sim_now.date()
    assert to_wita(rec.departure_time) == sim_now + timedelta(hours=1)
    stops = (
        db_session.execute(
            select(TripStop).where(TripStop.trip_recommendation_id == rec.recommendation_id)
        )
        .scalars()
        .all()
    )
    cargos = db_session.execute(select(TripStopCargo)).scalars().all()
    assert len(stops) == 7
    assert len(cargos) == 8

    # Verifikasi biaya dan jarak dihitung dari YAML
    veh_02 = next(v for v in params["vehicles"]["items"] if v["vehicle_id"] == "VEH-02")
    lookup = matrix["route_lookup"]
    ordered_locs = [s.location_id for s in sorted(stops, key=lambda x: x.stop_no)]
    expected_dist = sum(
        lookup[(ordered_locs[i], ordered_locs[i + 1])]["distance_km"]
        for i in range(len(ordered_locs) - 1)
    )
    expected_cost = veh_02["base_fee"] + veh_02["per_km_fee"] * expected_dist
    assert rec.total_distance_km == expected_dist
    assert rec.total_cost == expected_cost


def test_seed_has_no_hardcoded_domain_parameters() -> None:
    """AST: parameter domain YAML (harga, margin, biaya, tarif, jarak) tidak tertanam di seed.py."""
    params = load_domain_params()
    matrix = load_route_matrix()

    large_domain_literals: set[int | float] = {142, 505000, 5739}
    for grade_vals in params["pricing"]["normal_price_per_kg"].values():
        large_domain_literals.add(int(grade_vals["value"]))
    for grade_vals in params["pricing"]["export_price_per_kg"].values():
        large_domain_literals.add(int(grade_vals["value"]))
    for ref in params["pricing"]["farmer_price_reference"].values():
        large_domain_literals.add(int(ref["production_cost_per_kg"]))
        large_domain_literals.add(int(ref["farmer_margin_per_kg"]))
    large_domain_literals.add(
        int(params["pricing"]["upper_bound_formula"]["c_logistik_per_kg"]["value"])
    )
    for v in params["vehicles"]["items"]:
        large_domain_literals.add(int(v["base_fee"]))
        large_domain_literals.add(int(v["per_km_fee"]))
    for cs in params["cold_storages"]["items"]:
        large_domain_literals.add(int(cs["capacity_total_kg"]))

    domain_keys = {
        "production_cost_per_kg",
        "farmer_margin_per_kg",
        "floor_price_per_kg",
        "normal_price_per_kg",
        "recommended_price_per_kg",
        "estimated_logistics_and_storage_cost_per_kg",
        "base_fee",
        "per_km_fee",
        "capacity_kg",
        "capacity_total_kg",
        "capacity_used_kg",
        "total_distance_km",
        "total_cost",
        "cost_per_kg",
    }
    _ = matrix  # memastikan route_matrix.yaml ikut terbaca dalam tes

    seed_path = Path(__file__).resolve().parents[2] / "app" / "seed.py"
    tree = ast.parse(seed_path.read_text(encoding="utf-8"))
    found: list[str] = []
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Constant)
            and isinstance(node.value, (int, float))
            and not isinstance(node.value, bool)
            and node.value in large_domain_literals
        ):
            found.append(f"literal={node.value}")
        if (
            isinstance(node, ast.keyword)
            and node.arg in domain_keys
            and isinstance(node.value, ast.Constant)
            and isinstance(node.value.value, (int, float))
        ):
            found.append(f"{node.arg}={node.value.value}")
        if isinstance(node, ast.Dict):
            for k, v in zip(node.keys, node.values, strict=True):
                if (
                    isinstance(k, ast.Constant)
                    and k.value in domain_keys
                    and isinstance(v, ast.Constant)
                    and isinstance(v.value, (int, float))
                ):
                    found.append(f"{k.value}={v.value}")

    assert found == [], f"Angka domain YAML ditemukan tertanam di seed.py: {sorted(set(found))}"


def test_seed_shelf_life_comes_from_domain_formula(db_session: Session) -> None:
    """Sisa umur seed dihitung rumus Q10 (BR-06), bukan angka contoh."""
    cfg = load_domain_config().shelf_life
    ambient = load_domain_params()["bmkg_fallback"]["temperature_c"]["value"]
    sim_now = to_wita(
        datetime.fromisoformat(load_domain_params()["simulation"]["initial_simulated_now"])
    )
    seed(db_session)

    hub = db_session.get(Batch, "BATCH-BDG-002")
    expected = remaining_after_phases(hub.maturity_level, [Phase(2.0, ambient)], cfg)
    assert hub.remaining_shelf_life_hours == pytest.approx(expected)

    stored = db_session.get(Batch, "BATCH-BDG-001")
    hours = hours_between(stored.intake_time, sim_now)
    cs = db_session.get(ColdStorage, "CS-01")
    expected = remaining_after_phases(
        stored.maturity_level,
        [Phase(3.5, ambient), Phase(hours - 3.5, cs.current_temp_c)],
        cfg,
    )
    assert stored.remaining_shelf_life_hours == pytest.approx(expected)


def test_seed_export_batch_still_feasible_at_handover(db_session: Session) -> None:
    """BATCH-BDG-004 digeser ke H+1: sisa umur saat serah tetap >= batas minimum."""
    cfg = load_domain_config()
    seed(db_session)
    batch = db_session.get(Batch, "BATCH-BDG-004")
    handover = export_handover_datetime(batch.export_handover_date, cfg.planning)
    hours = hours_between(batch.intake_time, handover)
    ambient = batch.phase_1_ambient_temp_c
    remaining = remaining_after_phases(
        batch.maturity_level, [Phase(hours, ambient)], cfg.shelf_life
    )
    assert remaining >= cfg.shelf_life.min_remaining_on_arrival_hours
