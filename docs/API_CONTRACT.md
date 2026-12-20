# COLDCHAIN OS: KONTRAK API v4.0 (Sumber Kebenaran Backend)

- **Dari:** Parama (Backend & ML). **Untuk:** Aris (Frontend) dan agen coding.
- **Dasar:** draf kontrak FE (PDF), penyesuaian v2.0, kontrak v3.0, dan keputusan baru 16 Des: **logistik hanya satu skema, yaitu satu perjalanan truk sewa dua arah** (berangkat dan pulang), dengan rute disusun AI.
- **Penanda:** `[BARU]` tambahan sejak v3. `[UBAH]` berbeda dari draf FE/v3. `[HAPUS]` dibuang.
- **Base URL lokal:** `http://localhost:8000`, semua endpoint berawalan `/api`. Dokumen interaktif: `/docs`.
- **Status data:** seluruh angka domain (suhu, jam umur simpan, harga, tarif, jarak) masih **DUMMY** sampai divalidasi riset Yogi.
- Perubahan kontrak ini harus ditulis di file ini **sebelum** kode diubah, lalu diumumkan ke Aris.

## 0. Ringkasan perubahan dari v3 (wajib dibaca Aris)

1. `[HAPUS]` Opsi 1 (menumpang truk pulang kosong): field `option_type`, `draft_offer_message`, `estimated_savings_percent`, dan jenis kartu Opsi 1.
2. `[UBAH]` `AiRecommendation` kini satu **rencana perjalanan dua arah**: `vehicle`, `stops[]` (tiap stop punya `loads[]` dan `unloads[]`), `metrics`, `warnings`, `unassigned_items`. `route_plan` teks dan `truck_info` lama diganti.
3. `[BARU]` Siklus perjalanan: `generate` → `approve` → `dispatch` → stop selesai otomatis mengikuti jam simulasi. Status batch dan pesanan ikut berubah otomatis.
4. `[BARU]` Endpoint `GET /api/vehicles` dan `GET /api/delivery-locations`, serta endpoint `POST .../dispatch`.
5. `[UBAH]` Pesanan punya lokasi tujuan (`delivery_location_id`) dan alokasi batch per item. `PATCH /api/orders/{id}/status` hanya untuk satu transisi manual. Status `DIANGKUT_TRUK` dan `TIBA_DI_PEMBELI` diatur otomatis oleh perjalanan.
6. `[UBAH]` Batch `EKSPOR` kini ikut diangkut ke armada ekspor (BR-04 baru). Batch punya `available_kg`, `current_location`, `trip_recommendation_id`.
7. `[UBAH]` Kapasitas cold storage tidak lagi ditolak saat input setoran. Pemeriksaannya dilakukan saat perencanaan rute.

---

## 1. Konvensi Umum

| Hal | Aturan |
|---|---|
| Key JSON | `snake_case` |
| Angka | Rupiah (integer), kg, suhu (°C), jam, km dikirim sebagai angka murni. Format tampilan dilakukan frontend |
| Waktu | ISO 8601 zona WITA: `"2026-12-16T07:30:00+08:00"`. Tanggal saja: `"2026-12-16"`. Jam di `tracking_steps`: `"10:20"` |
| Jam acuan | Semua waktu "sekarang" memakai **jam simulasi** (`simulated_now`), bukan jam komputer |
| Kategori (BR-02) | `remaining_shelf_life_hours > 48` = `PREMIUM`; `<= 48` = `FLASH_SALE` |
| CORS | Izinkan `http://localhost:5173` dan domain deploy frontend |
| Autentikasi | Tidak ada di MVP. Pengalih mode Hub/Pembeli hanya di frontend |
| Format error | Selalu `{"detail": "<string Indonesia>"}`. `400` aturan bisnis dilanggar, `404` tidak ditemukan, `422` validasi input |

```json
{ "detail": "Harga jual tidak boleh di bawah harga dasar petani (Rp35.000)." }
```

## 2. Enum

