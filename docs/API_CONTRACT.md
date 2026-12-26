# COLDCHAIN OS: KONTRAK API v5.0 FINAL (Sumber Kebenaran Backend, Mandiri)

- **Dari:** Parama (Backend & ML). **Untuk:** Aris (Frontend), Nana (UI/UX), Yogi (Riset & Parameter), dan agen coding.
- **Status:** **FINAL v5.0, revisi mandiri 19 Des 2026.** Dokumen ini berdiri sendiri dan menggantikan v4.0/v4.1 serta draf v5.0 sebelumnya. Tidak perlu membuka versi lama. **Rev. 4 (20 Des)** menegaskan hub sebagai **kelompok tani** (kas kelompok), menjadikan nota petani dan ringkasan dampak (`GET /api/farmer-statements`, `GET /api/impact-summary`) bagian inti, serta menyelaraskan lead time dengan sumber stok (BR-26, BR-27). **Rev. 2 (19 Des malam)** menambah alur input setoran dua langkah, penentuan harga (`price-preview`), jadwal harga flash sale yang disetujui petani sekali di muka, advisory batas simpan `SANGAT_MATANG`, penjualan offline, dan lead time per kategori. **Rev. 3 (20 Des dini hari)** menambah Rekomendasi Alokasi Batch (BR-24), aturan umur layak jual (BR-23), rencana pengiriman otomatis oleh sistem (BR-25), dan label pre-order "Kirim Pengajuan".
- **Base URL lokal:** `http://localhost:8000`, semua endpoint berawalan `/api`. Dokumentasi interaktif: `/docs`.
- **Status angka domain:** seluruh angka suhu, umur simpan, ambang `FLASH_SALE`, harga, persentase susut, tarif, dan jarak masih **DUMMY** sampai divalidasi Yogi di `backend/config/domain_params.yaml` dan `backend/config/route_matrix.yaml`.
- Setiap perubahan kontrak ditulis di file ini **sebelum** kode diubah, lalu diumumkan ke Aris dan Nana.

---

## Perubahan 25–26 Des 2026 (branch `feat/s6-s7`): baca ini dulu

Cari tanda `[UBAH S7]`, `[UBAH audit S6–S7]`, dan `[UBAH batal]` untuk rinciannya.

### Yang perlu disesuaikan frontend

| # | Perubahan | Tugas frontend | Rincian |
|---|---|---|---|
| 1 | **Baru:** `POST /api/orders/{order_id}/cancel` | Sambungkan tombol "Batalkan Pesanan"; tampilkan hanya bila `delivery_status` `MENUNGGU_NEGOSIASI` atau `SEDANG_DISIAPKAN` dan `trip_recommendation_id` `null` | §6.4 |
| 2 | **Baru:** `delivery_status` `DIBATALKAN` | Label "Pesanan Dibatalkan"; jangan anggap pesanan aktif; `tracking_steps` hanya 2 langkah | §2, §5.6 |
| 3 | **Baru:** `Order.cancelled_at`, `Order.cancel_reason` | Tampilkan di detail pesanan bila terisi | §5.6 |
| 4 | **Baru:** `capacity_warning` di `GET /api/environment` | Banner bila tidak `null` | §5.8 |
| 5 | `recipient_phone` wajib 8–15 digit, selain itu `422` | Validasi di form checkout | §6.4 |
| 6 | `GET /api/catalog`: kategori yang lead time-nya belum terpenuhi tampil stok 0 (bukan `400`) | Tampilkan sebagai stok habis untuk tanggal itu | §6.4 |
| 7 | `offline-sale` ditolak `400` bila batch sudah masuk rencana; `reweigh` ditolak `400` bila `recorded_location` tidak sama dengan lokasi batch, atau bila `expected_kg` tidak sama dengan berat muatan `trip_stop_cargo_id` | Tampilkan `detail` sebagai pesan error | §6.2 |
| 8 | Pre-order lewat tanggal yang belum penuh muncul di `unassigned_items` | Tampilkan alasan apa adanya | §6.4 |

### Ketersediaan endpoint di backend saat ini

- **Sudah ada:** `health`, semua `batches`, `environment`, `simulate`, `vehicles`, `delivery-locations`, `demo/reset`, `catalog`, `orders` (termasuk `cancel`), `farmer-statements`, `impact-summary`, `GET /api/ai/recommendations`, `generate`, `approve`, `reject`, `dispatch`, `GET /api/operations`.
- **Belum ada (irisan S8b):** agen LLM. `generate` dan `reject` sudah jalan lewat jalur aturan (`is_fallback_mode: true`), dan `instruction` hanya dicatat. Bentuk respons tidak berubah saat LLM dipasang.

### Untuk yang menjalankan backend

Ada migrasi baru `e52a9c7d3b10`. Jalankan `alembic upgrade head` **sebelum** menjalankan kode ini pada database yang sudah ada.

---

## 0. Ringkasan

### 0.1 Konsep inti
1. **Batch stroberi vs batch pengiriman.** `batches` = batch panen fisik (grade dan umur simpan). `trip_recommendations` + `trip_stops` + `orders` = batch pengiriman.
2. **Logistik satu skema:** satu perjalanan truk sewa dua arah (berangkat `OUTBOUND` dan pulang `RETURN`). Rute dihitung kode deterministik; LLM hanya menjelaskan dan merevisi (tidak boleh mengubah angka rute/biaya).
3. **Dua skema pembelian:**
   - `REGULER`: stok cukup, simulasi bayar langsung `LUNAS`, langsung `SEDANG_DISIAPKAN`, wajib lead time per kategori (`min_lead_time_days`: `PREMIUM` 2 hari, `FLASH_SALE` 0 hari, dummy di YAML).
   - `PRE_ORDER`: qty melebihi stok, khusus `PREMIUM`; mulai `MENUNGGU_NEGOSIASI`, kontak lewat tautan `wa.me` + draf pesan otomatis, lalu pengelola menginput kesepakatan via `confirm-negotiation` (multi-item).
4. **Dua siklus terpisah:** siklus **truk** (`trip_recommendations`: selesai saat truk kembali ke hub) dan siklus **pesanan** (`SELESAI` hanya oleh pembeli lewat `confirm-receipt`, setelah `arrived_at` terisi).
5. **Menu Operasional** `GET /api/operations`: 4 sub-menu ala Shopee (*Produk yang Harus Disiapkan*, *Menunggu Dikirim*, *Sedang Dikirim*, *Terselesaikan*), dipetakan dari `delivery_status`.
6. **Input setoran tiga langkah** (draf di frontend; backend menyimpan saat "Lanjutkan" di langkah 2): (1) daftar setoran (petani, grade, tingkat kematangan, jumlah, opsional tanggal serah ekspor; tingkat kematangan = dasar umur simpan awal); (2) penentuan harga **per grade**: harga dasar = biaya produksi + margin → rekomendasi (`price-preview`) → harga final (bebas, tidak di bawah harga dasar) → petani menyetujui harga dan jadwal diskon flash sale sekali di muka; (3) **Rekomendasi Alokasi** per batch (jual langsung / *cold storage* / ekspor) yang diputuskan pengelola (BR-24).
7. **Human-AI di stok:** (a) rekomendasi alokasi per batch (BR-24); (b) *advisory* bila `SANGAT_MATANG` melewati batas simpan di hub (BR-22); (c) aturan umur layak jual (BR-23) yang menahan stok tidak layak keluar dari katalog dan alokasi. Keputusan akhir selalu di pengelola.
8. **Rencana pengiriman dibuat otomatis oleh sistem** (BR-25) dari batas angkut (`pickup_deadline`) tiap batch/pesanan. Pengelola menyetujui, menolak dengan alasan, atau menekan "Susun Ulang" dengan instruksi.
9. **Hub = kelompok tani; kas kelompok.** Hub dikelola oleh kelompok tani (perkumpulan petani stroberi). Petani menerima hak sebesar harga dasar (biaya produksi + margin) untuk kg yang terjual; selisih harga jual di atas harga dasar, dikurangi biaya logistik, menjadi **kas kelompok tani** untuk operasional, logistik, atau dibagikan. **Sistem hanya mencatat dan menampilkan** (nota petani, kas kelompok, ringkasan dampak); cara kelompok memakai atau membagi kas berada di luar sistem (BR-27).

### 0.2 Perubahan pada revisi mandiri ini (dibanding draf v5.0 sebelumnya)
- `[BARU]` Kontrak mandiri: skema `AiRecommendation`, semua request/response, dan siklus perjalanan ditulis lengkap.
- `[BARU]` §4 **State machine pesanan** eksplisit (termasuk transisi sistem, pesanan campuran, dan pesanan `RETURN` murni).
- `[UBAH]` **BR-15:** "muatan HUB" didefinisikan lewat ada tidaknya baris `LOAD` di stop `HUB`, bukan lewat `delivery_leg`.
- `[UBAH]` **BR-19:** invarian memakai Σ **semua** baris alokasi (termasuk pesanan `SELESAI`); baris alokasi tidak pernah dihapus. *Top-up* FEFO **dibuang**. Surplus timbang **ditolak**. Subtotal dihitung dari `actual_kg`.
- `[UBAH]` `PATCH .../status` ke `SIAP_DIKIRIM` mensyaratkan alokasi penuh (selaras BR-20).
- `[BARU]` Aturan pembulatan rupiah (BR-14) dan *backfill* alokasi `PRE_ORDER` (BR-16).
- `[KEMBALI]` `POST /api/demo/reset` dan field `instruction` pada `generate` (dari v4.1) dipulihkan.
- `[PERBAIKAN]` Contoh `Batch` v5.0 sebelumnya melanggar invarian (`available_kg 24.5`); sudah dikoreksi ke `25.0`.
- `[BARU]` `order_items.actual_qty_kg` (null sampai ada timbang ulang) dan `trip_stops[].stop_id`.

**Rev. 2 (keputusan 19 Des malam):**
- `[BARU]` `POST /api/batches/price-preview` **wajib** (sebelumnya opsional).
- `[UBAH]` `POST /api/batches`: wajib `production_cost_per_kg` + `farmer_margin_per_kg` (floor = jumlahnya), `normal_price_per_kg` = harga final (opsional, default rekomendasi), `farmer_price_confirmed`, dan `storage_route` opsional untuk `SIAP_EKSPOR`.
- `[BARU]` Batch memuat `flash_sale_schedule` (disetujui petani di muka, BR-21), `farmer_price_confirmed_at`, `total_offline_sold_kg`, `hub_advisory`.
- `[BARU]` `POST /api/batches/{id}/offline-sale` (BR-22). *(`move-to-cold-storage` dari Rev. 2 digantikan `routing-decisions` pada Rev. 3.)*
- `[UBAH]` `PATCH .../price` wajib `farmer_price_confirmed: true`.
- `[UBAH]` BR-17 lead time per kategori; BR-19 invarian menambah `total_offline_sold_kg`; BR-03/BR-04 dilonggarkan.

**Rev. 4 (keputusan 20 Des pagi):**
- `[UBAH]` BR-09: `hub_net_margin` = tambahan **kas kelompok tani** (hub dikelola kelompok tani).
- `[BARU]` **BR-26 lead time vs sumber stok:** stok katalog dihitung pada tanggal kirim paling awal per kategori; `LANGSUNG_JUAL` diuji pada horizon lead time kategori. Konsekuensi: `CUKUP_MATANG` praktis lewat `COLD_STORAGE`; `LANGSUNG_JUAL` praktis untuk `SANGAT_MATANG`.
- `[BARU]` **BR-27 nota petani, kas kelompok, ringkasan dampak:** `GET /api/farmer-statements`, `GET /api/impact-summary`; `farmer_receipt_preview_optional` pada `Order` **dihapus** (digantikan nota petani).
- `[UBAH]` `GET /api/catalog` menerima query opsional `delivery_date`; `savings_vs_separate_trips_percent` tetap boleh `null`, tetapi nota petani dan ringkasan dampak **tidak** masuk daftar pangkas.

**Rev. 3 (keputusan 20 Des dini hari; menggantikan bagian Rev. 2 yang bertentangan):**
- `[BARU]` **Rekomendasi Alokasi Batch (BR-24):** status batch `MENUNGGU_KEPUTUSAN_ALOKASI`, objek `routing_recommendation`, endpoint `POST /api/batches/routing-decisions`. **Menggantikan** field `storage_route` pada input setoran dan endpoint `move-to-cold-storage`.
- `[BARU]` **BR-23 umur layak jual:** `is_sellable`, `sellable_until`; stok tidak layak keluar dari katalog dan alokasi FEFO.
- `[BARU]` **BR-25 rencana otomatis:** `pickup_deadline`, `export_handover_date` (opsional di setoran), `trip_recommendations.created_by`/`trigger`, `generate.replace_recommendation_id` ("Susun Ulang").
- `[UBAH]` Batch `EKSPOR` tidak lagi dipaksa berharga floor; semua batch menyimpan harga final dan konfirmasi petani. `farmer_price_confirmed` wajib untuk semua batch.
- `[UBAH]` Batas simpan `SANGAT_MATANG` di hub: 4 jam (dummy). Pre-order: tombol checkout berlabel **"Kirim Pengajuan"**.

---

## 1. Konvensi Umum

| Hal | Aturan |
|---|---|
| Key JSON | `snake_case` |
| Uang | Rupiah (`integer`), **tidak pernah float**. Pembulatan: `ROUND_HALF_UP` ke rupiah utuh |
| Berat (`kg`) | Disimpan `Numeric(10, 2)` (`Decimal` di Python), dikirim sebagai angka desimal murni di JSON (`14.5`, bukan `"14.50"`) |
| Suhu, jam, km | Angka murni (`float`) |
| Waktu | ISO 8601 WITA: `"2026-12-21T07:30:00+08:00"`. Tanggal saja: `"2026-12-21"`. Jam di `tracking_steps`: `"10:20"` |
| Jam acuan | Semua waktu "sekarang" memakai `clock.now()` (jam simulasi), bukan `datetime.now()` |
| CORS | Izinkan `http://localhost:5173` dan domain *deploy* frontend |
| Autentikasi | Tidak ada di MVP (syarat lomba: demo dan QR Poster terbuka tanpa login). Pengalih mode Hub/Pembeli hanya di frontend |
| Format error | Selalu `{"detail": "<string Bahasa Indonesia>"}`. `400` aturan bisnis, `404` tidak ditemukan, `422` validasi input, `500` error internal aman |
| Nomor telepon dummy | Format `0812000000xx`; backend menormalisasi ke `628...` saat membangun `whatsapp_url` |

```json
{ "detail": "Harga jual tidak boleh di bawah harga dasar petani (Rp35.000)." }
```

---

## 2. Enum

