# AGENTS.md: ColdChain OS Backend

Dibaca oleh agen coding setiap sesi. Jika ada konflik antara file ini dan permintaan di chat, **hentikan dan tanyakan**, jangan menebak.

## 1. Proyek

ColdChain OS membantu pengelola hub tani stroberi (Bedugul, Bali) mengalokasikan panen, memantau umur simpan, memilih logistik, mengatur harga, dan menjual lewat e-katalog. AI **merekomendasikan**, pengelola hub dan pembeli **memutuskan**. Harga dasar petani adalah batas bawah mutlak.

Ini prototipe lomba **Tech League 2026 — GDGoC IPB** (batas pengumpulan Preliminary **6 Januari 2027 pukul 23.59 WIB / 7 Jan 00.59 WITA**) dengan **data dummy**. Pemilik backend (Parama) harus memahami dan menjelaskan semua kode di depan juri.

## 2. Sumber kebenaran

1. `docs/API_CONTRACT.md` (**v5.0 Final, mandiri**): bentuk request/response, enum, error, **state machine pesanan (§4)**, dan aturan bisnis lengkap (§3, BR-01..BR-27). **Kontrak ini mengikat.**
2. Bagian 4 file ini: ringkasan aturan bisnis. Jika rumusan di sini berbeda dari kontrak §3, **kontrak yang berlaku**.
3. `backend/config/domain_params.yaml` dan `backend/config/route_matrix.yaml` (v5.0): seluruh parameter domain, data armada, *cold storage*, lokasi, beserta sumbernya.
4. `docs/AI_USAGE_LOG.md`. Catatan pribadi pemilik backend (`docs/LEARNING_NOTES.md`, `docs/JURI_QA.md`, `docs/HANDOFF_*.md`) hanya disimpan lokal dan tidak di-commit.

Jangan mengubah bentuk respons API tanpa: (a) memperbarui `docs/API_CONTRACT.md`, (b) menandai perubahan, (c) minta persetujuan Parama.

## 3. Stack dan perintah

Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0 + Alembic, Neon PostgreSQL (`psycopg` v3), SQLite *in-memory* untuk tes, scikit-learn (S9), pandas/numpy/joblib (S9), `google-genai` (S8), `httpx`, `pytest`, `ruff`, `uv`.

- Lingkungan lokal: **Windows PowerShell 5.1**, gunakan `uv run ...` (jangan jalankan `docker compose up`).
- Dependensi baru: **minta izin dulu** dengan alasan.
- **Catatan model LLM (S8):** gunakan env `GEMINI_MODEL` tanpa hardcode; jangan mengandalkan `gemini-2.5-flash` (sudah *deprecated* per 1 Des 2026 dan dialihkan ke `gemini-3.5-flash-lite` di Gemini API).

| Perintah | Fungsi |
|---|---|
| `uv run ruff check .` | Cek lint |
| `uv run ruff format --check .` | Cek format |
| `uv run pytest` | Jalankan seluruh tes |
| `make seed` | Isi data dummy secara idempoten |
| `make openapi` | Ekspor `openapi.json` untuk frontend |

## 4. Aturan bisnis (ringkas; rumusan lengkap di `API_CONTRACT.md` §3)

