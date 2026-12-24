# Bank Pertanyaan Juri & Jawaban Teknis

Kumpulan pertanyaan kritis untuk sesi tanya jawab Final (10 menit) beserta rujukan kode dan datanya.

1. **Mengapa memakai rumus Q10 dan bagaimana ML menambah nilai jika data latih dibuat dari rumus?**
   - *Jawaban:* *(Lengkapi setelah Irisan S2 & S9 selesai)*
2. **Apa yang terjadi jika API BMKG atau Gemini LLM gagal/limit saat live demo?**
   - *Jawaban:* *(Lengkapi setelah Irisan S5 & S8 selesai)*
3. **Bagaimana sistem menjamin harga jual tidak pernah turun di bawah harga dasar petani? Di mana letak kodenya?**
   - *Jawaban:* *(Lengkapi setelah Irisan S3 & S4 selesai)*
4. **Bagian mana yang dikerjakan AI dan bagian mana yang diputuskan manusia, serta bagaimana validasinya?**
   - *Jawaban:* *(Lengkapi setelah Irisan S7 & S8 selesai)*
5. **Dari mana angka parameter biologis stroberi, harga acuan, dan tarif logistik berasal?**
   - *Jawaban:* *(Lengkapi setelah data Yogi masuk ke `domain_params.yaml`)*
6. **Mengapa memilih PostgreSQL dan FastAPI, serta bagaimana kesiapannya jika pengguna bertambah?**
   - *Jawaban:* 
      - **Mengapa PostgreSQL:** Data ColdChain OS bersifat saling berelasi dan sensitif transaksi (petani, batch, pesanan, dan trip truk). PostgreSQL (dikelola lewat Neon dengan driver `psycopg` v3 yang dinormalisasi di `app/core/config.py`) menjaga konsistensi data dengan transaksi yang aman, sekaligus mendukung migrasi skema terstruktur lewat Alembic (`alembic/env.py` memakai `pool.NullPool` agar koneksi migrasi langsung tertutup).
     - **Mengapa FastAPI:** Validasi request/response otomatis memakai Pydantic (contoh: `HealthResponse` di `app/schemas/health.py`), dokumentasi Swagger/OpenAPI langsung tersedia untuk kolaborasi dengan frontend, dan kodenya mudah dipisah per lapisan (`core`, `schemas`, `api`).
     - **Kesiapan saat pengguna bertambah:** Aplikasi memakai satu `Engine` bersama (`@lru_cache`), `pool_pre_ping=True`, dan `Session` per request yang selalu ditutup di blok `finally` (`app/core/database.py`) agar tidak ada kebocoran koneksi. Endpoint sengaja memakai SQLAlchemy sinkron (`def`) yang dijalankan FastAPI di *threadpool*—cukup untuk skala MVP dan mudah dirawat. Jika trafik meningkat jauh, jalur skalabilitasnya jelas: optimasi *index* & *connection pool* DB (indeks foreign key sudah ada), migrasi ke driver/query *async* bila perlu, menambah *worker* server *stateless*, serta memindahkan jam simulasi (`app/core/clock.py`) dan cache BMKG dari memori proses ke database/Redis. Saat ini server wajib satu *worker*; setelah restart, `app/services/clock_state.py` memulihkan jam simulasi dari `batches.updated_at` terbaru.
7. **Bagaimana agen memutuskan rute dan armada truk, serta bagaimana pembuktian transparansinya?**
   - *Jawaban:* *(Lengkapi setelah Irisan S7 & S8 selesai)*
8. **Bagaimana sistem mencegah server crash jika database cloud (Neon) sempat sleep atau koneksi terputus?**
   - *Jawaban:* Pertama, `build_engine()` di `app/core/database.py` mengaktifkan `pool_pre_ping=True` untuk mengecek kesehatan koneksi sebelum query dijalankan dan otomatis membuat koneksi baru jika koneksi lama terputus. Kedua, endpoint `GET /api/health` di `app/api/health.py` membungkus query `SELECT 1` dalam `try/except SQLAlchemyError`, sehingga saat DB gagal pun server tetap membalas HTTP `200` dengan `"status": "degraded"` dan `"database": "unavailable"` (teruji lewat simulasi `_BrokenSession` di `tests/api/test_health.py`).

9. **Bagaimana backend mencegah detail error internal bocor ke pengguna, sekaligus memudahkan integrasi frontend?**
   - *Jawaban:* Melalui `register_exception_handlers()` di `app/main.py`, seluruh error aturan bisnis `400` (`DomainRuleError`), `404`, validasi `422`, dan error tak terduga `500` diseragamkan ke format `{"detail": "<string>"}`. Khusus error `500`, rincian teknis dan jejak error hanya dicatat di log server lewat `logger.exception()`, sedangkan pengguna hanya menerima pesan aman `"Terjadi kesalahan internal pada server."` (terverifikasi di `tests/api/test_error_format.py`).