| Nama | Nilai |
|---|---|
| `grade` | `A`, `B` |
| `maturity_level` | `SANGAT_MATANG`, `CUKUP_MATANG`, `SIAP_EKSPOR` |
| `storage_route` | `COLD_STORAGE`, `LANGSUNG_JUAL`, `EKSPOR` |
| `category` | `PREMIUM`, `FLASH_SALE`, `null` (untuk `EKSPOR`) |
| `status` (batch) | `MENUNGGU_LOGISTIK`, `DALAM_PENGIRIMAN_KE_COLD_STORAGE`, `TERSEDIA_DI_KATALOG`, `HABIS_TERJUAL`, `DIALOKASIKAN_EKSPOR`, `DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR`, `DISERAHKAN_KE_ARMADA_EKSPOR` |
| `current_location` | `HUB`, `DALAM_PERJALANAN`, `COLD_STORAGE`, `ARMADA_EKSPOR`, `PEMBELI` |
| `price_source` | `AUTO`, `MANUAL` |
| `monitoring_phase_1_outside.source` | `BMKG_API`, `STATIC_FALLBACK` |
| `prediction_method` | `RANDOM_FOREST`, `Q10_FORMULA` (cadangan) |
| `status` (rekomendasi/perjalanan) | `MENUNGGU_PERSETUJUAN`, `DIREVISI_AI`, `DISETUJUI`, `BERJALAN`, `SELESAI`, `DITOLAK` |
| `leg` | `OUTBOUND` (berangkat), `RETURN` (pulang) |
| `stop_type` / `location_type` | `HUB`, `PEMBELI`, `COLD_STORAGE`, `ARMADA_EKSPOR` |
| `stop.status` | `MENUNGGU`, `SELESAI` |
| `cargo_type` | `KE_PEMBELI`, `KE_COLD_STORAGE`, `KE_ARMADA_EKSPOR`, `DARI_COLD_STORAGE_KE_PEMBELI` |
| `tool_calls[].status` | `OK`, `FALLBACK`, `ERROR` |
| `discussion_history[].role` | `HUB`, `AI` |
| `buyer_type` | `HOTEL_RITEL`, `KAFE_BAKERY`, `DAPUR_MBG`, `LAINNYA` |
| `delivery_status` | `PESANAN_MASUK`, `DISIAPKAN_DI_HUB`, `DIANGKUT_TRUK`, `TIBA_DI_PEMBELI` |
| `category_code` | `PREMIUM_GRADE_A`, `PREMIUM_GRADE_B`, `FLASH_SALE_GRADE_A`, `FLASH_SALE_GRADE_B` |

## 3. Aturan Bisnis yang Mempengaruhi Kontrak

| ID | Aturan |
|---|---|
| BR-01 | **Hard floor.** `recommended_price_per_kg >= floor_price_per_kg` selalu. Jika diskon menyentuh batas, backend menahan harga di floor dan mengisi `is_at_floor_price: true`. Harga manual di bawah floor ditolak `400` |
| BR-02 | Kategori dari sisa jam umur simpan (`> 48` Premium, `<= 48` Flash Sale) |
| BR-03 | `SANGAT_MATANG` tidak masuk cold storage: `LANGSUNG_JUAL`, langsung `FLASH_SALE`, tersedia di katalog dari hub |
| BR-04 `[UBAH]` | `SIAP_EKSPOR`: `storage_route = EKSPOR`, `category = null`, **tidak muncul di katalog**, tetapi **diangkut ke titik serah armada ekspor** dalam perjalanan berangkat |
| BR-05 | Rekomendasi AI tidak mengubah status final sebelum `approve`. Perjalanan baru mulai setelah `dispatch` |
| BR-06 | Sisa umur dihitung dua fase. Lama di luar (`hours_outside`) untuk batch cold storage memakai ETA stop cold storage pada rencana, lalu waktu aktual setelah perjalanan berjalan |
| BR-07 | `grade` dan `maturity_level` adalah dua atribut terpisah |
| BR-08 | Setiap pemanggilan tool agen dicatat di `tool_calls` dan ditampilkan di UI |
| BR-09 | `hub_net_margin_per_kg = recommended_price_per_kg - floor_price_per_kg - estimated_logistics_and_storage_cost_per_kg`. Bisa negatif, UI memberi peringatan |
| BR-10 | Pembeli tidak melihat `floor_price_per_kg` (tidak ada di `/api/catalog`) |
| BR-11 `[BARU]` | Satu pesanan dikirim dalam **satu stop**. Jika alokasinya campuran (stok hub dan cold storage), stop berada di leg `RETURN` dan stok hub ikut sepanjang perjalanan (muncul di `warnings` jika sisa umur saat tiba di bawah batas minimum) |
| BR-12 `[BARU]` | Muatan di setiap titik perjalanan tidak boleh melebihi `vehicle.capacity_kg` |
| BR-13 `[BARU]` | Pesanan yang diambil saat pulang hanya dari stok yang **sudah tercatat di cold storage sebelum rencana dibuat**. Stok yang baru dibongkar pada trip yang sama tidak dipakai |
| BR-14 `[BARU]` | Biaya trip = `base_fee + per_km_fee × total_distance_km` (integer rupiah). Dibagi ke muatan **proporsional berat** dan **ditanggung hub**, lalu masuk ke `estimated_logistics_and_storage_cost_per_kg` |
| BR-15 `[BARU]` | `DIANGKUT_TRUK` dan `TIBA_DI_PEMBELI` hanya diubah oleh perjalanan, tidak oleh klien |

---

## 4. Skema Objek

### 4.1 Batch

