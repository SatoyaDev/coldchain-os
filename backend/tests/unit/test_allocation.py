"""Tes rekomendasi alokasi BR-24/BR-26 dan batas angkut (pickup_deadline) BR-25."""

import dataclasses
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from types import MappingProxyType
from typing import Any

import pytest

from app.core.clock import WITA_TZ
from app.domain.allocation import (
    AllocationInput,
    RouteOption,
    classify_risk,
    default_export_handover_date,
    enforce_llm_choice,
    export_blockers,
    is_export_feasible,
    pickup_deadline_to_buyer,
    pickup_deadline_to_cold_storage,
    pickup_deadline_to_export,
    recommend_routing,
    score_route,
    tie_candidates,
)
from app.domain.config import DomainConfig, RouteRisk
from app.domain.pricing import build_flash_sale_schedule
from app.models.enums import Grade, MaturityLevel, ProductCategory, StorageRoute

T0 = datetime(2026, 12, 19, 12, 0, tzinfo=WITA_TZ)  # intake = jam simulasi awal
HUB_RATE = 2.5**1.95  # laju Q10 pada 21,5 °C


def make_input(
    cfg: DomainConfig,
    maturity: MaturityLevel,
    *,
    now: datetime = T0,
    floor: int = 35000,
    final: int = 55000,
    **overrides: Any,
) -> AllocationInput:
    fields: dict[str, Any] = {
        "grade": Grade.A,
        "maturity_level": maturity,
        "intake_time": T0,
        "now": now,
        "weight_kg": Decimal("40"),
        "floor_price_per_kg": floor,
        "final_price_per_kg": final,
        "flash_sale_schedule": build_flash_sale_schedule(
            final, floor, cfg.pricing.flash_sale_tiers
        ),
        "ambient_temp_c": 21.5,
        "cold_storage_temp_c": 2.0,
        "transit_minutes_to_cold_storage": 55,
        "transit_minutes_to_export": 105,
        "cold_storage_free_kg": Decimal("135"),
    }
    fields.update(overrides)
    return AllocationInput(**fields)


def option(rec: Any, route: StorageRoute) -> RouteOption:
    return next(o for o in rec.options if o.route == route)


# --- CUKUP_MATANG: BR-26, LANGSUNG_JUAL tidak layak ----------------------------------------


def test_cukup_matang_prefers_cold_storage(cfg: DomainConfig) -> None:
    rec = recommend_routing(make_input(cfg, MaturityLevel.CUKUP_MATANG), cfg)

    assert rec.allowed_routes == (StorageRoute.COLD_STORAGE, StorageRoute.LANGSUNG_JUAL)
    assert rec.recommended_route == StorageRoute.COLD_STORAGE

    direct = option(rec, StorageRoute.LANGSUNG_JUAL)
    assert direct.feasible is False
    assert direct.projected_remaining_hours_at_sale == pytest.approx(-70.57, abs=0.01)
    assert direct.estimated_net_margin_per_kg is None
    assert direct.score is None
    assert direct.risk == RouteRisk.TINGGI
    assert direct.blockers == ("Sisa umur di suhu hub tidak memenuhi lead time Premium (H+2).",)

    cold = option(rec, StorageRoute.COLD_STORAGE)
    assert cold.feasible is True
    assert cold.projected_remaining_hours_at_sale == pytest.approx(163.44, abs=0.01)
    assert cold.risk == RouteRisk.RENDAH
    # 55.000 - floor 35.000 - (logistik 5.000 + simpan 2 hari x 2.000)
    assert cold.estimated_net_margin_per_kg == 11000
    assert cold.score == Decimal("11000")
    assert cold.blockers == ()
    assert "Kapasitas cold storage tersisa 135 kg." in cold.notes


# --- SANGAT_MATANG: dua rute layak, skor sama -> kandidat LLM ------------------------------


