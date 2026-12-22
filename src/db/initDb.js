const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { Client } = require('pg');
const env = require('../config/env');
const db = require('./pool');

async function ensureDatabaseExists() {
  try {
    await db.query('SELECT 1');
  } catch (err) {
    if (err.code !== '3D000') throw err;
    const parsed = new URL(env.databaseUrl);
    const dbName = parsed.pathname.replace(/^\//, '');
    if (!/^[a-zA-Z0-9_]+$/.test(dbName)) {
      throw new Error(`Nama database tidak valid: ${dbName}`);
    }
    parsed.pathname = '/postgres';
    const adminClient = new Client({
      connectionString: parsed.toString(),
      ssl: env.dbSsl ? { rejectUnauthorized: false } : false,
    });
    await adminClient.connect();
    try {
      await adminClient.query(`CREATE DATABASE "${dbName}"`);
      console.log(`Database "${dbName}" berhasil dibuat otomatis.`);
    } finally {
      await adminClient.end();
    }
  }
}

function parseSqlStatements(sqlText) {
  const withoutLineComments = sqlText
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  return withoutLineComments
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

async function dropLegacyTablesIfRequested(resetMode) {
  if (!resetMode) return;
  await db.query('DROP TABLE IF EXISTS bookings CASCADE');
  await db.query('DROP TABLE IF EXISTS refresh_tokens CASCADE');
  await db.query('DROP TABLE IF EXISTS movies CASCADE');
  await db.query('DROP TABLE IF EXISTS categories CASCADE');
  await db.query('DROP TABLE IF EXISTS users CASCADE');
}

async function runSchemaAndSeed(poolOverride = null, options = {}) {
  const { reset = false } = options;
  if (poolOverride) {
    db.setPool(poolOverride);
  } else {
    await ensureDatabaseExists();
  }

  await dropLegacyTablesIfRequested(reset);

  const schemaPath = path.join(__dirname, '../../sql/schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const statements = parseSqlStatements(schemaSql);

  for (const stmt of statements) {
    await db.query(stmt);
  }

  await seedInitialData();
}

async function seedInitialData() {
  const adminHash = await bcrypt.hash('Admin123!', 10);
  const customerHash = await bcrypt.hash('Customer123!', 10);

  await db.query(
    `INSERT INTO users (id_user, nama, email, no_telepon, password_hash, role, status_akun, metadata)
     VALUES ($1, $2, $3, $4, $5, 'ADMIN', 'AKTIF', $6::jsonb)
     ON CONFLICT (email) DO NOTHING`,
    [
      '11111111-1111-1111-1111-111111111101',
      'Admin FirstPlay',
      'admin@firstplay.id',
      '081200000001',
      adminHash,
      JSON.stringify({ jabatan: 'Operator Utama', shift: 'Pagi - Malam' }),
    ]
  );

  await db.query(
    `INSERT INTO users (id_user, nama, email, no_telepon, password_hash, role, status_akun, metadata)
     VALUES ($1, $2, $3, $4, $5, 'CUSTOMER', 'AKTIF', $6::jsonb)
     ON CONFLICT (email) DO NOTHING`,
    [
      '11111111-1111-1111-1111-111111111102',
      'Rizal',
      'rizal@gmail.com',
      '081234567890',
      customerHash,
      JSON.stringify({ member_tier: 'VIP', preferensi: 'Sci-Fi & Action' }),
    ]
  );

  const categories = [
    {
      id: '22222222-2222-2222-2222-222222222201',
      nama: 'VIP 1 - 8',
      deskripsi: 'Ruangan VIP privat dengan fasilitas PS4/PS5, Netflix, YouTube, dan sofa nyaman.',
      kapasitas: 6,
      harga_per_kursi: 25000,
      metadata: {
        fasilitas: 'PS5, Netflix, YouTube, AC, Smart TV 4K',
        aturan_rokok: 'VAPE ONLY / SMOKING',
        harga_per_jam: 75000,
        kapasitas_label: '2-6 orang',
        jam_buka: '10:00',
        jam_tutup: '03:00',
        ruangan_list: ['VIP 1', 'VIP 2', 'VIP 3', 'VIP 4', 'VIP 5', 'VIP 6', 'VIP 7', 'VIP 8'],
        ruangan_detail: {
          'VIP 1': { fasilitas: 'Netflix, YouTube', aturan_rokok: 'VAPE ONLY', kapasitas: 4, jam_buka: '10:00', jam_tutup: '03:00' },
          'VIP 2': { fasilitas: 'PS5, Netflix, YouTube', aturan_rokok: 'VAPE ONLY', kapasitas: 4, jam_buka: '10:00', jam_tutup: '03:00' },
          'VIP 3': { fasilitas: 'Ruang tanpa konsol', aturan_rokok: 'SMOKING', kapasitas: 6, jam_buka: '10:00', jam_tutup: '03:00' },
          'VIP 4': { fasilitas: 'Ruang tanpa konsol', aturan_rokok: 'SMOKING', kapasitas: 6, jam_buka: '10:00', jam_tutup: '03:00' },
          'VIP 5': { fasilitas: 'PS5, Netflix, YouTube', aturan_rokok: 'SMOKING', kapasitas: 6, jam_buka: '10:00', jam_tutup: '03:00' },
          'VIP 6': { fasilitas: 'PS4, Netflix, YouTube', aturan_rokok: 'VAPE ONLY', kapasitas: 6, jam_buka: '10:30', jam_tutup: '03:30' },
          'VIP 7': { fasilitas: 'PS4, YouTube', aturan_rokok: 'SMOKING', kapasitas: 6, jam_buka: '10:00', jam_tutup: '03:00' },
          'VIP 8': { fasilitas: 'PS5, Netflix, YouTube', aturan_rokok: 'VAPE ONLY', kapasitas: 6, jam_buka: '10:30', jam_tutup: '03:30' },
        },
      },
    },
    {
      id: '22222222-2222-2222-2222-222222222202',
      nama: 'CHAPTER 1 SOFA',
      deskripsi: 'Private Room AC dengan sofa luas dan sistem audio Dolby untuk tontonan bersama.',
      kapasitas: 8,
      harga_per_kursi: 30000,
      metadata: {
        fasilitas: 'Private Room AC, Netflix, YouTube, Soundbar',
        aturan_rokok: 'NON-SMOKING',
        harga_per_jam: 90000,
        kapasitas_label: '2-8 orang',
        jam_buka: '10:00',
        jam_tutup: '24:00',
        ruangan_list: ['CHAPTER 1'],
      },
    },
    {
      id: '22222222-2222-2222-2222-222222222203',
      nama: 'ROOF AC',
      deskripsi: 'Ruang terbuka ber-AC untuk nobar dan gathering dengan kapasitas hingga 12 orang.',
      kapasitas: 12,
      harga_per_kursi: 20000,
      metadata: {
        fasilitas: 'Ruang terbuka ber-AC, Proyektor 4K, Netflix, YouTube',
        aturan_rokok: 'SMOKING',
        harga_per_jam: 100000,
        kapasitas_label: '6-12 orang',
        jam_buka: '13:00',
        jam_tutup: '22:00',
        ruangan_list: ['ROOF AC'],
      },
    },
  ];

  const catIdByName = {};
  for (const c of categories) {
    await db.query(
      `INSERT INTO categories (id_category, nama, deskripsi, kapasitas, harga_per_kursi, metadata)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (nama) DO NOTHING`,
      [c.id, c.nama, c.deskripsi, c.kapasitas, c.harga_per_kursi, JSON.stringify(c.metadata)]
    );
    const foundCat = await db.query('SELECT id_category FROM categories WHERE nama = $1', [c.nama]);
    if (foundCat.rowCount > 0) {
      catIdByName[c.nama] = foundCat.rows[0].id_category;
    }
  }

  const movies = [
    {
      id: '33333333-3333-3333-3333-333333333301',
      judul: 'Dune: Part Two',
      sinopsis:
        'Paul Atreides bersatu dengan Chani dan Fremen saat ia berada di jalur perang balas dendam melawan para konspirator yang menghancurkan keluarganya.',
      durasi_menit: 166,
      categoryName: 'VIP 1 - 8',
      poster_url: 'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
      rating_usia: '13+',
      metadata: {
        genre: 'Action, Sci-Fi',
        tahun: '2024',
        rating: '8.6',
        kualitas: 'HD',
        pemain: 'Timothee Chalamet, Zendaya, Rebecca Ferguson, Austin Butler',
        platform: 'Netflix / Private Cinema',
      },
    },
    {
      id: '33333333-3333-3333-3333-333333333302',
      judul: 'Spider-Man: No Way Home',
      sinopsis:
        'Identitas Spider-Man kini terungkap ke seluruh dunia sehingga membuka multiverse berbahaya saat Peter meminta bantuan Doctor Strange.',
      durasi_menit: 148,
      categoryName: 'VIP 1 - 8',
      poster_url: 'https://image.tmdb.org/t/p/w500/1g0dhYtq4irTY1GPXvft6k4YLjm.jpg',
      rating_usia: '13+',
      metadata: {
        genre: 'Action, Adventure',
        tahun: '2021',
        rating: '8.2',
        kualitas: '4K',
        pemain: 'Tom Holland, Zendaya, Benedict Cumberbatch',
        platform: 'Netflix',
      },
    },
    {
      id: '33333333-3333-3333-3333-333333333303',
      judul: 'Joker: Folie à Deux',
      sinopsis:
        'Arthur Fleck dirawat di Arkham sambil menunggu persidangan dan menemukan ikatan musik dengan Lee Quinzel.',
      durasi_menit: 138,
      categoryName: 'CHAPTER 1 SOFA',
      poster_url: 'https://image.tmdb.org/t/p/w500/aciP8Km0waTLXEYf5ybFK5CSUxl.jpg',
      rating_usia: '17+',
      metadata: {
        genre: 'Drama, Musical',
        tahun: '2024',
        rating: '7.1',
        kualitas: 'HD',
        pemain: 'Joaquin Phoenix, Lady Gaga',
        platform: 'Private Cinema',
      },
    },
    {
      id: '33333333-3333-3333-3333-333333333304',
      judul: 'The Batman',
      sinopsis:
        'Saat pembunuh berantai mengincar tokoh penting Gotham, Batman menelusuri jejak teka-teki kelam di kota tersebut.',
      durasi_menit: 176,
      categoryName: 'CHAPTER 1 SOFA',
      poster_url: 'https://image.tmdb.org/t/p/w500/74xTEgt7R36Fpooo50r9T25onhq.jpg',
      rating_usia: '13+',
      metadata: {
        genre: 'Action, Crime',
        tahun: '2022',
        rating: '7.8',
        kualitas: '4K',
        pemain: 'Robert Pattinson, Zoe Kravitz, Paul Dano',
        platform: 'Netflix',
      },
    },
    {
      id: '33333333-3333-3333-3333-333333333305',
      judul: 'Interstellar',
      sinopsis:
        'Sekelompok penjelajah luar angkasa melakukan perjalanan melewati lubang cacing demi mencari planet baru bagi umat manusia.',
      durasi_menit: 169,
      categoryName: 'ROOF AC',
      poster_url: 'https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
      rating_usia: 'SU',
      metadata: {
        genre: 'Sci-Fi, Drama',
        tahun: '2014',
        rating: '8.7',
        kualitas: '4K',
        pemain: 'Matthew McConaughey, Anne Hathaway, Jessica Chastain',
        platform: 'Netflix',
      },
    },
  ];

  for (const m of movies) {
    const resolvedCatId = catIdByName[m.categoryName];
    if (!resolvedCatId) continue;
    await db.query(
      `INSERT INTO movies (id_movie, judul, sinopsis, durasi_menit, id_category, poster_url, rating_usia, status_tayang, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'AKTIF', $8::jsonb)
       ON CONFLICT (id_movie) DO NOTHING`,
      [
        m.id,
        m.judul,
        m.sinopsis,
        m.durasi_menit,
        resolvedCatId,
        m.poster_url,
        m.rating_usia,
        JSON.stringify(m.metadata),
      ]
    );
  }
}

if (require.main === module) {
  const resetFlag = process.argv.includes('--reset');
  runSchemaAndSeed(null, { reset: resetFlag })
    .then(() => {
      console.log(
        resetFlag
          ? 'Database berhasil di-reset, schema & seed ulang sukses.'
          : 'Database schema & seed berhasil dijalankan.'
      );
      process.exit(0);
    })
    .catch((err) => {
      console.error('Gagal inisialisasi database:', err);
      process.exit(1);
    });
}

module.exports = {
  runSchemaAndSeed,
  seedInitialData,
  parseSqlStatements,
};