| Nama | Nilai |
|---|---|
| `grade` | `A`, `B` |
| `maturity_level` | `SANGAT_MATANG`, `CUKUP_MATANG`, `SIAP_EKSPOR` |
| `storage_route` | `COLD_STORAGE`, `LANGSUNG_JUAL`, `EKSPOR`, `null` (sebelum diputuskan) |
| `category` | `PREMIUM`, `FLASH_SALE`, `null` (untuk `EKSPOR`) |
| `status` (batch) | `MENUNGGU_KEPUTUSAN_ALOKASI`, `MENUNGGU_LOGISTIK`, `DALAM_PENGIRIMAN_KE_COLD_STORAGE`, `TERSEDIA_DI_KATALOG`, `HABIS_TERJUAL`, `DIALOKASIKAN_EKSPOR`, `DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR`, `DISERAHKAN_KE_ARMADA_EKSPOR` |
| `current_location` | `HUB`, `DALAM_PERJALANAN`, `COLD_STORAGE`, `ARMADA_EKSPOR`, `PEMBELI` |
| `price_source` | `AUTO`, `MANUAL` |
| `monitoring_phase_1_outside.source` | `BMKG_API`, `STATIC_FALLBACK` |
| `prediction_method` | `RANDOM_FOREST`, `Q10_FORMULA` |
| `status` (rekomendasi/perjalanan) | `MENUNGGU_PERSETUJUAN`, `DIREVISI_AI`, `DISETUJUI`, `BERJALAN`, `SELESAI`, `DITOLAK` |
| `leg` | `OUTBOUND`, `RETURN` |
| `stop_type` / `location_type` | `HUB`, `PEMBELI`, `COLD_STORAGE`, `ARMADA_EKSPOR` |
| `stop.status` | `MENUNGGU`, `SELESAI` |
| `cargo_type` | `KE_PEMBELI`, `KE_COLD_STORAGE`, `KE_ARMADA_EKSPOR`, `DARI_COLD_STORAGE_KE_PEMBELI` |
| `cargo action` (internal DB) | `LOAD`, `UNLOAD` (di JSON dinyatakan lewat `loads[]` / `unloads[]`) |
| `tool_calls[].status` | `OK`, `FALLBACK`, `ERROR` |
| `discussion_history[].role` | `HUB`, `AI` |
| `buyer_type` | `HOTEL_RITEL`, `KAFE_BAKERY`, `DAPUR_MBG`, `LAINNYA` |
| `order_type` | `REGULER`, `PRE_ORDER` |
| `payment_status` | `LUNAS`, `MENUNGGU_KESEPAKATAN` |
| `delivery_status` | `MENUNGGU_NEGOSIASI`, `SEDANG_DISIAPKAN`, `SIAP_DIKIRIM`, `SEDANG_DIKIRIM`, `SELESAI`, `DIBATALKAN` **[UBAH batal]** |
| `category_code` | `PREMIUM_GRADE_A`, `PREMIUM_GRADE_B`, `FLASH_SALE_GRADE_A`, `FLASH_SALE_GRADE_B` |
| `recorded_location` | `HUB`, `COLD_STORAGE` |
| `shrinkage_reason` | `PENYUSUTAN_ALAMI`, `RUSAK_SORTIR`, `KOREKSI_TIMBANG` (hanya koreksi ke bawah) |
| `hub_advisory` | `SEGERA_PINDAH_COLD_STORAGE`, `null` |
| `routing_decision_status` | `MENUNGGU_KEPUTUSAN`, `DISETUJUI`, `DIUBAH` |
| `routing_recommendation.analysis_status` | `MENUNGGU`, `SELESAI`, `FALLBACK` |
| `routing_recommendation.options[].risk` | `RENDAH`, `SEDANG`, `TINGGI` |
| `created_by` (rekomendasi) | `SISTEM`, `PENGELOLA` |
| `trigger` (rekomendasi) | `ALOKASI_BATCH`, `PESANAN`, `WAKTU`, `MANUAL` |

**Label tampilan `delivery_status` (UI):**
- `MENUNGGU_NEGOSIASI` → "Pengajuan Terkirim, Menunggu Negosiasi" (tombol checkout `PRE_ORDER` berlabel **"Kirim Pengajuan"**, bukan "Bayar")
- `SEDANG_DISIAPKAN` → "Pesanan Sedang Disiapkan"
- `SIAP_DIKIRIM` → "Pesanan Siap Dikirim"
- `SEDANG_DIKIRIM` → "Pesanan dalam Proses Pengiriman" (jika `arrived_at != null`, tambahkan sub-label "Telah tiba, menunggu konfirmasi pembeli")
- `SELESAI` → "Pesanan Selesai"
- `DIBATALKAN` → "Pesanan Dibatalkan" **[UBAH batal]** (tidak tampil di sub-menu Operasional)

**Pemetaan sub-menu Operasional:** *Produk yang Harus Disiapkan* = `SEDANG_DISIAPKAN`; *Menunggu Dikirim* = `SIAP_DIKIRIM`; *Sedang Dikirim* = `SEDANG_DIKIRIM`; *Terselesaikan* = `SELESAI`. (`MENUNGGU_NEGOSIASI` tampil di tab Negosiasi, bukan di Operasional.)

**Label UI `maturity_level` (nilai enum tidak berubah):** `SANGAT_MATANG` → "Sangat Matang"; `CUKUP_MATANG` → "Matang"; `SIAP_EKSPOR` → "Cukup Matang (siap ekspor)".

---

## 3. Aturan Bisnis (BR-01 s.d. BR-27)

| ID | Aturan |
|---|---|
| BR-01 | **Hard floor mutlak.** Harga dasar `floor_price_per_kg = production_cost_per_kg + farmer_margin_per_kg`. `recommended_price_per_kg >= floor_price_per_kg`. Jika diskon menyentuh batas, backend menahan (*clamp*) harga di floor dan mengisi `is_at_floor_price: true`. Harga manual di bawah floor ditolak `400`. Batch yang dialokasikan ke `EKSPOR` tetap menyimpan harga final yang sudah dikonfirmasi petani (tidak dipaksa ke floor); batch itu hanya tidak tampil di katalog. Harga kesepakatan `PRE_ORDER` juga diuji terhadap floor batch yang dialokasikan (lihat BR-16). |
| BR-02 | **Kategori dinamis dari YAML.** `remaining_shelf_life_hours > flash_sale_threshold_hours` = `PREMIUM`; `<=` = `FLASH_SALE` (default dummy `96` jam). Saat `price_source == "AUTO"`: `PREMIUM` memakai `normal_price_per_kg`; `FLASH_SALE` memakai harga tier pada `flash_sale_schedule` batch (BR-21): tier dengan `max_hours` terkecil yang `>=` sisa jam, tetap `>= floor`. |
| BR-03 | `SANGAT_MATANG`: rute yang diizinkan `LANGSUNG_JUAL` (langsung `FLASH_SALE`, tersedia di katalog dari hub) atau `COLD_STORAGE`; yang dipilih ditetapkan pengelola lewat Rekomendasi Alokasi (BR-24). Setelah melewati batas simpan di hub, sistem hanya memberi *advisory* (BR-22). |
| BR-04 | `SIAP_EKSPOR`: rute yang diizinkan `EKSPOR` atau `COLD_STORAGE` (ditetapkan lewat BR-24). Pada `EKSPOR`: `category = null`, tidak muncul di katalog, diangkut ke titik serah armada ekspor pada leg berangkat. Pada `COLD_STORAGE`: diperlakukan seperti `CUKUP_MATANG` dengan basis umur simpan `SIAP_EKSPOR`. `CUKUP_MATANG`: rute yang diizinkan `COLD_STORAGE` atau `LANGSUNG_JUAL`. |
| BR-05 | Rekomendasi AI tidak mengubah status final sebelum `approve`. Perjalanan baru mulai setelah `dispatch`. |
| BR-06 | Umur simpan dihitung dua fase: pra-*cold storage* (suhu BMKG/fallback; `hours_outside` memakai ETA stop *cold storage* pada rencana, lalu waktu aktual setelah berjalan), lalu di dalam *cold storage* (suhu fasilitas). |
| BR-07 | `grade` dan `maturity_level` adalah dua atribut terpisah. |
| BR-08 | Setiap pemanggilan *tool* agen dicatat di `tool_calls` dan tabel `ai_tool_logs`, lalu ditampilkan di UI. |
| BR-09 | `hub_net_margin_per_kg = recommended_price_per_kg - floor_price_per_kg - estimated_logistics_and_storage_cost_per_kg`. Boleh negatif; UI memberi peringatan. Nilai ini adalah tambahan **kas kelompok tani** per kg (hub dikelola kelompok tani); petani tetap menerima `floor_price_per_kg` untuk kg yang terjual (BR-27). |
| BR-10 | **Rahasia harga dasar.** `/api/catalog` tidak boleh menampilkan `floor_price_per_kg`, `upper_bound_price_per_kg`, `production_cost_per_kg`, maupun `farmer_margin_per_kg`. |
| BR-11 | Satu pesanan dikirim dalam **satu stop**. Alokasi campuran (hub + *cold storage*) = stop di leg `RETURN`; stok hub ikut sepanjang perjalanan; beri `warnings` bila sisa umur saat tiba di bawah batas minimum (YAML). |
| BR-12 | Muatan di setiap titik perjalanan tidak boleh melebihi `vehicle.capacity_kg`. |
| BR-13 | Pesanan yang diambil saat pulang hanya dari stok yang sudah tercatat di *cold storage* **sebelum** rencana dibuat. Stok yang baru dibongkar pada trip yang sama tidak dipakai. |
| BR-14 | Biaya trip = `base_fee + per_km_fee × total_distance_km` (integer rupiah), dibagi ke muatan **proporsional berat**, ditanggung hub. **Pembulatan:** `ROUND_HALF_UP`; sisa selisih pembulatan dibebankan ke baris terakhir agar jumlah tepat sama dengan `total_cost`. Subtotal pesanan = `ROUND_HALF_UP(kg × price_per_kg)`. |
| BR-15 | **Transisi pesanan & `dispatch` mode ketat.** Lihat tabel state machine di §4.1. Ringkas: `REGULER` langsung `LUNAS` + `SEDANG_DISIAPKAN`; `SEDANG_DISIAPKAN → SIAP_DIKIRIM` manual oleh pengelola. **"Pesanan muatan HUB" = pesanan yang punya minimal satu baris `LOAD` di stop `HUB` pada rencana tersebut** (bukan berdasarkan `delivery_leg`). `dispatch` ditolak `400` bila ada pesanan muatan HUB yang belum `SIAP_DIKIRIM`. Pesanan tanpa muatan HUB (murni dari *cold storage*) tidak memblokir `dispatch`. Stop `PEMBELI` selesai otomatis saat `clock.now() >= eta` dan mengisi `orders.arrived_at`. `SELESAI` hanya oleh **pembeli** via `confirm-receipt`, dan hanya setelah `arrived_at` terisi. |
| BR-16 | **Pre-Order & negosiasi.** Jika ada item `qty_kg > available_stock_kg`, pesanan menjadi `PRE_ORDER`; **seluruh item** harus `PREMIUM` (jika ada `FLASH_SALE`, `400`). Tidak ada alokasi saat dibuat. Kontak lewat `https://wa.me/<recipient_phone ternormalisasi>?text=<draf>` (bukan Meta Cloud API). `confirm-negotiation` wajib memuat **semua** item pesanan; harga kesepakatan diuji terhadap floor tertinggi batch aktif kategori itu, dan saat alokasi hanya batch dengan floor `<=` harga kesepakatan yang dipakai. Alokasi FEFO dicoba saat konfirmasi; kekurangan boleh tetap kosong (alokasi parsial diperbolehkan). **Backfill:** setiap kali sebuah batch menjadi `TERSEDIA_DI_KATALOG` (stop bongkar *cold storage* selesai) atau stok bertambah, sistem melengkapi alokasi `PRE_ORDER` terkonfirmasi yang masih kurang dan **belum** masuk rencana aktif, urut `created_at` terlama dulu. `PRE_ORDER` `MENUNGGU_NEGOSIASI` tidak ditarik perencana rute. |
| BR-17 | **Lead time per kategori.** `REGULER`: `delivery_date >= tanggal(clock.now()) + min_lead_time_days`, dengan `min_lead_time_days` per kategori dari YAML (dummy: `PREMIUM` 2 hari, `FLASH_SALE` 0 hari karena stok flash sale berumur pendek). Pesanan berisi beberapa kategori memakai nilai **terbesar**. `PRE_ORDER`: `requested_delivery_date` bebas; tanggal kirim final = `agreed_delivery_date`. |
| BR-18 | **Harga rekomendasi (menunggu mekanisme final Yogi).** `upper_bound_price_per_kg = (P_premium × p_premium) + (P_flash × p_flash) − C_logistik − C_operasional`. `P_premium` = harga pasar stroberi periode sebelumnya per grade (YAML); `P_flash = P_premium × (1 − p_flash_reference_discount_percent/100)`; `p_premium` = prakiraan persentase premium terjual dari **simple exponential smoothing** atas riwayat penjualan (YAML, dummy); `p_susut` tetap (YAML); `p_flash = 1 − p_premium − p_susut`. Hasil `upper_bound` = **harga rekomendasi premium** untuk pengelola. **Pengecekan floor:** bila `upper_bound < floor_price_per_kg`, sistem menaikkan `P_premium` (dan otomatis `P_flash`) bertahap (`price_escalation`: langkah % dan maksimum iterasi di YAML, placeholder) lalu menghitung ulang sampai `upper_bound >= floor`; bila iterasi habis, `is_feasible: false`, rekomendasi dinaikkan ke floor, dan beri peringatan. Mekanisme kenaikan yang lebih realistis sedang dicari Yogi (hanya isi fungsi, bukan kontrak). Alur: batas bawah (floor) → rekomendasi → harga final (`normal_price_per_kg`). Harga final bebas (sama, lebih rendah, atau lebih tinggi dari rekomendasi); **satu-satunya batas keras adalah floor** (BR-01); di atas rekomendasi hanya `warnings`. Kolom `upper_bound_price_per_kg` dan `flash_sale_price_per_kg` di `batches` *nullable*. |
| BR-19 | **Timbang ulang (*reweigh*).** **Invarian:** `weight_kg = available_kg + Σ(semua baris order_item_allocations batch itu, termasuk pesanan SELESAI) + total_shrinkage_kg + total_offline_sold_kg`. Baris alokasi **tidak pernah dihapus**. Aturan: (a) `actual_kg <= expected_kg` (surplus ditolak `400`) dan `shrinkage_kg = expected_kg - actual_kg > 0`; (b) **tanpa `order_id` (stok bebas):** `available_kg -= shrinkage_kg`, `total_shrinkage_kg += shrinkage_kg`; (c) **dengan `order_id`:** `order_item_allocations.qty_kg -= shrinkage_kg`, `total_shrinkage_kg += shrinkage_kg`, `available_kg` **tidak** disentuh; (d) *top-up* FEFO **tidak ada** di MVP; (e) `order_items.actual_qty_kg` diperbarui, subtotal dan `total_amount` dihitung ulang dari berat aktual (`qty_kg` tetap jumlah yang dipesan); (f) `shortage_kg` = kekurangan terhadap jumlah dipesan (sama dengan `shrinkage_kg` bila ada `order_id`, `0` bila stok bebas), dikeluarkan sebagai peringatan, **tanpa *refund*** (karena tagihan sudah disesuaikan). Semua hitungan memakai `Decimal` dikuantisasi `0.01` di service, dijumlahkan di Python. |
| BR-20 | **Filter perencana rute (S7).** `generate` hanya merutekan pesanan `SEDANG_DISIAPKAN`/`SIAP_DIKIRIM` yang **seluruh item-nya teralokasi penuh**. `MENUNGGU_NEGOSIASI` diabaikan; `PRE_ORDER` terkonfirmasi tanpa alokasi penuh masuk `unassigned_items` tanpa menggagalkan `generate`. |
| BR-21 | **Jadwal harga flash sale disetujui petani di muka.** Saat setoran (non-`EKSPOR`), sistem membuat `flash_sale_schedule`: untuk tiap tier di YAML `{max_hours, discount_percent, price_per_kg}` dengan `price_per_kg = max(ROUND_HALF_UP(normal_price_per_kg × (1 − discount_percent/100)), floor_price_per_kg)` dan `is_at_floor_price`. Jadwal disimpan sebagai *snapshot* pada batch. Petani menyetujui harga dasar, harga final, dan jadwal ini **sekali** (`farmer_price_confirmed: true`; tanpa login, pengelola mencatat persetujuan setelah menghubungi petani lewat draf `wa.me` dari `price-preview`). Penurunan harga otomatis mengikuti sisa umur **tidak** perlu konfirmasi ulang karena sudah ada di jadwal dan tidak pernah di bawah floor. **Perubahan manual** (`PATCH .../price`) wajib `farmer_price_confirmed: true` lagi. |
| BR-22 | **Advisory batas simpan `SANGAT_MATANG` (Human-AI).** Batch `SANGAT_MATANG` berstatus `TERSEDIA_DI_KATALOG`, `current_location = HUB`, `available_kg > 0`, yang `clock.now() − intake_time >= sangat_matang_max_hours_at_hub` (YAML) mendapat `hub_advisory = SEGERA_PINDAH_COLD_STORAGE` + `hub_advisory_message`. Sistem **hanya menyarankan**. Pengelola memilih: (a) `routing-decisions` ke `COLD_STORAGE`; (b) tidak melakukan apa-apa (tetap menunggu pembeli); (c) `offline-sale` (catat penjualan langsung/offline). Pemindahan otomatis di `generate` **tidak** ada di MVP. |
| BR-23 | **Umur layak jual (aturan keras).** Sisa umur terproyeksi pada waktu antar, dikurangi `transit_shelf_life_loss_hours` (YAML), harus `>= min_remaining_on_arrival_hours`. Batch yang tidak memenuhi: `is_sellable: false`, tidak dihitung dalam stok katalog, tidak dialokasikan FEFO, dan rute yang bergantung padanya `feasible: false` (blocker). `sellable_until` = waktu saat batch berhenti layak (laju kuras suhu ruang untuk stok di hub, suhu fasilitas untuk stok di *cold storage*). Pesanan `REGULER` hanya boleh dialokasikan dari batch yang proyeksi sisa umurnya pada `delivery_date` + `default_delivery_time` (YAML) masih memenuhi syarat; jika tidak `400` `"Stok layak jual untuk tanggal kirim tersebut tidak mencukupi."`. Pengelola tetap memutuskan nasib stok yang tidak layak (mis. `offline-sale`). |
| BR-24 | **Rekomendasi Alokasi Batch (Human-AI).** Batch baru berstatus `MENUNGGU_KEPUTUSAN_ALOKASI` dan `routing_decision_status = MENUNGGU_KEPUTUSAN`; **tidak masuk katalog atau rencana sampai diputuskan**. Sistem menghitung `routing_recommendation` secara deterministik: rute yang diizinkan per kematangan (YAML `allocation.allowed_routes`), `feasible` (BR-23 dan blocker lain), `projected_remaining_hours_at_sale` (BR-26: `LANGSUNG_JUAL` diproyeksi pada `intake_time + min_lead_time_days[kategori batch saat setoran]` di suhu hub; `COLD_STORAGE` pada horizon yang sama di suhu fasilitas setelah transit), `estimated_net_margin_per_kg`, `risk`, dan skor. **Pagar:** rute `feasible: false` tidak boleh direkomendasikan maupun dipilih. LLM (latar belakang, dengan *timeout* dan *fallback*) hanya boleh memilih di antara rute `feasible: true` yang skornya selisih `<= tie_margin_percent` dari yang terbaik, dan menulis `summary`; bila gagal dipakai skor tertinggi (`analysis_status: FALLBACK`). Pengelola memutuskan lewat `POST /api/batches/routing-decisions` (boleh sama atau berbeda dari rekomendasi; `reason` opsional dan dicatat). Keputusan ulang diizinkan hanya bila batch berada di hub, belum masuk rencana, dan tanpa alokasi ke pesanan yang belum `SELESAI`. |
| BR-25 | **Rencana pengiriman otomatis.** Sistem (bukan pengelola) menyusun draf rencana. Tiap batch dan pesanan punya **`pickup_deadline`** (batas angkut): ke pembeli = `delivery_date` + `route_delivery_deadline` (YAML, batas paling lambat pesanan tiba; terpisah dari `default_delivery_time` yang dipakai BR-23) − waktu tempuh; ke *cold storage* = `intake_time + max_hours_before_cold_storage` (YAML), atau segera bila sudah lewat; ke ekspor = `export_handover_date` + `export_handover_time` (YAML) − waktu tempuh. `export_handover_date` default = tanggal(`intake_time`) + `export_default_handover_days` (YAML). Item yang belum masuk rencana aktif dengan `pickup_deadline <= clock.now() + planning_horizon_hours` (YAML) dikelompokkan per `trip_date = tanggal(pickup_deadline)`. **Pemicu:** keputusan alokasi tersimpan, pesanan dibuat atau dikonfirmasi, `advance-time`, `demo/reset`. Bila draf `MENUNGGU_PERSETUJUAN` untuk tanggal itu sudah ada, draf yang sama diperbarui (entri `AI` di `discussion_history`); bila rencana sudah `DISETUJUI`, dibuat draf baru. Draf tampil sebagai kartu keputusan di Beranda. Penjelasan LLM dibuat di latar belakang (rute dan biaya tetap deterministik). "Susun Ulang" = `generate` dengan `instruction`. BR-01 dan BR-11..BR-14 tidak bisa dilanggar. |
| BR-26 | **Lead time mengikuti sumber stok.** Stok yang tampil di katalog dan yang boleh dialokasikan dihitung pada **tanggal kirim paling awal per kategori** (`hari ini + min_lead_time_days[kategori]`, BR-17), diuji dengan BR-23. Akibatnya: `PREMIUM` (H+2) hanya terpenuhi dari stok *cold storage* (atau `PRE_ORDER` dari panen mendatang); stok yang disimpan di suhu hub tidak lolos untuk H+2. `FLASH_SALE` (lead time 0) dilayani dari stok hub pada hari yang sama. Rekomendasi Alokasi (BR-24) memakai horizon yang sama, sehingga untuk `CUKUP_MATANG` rute `LANGSUNG_JUAL` bernilai `feasible: false` pada angka dummy dan `COLD_STORAGE` yang direkomendasikan; rute tersebut tetap tercantum di `allowed_routes` agar dapat berubah bila Yogi mengubah parameter. Pengelola tetap memutuskan nasib stok tidak layak (mis. `offline-sale`). |
| BR-27 | **Nota petani, kas kelompok, ringkasan dampak (hanya pencatatan).** Dasar: hanya kg **terjual online** pada pesanan `SELESAI` (berat `actual_kg`); `offline-sale` tidak mencatat harga sehingga tidak masuk nilai uang. `farmer_payable_amount` per petani = Σ (`sold_kg` × `floor_price_per_kg` batch asal). `gross_revenue` = Σ subtotal pesanan `SELESAI`. `kas_kelompok_tani.gross_surplus` = `gross_revenue − farmer_payable_total`; `.logistics_cost_total` = Σ `metrics.total_cost` rencana `SELESAI` (0 bila belum ada); `.net` = surplus bruto dikurangi biaya logistik (boleh negatif). `food_loss_rate_percent` = `total_shrinkage_kg / intake_kg × 100`; `food_loss_avoided_kg` = `intake_kg × (baseline_food_loss_rate_percent − food_loss_rate_percent) / 100` (minimal 0; baseline dari YAML `impact`, **estimasi simulasi**). Sistem tidak memutuskan pembagian kas; kelompok tani mengaturnya sendiri. Semua angka diberi label "estimasi berdasarkan data simulasi". |
---

