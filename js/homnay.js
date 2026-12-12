// Bộ não phần "Hôm nay": tình trạng món đồ, ghi lại đồ đã mặc, thời tiết hôm nay, thống kê tủ đồ.
import { SLOT_OF, MAX_ACC, emptyParts, partIds } from './phoi.js';
import { isoDate } from './vali.js';

// ---------- Tình trạng món đồ ----------
export const STATUS = [
  { id: 'giat', name: 'Đang giặt' },
  { id: 'sua', name: 'Đang sửa' },
  { id: 'muon', name: 'Cho mượn' },
];
export const statusName = (id) => (STATUS.find((s) => s.id === id) || {}).name || '';
/** Món dùng được ngay hôm nay: không đang giặt, sửa hay cho mượn. */
export const readyNow = (it) => !it.status;
/** Món mang theo chuyến đi được: đồ đang giặt thường kịp khô trước ngày đi, đồ đang sửa hoặc cho mượn thì không. */
export const readyForTrip = (it) => it.status !== 'sua' && it.status !== 'muon';

// ---------- Chọn món vào một bộ ----------
/** Thêm hoặc bỏ một món khỏi bộ. Trả về câu báo lỗi nếu không thêm được. */
export function pickInto(p, it) {
  const slot = SLOT_OF[it.cat];
  if (!slot) return '';
  if (slot === 'acc') {
    const i = p.acc.indexOf(it.id);
    if (i >= 0) p.acc.splice(i, 1);
    else if (p.acc.length >= MAX_ACC) return `Mỗi bộ tối đa ${MAX_ACC} phụ kiện`;
    else p.acc.push(it.id);
    return '';
  }
  p[slot] = p[slot] === it.id ? null : it.id;
  if (slot === 'dress' && p.dress) { p.top = null; p.bottom = null; }
  if ((slot === 'top' || slot === 'bottom') && p[slot]) p.dress = null;
  return '';
}
/** Chỉ thêm (không bỏ) một món vào bộ, dùng cho nút "Mặc hôm nay" trên từng món. */
export function addInto(p, it) {
  const slot = SLOT_OF[it.cat];
  if (slot === 'acc') { if (p.acc.includes(it.id)) return; if (p.acc.length >= MAX_ACC) p.acc.shift(); p.acc.push(it.id); return; }
  if (p[slot] === it.id) return;
  pickInto(p, it);
}
export const cloneParts = (p) => ({ ...emptyParts(), ...(p || {}), acc: [...((p && p.acc) || [])] });

// ---------- Ngày tháng ----------
export const todayIso = () => isoDate(new Date());
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const daysFrom = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
/** Dịp mặc định theo thứ trong tuần: ngày thường đi làm, cuối tuần dạo phố. */
export function defaultOcc(iso) {
  const wd = parse(iso).getDay();
  return wd === 0 || wd === 6 ? 'daopho' : 'dilam';
}

// ---------- Lịch sử mặc đồ ----------
/** Từ danh sách các ngày đã ghi, tính mỗi món đã mặc bao nhiêu lần và lần cuối khi nào. */
export function wearIndex(wears) {
  const idx = new Map();
  for (const w of wears) {
    for (const id of partIds(w.parts || {})) {
      const r = idx.get(id) || { count: 0, last: '' };
      r.count++;
      if (w.date > r.last) r.last = w.date;
      idx.set(id, r);
    }
  }
  return idx;
}
/** Ưu tiên món lâu chưa mặc, tránh món vừa mặc mấy hôm trước. */
export function recencyBonus(idx, today) {
  return (it) => {
    const r = idx.get(it.id);
    if (!r) return 0.4;
    const d = daysFrom(r.last, today);
    if (d <= 2) return -3;
    if (d <= 6) return -1.2;
    if (d >= 21) return 0.6;
    return 0;
  };
}

// ---------- Thời tiết hôm nay ----------
export const HANOI = { name: 'Hà Nội', sub: 'Việt Nam', lat: 21.0285, lon: 105.8542 };
export async function fetchToday(place) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max&current=temperature_2m&timezone=auto&forecast_days=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Không lấy được thời tiết.');
  const data = await res.json();
  const d = data.daily || {};
  if (!d.time || !d.time.length) throw new Error('Không lấy được thời tiết.');
  return {
    tmax: d.temperature_2m_max[0], tmin: d.temperature_2m_min[0], code: d.weather_code[0],
    rain: d.precipitation_probability_max?.[0] ?? null, now: data.current?.temperature_2m ?? null,
  };
}

