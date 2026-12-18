# Catatan Pemahaman Teknis (Learning Notes)

Ringkasan pemahaman mandiri sebelum setiap Pull Request di-merge ke `main`.

<!-- Contoh format per irisan:
## Irisan S0 — Skeleton Backend (18 Desember 2026)
1. `backend/app/core/config.py` menjadi administrator pengaturan aplikasi: membaca `.env`, mengatur daftar izin CORS, menormalisasi URL database (`postgresql+psycopg://`), dan mengunci patokan path file YAML dari folder `backend/`.
2. `backend/app/core/database.py` menghubungkan backend ke database lewat satu jalur permanen (`Engine`), meminjamkan `Session` per request yang wajib ditutup di `finally`, dan menyediakan `Base` sebagai induk tabel ORM.
3. `backend/app/core/clock.py` mengunci seluruh waktu aplikasi ke zona WITA (`Asia/Makassar`) sekaligus menyediakan fitur *override* jam simulasi untuk kebutuhan pengujian dan demo.
4. Alur API dimulai dari cetakan `HealthResponse` di `backend/app/schemas/health.py`, diisi hasil pengecekan (`SELECT 1`, kunci Gemini, status BMKG) di `backend/app/api/health.py`, lalu dipasang di pintu utama `backend/app/main.py` bersama `prefix="/api"`, CORS, dan *exception handler* seragam `{"detail": string}`.
5. `backend/alembic/env.py` mengurus migrasi struktur tabel (online/offline) lewat `Base.metadata` dari URL `config.py`, sementara `backend/tests/` menguji endpoint, format error, serta unit inti memakai SQLite *in-memory* via `conftest.py` agar tidak menyentuh database Neon asli.