## 4. State Machine & Siklus

### 4.1 Status pesanan (`delivery_status`)

| # | Peristiwa | Dari | Ke | Aktor | Syarat / catatan |
|---|---|---|---|---|---|
| 1 | `POST /api/orders` (`REGULER`) | (baru) | `SEDANG_DISIAPKAN` | Sistem | `payment_status = LUNAS`; stok cukup; lead time per kategori (BR-17); alokasi FEFO; `available_kg` berkurang |
| 2 | `POST /api/orders` (`PRE_ORDER`) | (baru) | `MENUNGGU_NEGOSIASI` | Sistem | `payment_status = MENUNGGU_KESEPAKATAN`; tanpa alokasi; `whatsapp_url` dibuat |
| 3 | `confirm-negotiation` | `MENUNGGU_NEGOSIASI` | `SEDANG_DISIAPKAN` | Pengelola | `payment_status = LUNAS`; alokasi FEFO dicoba (boleh parsial/kosong) |
| 4 | `PATCH .../status` | `SEDANG_DISIAPKAN` | `SIAP_DIKIRIM` | Pengelola | Wajib teralokasi penuh, jika tidak `400`. Mengisi `ready_to_ship_at` |
| 5 | `dispatch` rencana | `SIAP_DIKIRIM` | `SEDANG_DIKIRIM` | Sistem | Untuk pesanan yang punya baris `LOAD` di stop `HUB` (termasuk pesanan campuran). Mengisi `dispatched_at` |
| 6 | Stop `COLD_STORAGE` (muat) selesai | `SEDANG_DISIAPKAN` atau `SIAP_DIKIRIM` | `SEDANG_DIKIRIM` | Sistem | Untuk pesanan yang dimuat di stop itu dan belum `SEDANG_DIKIRIM`. Pesanan `RETURN` murni tidak wajib melewati `SIAP_DIKIRIM` |
| 7 | Stop `PEMBELI` selesai (`clock.now() >= eta`) | `SEDANG_DIKIRIM` | `SEDANG_DIKIRIM` | Sistem | Hanya mengisi `arrived_at`; **status tidak berubah** |
| 8 | `confirm-receipt` | `SEDANG_DIKIRIM` | `SELESAI` | **Pembeli** | Wajib `arrived_at != null`, jika tidak `400`. Mengisi `received_at` |
| 9 | `cancel` **[UBAH batal]** | `MENUNGGU_NEGOSIASI` atau `SEDANG_DISIAPKAN` | `DIBATALKAN` | **Pembeli** | Belum masuk rencana disetujui. Alokasi dikembalikan ke stok bebas. Mengisi `cancelled_at` |

Transisi lain ditolak `400`. Pesanan campuran menjadi `SEDANG_DIKIRIM` saat `dispatch` (muatan hub sudah di truk); bagian *cold storage* menyusul dimuat di stop pulang.

### 4.2 Siklus perjalanan (rencana/truk)

| Peristiwa | Efek |
|---|---|
| Setoran dibuat | Batch `MENUNGGU_KEPUTUSAN_ALOKASI` dengan `routing_recommendation` (BR-24); `storage_route = null`; belum masuk katalog |
| Keputusan alokasi tersimpan (`routing-decisions`) | `LANGSUNG_JUAL` → `TERSEDIA_DI_KATALOG` (+ *backfill* `PRE_ORDER`); `COLD_STORAGE` → `MENUNGGU_LOGISTIK`; `EKSPOR` → `DIALOKASIKAN_EKSPOR`; memicu rencana otomatis (BR-25) |
| Pesanan `REGULER` dibuat | `available_kg` batch berkurang (FEFO), `allocations` terisi |
| `generate` / draf otomatis (BR-25) | Rencana `MENUNGGU_PERSETUJUAN`; belum mengubah batch/pesanan |
| `approve` | Rencana `DISETUJUI`; armada dicadangkan; pesanan dalam rencana mendapat `trip_recommendation_id` dan `delivery_leg`; batch mendapat `trip_recommendation_id` hanya bila diangkut sebagai muatan batch atau stok bebasnya 0 dan semua alokasinya ikut perjalanan ini; status pesanan **tidak** berubah (sudah `SEDANG_DISIAPKAN`/`SIAP_DIKIRIM`); muncul di `GET /api/operations` |
| `dispatch` | Wajib semua pesanan muatan HUB `SIAP_DIKIRIM`. Rencana `BERJALAN`; `dispatched_at = clock.now()`; ETA semua stop dihitung ulang; stop 1 (`HUB`) `SELESAI`; muatan batch di hub → `DALAM_PENGIRIMAN_*`; batch bertanda rencana → `current_location: DALAM_PERJALANAN` (batch yang hanya terpakai sebagian tetap di tempatnya); pesanan muatan HUB → `SEDANG_DIKIRIM` |
| Stop `PEMBELI` selesai | Mengisi `orders.arrived_at`; `current_location` batch bertanda rencana = `PEMBELI` |
| Stop `COLD_STORAGE` selesai (bongkar) | Batch → `TERSEDIA_DI_KATALOG`, `current_location: COLD_STORAGE`, `capacity_used_kg` bertambah, fase 2 pemantauan mulai; **jalankan *backfill* `PRE_ORDER` (BR-16)** |
| Stop `COLD_STORAGE` selesai (muat) | `capacity_used_kg` berkurang; pesanan dimuat → `SEDANG_DIKIRIM` |
| Stop `ARMADA_EKSPOR` selesai | Batch → `DISERAHKAN_KE_ARMADA_EKSPOR`, lokasi `ARMADA_EKSPOR` |
| Stop terakhir (`HUB`) selesai | Rencana → `SELESAI`, `completed_at` terisi, armada dilepas. **Tidak menunggu `confirm-receipt`** |
| `confirm-receipt` | Pesanan → `SELESAI`. Batch → `HABIS_TERJUAL` jika `available_kg = 0` dan semua pesanan yang beralokasi dari batch itu sudah `SELESAI` |

Stop dianggap selesai saat `clock.now() >= eta`. Evaluasi dijalankan pada `advance-time` dan secara malas pada setiap `GET` ke `/api/ai/recommendations`, `/api/orders`, `/api/batches`, `/api/operations`.

---

## 5. Skema Objek

### 5.1 `Batch`

