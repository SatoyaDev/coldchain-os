# HANDOFF S5 — ColdChain OS (S4 + S5: API batch, simulator, BMKG)

## Status (24 Desember 2026)
- S2+S3 sudah di `main` (PR #3, merge commit). `main` sudah di-merge ke `feat/s4-s5-batch-simulator` (`2eb6d5c`, dikerjakan Parama).
- S4+S5 **belum di-merge**, belum ada PR, menunggu tinjauan Gemini.
- Migrasi `bc87db70b32c` tidak diubah; ada revisi tambahan `d41f7a2c9e15`. `.env` dan Neon tidak disentuh. Belum deploy.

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
### Dikonfirmasi lewat catatan audit gabungan (S5-06), 24 Desember
1. `domain_params.yaml`: `adm4_code` menjadi `51.02.09.2008` (kode yang kamu uji; status tetap `dummy`).
2. `delivery_date` yang sudah lewat dianggap "sekarang" saat backfill.
3. `is_sellable` juga dihitung untuk batch yang belum diputuskan (katalog S6 wajib menyaring `status`).
4. `hub_advisory` hanya untuk batch `TERSEDIA_DI_KATALOG` di hub dengan stok bebas > 0.
5. Timbang ulang stok bebas sampai 0 tanpa alokasi aktif menjadi `HABIS_TERJUAL`; timbang ulang pada pesanan `SELESAI` ditolak 400.
6. Kegagalan BMKG di-cache 60 detik.
7. Batas panjang masukan: nama 120, telepon 30, catatan 500 karakter.
8. `upper_bound_price_per_kg` dihitung saat dibaca, tidak disimpan.

### Sudah kamu setujui
**24 Desember:** ketiga catatan `[UBAH]` di `API_CONTRACT.md`: field cuaca `wind_speed_kmh`, `wind_direction`, `attribution` (`null` saat data statis); perilaku `advance-time` dan perubahan suhu; `analysis_status = FALLBACK` sampai S8. Aris dan Nana perlu diberi tahu.

Ringkasan `FALLBACK` deterministik, suhu per lokasi saat `advance-time`, `httpx` sebagai dependensi utama, `notes` offline-sale tidak disimpan, satu worker.

## Perbaikan audit gabungan S2–S5 (24 Desember)
- Migrasi baru `d41f7a2c9e15`: `order_item_id`, unik alokasi, indeks FK, CHECK (dua di antaranya hanya PostgreSQL).
- Guard harga manual, penjualan offline, dan `ENABLE_DEMO_RESET`; validasi telepon, 2 desimal, `intake_time` berzona.
- BMKG: batas slot ≤ 3 jam, nilai bukan angka/NaN dilewati (dua bug lama tertutup), satu pengambil jaringan tanpa antrean.
- `core/params.py`: tolak boolean sebagai angka, batas parameter tambahan, validasi `route_matrix.yaml`. `app/domain` tidak diubah.
- Diverifikasi di SQLite (340 lulus) dan PostgreSQL 16 lokal sementara (bukan Neon): upgrade dari skema+seed lama, downgrade, upgrade ulang; 338 lulus, 2 gagal hanya karena tes memakai `sqlite_master`/`PRAGMA`.

## Belum selesai / masalah yang diketahui
1. **Neon:** jalankan `alembic upgrade head` sebelum deploy. Bila ada data lama yang melanggar CHECK baru, upgrade gagal tanpa mengubah apa pun.
2. **Konkurensi:** dua `POST /api/batches` bersamaan bisa bertabrakan di `batch_id` (500).
3. Selama satu request mengambil BMKG untuk pertama kali, request lain memakai data statis, termasuk `advance-time`.
4. Untuk S7: REC-AI-101 bertanggal hari ini sedangkan serah BDG-004 besok; keputusan ulang batch bisa membuat draf basi; `savings_vs_separate_trips_percent` tidak boleh negatif.
5. Opsional dari audit, belum dikerjakan: gabung draf log/catatan, `EXECUTION_PLAN.md`, `JURI_QA.md`, `LICENSE`.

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
