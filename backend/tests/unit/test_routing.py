"""Tes perencana rute murni (BR-11, BR-12, BR-13, BR-14, BR-25)."""

from datetime import datetime, time, timedelta
from decimal import Decimal

from app.core.clock import WITA_TZ
from app.domain import routing
from app.models.enums import CargoAction, CargoType, LocationType, TripLeg

NOW = datetime(2026, 12, 19, 12, 0, tzinfo=WITA_TZ)
POS = {"HUB": 0, "CS": 30, "EXP": 60, "B1": 50, "B2": 5}
TYPES = {
    "HUB": LocationType.HUB,
    "CS": LocationType.COLD_STORAGE,
    "EXP": LocationType.ARMADA_EKSPOR,
    "B1": LocationType.PEMBELI,
    "B2": LocationType.PEMBELI,
}


def travel(a: str, b: str) -> tuple[int, int]:
    km = abs(POS[a] - POS[b])
    return km, km * 2


def context(**overrides) -> routing.Context:
    values = dict(
        now=NOW,
        earliest_departure=NOW + timedelta(hours=1),
        hub="HUB",
        cold_storage="CS",
        export="EXP",
        location_types=TYPES,
        travel=travel,
        dwell_minutes=15,
        max_stops=6,
        ambient_rate=2.0,
        cold_rate=1.0,
        min_arrival_hours=24.0,
    )
    values.setdefault("day_start", time(5, 0))
    return routing.Context(**{**values, **overrides})


def lot(batch: str, qty: str, remaining: float = 500.0) -> routing.Lot:
    return routing.Lot(batch, Decimal(qty), remaining)


def cs_job(batch="BATCH-1", qty="25", hours=6) -> routing.Job:
    return routing.Job(
        batch, routing.TO_COLD_STORAGE, NOW + timedelta(hours=hours), (lot(batch, qty),), ()
    )


def order(
    order_id="ORD-1", location="B1", hub=(), cold=(), hours=24, remaining=500.0
) -> routing.Job:
    return routing.Job(
        order_id,
        routing.ORDER,
        NOW + timedelta(hours=hours),
        tuple(lot(f"H-{order_id}", q, remaining) for q in hub),
        tuple(lot(f"C-{order_id}", q, remaining) for q in cold),
        location,
    )


SMALL = routing.VehicleSpec("V1", Decimal("80"), 100000, 2000)
BIG = routing.VehicleSpec("V2", Decimal("150"), 150000, 2500)


def cargos(plan: routing.Plan, location: str) -> list[tuple]:
    return [
        (c.action, c.cargo_type, c.order_id, c.qty_kg)
        for s in plan.stops
        if s.location_id == location
        for c in s.cargos
    ]


def test_mulai_dan_selesai_di_hub_biaya_br14() -> None:
    plan = routing.plan_trip([cs_job()], [BIG], context())
    assert [s.location_id for s in plan.stops] == ["HUB", "CS", "HUB"]
    assert plan.total_distance_km == 60
    assert plan.total_cost == 150000 + 2500 * 60
    assert plan.cost_per_kg == 12000
    assert plan.stops[1].eta == plan.departure_time + timedelta(minutes=60)
    assert plan.return_time == plan.stops[1].eta + timedelta(minutes=15 + 60)


def test_armada_termurah_yang_muat() -> None:
    assert routing.plan_trip([cs_job(qty="25")], [BIG, SMALL], context()).vehicle_id == "V1"
    assert routing.plan_trip([cs_job(qty="90")], [BIG, SMALL], context()).vehicle_id == "V2"


def test_tidak_muat_masuk_unassigned_tanpa_menggagalkan() -> None:
    plan = routing.plan_trip([cs_job("A", "100", 2), cs_job("B", "100", 9)], [BIG], context())
    assert plan.peak_load_kg == Decimal("100")
    assert [(u.item_type, u.item_id) for u in plan.unassigned] == [("BATCH", "B")]


def test_tidak_ada_yang_muat() -> None:
    plan = routing.plan_trip([cs_job(qty="500")], [BIG], context())
    assert plan.stops == () and len(plan.unassigned) == 1


def test_pesanan_campuran_satu_stop_di_return() -> None:
    plan = routing.plan_trip([order(hub=("5",), cold=("10",))], [BIG], context())
    assert [(s.location_id, s.leg) for s in plan.stops] == [
        ("HUB", TripLeg.OUTBOUND),
        ("CS", TripLeg.RETURN),
        ("B1", TripLeg.RETURN),
        ("HUB", TripLeg.RETURN),
    ]
    assert cargos(plan, "HUB") == [(CargoAction.LOAD, CargoType.KE_PEMBELI, "ORD-1", Decimal("5"))]
    assert len(cargos(plan, "B1")) == 2
    assert plan.peak_load_kg == Decimal("15")
    assert any("campuran" in w for w in plan.warnings)


def test_muat_cold_storage_setelah_bongkar_digabung_satu_stop() -> None:
    plan = routing.plan_trip([cs_job(), order(cold=("10",))], [BIG], context())
    assert [s.location_id for s in plan.stops] == ["HUB", "CS", "B1", "HUB"]
    assert {c.action for c in plan.stops[1].cargos} == {CargoAction.LOAD, CargoAction.UNLOAD}
    assert plan.outbound_percent == 17 and plan.return_percent == 7


