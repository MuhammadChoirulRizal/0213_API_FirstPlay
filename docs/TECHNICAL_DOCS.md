# Dokumentasi Teknis FirstPlay

## 1. Arsitektur Sistem
- **Frontend Android**: Kotlin murni + Jetpack Compose (Material Design 3), Navigation Compose (`FirstPlayNavGraph`), dan MVVM (`AuthViewModel`, `CustomerViewModel`, `AdminViewModel`) berbasis `StateFlow`.
- **Networking & Keamanan**: Retrofit + OkHttp + Gson dengan `AuthInterceptor` (injeksi `Authorization: Bearer <token>`), `TokenAuthenticator` (rotasi Refresh Token otomatis saat HTTP `401`), dan `EncryptedTokenStore` (DataStore + Android Keystore `AES/GCM/NoPadding`).
- **Penyimpanan Lokal**: `LocalFileStorage` memakai Internal Storage (`filesDir`) untuk avatar profil, poster lokal, dan bukti pembayaran, serta `MediaStore.Downloads` untuk ekspor struk `.txt`. Tidak menggunakan Room atau SQLite lokal.
- **Backend & Database**: Node.js (Express) + PostgreSQL dengan 4 tabel relasional utama + 1 tabel manajemen sesi refresh token.

## 2. Struktur Basis Data PostgreSQL
1. **`users`**: `id_user (UUID PK)`, `nama`, `email (UNIQUE)`, `no_telepon`, `password_hash`, `role (ADMIN/CUSTOMER)`, `status_akun (AKTIF/NONAKTIF)`, `metadata (JSONB)`, `created_at`, `updated_at`.
2. **`refresh_tokens`**: `id_token (UUID PK)`, `id_user (FK -> users)`, `token_hash (UNIQUE)`, `expires_at`, `revoked_at`, `created_at`.
3. **`categories`**: `id_category (UUID PK)`, `nama (UNIQUE)`, `deskripsi`, `kapasitas`, `harga_per_kursi (BIGINT)`, `metadata (JSONB)`, `created_at`, `updated_at`.
4. **`movies`**: `id_movie (UUID PK)`, `judul`, `sinopsis`, `durasi_menit`, `id_category (FK -> categories)`, `poster_url`, `rating_usia (SU/13+/17+)`, `status_tayang (AKTIF/NONAKTIF)`, `metadata (JSONB)`, `created_at`, `updated_at`.
5. **`bookings`**: `id_booking (UUID PK)`, `kode_booking (UNIQUE)`, `id_user (FK -> users)`, `id_movie (FK -> movies)`, `id_category (FK -> categories)`, `nama_ruang`, `tanggal_tayang (DATE)`, `jam_tayang (TIME)`, `nomor_kursi`, `jumlah_kursi`, `total_harga (BIGINT)`, `status_booking (MENUNGGU/DIKONFIRMASI/DIBATALKAN)`, `status_pembayaran (BELUM_BAYAR/LUNAS)`, `metadata (JSONB)`, `created_at`, `updated_at`.

## 3. Aturan Bisnis & Integritas
- **Operasional Lintas Tengah Malam**: Waktu `00:00–05:59` dipetakan ke menit operasional `+1440` agar interval seperti `23:00–01:30` dihitung valid (`150` menit) pada tanggal tayang yang sama.
- **Pencegahan Double Booking**: Endpoint `POST /api/bookings` dan `PUT /api/bookings/:id` membungkus pengecekan bentrok interval dengan transaksi PostgreSQL dan `SELECT ... FOR UPDATE`.
- **Kalkulasi Harga Server-Side**: `total_harga = (harga_per_kursi * jumlah_kursi) + round((harga_per_jam * durasi_menit) / 60)`.
