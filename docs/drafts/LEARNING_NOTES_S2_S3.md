# Draf Catatan Belajar S2 + S3 (maks. 15 baris)

## Irisan S2 + S3 — Mesin Umur Simpan, Harga & Alokasi (22 Desember 2026)
1. `app/domain/` berisi fungsi murni: tidak membaca YAML, DB, atau jam sendiri. Parameter datang lewat `DomainConfig` (`config.py`), jam lewat argumen `now`.
2. `shelf_life.py`: laju kuras = `q10 ^ ((T - 2) / 10)`; sisa umur = basis kematangan dikurangi jam x laju tiap fase. Di 21,5 °C lajunya sekitar 5,97 kali lebih cepat dari di cold storage.
3. Kategori BR-02: sisa umur `> 96` jam = PREMIUM, tepat 96 jam sudah FLASH_SALE. Layak jual BR-23: `sisa - 8 jam transit >= 24 jam`.
4. `pricing.py`: floor = biaya produksi + margin petani. Margin petani ditentukan petani; sistem hanya menjumlahkannya.
5. Rekomendasi BR-18 = `P_premium*p_premium + P_flash*p_flash - C_logistik - C_operasional`. `p_premium` dari exponential smoothing (0,597613) DIBULATKAN 4 desimal (0,5976) sebelum dipakai: tanpa itu Grade A = Rp38.011, dengan itu Rp38.010 seperti contoh kontrak.
6. Bila hasil di bawah floor (Grade B dummy: 27.489,76 < 27.500), harga acuan dinaikkan bertahap (placeholder Yogi, satu fungsi `escalate_market_price`).
7. Uang `int` rupiah dan `ROUND_HALF_UP` (2,5 menjadi 3). Python membulatkan bankir secara bawaan, jadi hitungan memakai `Decimal` dari string.
8. Jadwal flash sale BR-21 dibuat sekali saat setoran: harga tier = max(final x (1 - diskon), floor), jadi tidak pernah di bawah floor.
9. `allocation.py`: tiap rute dihitung sisa umur saat jual, kelayakan, margin kas kelompok, risiko, dan skor. LANGSUNG_JUAL untuk CUKUP_MATANG gagal pada H+2 (sekitar -70,6 jam), sehingga COLD_STORAGE direkomendasikan.
10. Pagar LLM: `tie_candidates` dan `enforce_llm_choice`. Aturan 5% hanya berlaku bila skor terbaik > 0; bila skor terbaik <= 0, hanya skor yang sama persis yang masuk. Rute tidak layak tidak pernah masuk; di luar pagar dipakai rute deterministik.
11. Loader mengembalikan `deepcopy` agar cache `lru_cache` tidak tercemar, dan memvalidasi YAML (NaN/Inf, p_premium, tier diskon, allowed_routes, risiko) sejak aplikasi mulai.
12. Cara membuktikan tes berarti: hapus `deepcopy` dan lihat tesnya gagal; sebuah tes yang tidak pernah bisa merah tidak melindungi apa pun.
