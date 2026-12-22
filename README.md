# 0213_FirstPlay - Backend REST API (Node.js & PostgreSQL)

Backend resmi untuk aplikasi **FirstPlay: Pemesanan Ruangan & Layanan Tontonan Berbasis Android**, dibangun menggunakan **Node.js (Express)** dan **PostgreSQL** sesuai dengan dokumen SRS FirstPlay.

## Fitur Utama Backend
- **Autentikasi JWT & Rotasi Refresh Token**: Access Token (`15m`) + Refresh Token (`7d`) tersimpan hash-nya di tabel `refresh_tokens`, rotasi otomatis pada `/api/auth/refresh`, dan pencabutan pada `/api/auth/logout`.
- **Role-Based Access Control (RBAC)**: Validasi peran `ADMIN` dan `CUSTOMER` pada level middleware dan setiap endpoint CRUDS.
- **4 Entitas Relasional + Field Dinamis (`JSONB`)**: `users`, `categories`, `movies`, `bookings` terhubung melalui `UUID` Primary Key & Foreign Key, lengkap dengan kolom `metadata JSONB`.
- **Papan Jadwal & Anti Double-Booking**: Interval slot 30 menit (`10.00–03.30`), dukungan pemesanan melintasi tengah malam, penguncian baris atomik (`SELECT ... FOR UPDATE`), serta kalkulasi ulang total harga otomatis di server.

## Cara Menjalankan
1. Install dependensi:
   ```bash
   npm install
   ```
2. Konfigurasi `.env` (lihat `.env.example`):
   ```env
   PORT=3000
   DATABASE_URL=postgresql://postgres:123@localhost:5432/firstplay
   DB_SSL=false
   JWT_ACCESS_SECRET=firstplay_super_secret_access_key_2026_pam
   JWT_REFRESH_SECRET=firstplay_super_secret_refresh_key_2026_pam
   ```
3. Inisialisasi tabel & data awal:
   ```bash
   npm run db:init
   # atau untuk reset ulang schema & seed:
   npm run db:reset
   ```
4. Jalankan server:
   ```bash
   npm run dev
   ```
5. Jalankan suite pengujian otomatis:
   ```bash
   npm test
   ```

## Akun Demo Awal (Seed)
| Role | Email | Password |
| :--- | :--- | :--- |
| `ADMIN` | `admin@firstplay.id` | `Admin123!` |
| `CUSTOMER` | `rizal@gmail.com` | `Customer123!` |

## Catatan Progress Mingguan
| Minggu | Target & Progress | Status |
| :--- | :--- | :--- |
| Minggu 1 | Perancangan SRS, ERD 4 entitas relasional (`UUID` + `JSONB`), dan kontrak API | Selesai |
| Minggu 2 | Setup Express, koneksi PostgreSQL, `schema.sql`, `seed.sql`, JWT & Refresh Token Rotation | Selesai |
| Minggu 3 | Implementasi CRUDS Users, Categories, Movies, serta validasi referensial & RBAC | Selesai |
| Minggu 4 | Implementasi Papan Jadwal 30 Menit, Bookings CRUDS (anti-konflik atomik) & suite pengujian | Selesai |
