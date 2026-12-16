# RENCANA EKSEKUSI BACKEND DENGAN AGEN CODING (ANTIGRAVITY)

Tujuan: backend selesai dan teruji sebelum **feature freeze 28 Des**, sementara Parama memahami setiap bagian kode untuk presentasi final.

## 1. Prinsip kerja

1. **Spesifikasi dulu, kode kemudian.** Agen menulis kode dari `API_CONTRACT.md` dan `AGENTS.md`, bukan dari ingatan.
2. **Irisan vertikal kecil.** Satu sesi agen = satu irisan, selesai dengan tes hijau, lalu merge.
3. **Rencana disetujui manusia sebelum eksekusi.** Parama membaca rencana agen, menolak yang melenceng.
4. **Tes sebagai pagar.** Tes kontrak dan tes aturan bisnis yang menentukan benar-salah, bukan "terlihat jalan".
5. **Pahami sebelum merge.** Tidak ada irisan yang di-merge sebelum Parama lolos "gerbang pemahaman" (bagian 5).
6. **Hemat kuota.** Prompt pendek yang menunjuk file, bukan menempel dokumen panjang. Agen tidak membaca seluruh repo.
7. **Catat penggunaan AI** secara jujur di `docs/AI_USAGE_LOG.md`.

## 2. Kepatuhan ketentuan lomba (lengkapi dari panduan resmi)

Saya **tidak menemukan panduan resmi lomba GDGoC IPB** lewat pencarian, jadi daftar ini belum berisi aturan yang pasti. Buka buku panduan, lalu isi kolom kanan. Jika kamu kirim panduannya, saya bisa menyesuaikan rencana ini.

| Hal yang dicek | Isi dari panduan |
|---|---|
| Penggunaan AI coding agent: diizinkan, wajib, atau harus diungkapkan? Format pengungkapan |  |
| Aturan orisinalitas dan plagiarisme (kode, desain, data) |  |
| Format dan syarat luaran (proposal, poster, video demo: durasi, ukuran, bahasa) |  |
| Repositori GitHub: publik atau privat, lisensi, struktur wajib |  |
| Link project: hosting wajib? Batas ketersediaan sampai kapan? |  |
| Kriteria penilaian dan bobotnya (teknis, inovasi, dampak, presentasi) |  |
| Sesi presentasi/tanya jawab: format, durasi, apakah ada demo live |  |
| Batasan teknologi atau layanan (misal model AI tertentu) |  |
| Etika data: izin wawancara, data pribadi, data dummy vs nyata |  |

Praktik yang aman di semua kondisi: log penggunaan AI yang jujur, tidak ada kunci rahasia di repo, kode yang dipahami tim, dan sumber data tercantum.

## 3. Persiapan Hari 0 (16–17 Des)

Dikerjakan manual atau dengan bantuan agen, tetapi **direview Parama**.

- [ ] Repo GitHub + `main` dilindungi (merge hanya lewat PR)
- [ ] Salin ke repo: `AGENTS.md` (root), `docs/API_CONTRACT.md`
- [ ] Buat `docs/AI_USAGE_LOG.md`, `docs/LEARNING_NOTES.md`, `docs/JURI_QA.md` (kosong, diisi bertahap)
- [ ] Struktur folder `backend/` (lihat `AGENTS.md` bagian 5), `Makefile`, `docker-compose.yml` (Postgres), `.env.example`, `.gitignore`
- [ ] `config/domain_params.yaml` berisi kerangka parameter (nilai `dummy`, kolom `source` kosong untuk diisi Yogi)
- [ ] Cek aturan agen di dokumentasi Antigravity (lokasi file aturan di versi 2.0, kebijakan izin terminal). Atur izin terminal ke mode yang meminta persetujuan untuk perintah berisiko
- [ ] Kirim `API_CONTRACT.md` ke Aris dan minta ia menjawab **Daftar Konfirmasi (bagian 7 kontrak)** sebelum S4
- [ ] Siapkan alat cadangan (asisten AI lain) untuk saat kuota habis

## 4. Urutan irisan dan jadwal

