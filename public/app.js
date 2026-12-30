const state = {
  accessToken: localStorage.getItem('fp_access') || '',
  refreshToken: localStorage.getItem('fp_refresh') || '',
  user: JSON.parse(localStorage.getItem('fp_user') || 'null'),
  authMode: 'login',
  categories: [],
  movies: [],
};

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3200);
}

async function apiFetch(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.accessToken) headers.Authorization = `Bearer ${state.accessToken}`;

  let res = await fetch(url, { ...options, headers });

  if (res.status === 401 && state.refreshToken && !url.includes('/auth/')) {
    const ref = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: state.refreshToken }),
    });
    if (ref.ok) {
      const refData = await ref.json();
      state.accessToken = refData.data.access_token;
      state.refreshToken = refData.data.refresh_token;
      localStorage.setItem('fp_access', state.accessToken);
      localStorage.setItem('fp_refresh', state.refreshToken);
      headers.Authorization = `Bearer ${state.accessToken}`;
      res = await fetch(url, { ...options, headers });
    } else {
      logoutLocal();
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Permintaan gagal');
  return data;
}

function logoutLocal() {
  state.accessToken = '';
  state.refreshToken = '';
  state.user = null;
  localStorage.removeItem('fp_access');
  localStorage.removeItem('fp_refresh');
  localStorage.removeItem('fp_user');
  renderAuthBar();
}

function renderAuthBar() {
  const bar = $('authBar');
  const adminBtn = $('adminTabBtn');
  if (state.user) {
    bar.innerHTML = `<span class="muted">${state.user.nama} (${state.user.role})</span>
      <button class="btn btn-outline" id="logoutBtn">Logout</button>`;
    $('logoutBtn').onclick = async () => {
      try { await apiFetch('/api/auth/logout', { method: 'POST', body: JSON.stringify({ refresh_token: state.refreshToken }) }); } catch {}
      logoutLocal();
      showToast('Berhasil logout');
    };
    adminBtn.classList.toggle('hidden', state.user.role !== 'ADMIN');
  } else {
    bar.innerHTML = `<button class="btn btn-outline" id="openLoginBtn">Login</button>
      <button class="btn btn-primary" id="openRegisterBtn">Daftar</button>`;
    $('openLoginBtn').onclick = () => openAuth('login');
    $('openRegisterBtn').onclick = () => openAuth('register');
    adminBtn.classList.add('hidden');
  }
}

function openAuth(mode) {
  state.authMode = mode;
  $('authModalTitle').textContent = mode === 'login' ? 'Login FirstPlay' : 'Daftar Akun Customer';
  $('authSubmitBtn').textContent = mode === 'login' ? 'Masuk' : 'Daftar';
  $('authNama').classList.toggle('hidden', mode === 'login');
  $('authTelepon').classList.toggle('hidden', mode === 'login');
  $('authModal').classList.remove('hidden');
}

$('closeAuthModal').onclick = () => $('authModal').classList.add('hidden');

$('authForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const body = { email: $('authEmail').value, password: $('authPassword').value };
    let endpoint = '/api/auth/login';
    if (state.authMode === 'register') {
      endpoint = '/api/auth/register';
      body.nama = $('authNama').value;
      body.no_telepon = $('authTelepon').value;
    }
    const res = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(body) });
    if (state.authMode === 'register') {
      showToast('Registrasi berhasil! Silakan login.');
      openAuth('login');
      return;
    }
    state.accessToken = res.data.access_token;
    state.refreshToken = res.data.refresh_token;
    state.user = res.data.user;
    localStorage.setItem('fp_access', state.accessToken);
    localStorage.setItem('fp_refresh', state.refreshToken);
    localStorage.setItem('fp_user', JSON.stringify(state.user));
    $('authModal').classList.add('hidden');
    renderAuthBar();
    showToast(`Selamat datang, ${state.user.nama}!`);
    loadBookings();
  } catch (err) {
    showToast(err.message);
  }
};

// Tabs
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.tab-section').forEach((s) => s.classList.add('hidden'));
    $(`tab-${btn.dataset.tab}`).classList.remove('hidden');
    if (btn.dataset.tab === 'bookings') loadBookings();
  };
});