def test_sangat_matang_both_routes_feasible_and_tied(cfg: DomainConfig) -> None:
    rec = recommend_routing(make_input(cfg, MaturityLevel.SANGAT_MATANG), cfg)

    direct = option(rec, StorageRoute.LANGSUNG_JUAL)
    cold = option(rec, StorageRoute.COLD_STORAGE)
    assert direct.feasible and cold.feasible
    assert direct.projected_remaining_hours_at_sale == pytest.approx(72.0)
    assert cold.projected_remaining_hours_at_sale == pytest.approx(72.0 - 55 / 60 * HUB_RATE)
    # Sisa 72 jam (<= 96) = FLASH_SALE, tier 96 jam: 44.000. 44.000 - 35.000 - 5.000 = 4.000.
    assert direct.estimated_net_margin_per_kg == 4000
    assert cold.estimated_net_margin_per_kg == 4000  # lead time 0 hari: tidak ada biaya simpan
    assert direct.risk == RouteRisk.SEDANG  # 72 jam: >= 48 dan < 96
    assert direct.score == Decimal("3200")  # 4.000 x 0,8
    assert rec.recommended_route == StorageRoute.LANGSUNG_JUAL  # seri: urutan allowed_routes
    assert rec.tie_candidates == (StorageRoute.LANGSUNG_JUAL, StorageRoute.COLD_STORAGE)


# --- SIAP_EKSPOR ---------------------------------------------------------------------------


def test_siap_ekspor_options_and_values(cfg: DomainConfig) -> None:
    rec = recommend_routing(make_input(cfg, MaturityLevel.SIAP_EKSPOR), cfg)

    assert rec.allowed_routes == (StorageRoute.EKSPOR, StorageRoute.COLD_STORAGE)
    export = option(rec, StorageRoute.EKSPOR)
    assert export.feasible is True
    # Serah H+1 10:00 = 22 jam sejak intake 12:00, seluruhnya di suhu ruang.
    assert export.projected_remaining_hours_at_sale == pytest.approx(240.0 - 22 * HUB_RATE)
    assert export.estimated_net_margin_per_kg == 8000  # 48.000 - 35.000 - 5.000
    assert export.risk == RouteRisk.RENDAH

    cold = option(rec, StorageRoute.COLD_STORAGE)
    assert cold.estimated_net_margin_per_kg == 11000
    assert rec.recommended_route == StorageRoute.COLD_STORAGE
    assert rec.tie_candidates == (StorageRoute.COLD_STORAGE,)  # 8.000 < 11.000 x 0,95


def test_routes_outside_allowed_list_are_not_offered(cfg: DomainConfig) -> None:
    rec = recommend_routing(make_input(cfg, MaturityLevel.CUKUP_MATANG), cfg)
    assert {o.route for o in rec.options} == {StorageRoute.COLD_STORAGE, StorageRoute.LANGSUNG_JUAL}


# --- pagar: rute tidak layak tidak pernah terpilih -----------------------------------------


def test_wide_tie_margin_includes_other_feasible_route_but_never_infeasible(
    cfg: DomainConfig,
) -> None:
    wide = dataclasses.replace(
        cfg, allocation=dataclasses.replace(cfg.allocation, tie_margin_percent=Decimal("30"))
    )
    rec = recommend_routing(make_input(wide, MaturityLevel.SIAP_EKSPOR), wide)
    assert set(rec.tie_candidates) == {StorageRoute.COLD_STORAGE, StorageRoute.EKSPOR}

    huge = dataclasses.replace(
        cfg, allocation=dataclasses.replace(cfg.allocation, tie_margin_percent=Decimal("1000"))
    )
    rec2 = recommend_routing(make_input(huge, MaturityLevel.CUKUP_MATANG), huge)
    assert StorageRoute.LANGSUNG_JUAL not in rec2.tie_candidates
    assert enforce_llm_choice(rec2, StorageRoute.LANGSUNG_JUAL) == StorageRoute.COLD_STORAGE


def test_enforce_llm_choice_accepts_only_tie_candidates(cfg: DomainConfig) -> None:
    rec = recommend_routing(make_input(cfg, MaturityLevel.SANGAT_MATANG), cfg)
    assert enforce_llm_choice(rec, StorageRoute.COLD_STORAGE) == StorageRoute.COLD_STORAGE

    rec_ekspor = recommend_routing(make_input(cfg, MaturityLevel.SIAP_EKSPOR), cfg)
    # EKSPOR layak tetapi skornya di luar rentang tie: pilihan LLM ditolak.
    assert enforce_llm_choice(rec_ekspor, StorageRoute.EKSPOR) == StorageRoute.COLD_STORAGE
    assert enforce_llm_choice(rec_ekspor, None) == StorageRoute.COLD_STORAGE