| Irisan | Isi | Jadwal | Bukti selesai |
|---|---|---|---|
| **S0** Skeleton | FastAPI, config, koneksi Postgres, Alembic, `GET /api/health`, handler error `{"detail": string}`, CORS, Makefile, CI | 16–17 Des | `make check` hijau; tes format error 404 dan 422 |
| **S1** Model data + seed | Tabel (petani, batch, cold storage, truk/trip, pembeli, pesanan, log AI), migrasi, `make seed` dari mock FE | 17–18 Des | Seed berjalan; 5 batch BDG-001..005 ada |
| **S2** Mesin umur simpan | `domain/shelf_life.py`: rumus Q10 dua fase dari config; tes sifat (suhu naik → sisa umur turun, nilai tidak negatif) | 18–19 Des | Tes unit lolos; parameter hanya dari YAML |
| **S3** Mesin harga + kategori | `domain/pricing.py`: BR-01 (clamp), BR-02, BR-09; tes tabel kasus | 19–20 Des | Tes kasus batas (48 jam tepat, harga = floor) lolos |
| **S4** API batch | `GET/POST /api/batches`, `PATCH .../price`, aturan BR-03/04 | 20–21 Des | Tes kontrak sesuai skema; **gerbang M1: Aris bisa menyambung UI** |
| **S5** Lingkungan + simulator | `GET /api/environment`, `POST /api/simulate/temperature`, `/advance-time`, `clock`, klien BMKG (cache + fallback), `GET /api/vehicles`, `GET /api/delivery-locations` | 22–23 Des | Mengubah suhu mengubah kategori batch; BMKG mati → fallback statis; armada dan lokasi ter-seed |
| **S6** Katalog + pesanan | `GET /api/catalog` (agregasi 4 produk dari `available_kg`, tanpa floor), `POST/GET /api/orders` dengan lokasi tujuan dan `allocations` FEFO, `PATCH` satu transisi manual | 23–24 Des | `available_kg` berkurang saat pesan; status `DIANGKUT_TRUK`/`TIBA` ditolak jika diubah manual |
| **S7** Perencana rute | `domain/routing.py` deterministik: semua urutan stop (maks. 6), tabel jarak tetap, BR-11..BR-14, ETA, biaya, utilisasi dua leg, penghematan vs trip terpisah, `unassigned_items`/`warnings` | 24–26 Des | Tes tabel kasus: muatan melebihi kapasitas, pesanan campuran, batas sisa umur, stok baru tiba tidak dipakai pulang (BR-13) |
| **S8** Agen + siklus perjalanan | Tool (`get_pending_cargo`, `list_vehicles`, `plan_route`, `check_constraints`, `compute_cost`), adapter LLM + fallback, `generate`/`approve`/`reject`/`dispatch`, penyelesaian stop mengikuti jam simulasi, efek status (kontrak bagian 6) | 26–28 Des | Trip dua arah berjalan dari `generate` sampai `SELESAI` lewat `advance-time`; LLM dimatikan → `is_fallback_mode: true` tetap menghasilkan rencana. **Feature freeze 28 Des** |
| **S9** ML + penguatan | Data sintetis dari rumus, model koreksi (`model_version`, fallback ke rumus, hanya mengganti implementasi di balik `predict` tanpa mengubah kontrak), tes e2e skenario demo, bug, ekspor OpenAPI, deploy, README | 29 Des–2 Jan | MAE tercatat; skenario demo hijau di lingkungan deploy |
| Buffer | Latihan presentasi, video, perbaikan akhir | 3–6 Jan | Semua luaran terkumpul sebelum 6 Jan |

Catatan jadwal: 25 Des dan 1 Jan hari libur nasional, jadi anggap kapasitas turun. Jika S5–S8 tertinggal, urutan pemangkasan: `savings_vs_separate_trips_percent` dan jendela waktu (batas serah ekspor), BMKG riil (cadangan statis tetap), nota petani, model ML (tetap pakai rumus Q10). Perencana rute dan siklus perjalanan adalah inti dan tidak dipangkas. Putuskan di akhir minggu 1 jika gerbang M1 tidak tercapai.

**Skenario demo e2e (jadikan satu tes):** input tiga setoran (sangat matang, cukup matang, siap ekspor) → pembeli memesan (satu pesanan dari hub, satu dari stok cold storage) → `generate` rencana dua arah → `approve` → `dispatch` → `advance-time` menjalankan semua stop (bongkar cold storage, serah ekspor, pesanan tiba, muat saat pulang) → naikkan suhu simulator sehingga kategori batch berubah ke `FLASH_SALE` dengan harga tertahan di floor → semua pesanan `TIBA_DI_PEMBELI` dan rencana `SELESAI`.

## 5. Gerbang pemahaman (sebelum merge tiap irisan)

