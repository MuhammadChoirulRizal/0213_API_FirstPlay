-- Seed Data Awal FirstPlay (Sesuai SRS Bagian 4.1 & Screenshot UI)
-- Password default akun demo: Admin123! dan Customer123!

INSERT INTO users (id_user, nama, email, no_telepon, password_hash, role, status_akun, metadata)
VALUES
(
    '11111111-1111-1111-1111-111111111101',
    'Admin FirstPlay',
    'admin@firstplay.id',
    '081200000001',
    '$2a$10$J36731IuCqxH14urGOVYlu2m97yUt6oHziFJFANdz02fZrOdbYIxG',
    'ADMIN',
    'AKTIF',
    '{"jabatan":"Operator Utama","shift":"Pagi - Malam"}'::jsonb
),
(
    '11111111-1111-1111-1111-111111111102',
    'Rizal',
    'rizal@gmail.com',
    '081234567890',
    '$2a$10$LhTNhWtATTYjvJaMwENuLuDU/DCuQz1yrRL0.fGtGOMaEPNbeyYBe',
    'CUSTOMER',
    'AKTIF',
    '{"member_tier":"VIP","preferensi":"Sci-Fi & Action"}'::jsonb
)
ON CONFLICT (email) DO NOTHING;

-- Categories (VIP 1-8, CHAPTER 1 SOFA, ROOF AC sesuai SRS 4.1)
INSERT INTO categories (id_category, nama, deskripsi, kapasitas, harga_per_kursi, metadata)
VALUES
(
    '22222222-2222-2222-2222-222222222201',
    'VIP 1 - 8',
    'Ruangan VIP privat dengan pilihan fasilitas Netflix, YouTube, PS4/PS5, dan kenyamanan sofa eksklusif.',
    6,
    25000,
    '{
        "fasilitas": "PS5, Netflix, YouTube, AC, Smart TV 4K",
        "aturan_rokok": "VAPE ONLY / SMOKING",
        "harga_per_jam": 75000,
        "kapasitas_label": "2-6 orang",
        "jam_buka": "10:00",
        "jam_tutup": "03:00",
        "ruangan_list": ["VIP 1", "VIP 2", "VIP 3", "VIP 4", "VIP 5", "VIP 6", "VIP 7", "VIP 8"],
        "ruangan_detail": {
            "VIP 1": {"fasilitas": "Netflix, YouTube", "aturan_rokok": "VAPE ONLY", "kapasitas": 4, "jam_buka": "10:00", "jam_tutup": "03:00"},
            "VIP 2": {"fasilitas": "PS5, Netflix, YouTube", "aturan_rokok": "VAPE ONLY", "kapasitas": 4, "jam_buka": "10:00", "jam_tutup": "03:00"},
            "VIP 3": {"fasilitas": "Ruang tanpa konsol, Netflix, YouTube", "aturan_rokok": "SMOKING", "kapasitas": 6, "jam_buka": "10:00", "jam_tutup": "03:00"},
            "VIP 4": {"fasilitas": "Ruang tanpa konsol, Netflix, YouTube", "aturan_rokok": "SMOKING", "kapasitas": 6, "jam_buka": "10:00", "jam_tutup": "03:00"},
            "VIP 5": {"fasilitas": "PS5, Netflix, YouTube", "aturan_rokok": "SMOKING", "kapasitas": 6, "jam_buka": "10:00", "jam_tutup": "03:00"},
            "VIP 6": {"fasilitas": "PS4, Netflix, YouTube", "aturan_rokok": "VAPE ONLY", "kapasitas": 6, "jam_buka": "10:30", "jam_tutup": "03:30"},
            "VIP 7": {"fasilitas": "PS4, YouTube", "aturan_rokok": "SMOKING", "kapasitas": 6, "jam_buka": "10:00", "jam_tutup": "03:00"},
            "VIP 8": {"fasilitas": "Netflix, YouTube, PS5", "aturan_rokok": "VAPE ONLY", "kapasitas": 6, "jam_buka": "10:30", "jam_tutup": "03:30"}
        }
    }'::jsonb
),
(
    '22222222-2222-2222-2222-222222222202',
    'CHAPTER 1 SOFA',
    'Private Room ber-AC dengan sofa luas untuk pengalaman nonton bersama keluarga atau teman.',
    8,
    30000,
    '{
        "fasilitas": "Private Room AC, Netflix, YouTube, Soundbar Dolby",
        "aturan_rokok": "NON-SMOKING",
        "harga_per_jam": 90000,
        "kapasitas_label": "2-8 orang",
        "jam_buka": "10:00",
        "jam_tutup": "24:00",
        "ruangan_list": ["CHAPTER 1"]
    }'::jsonb
),
(
    '22222222-2222-2222-2222-222222222203',
    'ROOF AC',
    'Ruang terbuka ber-AC dengan kapasitas besar cocok untuk nobar dan gathering komunitas.',
    12,
    20000,
    '{
        "fasilitas": "Ruang terbuka ber-AC, Proyektor 4K, Netflix, YouTube",
        "aturan_rokok": "SMOKING",
        "harga_per_jam": 100000,
        "kapasitas_label": "6-12 orang",
        "jam_buka": "13:00",
        "jam_tutup": "22:00",
        "ruangan_list": ["ROOF AC"]
    }'::jsonb
)
ON CONFLICT (nama) DO NOTHING;