def test_no_feasible_route_gives_no_recommendation(cfg: DomainConfig) -> None:
    aged = T0 + timedelta(hours=12)  # 72 jam basis habis ~12 jam di suhu ruang
    rec = recommend_routing(make_input(cfg, MaturityLevel.SANGAT_MATANG, now=aged), cfg)
    assert all(not o.feasible for o in rec.options)
    assert rec.recommended_route is None
    assert rec.tie_candidates == ()
    assert enforce_llm_choice(rec, StorageRoute.COLD_STORAGE) is None


def test_export_handover_in_the_past_is_a_blocker(cfg: DomainConfig) -> None:
    same_day = dataclasses.replace(
        cfg, planning=dataclasses.replace(cfg.planning, export_default_handover_days=0)
    )
    rec = recommend_routing(make_input(same_day, MaturityLevel.SIAP_EKSPOR), same_day)
    export = option(rec, StorageRoute.EKSPOR)
    assert export.feasible is False
    assert export.blockers == ("Waktu serah ke armada ekspor tidak dapat dipenuhi.",)


def test_explicit_export_handover_date_is_used(cfg: DomainConfig) -> None:
    far = make_input(cfg, MaturityLevel.SIAP_EKSPOR, export_handover_date=date(2026, 12, 23))
    export = option(recommend_routing(far, cfg), StorageRoute.EKSPOR)
    # 23 Des 10:00 = 94 jam sejak intake: 240 - 94 x 5,97 < 0 (tidak layak).
    assert export.feasible is False
    assert export.projected_remaining_hours_at_sale == pytest.approx(240.0 - 94 * HUB_RATE)


def test_cold_storage_capacity_notes(cfg: DomainConfig) -> None:
    over = make_input(
        cfg,
        MaturityLevel.CUKUP_MATANG,
        weight_kg=Decimal("150"),
        cold_storage_free_kg=Decimal("100.50"),
    )
    cold = option(recommend_routing(over, cfg), StorageRoute.COLD_STORAGE)
    assert cold.feasible is True  # BR: kapasitas hanya catatan, bukan penghalang
    assert "Kapasitas cold storage tersisa 100.5 kg." in cold.notes
    assert "Berat setoran melebihi sisa kapasitas cold storage." in cold.notes

    unknown = make_input(cfg, MaturityLevel.CUKUP_MATANG, cold_storage_free_kg=None)
    cold2 = option(recommend_routing(unknown, cfg), StorageRoute.COLD_STORAGE)
    assert cold2.notes == ()


# --- farmer_margin_per_kg: hanya menggeser floor -------------------------------------------


def test_changing_farmer_margin_shifts_floor_without_changing_route_gaps(
    cfg: DomainConfig,
) -> None:
    """Margin petani ditentukan petani; sistem memperlakukan floor sebagai biaya tetap."""
    low = recommend_routing(make_input(cfg, MaturityLevel.SIAP_EKSPOR, floor=35000), cfg)
    high = recommend_routing(make_input(cfg, MaturityLevel.SIAP_EKSPOR, floor=37000), cfg)

    for route in (StorageRoute.EKSPOR, StorageRoute.COLD_STORAGE):
        before = option(low, route).estimated_net_margin_per_kg
        after = option(high, route).estimated_net_margin_per_kg
        assert before is not None and after is not None
        assert before - after == 2000  # floor naik 2.000 -> margin kas kelompok turun 2.000

    gap_low = (
        option(low, StorageRoute.COLD_STORAGE).estimated_net_margin_per_kg
        - option(low, StorageRoute.EKSPOR).estimated_net_margin_per_kg
    )
    gap_high = (
        option(high, StorageRoute.COLD_STORAGE).estimated_net_margin_per_kg
        - option(high, StorageRoute.EKSPOR).estimated_net_margin_per_kg
    )
    assert gap_low == gap_high == 3000
    assert low.recommended_route == high.recommended_route


# --- risiko & skor ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("hours", "expected"),
    [
        (96.0, RouteRisk.RENDAH),
        (95.99, RouteRisk.SEDANG),
        (48.0, RouteRisk.SEDANG),
        (47.99, RouteRisk.TINGGI),
        (-70.6, RouteRisk.TINGGI),
    ],
)
def test_classify_risk_boundaries(cfg: DomainConfig, hours: float, expected: RouteRisk) -> None:
    assert classify_risk(hours, cfg.allocation) == expected