async function loadCategories() {
  try {
    const res = await apiFetch('/api/categories');
    state.categories = res.data || [];
    const filter = $('movieCategoryFilter');
    const adminSel = $('adminMovieCategory');
    const bookSel = $('bookCategory');
    filter.innerHTML = '<option value="">Semua Kategori</option>';
    adminSel.innerHTML = '';
    bookSel.innerHTML = '';
    state.categories.forEach((c) => {
      const opt = `<option value="${c.id_category}">${c.nama} (Rp ${Number(c.harga_per_kursi).toLocaleString('id-ID')}/kursi)</option>`;
      filter.innerHTML += opt;
      adminSel.innerHTML += opt;
      bookSel.innerHTML += opt;
    });
  } catch (err) { showToast(err.message); }
}

async function loadMovies() {
  try {
    const q = encodeURIComponent($('movieSearch').value || '');
    const cat = encodeURIComponent($('movieCategoryFilter').value || '');
    const res = await apiFetch(`/api/movies?q=${q}&category_id=${cat}`);
    state.movies = res.data || [];
    const grid = $('moviesGrid');
    if (!state.movies.length) {
      grid.innerHTML = '<p class="muted">Tidak ada film ditemukan.</p>';
      return;
    }
    grid.innerHTML = state.movies.map((m) => `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="badge">${m.rating_usia || 'SU'}</span>
          <span class="badge ${m.status_tayang === 'AKTIF' ? 'badge-success' : 'badge-danger'}">${m.status_tayang}</span>
        </div>
        <h3>${m.judul}</h3>
        <p class="muted">${m.sinopsis || '-'}</p>
        <div class="muted">Durasi: ${m.durasi_menit} menit</div>
        <button class="btn btn-primary" onclick="openBookingWithMovie('${m.id_movie}')">Pesan Sekarang</button>
      </div>
    `).join('');

    const bookMovie = $('bookMovie');
    bookMovie.innerHTML = state.movies.map((m) => `<option value="${m.id_movie}">${m.judul}</option>`).join('');
  } catch (err) { showToast(err.message); }
}

async function loadScheduleBoard() {
  try {
    const tanggal = $('scheduleDate').value;
    const res = await apiFetch(`/api/bookings/schedule-board?tanggal=${tanggal}`);
    const rooms = res.data?.rooms || res.data || [];
    const board = $('scheduleBoard');
    if (!rooms.length) {
      board.innerHTML = '<p class="muted">Belum ada data ruangan.</p>';
      return;
    }
    board.innerHTML = rooms.map((r) => `
      <div class="room-row">
        <div class="room-meta">
          <div>
            <strong>${r.nama}</strong>
            <span class="badge">${r.metadata?.aturan_rokok || 'NON-SMOKING'}</span>
            <span class="muted">Kapasitas: ${r.kapasitas} kursi • Rp ${Number(r.harga_per_kursi).toLocaleString('id-ID')}/kursi</span>
          </div>
          <span class="muted">${(r.metadata?.fasilitas || []).join(', ')}</span>
        </div>
        <div class="slots-wrap">
          ${(r.slots || []).map((s) => `
            <button class="slot-pill ${s.available ? 'free' : 'booked'}"
              ${s.available ? `onclick="quickBook('${r.id_category}','${r.nama}','${s.slot || s.jam}')"` : 'disabled'}>
              ${s.slot || s.jam}
            </button>
          `).join('')}
        </div>
      </div>
    `).join('');
  } catch (err) { showToast(err.message); }
}

window.quickBook = (catId, roomName, slot) => {
  if (!state.user) return openAuth('login');
  $('bookCategory').value = catId;
  $('bookRoomName').value = roomName;
  $('bookDate').value = $('scheduleDate').value;
  $('bookStart').value = slot;
  $('bookingModal').classList.remove('hidden');
};

window.openBookingWithMovie = (movieId) => {
  if (!state.user) return openAuth('login');
  $('bookMovie').value = movieId;
  $('bookDate').value = $('scheduleDate').value;
  $('bookingModal').classList.remove('hidden');
};

$('openBookingModalBtn').onclick = () => {
  if (!state.user) return openAuth('login');
  $('bookDate').value = $('scheduleDate').value;
  $('bookingModal').classList.remove('hidden');
};
$('closeBookingModal').onclick = () => $('bookingModal').classList.add('hidden');

