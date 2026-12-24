# RENCANA EKSEKUSI BACKEND (SINKRON v5.0 MANDIRI & GUIDEBOOK TECH LEAGUE 2026)

Tujuan: backend selesai dan teruji pada **27 Des 2026**, dengan Parama memahami setiap bagian kode untuk presentasi Final.

## 1. Status & Prinsip Kerja
- **Diperbarui:** Kamis, 24 Des 2026 (WITA). Sisa waktu ke tenggat Preliminary (6 Jan): **13 hari**.
- **Status:** S0–S3 **SELESAI & MERGED ke `main`** (S2+S3 lewat PR #3). S4+S5 selesai ditulis di `feat/s4-s5-batch-simulator`, menunggu tinjauan ulang dan merge. S6–S9 belum mulai.
- **Dokumen acuan (v5.0 mandiri, 19 Des malam):** `API_CONTRACT.md`, `AGENTS.md`, `EXECUTION_PLAN.md`, `domain_params.yaml`, `route_matrix.yaml`. Rencana S1 lama dari Antigravity (berbasis v4.0) **dibuang**.
- **Prinsip:** spesifikasi dulu → irisan vertikal kecil → rencana agen disetujui manusia → tes sebagai pagar → pahami sebelum merge → deklarasi AI jujur di `docs/AI_USAGE_LOG.md`. Satu irisan = satu *room* diskusi baru.

## 2. Kepatuhan Guidebook Resmi *Tech League 2026* (`GDGoC IPB`)

| Hal yang dicek | Ketentuan Resmi Guidebook |
|---|---|
| Penggunaan AI coding agent | Diperbolehkan sebagai alat bantu (termasuk ChatGPT, Claude, Gemini, GitHub Copilot) dan **WAJIB dideklarasikan** pada **Surat Pernyataan Orisinalitas** dan **Pitch Deck**. Tanpa deklarasi = pelanggaran besar (diskualifikasi). |
| Orisinalitas & data | Karya murni tim, bebas plagiarisme, pustaka/sumber wajib diatribusikan. Data pribadi wajib **sintetis/fiktif (dummy)**. |
| Syarat & format luaran Preliminary | Deadline **6 Januari 2027 pukul 23.59 WIB (7 Jan 00.59 WITA)** via Dashboard Peserta: (1) **Proposal Teknis** PDF ≤ 10 MB, maks. 10 hal. isi + Daftar Pustaka IEEE maks. 1 hal. + Lampiran maks. 5 hal., (2) **Poster Karya** potret 4:5 (1080×1350 px) JPG/PNG ≤ 5 MB + QR tanpa login, (3) **Surat Pernyataan Orisinalitas** PDF ≤ 2 MB, (4) **Repo Publik**, (5) **Live URL**, (6) **Video Demo** 90 dtk–3 mnt, 1 *take* tanpa potongan, min. 720p (di luar durasi dikurangi 5 poin). |
| Repositori & Live Deployment | Repo **publik** dengan `README.md` 9 bagian wajib (*header, key features, tech stack, prerequisites, env vars, getting started, usage example, demo credentials, license & acknowledgments*). Live URL & QR Poster **wajib tanpa login**, aktif minimal s.d. **19 Januari 2027 pukul 23.59 WIB**. |
| Kriteria & bobot penilaian | **Preliminary:** Agen AI & Kolaborasi Manusia **25%**, Fungsionalitas & Kualitas Teknis **20%**, Masalah & Nilai Solusi **20%**, Arsitektur & Rekayasa **15%**, UI/UX & Poster **10%**, Dampak & Keberlanjutan **10%**. <br>**Final:** Live Demo & Eksekusi Agen AI **30%**, Penguasaan Teknis & Q&A **25%**, Fungsionalitas & Stabilitas **20%**, Pitch Deck & Presentasi **15%**, UI/UX & Kesiapan **10%**. |
| Format Final | **17 Jan 2027** (Zoom): 10 menit presentasi + *live demo* + 10 menit Q&A. Wajib siapkan video demo cadangan. Mentor dilarang masuk ruang penjurian. |
| Batasan model AI | Tidak wajib melatih model dari nol; boleh memakai API LLM (Gemini, dll.) selama memenuhi **4 syarat agen**: *Beyond Text Generation*, *Tool Calling*, *Reasoning/Task Decomposition*, dan *Human-in-the-Loop*. |

## 3. Jadwal & Urutan Irisan (Sinkron v5.0 mandiri)

| Irisan | Isi | Jadwal | Status / Bukti Selesai |
|---|---|---|---|
| **S0** Skeleton | FastAPI, `config.py`, `database.py`, `clock.py`, Alembic, `/api/health`, handler error, CORS, CI | 16–17 Des | **SELESAI & MERGED** |
| **S1** Model data + seed | 14 tabel ORM (kolom lengkap di kontrak §8: berat `Numeric(10,2)`, `batch_weight_logs`, `order_items.actual_qty_kg`, `orders` dual-mode + `arrived_at`/`received_at`, `buyers.phone` wajib), migrasi Alembic (uji SQLite dulu, Parama baca migrasi, baru Neon), `make seed` idempoten membaca YAML | 20 Des | **SELESAI & MERGED** |
| **S2+S3** Mesin umur simpan + harga | `domain/shelf_life.py` (Q10 dua fase) dan `domain/pricing.py` (BR-01 floor = biaya + margin, BR-02, BR-09, **rekomendasi BR-18 (termasuk `forecast` exponential smoothing dan kenaikan bertahap bila `< floor`), pembuat `flash_sale_schedule` BR-21**, pembulatan `ROUND_HALF_UP`). **`domain/allocation.py`** (rekomendasi rute BR-24: opsi, margin, risiko, skor, pagar `feasible`), proyeksi umur layak jual BR-23 (`is_sellable`, `sellable_until`), dan penghitung `pickup_deadline` BR-25. Fungsi murni, parameter hanya dari YAML | 21–24 Des | **SELESAI & MERGED** |
| **S4** API batch & reweigh + **deploy awal** | `GET/POST /api/batches` (+ *backfill* `PRE_ORDER`, konfirmasi petani, `export_handover_date` opsional, rekomendasi alokasi saat setoran), **`POST /api/batches/price-preview`**, `PATCH .../price`, **`POST /api/batches/routing-decisions`** (BR-24, menggantikan `move-to-cold-storage`), **`offline-sale`**, `hub_advisory`, `POST .../reweigh` (BR-19, tanpa *top-up*), `GET .../weight-logs`. **Deploy kerangka ke host + Neon** agar masalah deploy ketahuan awal | 22–24 Des | Ditulis, menunggu merge; deploy belum |
| **S5** Lingkungan + simulator | `/api/environment`, `/simulate/temperature`, `/advance-time` (umur simpan dulu; siklus trip ditambah di S8), klien BMKG (+fallback), `/vehicles`, `/delivery-locations`, `/demo/reset` | 23–24 Des | Ditulis, menunggu merge |
| **S6** Katalog + pesanan dual-mode | `/api/catalog` (BR-10), `POST/GET /api/orders` (`REGULER` lead time per kategori & `PRE_ORDER` `wa.me`), `confirm-negotiation` multi-item, `PATCH .../status` (`SIAP_DIKIRIM`, wajib alokasi penuh), `confirm-receipt` (`SELESAI`, wajib `arrived_at`); BR-23 pada alokasi pesanan; katalog hanya stok `is_sellable` | 24 Des (buat + tinjau), 25 Des (perbaiki + PR) | Tes seluruh state machine §4.1, lead time per kategori, invarian stok, pembulatan rupiah lolos **+ `GET /api/farmer-statements` dan `GET /api/impact-summary` (BR-27; hanya baca, dihitung dari pesanan `SELESAI`; `/api/catalog` menerima `delivery_date` dan memakai horizon BR-26).** |
| **S7** Perencana rute | `domain/routing.py` deterministik (maks. 6 stop, BR-11..BR-14, BR-20 `unassigned_items`) **+ layanan rencana otomatis BR-25** (`pickup_deadline`, pengelompokan per `trip_date`, pemicu event, perbarui/buat draf) | 24 Des (buat + tinjau), 25 Des (perbaiki + PR) | Tes kapasitas, pesanan campuran, BR-13, BR-20 lolos |
| **S8a** Kerangka agen | Tool calling, adapter LLM (`GEMINI_MODEL`, fallback), `generate` (+`instruction`), `approve`, `reject` (aksi cadangan deterministik), log `ai_tool_logs`; **tugas latar belakang LLM**: ringkasan rekomendasi alokasi (hanya memilih rute `feasible` dalam `tie_margin_percent`) dan penjelasan rencana otomatis; `generate` sebagai "Susun Ulang" (`replace_recommendation_id`) | 25 Des (buat + tinjau), 26 Des (perbaiki + PR) | Rencana terbentuk dengan `tool_calls`; LLM mati → `is_fallback_mode: true` |
| **S8b** Siklus perjalanan + operasional | `dispatch` (mode ketat), penyelesaian stop via `advance-time` dan evaluasi malas, `arrived_at`, rencana `SELESAI` saat truk kembali, `GET /api/operations` | 25 Des (buat + tinjau), 26 Des (perbaiki + PR) | Trip berjalan s.d. `arrived_at` → `confirm-receipt` |
| **S9** ML + penguatan | Model koreksi ML opsional (fallback Q10), tes e2e demo, `openapi.json`, penguatan deploy, `README.md` 9 bagian, video demo 90 dtk–3 mnt | 26 Des (buat, tinjau, perbaiki, PR) | Siap *smoke test* juri tanpa login |
| Finalisasi | Pengujian menyeluruh backend; malamnya digabung dengan frontend untuk pengecekan ujung ke ujung | 27 Des | Demo berjalan dari frontend |
| Uji & dokumen | Pengujian, bimbingan, proposal, poster, surat orisinalitas, pitch deck, video demo, latihan Q&A | 28 Des–6 Jan | Semua berkas terkumpul sebelum 6 Jan 23.59 WIB |

**Paling rawan molor:** S6 (banyak endpoint + state machine, dijadwalkan bersama S7 dalam 24–25 Des), S8a/S8b (adapter LLM + siklus trip dalam 25–26 Des), S7 (BR-11, 13, 14, 20). Jika satu irisan lewat 1 hari, pangkas sesuai §4 sebelum menggeser irisan berikutnya.

## 4. Prioritas Pemangkasan Jika Tertinggal
Urutan yang dipangkas lebih dulu: `offline-sale` → pilihan rute oleh LLM pada rekomendasi alokasi (tetap skor deterministik + `summary`) → `savings_vs_separate_trips_percent` → BMKG riil (fallback statis tetap) → *reject* berbasis LLM (tetap aksi cadangan deterministik) → `reweigh` (pindah ke setelah freeze) → ML koreksi S9 (tetap pakai Q10 murni). **Inti yang tidak dipangkas:** nota petani dan ringkasan dampak (BR-27, sangat murah dan inti misi proyek), umur simpan Q10, *hard floor* BR-01, perencana rute deterministik, agen + *Human-in-the-Loop*, `REGULER`/`PRE_ORDER` `wa.me`, dan `confirm-receipt`.

## 5. Ketergantungan dari Tim Lain
| Dari | Kebutuhan | Target |
|---|---|---|
| **Aris (FE)** | Sinkronisasi UI dengan `API_CONTRACT.md` v5.0 mandiri (alur Input Setoran 3 langkah: setoran, harga + `price-preview`, rekomendasi alokasi; kartu rencana otomatis di Beranda; tombol "Kirim Pengajuan" untuk pre-order, lead time per kategori, `PRE_ORDER` `wa.me`, banner `hub_advisory`, Menu Operasional 4 sub-menu, `confirm-receipt` setelah `arrived_at`, `instruction`, `demo/reset`) | Mulai S4 (22 Des) |
| **Nana (UI/UX)** | Layar penentuan harga (floor, rekomendasi, harga final, jadwal flash sale, persetujuan petani), banner advisory stok, 4+1 status pesanan, Menu Operasional, Poster 4:5 + QR tanpa login, label "pembayaran disimulasikan" | 21–28 Des |
| **Yogi (Riset)** | Mengisi `source` dan `status: validated` di `domain_params.yaml` dan `route_matrix.yaml`: umur simpan (basis per kematangan, Q10), `flash_sale_threshold_hours`, `min_remaining_on_arrival_hours`, `sangat_matang_max_hours_at_hub`, `transit_shelf_life_loss_hours`, `max_hours_before_cold_storage`, harga ekspor per grade, jadwal serah ekspor, lead time per kategori, rumus rekomendasi, mekanisme kenaikan harga bila `< floor`, riwayat/asumsi *forecast* penjualan premium + tier diskon, tarif truk, tarif *cold storage*, matriks jarak Bali, kode BMKG | S2–S3 (20–21 Des) |