```json
{
  "batch_id": "BATCH-BDG-001",
  "farmer_name": "I Wayan Sudarma",
  "farmer_phone": "081200000101",
  "intake_time": "2026-12-15T07:30:00+08:00",
  "weight_kg": 40.0,
  "total_shrinkage_kg": 0.5,
  "total_offline_sold_kg": 0.0,
  "available_kg": 25.0,
  "grade": "A",
  "maturity_level": "CUKUP_MATANG",
  "maturity_percent_assumption": 85,
  "production_cost_per_kg": 28000,
  "farmer_margin_per_kg": 7000,
  "floor_price_per_kg": 35000,
  "upper_bound_price_per_kg": 38010,
  "normal_price_per_kg": 55000,
  "flash_sale_price_per_kg": 44000,
  "recommended_price_per_kg": 55000,
  "price_source": "AUTO",
  "flash_sale_schedule": [
    { "max_hours": 24, "discount_percent": 40, "price_per_kg": 35000, "is_at_floor_price": true },
    { "max_hours": 48, "discount_percent": 30, "price_per_kg": 38500, "is_at_floor_price": false },
    { "max_hours": 96, "discount_percent": 20, "price_per_kg": 44000, "is_at_floor_price": false }
  ],
  "farmer_price_confirmed_at": "2026-12-15T07:45:00+08:00",
  "farmer_price_confirmation_notes": "Disetujui petani via WA.",
  "estimated_logistics_and_storage_cost_per_kg": 5000,
  "hub_net_margin_per_kg": 15000,
  "is_at_floor_price": false,
  "storage_route": "COLD_STORAGE",
  "routing_note": "Cukup matang: dialokasikan ke Cold Storage Mitra Tabanan.",
  "current_location": "COLD_STORAGE",
  "trip_recommendation_id": null,
  "monitoring_phase_1_outside": {
    "source": "BMKG_API",
    "ambient_temp_c": 21.5,
    "humidity_percent": 82,
    "hours_outside": 3.5,
    "estimated_shelf_life_after_phase_1_hours": 195.1
  },
  "monitoring_phase_2_cold_storage": {
    "cold_storage_partner": "Cold Storage Mitra Tabanan",
    "storage_temp_c": 2.0,
    "hours_in_storage": 10.0,
    "prediction_method": "Q10_FORMULA",
    "remaining_shelf_life_hours": 185.1
  },
  "remaining_shelf_life_hours": 185.1,
  "category": "PREMIUM",
  "status": "TERSEDIA_DI_KATALOG",
  "routing_decision_status": "DISETUJUI",
  "routing_decision_reason": null,
  "routing_decided_at": "2026-12-15T07:50:00+08:00",
  "export_handover_date": null,
  "pickup_deadline": null,
  "is_sellable": true,
  "sellable_until": "2026-12-25T06:00:00+08:00",
  "routing_recommendation": {
    "recommended_route": "COLD_STORAGE",
    "allowed_routes": ["COLD_STORAGE", "LANGSUNG_JUAL"],
    "options": [
      { "route": "COLD_STORAGE", "feasible": true, "projected_remaining_hours_at_sale": 185.1, "estimated_net_margin_per_kg": 11000, "risk": "RENDAH", "blockers": [], "notes": ["Kapasitas cold storage tersisa 135 kg."] },
      { "route": "LANGSUNG_JUAL", "feasible": false, "projected_remaining_hours_at_sale": -70.6, "estimated_net_margin_per_kg": null, "risk": "TINGGI", "blockers": ["Sisa umur di suhu hub tidak memenuhi lead time Premium (H+2)."], "notes": [] }
    ],
    "summary": "Disarankan Cold Storage: di suhu hub stok ini tidak lagi layak jual pada H+2, sedangkan di cold storage sisa umurnya tetap panjang sehingga bisa dijual premium.",
    "analysis_status": "SELESAI",
    "generated_at": "2026-12-15T07:35:00+08:00"
  },
  "hub_advisory": null,
  "hub_advisory_message": null
}
```

- Invarian contoh: `40.0 = 25.0 (available) + 14.5 (alokasi pesanan ORD-20261219-03 setelah timbang ulang) + 0.5 (susut) + 0.0 (penjualan offline)`.
- `available_kg` = stok bebas (belum dipesan). `remaining_shelf_life_hours` ada di level atas untuk semua batch (`null` untuk `EKSPOR`).
- `monitoring_phase_1_outside` dan `monitoring_phase_2_cold_storage` boleh `null`. Frontend wajib menangani `null`.
- `production_cost_per_kg` dan `farmer_margin_per_kg` wajib terisi (floor = jumlahnya). `upper_bound_price_per_kg` dan `flash_sale_price_per_kg` boleh `null` sampai rumus Yogi final; `flash_sale_price_per_kg` = harga tier flash sale yang berlaku (tier tertinggi bila batch masih `PREMIUM`).
- Batch `EKSPOR`: `flash_sale_schedule` bernilai `null`, tetapi `farmer_price_confirmed_at` dan `farmer_price_confirmation_notes` **tetap terisi** (BR-21: konfirmasi petani wajib untuk semua batch, jejak audit).
- `hub_advisory`/`hub_advisory_message`, `pickup_deadline`, `is_sellable`, dan `sellable_until` dihitung saat dibaca (BR-22, BR-25, BR-23), tidak disimpan. `pickup_deadline` bernilai `null` bila batch belum diputuskan atau sudah berada di tujuan.
- Sebelum diputuskan (`MENUNGGU_KEPUTUSAN_ALOKASI`): `storage_route = null`, `remaining_shelf_life_hours` dan `category` adalah hitungan sementara (diasumsikan di hub), dan batch tidak muncul di katalog maupun rencana.
- `routing_recommendation` tidak berubah setelah keputusan (menjadi jejak keputusan), kecuali `summary`/`analysis_status` yang diisi latar belakang selama `MENUNGGU_KEPUTUSAN`.
- `current_location` satu nilai adalah pendekatan MVP untuk stok yang bisa terbelah.
- Angka contoh hanya data tiruan; nilai sebenarnya dihitung mesin umur simpan.

### 5.2 `BatchWeightLog`

```json
{
  "log_id": 1,
  "batch_id": "BATCH-BDG-001",
  "order_id": "ORD-20261219-03",
  "order_item_id": 3,
  "trip_stop_id": 5,
  "trip_stop_cargo_id": 17,
  "recorded_location": "COLD_STORAGE",
  "expected_kg": 15.0,
  "actual_kg": 14.5,
  "shrinkage_kg": 0.5,
  "reason": "PENYUSUTAN_ALAMI",
  "notes": "Susut penguapan normal sebelum pengemasan ulang.",
  "recorded_at": "2026-12-21T11:10:00+08:00"
}
```

`order_id`, `trip_stop_id`, `trip_stop_cargo_id` boleh `null` (stok bebas).

**[UBAH audit S2–S5]** Field aditif `order_item_id` (FK ke `order_items`, nullable): item pesanan yang dipotong. `null` untuk stok bebas, log lama, atau satu timbang ulang yang memotong lebih dari satu item.

### 5.3 `Vehicle` dan `DeliveryLocation`

```json
{
  "vehicle_id": "VEH-02",
  "vendor_name": "Mitra Sewa Bali Fresh Trans",
  "vehicle_type": "Pick-up Box Termal",
  "plate_number": "DK 9021 FC",
  "capacity_kg": 150.0,
  "has_thermal_box": true,
  "base_fee": 150000,
  "per_km_fee": 2500,
  "is_available": true
}
```

```json
{
  "location_id": "LOC-PBL-01",
  "name": "Dapur MBG Denpasar Barat",
  "area": "Denpasar",
  "location_type": "PEMBELI",
  "latitude": -8.65,
  "longitude": 115.2
}
```

Jarak dan waktu tempuh dihitung dari `route_matrix.yaml` (tidak dikirim ke frontend). `buyers.phone` wajib terisi (`NOT NULL`).

### 5.4 `AiRecommendation` (rencana perjalanan dua arah)

```json
{
  "recommendation_id": "REC-AI-101",
  "created_by": "SISTEM",
  "trigger": "ALOKASI_BATCH",
  "status": "MENUNGGU_PERSETUJUAN",
  "trip_date": "2026-12-21",
  "batch_ids": ["BATCH-BDG-002", "BATCH-BDG-003", "BATCH-BDG-004", "BATCH-BDG-001"],
  "order_ids": ["ORD-20261219-02", "ORD-20261219-03"],
  "vehicle": {
    "vehicle_id": "VEH-02", "vendor_name": "Mitra Sewa Bali Fresh Trans",
    "vehicle_type": "Pick-up Box Termal", "plate_number": "DK 9021 FC",
    "capacity_kg": 150.0, "has_thermal_box": true, "base_fee": 150000, "per_km_fee": 2500
  },
  "departure_time": "2026-12-21T07:00:00+08:00",
  "estimated_return_time": "2026-12-21T12:47:00+08:00",
  "dispatched_at": null,
  "completed_at": null,
  "stops": [
    {
      "stop_id": 1, "stop_no": 1, "leg": "OUTBOUND", "stop_type": "HUB",
      "location_id": "LOC-HUB-01", "location_name": "Hub Stroberi Bedugul",
      "eta": "2026-12-21T07:00:00+08:00", "status": "MENUNGGU",
      "loads": [
        { "cargo_id": 11, "cargo_type": "KE_PEMBELI", "batch_id": "BATCH-BDG-003", "order_id": "ORD-20261219-02", "qty_kg": 18.0, "actual_qty_kg": null },
        { "cargo_id": 12, "cargo_type": "KE_COLD_STORAGE", "batch_id": "BATCH-BDG-002", "order_id": null, "qty_kg": 25.0, "actual_qty_kg": null },
        { "cargo_id": 13, "cargo_type": "KE_ARMADA_EKSPOR", "batch_id": "BATCH-BDG-004", "order_id": null, "qty_kg": 30.0, "actual_qty_kg": null }
      ],
      "unloads": []
    },
    {
      "stop_id": 2, "stop_no": 2, "leg": "OUTBOUND", "stop_type": "COLD_STORAGE",
      "location_id": "LOC-CS-01", "location_name": "Cold Storage Mitra Tabanan",
      "eta": "2026-12-21T08:10:00+08:00", "status": "MENUNGGU",
      "loads": [],
      "unloads": [ { "cargo_id": 14, "cargo_type": "KE_COLD_STORAGE", "batch_id": "BATCH-BDG-002", "order_id": null, "qty_kg": 25.0, "actual_qty_kg": null } ]
    },
    {
      "stop_id": 3, "stop_no": 3, "leg": "OUTBOUND", "stop_type": "PEMBELI",
      "location_id": "LOC-PBL-01", "location_name": "Dapur MBG Denpasar Barat",
      "eta": "2026-12-21T09:05:00+08:00", "status": "MENUNGGU",
      "loads": [],
      "unloads": [ { "cargo_id": 15, "cargo_type": "KE_PEMBELI", "batch_id": "BATCH-BDG-003", "order_id": "ORD-20261219-02", "qty_kg": 18.0, "actual_qty_kg": null } ]
    },
    {
      "stop_id": 4, "stop_no": 4, "leg": "OUTBOUND", "stop_type": "ARMADA_EKSPOR",
      "location_id": "LOC-EXP-01", "location_name": "Titik Serah Armada Ekspor",
      "eta": "2026-12-21T09:50:00+08:00", "status": "MENUNGGU",
      "loads": [],
      "unloads": [ { "cargo_id": 16, "cargo_type": "KE_ARMADA_EKSPOR", "batch_id": "BATCH-BDG-004", "order_id": null, "qty_kg": 30.0, "actual_qty_kg": null } ]
    },
    {
      "stop_id": 5, "stop_no": 5, "leg": "RETURN", "stop_type": "COLD_STORAGE",
      "location_id": "LOC-CS-01", "location_name": "Cold Storage Mitra Tabanan",
      "eta": "2026-12-21T11:05:00+08:00", "status": "MENUNGGU",
      "loads": [ { "cargo_id": 17, "cargo_type": "DARI_COLD_STORAGE_KE_PEMBELI", "batch_id": "BATCH-BDG-001", "order_id": "ORD-20261219-03", "qty_kg": 15.0, "actual_qty_kg": null } ],
      "unloads": []
    },
    {
      "stop_id": 6, "stop_no": 6, "leg": "RETURN", "stop_type": "PEMBELI",
      "location_id": "LOC-PBL-02", "location_name": "Hotel Contoh Bedugul",
      "eta": "2026-12-21T12:20:00+08:00", "status": "MENUNGGU",
      "loads": [],
      "unloads": [ { "cargo_id": 18, "cargo_type": "DARI_COLD_STORAGE_KE_PEMBELI", "batch_id": "BATCH-BDG-001", "order_id": "ORD-20261219-03", "qty_kg": 15.0, "actual_qty_kg": null } ]
    },
    {
      "stop_id": 7, "stop_no": 7, "leg": "RETURN", "stop_type": "HUB",
      "location_id": "LOC-HUB-01", "location_name": "Hub Stroberi Bedugul",
      "eta": "2026-12-21T12:47:00+08:00", "status": "MENUNGGU",
      "loads": [], "unloads": []
    }
  ],
  "metrics": {
    "total_distance_km": 142,
    "total_cost": 505000,
    "cost_per_kg": 5739,
    "outbound_load_utilization_percent": 49,
    "return_load_utilization_percent": 10,
    "peak_load_kg": 73.0,
    "savings_vs_separate_trips_percent": 38
  },
  "ai_explanation": "Satu perjalanan menggabungkan 3 tujuan berangkat dan 1 pesanan pulang. Stroberi sangat matang diantar paling awal agar tiba segar ...",
  "warnings": [],
  "unassigned_items": [],
  "is_fallback_mode": false,
  "cargo_held": false,
  "tool_calls": [
    { "step": 1, "tool_name": "get_pending_cargo", "summary": "4 batch dan 2 pesanan untuk 2026-12-21.", "status": "OK", "duration_ms": 31 },
    { "step": 2, "tool_name": "list_vehicles", "summary": "3 armada tersedia, 2 cukup kapasitas.", "status": "OK", "duration_ms": 12 },
    { "step": 3, "tool_name": "plan_route", "summary": "Urutan terbaik dari beberapa kemungkinan, jarak 142 km.", "status": "OK", "duration_ms": 87 },
    { "step": 4, "tool_name": "check_constraints", "summary": "Kapasitas dan sisa umur saat tiba memenuhi syarat.", "status": "OK", "duration_ms": 22 },
    { "step": 5, "tool_name": "compute_cost", "summary": "Total Rp505.000, Rp5.739/kg.", "status": "OK", "duration_ms": 9 }
  ],
  "quick_reject_reasons": [
    "Biaya terlalu mahal",
    "Jadwal berangkat tidak cocok",
    "Urutan pemberhentian kurang sesuai",
    "Kapasitas atau jenis kendaraan kurang sesuai"
  ],
  "discussion_history": []
}
```

