# HANDOFF S5 — ColdChain OS (S4 + S5: API batch, simulator, BMKG)

## Status (24 Desember 2026)
- S2+S3 sudah di `main` (PR #3, merge commit). `main` sudah di-merge ke `feat/s4-s5-batch-simulator` (`2eb6d5c`, dikerjakan Parama).
- S4+S5 **belum di-merge**, belum ada PR, menunggu tinjauan Gemini.
- Skema dan migrasi `bc87db70b32c` tidak berubah. `.env` dan Neon tidak disentuh. Belum deploy.

## Verifikasi
| Kapan | Yang dijalankan | Hasil |
|---|---|---|
| 24 Des, commit `2eb6d5c` | `ruff check`, `ruff format --check`, `pytest -q` | bersih, bersih (89 file), **266 lulus**, 1 peringatan Starlette |
| 23 Des, sebelum merge `main` | SQLite berkas: `alembic upgrade head` + `check`, seed, server, reweigh, advance-time, restart, demo/reset | jalan. Belum diulang sesudah merge |
| 23 Des | Parser BMKG dengan respons asli kiriman Parama | menemukan posisi `analysis_date` yang salah; sudah diperbaiki |

**Belum diuji:** PostgreSQL/Neon (termasuk `FOR UPDATE`), permintaan BMKG lewat jaringan sungguhan, dan deploy.

## Perintah (PowerShell)
```powershell
git checkout feat/s4-s5-batch-simulator
git pull
uv sync --directory backend --locked
uv run --directory backend ruff check .
uv run --directory backend ruff format --check .
uv run --directory backend pytest -q
```
Deploy dan seed Neon: `docs/DEPLOY.md`.

## Yang dibangun
`GET/POST /api/batches`, `POST /api/batches/price-preview`, `POST /api/batches/routing-decisions`, `PATCH /api/batches/{id}/price`, `POST /api/batches/{id}/offline-sale`, `POST /api/batches/{id}/reweigh`, `GET /api/batches/{id}/weight-logs`, `GET /api/environment`, `POST /api/simulate/temperature`, `POST /api/simulate/advance-time`, `GET /api/vehicles`, `GET /api/delivery-locations`, `POST /api/demo/reset`. Ditambah backfill `PRE_ORDER`, klien BMKG, pemulihan jam simulasi, dan seed berbasis rumus domain.

## Keputusan yang kuambil sendiri
### Menunggu persetujuanmu
1. **Catatan `[UBAH]` di `API_CONTRACT.md`** (ditulis 23 Des): field `wind_speed_kmh`, `wind_direction`, `attribution`; perilaku `advance-time`; `analysis_status = FALLBACK`. Setujui atau minta dicabut. Kalau disetujui, beri tahu Aris dan Nana.
2. `attribution = null` saat data cuaca statis.
3. `domain_params.yaml`: `adm4_code` menjadi `51.02.09.2008` (kode yang kamu uji; status tetap `dummy`).
4. `delivery_date` yang sudah lewat dianggap "sekarang" saat backfill.
5. `is_sellable` juga dihitung untuk batch yang belum diputuskan (katalog S6 wajib menyaring `status`).
6. `hub_advisory` hanya untuk batch `TERSEDIA_DI_KATALOG` di hub dengan stok bebas > 0.
7. Timbang ulang stok bebas sampai 0 tanpa alokasi aktif menjadi `HABIS_TERJUAL`; timbang ulang pada pesanan `SELESAI` ditolak 400.
8. Kegagalan BMKG di-cache 60 detik.
9. Batas panjang masukan: nama 120, telepon 30, catatan 500 karakter.
10. `upper_bound_price_per_kg` dihitung saat dibaca, tidak disimpan.

### Sudah kamu setujui sebelumnya
Ringkasan `FALLBACK` deterministik, suhu per lokasi saat `advance-time`, `httpx` sebagai dependensi utama, `notes` offline-sale tidak disimpan, satu worker.

## Belum selesai / masalah yang diketahui
1. **Bug (klien BMKG):** `t`/`hu` bukan angka (mis. `"panas"`) membuat request gagal 500, bukan fallback.
2. **Bug (klien BMKG):** `t = NaN` diterima sebagai suhu dan bisa merusak sisa umur tersimpan saat `advance-time`.
3. **Menunggu keputusan:** jam simulasi (19 Des) di luar rentang prakiraan BMKG memilih slot paling tepi (mis. 28 °C, bukan 21,5 °C), sehingga hasil demo tergantung cuaca hari itu. Usul: pakai BMKG hanya bila jam simulasi berada dalam rentang prakiraan.
4. **Konkurensi:** endpoint sinkron berjalan di *threadpool*, jadi satu worker pun bisa memproses dua `POST /api/batches` bersamaan dan bertabrakan di `batch_id` (500).
5. Untuk S7: REC-AI-101 bertanggal hari ini sedangkan serah BDG-004 besok; keputusan ulang batch bisa membuat draf rencana basi.
6. `gemini_model` default masih model lama (S8).

Bug 1 dan 2 belum diperbaiki; menunggu tinjauan Gemini agar satu putaran perbaikan.

## Rekomendasi: pemakaian domain terbaru (kode belum diubah)
### A. Isi `current_remaining_hours` di `services/routing_recommendation.py` — disarankan
Tanpa itu, kelayakan dan proyeksi dihitung ulang dari `intake_time` dengan suhu **saat ini**, seolah suhu itu berlaku sejak setoran. Nilai tersimpan (`current_remaining(batch)`) sudah memuat riwayat suhu. Contoh: Cukup Matang, 10 jam di hub, proyeksi rute Cold Storage:

| Suhu lalu → sekarang | Sekarang | Dengan field baru |
|---|---|---|
| 21,5 → 28 °C | 60,7 jam (terlalu pesimis) | 109,3 jam |
| 28 → 21,5 °C | 113,7 jam (**terlalu optimis**) | 65,1 jam |

Dampak: 2 baris + 1 tes. Hasil hanya berbeda bila suhu cuaca berubah (BMKG aktif); dengan data statis identik. `simulate/temperature` tidak memicu selisih ini.

### B. Pakai `is_export_feasible` di `services/batch_view.py` — disarankan
Menghapus salinan aturan ekspor. Perilaku sama, termasuk batas eksak. Dampak: beberapa baris; docstring diperbarui.

**Uji coba A + B di salinan sementara (tidak di-commit): 266 tetap lulus.**

## Prompt Gemini
`docs/drafts/PROMPT_GEMINI_S4_S5.md`.
