"""Mesin umur simpan stroberi: model Q10 dua fase, kategori produk, dan umur layak jual.

Fungsi murni (tanpa I/O). Semua parameter datang dari ``ShelfLifeConfig`` (YAML).

Rumus inti (BR-06, komentar ``domain_params.yaml`` bagian ``shelf_life``)::

    laju(T)  = q10 ^ ((T - suhu_referensi) / 10)        # jam umur simpan terkuras per jam nyata
    sisa     = basis[kematangan] - sum(jam_fase * laju(suhu_fase))

* Fase 1 = di luar cold storage (suhu BMKG atau fallback), fase 2 = di dalam cold storage.
* Pada suhu referensi (2 °C) laju = 1: 1 jam nyata menguras 1 jam umur simpan.
* Dengan angka dummy, di 21,5 °C laju = 2,5^1,95 ≈ 5,97: stok ``SANGAT_MATANG`` (72 jam)
  habis kira-kira 12 jam nyata di suhu ruang.

Sisa umur **tidak** di-clamp ke 0: nilai negatif sah dan dipakai sebagai proyeksi
(kontrak BR-24 mencontohkan ``-70.6``). Pembulatan tampilan adalah urusan service.

Aturan yang tercakup: BR-02 (kategori), BR-06 (dua fase), BR-23 (umur layak jual).
"""

import math
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import NamedTuple

from app.core.clock import to_wita
from app.domain.config import ShelfLifeConfig
from app.models.enums import MaturityLevel, ProductCategory


class Phase(NamedTuple):
    """Satu fase penyimpanan: lama (jam nyata) pada suatu suhu (°C)."""

    hours: float
    temp_c: float


def decay_rate(temp_c: float, cfg: ShelfLifeConfig) -> float:
    """Laju kuras umur simpan per jam nyata pada suhu ``temp_c`` (rumus Q10, BR-06).

    ``q10_coefficient`` harus bilangan hingga dan > 0; selain itu ``ValueError`` (kesalahan
    konfigurasi, bukan input pengguna). Suhu ``temp_c`` sengaja tidak divalidasi di sini:
    penanganan suhu tidak wajar adalah urusan klien BMKG/simulator (S5).
    """
    if not math.isfinite(cfg.q10_coefficient) or cfg.q10_coefficient <= 0:
        raise ValueError("q10_coefficient harus bilangan hingga dan lebih dari 0.")
    return cfg.q10_coefficient ** ((temp_c - cfg.reference_temp_c) / 10.0)


def remaining_after_phases(
    maturity: MaturityLevel, phases: Sequence[Phase], cfg: ShelfLifeConfig
) -> float:
    """Sisa umur simpan (jam) dari basis kematangan setelah melewati ``phases`` (BR-06).

    ``sisa = basis - sum(jam * laju(suhu))``. Tanpa fase, hasilnya = basis.
    """
    remaining = cfg.base_shelf_life_hours[maturity]
    for phase in phases:
        remaining -= phase.hours * decay_rate(phase.temp_c, cfg)
    return remaining


def project_remaining(
    remaining_hours: float, hours: float, temp_c: float, cfg: ShelfLifeConfig
) -> float:
    """Proyeksi sisa umur setelah ``hours`` jam lagi pada suhu ``temp_c`` (tidak di-clamp)."""
    return remaining_hours - hours * decay_rate(temp_c, cfg)


def categorize(remaining_hours: float, cfg: ShelfLifeConfig) -> ProductCategory:
    """Kategori produk menurut BR-02: ``> ambang`` = PREMIUM; ``<= ambang`` = FLASH_SALE."""
    if remaining_hours > cfg.flash_sale_threshold_hours:
        return ProductCategory.PREMIUM
    return ProductCategory.FLASH_SALE


def is_sellable(remaining_at_delivery_hours: float, cfg: ShelfLifeConfig) -> bool:
    """Umur layak jual (BR-23, aturan keras).

    ``remaining_at_delivery_hours`` = sisa umur terproyeksi pada waktu antar. Layak bila
    ``sisa - transit_shelf_life_loss_hours >= min_remaining_on_arrival_hours``.
    """
    usable = remaining_at_delivery_hours - cfg.transit_shelf_life_loss_hours
    return usable >= cfg.min_remaining_on_arrival_hours


def hours_between(start: datetime, end: datetime) -> float:
    """Selisih ``end - start`` dalam jam (bisa negatif). Datetime naive dianggap WITA."""
    return (to_wita(end) - to_wita(start)).total_seconds() / 3600.0


def sellable_until(
    now: datetime, remaining_now_hours: float, temp_c: float, cfg: ShelfLifeConfig
) -> datetime | None:
    """Waktu saat stok berhenti layak jual (BR-23), atau ``None`` bila sudah tidak layak.

    Stok disimpan terus pada suhu ``temp_c`` (suhu ruang untuk stok di hub, suhu fasilitas
    untuk stok di cold storage). Titik berhenti layak jual adalah saat
    ``sisa - susut_transit = batas_minimum``, yaitu ``now + (sisa - susut - batas) / laju``.
    """
    margin = remaining_now_hours - cfg.transit_shelf_life_loss_hours
    margin -= cfg.min_remaining_on_arrival_hours
    if margin < 0:
        return None
    return to_wita(now) + timedelta(hours=margin / decay_rate(temp_c, cfg))