Aturan field:
- Stop pertama dan terakhir selalu `HUB`. `stop_no` berurutan mulai 1. Maksimum stop mengikuti YAML (default dummy 6 titik selain hub awal/akhir). Stop *cold storage* boleh ada di kedua leg atau digabung dalam satu stop yang punya `loads` dan `unloads`.
- `loads[]`/`unloads[]`: `{ cargo_id, cargo_type, batch_id, order_id (null jika tanpa pesanan), qty_kg, actual_qty_kg (null sampai ada timbang ulang) }`.
- `stop_id` adalah ID baris `trip_stops`; `cargo_id` adalah ID baris `trip_stop_cargos`.
- `ETA stop = jam berangkat stop sebelumnya + durasi tempuh (route_matrix.yaml)`; jam berangkat dari suatu stop = `eta + default_stop_dwell_minutes`.
- `metrics.cost_per_kg = total_cost / total berat muatan yang diangkut`, dibulatkan `ROUND_HALF_UP`. `outbound_*`/`return_*` dihitung dari muatan puncak tiap leg dibanding `capacity_kg`. `savings_vs_separate_trips_percent` boleh `null`.
- `warnings[]`: string. `unassigned_items[]`: `{ "type": "BATCH" | "ORDER", "id": "string", "reason": "string" }`.
- `discussion_history[]`: `{ role, message, timestamp }`.
- Setelah `dispatch`, ETA semua stop dihitung ulang dari `dispatched_at`.
- `cargo_held`: `true` bila rencana `DITOLAK` pengelola masih menahan muatannya. Tampilkan sebagai kartu "Muatan ditahan" dengan tombol "Susun Ulang" (`replace_recommendation_id`).
- `created_by`: `SISTEM` untuk draf otomatis (BR-25), `PENGELOLA` untuk `generate` manual ("Susun Ulang"); `trigger` mencatat pemicunya.

### 5.5 `CatalogProduct`

```json
{
  "product_id": "CAT-PREM-A",
  "category_code": "PREMIUM_GRADE_A",
  "title": "Stroberi Premium — Grade A",
  "tier": "PREMIUM",
  "grade": "A",
  "price_per_kg": 55000,
  "original_price_per_kg": 55000,
  "available_stock_kg": 25.0,
  "min_remaining_shelf_life_hours": 170.0,
  "sellable_until": "2026-12-25T06:00:00+08:00",
  "min_lead_time_days": 2,
  "preorder_allowed": true,
  "origin_tag": "Cold Storage Terpantau",
  "highlights": ["Ukuran besar dan bentuk mulus", "Daya simpan panjang (> 96 jam)"],
  "transparency_note": "Disimpan stabil di cold storage mitra. Prediksi sisa kesegaran: 170 jam.",
  "source_batch_ids": ["BATCH-BDG-001"]
}
```

- Tidak boleh memuat harga dasar/batas atas/biaya produksi/margin petani (BR-10).
- Selalu 4 produk (satu per `category_code`); `available_stock_kg` bisa `0.0`.
- Agregasi dari batch `TERSEDIA_DI_KATALOG` **yang layak jual pada tanggal kirim yang dihitung (BR-23, BR-26)**; `sellable_until` = yang terawal: `available_stock_kg` = Σ `available_kg`; `price_per_kg` dan `original_price_per_kg` = rata-rata tertimbang `available_kg` (dibulatkan); `min_remaining_shelf_life_hours` = terkecil. Batch `EKSPOR` tidak pernah masuk.
- `min_lead_time_days` per kategori dari YAML (`PREMIUM` 2, `FLASH_SALE` 0 pada dummy). `preorder_allowed`: `true` untuk `PREMIUM`, `false` untuk `FLASH_SALE`. Angka di teks `highlights` mengikuti `flash_sale_threshold_hours`.

### 5.6 `Order`

```json
{
  "order_id": "ORD-20261219-02",
  "order_type": "REGULER",
  "payment_status": "LUNAS",
  "buyer_name": "Dapur MBG Denpasar Barat",
  "buyer_type": "DAPUR_MBG",
  "recipient_name": "Pak Made Santosa",
  "recipient_phone": "081200000001",
  "delivery_location_id": "LOC-PBL-01",
  "delivery_location_name": "Dapur MBG Denpasar Barat",
  "requested_delivery_date": "2026-12-21",
  "delivery_date": "2026-12-21",
  "created_at": "2026-12-19T10:20:00+08:00",
  "items": [
    {
      "product_id": "CAT-FLASH-A",
      "title": "Flash Sale — Grade A",
      "qty_kg": 18.0,
      "actual_qty_kg": null,
      "price_per_kg": 39000,
      "subtotal": 702000,
      "allocations": [ { "batch_id": "BATCH-BDG-003", "qty_kg": 18.0 } ]
    }
  ],
  "total_amount": 702000,
  "delivery_status": "SEDANG_DISIAPKAN",
  "delivery_leg": "OUTBOUND",
  "trip_recommendation_id": "REC-AI-101",
  "ready_to_ship_at": null,
  "dispatched_at": null,
  "arrived_at": null,
  "received_at": null,
  "receipt_notes": null,
  "cancelled_at": null,
  "cancel_reason": null,
  "negotiation_notes": null,
  "whatsapp_draft_message": null,
  "whatsapp_url": null,
  "tracking_steps": [
    { "step": "SEDANG_DISIAPKAN", "label": "Pesanan Sedang Disiapkan", "done": true, "time": "10:20" },
    { "step": "SIAP_DIKIRIM", "label": "Pesanan Siap Dikirim", "done": false, "time": null },
    { "step": "SEDANG_DIKIRIM", "label": "Pesanan dalam Proses Pengiriman", "done": false, "time": null },
    { "step": "SELESAI", "label": "Pesanan Selesai", "done": false, "time": null }
  ]
}
```

- `qty_kg` = jumlah dipesan. `actual_qty_kg` = `null` sampai ada timbang ulang dengan `order_id`; setelah itu berisi berat aktual. Subtotal = `ROUND_HALF_UP((actual_qty_kg ?? qty_kg) × price_per_kg)`; `total_amount` = Σ subtotal.
- `PRE_ORDER`: `tracking_steps` memiliki 5 langkah dengan langkah pertama `MENUNGGU_NEGOSIASI` ("Menunggu Negosiasi"). `payment_status = MENUNGGU_KESEPAKATAN`; `price_per_kg` awal = harga katalog dan diganti harga kesepakatan saat `confirm-negotiation`. `whatsapp_draft_message` dan `whatsapp_url` terisi hanya selama `MENUNGGU_NEGOSIASI`; `whatsapp_url` **tidak disimpan**, dibangun saat serialisasi dari `recipient_phone`.
- `delivery_leg` = `RETURN` jika ada alokasi dari batch *cold storage*, selain itu `OUTBOUND`; `null` sebelum masuk rencana.
- Nota untuk petani tidak lagi menempel pada `Order`; lihat `GET /api/farmer-statements` (BR-27).
- Pembeli dikenali dari `buyer_name` (dibuat otomatis jika belum ada).
- **[UBAH batal]** Pesanan `DIBATALKAN`: `cancelled_at` terisi; `cancel_reason` bisa `null`; `tracking_steps` hanya 2 langkah (langkah awal pesanan lalu `{ "step": "DIBATALKAN", "label": "Pesanan Dibatalkan", "done": true }`); `allocations` tetap ada dengan `qty_kg: 0`; `total_amount` dan `payment_status` tidak diubah (catatan pesanan, bukan tagihan baru).

### 5.7 `OperationTask`

```json
{
  "trip_recommendation_id": "REC-AI-101",
  "trip_status": "DISETUJUI",
  "trip_date": "2026-12-21",
  "vehicle_id": "VEH-02",
  "vehicle_plate_number": "DK 9021 FC",
  "order_id": "ORD-20261219-02",
  "delivery_status": "SEDANG_DISIAPKAN",
  "delivery_leg": "OUTBOUND",
  "recipient_name": "Pak Made Santosa",
  "recipient_phone": "081200000001",
  "destination_name": "Dapur MBG Denpasar Barat",
  "destination_area": "Denpasar",
  "eta": "2026-12-21T09:05:00+08:00",
  "arrived_at": null,
  "received_at": null,
  "batch_items": [
    {
      "batch_id": "BATCH-BDG-003",
      "trip_stop_id": 1,
      "trip_stop_cargo_id": 11,
      "grade": "A",
      "current_location": "HUB",
      "location_detail": "Hub Stroberi Bedugul",
      "expected_kg": 18.0,
      "actual_kg": null,
      "is_reweighed": false
    }
  ]
}
```

Satu `OperationTask` per pesanan; `arrived_at` dan `received_at` disalin dari `Order` (nullable). Frontend memakai `arrived_at != null` untuk sub-label "Telah tiba, menunggu konfirmasi pembeli" tanpa perlu memanggil `GET /api/orders`. `batch_items` satu per baris muatan (`LOAD`) pesanan itu. `trip_stop_id`/`trip_stop_cargo_id` menunjuk baris muat; nilai ini dipakai form timbang ulang.

### 5.8 `Environment`

```json
{
  "weather_bmkg": {
    "region": "Kecamatan Baturiti (Bedugul), Tabanan, Bali",
    "temperature_c": 21.5,
    "humidity_percent": 82,
    "condition": "Berawan Tebal",
    "is_fallback_static": false,
    "last_updated": "2026-12-19T12:00:00+08:00",
    "wind_speed_kmh": 4.5,
    "wind_direction": "SE",
    "attribution": "BMKG"
  },
  "cold_storage_simulator": {
    "partner_name": "Cold Storage Mitra Tabanan",
    "current_temp_c": 2.0,
    "safe_min_temp_c": 0.0,
    "safe_max_temp_c": 4.0,
    "capacity_used_kg": 65.0,
    "capacity_total_kg": 200.0
  },
  "simulated_now": "2026-12-19T12:00:00+08:00",
  "capacity_warning": null
}
```

`capacity_used_kg` bertambah saat bongkar `KE_COLD_STORAGE` dan berkurang saat muat `DARI_COLD_STORAGE_KE_PEMBELI`.

**[UBAH S5]** `weather_bmkg` mendapat tiga field tambahan (aditif): `wind_speed_kmh` (angka atau `null`), `wind_direction` (teks arah angin atau `null`), dan `attribution` (`"BMKG"` bila data dari BMKG; `null` bila data statis). UI yang menampilkan cuaca BMKG wajib mencantumkan atribusi itu.

**[UBAH audit S2–S5]** Prakiraan BMKG hanya dipakai bila ada slot berjarak **≤ 3 jam** dari jam aplikasi (`external_services.bmkg.max_slot_gap_hours`). Di luar itu, termasuk jam simulasi yang jauh dari hari ini, dipakai data statis (`is_fallback_static: true`, `attribution: null`). Slot dengan suhu atau kelembapan bukan angka dilewati.

**[UBAH S7]** Field baru `capacity_warning` (`string` atau `null`, di tingkat teratas): peringatan kapasitas *cold storage*. Yang dihitung adalah `capacity_used_kg` **ditambah** kg yang sudah diputuskan ke *cold storage* tetapi belum tiba, sehingga peringatan bisa muncul walau `capacity_used_kg` masih rendah. `null` bila di bawah ambang `planning.cold_storage_warning_percent` (80, dummy). Teksnya siap ditampilkan apa adanya (jangan diurai):

- `"Penyimpanan cold storage hampir penuh: 90% terpakai atau sudah dipesan (sisa 10 kg)."`
- `"Penyimpanan cold storage penuh: 100% terpakai atau sudah dipesan. Batch baru tidak akan diangkut ke cold storage."` (bila terpakai + dipesan sudah mencapai atau melebihi kapasitas; persentasenya bisa di atas 100).

Frontend: tampilkan sebagai banner bila tidak `null`; bila field tidak ada (mock), anggap `null`.

---

## 6. Endpoint

### 6.1 Sistem dan simulasi

**`GET /api/health`** → `200 { "status": "ok" | "degraded", "database": "ok" | "unavailable", "llm": "ok" | "unavailable", "bmkg": "ok" | "fallback" }`. `status: "degraded"` bila database tidak terjangkau (HTTP tetap `200`). `bmkg` = hasil percobaan terakhir; endpoint ini tidak memanggil jaringan.

**`GET /api/environment`** → `200 Environment`. Jika BMKG gagal atau tidak punya slot ≤ 3 jam (§5.8): `is_fallback_static: true` dengan data statis. Selama satu request sedang mengambil data ke BMKG, request lain tidak menunggu (memakai cache lama atau data statis).

**`POST /api/simulate/temperature`** — `{ "storage_temp_c": 6.0 }` (`-5..40`, selain itu `422`: `"Suhu harus antara -5 dan 40 °C."`). `200 Batch[]` setelah hitung ulang umur simpan dan kategori.

**`POST /api/simulate/advance-time`** — `{ "hours": 12 }` (`> 0` dan `<= 168`). `200 Batch[]`. Memajukan `clock.now()`, menghitung ulang umur simpan, menyelesaikan stop rencana `BERJALAN` yang `clock.now() >= eta` (efek di §4.2), mengisi `orders.arrived_at`, menjalankan *backfill* `PRE_ORDER`, dan menyelesaikan rencana saat stop terakhir selesai. **Tidak** mengubah pesanan ke `SELESAI`. Setelah dipanggil, frontend mengambil ulang `/api/ai/recommendations`, `/api/orders`, `/api/operations`, `/api/environment`.

**[UBAH S4]** Sisa umur dimajukan bertahap: tiap batch dikurangi sesuai lokasinya saat itu (hub: suhu cuaca; cold storage: suhu fasilitas). Perubahan suhu lewat `simulate/temperature` berlaku untuk waktu sesudahnya, tidak menghitung ulang waktu yang sudah lewat. Penyelesaian stop rencana `BERJALAN` belum ada sampai S8.

**`POST /api/demo/reset`** — tanpa isi. Mengembalikan seluruh basis data ke data seed (termasuk menghapus `weight_logs` dan pesanan buatan, `PRE_ORDER`, rencana), menyetel ulang jam simulasi, lalu mengganti rencana contoh seed dengan hasil perencana (angkanya sama dengan yang dihitung saat demo). `200 { "status": "ok", "message": "Data demo dikembalikan ke kondisi awal." }`. Tanpa autentikasi (MVP). **[UBAH audit S2–S5]** Bila server memakai `ENABLE_DEMO_RESET=false`: `403 { "detail": "Reset data demo dinonaktifkan di server ini." }`. Default `true`.

**`GET /api/vehicles`** → `200 Vehicle[]`. **`GET /api/delivery-locations`** (query opsional `location_type`) → `200 DeliveryLocation[]`.

### 6.2 Batch

**`GET /api/batches`** — query opsional `category`, `status`, `current_location`. `200 Batch[]` (terbaru dulu).