def test_score_applies_risk_multiplier_only_to_positive_margin(cfg: DomainConfig) -> None:
    al = cfg.allocation
    assert score_route(4000, RouteRisk.SEDANG, al) == Decimal("3200")
    assert score_route(4000, RouteRisk.RENDAH, al) == Decimal("4000")
    assert score_route(4000, RouteRisk.TINGGI, al) == Decimal("2000")
    # Margin negatif tidak boleh "membaik" karena dikalikan 0,5.
    assert score_route(-1000, RouteRisk.TINGGI, al) == Decimal("-1000")
    assert score_route(0, RouteRisk.TINGGI, al) == Decimal("0")


def _opt(route: StorageRoute, score: str, feasible: bool = True) -> RouteOption:
    return RouteOption(
        route=route,
        feasible=feasible,
        projected_remaining_hours_at_sale=100.0,
        estimated_net_margin_per_kg=int(Decimal(score)) if feasible else None,
        risk=RouteRisk.RENDAH,
        blockers=(),
        notes=(),
        score=Decimal(score) if feasible else None,
    )


def test_tie_candidates_positive_scores(cfg: DomainConfig) -> None:
    options = (
        _opt(StorageRoute.EKSPOR, "1000"),
        _opt(StorageRoute.COLD_STORAGE, "960"),  # >= 1000 x 0,95 = 950
        _opt(StorageRoute.LANGSUNG_JUAL, "940"),  # di luar rentang
    )
    assert tie_candidates(options, cfg.allocation) == (
        StorageRoute.EKSPOR,
        StorageRoute.COLD_STORAGE,
    )


def test_tie_candidates_when_best_score_not_positive_only_exact_matches(
    cfg: DomainConfig,
) -> None:
    options = (
        _opt(StorageRoute.EKSPOR, "-500"),
        _opt(StorageRoute.COLD_STORAGE, "-500"),
        _opt(StorageRoute.LANGSUNG_JUAL, "-510"),
    )
    assert tie_candidates(options, cfg.allocation) == (
        StorageRoute.EKSPOR,
        StorageRoute.COLD_STORAGE,
    )


def test_tie_candidates_skip_infeasible_options(cfg: DomainConfig) -> None:
    options = (
        _opt(StorageRoute.EKSPOR, "0", feasible=False),
        _opt(StorageRoute.COLD_STORAGE, "10"),
    )
    assert tie_candidates(options, cfg.allocation) == (StorageRoute.COLD_STORAGE,)
    assert tie_candidates((), cfg.allocation) == ()


# --- pickup_deadline BR-25 ----------------------------------------------------------------


def test_pickup_deadline_to_buyer(cfg: DomainConfig) -> None:
    got = pickup_deadline_to_buyer(date(2026, 12, 21), 85, cfg.orders)
    assert got == datetime(2026, 12, 21, 15, 35, tzinfo=WITA_TZ)  # tenggat rute 17:00 - 85 menit


def test_pickup_deadline_to_cold_storage(cfg: DomainConfig) -> None:
    on_time = pickup_deadline_to_cold_storage(T0, T0, cfg.shelf_life)
    assert on_time == T0 + timedelta(hours=6)

    late_now = T0 + timedelta(hours=7)
    assert pickup_deadline_to_cold_storage(T0, late_now, cfg.shelf_life) == late_now  # segera


def test_pickup_deadline_to_export(cfg: DomainConfig) -> None:
    explicit = pickup_deadline_to_export(T0, date(2026, 12, 22), 105, cfg.planning)
    assert explicit == datetime(2026, 12, 22, 8, 15, tzinfo=WITA_TZ)  # 10:00 - 105 menit

    default = pickup_deadline_to_export(T0, None, 105, cfg.planning)  # tanggal intake + 1 hari
    assert default == datetime(2026, 12, 20, 8, 15, tzinfo=WITA_TZ)
    assert default_export_handover_date(T0, cfg.planning) == date(2026, 12, 20)


