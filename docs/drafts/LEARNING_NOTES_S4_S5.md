# Draf Catatan Belajar S4 + S5 (maks. 15 baris)

## Irisan S4 + S5 — API Batch & Simulator (23 Desember 2026)
1. Lapisan: router (`api`) hanya menerima request; aturan bisnis di `services`; query di `repositories`; rumus tetap di `domain`.
2. Error: `DomainRuleError` = 400 (aturan bisnis), `NotFoundError` = 404, `InputError` = 422, semua `{"detail": "..."}`.
3. Batch baru menunggu keputusan (BR-24). `routing-decisions` semua-atau-tidak: validasi semua dulu, baru ubah.
4. Sisa umur dimajukan bertahap: `sisa -= jam x laju(suhu lokasi)`. Hub sekitar 5,97 kali lebih cepat daripada 2 °C.
5. `is_sellable` dihitung saat dibaca; susut transit 8 jam dipotong sekali. Ekspor memakai aturan serah, tanpa H+2.
6. Harga `MANUAL` harus dijaga sendiri oleh service; `selling_price()` domain tidak tahu soal itu.
7. Timbang ulang (BR-19): `berat = bebas + alokasi + susut + offline` selalu seimbang; tanpa top-up.
8. Backfill (BR-16): pesanan terlama dulu, batch sisa umur terpendek dulu (FEFO), harga kesepakatan >= floor.
9. Jam simulasi ada di memori; setelah restart dipulihkan dari `updated_at`. Karena itu satu worker dan tanpa `func.now()`.
10. Sumber luar (BMKG) selalu punya timeout, retry, cache, dan fallback; tes memakai transport palsu, tanpa jaringan.
11. Tes yang merah bisa berarti tesnya salah hitung (tanggal serah ekspor default = tanggal setor + 1).