**`POST /api/batches/price-preview`** (langkah 2 input setoran, **tidak menyimpan apa pun**)
```json
{
  "grade": "A",
  "production_cost_per_kg": 28000,
  "farmer_margin_per_kg": 7000,
  "final_price_per_kg": 55000,
  "farmer_name": "I Wayan Sudarma",
  "farmer_phone": "081200000101"
}
```
- `final_price_per_kg`, `farmer_name`, `farmer_phone` opsional. Bila `final_price_per_kg` kosong, dipakai `max(rekomendasi, floor)`.
- `200`:
```json
{
  "grade": "A",
  "floor_price_per_kg": 35000,
  "market_reference_price_per_kg": 55000,
  "recommended_price_per_kg": 38010,
  "final_price_per_kg": 55000,
  "is_feasible": true,
  "breakdown": { "forecast_method": "SIMPLE_EXPONENTIAL_SMOOTHING", "p_premium": 0.5976, "p_flash": 0.3024, "p_susut": 0.1, "adjusted_market_price_per_kg": 55000, "p_flash_price_per_kg": 38500, "c_logistik_per_kg": 5000, "c_operasional_per_kg": 1500, "escalation_steps": 0 },
  "flash_sale_schedule": [
    { "max_hours": 24, "discount_percent": 40, "price_per_kg": 35000, "is_at_floor_price": true },
    { "max_hours": 48, "discount_percent": 30, "price_per_kg": 38500, "is_at_floor_price": false },
    { "max_hours": 96, "discount_percent": 20, "price_per_kg": 44000, "is_at_floor_price": false }
  ],
  "warnings": ["Harga final Rp55.000 berada di atas rekomendasi Rp38.010."],
  "farmer_whatsapp_draft_message": "Halo Pak I Wayan, untuk stroberi Grade A: harga dasar Rp35.000/kg, harga jual Rp55.000/kg, diskon flash sale bertahap menyusul sisa umur simpan (20% / 30% / 40%, tidak pernah di bawah harga dasar). Apakah Bapak setuju?",
  "farmer_whatsapp_url": "https://wa.me/6281200000101?text=..."
}
```
- `adjusted_market_price_per_kg` = `P_premium` setelah kenaikan bertahap (sama dengan `market_reference_price_per_kg` bila `escalation_steps = 0`).
- `farmer_whatsapp_*` hanya terisi bila `farmer_phone` dikirim (`whatsapp_url` dibangun saat serialisasi dan tidak disimpan).
- **Beberapa petani pada satu grade:** harga ditentukan per grade, satu `final_price_per_kg` untuk semua petani pada grade itu. Karena endpoint ini tidak menyimpan apa pun dan hanya menerima satu petani, frontend memanggilnya sekali per grade (tanpa `farmer_*`) untuk menampilkan rekomendasi dan jadwal, lalu sekali lagi **per petani** (dengan `farmer_name`, `farmer_phone`, dan `final_price_per_kg` yang sama) untuk tombol "Kirim ke petani via WA" masing-masing. `POST /api/batches` tetap dipanggil per baris setoran dengan harga dan konfirmasi yang sama.
- `422`: `grade` tidak valid, biaya/margin `<= 0`, `final_price_per_kg <= 0`. `400`: `final_price_per_kg < floor` (`"Harga jual tidak boleh di bawah harga dasar petani (Rp35.000)."`).

**`POST /api/batches`** (input setoran; satu grade per request. Frontend menyimpan draf semua setoran di memori, lalu memanggil endpoint ini per baris setoran saat pengelola menekan "Lanjutkan" di langkah harga)
```json
{
  "farmer_name": "I Wayan Sudarma",
  "farmer_phone": "081200000101",
  "weight_kg": 40.0,
  "grade": "A",
  "maturity_level": "CUKUP_MATANG",
  "maturity_percent_assumption": 85,
  "production_cost_per_kg": 28000,
  "farmer_margin_per_kg": 7000,
  "normal_price_per_kg": 55000,
  "farmer_price_confirmed": true,
  "farmer_price_confirmation_notes": "Disetujui petani via WA.",
  "export_handover_date": null
}
```
- Wajib: `farmer_name`, `farmer_phone`, `weight_kg`, `grade`, `maturity_level`, `production_cost_per_kg`, `farmer_margin_per_kg`, `farmer_price_confirmed`. `floor_price_per_kg` opsional; bila dikirim harus sama dengan biaya + margin (selain itu `422`).
- `normal_price_per_kg` = harga final per grade (opsional; default `max(rekomendasi, floor)`); `400` bila di bawah floor. Di atas rekomendasi diperbolehkan.
- `farmer_price_confirmed` wajib untuk **semua** batch (hilang `422`; `false` `400` `"Harga belum dikonfirmasi petani."`). Mengisi `farmer_price_confirmed_at = clock.now()` dan membuat `flash_sale_schedule` (BR-21).
- `export_handover_date` opsional (tanggal serah ke armada ekspor, `>= tanggal(clock.now())` selain itu `422`); bila kosong dipakai default dari YAML (BR-25). Hanya dipakai bila batch diputuskan `EKSPOR`.
- `intake_time`, `maturity_percent_assumption` opsional. `422`: `weight_kg <= 0`, biaya/margin `<= 0`, enum tidak valid, `farmer_name` kosong.
- **[UBAH audit S2–S5]** Juga `422`: `farmer_phone` tanpa satu pun digit; berat lebih dari 2 desimal (berlaku juga untuk `offline-sale.qty_kg` dan `reweigh.expected_kg`/`actual_kg`); `intake_time` tanpa zona waktu (kirim mis. `2026-12-19T09:00:00+08:00`).
- **Efek:** batch dibuat dengan `status = MENUNGGU_KEPUTUSAN_ALOKASI`, `storage_route = null`, `current_location = HUB`, `routing_decision_status = MENUNGGU_KEPUTUSAN`, dan `routing_recommendation` deterministik (`analysis_status = MENUNGGU`; LLM mengisi `summary` di latar belakang). Frontend menampilkan langkah 3 lalu mengambil ulang `GET /api/batches` sampai `analysis_status != MENUNGGU`. Batch belum masuk katalog dan belum masuk rencana. Kapasitas *cold storage* tidak diperiksa di sini.
- **[UBAH S4, sementara sampai S8]** Belum ada LLM: `analysis_status` langsung `FALLBACK` dan `summary` deterministik. Polling frontend (`!= MENUNGGU`) tetap berlaku.
- `201 Batch`.

**`POST /api/batches/routing-decisions`** (langkah 3 input setoran dan keputusan ulang; BR-24)
```json
{
  "decisions": [
    { "batch_id": "BATCH-BDG-001", "route": "COLD_STORAGE", "reason": null },
    { "batch_id": "BATCH-BDG-003", "route": "LANGSUNG_JUAL", "reason": "Ada pembeli hotel hari ini." }
  ]
}
```
- `decisions: []` → `422`.
- Satu atau lebih keputusan; diproses **semua atau tidak sama sekali** (transaksi). `reason` opsional (maks. 300 karakter) dan dicatat. Tombol "Setujui semua rekomendasi" = mengirim `route = recommended_route` untuk tiap batch.
- Efek per rute: `LANGSUNG_JUAL` → `storage_route = LANGSUNG_JUAL`, `TERSEDIA_DI_KATALOG`, lokasi `HUB`, *backfill* `PRE_ORDER`; `COLD_STORAGE` → `MENUNGGU_LOGISTIK`; `EKSPOR` → `DIALOKASIKAN_EKSPOR`, `category = null`, **`flash_sale_schedule = null`** (`farmer_price_confirmed_at` dan `farmer_price_confirmation_notes` **tidak** dikosongkan, karena konfirmasi petani sudah terjadi di langkah 2). `routing_decision_status`: `DISETUJUI` bila `route == recommended_route`, selain itu `DIUBAH`. Mengisi `routing_decided_at`, menghapus `hub_advisory`, lalu memicu rencana otomatis (BR-25).
- Keputusan ulang (mis. dari advisory `SANGAT_MATANG` ke `COLD_STORAGE`) hanya bila batch berada di hub, `trip_recommendation_id = null`, dan tanpa alokasi ke pesanan yang belum `SELESAI`.
- `200 Batch[]` (batch yang diperbarui). Error: `404` batch tidak ada; `400` rute di luar `allowed_routes` (`"Rute tidak diizinkan untuk tingkat kematangan ini."`); `400` rute `feasible: false` (`"Rute tidak aman: <blocker>."`); `400` batch tidak dapat dialihkan (`"Batch tidak dapat dialihkan: masih ada pesanan aktif atau sudah masuk rencana."`).

**`PATCH /api/batches/{batch_id}/price`** — `{ "price_per_kg": 40000, "farmer_price_confirmed": true }`. `farmer_price_confirmed` wajib (BR-21): hilang `422`, `false` `400` `"Perubahan harga belum dikonfirmasi petani."`. `200 Batch` (`price_source: "MANUAL"`). `400` di bawah floor (`"Harga jual tidak boleh di bawah harga dasar petani (Rp35.000)."`); `400` batch `EKSPOR` (`"Batch ekspor tidak dijual lewat katalog."`); `404`. **[UBAH audit S2–S5]** `400` juga untuk batch `MENUNGGU_KEPUTUSAN_ALOKASI`, `HABIS_TERJUAL`, atau berlokasi `PEMBELI`/`ARMADA_EKSPOR`. Harga `MANUAL` dipertahankan saat hitung ulang selama tidak di bawah floor.

**`POST /api/batches/{batch_id}/offline-sale`** (BR-22) — `{ "qty_kg": 5.0, "notes": "Dijual langsung di pasar." }`. Hanya stok bebas di hub (`current_location = HUB`). **[UBAH audit S2–S5]** Hanya status `TERSEDIA_DI_KATALOG` dan `MENUNGGU_LOGISTIK`; status lain `400`. `400` jika `qty_kg > available_kg` (`"Jumlah melebihi stok bebas."`) atau batch bukan di hub. Efek: `available_kg -= qty_kg`, `total_offline_sold_kg += qty_kg`; jika `available_kg = 0` dan tidak ada alokasi pesanan aktif, status `HABIS_TERJUAL`. `200 Batch`. **[UBAH audit S6–S7]** `400` juga bila batch sudah masuk rencana pengiriman yang disetujui (`"Batch sudah masuk rencana pengiriman."`).

**`POST /api/batches/{batch_id}/reweigh`**
```json
{
  "order_id": "ORD-20261219-03",
  "trip_stop_id": 5,
  "trip_stop_cargo_id": 17,
  "recorded_location": "COLD_STORAGE",
  "expected_kg": 15.0,
  "actual_kg": 14.5,
  "reason": "PENYUSUTAN_ALAMI",
  "notes": "Susut penguapan normal sebelum pengemasan ulang."
}
```
- `order_id`, `trip_stop_id`, `trip_stop_cargo_id`, `notes` opsional. Menerapkan BR-19.
- Validasi: `400` jika `actual_kg > expected_kg` (`"Berat aktual tidak boleh melebihi berat tercatat."`); `400` jika `actual_kg == expected_kg` (`"Tidak ada selisih berat untuk dicatat."`); `400` jika `order_id` diberikan tetapi `expected_kg` tidak sama dengan alokasi saat ini, atau pesanan sudah `SELESAI`; `400` jika tanpa `order_id` dan `expected_kg > available_kg`; `400` jika `trip_stop_cargo_id` tidak cocok dengan batch/pesanan; **[UBAH audit S2–S5]** `400` jika `actual_kg` melebihi berat muatan itu (`"Berat aktual melebihi berat muatan."`); **[UBAH audit S6–S7]** `400` bila `trip_stop_cargo_id` diberikan dan `expected_kg` tidak sama dengan berat muatan itu (`actual_qty_kg`, atau `qty_kg` bila belum ditimbang) (`"Berat tercatat tidak sama dengan berat muatan."`); `404` batch/pesanan/stop tidak ada; `422` `actual_kg < 0`. **[UBAH audit S6–S7]** `400` bila `recorded_location` tidak sama dengan `current_location` batch (`"Lokasi timbang tidak sesuai dengan lokasi batch saat ini."`). Untuk `PRE_ORDER` yang baru terisi sebagian, `warnings` menyebut kg teralokasi dan kg yang menunggu *backfill*.
- Efek tambahan: `trip_stop_cargos.actual_qty_kg = actual_kg` bila `trip_stop_cargo_id` diberikan. Bila stok bebas 0 dan tidak ada alokasi aktif tersisa, status batch menjadi `HABIS_TERJUAL` (dengan atau tanpa `order_id`).
- `201`:
```json
{
  "log": { "...BatchWeightLog...": "..." },
  "batch": { "...Batch...": "..." },
  "order": { "...Order, atau null jika tanpa order_id...": "..." },
  "shortage_kg": 0.5,
  "warnings": ["Pesanan ORD-20261219-03 menerima 14.5 kg dari 15.0 kg dipesan (susut 0.5 kg). Tagihan disesuaikan."]
}
```

**`GET /api/batches/{batch_id}/weight-logs`** → `200 BatchWeightLog[]` (terbaru dulu); `404`.

- Timbang ulang hanya sebelum muatan berangkat: muatan pesanan sebelum stop muatnya selesai; muatan batch tidak boleh selama di perjalanan. Selain itu `400` `"Timbang ulang hanya bisa sebelum muatan berangkat."`.
- `trip_stop_cargo_id` opsional: tanpa itu backend mencari sendiri baris muatan pasangan batch dan pesanan (berat harus sama dengan `expected_kg`) dan memperbaruinya.

### 6.3 Rencana perjalanan (agen AI)

**`GET /api/ai/recommendations`** — query opsional `status`. `200 AiRecommendation[]`.

**`POST /api/ai/recommendations/generate`** (tombol **"Susun Ulang"**; draf utama dibuat otomatis oleh sistem, BR-25). Semua field opsional:
```json
{
  "trip_date": "2026-12-21",
  "batch_ids": ["BATCH-BDG-002"],
  "order_ids": ["ORD-20261219-02"],
  "vehicle_id": "VEH-02",
  "instruction": "Utamakan pesanan hotel dan hindari tiba setelah pukul 12.00",
  "replace_recommendation_id": "REC-AI-101"
}
```
- Jika `batch_ids`/`order_ids` kosong: batch berstatus `MENUNGGU_LOGISTIK` atau `DIALOKASIKAN_EKSPOR` yang belum masuk rencana aktif; pesanan `SEDANG_DISIAPKAN`/`SIAP_DIKIRIM` dengan `delivery_date == trip_date`, belum masuk rencana, **dan teralokasi penuh** (BR-20). `trip_date` default: tanggal kirim terdekat dari pesanan, atau tanggal `clock.now()`. `MENUNGGU_NEGOSIASI` diabaikan; `PRE_ORDER` terkonfirmasi tanpa alokasi penuh masuk `unassigned_items`.
- Jika `vehicle_id` kosong: armada ber-box termal yang cukup dan termurah; armada tanpa box termal hanya dipakai bila tidak ada pilihan lain, disertai peringatan. Aturan yang sama berlaku untuk draf otomatis.
- Saat mengganti draf, muatan milik draf lain tidak ikut diambil. Muatan yang ditahan (`cargo_held`) ikut terpilih.
- Draf buatan pengelola dan hasil `reject` (`DIREVISI_AI`) **dibekukan**: tidak diisi muatan baru dan hanya disusun ulang bila sudah tidak berlaku (dicatat di `discussion_history`).
- `replace_recommendation_id` (opsional): draf `MENUNGGU_PERSETUJUAN`/`DIREVISI_AI`, atau rencana `DITOLAK` dengan `cargo_held: true`, yang diganti; draf lama menjadi `DITOLAK` (alasan "Disusun ulang") dan itemnya boleh dipakai ulang. Hasil `created_by: PENGELOLA`, `trigger: MANUAL`.
- `instruction` (maks. 300 karakter): ditafsirkan agen sebagai prioritas/batasan tambahan; BR-01 dan BR-11..BR-14 tidak bisa dilanggar. Dicatat sebagai entri pertama `discussion_history` (`role: HUB`).
- `201 AiRecommendation` (`MENUNGGU_PERSETUJUAN`). LLM menjelaskan; jika LLM gagal, jalur aturan dengan `is_fallback_mode: true`.
- `400`: tidak ada muatan (`"Tidak ada muatan yang perlu diangkut untuk tanggal tersebut."`); item sudah dalam rencana aktif (`"BATCH-BDG-002 sudah termasuk dalam rencana REC-AI-101."`). `404`: `vehicle_id`, `batch_ids`, `order_ids`, atau `replace_recommendation_id` tidak dikenal. `400` juga untuk `trip_date` yang sudah lewat, armada tidak tersedia pada tanggal itu, item yang belum bisa diangkut, atau rencana pengganti yang bukan draf maupun ditahan. Muatan yang tidak muat/tidak memenuhi syarat tidak menggagalkan rencana; dicatat di `unassigned_items` dan `warnings`.