// ---------- Thống kê tủ đồ ----------
const LONG_IDLE = 90; // số ngày coi là "lâu chưa mặc"

export function computeStats(items, wears, today) {
  const idx = wearIndex(wears);
  const dates = wears.map((w) => w.date).sort();
  const start = dates[0] || '';
  const span = start ? daysFrom(start, today) + 1 : 0; // số ngày từ lần ghi đầu tiên
  const last30 = wears.filter((w) => daysFrom(w.date, today) < 30 && daysFrom(w.date, today) >= 0).length;

  const most = items
    .map((it) => ({ it, ...(idx.get(it.id) || { count: 0, last: '' }) }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, 5);

  // Món bỏ quên: tính từ lần mặc cuối, hoặc từ ngày bắt đầu ghi (hay ngày thêm món, lấy ngày muộn hơn)
  const idle = [];
  if (start) {
    for (const it of items) {
      if (it.cat === 'doboi' || it.cat === 'dongu') continue; // đồ theo mùa, đồ ngủ không tính
      const r = idx.get(it.id);
      const added = isoDate(new Date(it.createdAt || Date.now()));
      const from = r ? r.last : (added > start ? added : start);
      const d = daysFrom(from, today);
      idle.push({ it, days: d, never: !r });
    }
  }
  const forgotten = idle.filter((r) => r.days >= LONG_IDLE).sort((a, b) => b.days - a.days);
  const neverYet = span >= 30 ? idle.filter((r) => r.never && r.days >= 30 && r.days < LONG_IDLE).sort((a, b) => b.days - a.days) : [];

  const byCat = {};
  const byColor = {};
  const byStatus = {};
  for (const it of items) {
    byCat[it.cat] = (byCat[it.cat] || 0) + 1;
    for (const c of it.colors || []) byColor[c] = (byColor[c] || 0) + 1;
    if (it.status) byStatus[it.status] = (byStatus[it.status] || 0) + 1;
  }
  const neverCount = items.filter((it) => !idx.has(it.id) && it.cat !== 'dongu' && it.cat !== 'doboi').length;

  // Lời khuyên ngắn về cơ cấu tủ đồ
  const tips = [];
  const n = (cat) => byCat[cat] || 0;
  const tops = n('ao'), bottoms = n('quan') + n('chanvay');
  if (tops >= 4 && bottoms && tops >= bottoms * 3) tips.push(`Bạn có ${tops} áo nhưng chỉ ${bottoms} quần, chân váy. Thêm 1–2 quần hoặc chân váy màu trung tính (đen, kem, xanh navy) sẽ phối được nhiều bộ hơn hẳn.`);
  if (bottoms >= 4 && tops && bottoms >= tops * 2) tips.push(`Bạn có ${bottoms} quần, chân váy nhưng chỉ ${tops} áo. Thêm áo sẽ ra nhiều bộ mới nhất.`);
  if (items.length >= 10 && n('giay') === 1) tips.push('Tủ đồ mới có 1 đôi giày. Thêm một đôi màu trung tính giúp đổi phong cách dễ hơn.');
  const bright = Object.entries(byColor).filter(([c]) => !['trang', 'kem', 'den', 'xam', 'nau', 'navy', 'anhkim', 'hoatiet'].includes(c));
  const neutral = Object.entries(byColor).filter(([c]) => ['trang', 'kem', 'den', 'xam', 'nau', 'navy'].includes(c)).reduce((a, [, v]) => a + v, 0);
  if (items.length >= 10 && neutral < items.length * 0.3 && bright.length >= 3) tips.push('Tủ đồ nhiều màu nổi, ít màu trung tính. Món trắng, đen, kem dễ đi với mọi màu, nên có thêm vài món.');

  return { idx, span, start, days: wears.length, last30, most, forgotten, neverYet, byCat, byColor, byStatus, neverCount, tips };
}
