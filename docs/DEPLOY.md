# Deploy backend ColdChain OS (netral terhadap penyedia)

Semua perintah dijalankan dari folder `backend/`.

## Build dan start
```bash
uv sync --locked --no-dev
uv run --no-dev uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1
```
**Wajib `--workers 1`** (dan satu instance saja). Jam simulasi dan cache BMKG disimpan di memori proses; dua proses akan punya jam berbeda.

## Variabel lingkungan
| Nama | Wajib | Keterangan |
|---|---|---|
| `DATABASE_URL` | ya | PostgreSQL (Neon). `postgres://` dan `postgresql://` dinormalisasi otomatis |
| `CORS_ORIGINS` | ya untuk frontend ter-deploy | Daftar origin dipisah koma |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | belum (S8) | |
| `BMKG_URL_TEMPLATE` | tidak | Default `https://www.bmkg.go.id/publik/cuaca/{adm4}` |
| `BMKG_CACHE_TTL_SECONDS` | tidak | Default 3600, tidak boleh negatif |
| `ENABLE_DEMO_RESET` | tidak | Default `true`. Isi `false` agar `POST /api/demo/reset` ditolak 403 |

## Urutan pertama kali
1. `uv run alembic upgrade head` (skema awal + `d41f7a2c9e15`).
2. Basis data kosong: `uv run python -m app.seed`. Seed **hanya untuk basis data segar**.

## Basis data yang sudah ada
**Jalankan `uv run alembic upgrade head` sebelum menjalankan kode baru.** Tanpa revisi `d41f7a2c9e15`, kolom `batch_weight_logs.order_item_id` belum ada sehingga timbang ulang gagal.
Untuk mengganti data lama dengan data seed terbaru, panggil `POST /api/demo/reset` sesudah server jalan. **Perintah ini menghapus seluruh isi tabel** lalu mengisi ulang.

## Cek sesudah deploy
1. `GET /api/health` → `database: ok`.
2. `GET /api/environment` → lihat `is_fallback_static`. `false` berarti BMKG terjangkau dari server.
3. `GET /api/health` lagi → `bmkg` mengikuti hasil percobaan terakhir.

## Keterbatasan
- `POST /api/demo/reset` tanpa autentikasi: siapa pun yang tahu URL bisa mereset data, kecuali `ENABLE_DEMO_RESET=false`.
- Setelah restart, jam simulasi dipulihkan dari `batches.updated_at` terbaru; cache BMKG kosong lagi. Suhu cold storage tersimpan di database, jadi tidak hilang.
- Bila BMKG tidak terjangkau, satu request tiap menit menunggu sampai 3 x 5 detik; request lain tidak ikut menunggu dan langsung memakai cache lama atau, bila belum ada, data statis.
- Prakiraan BMKG hanya dipakai bila ada slot ≤ 3 jam dari jam aplikasi. Dengan jam simulasi demo (19 Des) dan tanggal nyata sesudahnya, hasilnya data statis (`is_fallback_static: true`).
- `notes` pada penjualan offline tidak disimpan.