def test_pickup_deadlines_are_wita_and_safe_for_naive_and_utc_inputs(cfg: DomainConfig) -> None:
    naive = datetime(2026, 12, 19, 12, 0)  # dianggap WITA
    utc = datetime(2026, 12, 19, 4, 0, tzinfo=UTC)  # = 12:00 WITA
    expected = datetime(2026, 12, 19, 18, 0, tzinfo=WITA_TZ)

    from_naive = pickup_deadline_to_cold_storage(naive, naive, cfg.shelf_life)
    from_utc = pickup_deadline_to_cold_storage(utc, utc, cfg.shelf_life)
    assert from_naive == from_utc == expected

    outputs = [
        from_naive,
        from_utc,
        pickup_deadline_to_buyer(date(2026, 12, 21), 85, cfg.orders),
        pickup_deadline_to_export(naive, None, 105, cfg.planning),
        pickup_deadline_to_export(utc, date(2026, 12, 22), 105, cfg.planning),
    ]
    for value in outputs:
        assert value.tzinfo is not None
        assert value.utcoffset() == timedelta(hours=8)
        assert value.isoformat().endswith("+08:00")


def test_pickup_deadline_follows_yaml_parameters(cfg: DomainConfig) -> None:
    short = dataclasses.replace(cfg.shelf_life, max_hours_before_cold_storage=3.0)
    assert pickup_deadline_to_cold_storage(T0, T0, short) == T0 + timedelta(hours=3)


# =============================================================================================
# Pass perbaikan tinjauan Gemini (kompatibel ke belakang)
# =============================================================================================

MSG_PICKUP = "Waktu serah ke armada ekspor tidak dapat dipenuhi."
MSG_LOW_REMAINING = "Sisa umur saat serah ke armada ekspor di bawah batas minimum."
HANDOVER = T0 + timedelta(hours=22)  # serah default: H+1 pukul 10:00
MATURITY = MaturityLevel


def with_lead_days(cfg: DomainConfig, premium: int, flash: int = 0) -> DomainConfig:
    """Salinan config dengan lead time per kategori diganti (untuk menguji batas hari simpan)."""
    lead = MappingProxyType({ProductCategory.PREMIUM: premium, ProductCategory.FLASH_SALE: flash})
    return dataclasses.replace(cfg, orders=dataclasses.replace(cfg.orders, min_lead_time_days=lead))


# --- current_remaining_hours (6a) ----------------------------------------------------------


def test_current_remaining_none_equals_equivalent_explicit_value(cfg: DomainConfig) -> None:
    """Tanpa nilai eksplisit, perilaku lama dipertahankan (suhu konstan sejak intake)."""
    now = T0 + timedelta(hours=10)
    explicit = 216.0 - 10 * HUB_RATE
    legacy = recommend_routing(make_input(cfg, MATURITY.CUKUP_MATANG, now=now), cfg)
    given = recommend_routing(
        make_input(cfg, MATURITY.CUKUP_MATANG, now=now, current_remaining_hours=explicit), cfg
    )
    for old, new in zip(legacy.options, given.options, strict=True):
        assert old.route == new.route
        assert old.feasible == new.feasible
        assert old.projected_remaining_hours_at_sale == pytest.approx(
            new.projected_remaining_hours_at_sale
        )
        assert old.estimated_net_margin_per_kg == new.estimated_net_margin_per_kg
    assert legacy.recommended_route == given.recommended_route


@pytest.mark.parametrize("ambient", [30.0, 10.0])
def test_current_remaining_projects_from_given_value_at_new_temperature(
    cfg: DomainConfig, ambient: float
) -> None:
    """Suhu naik/turun setelah waktu maju: proyeksi memakai sisa saat ini, bukan basis."""
    now = T0 + timedelta(hours=10)
    rate = 2.5 ** ((ambient - 2.0) / 10.0)
    rec = recommend_routing(
        make_input(
            cfg,
            MATURITY.CUKUP_MATANG,
            now=now,
            ambient_temp_c=ambient,
            current_remaining_hours=150.0,
        ),
        cfg,
    )
    # Kategori PREMIUM (150 > 96) -> target jual = intake + 48 jam = 38 jam lagi dari now.
    direct = option(rec, StorageRoute.LANGSUNG_JUAL)
    assert direct.projected_remaining_hours_at_sale == pytest.approx(150.0 - 38.0 * rate)
    cold = option(rec, StorageRoute.COLD_STORAGE)
    stored_hours = 48.0 - 10.0 - 55 / 60  # di cold storage (laju 1) sampai target jual
    assert cold.projected_remaining_hours_at_sale == pytest.approx(
        150.0 - (55 / 60) * rate - stored_hours
    )