| ID | Aturan |
|---|---|
| BR-01 | **Hard floor:** `floor_price_per_kg = production_cost_per_kg + farmer_margin_per_kg`; `recommended_price_per_kg >= floor_price_per_kg`. Clamp di floor + `is_at_floor_price = true`. Harga manual di bawah floor ditolak `400`. Batch `EKSPOR` tetap menyimpan harga final yang dikonfirmasi (tidak dipaksa ke floor). |
| BR-02 | Kategori dari YAML: `> flash_sale_threshold_hours` = `PREMIUM`; `<=` = `FLASH_SALE` (dummy `96` jam). |
| BR-03 | `SANGAT_MATANG`: rute diizinkan `LANGSUNG_JUAL`/`COLD_STORAGE`, ditetapkan pengelola lewat BR-24. Lewat batas simpan di hub hanya *advisory* (BR-22). |
| BR-04 | `SIAP_EKSPOR`: rute diizinkan `EKSPOR`/`COLD_STORAGE`; `CUKUP_MATANG`: `COLD_STORAGE`/`LANGSUNG_JUAL` (tabel di YAML `allocation.allowed_routes`). |
| BR-05 | Rekomendasi AI tidak mengubah status final sebelum `approve`. |
| BR-06 | Umur simpan dua fase (luar: suhu BMKG/fallback; dalam: suhu fasilitas). Semantik rumus ada di komentar `domain_params.yaml`. |
| BR-07 | `grade` dan `maturity_level` dua atribut terpisah. |
| BR-08 | Setiap panggilan *tool* agen dicatat di `tool_calls` dan `ai_tool_logs`. |
| BR-09 | `hub_net_margin_per_kg = harga - floor - biaya_per_kg`; boleh negatif. Hub dikelola **kelompok tani**: nilai ini menjadi tambahan **kas kelompok**; petani menerima `floor` untuk kg terjual. |
| BR-10 | `/api/catalog` tidak boleh memuat `floor_price_per_kg`, `upper_bound_price_per_kg`, `production_cost_per_kg`, `farmer_margin_per_kg`. |
| BR-11 | Satu pesanan satu stop. Alokasi campuran = stop di leg `RETURN`; beri `warnings` bila sisa umur saat tiba di bawah `min_remaining_on_arrival_hours`. |
| BR-12 | Muatan tiap titik tidak melebihi `capacity_kg` armada. |
| BR-13 | Muat saat pulang hanya dari stok yang sudah tercatat di *cold storage* **sebelum** rencana dibuat. |
| BR-14 | Biaya trip = `base_fee + per_km_fee × km`, dibagi proporsional berat, ditanggung hub. Pembulatan `ROUND_HALF_UP`; sisa selisih ke baris terakhir. |
| BR-15 | **Lihat kontrak §3 BR-15 dan §4.1 (tabel state machine).** Inti: `dispatch` mode ketat; "muatan HUB" = pesanan yang punya baris `LOAD` di stop `HUB`; `SELESAI` hanya oleh pembeli via `confirm-receipt` dan hanya setelah `arrived_at` terisi. |
| BR-16 | **Lihat kontrak.** `PRE_ORDER` khusus `PREMIUM` (seluruh item), `wa.me`, `confirm-negotiation` multi-item, *backfill* alokasi. Diabaikan perencana rute sampai terkonfirmasi. |
| BR-17 | `REGULER`: lead time **per kategori** dari YAML (dummy `PREMIUM` 2 hari, `FLASH_SALE` 0 hari); pesanan campuran memakai nilai terbesar. |
| BR-18 | **Lihat kontrak.** Rekomendasi = rumus batas atas dengan `p_premium` dari *exponential smoothing*; bila `< floor`, `P_premium` dinaikkan bertahap (placeholder Yogi); floor → rekomendasi → harga final bebas; satu-satunya batas keras adalah floor; di atas rekomendasi hanya `warnings`. `price-preview` **wajib** dan tidak menyimpan apa pun. |
| BR-19 | **Lihat kontrak.** Invarian `weight_kg = available_kg + Σ(semua alokasi, termasuk pesanan SELESAI) + total_shrinkage_kg + total_offline_sold_kg`. Baris alokasi tidak pernah dihapus. Surplus ditolak. **Tanpa *top-up* FEFO.** Subtotal dihitung dari `actual_kg`. |
| BR-20 | `generate` hanya merutekan pesanan yang seluruh item-nya teralokasi penuh; selain itu masuk `unassigned_items`. |
| BR-21 | **Lihat kontrak.** `flash_sale_schedule` dibuat saat setoran (snapshot per batch) dan disetujui petani **sekali di muka** (`farmer_price_confirmed`). Penurunan tier otomatis tidak butuh konfirmasi ulang; `PATCH .../price` manual wajib konfirmasi lagi. |
| BR-22 | **Lihat kontrak.** `SANGAT_MATANG` yang melewati `sangat_matang_max_hours_at_hub` hanya mendapat `hub_advisory`; keputusan pengelola: `routing-decisions` ke `COLD_STORAGE`, biarkan, atau `offline-sale`. **Agen tidak memindahkan otomatis.** |
| BR-23 | **Lihat kontrak. Aturan keras.** Stok yang sisa umur terproyeksinya (dikurangi `transit_shelf_life_loss_hours`) di bawah `min_remaining_on_arrival_hours` => `is_sellable: false`: keluar dari katalog dan alokasi FEFO, pesanan ditolak `400`. |
| BR-24 | **Lihat kontrak.** Batch baru `MENUNGGU_KEPUTUSAN_ALOKASI` (tidak masuk katalog/rencana). Rekomendasi rute dihitung deterministik; **LLM hanya boleh memilih rute `feasible: true` yang skornya dalam `tie_margin_percent` dan menulis `summary`; tidak boleh memilih atau mengubah angka/rute di luar pagar itu.** Pengelola memutuskan lewat `POST /api/batches/routing-decisions`. |
| BR-25 | **Lihat kontrak.** Draf rencana pengiriman dibuat otomatis oleh sistem dari `pickup_deadline` + `planning_horizon_hours`; pemicu: keputusan alokasi, pesanan, `advance-time`, `demo/reset`. LLM menjelaskan di latar belakang dan tidak mengubah angka rute/biaya. |
| BR-26 | **Lihat kontrak.** Stok katalog dan alokasi dihitung pada tanggal kirim paling awal per kategori (`PREMIUM` H+2 hanya dari *cold storage*; `FLASH_SALE` hari ini dari hub); rekomendasi alokasi memakai horizon yang sama (`CUKUP_MATANG` praktis ke `COLD_STORAGE`). |
| BR-27 | **Lihat kontrak.** Nota petani (`GET /api/farmer-statements`), kas kelompok tani dan ringkasan dampak (`GET /api/impact-summary`): hanya pencatatan dan tampilan. **Jangan** membangun pembagian kas, pembukuan, atau pembayaran; itu urusan kelompok tani. Angka dampak berlabel estimasi simulasi, baseline dari YAML `impact`. |

