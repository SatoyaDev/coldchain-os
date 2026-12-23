"""Pratinjau harga (BR-01, BR-18, BR-21); tidak menyimpan apa pun.

``floor = biaya + margin``; rekomendasi = rumus batas atas; harga final bebas di atas floor.
"""

from app.core.params import load_domain_config
from app.domain.pricing import (
    build_flash_sale_schedule,
    evaluate_final_price,
    floor_price,
    format_rupiah,
    recommend_price,
)
from app.schemas.batch import BreakdownOut, PricePreviewIn, PricePreviewOut
from app.services.shelf_state import tier_to_dict
from app.services.whatsapp import whatsapp_url


def preview(data: PricePreviewIn) -> PricePreviewOut:
    cfg = load_domain_config().pricing
    floor = floor_price(data.production_cost_per_kg, data.farmer_margin_per_kg)
    rec = recommend_price(data.grade, floor, cfg)
    check = evaluate_final_price(data.final_price_per_kg, rec)
    schedule = build_flash_sale_schedule(check.final_price_per_kg, floor, cfg.flash_sale_tiers)
    message = url = None
    if data.farmer_phone:
        greeting = f"Halo Bapak/Ibu {data.farmer_name}" if data.farmer_name else "Halo Bapak/Ibu"
        discounts = " / ".join(
            f"{t.discount_percent:f}%" for t in sorted(schedule, key=lambda t: t.discount_percent)
        )
        message = (
            f"{greeting}, untuk stroberi Grade {data.grade.value}: harga dasar "
            f"{format_rupiah(floor)}/kg, harga jual {format_rupiah(check.final_price_per_kg)}/kg, "
            f"diskon flash sale bertahap menyusul sisa umur simpan ({discounts}, tidak pernah di "
            "bawah harga dasar). Apakah Bapak/Ibu setuju?"
        )
        url = whatsapp_url(data.farmer_phone, message)
    return PricePreviewOut(
        grade=data.grade,
        floor_price_per_kg=floor,
        market_reference_price_per_kg=rec.market_reference_price_per_kg,
        recommended_price_per_kg=rec.recommended_price_per_kg,
        final_price_per_kg=check.final_price_per_kg,
        is_feasible=rec.is_feasible,
        breakdown=BreakdownOut(
            forecast_method=rec.forecast_method,
            p_premium=float(rec.p_premium),
            p_flash=float(rec.p_flash),
            p_susut=float(rec.p_susut),
            adjusted_market_price_per_kg=rec.adjusted_market_price_per_kg,
            p_flash_price_per_kg=rec.p_flash_price_per_kg,
            c_logistik_per_kg=rec.c_logistik_per_kg,
            c_operasional_per_kg=rec.c_operasional_per_kg,
            escalation_steps=rec.escalation_steps,
        ),
        flash_sale_schedule=[tier_to_dict(t) for t in schedule],
        warnings=list(rec.warnings + check.warnings),
        farmer_whatsapp_draft_message=message,
        farmer_whatsapp_url=url,
    )