def test_berangkat_selambat_mungkin_tapi_tidak_sebelum_batas_awal() -> None:
    late = routing.plan_trip([order(location="B1", hub=("5",), hours=24)], [BIG], context())
    assert late.stops[1].eta == NOW + timedelta(hours=24)
    assert not any("terlambat" in w for w in late.warnings)
    rushed = routing.plan_trip([order(location="B1", hub=("5",), hours=1)], [BIG], context())
    assert rushed.departure_time == NOW + timedelta(hours=1)
    assert any("terlambat" in w for w in rushed.warnings)


def test_sisa_umur_tipis_saat_tiba_diberi_peringatan() -> None:
    plan = routing.plan_trip([order(hub=("5",), remaining=30.0, hours=5)], [BIG], context())
    assert any("sisa umur" in w for w in plan.warnings)


def test_maksimum_titik() -> None:
    jobs = [order("A", "B1", hub=("5",)), order("B", "B2", hub=("5",), hours=30)]
    plan = routing.plan_trip(jobs, [BIG], context(max_stops=1))
    assert [u.item_id for u in plan.unassigned] == ["B"]


def test_penghematan() -> None:
    two = routing.plan_trip([cs_job("A"), cs_job("B")], [BIG], context())
    assert two.savings_percent == 50
    assert routing.plan_trip([cs_job()], [BIG], context()).savings_percent is None


def test_penghematan_kosong_bila_gabungan_lebih_mahal() -> None:
    costly = routing.VehicleSpec("V3", Decimal("150"), 1_000_000, 2500)
    plan = routing.plan_trip([cs_job("A", "50"), cs_job("B", "50")], [SMALL, costly], context())
    assert plan.vehicle_id == "V3"
    assert plan.total_cost > 2 * (100000 + 2000 * 60)
    assert plan.savings_percent is None


def test_tidak_berangkat_sebelum_jam_operasional() -> None:
    start = (NOW + timedelta(days=1)).replace(hour=5, minute=0)
    job = routing.Job("ORD-1", routing.ORDER, start.replace(minute=10), (lot("H", "5"),), (), "B1")
    plan = routing.plan_trip([job], [BIG], context(earliest_departure=start))
    assert plan.departure_time == start
    assert any("terlambat" in w for w in plan.warnings)


def test_dwell_terakumulasi_di_setiap_stop() -> None:
    jobs = [order("A", "B1", hub=("5",)), order("B", "B2", hub=("5",), hours=30)]
    plan = routing.plan_trip(jobs, [BIG], context())
    stops = plan.stops
    assert len(stops) == 4
    assert stops[1].eta - stops[0].eta == timedelta(minutes=travel("HUB", stops[1].location_id)[1])
    for before, after in zip(stops[1:-1], stops[2:], strict=True):
        minutes = travel(before.location_id, after.location_id)[1]
        assert after.eta - before.eta == timedelta(minutes=15 + minutes)
    assert plan.return_time == stops[-1].eta


def test_jam_ideal_dini_hari_diganti_berangkat_secepatnya() -> None:
    evening = NOW.replace(hour=20, minute=0)
    ctx = context(now=evening, earliest_departure=evening)

    def departs(due_hour: int) -> routing.Plan:
        due = (evening + timedelta(days=1)).replace(hour=due_hour)
        job = routing.Job("ORD-1", routing.ORDER, due, (lot("H", "5"),), (), "B1")
        return routing.plan_trip([job], [BIG], ctx)

    # Ideal 02:xx berada sebelum day_start (05:00): berangkat malam ini, bukan dini hari.
    assert departs(3).departure_time == evening
    # Ideal sesudah day_start: tetap berangkat selambat mungkin.
    assert departs(9).departure_time > evening + timedelta(hours=8)


# --- S8: armada bertermal, jam berangkat tetap, urutan berikutnya ----------

THERMAL = routing.VehicleSpec("V3", Decimal("150"), 150000, 2500, has_thermal_box=True)


def test_armada_bertermal_didahulukan_walau_lebih_mahal() -> None:
    plan = routing.plan_trip([cs_job()], [SMALL, THERMAL], context())
    assert plan.vehicle_id == "V3"
    assert not any("box termal" in w for w in plan.warnings)


def test_tanpa_box_termal_diberi_peringatan() -> None:
    plan = routing.plan_trip([cs_job()], [SMALL], context())
    assert any("box termal" in w for w in plan.warnings)


def test_jam_berangkat_tetap() -> None:
    at = NOW + timedelta(hours=3)
    plan = routing.plan_trip([cs_job()], [BIG], context(), departure_at=at)
    assert plan.departure_time == at and plan.stops[1].eta == at + timedelta(minutes=60)


def test_urutan_terbaik_berikutnya() -> None:
    jobs = [order("ORD-1", "B1", hub=("5",)), order("ORD-2", "B2", hub=("5",))]
    best = routing.plan_trip(jobs, [BIG], context())
    ids = [s.location_id for s in best.stops[1:-1]]
    second = routing.plan_trip(jobs, [BIG], context(), after_sequence=ids)
    assert [s.location_id for s in second.stops[1:-1]] == list(reversed(ids))
    last = routing.plan_trip(
        jobs, [BIG], context(), after_sequence=[s.location_id for s in second.stops[1:-1]]
    )
    assert last.stops == ()