**`POST /api/ai/recommendations/{id}/approve`** — hanya `MENUNGGU_PERSETUJUAN`/`DIREVISI_AI`. `200`: `status: "DISETUJUI"`. Efek di §4.2. Diperiksa ulang lebih dulu; bila gagal `400` diakhiri `"Susun ulang rencana ini."` (jam berangkat lewat, muatan berubah, armada tidak tersedia, melebihi kapasitas armada, kapasitas cold storage tidak cukup). `404`; `400` (`"Rencana ini sudah disetujui."` / `"Rencana ini sudah ditolak."`).

**`POST /api/ai/recommendations/{id}/reject`** — `{ "reason": "Biaya terlalu mahal" }` (1–300 karakter, kosong `422`). Hanya `MENUNGGU_PERSETUJUAN`/`DIREVISI_AI`. `200`: rencana revisi `DIREVISI_AI` (stop/armada/metrik dapat berubah); `discussion_history` +2 entri (`HUB`, `AI`). **Wajib ada cadangan deterministik** jika LLM gagal: biaya mahal → armada lebih murah; jadwal tidak cocok → geser jam berangkat; urutan kurang sesuai → urutan terbaik berikutnya; kapasitas/jenis kendaraan → armada lebih besar; `is_fallback_mode: true`. Jadwal digeser sebesar `dispatch_preparation_minutes` (lebih awal; lebih lambat bila sudah paling awal atau alasan menyebut "pagi"). Revisi harus mengangkut semua muatan yang sama. Tanpa alternatif, atau alasan tidak dikenali: `DITOLAK` dengan penjelasan dan `cargo_held: true`; muatannya tidak direncanakan otomatis sampai "Susun Ulang". Rencana `DISETUJUI` ke atas: `400` `"Rencana yang sudah disetujui tidak bisa ditolak."`

**`POST /api/ai/recommendations/{id}/dispatch`** — tanpa isi. Hanya `DISETUJUI`. **Mode ketat (BR-15).** `200`: `status: "BERJALAN"`, `dispatched_at = clock.now()`, ETA dihitung ulang, stop 1 `SELESAI`. `400`: bukan `DISETUJUI` (`"Rencana belum disetujui."`); masih ada pesanan muatan hub yang belum siap (`"Masih ada pesanan muatan hub yang belum berstatus Siap Dikirim: ORD-20261219-02."`); armada masih di perjalanan lain (`"Armada VEH-02 masih dalam perjalanan lain."`). ETA dan `estimated_return_time` digeser sebesar `clock.now() - departure_time`; `departure_time` tetap jadwal semula.

**`GET /api/operations`** — query opsional `trip_date`, `trip_recommendation_id`, `delivery_status`. `200 OperationTask[]` untuk rencana `DISETUJUI`/`BERJALAN`/`SELESAI`, termasuk pesanan `SELESAI` (sub-menu *Terselesaikan*). `expected_kg` = berat saat direncanakan, `actual_kg` = hasil timbang terakhir (`null` bila belum). `current_location` dihitung per muatan.

### 6.4 Katalog dan pesanan

**`GET /api/catalog`** — query opsional `delivery_date` (`YYYY-MM-DD`). → `200 CatalogProduct[]` (4 produk). Tanpa `delivery_date`, tiap produk dihitung pada tanggal kirim paling awal kategorinya (BR-26): `PREMIUM` pada H+2, `FLASH_SALE` pada hari ini. Dengan `delivery_date`, semua produk dihitung pada tanggal itu. **[UBAH audit S6–S7]** Kategori yang lead time-nya belum terpenuhi pada tanggal itu tetap muncul (`200`) dengan `available_stock_kg: 0`; `400` hanya bila `delivery_date` sebelum hari ini (jam aplikasi).

**`POST /api/orders`**
```json
{
  "buyer_name": "Dapur MBG Denpasar Barat",
  "buyer_type": "DAPUR_MBG",
  "recipient_name": "Pak Made Santosa",
  "recipient_phone": "081200000001",
  "delivery_location_id": "LOC-PBL-01",
  "delivery_date": "2026-12-21",
  "items": [ { "product_id": "CAT-FLASH-A", "qty_kg": 18.0 } ]
}
```
- Backend menghitung `title`, `price_per_kg`, `subtotal`, `total_amount`.
- **`REGULER`** (semua item stoknya cukup): wajib lead time per kategori, nilai terbesar untuk pesanan campuran (BR-17); alokasi FEFO (sisa umur terkecil dulu); `available_kg` berkurang; `201 Order` dengan `order_type: "REGULER"`, `LUNAS`, `SEDANG_DISIAPKAN`.
- **`PRE_ORDER`** (ada item `qty_kg > available_stock_kg`; di UI tombol checkout berlabel **"Kirim Pengajuan"**, bukan "Bayar"): seluruh item harus `PREMIUM`; bebas lead time; tanpa alokasi; `201 Order` `MENUNGGU_NEGOSIASI`, `MENUNGGU_KESEPAKATAN`, dengan `whatsapp_draft_message` dan `whatsapp_url`; `requested_delivery_date` diisi, `delivery_date` = `null` sampai konfirmasi.
- Error `400`: stok layak jual untuk tanggal kirim tidak cukup (BR-23, `"Stok layak jual untuk tanggal kirim tersebut tidak mencukupi."`); `delivery_date` kurang dari lead time untuk `REGULER` (`"Pengiriman minimal H+2 dari hari ini untuk produk Premium."`; angka mengikuti kategori terlama); ada `FLASH_SALE` yang melebihi stok (`"Stok Flash Sale — Grade A tidak cukup (tersedia 18.0 kg); pre-order hanya untuk produk Premium."`). `404`: `product_id`/`delivery_location_id` tidak dikenal (lokasi harus bertipe `PEMBELI`). `422`: `qty_kg <= 0`, `items` kosong, `recipient_name`/`recipient_phone` kosong. **[UBAH audit S6–S7]** `422` juga bila `recipient_phone` bukan 8–15 digit (boleh diawali `+`; antar digit boleh satu spasi atau `-`).

**`GET /api/orders`** — query opsional `buyer_name`, `delivery_status`, `order_type`. `200 Order[]`.

**`POST /api/orders/{order_id}/confirm-negotiation`** — hanya `PRE_ORDER` berstatus `MENUNGGU_NEGOSIASI`.
```json
{
  "items": [
    { "product_id": "CAT-PREM-A", "agreed_qty_kg": 50.0, "agreed_price_per_kg": 52000 }
  ],
  "agreed_delivery_date": "2026-12-23",
  "negotiation_notes": "Sepakat via WA."
}
```
- Semua item pesanan harus dicantumkan tepat sekali; item tak dikenal atau terlewat → `400`. `agreed_qty_kg > 0`; `agreed_delivery_date >= tanggal(clock.now())`.
- `400` jika harga kesepakatan di bawah floor tertinggi batch aktif kategori itu (`"Harga kesepakatan tidak boleh di bawah harga dasar petani."`) atau status bukan `MENUNGGU_NEGOSIASI`.
- Efek: `LUNAS`, `SEDANG_DISIAPKAN`, `delivery_date` = `agreed_delivery_date`, `qty_kg`/`price_per_kg`/`subtotal` diganti nilai kesepakatan, alokasi FEFO dicoba (boleh parsial/kosong; sisanya menunggu *backfill*). `200 Order`.

**`PATCH /api/orders/{order_id}/status`** — `{ "delivery_status": "SIAP_DIKIRIM" }`. Hanya transisi `SEDANG_DISIAPKAN → SIAP_DIKIRIM` (tombol "Pesanan Sudah Disiapkan"). `400` jika belum teralokasi penuh (`"Pesanan belum memiliki stok teralokasi penuh."`) atau transisi lain (`"Transisi status tidak diizinkan."`).

**`POST /api/orders/{order_id}/confirm-receipt`** — oleh pembeli: `{ "receipt_notes": "Barang sesuai." }` (opsional). Hanya `SEDANG_DIKIRIM` dengan `arrived_at != null`; selain itu `400` (`"Pesanan belum tiba, belum bisa dikonfirmasi."`). `200 Order` `SELESAI`, `received_at = clock.now()`. Efek batch (`HABIS_TERJUAL`) di §4.2.

**`POST /api/orders/{order_id}/cancel`** **[UBAH batal]** — oleh pembeli: `{ "reason": "Acara ditunda." }` (opsional, maks. 500 karakter; boleh tanpa body).
- Hanya `MENUNGGU_NEGOSIASI` atau `SEDANG_DISIAPKAN`, dan belum masuk rencana yang disetujui.
- `200 Order` dengan `delivery_status: "DIBATALKAN"`.
- `400`: `"Pesanan tidak bisa dibatalkan: sudah siap dikirim, masuk rencana pengiriman, selesai, atau sudah dibatalkan."` `404`: pesanan tidak ada.
- Efek: stok teralokasi kembali ke `available_kg` batch asal (BR-19 tetap berlaku), mengisi pre-order lain yang menunggu, dan draf rencana disusun ulang. Pengembalian dana diurus di luar sistem (§9).

**Pre-order lewat tanggal.** **[UBAH audit S6–S7]** Pre-order yang `delivery_date`-nya sudah lewat tidak lagi diisi *backfill*. Selama belum penuh, ia muncul di `unassigned_items` draf rencana dengan alasan `"Tanggal kirim sudah lewat; hubungi pembeli. ..."` (hanya bila ada draf). Sistem tidak membatalkan sendiri.

---

### 6.5 Nota petani, kas kelompok, dan dampak (BR-27)

**`GET /api/farmer-statements`** — query opsional `farmer_name`. `200 FarmerStatement[]`:
```json
{
  "farmer_name": "I Wayan Sudarma",
  "intake_kg": 120.0,
  "sold_kg": 43.0,
  "total_shrinkage_kg": 1.5,
  "farmer_payable_amount": 1505000,
  "lines": [
    { "batch_id": "BATCH-BDG-001", "grade": "A", "sold_kg": 25.0, "floor_price_per_kg": 35000, "amount": 875000 },
    { "batch_id": "BATCH-BDG-003", "grade": "A", "sold_kg": 18.0, "floor_price_per_kg": 35000, "amount": 630000 }
  ],
  "note": "Estimasi berdasarkan data simulasi. Hanya penjualan online pada pesanan SELESAI."
}
```
- `farmer_payable_amount` = Σ `amount`; `amount = ROUND_HALF_UP(sold_kg × floor_price_per_kg)`. Hanya baca.

**`GET /api/impact-summary`** — `200 ImpactSummary`:
```json
{
  "as_of": "2026-12-19T12:00:00+08:00",
  "intake_kg": 190.0,
  "sold_kg": 43.0,
  "total_shrinkage_kg": 1.5,
  "total_offline_sold_kg": 0.0,
  "food_loss_rate_percent": 0.8,
  "baseline_food_loss_rate_percent": 25.0,
  "food_loss_avoided_kg": 46.0,
  "gross_revenue": 2365000,
  "farmer_payable_total": 1505000,
  "kas_kelompok_tani": { "gross_surplus": 860000, "logistics_cost_total": 330000, "net": 530000 },
  "kas_per_kg_potential": 12326,
  "avg_farmer_price_per_kg": 35000,
  "baseline_farmer_price_per_kg": 30000,
  "farmer_price_uplift_percent": 16.7,
  "logistics_cost_per_kg": 7674,
  "savings_vs_separate_trips_percent": 38,
  "note": "Estimasi berdasarkan data simulasi."
}
```
- Rumus di BR-27. `avg_farmer_price_per_kg`, `farmer_price_uplift_percent`, `logistics_cost_per_kg`, dan `kas_per_kg_potential` bernilai `null` bila `sold_kg = 0`. `kas_per_kg_potential` = `kas_kelompok_tani.net / sold_kg` (potensi tambahan per kg bila kelompok membaginya; keputusan di luar sistem; `null` bila `sold_kg = 0`). `farmer_price_uplift_percent` = (`avg_farmer_price_per_kg` / `baseline_farmer_price_per_kg` − 1) × 100. `savings_vs_separate_trips_percent` mengikuti rata-rata `metrics` rencana `SELESAI` dan boleh `null`. Angka contoh hanya ilustrasi bentuk.
- `baseline_*` dari YAML `impact`. Tidak ada autentikasi.

---

## 7. Data Seed (dummy)