def test_current_remaining_is_used_for_export_projection(cfg: DomainConfig) -> None:
    now = T0 + timedelta(hours=10)
    rate = 2.5 ** ((30.0 - 2.0) / 10.0)
    rec = recommend_routing(
        make_input(
            cfg,
            MATURITY.SIAP_EKSPOR,
            now=now,
            ambient_temp_c=30.0,
            current_remaining_hours=200.0,
        ),
        cfg,
    )
    export = option(rec, StorageRoute.EKSPOR)
    assert export.projected_remaining_hours_at_sale == pytest.approx(200.0 - 12.0 * rate)


def test_past_handover_is_projected_as_current_remaining_not_more_than_base(
    cfg: DomainConfig,
) -> None:
    """Kasus disengaja: serah yang sudah lewat tidak boleh menghasilkan sisa > basis."""
    same_day = dataclasses.replace(
        cfg, planning=dataclasses.replace(cfg.planning, export_default_handover_days=0)
    )
    fresh = recommend_routing(make_input(same_day, MATURITY.SIAP_EKSPOR), same_day)
    export = option(fresh, StorageRoute.EKSPOR)
    assert export.projected_remaining_hours_at_sale == pytest.approx(240.0)  # dulu 251,9
    assert export.projected_remaining_hours_at_sale <= 240.0
    assert export.blockers == (MSG_PICKUP,)

    aged = recommend_routing(
        make_input(same_day, MATURITY.SIAP_EKSPOR, now=T0 + timedelta(hours=3)), same_day
    )
    export_aged = option(aged, StorageRoute.EKSPOR)
    assert export_aged.projected_remaining_hours_at_sale == pytest.approx(240.0 - 3 * HUB_RATE)
    assert export_aged.blockers == (MSG_PICKUP,)


# --- export_blockers / is_export_feasible (6b) ---------------------------------------------


def test_export_blockers_clear_case(cfg: DomainConfig) -> None:
    assert export_blockers(108.0, T0, HANDOVER, 105, cfg.shelf_life) == []
    assert is_export_feasible(108.0, T0, HANDOVER, 105, cfg.shelf_life) is True


def test_export_blockers_pickup_already_past(cfg: DomainConfig) -> None:
    now = T0 + timedelta(hours=21)  # pickup = 22 jam - 105 menit = 20,25 jam
    assert export_blockers(108.0, now, HANDOVER, 105, cfg.shelf_life) == [MSG_PICKUP]
    assert is_export_feasible(108.0, now, HANDOVER, 105, cfg.shelf_life) is False


def test_export_blockers_low_remaining(cfg: DomainConfig) -> None:
    assert export_blockers(23.99, T0, HANDOVER, 105, cfg.shelf_life) == [MSG_LOW_REMAINING]
    assert is_export_feasible(23.99, T0, HANDOVER, 105, cfg.shelf_life) is False


def test_export_blockers_both_in_contract_order(cfg: DomainConfig) -> None:
    now = T0 + timedelta(hours=21)
    got = export_blockers(10.0, now, HANDOVER, 105, cfg.shelf_life)
    assert got == [MSG_PICKUP, MSG_LOW_REMAINING]  # pesan pertama yang tampil ke pengguna


def test_export_blockers_exact_boundaries_are_feasible(cfg: DomainConfig) -> None:
    pickup_exactly_now = HANDOVER - timedelta(minutes=105)
    assert export_blockers(24.0, pickup_exactly_now, HANDOVER, 105, cfg.shelf_life) == []
    late = pickup_exactly_now + timedelta(seconds=1)
    assert export_blockers(24.0, late, HANDOVER, 105, cfg.shelf_life) == [MSG_PICKUP]
    assert export_blockers(23.999999, T0, HANDOVER, 105, cfg.shelf_life) == [MSG_LOW_REMAINING]


def test_export_blockers_do_not_apply_transit_loss(cfg: DomainConfig) -> None:
    """Sisa 24 jam cukup untuk serah ekspor (susut transit 8 jam hanya untuk pembeli)."""
    assert is_export_feasible(24.0, T0, HANDOVER, 105, cfg.shelf_life) is True


def test_export_blockers_accept_naive_now(cfg: DomainConfig) -> None:
    naive_now = datetime(2026, 12, 19, 12, 0)  # dianggap WITA
    assert export_blockers(108.0, naive_now, HANDOVER, 105, cfg.shelf_life) == []