```json
{
  "batch_id": "BATCH-BDG-001",
  "farmer_name": "I Wayan Sudarma",
  "farmer_phone": "081234567801",
  "intake_time": "2026-12-15T07:30:00+08:00",
  "weight_kg": 40,
  "available_kg": 25,
  "grade": "A",
  "maturity_level": "CUKUP_MATANG",
  "maturity_percent_assumption": 85,
  "floor_price_per_kg": 35000,
  "normal_price_per_kg": 55000,
  "recommended_price_per_kg": 55000,
  "price_source": "AUTO",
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
    "estimated_shelf_life_after_phase_1_hours": 84
  },
  "monitoring_phase_2_cold_storage": {
    "cold_storage_partner": "Cold Storage Mitra Tabanan",
    "storage_temp_c": 2.0,
    "hours_in_storage": 10,
    "prediction_method": "RANDOM_FOREST",
    "remaining_shelf_life_hours": 74
  },
  "remaining_shelf_life_hours": 74,
  "category": "PREMIUM",
  "status": "TERSEDIA_DI_KATALOG"
}
```

- `[BARU]` `available_kg` = stok yang belum dipesan atau terjual (dikurangi saat pesanan dibuat). `current_location`. `trip_recommendation_id` (null jika belum masuk rencana).
- `remaining_shelf_life_hours` ada di level atas untuk semua batch (null untuk `EKSPOR`). Nilainya sama dengan yang ada di `monitoring_phase_2_cold_storage` jika objek itu ada.
- `monitoring_phase_1_outside` dan `monitoring_phase_2_cold_storage` boleh `null` (contoh: `EKSPOR`, atau cold storage belum dimasuki). Frontend wajib menangani `null`.
- Angka contoh (84 jam, 74 jam) hanya data tiruan. Nilai sebenarnya dihitung mesin umur simpan.

### 4.2 Vehicle `[BARU]`

```json
{
  "vehicle_id": "VEH-02",
  "vendor_name": "Mitra Sewa Bali Fresh Trans",
  "vehicle_type": "Pick-up Box Termal",
  "plate_number": "DK 9021 FC",
  "capacity_kg": 150,
  "has_thermal_box": true,
  "base_fee": 150000,
  "per_km_fee": 2500,
  "is_available": true
}
```

### 4.3 DeliveryLocation `[BARU]`

```json
{
  "location_id": "LOC-PBL-01",
  "name": "Dapur MBG Denpasar Barat",
  "area": "Denpasar",
  "location_type": "PEMBELI",
  "latitude": -8.6500,
  "longitude": 115.2000
}
```

Seed minimal: 1 `HUB`, 1 `COLD_STORAGE`, 1 `ARMADA_EKSPOR` (titik serah dummy), 3–4 `PEMBELI`. Jarak dan waktu tempuh dihitung dari tabel tetap di backend (tidak dikirim ke frontend).

### 4.4 AiRecommendation (rencana perjalanan dua arah) `[UBAH]`