Seed membaca YAML untuk armada, *cold storage*, lokasi, dan harga acuan; tidak menanam angka domain di kode.
- **Batch `BATCH-BDG-001..006`:** 001 matang A (di *cold storage*), 002 matang B (menunggu logistik), 003 sangat matang 18 kg (langsung jual), 004 siap ekspor 30 kg, 005 matang B premium (di *cold storage*), **006 matang A berstatus `MENUNGGU_KEPUTUSAN_ALOKASI` dengan `routing_recommendation` terisi (untuk demo kartu keputusan)**. Batch 001–005 berstatus keputusan `DISETUJUI`; `REC-AI-101` berasal dari `created_by: SISTEM`.
- **Kapasitas *cold storage* seed:** `capacity_used_kg` = stok **fisik** di sana = Σ (`available_kg` + alokasi ke pesanan yang belum `SELESAI`) untuk batch dengan lokasi *cold storage*. Seed: `BATCH-BDG-001` berat **50,00 kg** (`available_kg` 25,00 + alokasi `ORD-20261219-03` 15,00 + alokasi pesanan `SELESAI` `ORD-20261219-04` 9,50 + `total_shrinkage_kg` 0,50 = 50,00) dan `BATCH-BDG-005` berat 25,00 kg (`available_kg` 25,00). Fisik: (25,00 + 15,00) + 25,00 = **65,00 kg**, cocok dengan `capacity_used_kg_initial: 65.0` di YAML (seed dan tes wajib memeriksanya).
- **Pemetaan ID pesanan seed (tetap, selaras dengan contoh di §5):** `ORD-20261219-01` = `PRE_ORDER` `MENUNGGU_NEGOSIASI` (tanpa alokasi); `-02` = `REGULER` flash sale 18,00 kg dari `BATCH-BDG-003` (di `REC-AI-101`); `-03` = `REGULER` Premium 15,00 kg dari `BATCH-BDG-001` (di `REC-AI-101`); `-04` = `REGULER` historis `SELESAI` (10,00 kg dipesan, `actual_qty_kg` 9,50, dari `BATCH-BDG-001`). `trip_recommendation_id` pada batch dan pesanan seed tetap `null` karena `REC-AI-101` masih `MENUNGGU_PERSETUJUAN`.
- **`batch_weight_logs` seed:** 1 baris untuk pesanan historis `ORD-20261219-04` (`expected_kg` 10,00, `actual_kg` 9,50, `shrinkage_kg` 0,50, tanpa `trip_stop_id`/`trip_stop_cargo_id`), bukan pada muatan `REC-AI-101`. Objek contoh di §5 (mis. `BATCH-BDG-001` berberat 40,0 dengan alokasi 14,5) menggambarkan keadaan **setelah timbang ulang saat demo**, bukan keadaan seed.
- 3 armada sewa (kapasitas berbeda), 1 *cold storage* (200 kg), 1 hub, 1 titik serah ekspor, 3 lokasi pembeli.
- **4 pesanan contoh:** 2 `REGULER` dalam `REC-AI-101`, **1 `PRE_ORDER` berstatus `MENUNGGU_NEGOSIASI`**, dan **1 `REGULER` historis berstatus `SELESAI`** (`arrived_at` dan `received_at` terisi, alokasi dan `actual_qty_kg` konsisten dengan BR-19; tanpa rencana, sehingga `logistics_cost_total` pada seed bernilai 0); 1 rekomendasi `REC-AI-101` dengan stop, muatan, dan `ai_tool_logs`; **1 `batch_weight_logs`** contoh.
- Pesanan `SELESAI` historis pada seed memastikan `farmer-statements` dan `impact-summary` tidak kosong saat demo.
- Nomor telepon dummy memakai pola jelas palsu (`0812000001xx`); tautan `wa.me` pada rekaman demo tidak boleh memakai nomor nyata.
- `REC-AI-101` memuat batch ekspor; seed menyetel `export_handover_date` batch tersebut sehingga `pickup_deadline`-nya konsisten dengan tanggal rencana.
- Seed dan `demo/reset` bersifat idempoten.
- **Tanggal pada contoh dokumen ini hanya ilustrasi.** Seed menurunkan semua tanggal relatif terhadap `initial_simulated_now` (YAML): `intake_time` batch hub = `sim_now − 2 jam`, batch *cold storage* = `sim_now − 1 hari`, `trip_date` = tanggal `sim_now` dengan `departure_time = sim_now + 1 jam`, `delivery_date` pesanan flash sale = tanggal `sim_now`. Ini mencegah stok seed langsung kedaluwarsa atau pesanan melanggar lead time.

---

## 8. Catatan Skema Data (acuan irisan S1)

- **14 tabel:** `farmers`, `delivery_locations`, `buyers`, `cold_storages`, `vehicles`, `trip_recommendations`, `batches`, `orders`, `order_items`, `order_item_allocations`, `trip_stops`, `trip_stop_cargos`, `ai_tool_logs`, `batch_weight_logs`.
- **Berat:** seluruh kolom berat (termasuk `vehicles.capacity_kg`, `cold_storages.capacity_*_kg`, `trip_recommendations.peak_load_kg`, `trip_stop_cargos.qty_kg`/`actual_qty_kg`) memakai `Numeric(10, 2)`. **Uang:** `Integer`.
- **`batches`:** tambah `total_shrinkage_kg >= 0`, `total_offline_sold_kg >= 0`, `flash_sale_schedule` (JSON, nullable), `farmer_price_confirmed_at` (nullable), `farmer_price_confirmation_notes` (Text, nullable); `production_cost_per_kg` dan `farmer_margin_per_kg` **NOT NULL** dan keduanya `> 0` (CHECK DB); `upper_bound_price_per_kg` dan `flash_sale_price_per_kg` *nullable*; **`floor_price_per_kg = production_cost_per_kg + farmer_margin_per_kg`** (CheckConstraint); `CheckConstraint`: `available_kg >= 0`, `recommended_price_per_kg >= floor_price_per_kg`.
- **Tambahan Rev. 3 pada `batches`:** `storage_route` *nullable*; `routing_decision_status`; `routing_recommendation` (JSON); `routing_decision_reason` (Text, nullable); `routing_decided_at` (nullable); `export_handover_date` (Date, nullable); nilai status baru `MENUNGGU_KEPUTUSAN_ALOKASI`. `pickup_deadline`, `is_sellable`, `sellable_until`, `hub_advisory` **tidak disimpan** (dihitung). **`trip_recommendations`:** tambah `created_by` dan `trigger`.
- **`orders`:** tambah `order_type`, `payment_status`, `recipient_name`, `recipient_phone` (NOT NULL), `requested_delivery_date`, `delivery_date` (nullable untuk `PRE_ORDER` baru), `ready_to_ship_at`, `dispatched_at`, `arrived_at`, `received_at`, `receipt_notes`, `negotiation_notes`, `whatsapp_draft_message`. **Jangan simpan `whatsapp_url`.**
- **`order_items`:** `qty_kg` (dipesan) dan `actual_qty_kg` (nullable). **`order_item_allocations`:** baris tidak pernah dihapus.
- **Normalisasi (ditegaskan 20 Des, dari tinjauan S1):** `batches.farmer_id` FK ke `farmers.id` (tanpa kolom `farmer_name`/`farmer_phone` di `batches`; keduanya diserialisasi dari relasi). `trip_recommendations` **tidak** menyimpan `batch_ids`/`order_ids`; keduanya diturunkan dari `trip_stop_cargos` (distinct `batch_id` dan `order_id` melalui `trip_stops`), karena draf `MENUNGGU_PERSETUJUAN`/`DITOLAK` belum mengisi `batches`/`orders.trip_recommendation_id` (baru diisi saat `approve`, §4.2) dan batch di *cold storage* yang diambil sebagian tetap berada di daftar. `batches.trip_recommendation_id` dan `orders.trip_recommendation_id` adalah FK satu arah, nullable, hanya terisi pada rencana `DISETUJUI`/`BERJALAN`/`SELESAI` (`trip_recommendations` dibuat lebih dulu). `order_item_allocations`: FK `batch_id` dan `order_item_id` dengan `ondelete="RESTRICT"`. Kolom aksi pada `trip_stop_cargos` bernama `action` (`LOAD`|`UNLOAD`).
- **`trip_stop_cargos`:** `actual_qty_kg` nullable. **`batch_weight_logs`:** FK `batch_id`, `order_id` (nullable), `trip_stop_id` (nullable), `trip_stop_cargo_id` (nullable); `shrinkage_kg > 0`; `actual_kg <= expected_kg`.
- **`buyers.phone`:** NOT NULL.
- **Integritas (audit S2–S5, revisi Alembic `d41f7a2c9e15`):** unik `uq_order_item_alloc_item_batch` (`order_item_id`, `batch_id`); FK nullable `batch_weight_logs.order_item_id`; indeks pada seluruh kolom FK; `farmers` unik (`name`, `phone`); `actual_qty_kg <= qty_kg` (`order_items`, `trip_stop_cargos`); persentase `0..100` (`maturity_percent_assumption`, utilisasi muatan, `savings_vs_separate_trips_percent`; rencana yang tidak hemat diisi `null`, bukan angka negatif).
- **Hanya PostgreSQL:** `shrinkage_kg = expected_kg - actual_kg` dan `available_kg + total_shrinkage_kg + total_offline_sold_kg <= weight_kg`. Tidak dipasang di SQLite karena `NUMERIC` di sana berupa float.
- **SQLite:** `PRAGMA foreign_keys=ON` diaktifkan oleh `build_engine()`.
- **Enum:** `Enum(..., native_enum=False, create_constraint=True, length=40)`.
- **SQLite vs PostgreSQL:** `Numeric` di SQLite dibaca sebagai float; kuantisasi `Decimal("0.01")` di service, jumlahkan di Python (bukan `func.sum` SQL), dan bandingkan `Decimal` di tes.

---

## 9. Di Luar Cakupan MVP (Jangan Dibangun)

- *Payment gateway*, status `BELUM_BAYAR`, verifikasi transfer, dan *refund* otomatis (`LUNAS` adalah simulasi).
- Autentikasi, login, RBAC multi-role.
- WhatsApp Business Cloud API resmi Meta, *push notification*, email.
- *Top-up* FEFO saat timbang ulang; surplus timbang.
- Pemindahan otomatis `SANGAT_MATANG` ke *cold storage* oleh agen, konfirmasi petani untuk setiap penurunan tier flash sale, dan login petani (konfirmasi dicatat pengelola).
- Alur retur/komplain pasca-terima.
- *Refund* untuk pesanan `DIBATALKAN` **[UBAH batal]**: diurus di luar sistem.
- Pembayaran kas kelompok ke petani, pembukuan keuangan kelompok, dan aturan bagi hasil (urusan kelompok tani; sistem hanya mencatat dan menampilkan, BR-27).

---

## 10. Dampak dan Tugas Tim

- **Aris (Frontend):** checkout (`recipient_name`, `recipient_phone`, lead time per kategori, opsi `PRE_ORDER` hanya `PREMIUM`); tab negosiasi (`wa.me` + tombol Salin + form multi-item `confirm-negotiation`); `/hub/operasional` (`GET /api/operations`, 4 sub-menu, form `reweigh` dengan `trip_stop_cargo_id`, tombol `SIAP_DIKIRIM` dan `dispatch`); tombol **"Konfirmasi Diterima"** pembeli (aktif hanya jika `arrived_at != null`); tombol "Reset Data Demo"; kolom `instruction` pada "Susun Ulang"; setelah `advance-time` ambil ulang rekomendasi, pesanan, operasi, dan lingkungan (tidak ada *push*).
- **Kas kelompok dan dampak (Aris & Nana):** halaman/kartu hanya-baca `GET /api/farmer-statements` (nota per petani) dan `GET /api/impact-summary` (kas kelompok tani, susut pangan terhindar, harga petani vs baseline, biaya logistik per kg). Beri label "estimasi berdasarkan data simulasi"; jangan membuat fitur pembagian kas. Katalog Premium memakai tanggal kirim H+2 (BR-26).
- **Pintu masuk tanpa login (Aris & Nana):** layar awal memilih peran **Pengelola Hub** atau **Pembeli** (dua tampilan berbeda, hanya di frontend; pembeli dikenali dari `buyer_name`/nomor telepon yang diingat browser). **Beranda Pengelola** berisi kartu keputusan yang dirangkai frontend dari endpoint yang ada: rencana pengiriman `MENUNGGU_PERSETUJUAN`/`DIREVISI_AI` (`GET /api/ai/recommendations`), `PRE_ORDER` `MENUNGGU_NEGOSIASI` (`GET /api/orders?delivery_status=MENUNGGU_NEGOSIASI`), advisory stok (`hub_advisory` dari `GET /api/batches`), dan pesanan menunggu `SIAP_DIKIRIM` (`GET /api/operations`). Menu lain: Stok (umur simpan, harga), Input Setoran, Operasional (4 sub-menu).
- **Alur Input Setoran (Aris & Nana):** menu Input Setoran punya tiga langkah. **(1) Setoran:** nama petani, grade, tingkat kematangan (label di §2), jumlah; boleh menambah banyak setoran; kolom opsional "tanggal serah ekspor" (default dari sistem). Tombol "Berikutnya". **(2) Penentuan Harga per grade:** isi biaya produksi + margin → harga dasar; panggil `price-preview` → tampilkan floor, rekomendasi, kolom harga final, jadwal flash sale, peringatan, dan tombol "Kirim ke petani via WA" (`farmer_whatsapp_url`); centang "Petani sudah menyetujui" → "Lanjutkan" memanggil `POST /api/batches` untuk tiap setoran. **(3) Rekomendasi Alokasi:** per batch tampil rute rekomendasi AI (`routing_recommendation`: opsi, margin, risiko, sisa umur, ringkasan; tampilkan "AI sedang menganalisis..." selama `analysis_status = MENUNGGU`), tombol "Setujui semua rekomendasi" atau ubah per batch (alasan opsional) → `POST /api/batches/routing-decisions`. Banner `hub_advisory` pada stok hub dengan tiga pilihan: Pindahkan ke Cold Storage / Biarkan (tunggu pembeli) / Catat Penjualan Offline.
- **Rencana otomatis & Pengajuan (Aris & Nana):** draf rencana pengiriman dibuat sistem dan tampil sebagai kartu di Beranda (`created_by: SISTEM`, tampilkan pemicunya); "Susun Ulang" membuka kolom instruksi → `generate` dengan `replace_recommendation_id`. Pada checkout `PRE_ORDER`, tombol berlabel **"Kirim Pengajuan"** (bukan "Beli"/"Bayar"), dengan keterangan bahwa harga dan jumlah akan dinegosiasikan. Stok yang `is_sellable: false` tidak tampil di katalog.
- **Nana (UI/UX):** layar penentuan harga (biaya produksi, margin, harga dasar, rekomendasi, harga final, jadwal flash sale, persetujuan petani) dan banner advisory stok; kartu status 4+1; Menu Operasional; Poster 4:5 (1080×1350 px) dengan QR tanpa login; label jujur "Pembayaran disimulasikan" pada status `LUNAS`.
- **Yogi (Riset):** (1) umur simpan stroberi segar (suhu ruang vs *cold storage* 0–2 °C + Q10), (2) `flash_sale_threshold_hours`, (3) rumus batas atas dan *flash sale* + *price cap*, (4) tarif truk, kapasitas, tarif *cold storage*, matriks jarak Bali, (5) batas minimum sisa umur saat tiba, (6) persentase *forecasting* `p_premium`/`p_flash`/`p_susut` dan diskon acuan flash sale, (7) `sangat_matang_max_hours_at_hub`, (8) `min_lead_time_days` per kategori, (9) `transit_shelf_life_loss_hours`, `max_hours_before_cold_storage`, dan `sangat_matang_max_hours_at_hub`, (10) harga ekspor per grade, `tie_margin_percent`, dan pengali risiko untuk skor alokasi, (11) jadwal serah armada ekspor (`export_handover_time`, `export_default_handover_days`).
- **Catatan stop pesanan campuran (Aris):** pesanan campuran (sebagian dari hub, sebagian dari *cold storage*) dikirim sebagai satu stop di leg `RETURN`; tampilan pesanan tidak boleh mengasumsikan satu jenis sumber. ETA dan `estimated_return_time` dapat berubah setelah `dispatch`; tampilkan nilai terbaru dari respons.