def test_recommend_routing_uses_export_blockers_rules(cfg: DomainConfig) -> None:
    now = T0 + timedelta(hours=47)  # 21 Des 11:00, setelah serah 21 Des 10:00
    inp = make_input(cfg, MATURITY.SIAP_EKSPOR, now=now, export_handover_date=date(2026, 12, 21))
    export = option(recommend_routing(inp, cfg), StorageRoute.EKSPOR)
    assert export.feasible is False
    assert export.blockers == (MSG_PICKUP, MSG_LOW_REMAINING)


def test_export_fails_only_because_remaining_below_minimum(cfg: DomainConfig) -> None:
    inp = make_input(cfg, MATURITY.SIAP_EKSPOR, export_handover_date=date(2026, 12, 21))
    export = option(recommend_routing(inp, cfg), StorageRoute.EKSPOR)
    assert export.feasible is False
    assert export.blockers == (MSG_LOW_REMAINING,)  # waktu serah masih terkejar
    assert export.projected_remaining_hours_at_sale == pytest.approx(240.0 - 46 * HUB_RATE)


# --- SIAP_EKSPOR: bergantung harga final, Grade B, margin negatif --------------------------


def test_siap_ekspor_grade_b_export_margin(cfg: DomainConfig) -> None:
    rec = recommend_routing(
        make_input(cfg, MATURITY.SIAP_EKSPOR, grade=Grade.B, floor=27500, final=29189), cfg
    )
    assert (
        option(rec, StorageRoute.EKSPOR).estimated_net_margin_per_kg == 3500
    )  # 36.000 - 27.500 - 5.000
    # Premium 29.189 - 27.500 - (5.000 + 2 hari x 2.000) = -7.311 (layak tetapi rugi)
    assert option(rec, StorageRoute.COLD_STORAGE).estimated_net_margin_per_kg == -7311
    assert rec.recommended_route == StorageRoute.EKSPOR
    assert rec.tie_candidates == (StorageRoute.EKSPOR,)


@pytest.mark.parametrize(
    ("final", "recommended", "ties"),
    [
        (38010, StorageRoute.EKSPOR, (StorageRoute.EKSPOR,)),
        (52000, StorageRoute.EKSPOR, (StorageRoute.EKSPOR, StorageRoute.COLD_STORAGE)),
        (55000, StorageRoute.COLD_STORAGE, (StorageRoute.COLD_STORAGE,)),
    ],
)
def test_siap_ekspor_grade_a_depends_on_final_price(
    cfg: DomainConfig, final: int, recommended: StorageRoute, ties: tuple[StorageRoute, ...]
) -> None:
    rec = recommend_routing(make_input(cfg, MATURITY.SIAP_EKSPOR, final=final), cfg)
    assert rec.recommended_route == recommended
    assert rec.tie_candidates == ties


def test_all_feasible_routes_negative_margin_picks_least_negative(cfg: DomainConfig) -> None:
    rec = recommend_routing(make_input(cfg, MATURITY.SIAP_EKSPOR, floor=60000, final=65000), cfg)
    assert option(rec, StorageRoute.EKSPOR).estimated_net_margin_per_kg == -17000
    assert option(rec, StorageRoute.COLD_STORAGE).estimated_net_margin_per_kg == -4000
    assert rec.recommended_route == StorageRoute.COLD_STORAGE  # -4.000 > -17.000
    assert rec.tie_candidates == (StorageRoute.COLD_STORAGE,)  # skor terbaik <= 0: hanya persis


# --- batas hari simpan (ceil jam di cold storage / 24) -------------------------------------


@pytest.mark.parametrize(
    ("lead_days", "transit_minutes", "expected_margin"),
    [
        (1, 1440.0, 4000),  # disimpan 0 detik -> 0 hari: 44.000 - 35.000 - 5.000
        (1, 1440.0 - 1 / 60, 2000),  # 1 detik -> 1 hari: biaya 7.000
        (1, 0.0, 13000),  # tepat 24 jam -> 1 hari: premium 55.000 - 35.000 - 7.000
        (2, 1440.0, 2000),  # tepat 24 jam -> 1 hari
        (2, 1440.0 - 1 / 60, 0),  # 24 jam + 1 detik -> 2 hari: biaya 9.000
    ],
)
def test_storage_days_ceiling_boundaries(
    cfg: DomainConfig, lead_days: int, transit_minutes: float, expected_margin: int
) -> None:
    custom = with_lead_days(cfg, premium=lead_days)
    rec = recommend_routing(
        make_input(
            custom,
            MATURITY.CUKUP_MATANG,
            transit_minutes_to_cold_storage=transit_minutes,
        ),
        custom,
    )
    cold = option(rec, StorageRoute.COLD_STORAGE)
    assert cold.feasible is True
    assert cold.estimated_net_margin_per_kg == expected_margin