```json
{
  "recommendation_id": "REC-AI-101",
  "status": "MENUNGGU_PERSETUJUAN",
  "trip_date": "2026-12-16",
  "batch_ids": ["BATCH-BDG-002", "BATCH-BDG-003", "BATCH-BDG-004", "BATCH-BDG-001"],
  "order_ids": ["ORD-20261215-02", "ORD-20261215-03"],
  "vehicle": {
    "vehicle_id": "VEH-02",
    "vendor_name": "Mitra Sewa Bali Fresh Trans",
    "vehicle_type": "Pick-up Box Termal",
    "plate_number": "DK 9021 FC",
    "capacity_kg": 150,
    "has_thermal_box": true,
    "base_fee": 150000,
    "per_km_fee": 2500
  },
  "departure_time": "2026-12-16T07:00:00+08:00",
  "estimated_return_time": "2026-12-16T12:40:00+08:00",
  "dispatched_at": null,
  "completed_at": null,
  "stops": [
    {
      "stop_no": 1, "leg": "OUTBOUND", "stop_type": "HUB",
      "location_id": "LOC-HUB-01", "location_name": "Hub Stroberi Bedugul",
      "eta": "2026-12-16T07:00:00+08:00", "status": "MENUNGGU",
      "loads": [
        { "cargo_type": "KE_PEMBELI", "batch_id": "BATCH-BDG-003", "order_id": "ORD-20261215-02", "qty_kg": 18 },
        { "cargo_type": "KE_COLD_STORAGE", "batch_id": "BATCH-BDG-002", "order_id": null, "qty_kg": 25 },
        { "cargo_type": "KE_ARMADA_EKSPOR", "batch_id": "BATCH-BDG-004", "order_id": null, "qty_kg": 30 }
      ],
      "unloads": []
    },
    {
      "stop_no": 2, "leg": "OUTBOUND", "stop_type": "COLD_STORAGE",
      "location_id": "LOC-CS-01", "location_name": "Cold Storage Mitra Tabanan",
      "eta": "2026-12-16T08:10:00+08:00", "status": "MENUNGGU",
      "loads": [],
      "unloads": [ { "cargo_type": "KE_COLD_STORAGE", "batch_id": "BATCH-BDG-002", "order_id": null, "qty_kg": 25 } ]
    },
    {
      "stop_no": 3, "leg": "OUTBOUND", "stop_type": "PEMBELI",
      "location_id": "LOC-PBL-01", "location_name": "Dapur MBG Denpasar Barat",
      "eta": "2026-12-16T09:20:00+08:00", "status": "MENUNGGU",
      "loads": [],
      "unloads": [ { "cargo_type": "KE_PEMBELI", "batch_id": "BATCH-BDG-003", "order_id": "ORD-20261215-02", "qty_kg": 18 } ]
    },
    {
      "stop_no": 4, "leg": "OUTBOUND", "stop_type": "ARMADA_EKSPOR",
      "location_id": "LOC-EXP-01", "location_name": "Titik Serah Armada Ekspor",
      "eta": "2026-12-16T10:00:00+08:00", "status": "MENUNGGU",
      "loads": [],
      "unloads": [ { "cargo_type": "KE_ARMADA_EKSPOR", "batch_id": "BATCH-BDG-004", "order_id": null, "qty_kg": 30 } ]
    },
    {
      "stop_no": 5, "leg": "RETURN", "stop_type": "COLD_STORAGE",
      "location_id": "LOC-CS-01", "location_name": "Cold Storage Mitra Tabanan",
      "eta": "2026-12-16T11:10:00+08:00", "status": "MENUNGGU",
      "loads": [ { "cargo_type": "DARI_COLD_STORAGE_KE_PEMBELI", "batch_id": "BATCH-BDG-001", "order_id": "ORD-20261215-03", "qty_kg": 15 } ],
      "unloads": []
    },
    {
      "stop_no": 6, "leg": "RETURN", "stop_type": "PEMBELI",
      "location_id": "LOC-PBL-02", "location_name": "Hotel Contoh Bedugul",
      "eta": "2026-12-16T11:50:00+08:00", "status": "MENUNGGU",
      "loads": [],
      "unloads": [ { "cargo_type": "DARI_COLD_STORAGE_KE_PEMBELI", "batch_id": "BATCH-BDG-001", "order_id": "ORD-20261215-03", "qty_kg": 15 } ]
    },
    {
      "stop_no": 7, "leg": "RETURN", "stop_type": "HUB",
      "location_id": "LOC-HUB-01", "location_name": "Hub Stroberi Bedugul",
      "eta": "2026-12-16T12:40:00+08:00", "status": "MENUNGGU",
      "loads": [], "unloads": []
    }
  ],
  "metrics": {
    "total_distance_km": 120,
    "total_cost": 450000,
    "cost_per_kg": 5114,
    "outbound_load_utilization_percent": 49,
    "return_load_utilization_percent": 10,
    "peak_load_kg": 73,
    "savings_vs_separate_trips_percent": 38
  },
  "ai_explanation": "Satu perjalanan menggabungkan 3 tujuan berangkat dan 1 pesanan pulang. Stroberi sangat matang diantar paling awal agar tiba segar ...",
  "warnings": [],
  "unassigned_items": [],
  "is_fallback_mode": false,
  "tool_calls": [
    { "step": 1, "tool_name": "get_pending_cargo", "summary": "4 batch dan 2 pesanan untuk 2026-12-16.", "status": "OK", "duration_ms": 31 },
    { "step": 2, "tool_name": "list_vehicles", "summary": "3 armada tersedia, 2 cukup kapasitas.", "status": "OK", "duration_ms": 12 },
    { "step": 3, "tool_name": "plan_route", "summary": "Urutan terbaik dari 120 kemungkinan, jarak 120 km.", "status": "OK", "duration_ms": 87 },
    { "step": 4, "tool_name": "check_constraints", "summary": "Kapasitas dan sisa umur saat tiba memenuhi syarat.", "status": "OK", "duration_ms": 22 },
    { "step": 5, "tool_name": "compute_cost", "summary": "Total Rp450.000, Rp5.114/kg.", "status": "OK", "duration_ms": 9 }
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
- Stop pertama dan terakhir selalu `HUB` (berangkat dan kembali). `stop_no` berurutan mulai 1. Boleh ada stop cold storage di kedua leg, atau digabung satu stop yang punya `loads` sekaligus `unloads`.
- `loads[]`/`unloads[]`: `{ cargo_type, batch_id, order_id (null jika tanpa pesanan), qty_kg }`.
- `metrics.savings_vs_separate_trips_percent` boleh `null` jika belum dihitung. `outbound_*`/`return_*` dihitung dari muatan puncak tiap leg dibanding `capacity_kg`.
- `warnings[]`: string (contoh: "Sisa umur BATCH-BDG-003 saat tiba 6 jam, di bawah batas minimum."). `unassigned_items[]`: `{ "type": "BATCH" | "ORDER", "id": "string", "reason": "string" }` untuk muatan yang tidak muat atau tidak memenuhi syarat.
- `tool_calls[]`: `{ step, tool_name, summary, status, duration_ms }`. `discussion_history[]`: `{ role, message, timestamp }`.
- `dispatched_at` dan `completed_at` null sampai terjadi. Setelah `dispatch`, ETA semua stop dihitung ulang dari `dispatched_at`.

### 4.5 CatalogProduct

```json
{
  "product_id": "CAT-PREM-A",
  "category_code": "PREMIUM_GRADE_A",
  "title": "Stroberi Premium — Grade A",
  "tier": "PREMIUM",
  "grade": "A",
  "price_per_kg": 55000,
  "original_price_per_kg": 55000,
  "available_stock_kg": 25,
  "min_remaining_shelf_life_hours": 74,
  "origin_tag": "Cold Storage Terpantau",
  "highlights": ["Ukuran besar dan bentuk mulus", "Daya simpan panjang (> 48 jam)"],
  "transparency_note": "Disimpan stabil di cold storage mitra. Prediksi sisa kesegaran: 74 jam.",
  "source_batch_ids": ["BATCH-BDG-001"]
}
```

- `floor_price_per_kg` tidak ada (BR-10).
- Selalu 4 produk (satu per `category_code`), `available_stock_kg` bisa `0`.
- Agregasi dari batch berstatus `TERSEDIA_DI_KATALOG`: `available_stock_kg` = jumlah `available_kg`; `price_per_kg` dan `original_price_per_kg` = rata-rata tertimbang `available_kg` (dibulatkan); `min_remaining_shelf_life_hours` = terkecil. Batch `EKSPOR` tidak pernah masuk.

### 4.6 Order `[UBAH]`

```json
{
  "order_id": "ORD-20261215-02",
  "buyer_name": "Dapur MBG Denpasar Barat",
  "buyer_type": "DAPUR_MBG",
  "delivery_location_id": "LOC-PBL-01",
  "delivery_location_name": "Dapur MBG Denpasar Barat",
  "delivery_date": "2026-12-16",
  "created_at": "2026-12-15T10:20:00+08:00",
  "items": [
    {
      "product_id": "CAT-FLASH-A",
      "title": "Flash Sale — Grade A",
      "qty_kg": 18,
      "price_per_kg": 39000,
      "subtotal": 702000,
      "allocations": [ { "batch_id": "BATCH-BDG-003", "qty_kg": 18 } ]
    }
  ],
  "total_amount": 702000,
  "delivery_status": "DISIAPKAN_DI_HUB",
  "delivery_leg": "OUTBOUND",
  "trip_recommendation_id": "REC-AI-101",
  "tracking_steps": [
    { "step": "PESANAN_MASUK", "label": "Pesanan Masuk", "done": true, "time": "10:20" },
    { "step": "DISIAPKAN_DI_HUB", "label": "Disiapkan di Hub", "done": true, "time": "10:45" },
    { "step": "DIANGKUT_TRUK", "label": "Diangkut Truk", "done": false, "time": null },
    { "step": "TIBA_DI_PEMBELI", "label": "Tiba di Pembeli", "done": false, "time": null }
  ],
  "farmer_receipt_preview_optional": null
}
```

- `[BARU]` `delivery_location_id`, `delivery_location_name`, `delivery_leg` (`OUTBOUND`/`RETURN`, null sebelum masuk rencana), `trip_recommendation_id` (null sebelum masuk rencana), `items[].allocations` (alokasi batch urutan FEFO, terisi saat pesanan dibuat).
- `delivery_leg` = `RETURN` jika ada alokasi dari batch cold storage, selain itu `OUTBOUND` (BR-11).
- `farmer_receipt_preview_optional` boleh `null`. Bentuk isinya tetap seperti draf FE (`farmer_name`, `sold_kg`, `sold_price_per_kg`, `floor_price_per_kg`, `gross_amount`, `logistics_fee_deduction`, `net_to_farmer`). Karena biaya logistik ditanggung hub (BR-14), `logistics_fee_deduction` bernilai `0` pada MVP.

### 4.7 Environment

```json
{
  "weather_bmkg": {
    "region": "Kecamatan Baturiti (Bedugul), Tabanan, Bali",
    "temperature_c": 21.5,
    "humidity_percent": 82,
    "condition": "Berawan Tebal",
    "is_fallback_static": false,
    "last_updated": "2026-12-15T12:00:00+08:00"
  },
  "cold_storage_simulator": {
    "partner_name": "Cold Storage Mitra Tabanan",
    "current_temp_c": 2.0,
    "safe_min_temp_c": 0.0,
    "safe_max_temp_c": 4.0,
    "capacity_used_kg": 65,
    "capacity_total_kg": 200
  },
  "simulated_now": "2026-12-15T12:00:00+08:00"
}
```

`capacity_used_kg` bertambah saat bongkar `KE_COLD_STORAGE` dan berkurang saat muat `DARI_COLD_STORAGE_KE_PEMBELI`.

---

## 5. Endpoint

### 5.1 `GET /api/batches`
Query opsional: `category`, `status`, `current_location`. Respons `200`: `Batch[]` (terbaru dulu).

### 5.2 `POST /api/batches` (input setoran)
```json
{
  "farmer_name": "I Wayan Sudarma",
  "farmer_phone": "081234567801",
  "weight_kg": 40,
  "grade": "A",
  "maturity_level": "CUKUP_MATANG",
  "maturity_percent_assumption": 85,
  "floor_price_per_kg": 35000
}
```
- `intake_time` opsional (default `simulated_now`). `maturity_percent_assumption` opsional. `normal_price_per_kg` tidak dikirim (backend mengambil harga acuan per grade dari config).
- Validasi `422`: `weight_kg` > 0, `floor_price_per_kg` > 0, `grade`/`maturity_level` valid, `farmer_name` tidak kosong.
- Efek: `SANGAT_MATANG` → `LANGSUNG_JUAL`, `FLASH_SALE`, status `TERSEDIA_DI_KATALOG`, lokasi `HUB`. `SIAP_EKSPOR` → `EKSPOR`, `category: null`, status `DIALOKASIKAN_EKSPOR`. `CUKUP_MATANG` → `COLD_STORAGE`, status `MENUNGGU_LOGISTIK`. **Tidak ada pemicu agen otomatis**: rencana dibuat lewat tombol (5.10).
- Respons `201`: `Batch` (dengan `routing_note`).

### 5.3 `PATCH /api/batches/{batch_id}/price`
Permintaan: `{ "price_per_kg": 40000 }`. Respons `200`: `Batch` (`price_source: "MANUAL"`, `is_at_floor_price` terhitung ulang).
Error: `400` jika di bawah floor (`"Harga jual tidak boleh di bawah harga dasar petani (Rp35.000)."`), `400` jika batch `EKSPOR` (`"Batch ekspor tidak dijual lewat katalog."`), `404` jika batch tidak ada. Harga `MANUAL` dipertahankan saat hitung ulang selama tidak di bawah floor.

### 5.4 `POST /api/simulate/temperature`
Permintaan: `{ "storage_temp_c": 6.0 }` (rentang -5 sampai 40, jika tidak `422`: `"Suhu harus antara -5 dan 40 °C."`). Respons `200`: `Batch[]` setelah hitung ulang.

### 5.5 `POST /api/simulate/advance-time`
Permintaan: `{ "hours": 12 }` (> 0 dan ≤ 168). Respons `200`: `Batch[]`. Memajukan `simulated_now`, menghitung ulang umur simpan, dan **menyelesaikan stop perjalanan `BERJALAN`** yang ETA-nya terlewati (lihat bagian 6). Setelah memanggil ini, frontend mengambil ulang `/api/ai/recommendations`, `/api/orders`, dan `/api/environment`.

### 5.6 `GET /api/environment`
Respons `200`: objek **Environment** (4.7). Jika BMKG gagal: `is_fallback_static: true` dengan data statis.

### 5.7 `GET /api/vehicles` `[BARU]`
Respons `200`: `Vehicle[]`.

### 5.8 `GET /api/delivery-locations` `[BARU]`
Query opsional: `location_type`. Respons `200`: `DeliveryLocation[]`.

### 5.9 `GET /api/ai/recommendations`
Query opsional: `status`. Respons `200`: `AiRecommendation[]`.

### 5.10 `POST /api/ai/recommendations/generate` ("Buat Rencana Pengiriman")
Permintaan (semua field opsional):
```json
{
  "trip_date": "2026-12-16",
  "batch_ids": ["BATCH-BDG-002"],
  "order_ids": ["ORD-20261215-02"],
  "vehicle_id": "VEH-02"
}
```
- Jika `batch_ids`/`order_ids` kosong, backend memilih otomatis: batch berstatus `MENUNGGU_LOGISTIK` atau `DIALOKASIKAN_EKSPOR` yang belum masuk rencana aktif, dan pesanan berstatus `PESANAN_MASUK`/`DISIAPKAN_DI_HUB` dengan `delivery_date == trip_date` yang belum masuk rencana. `trip_date` default: tanggal kirim terdekat dari pesanan, atau tanggal `simulated_now`. Pengelola boleh menentukan ulang lewat field ini.
- Jika `vehicle_id` kosong, backend memilih armada termurah yang cukup kapasitasnya.
- Respons `201`: `AiRecommendation` dengan `status: "MENUNGGU_PERSETUJUAN"`. Menggunakan LLM untuk penjelasan; jika LLM gagal, memakai alur aturan tanpa LLM dengan `is_fallback_mode: true`.
- Error `400`: tidak ada muatan (`"Tidak ada muatan yang perlu diangkut untuk tanggal tersebut."`); item sudah masuk rencana aktif (`"BATCH-BDG-002 sudah termasuk dalam rencana REC-AI-101."`). `404`: `vehicle_id` tidak dikenal.
- Muatan yang tidak muat atau tidak memenuhi syarat tidak menggagalkan rencana, tetapi dicatat di `unassigned_items` dan `warnings`.

### 5.11 `POST /api/ai/recommendations/{recommendation_id}/approve`
Hanya untuk `MENUNGGU_PERSETUJUAN`/`DIREVISI_AI`. Respons `200`: rekomendasi dengan `status: "DISETUJUI"`.
Efek: armada dicadangkan, pesanan dalam rencana mendapat `trip_recommendation_id` dan `delivery_leg`, status pesanan menjadi `DISIAPKAN_DI_HUB`, batch dalam rencana mendapat `trip_recommendation_id`.
Error: `404`; `400` jika status tidak sesuai (`"Rencana ini sudah disetujui."` / `"Rencana ini sudah ditolak."`).

### 5.12 `POST /api/ai/recommendations/{recommendation_id}/reject`
Permintaan: `{ "reason": "Biaya terlalu mahal" }` (1–300 karakter, jika kosong `422`).
Hanya untuk `MENUNGGU_PERSETUJUAN`/`DIREVISI_AI`. Respons `200`: rencana hasil revisi dengan `status: "DIREVISI_AI"`, dengan stop, kendaraan, dan metrik yang bisa berubah. `discussion_history` bertambah dua entri (`HUB` lalu `AI`).
**Wajib ada cadangan:** jika LLM gagal, tiap alasan cepat memicu satu aksi aturan: biaya mahal → armada lebih murah; jadwal tidak cocok → geser jam berangkat; urutan kurang sesuai → urutan terbaik berikutnya; kapasitas/jenis kendaraan → armada lebih besar. `is_fallback_mode: true`. Jika tidak ada alternatif, `status: "DITOLAK"` dan pesan AI menjelaskan. Rencana `DISETUJUI` ke atas tidak bisa ditolak (`400`: `"Rencana yang sudah disetujui tidak bisa ditolak."`).

### 5.13 `POST /api/ai/recommendations/{recommendation_id}/dispatch` `[BARU]`
Tanpa isi permintaan. Hanya untuk `DISETUJUI`. Respons `200`: rekomendasi dengan `status: "BERJALAN"`, `dispatched_at = simulated_now`, ETA semua stop dihitung ulang, stop 1 (`HUB`) `SELESAI`.
Efek: batch yang dimuat di hub menjadi `DALAM_PENGIRIMAN_*` dengan `current_location: "DALAM_PERJALANAN"`; pesanan yang dimuat di hub menjadi `DIANGKUT_TRUK`.
Error: `400` jika status bukan `DISETUJUI` (`"Rencana belum disetujui."`).

### 5.14 `GET /api/catalog`
Respons `200`: `CatalogProduct[]` (4 produk, lihat 4.5).

### 5.15 `POST /api/orders`
```json
{
  "buyer_name": "Dapur MBG Denpasar Barat",
  "buyer_type": "DAPUR_MBG",
  "delivery_location_id": "LOC-PBL-01",
  "delivery_date": "2026-12-16",
  "items": [ { "product_id": "CAT-FLASH-A", "qty_kg": 18 } ]
}
```
- Backend menghitung `title`, `price_per_kg`, `subtotal`, `total_amount` sendiri, dan **mengalokasikan stok dari batch sumber dengan urutan FEFO** (sisa umur terkecil dulu), mengurangi `available_kg`.
- Respons `201`: `Order` dengan `delivery_status: "PESANAN_MASUK"`, `delivery_leg: null`, `trip_recommendation_id: null`.
- Error `400`: stok tidak cukup (`"Stok Flash Sale — Grade A tidak cukup (tersedia 18 kg)."`), `delivery_date` sebelum tanggal `simulated_now`. `404`: `product_id` atau `delivery_location_id` tidak dikenal (lokasi harus bertipe `PEMBELI`). `422`: `qty_kg` ≤ 0 atau `items` kosong.

### 5.16 `GET /api/orders`
Query opsional: `buyer_name`, `delivery_status`. Respons `200`: `Order[]`.

### 5.17 `PATCH /api/orders/{order_id}/status` `[UBAH]`
Permintaan: `{ "delivery_status": "DISIAPKAN_DI_HUB" }`.
Hanya satu transisi manual yang diizinkan: `PESANAN_MASUK` → `DISIAPKAN_DI_HUB` (tombol "Proses Pesanan"). Nilai `DIANGKUT_TRUK`/`TIBA_DI_PEMBELI` ditolak `400`: `"Status pengiriman diatur otomatis oleh perjalanan truk."`. Transisi lain `400`: `"Status pesanan tidak boleh melompat atau mundur."`. Respons `200`: `Order`.

### 5.18 `GET /api/health`
Respons `200`: `{ "status": "ok" | "degraded", "database": "ok" | "unavailable", "llm": "ok" | "unavailable", "bmkg": "ok" | "fallback" }`.
- Jika koneksi database (`SELECT 1`) gagal/belum terhubung, endpoint tetap mengembalikan `200` dengan `"status": "degraded"` dan `"database": "unavailable"`.

---

## 6. Siklus Perjalanan dan Efek Status

| Peristiwa | Efek |
|---|---|
| Setoran dibuat | Status/rute batch sesuai 5.2 |
| Pesanan dibuat | `available_kg` batch berkurang (FEFO), `allocations` terisi |
| `generate` | Rencana `MENUNGGU_PERSETUJUAN`, belum mengubah batch/pesanan |
| `approve` | Pesanan → `DISIAPKAN_DI_HUB`; `trip_recommendation_id` terisi |
| `dispatch` | Rencana `BERJALAN`; muatan hub berangkat; pesanan dimuat hub → `DIANGKUT_TRUK` |
| Stop `PEMBELI` selesai | Pesanan di stop itu → `TIBA_DI_PEMBELI`; `current_location` batch terkait `PEMBELI`; jika `available_kg` batch 0 dan semua alokasi terkirim → `HABIS_TERJUAL` |
| Stop `COLD_STORAGE` selesai (bongkar) | Batch → `TERSEDIA_DI_KATALOG`, `current_location: COLD_STORAGE`, `capacity_used_kg` bertambah, fase 2 pemantauan mulai |
| Stop `COLD_STORAGE` selesai (muat) | `capacity_used_kg` berkurang; pesanan dimuat → `DIANGKUT_TRUK` |
| Stop `ARMADA_EKSPOR` selesai | Batch → `DISERAHKAN_KE_ARMADA_EKSPOR`, lokasi `ARMADA_EKSPOR` |
| Stop terakhir (`HUB`) selesai | Rencana → `SELESAI`, `completed_at` terisi |

Stop dianggap selesai saat `simulated_now >= eta`. Evaluasi dijalankan pada `advance-time` dan secara malas setiap `GET` pada `/api/ai/recommendations`, `/api/orders`, `/api/batches`, sehingga tombol "majukan waktu" di demo menjalankan perjalanan.

## 7. Data Seed (dummy, selaras mock FE)

- Batch `BATCH-BDG-001..005`: 001 cukup matang A (di cold storage), 002 cukup matang B (menunggu logistik), 003 sangat matang 18 kg (langsung jual), 004 siap ekspor 30 kg, 005 cukup matang B premium (di cold storage).
- 3 armada sewa (kapasitas berbeda), 1 cold storage (200 kg), 1 hub, 1 titik armada ekspor, 3–4 lokasi pembeli, 3 pesanan contoh.
- Tabel jarak/waktu tempuh antar lokasi di config backend.

## 8. Dampak ke Frontend

- **`/hub/logistik`:** satu jenis kartu dengan linimasa `stops[]` dua arah (berangkat dan pulang), kartu metrik (`total_cost`, `cost_per_kg`, utilisasi tiap leg, penghematan), kotak "Alasan AI" (`ai_explanation` + `tool_calls` + `warnings`), tombol Setujui/Tolak, dan tombol Berangkat (`dispatch`) setelah disetujui. Tombol "Buat Rencana Pengiriman" memanggil `generate`.
- **`/hub/pesanan`:** tombol "Kirim dengan Truk" dihapus. Pesanan hanya punya aksi "Proses Pesanan" (PATCH satu transisi). Status pengiriman mengikuti perjalanan.
- **`/hub` (dasbor):** kartu "pengiriman aktif" = jumlah rencana berstatus `DISETUJUI` atau `BERJALAN`.
- **`/hub/harga`:** lencana "Harga Dasar Petani Terlindungi" saat `is_at_floor_price: true`, peringatan saat `hub_net_margin_per_kg` negatif.
- **`/katalog/keranjang`:** tambahkan pilihan lokasi pengiriman dari `GET /api/delivery-locations?location_type=PEMBELI`.
- **Mock data FE yang perlu diperbarui:** `aiRecommendations.json`, `orders.json`, `batches.json`; tambah `vehicles.json` dan `deliveryLocations.json`.

## 9. Keputusan yang Sudah Disepakati (Parama, 16 Des)

Satu trip dua arah; rencana `stops[]` terstruktur; empat jenis muatan; batch ekspor ikut diangkut; pesanan punya lokasi tujuan dan alokasi FEFO; tombol "Buat Rencana Pengiriman"; mesin kode menghitung rute dan LLM hanya menjelaskan dan merevisi; biaya = tarif dasar + per km, dibagi proporsional berat dan ditanggung hub; metrik nilai tambah termasuk penghematan vs trip terpisah; satu tombol `dispatch` lalu stop selesai mengikuti jam simulasi; tabel jarak tetap; 2–3 armada dummy; empat alasan tolak baru dengan aksi cadangan. Bawaan lama: floor price tidak di katalog, `LANGSUNG_JUAL`, `remaining_shelf_life_hours` di level atas, margin hub boleh negatif dengan peringatan, tanpa autentikasi, nota petani opsional (biaya ditanggung hub).

## 10. Hal untuk Dicek Aris

1. Pesanan campuran (sebagian dari hub, sebagian dari cold storage) dikirim sebagai satu stop di leg `RETURN`. Pastikan tampilan pesanan tidak mengasumsikan satu jenis sumber.
2. Setelah `advance-time`, frontend harus mengambil ulang rekomendasi, pesanan, dan lingkungan (tidak ada push).
3. Nilai `estimated_return_time` dan ETA dapat berubah setelah `dispatch`; tampilkan nilai terbaru dari respons.
