-- FirstPlay PostgreSQL Schema (Sesuai SRS Section B.2 ERD)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tabel Users
CREATE TABLE IF NOT EXISTS users (
    id_user UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama VARCHAR(150) NOT NULL,
    email VARCHAR(200) NOT NULL UNIQUE,
    no_telepon VARCHAR(30) NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER'
        CHECK (role IN ('ADMIN', 'CUSTOMER')),
    status_akun VARCHAR(20) NOT NULL DEFAULT 'AKTIF'
        CHECK (status_akun IN ('AKTIF', 'NONAKTIF')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tabel Refresh Tokens untuk rotasi dan pencabutan token JWT (REQ-4, REQ-7)
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id_token UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_user UUID NOT NULL REFERENCES users(id_user) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Tabel Categories (Kategori Ruangan & Layanan)
CREATE TABLE IF NOT EXISTS categories (
    id_category UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama VARCHAR(120) NOT NULL UNIQUE,
    deskripsi TEXT NOT NULL DEFAULT '',
    kapasitas INTEGER NOT NULL CHECK (kapasitas > 0),
    harga_per_kursi BIGINT NOT NULL CHECK (harga_per_kursi >= 0),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Tabel Movies (Katalog Layanan Tontonan)
CREATE TABLE IF NOT EXISTS movies (
    id_movie UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    judul VARCHAR(200) NOT NULL,
    sinopsis TEXT NOT NULL,
    durasi_menit INTEGER NOT NULL CHECK (durasi_menit > 0),
    id_category UUID NOT NULL REFERENCES categories(id_category) ON DELETE RESTRICT,
    poster_url TEXT NOT NULL DEFAULT '',
    rating_usia VARCHAR(10) NOT NULL DEFAULT 'SU'
        CHECK (rating_usia IN ('SU', '13+', '17+')),
    status_tayang VARCHAR(20) NOT NULL DEFAULT 'AKTIF'
        CHECK (status_tayang IN ('AKTIF', 'NONAKTIF')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tabel Bookings (Pemesanan Ruangan & Tontonan)
CREATE TABLE IF NOT EXISTS bookings (
    id_booking UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kode_booking VARCHAR(40) NOT NULL UNIQUE,
    id_user UUID NOT NULL REFERENCES users(id_user) ON DELETE RESTRICT,
    id_movie UUID NOT NULL REFERENCES movies(id_movie) ON DELETE RESTRICT,
    id_category UUID NOT NULL REFERENCES categories(id_category) ON DELETE RESTRICT,
    nama_ruang VARCHAR(100) NOT NULL,
    tanggal_tayang DATE NOT NULL,
    jam_tayang TIME NOT NULL,
    nomor_kursi TEXT NOT NULL,
    jumlah_kursi INTEGER NOT NULL CHECK (jumlah_kursi > 0),
    total_harga BIGINT NOT NULL CHECK (total_harga >= 0),
    status_booking VARCHAR(20) NOT NULL DEFAULT 'MENUNGGU'
        CHECK (status_booking IN ('MENUNGGU', 'DIKONFIRMASI', 'DIBATALKAN')),
    status_pembayaran VARCHAR(20) NOT NULL DEFAULT 'BELUM_BAYAR'
        CHECK (status_pembayaran IN ('BELUM_BAYAR', 'LUNAS')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_schedule ON bookings(tanggal_tayang, nama_ruang, status_booking);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(id_user);
CREATE INDEX IF NOT EXISTS idx_movies_category ON movies(id_category);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(id_user);
