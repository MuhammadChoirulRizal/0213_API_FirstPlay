const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { newDb } = require('pg-mem');

const dbPool = require('../src/db/pool');
const { seedInitialData } = require('../src/db/initDb');
const app = require('../src/app');

function createInMemoryPool() {
  const mem = newDb();
  mem.public.registerFunction({
    name: 'gen_random_uuid',
    returns: mem.public.getType('uuid'),
    implementation: () => crypto.randomUUID(),
    impure: true,
  });

  const pgMem = mem.adapters.createPg();
  return new pgMem.Pool();
}

async function setupMemorySchema(pool) {
  dbPool.setPool(pool);
  await pool.query(`
    CREATE TABLE users (
      id_user UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      nama VARCHAR(150) NOT NULL,
      email VARCHAR(200) NOT NULL UNIQUE,
      no_telepon VARCHAR(30) NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER' CHECK (role IN ('ADMIN', 'CUSTOMER')),
      status_akun VARCHAR(20) NOT NULL DEFAULT 'AKTIF' CHECK (status_akun IN ('AKTIF', 'NONAKTIF')),
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE refresh_tokens (
      id_token UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      id_user UUID NOT NULL REFERENCES users(id_user) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE categories (
      id_category UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      nama VARCHAR(120) NOT NULL UNIQUE,
      deskripsi TEXT NOT NULL DEFAULT '',
      kapasitas INTEGER NOT NULL CHECK (kapasitas > 0),
      harga_per_kursi BIGINT NOT NULL CHECK (harga_per_kursi >= 0),
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE movies (
      id_movie UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      judul VARCHAR(200) NOT NULL,
      sinopsis TEXT NOT NULL,
      durasi_menit INTEGER NOT NULL CHECK (durasi_menit > 0),
      id_category UUID NOT NULL REFERENCES categories(id_category) ON DELETE RESTRICT,
      poster_url TEXT NOT NULL DEFAULT '',
      rating_usia VARCHAR(10) NOT NULL DEFAULT 'SU' CHECK (rating_usia IN ('SU', '13+', '17+')),
      status_tayang VARCHAR(20) NOT NULL DEFAULT 'AKTIF' CHECK (status_tayang IN ('AKTIF', 'NONAKTIF')),
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE bookings (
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
      status_booking VARCHAR(20) NOT NULL DEFAULT 'MENUNGGU' CHECK (status_booking IN ('MENUNGGU', 'DIKONFIRMASI', 'DIBATALKAN')),
      status_pembayaran VARCHAR(20) NOT NULL DEFAULT 'BELUM_BAYAR' CHECK (status_pembayaran IN ('BELUM_BAYAR', 'LUNAS')),
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await seedInitialData();
}

test('FirstPlay API End-to-End CRUDS, JWT Rotation, RBAC & Schedule Conflict Suite', async (t) => {
  const pool = createInMemoryPool();
  await setupMemorySchema(pool);

  let adminToken = '';
  let customerToken = '';
  let customerRefresh = '';
  let createdCatId = '';
  let createdMovieId = '';
  let createdBookingId = '';

  await t.test('1. Health check & Auth Login (Admin + Customer) + Register duplicate rejection', async () => {
    const health = await request(app).get('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.success, true);

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@firstplay.id', password: 'Admin123!' });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.data.user.role, 'ADMIN');
    adminToken = adminLogin.body.data.access_token;

    const custReg = await request(app)
      .post('/api/auth/register')
      .send({
        nama: 'Bima',
        email: 'bima@gmail.com',
        password: 'Password123!',
        no_telepon: '081299998888',
        metadata: { kota: 'Yogyakarta' },
      });
    assert.equal(custReg.status, 201);
    assert.equal(custReg.body.data.user.role, 'CUSTOMER');
    customerToken = custReg.body.data.access_token;
    customerRefresh = custReg.body.data.refresh_token;

    const dupReg = await request(app)
      .post('/api/auth/register')
      .send({
        nama: 'Bima 2',
        email: 'bima@gmail.com',
        password: 'Password123!',
        no_telepon: '081299998889',
      });
    assert.equal(dupReg.status, 409);
  });

  await t.test('2. Refresh Token Rotation & RBAC enforcement', async () => {
    const rotated = await request(app)
      .post('/api/auth/refresh')
      .send({ refresh_token: customerRefresh });
    assert.equal(rotated.status, 200);
    assert.ok(rotated.body.data.access_token);
    assert.notEqual(rotated.body.data.refresh_token, customerRefresh);

    // Old refresh token must be rejected after rotation
    const replay = await request(app)
      .post('/api/auth/refresh')
      .send({ refresh_token: customerRefresh });
    assert.equal(replay.status, 401);

    customerToken = rotated.body.data.access_token;
    customerRefresh = rotated.body.data.refresh_token;

    // Customer cannot access Admin endpoints
    const forbidden = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(forbidden.status, 403);
  });

  await t.test('3. Profile Update, Password Validation & Admin Users CRUDS', async () => {
    const updateMe = await request(app)
      .put('/api/users/me')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ nama: 'Bima Sakti', no_telepon: '081299997777', metadata: { kota: 'Sleman' } });
    assert.equal(updateMe.status, 200);
    assert.equal(updateMe.body.data.nama, 'Bima Sakti');
    assert.equal(updateMe.body.data.metadata.kota, 'Sleman');

    const badPass = await request(app)
      .put('/api/users/me/password')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ old_password: 'WrongPassword', new_password: 'NewPassword123!' });
    assert.equal(badPass.status, 400);

    // Admin self-delete protection
    const selfDelete = await request(app)
      .delete('/api/users/11111111-1111-1111-1111-111111111101')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(selfDelete.status, 400);

    // Admin search users
    const searchUsers = await request(app)
      .get('/api/users?q=Bima')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(searchUsers.status, 200);
    assert.equal(searchUsers.body.data.length, 1);
  });

  await t.test('4. Categories & Movies CRUDS + Referential Guards', async () => {
    const newCat = await request(app)
      .post('/api/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        nama: 'VVIP SUITE',
        deskripsi: 'Suite mewah dengan PS5 Pro',
        kapasitas: 5,
        harga_per_kursi: 40000,
        metadata: {
          fasilitas: 'PS5 Pro, Netflix, AC',
          aturan_rokok: 'VAPE ONLY',
          harga_per_jam: 100000,
          ruangan_list: ['VVIP 1'],
        },
      });
    assert.equal(newCat.status, 201);
    createdCatId = newCat.body.data.id_category;

    const newMovie = await request(app)
      .post('/api/movies')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        judul: 'Oppenheimer',
        sinopsis: 'Kisah fisikawan J. Robert Oppenheimer.',
        durasi_menit: 180,
        id_category: createdCatId,
        rating_usia: '17+',
        status_tayang: 'AKTIF',
        metadata: { genre: 'Drama, History', tahun: '2023', rating: '8.4' },
      });
    assert.equal(newMovie.status, 201);
    createdMovieId = newMovie.body.data.id_movie;

    // Cannot delete category while referenced by movie
    const delCatBlocked = await request(app)
      .delete(`/api/categories/${createdCatId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(delCatBlocked.status, 409);

    // Search movies
    const searchMovie = await request(app)
      .get('/api/movies?q=Dune')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(searchMovie.status, 200);
    assert.equal(searchMovie.body.data.length, 1);
  });

  await t.test('5. Schedule Board, Midnight Booking, Conflict Guard & Server Price Recalculation', async () => {
    const futureDate = '2027-06-15';
    const board = await request(app)
      .get(`/api/bookings/schedule-board?date=${futureDate}`)
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(board.status, 200);
    assert.ok(board.body.data.rooms.length >= 10);

    // Midnight crossing booking: 23:00 to 01:00 (120 mins = 2 hours) on VIP 1
    // VIP 1-8: harga_per_kursi 25000 * 2 seats + harga_per_jam 75000 * 2 jam = 50000 + 150000 = 200000
    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        id_movie: '33333333-3333-3333-3333-333333333301',
        id_category: '22222222-2222-2222-2222-222222222201',
        nama_ruang: 'VIP 1',
        tanggal_tayang: futureDate,
        jam_tayang: '23:00',
        jam_selesai: '01:00',
        nomor_kursi: 'A1,A2',
        metadata: { catatan: 'Tolong siapkan popcorn' },
      });
    assert.equal(bookRes.status, 201);
    assert.equal(Number(bookRes.body.data.total_harga), 200000);
    assert.equal(bookRes.body.data.metadata.durasi_menit, 120);
    assert.equal(bookRes.body.data.metadata.jam_selesai, '01:00');
    createdBookingId = bookRes.body.data.id_booking;

    // Overlapping booking on VIP 1 at 00:00 - 01:30 must be rejected (409)
    const conflictRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        id_movie: '33333333-3333-3333-3333-333333333301',
        id_category: '22222222-2222-2222-2222-222222222201',
        nama_ruang: 'VIP 1',
        tanggal_tayang: futureDate,
        jam_tayang: '00:00',
        jam_selesai: '01:30',
        nomor_kursi: 'B1',
      });
    assert.equal(conflictRes.status, 409);

    // Update seats to 3 seats -> server recalculates: 25000*3 + 75000*2 = 225000
    const updateSeats = await request(app)
      .put(`/api/bookings/${createdBookingId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ nomor_kursi: 'A1,A2,B1' });
    assert.equal(updateSeats.status, 200);
    assert.equal(Number(updateSeats.body.data.total_harga), 225000);

    // Admin confirms booking & marks LUNAS
    const adminConfirm = await request(app)
      .put(`/api/bookings/${createdBookingId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status_booking: 'DIKONFIRMASI', status_pembayaran: 'LUNAS' });
    assert.equal(adminConfirm.status, 200);
    assert.equal(adminConfirm.body.data.status_booking, 'DIKONFIRMASI');
    assert.equal(adminConfirm.body.data.status_pembayaran, 'LUNAS');

    // Admin dashboard stats
    const stats = await request(app)
      .get(`/api/bookings/stats?date=${futureDate}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(stats.status, 200);
    assert.equal(stats.body.data.today_bookings, 1);
    assert.equal(stats.body.data.today_revenue, 225000);

    // Customer soft-cancel & Logout
    const cancelRes = await request(app)
      .delete(`/api/bookings/${createdBookingId}`)
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.status_booking, 'DIBATALKAN');

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ refresh_token: customerRefresh });
    assert.equal(logoutRes.status, 200);
  });

  await t.test('6. UUID validation, exclude_booking_id schedule-board, and account soft-delete', async () => {
    const badId = await request(app)
      .get('/api/movies/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(badId.status, 400);

    // Register user baru untuk uji schedule-board exclude_booking_id + delete /users/me
    const reg2 = await request(app)
      .post('/api/auth/register')
      .send({
        nama: 'Sari',
        email: 'sari@gmail.com',
        password: 'Password123!',
        no_telepon: '081355554444',
      });
    assert.equal(reg2.status, 201);
    const sariToken = reg2.body.data.access_token;
    const sariRefresh = reg2.body.data.refresh_token;

    const futureDate2 = '2027-07-10';
    const b2 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${sariToken}`)
      .send({
        id_movie: '33333333-3333-3333-3333-333333333301',
        id_category: '22222222-2222-2222-2222-222222222201',
        nama_ruang: 'VIP 2',
        tanggal_tayang: futureDate2,
        jam_tayang: '14:00',
        jam_selesai: '15:00',
        nomor_kursi: 'A1',
      });
    assert.equal(b2.status, 201);
    const b2Id = b2.body.data.id_booking;

    // Tanpa exclude_booking_id: slot 14:00 di VIP 2 TERPESAN
    const boardBlocked = await request(app)
      .get(`/api/bookings/schedule-board?date=${futureDate2}`)
      .set('Authorization', `Bearer ${sariToken}`);
    const vip2Blocked = boardBlocked.body.data.rooms.find((r) => r.nama_ruang === 'VIP 2');
    assert.equal(vip2Blocked.slots.find((s) => s.slot_time === '14:00').status, 'TERPESAN');

    // Dengan exclude_booking_id: slot 14:00 di VIP 2 TERSEDIA untuk reschedule
    const boardSelf = await request(app)
      .get(`/api/bookings/schedule-board?date=${futureDate2}&exclude_booking_id=${b2Id}`)
      .set('Authorization', `Bearer ${sariToken}`);
    const vip2Self = boardSelf.body.data.rooms.find((r) => r.nama_ruang === 'VIP 2');
    assert.equal(vip2Self.slots.find((s) => s.slot_time === '14:00').status, 'TERSEDIA');

    // Soft-delete akun sendiri & pastikan refresh token ikut dicabut
    const delMe = await request(app)
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${sariToken}`);
    assert.equal(delMe.status, 200);

    const refreshAfterDelete = await request(app)
      .post('/api/auth/refresh')
      .send({ refresh_token: sariRefresh });
    assert.equal(refreshAfterDelete.status, 401);
  });
});