-- Movies (Sesuai Katalog & Detail pada Screenshot)
INSERT INTO movies (id_movie, judul, sinopsis, durasi_menit, id_category, poster_url, rating_usia, status_tayang, metadata)
VALUES
(
    '33333333-3333-3333-3333-333333333301',
    'Dune: Part Two',
    'Paul Atreides bersatu dengan Chani dan Fremen saat ia berada di jalur perang balas dendam melawan para konspirator yang menghancurkan keluarganya.',
    166,
    '22222222-2222-2222-2222-222222222201',
    'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    '13+',
    'AKTIF',
    '{"genre":"Action, Sci-Fi","tahun":"2024","rating":"8.6","kualitas":"HD","pemain":"Timothee Chalamet, Zendaya, Rebecca Ferguson, Austin Butler","platform":"Netflix / Private Cinema"}'::jsonb
),
(
    '33333333-3333-3333-3333-333333333302',
    'Spider-Man: No Way Home',
    'Identitas Spider-Man kini terungkap ke seluruh dunia. Peter Parker meminta bantuan Doctor Strange, namun mantra yang keliru membuka multiverse berbahaya.',
    148,
    '22222222-2222-2222-2222-222222222201',
    'https://image.tmdb.org/t/p/w500/1g0dhYtq4irTY1GPXvft6k4YLjm.jpg',
    '13+',
    'AKTIF',
    '{"genre":"Action, Adventure","tahun":"2021","rating":"8.2","kualitas":"4K","pemain":"Tom Holland, Zendaya, Benedict Cumberbatch","platform":"Netflix"}'::jsonb
),
(
    '33333333-3333-3333-3333-333333333303',
    'Joker: Folie à Deux',
    'Arthur Fleck dirawat di Arkham sambil menunggu persidangan atas kejahatannya sebagai Joker, dan menemukan ikatan musik dengan Lee Quinzel.',
    138,
    '22222222-2222-2222-2222-222222222202',
    'https://image.tmdb.org/t/p/w500/aciP8Km0waTLXEYf5ybFK5CSUxl.jpg',
    '17+',
    'AKTIF',
    '{"genre":"Drama, Musical","tahun":"2024","rating":"7.1","kualitas":"HD","pemain":"Joaquin Phoenix, Lady Gaga","platform":"Private Cinema"}'::jsonb
),
(
    '33333333-3333-3333-3333-333333333304',
    'The Batman',
    'Saat seorang pembunuh berantai mengincar tokoh penting Gotham, Batman menelusuri jejak teka-teki kelam di kota tersebut.',
    176,
    '22222222-2222-2222-2222-222222222202',
    'https://image.tmdb.org/t/p/w500/74xTEgt7R36Fpooo50r9T25onhq.jpg',
    '13+',
    'AKTIF',
    '{"genre":"Action, Crime","tahun":"2022","rating":"7.8","kualitas":"4K","pemain":"Robert Pattinson, Zoe Kravitz, Paul Dano","platform":"Netflix"}'::jsonb
),
(
    '33333333-3333-3333-3333-333333333305',
    'Interstellar',
    'Sekelompok penjelajah luar angkasa melakukan perjalanan melewati lubang cacing demi mencari planet baru bagi kelangsungan hidup umat manusia.',
    169,
    '22222222-2222-2222-2222-222222222203',
    'https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
    'SU',
    'AKTIF',
    '{"genre":"Sci-Fi, Drama","tahun":"2014","rating":"8.7","kualitas":"4K","pemain":"Matthew McConaughey, Anne Hathaway, Jessica Chastain","platform":"Netflix"}'::jsonb
)
ON CONFLICT (id_movie) DO NOTHING;