## 5. Aturan arsitektur dan kode

**Struktur:** `app/api` (router tipis) → `app/services` (logika bisnis) → `app/repositories` (akses DB). Logika domain murni di `app/domain` (tanpa I/O): `shelf_life.py`, `pricing.py`, `routing.py`.

**Wajib:**
- Skema Pydantic v2 = kontrak. Key `snake_case`.
- **Uang:** `Integer` rupiah. **Berat (`kg`):** `Numeric(10, 2)` di DB (`Decimal` di Python), serialisasi JSON sebagai angka *float* murni via `PlainSerializer`. **Waktu:** `DateTime(timezone=True)` zona `Asia/Makassar` (`+08:00`).
- **Jam hanya lewat `clock.now()`** — jangan memanggil `datetime.now()` langsung di kode bisnis.
- **Error:** semua error berbentuk `{"detail": "<string Bahasa Indonesia>"}`.
- **Pekerjaan LLM di latar belakang** (ringkasan alokasi, penjelasan rencana) tidak boleh memblokir request pembuatan batch/pesanan; wajib *timeout* + *fallback* deterministik.
- **Seed memakai tanggal relatif** terhadap `simulation.initial_simulated_now` (lihat kontrak §7), bukan tanggal tetap.
- **Parameter domain** hanya di YAML dengan `source` dan `status`. Dilarang mengarang atau menanam angka domain di kode, **termasuk di `seed.py`**: armada, *cold storage*, lokasi, dan harga acuan dibaca dari YAML.
- **LLM & BMKG:** wajib punya *timeout*, *retry*, dan *fallback* (`is_fallback_mode: true` / `is_fallback_static: true`); angka timeout dari `external_services` di YAML.
- **Perencana rute deterministik:** `app/domain/routing.py` menghitung rute, muatan, ETA, dan biaya; **LLM tidak boleh mengubah angka rute/biaya**.
- **Kontrak yang berlaku:** **`docs/API_CONTRACT.md` v5.0 Final (mandiri)**.

## 6. Instruksi teknis skema dan migrasi (wajib untuk S1 dan seterusnya)

- **Enum:** `Enum(..., native_enum=False, create_constraint=True, length=40)`. `length` eksplisit karena nilai seperti `DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR` panjang. Tanpa `create_constraint=True`, SQLAlchemy 2.0 tidak membuat CHECK.
- **Berat:** semua kolom kg (termasuk `vehicles.capacity_kg`, `cold_storages.capacity_*_kg`, `trip_recommendations.peak_load_kg`, `trip_stop_cargos.qty_kg`/`actual_qty_kg`) memakai `Numeric(10, 2)`.
- **SQLite vs PostgreSQL:** `Numeric` di SQLite dibaca sebagai float. Kuantisasi `Decimal("0.01")` di service, jumlahkan di Python (bukan `func.sum` SQL), dan bandingkan `Decimal` di tes. Aktifkan `PRAGMA foreign_keys=ON` pada tes.
- **Daftar kolom wajib S1** ada di `API_CONTRACT.md` §8 (14 tabel; antara lain `batches.total_shrinkage_kg`, `batches.total_offline_sold_kg`, `batches.flash_sale_schedule`, `batches.routing_recommendation`, `trip_recommendations.created_by`, `order_items.actual_qty_kg`, `trip_stop_cargos.actual_qty_kg`, `batch_weight_logs`, `orders.order_type`, `buyers.phone NOT NULL`). Jangan menyimpan `whatsapp_url`; turunkan saat serialisasi.
- **Migrasi tidak boleh langsung ke Neon.** Urutan wajib: (1) buat migrasi *autogenerate* dan uji `alembic upgrade head` pada **SQLite berkas sementara** (mis. `DATABASE_URL=sqlite:///./tmp_migration.db`); (2) **tampilkan isi file migrasi ke Parama** (cek enum, constraint, urutan FK); (3) hanya setelah Parama menyetujui, jalankan `alembic upgrade head` dan `make seed` ke Neon. Jangan menjalankan perintah apa pun ke Neon sebelum langkah (2).

## 7. Batasan keras & protokol kerja

- Tanpa perangkat IoT fisik, tanpa *payment gateway*, tanpa WhatsApp Business API Meta, tanpa autentikasi/login di MVP.
- **JANGAN** baca atau tampilkan isi `backend/.env`. Jangan commit `.env` atau API key.
- Jangan commit/push langsung ke `main`. Kerja di branch `feat/<irisan>`.
- **Rencana dulu** → tunggu persetujuan Parama → **tes dulu** → pastikan `ruff check .`, `ruff format --check .`, dan `pytest` hijau.
- Tutup setiap tugas dengan: ringkasan perubahan, **Catatan Belajar** (maks. 15 baris), dan 1 baris entri untuk `docs/AI_USAGE_LOG.md`.