# --- kapasitas cold storage: batas ---------------------------------------------------------


def test_cold_storage_capacity_equal_to_weight_is_not_over(cfg: DomainConfig) -> None:
    inp = make_input(
        cfg,
        MATURITY.CUKUP_MATANG,
        weight_kg=Decimal("40"),
        cold_storage_free_kg=Decimal("40.00"),
    )
    cold = option(recommend_routing(inp, cfg), StorageRoute.COLD_STORAGE)
    assert cold.notes == ("Kapasitas cold storage tersisa 40 kg.",)


def test_cold_storage_zero_capacity_is_flagged(cfg: DomainConfig) -> None:
    inp = make_input(cfg, MATURITY.CUKUP_MATANG, cold_storage_free_kg=Decimal("0"))
    cold = option(recommend_routing(inp, cfg), StorageRoute.COLD_STORAGE)
    assert cold.feasible is True
    assert cold.notes == (
        "Kapasitas cold storage tersisa 0 kg.",
        "Berat setoran melebihi sisa kapasitas cold storage.",
    )


# --- rentang seri: batas eksak -------------------------------------------------------------


def test_tie_candidates_exactly_five_percent_is_included(cfg: DomainConfig) -> None:
    options = (
        _opt(StorageRoute.EKSPOR, "1000"),
        _opt(StorageRoute.COLD_STORAGE, "950"),  # tepat 1000 x 0,95: lolos
        _opt(StorageRoute.LANGSUNG_JUAL, "949.99"),  # tepat di bawah: ditolak
    )
    assert tie_candidates(options, cfg.allocation) == (
        StorageRoute.EKSPOR,
        StorageRoute.COLD_STORAGE,
    )


def test_tie_candidates_best_score_zero_only_exact_matches(cfg: DomainConfig) -> None:
    options = (
        _opt(StorageRoute.EKSPOR, "0"),
        _opt(StorageRoute.COLD_STORAGE, "0"),
        _opt(StorageRoute.LANGSUNG_JUAL, "-1"),
    )
    assert tie_candidates(options, cfg.allocation) == (
        StorageRoute.EKSPOR,
        StorageRoute.COLD_STORAGE,
    )


def test_tie_candidates_all_negative_picks_only_the_best(cfg: DomainConfig) -> None:
    options = (_opt(StorageRoute.EKSPOR, "-2000"), _opt(StorageRoute.COLD_STORAGE, "-1000"))
    assert tie_candidates(options, cfg.allocation) == (StorageRoute.COLD_STORAGE,)


def test_enforce_llm_choice_rejects_route_outside_allowed_routes(cfg: DomainConfig) -> None:
    rec = recommend_routing(make_input(cfg, MATURITY.CUKUP_MATANG), cfg)
    assert StorageRoute.EKSPOR not in rec.allowed_routes
    assert enforce_llm_choice(rec, StorageRoute.EKSPOR) == StorageRoute.COLD_STORAGE


# --- naive dianggap WITA, bukan UTC --------------------------------------------------------


def test_naive_inputs_are_treated_as_wita_not_utc(cfg: DomainConfig) -> None:
    naive = datetime(2026, 12, 19, 12, 0)
    as_wita = pickup_deadline_to_cold_storage(naive, naive, cfg.shelf_life)
    forced_utc = naive.replace(tzinfo=UTC)
    as_utc = pickup_deadline_to_cold_storage(forced_utc, forced_utc, cfg.shelf_life)
    assert as_wita == datetime(2026, 12, 19, 18, 0, tzinfo=WITA_TZ)
    assert as_utc == datetime(2026, 12, 20, 2, 0, tzinfo=WITA_TZ)  # 12:00 UTC = 20:00 WITA
    assert as_wita != as_utc
