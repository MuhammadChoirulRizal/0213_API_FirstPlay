# Dokumentasi REST API FirstPlay

Base URL Lokal (Emulator): `http://10.0.2.2:3000/api/`  
Header Autentikasi (selain `/auth/login`, `/auth/register`, `/auth/refresh`):
```
Authorization: Bearer <access_token>
```

---

## 1. Autentikasi & Manajemen Akun

| Method | Endpoint | Akses | Deskripsi |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Publik | Registrasi akun Customer baru |
| `POST` | `/api/auth/login` | Publik | Login Email/No. HP + Password, mengembalikan Access & Refresh Token |
| `POST` | `/api/auth/refresh` | Publik | Rotasi Refresh Token dan terbitkan Access Token baru |
| `POST` | `/api/auth/logout` | Auth | Mencabut Refresh Token di database |
| `GET` | `/api/users/me` | Auth | Mengambil profil pengguna yang sedang login |
| `PUT` | `/api/users/me` | Auth | Memperbarui nama, no_telepon, dan metadata |
| `PUT` | `/api/users/me/password` | Auth | Mengganti password dengan validasi password lama |
| `DELETE` | `/api/users/me` | Auth | Menonaktifkan akun sendiri (soft delete) |

### Contoh Response Login (`200 OK`)
```json
{
  "success": true,
  "message": "Login berhasil",
  "data": {
    "access_token": "eyJhbGciOi...",
    "refresh_token": "eyJhbGciOi...",
    "user": {
      "id_user": "11111111-1111-1111-1111-111111111102",
      "nama": "Rizal",
      "email": "rizal@gmail.com",
      "no_telepon": "081234567890",
      "role": "CUSTOMER",
      "status_akun": "AKTIF",
      "metadata": { "member_tier": "VIP" }
    }
  }
}
```

---

## 2. Manajemen Users (Admin CRUDS)

| Method | Endpoint | Akses | Deskripsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/users?q=&role=` | ADMIN | Daftar & pencarian user berdasarkan nama/email |
| `GET` | `/api/users/:id` | ADMIN | Detail user beserta metadata |
| `POST` | `/api/users` | ADMIN | Tambah user baru (email unik, role wajib) |
| `PUT` | `/api/users/:id` | ADMIN | Update data, role, status, password, dan metadata user |
| `DELETE` | `/api/users/:id` | ADMIN | Hapus/nonaktifkan user (menolak hapus akun sendiri) |

---

## 3. Manajemen Categories (CRUDS)

| Method | Endpoint | Akses | Deskripsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/categories?q=` | Auth | Daftar & pencarian kategori ruangan/layanan |
| `GET` | `/api/categories/:id` | Auth | Detail kategori |
| `POST` | `/api/categories` | ADMIN | Tambah kategori baru dengan kapasitas, harga, dan metadata |
| `PUT` | `/api/categories/:id` | ADMIN | Update kategori, tarif, fasilitas, aturan rokok |
| `DELETE` | `/api/categories/:id` | ADMIN | Hapus kategori (ditolak jika masih ada film/booking terkait) |

---

## 4. Manajemen Movies (CRUDS)

| Method | Endpoint | Akses | Deskripsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/movies?q=&category_id=&genre=` | Auth | Katalog film dengan pencarian & filter kategori/genre |
| `GET` | `/api/movies/:id` | Auth | Detail film lengkap beserta sinopsis & metadata |
| `POST` | `/api/movies` | ADMIN | Tambah film baru |
| `PUT` | `/api/movies/:id` | ADMIN | Update data & status tayang film |
| `DELETE` | `/api/movies/:id` | ADMIN | Hapus film (ditolak jika ada booking aktif) |

---

## 5. Manajemen Bookings & Papan Jadwal (CRUDS)

| Method | Endpoint | Akses | Deskripsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/bookings/schedule-board?date=YYYY-MM-DD&category_id=` | Auth | Matriks ketersediaan ruangan × slot 30 menit (10.00–03.00) |
| `GET` | `/api/bookings/stats` | ADMIN | KPI Dashboard Admin & daftar booking terbaru |
| `GET` | `/api/bookings?q=&status=` | Auth | Daftar & pencarian booking (Customer: milik sendiri; Admin: semua) |
| `GET` | `/api/bookings/:id` | Auth | Detail booking |
| `POST` | `/api/bookings` | Auth | Buat booking baru dengan cek bentrok slot atomik & hitung harga server |
| `PUT` | `/api/bookings/:id` | Auth | Ubah jadwal/kursi (Customer) atau konfirmasi/pembayaran (Admin) |
| `DELETE` | `/api/bookings/:id` | Auth | Customer: batalkan (soft delete); Admin: hapus permanen |

### Contoh Request Buat Booking (`POST /api/bookings`)
```json
{
  "id_movie": "33333333-3333-3333-3333-333333333301",
  "id_category": "22222222-2222-2222-2222-222222222201",
  "nama_ruang": "VIP 1",
  "tanggal_tayang": "2026-06-03",
  "jam_tayang": "14:00",
  "jam_selesai": "16:00",
  "nomor_kursi": "A2,B2",
  "metadata": {
    "catatan": "Siapkan setup Netflix"
  }
}
```
