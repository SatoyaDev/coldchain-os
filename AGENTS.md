# AGENTS.md: ColdChain OS Backend

Dibaca oleh agen coding setiap sesi. Jika ada konflik antara file ini dan permintaan di chat, **hentikan dan tanyakan**, jangan menebak.

## 1. Proyek

ColdChain OS membantu pengelola hub tani stroberi (Bedugul, Bali) mengalokasikan panen, memantau umur simpan, memilih logistik, mengatur harga, dan menjual lewat e-katalog. AI **merekomendasikan**, pengelola hub **memutuskan**. Harga dasar petani adalah batas bawah mutlak.

Ini prototipe lomba (batas akhir 6 Januari 2027) dengan **data dummy**. Pemilik backend (Parama) harus memahami dan menjelaskan semua kode di depan juri.

## 2. Sumber kebenaran

1. `docs/API_CONTRACT.md`: bentuk request/response, enum, error. **Kontrak ini mengikat.**
2. Bagian 4 file ini: aturan bisnis.
3. `config/domain_params.yaml`: semua parameter domain beserta sumbernya.
4. `docs/AI_USAGE_LOG.md` dan `docs/LEARNING_NOTES.md`: lihat bagian 7.

Jangan mengubah bentuk respons API tanpa: (a) memperbarui `API_CONTRACT.md`, (b) menandai perubahan, (c) minta persetujuan Parama.

## 3. Stack dan perintah

Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2 + Alembic, PostgreSQL (Docker Compose), APScheduler, scikit-learn, pandas/numpy/joblib, `google-genai`, `httpx`, pytest, `ruff`, `uv`.

- Versi: pasang versi stabil terbaru **yang kompatibel**, kunci di `pyproject.toml`/lockfile. Jangan menebak nama paket atau versi; verifikasi di dokumentasi resmi.
- Dependensi baru: **minta izin dulu** dengan alasan.

| Perintah | Fungsi |
|---|---|
| `make dev` | Jalankan API + database |
| `make test` | pytest |
| `make lint` | ruff check + format check |
| `make check` | lint + test (**wajib hijau sebelum menyatakan selesai**) |
| `make seed` | Isi data dummy |
| `make openapi` | Ekspor `openapi.json` untuk frontend |

## 4. Aturan bisnis

| ID | Aturan |
|---|---|
| BR-01 | **Hard floor:** `recommended_price_per_kg >= floor_price_per_kg`. Jika diskon menembus batas, tahan (clamp) di floor dan set `is_at_floor_price = true`. Harga manual di bawah floor ditolak `400`. Tidak ada alur konfirmasi petani |
| BR-02 | Sisa umur `> 48` jam = `PREMIUM`; `<= 48` = `FLASH_SALE` |
| BR-03 | `SANGAT_MATANG` tidak masuk cold storage: `LANGSUNG_JUAL`, langsung `FLASH_SALE` |
| BR-04 | `SIAP_EKSPOR` (`EKSPOR`) tidak masuk katalog, tetapi **diangkut ke titik serah armada ekspor** pada perjalanan berangkat |
| BR-05 | Rekomendasi AI tidak mengubah status final sebelum `approve` |
| BR-06 | Umur simpan dihitung dua fase: di luar cold storage (suhu BMKG), lalu di dalam (suhu fasilitas) |
| BR-07 | `grade` (A/B) dan `maturity_level` adalah dua atribut berbeda |
| BR-08 | Setiap pemanggilan tool agen dicatat (`tool_calls` dan tabel log) |
| BR-09 | `hub_net_margin_per_kg = harga - floor - biaya_per_kg`; boleh negatif |
| BR-10 | Pembeli tidak boleh melihat `floor_price_per_kg` (tidak ada di `/api/catalog`) |
| BR-11 | Satu pesanan dikirim dalam satu stop. Alokasi campuran (hub + cold storage) = stop di leg `RETURN`, stok hub ikut sepanjang trip, beri `warnings` jika sisa umur saat tiba di bawah batas minimum |
| BR-12 | Muatan di tiap titik perjalanan tidak boleh melebihi `capacity_kg` armada |
| BR-13 | Pesanan yang diambil saat pulang hanya dari stok yang sudah tercatat di cold storage **sebelum** rencana dibuat |
| BR-14 | Biaya trip = `base_fee + per_km_fee × total_distance_km`, dibagi proporsional berat, ditanggung hub, masuk ke `estimated_logistics_and_storage_cost_per_kg` |
| BR-15 | `DIANGKUT_TRUK` dan `TIBA_DI_PEMBELI` hanya diubah oleh perjalanan, tidak oleh klien |

## 5. Aturan arsitektur dan kode

**Struktur:** `app/api` (router tipis) → `app/services` (logika bisnis) → `app/repositories` (akses DB). Logika domain murni di `app/domain` (tanpa I/O): `shelf_life.py`, `pricing.py`, `routing.py`. Router tidak boleh memuat logika bisnis.