Agen mengisi "Catatan Belajar" di akhir sesi. Parama:
1. Membaca kode sesuai urutan yang disarankan (jangan lewati tes).
2. Menjawab tiga pertanyaan uji **tanpa melihat kode**, lalu mengecek.
3. Mengubah sesuatu secara manual (misal ganti batas 48 jam menjadi 36 dan lihat tes mana yang gagal). Ini cara tercepat memahami keterkaitan kode.
4. Menulis 5 baris penjelasan dengan kata sendiri di `docs/LEARNING_NOTES.md`.
5. Menambah 2 pertanyaan kemungkinan juri beserta jawabannya di `docs/JURI_QA.md`.

Pertanyaan juri yang hampir pasti muncul (siapkan jawabannya):
- Mengapa rumus Q10 dan bagaimana ML menambah nilai jika data dibuat dari rumus?
- Apa yang terjadi jika BMKG atau LLM gagal saat demo?
- Bagaimana kalian menjamin harga tidak di bawah harga dasar petani? Di mana kodenya?
- Apa bagian pekerjaan yang dilakukan AI dan apa yang diputuskan manusia, dan bagaimana kalian memeriksa hasil AI?
- Dari mana angka parameter dan harga berasal?
- Mengapa PostgreSQL dan FastAPI? Bagaimana jika pengguna bertambah?
- Bagaimana agen memutuskan truk, dan bagaimana kalian membuktikan keputusannya transparan?

## 6. Templat prompt per irisan (tempel ke Antigravity)

```
Tugas: irisan <S?>, <judul>.
Baca dulu: AGENTS.md, docs/API_CONTRACT.md bagian <nomor>, <file yang relevan>.
Target: <hasil yang diinginkan, 2-3 baris>.
Aturan: ikuti AGENTS.md (rencana dulu, tunggu persetujuan saya; tes dulu; make check hijau).
Di luar cakupan: <hal yang jangan disentuh>.
Keluaran akhir: ringkasan perubahan, Catatan Belajar (sesuai AGENTS.md), dan baris AI_USAGE_LOG.
```

Contoh S3:
```
Tugas: irisan S3, mesin harga dan kategori.
Baca dulu: AGENTS.md, docs/API_CONTRACT.md bagian 3 dan 4.1, config/domain_params.yaml.
Target: fungsi murni di app/domain/pricing.py untuk kategori (BR-02), clamp ke floor (BR-01), margin (BR-09), tanpa I/O.
Aturan: ikuti AGENTS.md. Tes tabel termasuk kasus 48 jam tepat dan harga = floor.
Di luar cakupan: endpoint, database, LLM.
```

## 7. Praktik harian dengan agen

- Mulai tiap sesi dari `main` terbaru, buat branch `feat/<irisan>`.
- Beri tugas yang cukup kecil untuk selesai dalam satu sesi. Jika agen melenceng, hentikan dan perbaiki prompt, jangan menambal berlapis-lapis.
- Review diff sebelum commit: cari angka domain tertanam, logika di router, `datetime.now()` langsung, dan perubahan di luar tugas.
- Satu PR per irisan, dengan deskripsi PR ditulis Parama sendiri (ini juga bukti pengawasan manusia).
- Jangan menempel API key ke chat agen. Jika bocor, cabut dan buat baru.
- Jika kuota habis: lanjutkan dengan asisten AI lain memakai prompt yang sama, atau kerjakan irisan tes/dokumentasi secara manual sambil menunggu reset. Karena kontrak dan tes tertulis, pindah alat tidak mengubah hasil.

## 8. Yang harus selesai dari pihak lain agar rencana ini jalan

| Dari | Kebutuhan | Dibutuhkan sebelum |
|---|---|---|
| Aris | Jawaban Daftar Konfirmasi kontrak | S4 (20 Des) |
| Yogi | Parameter stroberi bersumber (Q10, suhu acuan, umur acuan per kematangan) | S2 versi final (S2 boleh jalan dengan dummy) |
| Yogi | Tarif sewa truk (tarif dasar + per km), kapasitas armada tipikal, tarif cold storage, harga acuan per grade | S3 dan seed S1 |
| Yogi | Daftar lokasi tujuan (hub, cold storage, titik serah armada ekspor, pembeli) beserta jarak dan waktu tempuh perkiraan | S5 dan S7 |
| Nana | Pembaruan `/hub/harga` (lencana pengganti gembok sesuai BR-01 v2.0) dan `/hub/logistik` (satu kartu dengan linimasa dua arah) | S4 (20 Des) dan S8 |
| Semua | Keputusan siapa menanggung biaya logistik (nota petani) | Sebelum nota dikerjakan |
