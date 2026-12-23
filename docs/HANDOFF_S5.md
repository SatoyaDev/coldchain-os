# HANDOFF S5 — ColdChain OS (S4 + S5: API batch, simulator, BMKG)

## Status
Branch `feat/s4-s5-batch-simulator`, ditumpuk di atas `feat/s2-s3-domain-engine`. **Merge S2+S3 dulu**, baru S4+S5. Belum ada PR. `app/domain/`, `app/core/params.py`, skema, dan migrasi tidak diubah. `.env` dan Neon tidak disentuh.

## Perintah untuk kamu (PowerShell)
```powershell
git fetch origin
git checkout feat/s4-s5-batch-simulator
uv sync --directory backend --locked
uv run --directory backend ruff check .
uv run --directory backend ruff format --check .
uv run --directory backend pytest -q
```
Lalu ikuti `docs/DEPLOY.md` untuk seed Neon dan deploy. Seed lama di Neon perlu `POST /api/demo/reset`.

## Verifikasi di sesiku
- `ruff check`, `ruff format --check`: bersih. `pytest`: 199 lulus (129 lama + 70 baru), 1 peringatan bawaan Starlette.
- SQLite berkas: `alembic upgrade head`, `alembic check` (tidak ada perubahan), seed, server uvicorn, reweigh, advance-time, restart (jam pulih), demo/reset dua kali.
- **Belum diuji:** PostgreSQL/Neon (termasuk `FOR UPDATE`) dan respons BMKG asli (jaringan sesiku menolak `www.bmkg.go.id`). Parser diuji dengan respons tiruan sesuai deskripsimu.

## Endpoint baru
`GET/POST /api/batches`, `POST /api/batches/price-preview`, `POST /api/batches/routing-decisions`, `PATCH /api/batches/{id}/price`, `POST /api/batches/{id}/offline-sale`, `POST /api/batches/{id}/reweigh`, `GET /api/batches/{id}/weight-logs`, `GET /api/environment`, `POST /api/simulate/temperature`, `POST /api/simulate/advance-time`, `GET /api/vehicles`, `GET /api/delivery-locations`, `POST /api/demo/reset`.

## Perubahan yang perlu kamu tahu
- **Kontrak** (`[UBAH]`): `weather_bmkg` +`wind_speed_kmh`, `wind_direction`, `attribution`; `attribution` bernilai `null` saat data statis. Beri tahu Aris dan Nana.
- **YAML:** `adm4_code` diganti ke `51.02.09.2008` (kode yang kamu uji).
- **Dependensi:** `httpx` pindah dari dev ke utama.
- **Seed:** sisa umur dan rekomendasi BATCH-BDG-006 dihitung domain (001 ≈ 102,6 jam; 005 ≈ 179,6; 006 di cold storage ≈ 153,5); BDG-004 serah H+1.
- **Tes yang kuubah setelah ditulis:** dua salah hitung tanggal (FEFO, serah ekspor), ekspektasi `attribution` saat fallback, dan asersi seed BDG-004 ke H+1. Jalankan pertama (merah) hanya berupa galat impor karena modul belum ada.

## Keputusan kecil yang kuambil sendiri (mohon cek)
- `requested`/`delivery_date` yang sudah lewat diperlakukan sebagai "sekarang" saat backfill.
- `is_sellable` juga dihitung untuk batch yang belum diputuskan (katalog S6 tetap harus menyaring `status`).
- `advisory` hanya untuk batch `TERSEDIA_DI_KATALOG` di hub dengan stok bebas > 0.
- Timbang ulang stok bebas sampai 0 tanpa alokasi aktif menjadi `HABIS_TERJUAL`.
- Kegagalan BMKG di-cache 60 detik.

## Temuan (domain tidak kuubah)
1. `AllocationInput` tidak menerima sisa umur saat ini; kelayakan keputusan dihitung dari `intake_time` dengan satu suhu. Setelah suhu berubah-ubah, hasilnya bisa berbeda dari `remaining_shelf_life_hours` tersimpan.
2. Aturan layak EKSPOR hanya ada di dalam `recommend_routing`; `batch_view` menyalinnya. Sebaiknya jadi fungsi domain.
3. Rekomendasi `SIAP_EKSPOR` bergantung pada harga final (Grade A, angka dummy): Rp38.010 (default bila `normal_price_per_kg` kosong) → `EKSPOR`; Rp52.000 → seri (dipilih `EKSPOR`); Rp55.000 → `COLD_STORAGE` (11.000 vs 8.000). Versi awal dokumen ini keliru menulis "selalu `COLD_STORAGE`".
4. Untuk S7: REC-AI-101 bertanggal hari ini sedangkan serah BDG-004 besok; keputusan ulang batch yang ada di draf rencana (`trip_recommendation_id` kosong di seed) bisa membuat draf basi.
5. `gemini_model` default masih model lama (S8).

## Berikutnya
S6 (katalog dan pesanan). `order_view.py` sudah menyiapkan serialisasi `Order`.

## Prompt peninjauan untuk Gemini
```
Kamu peninjau kode senior. Tinjau diff `git diff feat/s2-s3-domain-engine...feat/s4-s5-batch-simulator`
pada proyek FastAPI + SQLAlchemy 2 (PostgreSQL produksi, SQLite untuk tes). Acuan yang mengikat:
docs/API_CONTRACT.md (terutama §3 BR-01..BR-27, §5.1, §5.6, §5.8, §6.1, §6.2) dan AGENTS.md.
Cari bug nyata, bukan selera gaya. Fokus:
1. Invarian BR-19 pada reweigh, offline-sale, dan backfill, termasuk pemanggilan berulang,
   pesanan dengan beberapa item dari batch yang sama, dan pembulatan 0,01 kg.
2. Harga tidak pernah di bawah floor; harga MANUAL tidak tertimpa; batch EKSPOR.
3. routing-decisions: semua-atau-tidak, keputusan ulang, kelayakan.
4. Transaksi dan konkurensi di PostgreSQL (autoflush=False, FOR UPDATE, relasi lazy),
   serta demo/reset.
5. Zona waktu: kolom timestamptz PostgreSQL vs datetime naive SQLite; pemulihan jam.
6. Klien BMKG: parsing, timeout, cache, fallback.
7. Ketidaksesuaian respons dengan kontrak, dan tes yang tidak benar-benar menguji klaimnya.
Untuk tiap temuan tulis: file dan baris, skenario gagal yang konkret, tingkat keparahan, dan
usulan perbaikan singkat. Jangan usulkan perubahan rumus di app/domain tanpa menandainya
sebagai keputusan pemilik. Jika sebuah area bersih, katakan bersih.
```
