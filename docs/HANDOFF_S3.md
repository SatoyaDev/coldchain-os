# HANDOFF S3 — ColdChain OS (S2 + S3: mesin umur simpan, harga, alokasi)

## Status
**Pembaruan 24 Des:** sudah di-merge ke `main` (PR #3). Catatan di bawah adalah keadaan saat serah terima.

S2 dan S3 selesai di branch `feat/s2-s3-domain-engine` (di atas `main` `fe618c7`), ditambah **pass perbaikan tinjauan Gemini** (24 Des). Commit `300ae2d` sudah menjadi dasar branch `feat/s4-s5-batch-simulator`, jadi pass perbaikan hanya **menambah commit** (tanpa rebase, amend, squash, atau force push) dan kompatibel ke belakang. **Belum di-merge dan belum ada PR**: kamu menarik branch, memverifikasi di laptop, membuat PR, dan merge sendiri. Tidak ada endpoint, akses DB, Neon, `.env`, perubahan skema, atau dependensi baru. Berikutnya: **S4** (API batch dan reweigh, deploy awal).

## Perintah untuk kamu (PowerShell)
```powershell
git fetch origin
git checkout feat/s2-s3-domain-engine
git pull
uv run --directory backend ruff check .
uv run --directory backend ruff format --check .
uv run --directory backend pytest -q
```

## Hasil verifikasi di sesiku (sebelum push)
Dijalankan di sesiku sebelum push (Python 3.12, `uv`, SQLite in-memory; tanpa Neon):

```
uv run --directory backend ruff check .           -> All checks passed!
uv run --directory backend ruff format --check .  -> 46 files already formatted
uv run --directory backend pytest -q              -> 129 passed, 1 warning in 2.46s
```
Dasar: 25 tes dari S0/S1 tetap lulus; 104 tes baru ditambahkan (deepcopy, DomainConfig, shelf_life, pricing, allocation, validasi YAML). Urutan kerja: tes ditulis dulu dan dijalankan merah (galat impor karena modul belum ada), lalu kode sampai hijau.

## Pass perbaikan tinjauan Gemini (2 commit: `aac9db8`, `6dcc2ba`)
**Perubahan (semua kompatibel ke belakang; field baru di akhir dengan default):**
- `allocation.py`: `AllocationInput.current_remaining_hours: float | None = None`. Bila diisi, seluruh proyeksi berangkat dari sisa umur saat ini (suhu yang berubah setelah `advance-time` ikut terhitung); `None` = perilaku lama. Fungsi baru `export_blockers(...)` dan `is_export_feasible(...)` (teks dan urutan pesan sama persis); `recommend_routing` memakai `export_blockers`; S4 dapat memakai `is_export_feasible`. Pemilihan rute terbaik dirapikan (seri tetap dimenangkan urutan YAML).
- **Satu perubahan perilaku yang disengaja:** serah ekspor yang sudah lewat kini diproyeksikan sebagai sisa umur saat ini (dulu dihitung dari basis dan bisa melebihi basis, mis. 251,9 dari 240). Rute itu tetap tidak layak karena blocker waktu serah.
- `pricing.py`: `flash_tier_for` mengurutkan jadwal sebelum memilih; `build_flash_sale_schedule` menolak tier kosong (`DomainRuleError`); docstring `round_half_up` (negatif menjauhi nol) dan `recommend_price` (selisih Rp1 pada eskalasi >= 2 langkah).
- `shelf_life.py`: `decay_rate` menolak `q10 <= 0` atau tidak hingga (`ValueError`); suhu `temp_c` sengaja tidak divalidasi (urusan S5).
- `params.py`: validasi diperkuat (NaN/Inf, `q10`, `base_shelf_life_hours`, `tie_margin_percent`, diskon referensi 0..100, `escalation_*` (0 tetap sah), rute duplikat, kunci kematangan asing, `risk_levels`, `risk_multiplier`, `sales_forecast.method`, `p_premium` diperiksa pada nilai mentah dan terbulat); `KeyError`/`TypeError` (dan `AttributeError`/`InvalidOperation`) dibungkus menjadi `ValueError` berbahasa Indonesia; tanpa kunci wajib baru; komentar impor lazy dikoreksi.
- Tes: dua tes lama diubah atas permintaan Gemini (`> 29189` menjadi `== 30889`; ditambah `all(is_at_floor_price)` pada tes floor tinggi); sisanya tambahan baru. Tidak ada tes lama yang dilemahkan.

**Verifikasi (sesiku, sebelum push):**
```
ruff check .            -> All checks passed!
ruff format --check .   -> 46 files already formatted
pytest -q               -> 196 passed (129 lama + 67 baru)
```
- Tes baru ditulis dulu dan dijalankan merah (galat impor `export_blockers`, lalu 20 kegagalan validasi), lalu kode sampai hijau.
- Tiga tes kunci dibuktikan bisa gagal lewat mutasi sementara (hapus `sorted`, kembalikan rumus ekspor lama, periksa hanya nilai terbulat); berkas dipulihkan.
- **Kompatibilitas S4/S5:** `feat/s4-s5-batch-simulator` (`3b6cfa6`) digabung dengan dua commit ini di salinan sementara (tidak di-push): merge tanpa konflik, `ruff` bersih, **266 tes lulus** (97 di antaranya tes non-domain S4/S5). Setelah PR S2/S3 di-merge atau saat siap, branch S4/S5 cukup `git merge feat/s2-s3-domain-engine`.

## File dibuat / diubah
Dibuat: `backend/app/domain/{config,shelf_life,pricing,allocation,errors}.py`;
`backend/tests/unit/{conftest,test_domain_config,test_shelf_life,test_pricing,test_allocation,test_params_validation}.py`;
`docs/HANDOFF_S3.md`, `docs/AI_USAGE_LOG.md`, `docs/drafts/LEARNING_NOTES_S2_S3.md`.
Diubah: `backend/app/core/params.py` (deepcopy, `validate_domain_params`, `load_domain_config`), `backend/tests/unit/test_params.py` (tes deepcopy), `backend/alembic/env.py` (hanya komentar). Pass perbaikan: `app/domain/{allocation,pricing,shelf_life}.py`, `app/core/params.py`, dan keempat berkas tes domain di `tests/unit/`.
Tidak disentuh: skema, migrasi `bc87db70b32c`, `.env`, `seed.py`, kontrak, YAML.

## Catatan Gemini atas S1 — status
1. `deepcopy` loader: **selesai**, dibuktikan tes (tes gagal bila `deepcopy` dihapus).
2. Skema/migrasi tidak diubah. Validasi `estimated_logistics_and_storage_cost_per_kg >= 0` dan `*_utilization_percent` 0..100 **belum ada**: akan dijaga di service S4/S7 (S2/S3 tidak menyimpan atau menerima angka itu).
3. Komentar `alembic/env.py`: **selesai**.
4. Validasi YAML di loader: **selesai** (+ `max_hours` tier > 0 tanpa duplikat, diskon 0..100, `alpha` (0,1], riwayat 0..1, `allowed_routes` tidak kosong dan memuat tiga kematangan).

## Keputusan yang diterapkan
1. Dwell cold storage = `max(0, now - intake)` + transit dari matriks rute, dihitung di suhu hub.
2. `estimated_net_margin_per_kg` (PLACEHOLDER, tanpa `c_operasional`, menunggu konfirmasi Yogi): `LANGSUNG_JUAL = harga - floor - c_logistik`; `COLD_STORAGE = harga - floor - (c_logistik + biaya_simpan_per_hari x ceil(jam_di_CS/24))`; `EKSPOR = harga_ekspor - floor - c_logistik`.
   **Penegasan:** `farmer_margin_per_kg` ditentukan sepenuhnya oleh petani dan membentuk floor. Sistem tidak mengubah atau menyarankannya. Nilai margin di sini adalah estimasi tambahan **kas kelompok tani** per kg di atas floor, hanya untuk membandingkan rute; floor = biaya tetap. Nama field kontrak tidak diubah. Ada tes (`test_changing_farmer_margin_shifts_floor_without_changing_route_gaps`).
3. Skor = margin x `risk_multiplier` hanya bila margin > 0; bila skor terbaik <= 0, hanya skor yang sama persis masuk `tie_candidates`.
4. Eskalasi harga (PLACEHOLDER menunggu Yogi) = bertingkat majemuk `P x (1 + step%)^n`, `P_flash` dihitung ulang tiap langkah. Habis: `is_feasible=false`, rekomendasi = floor, `warnings` terisi. Hanya fungsi `escalate_market_price`; langkah dan batas iterasi dari YAML.
5. Default kecil: `sellable_until = None` bila sudah tidak layak (atau EKSPOR); uang via `Decimal` dari string; sisa umur tidak di-clamp.

## Enam keputusan yang diambil Claude sendiri: DISAHKAN Parama (setelah tinjauan Gemini)
Keenamnya sudah ditinjau dan disahkan Parama. Yang tetap *placeholder* sampai Yogi memberi sumber: rumus margin rute (tanpa `c_operasional`) dan mekanisme eskalasi harga.
- **`p_premium` dibulatkan 4 desimal.** Tanpa pembulatan, rekomendasi Grade A = Rp38.011 (38.010,61); contoh kontrak §6.2 menulis Rp38.010 dengan `p_premium 0.5976`/`p_flash 0.3024`. Dengan pembulatan, `breakdown` yang ditampilkan mereproduksi rekomendasi persis (38.010). Koreksi atas rencanaku: aku sempat menyebut angka 38.010 "cocok" padahal itu baru cocok setelah pembulatan ini.
- **Aturan EKSPOR** (kontrak tidak merinci): layak bila waktu serah masih bisa dikejar (`serah - transit >= now`) dan sisa umur saat serah `>= min_remaining_on_arrival_hours`; susut transit pembeli (8 jam) tidak dipakai karena tujuannya titik serah armada.
- **Kapasitas cold storage** hanya catatan (`notes`), bukan blocker, sesuai kontrak §6.2. Hari simpan 0 jam = biaya simpan 0.
- **Tanpa rute layak:** `recommended_route = None`, `tie_candidates = ()`. S4 harus menanganinya (mis. sarankan `offline-sale`).
- **Waktu jual:** `target = intake + lead time kategori saat setoran`, tidak kurang dari `now` (untuk batch yang sudah tua saat keputusan ulang).
- Transit ke cold storage dihitung di laju suhu hub (box termal armada tidak dimodelkan).
- Berkas tambahan di luar rencana: `app/domain/errors.py` (`DomainRuleError`).

## Temuan
- Contoh `Batch` di kontrak §5.1 (fase 1 `180.0`, fase 2 `170.0`) **tidak bisa direproduksi** dengan rumus Q10 dan angka YAML: menurut rumus (3,5 jam di 21,5 °C lalu 10 jam di 2 °C) seharusnya **`195.1` dan `185.1`**. Itu ilustrasi; tes memakai nilai terhitung. **Catatan saja: kontrak tidak diubah di branch ini**; koreksi di `API_CONTRACT.md` adalah keputusan Parama. Yang bisa direproduksi: `-70.6` (BR-24) dan `38010` (setelah pembulatan di atas).
- **Koreksi (6d): rute SIAP_EKSPOR Grade A bergantung pada harga final.** Pernyataan "EKSPOR 8.000 vs COLD_STORAGE 11.000" hanya berlaku pada harga final Rp55.000. Margin `EKSPOR` tetap 8.000 (harga ekspor - floor - logistik), sedangkan margin `COLD_STORAGE` = harga final - 35.000 - 9.000. Hasilnya: Rp38.010 -> `EKSPOR` menang (CS -5.990); Rp52.000 -> seri 8.000 (`EKSPOR` unggul lewat urutan YAML, kedua rute masuk `tie_candidates`); Rp55.000 -> `COLD_STORAGE` menang. Ada tes parametrik. Berlaku juga untuk Grade B (floor 27.500, final 29.189: `EKSPOR` 3.500 vs `COLD_STORAGE` -7.311).
- Dengan angka dummy, **Grade B memicu eskalasi** (27.489,76 < floor 27.500): rekomendasi Rp29.189 setelah 1 langkah. Bagus untuk demo Q&A tentang BR-18.
- `backend/app/core/config.py` masih punya default `gemini_model = "gemini-2.5-flash"`, padahal `AGENTS.md` menyebut model itu *deprecated*. Tidak kuubah (di luar S2/S3); selesaikan di S8.

## Belum selesai (sengaja)
Endpoint dan service (S4); `hub_advisory` BR-22; pengambilan suhu BMKG dan jarak dari `route_matrix` (S4/S5 yang memasok `ambient_temp_c`, `transit_minutes_*`); ringkasan LLM dan `analysis_status` (S8); validasi `cost >= 0` dan `utilization 0..100` (S4/S7); `sangat_matang_max_hours_at_hub` sudah ada di config tetapi belum dipakai fungsi. Service S4 sebaiknya mengisi `current_remaining_hours` dari riwayat suhu batch dan memakai `is_export_feasible` bila perlu memeriksa rute ekspor.

## Langkah berikutnya
S4 dan S5 sudah dikerjakan di branch `feat/s4-s5-batch-simulator` (bertumpuk di atas `300ae2d`). Pass perbaikan ini tidak menyentuh file milik S4/S5. Urutan yang disarankan: merge PR S2/S3 ke `main`, lalu perbarui branch S4/S5 dengan `git merge feat/s2-s3-domain-engine` (atau `main`); uji gabungan sudah bersih.

## Prompt peninjauan untuk Gemini (siap tempel)
> Peranmu: peninjau independen (jangan menulis ulang kode kecuali diminta). Tinjau branch `feat/s2-s3-domain-engine` terhadap `main` (`git diff main...feat/s2-s3-domain-engine`) dengan acuan `API_CONTRACT.md` v5.0 rev. 4, `domain_params.yaml`, `AGENTS.md`. Cek: (1) kontradiksi dengan kontrak dan BR-01/02/06/09/18/21/23/24/25/26; (2) angka domain tertanam di kode atau pemanggilan `datetime.now()` di `app/domain`; (3) pembulatan `ROUND_HALF_UP` dan penggunaan `Decimal`; (4) apakah `tie_candidates`/`enforce_llm_choice` benar-benar mencegah LLM memilih rute tidak layak; (5) apakah margin petani (`farmer_margin_per_kg`) tidak pernah diubah atau disarankan sistem; (6) keputusan di bagian "Hal yang kuputuskan sendiri" pada `docs/HANDOFF_S3.md` (terutama pembulatan `p_premium` 4 desimal dan aturan EKSPOR): setuju atau tidak, dengan alasan; (7) celah tes (kasus batas yang belum diuji). Laporkan temuan berurut menurut tingkat keparahan, sebutkan file dan baris, dan bedakan bug dari preferensi gaya.
