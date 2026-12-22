const HARI_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

/**
 * Mengonversi string waktu "HH:mm" atau "HH:mm:ss" ke menit operasional (10:00 = 600, 00:00 = 1440, 03:30 = 1650).
 * Mendukung pemesanan melintasi tengah malam (REQ-36).
 */
function toOperationalMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(timeStr.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (minute < 0 || minute > 59 || hour < 0 || hour > 28) return null;

  let total = hour * 60 + minute;
  // Rentang lewat tengah malam 00:00 - 06:00 dihitung sebagai +24 jam pada hari operasional yang sama
  if (hour >= 0 && hour < 6) {
    total += 24 * 60;
  }
  return total;
}

function formatClock(opMinutes) {
  const normalized = ((opMinutes % 1440) + 1440) % 1440;
  const h = String(Math.floor(normalized / 60)).padStart(2, '0');
  const m = String(normalized % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function isMultipleOf30(opMinutes) {
  return opMinutes !== null && opMinutes % 30 === 0;
}

function intervalsOverlap(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

function parseSeats(nomorKursiRaw) {
  if (Array.isArray(nomorKursiRaw)) {
    return nomorKursiRaw.map((s) => String(s).trim().toUpperCase()).filter(Boolean);
  }
  if (typeof nomorKursiRaw === 'string') {
    return nomorKursiRaw
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
  }
  return [];
}

function generateBookingCode(dateStr) {
  const compactDate = String(dateStr).replace(/-/g, '').slice(2, 8);
  const rand = Math.random().toString(36).substring(2, 5).toUpperCase();
  const num = String(Math.floor(100 + Math.random() * 900));
  return `FP-${compactDate}-${num}${rand}`;
}

function getIndonesianDayName(dateStr) {
  const date = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  return HARI_ID[date.getDay()];
}

function buildDailySlots(openStr = '10:00', closeStr = '03:00') {
  const start = toOperationalMinutes(openStr) ?? 600;
  let end = toOperationalMinutes(closeStr) ?? 1620;
  if (end <= start) end += 1440;
  const slots = [];
  for (let t = start; t < end; t += 30) {
    slots.push({
      slot_time: formatClock(t),
      op_minutes: t,
    });
  }
  return slots;
}

function calculateBookingTotal(category, jumlahKursi, durasiMenit) {
  const hargaPerKursi = Number(category.harga_per_kursi || 0);
  const meta = category.metadata || {};
  const hargaPerJam = Number(meta.harga_per_jam || 0);
  const seatCost = hargaPerKursi * jumlahKursi;
  const roomCost = Math.round((hargaPerJam * durasiMenit) / 60);
  return seatCost + roomCost;
}

module.exports = {
  toOperationalMinutes,
  formatClock,
  isMultipleOf30,
  intervalsOverlap,
  parseSeats,
  generateBookingCode,
  getIndonesianDayName,
  buildDailySlots,
  calculateBookingTotal,
};