$('bookingForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const body = {
      id_movie: $('bookMovie').value,
      id_category: $('bookCategory').value,
      nama_ruang: $('bookRoomName').value,
      tanggal_tayang: $('bookDate').value,
      jam_tayang: $('bookStart').value,
      jam_selesai: $('bookEnd').value,
      nomor_kursi: $('bookSeats').value,
    };
    const res = await apiFetch('/api/bookings', { method: 'POST', body: JSON.stringify(body) });
    $('bookingModal').classList.add('hidden');
    showToast(`Booking berhasil! Kode: ${res.data.kode_booking}`);
    loadScheduleBoard();
    loadBookings();
  } catch (err) { showToast(err.message); }
};

async function loadBookings() {
  if (!state.user) {
    $('bookingsList').innerHTML = '<p style="padding:1rem" class="muted">Silakan login untuk melihat riwayat booking.</p>';
    return;
  }
  try {
    const q = encodeURIComponent($('bookingSearch').value || '');
    const res = await apiFetch(`/api/bookings?q=${q}`);
    const list = res.data || [];
    if (!list.length) {
      $('bookingsList').innerHTML = '<p style="padding:1rem" class="muted">Belum ada booking.</p>';
      return;
    }
    $('bookingsList').innerHTML = `<table>
      <thead><tr><th>Kode</th><th>Ruangan</th><th>Tanggal & Jam</th><th>Kursi</th><th>Total</th><th>Status</th><th>Aksi</th></tr></thead>
      <tbody>
        ${list.map((b) => `<tr>
          <td><strong>${b.kode_booking}</strong></td>
          <td>${b.nama_ruang}</td>
          <td>${String(b.tanggal_tayang).slice(0, 10)} (${b.jam_tayang})</td>
          <td>${b.nomor_kursi}</td>
          <td>Rp ${Number(b.total_harga).toLocaleString('id-ID')}</td>
          <td><span class="badge ${b.status_booking === 'DIKONFIRMASI' ? 'badge-success' : b.status_booking === 'DIBATALKAN' ? 'badge-danger' : 'badge-warning'}">${b.status_booking}</span></td>
          <td>
            ${b.status_booking !== 'DIBATALKAN' ? `<button class="btn btn-danger" onclick="cancelBooking('${b.id_booking}')">Batalkan</button>` : '-'}
          </td>
        </tr>`).join('')}
      </tbody>
    </table>`;
  } catch (err) { showToast(err.message); }
}

window.cancelBooking = async (id) => {
  try {
    await apiFetch(`/api/bookings/${id}`, { method: 'DELETE' });
    showToast('Booking dibatalkan');
    loadBookings();
    loadScheduleBoard();
  } catch (err) { showToast(err.message); }
};

$('adminCategoryForm').onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await apiFetch('/api/categories', {
      method: 'POST',
      body: JSON.stringify({
        nama: fd.get('nama'),
        deskripsi: fd.get('deskripsi'),
        kapasitas: Number(fd.get('kapasitas')),
        harga_per_kursi: Number(fd.get('harga_per_kursi')),
        metadata: {
          fasilitas: String(fd.get('fasilitas') || '').split(',').map((s) => s.trim()).filter(Boolean),
          aturan_rokok: fd.get('aturan_rokok'),
        },
      }),
    });
    e.target.reset();
    showToast('Kategori ditambahkan!');
    loadCategories();
    loadScheduleBoard();
  } catch (err) { showToast(err.message); }
};

$('adminMovieForm').onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await apiFetch('/api/movies', {
      method: 'POST',
      body: JSON.stringify({
        judul: fd.get('judul'),
        sinopsis: fd.get('sinopsis'),
        durasi_menit: Number(fd.get('durasi_menit')),
        rating_usia: fd.get('rating_usia'),
        id_category: fd.get('id_category'),
        poster_url: fd.get('poster_url') || null,
        status_tayang: 'AKTIF',
      }),
    });
    e.target.reset();
    showToast('Movie ditambahkan!');
    loadMovies();
  } catch (err) { showToast(err.message); }
};

// Init
$('scheduleDate').value = new Date().toISOString().slice(0, 10);
$('refreshScheduleBtn').onclick = loadScheduleBoard;
$('movieSearch').oninput = loadMovies;
$('movieCategoryFilter').onchange = loadMovies;
$('bookingSearch').oninput = loadBookings;

renderAuthBar();
loadCategories().then(() => {
  loadMovies();
  loadScheduleBoard();
});