**Wajib:**
- Skema Pydantic = kontrak. Setiap endpoint memakai `response_model`. Key `snake_case`.
- Uang dalam **integer rupiah**, tidak pernah float. Waktu berzona `Asia/Makassar`, output ISO 8601 `+08:00`.
- **Jam hanya lewat `clock.now()`** (jam simulasi yang bisa dimajukan). Jangan memanggil `datetime.now()` langsung di kode domain.
- Error: semua respons error berbentuk `{"detail": "<string Indonesia>"}`. Pasang exception handler agar `422` bawaan FastAPI tidak mengembalikan daftar.
- **Parameter domain** (Q10, suhu acuan, umur acuan per kematangan, harga acuan, diskon, tarif) hanya di `config/domain_params.yaml` dengan field `source` dan `status` (`dummy`/`validated`). **Dilarang mengarang angka domain.** Jika butuh angka yang belum ada, tulis `TODO(domain): ...` dan tanyakan.
- LLM: lewat satu adapter (`app/services/llm.py`). Nama model dari env `GEMINI_MODEL`, tanpa hardcode. Timeout 10 detik, maksimal 2 retry dengan backoff, lalu **fallback ke alur aturan tanpa LLM** (`is_fallback_mode: true`). Demo tidak boleh gagal total karena LLM atau BMKG.
- BMKG: klien dengan cache dan fallback data statis (`is_fallback_static: true`).
- Agen hanya membaca dan merekomendasikan. Tool tidak mengubah status final.
- **Perencana rute adalah kode deterministik** (`app/domain/routing.py`): mencoba semua urutan stop (maksimal 6 stop), memakai tabel jarak/waktu tetap di `config/route_matrix.yaml`, memeriksa BR-11..BR-14, dan menghitung ETA, biaya, utilisasi, serta penghematan vs trip terpisah. **LLM tidak boleh menghitung atau mengubah angka rute, muatan, atau biaya.** LLM hanya memanggil tool, menyusun `ai_explanation`, dan menerjemahkan alasan penolakan menjadi aksi revisi.
- Siklus perjalanan: `generate` → `approve` → `dispatch`. Stop selesai saat `clock.now() >= eta`, dievaluasi pada `advance-time` dan secara malas pada `GET` terkait. Efek status ada di `API_CONTRACT.md` bagian 6; jangan menambah efek di luar tabel itu.
- Kontrak yang berlaku: **API_CONTRACT v4.0** (satu skema logistik: trip dua arah, tanpa opsi tumpangan).
- Tes: tiap fungsi domain punya tes unit; tiap endpoint punya tes kontrak (bentuk respons sesuai skema) dan tes kasus error.
- Gaya: fungsi kecil, bertipe lengkap, nama deskriptif (Inggris untuk identifier). **Docstring dan komentar penting dalam Bahasa Indonesia**, jelaskan *mengapa*. Pesan commit dalam Bahasa Indonesia.

## 6. Batasan keras

- Tanpa perangkat IoT fisik (suhu disimulasikan), tanpa aplikasi mobile terpisah, tanpa autentikasi di MVP.
- Hanya data dummy. Jangan memasukkan data pribadi sungguhan.
- Jangan menyimpan kunci API di kode atau repo. Pakai `.env` (`.env.example` tanpa nilai rahasia).
- Jangan menjalankan perintah destruktif (`rm -rf`, `DROP`, `git push --force`, `git reset --hard`) tanpa izin eksplisit.
- Jangan commit atau push ke `main`. Kerja di branch `feat/<irisan>`.
- Jangan menambah fitur di luar tugas. Jika melihat perbaikan menarik, catat sebagai saran, jangan dikerjakan.
- Jangan menulis ulang file besar untuk perubahan kecil. Ubah seperlunya.

## 7. Protokol kerja (wajib, termasuk untuk pembelajaran)

1. **Rencana dulu.** Sebelum menulis kode: daftar file yang akan dibuat/diubah, pendekatan, dan risiko. **Tunggu persetujuan Parama.**
2. **Tes dulu** bila memungkinkan: tulis tes yang gagal, lalu implementasi.
3. Satu tugas = satu irisan kecil. Jangan mengerjakan beberapa irisan sekaligus.
4. Jalankan `make check`. Jangan menyatakan selesai jika merah. Laporkan hasil apa adanya.
5. **Mode belajar:** di akhir tiap tugas, tulis ringkasan "Catatan Belajar" (maksimal 15 baris):
   - konsep kunci yang dipakai dan mengapa dipilih,
   - alur data lewat file mana saja (urutan baca kode yang disarankan),
   - 3 pertanyaan agar Parama menguji pemahamannya sendiri,
   - bagian paling berisiko jika diubah.
6. Tambahkan satu baris ke `docs/AI_USAGE_LOG.md`: tanggal, tugas, bagian kode yang dibantu agen, dan status review manusia (diisi Parama).
7. Jika spesifikasi ambigu atau kontrak tampak salah: **tanya, jangan berasumsi**.

## 8. Definisi selesai (Definition of Done)

- [ ] Sesuai `API_CONTRACT.md` (diuji dengan tes kontrak)
- [ ] Tes unit dan error lolos, `make check` hijau
- [ ] Tidak ada angka domain tertanam di kode
- [ ] Ada fallback untuk BMKG/LLM bila relevan
- [ ] Catatan Belajar dan baris `AI_USAGE_LOG.md` ditulis
- [ ] Diff kecil dan mudah direview

## 9. Efisiensi konteks

Jangan membaca seluruh repo. Mulai dari file yang disebut di tugas, `API_CONTRACT.md`, dan file yang diimpor. Hindari mencetak berkas besar (log, data seed) ke percakapan.
