// Bộ não phần xếp vali: thời tiết, lịch từng ngày, chọn ít món mà phối được nhiều bộ.
import { SLOT_OF, fitScore, colorScore, partIds, emptyParts } from './phoi.js';

export const TRIP_OCC = ['daopho', 'dilam', 'tiec', 'trangtrong', 'dibien', 'vandong'];
// Mỗi món chính được mặc tối đa bao nhiêu lần trong một chuyến
export const LIMITS = { top: 2, bottom: 3, dress: 2 };

// ---------- Ngày tháng ----------
const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export function daysBetween(start, end, max = 30) {
  const out = [];
  const d = parse(start), e = parse(end);
  while (d <= e && out.length < max) { out.push(isoDate(d)); d.setDate(d.getDate() + 1); }
  return out;
}
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export function dayLabel(s) {
  const d = parse(s);
  return `${WD[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}
export function shiftYear(s, k) {
  const d = parse(s);
  d.setFullYear(d.getFullYear() + k);
  return isoDate(d);
}

// ---------- Thời tiết (Open-Meteo, miễn phí, không cần tài khoản) ----------
export function tempToWeather(tmax) {
  if (tmax == null) return 'mat';
  return tmax >= 29 ? 'nong' : tmax >= 20 ? 'mat' : 'lanh';
}
export function wmoText(c) {
  if (c == null) return '';
  if (c === 0) return 'Trời quang';
  if (c <= 2) return 'Ít mây';
  if (c === 3) return 'Nhiều mây';
  if (c <= 48) return 'Sương mù';
  if (c <= 57) return 'Mưa phùn';
  if (c <= 67) return 'Mưa';
  if (c <= 77) return 'Tuyết';
  if (c <= 82) return 'Mưa rào';
  if (c <= 86) return 'Mưa tuyết';
  return 'Dông';
}

export async function searchPlace(q) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q.trim())}&count=6&language=vi&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Không tìm được địa điểm lúc này.');
  const data = await res.json();
  return (data.results || []).map((r) => ({
    name: r.name, sub: [r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude,
  }));
}

/** Lấy thời tiết từng ngày. Ngày nào quá xa để dự báo thì lấy số liệu cùng ngày năm ngoái để ước tính. */
export async function fetchWeather(lat, lon, dates) {
  const today = new Date();
  const horizon = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 15);
  const near = dates.filter((d) => parse(d) <= horizon && parse(d) >= new Date(today.getFullYear(), today.getMonth(), today.getDate() - 60));
  const far = dates.filter((d) => !near.includes(d));
  const out = {};
  const daily = 'temperature_2m_max,temperature_2m_min,weather_code';
  if (near.length) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=${daily},precipitation_probability_max&timezone=auto&start_date=${near[0]}&end_date=${near[near.length - 1]}`;
    const d = (await (await fetch(url)).json()).daily || {};
    (d.time || []).forEach((t, i) => {
      out[t] = { tmax: d.temperature_2m_max[i], tmin: d.temperature_2m_min[i], code: d.weather_code[i], rain: d.precipitation_probability_max?.[i] ?? null, est: false };
    });
  }
  if (far.length) {
    // Lùi về năm gần nhất đã có số liệu
    let k = -1;
    while (parse(shiftYear(far[far.length - 1], k)) > new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7)) k--;
    const s = shiftYear(far[0], k), e = shiftYear(far[far.length - 1], k);
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&daily=${daily},precipitation_sum&timezone=auto&start_date=${s}&end_date=${e}`;
    const d = (await (await fetch(url)).json()).daily || {};
    (d.time || []).forEach((t, i) => {
      const real = shiftYear(t, -k);
      if (!far.includes(real)) return;
      const mm = d.precipitation_sum?.[i];
      out[real] = { tmax: d.temperature_2m_max[i], tmin: d.temperature_2m_min[i], code: d.weather_code[i], rain: mm == null ? null : mm >= 5 ? 70 : mm >= 1 ? 40 : 10, est: true };
    });
  }
  return out;
}

// ---------- Chọn đồ cho chuyến đi ----------
const key = (p) => partIds(p).sort().join('|');
const mainOf = (p) => [p.top, p.bottom, p.dress].filter(Boolean);

// Món hợp hẳn: đã gắn đúng dịp (hoặc chưa gắn dịp nào), và đúng thời tiết (hoặc chưa gắn)
const strictOk = (it, need) =>
  (!(it.occ || []).length || it.occ.includes(need.occ)) && (!(it.weather || []).length || it.weather.includes(need.weather));

function candidates(items, need) {
  const strict = build(items, need, (it) => strictOk(it, need));
  return strict.length ? strict : build(items, need, (it) => fitScore(it, need.occ, need.weather) > -2);
}
function build(items, need, ok) {
  const pool = { top: [], bottom: [], dress: [] };
  for (const it of items) {
    if (it.cat === 'doboi' || it.cat === 'dongu') continue;
    const s = SLOT_OF[it.cat];
    if (pool[s] && ok(it)) pool[s].push(it);
  }
  const out = [];
  const add = (arr) => {
    const fit = arr.reduce((a, it) => a + fitScore(it, need.occ, need.weather), 0) / arr.length;
    out.push({ main: arr, score: fit + colorScore(arr) });
  };
  pool.dress.forEach((d) => add([d]));
  pool.top.forEach((t) => pool.bottom.forEach((b) => add([t, b])));
  return out;
}
const toParts = (main) => {
  const p = emptyParts();
  for (const it of main) p[SLOT_OF[it.cat]] = it.id;
  return p;
};

/**
 * needs: [{ date, occ, weather }] — mỗi dịp trong mỗi ngày là một bộ cần mặc.
 * opts: { sleep: bool, coolEvening: bool }
 * Trả về { assign: [{ date, occ, weather, parts|null }], extras: [id], warnings: [chuỗi] }
 */
export function planTrip(items, needs, opts = {}) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const cands = needs.map((n) => candidates(items, n));
  const order = needs.map((_, i) => i).sort((a, b) => cands[a].length - cands[b].length || needs[a].date.localeCompare(needs[b].date));
  const owned = new Set();
  const uses = new Map();
  const usedKeys = new Map();
  const result = needs.map((n) => ({ ...n, parts: null }));
  const warnings = [];

  for (const i of order) {
    let best = null, bestCost = Infinity;
    for (const c of cands[i]) {
      if (c.main.some((it) => (uses.get(it.id) || 0) >= LIMITS[SLOT_OF[it.cat]])) continue;
      const fresh = c.main.filter((it) => !owned.has(it.id)).length;
      const k = c.main.map((x) => x.id).sort().join('|');
      const cost = fresh * 10 - c.score + (usedKeys.get(k) || 0) * 8; // tránh mặc y hệt một bộ hai lần
      if (cost < bestCost) { bestCost = cost; best = c; }
    }
    if (!best) continue;
    best.main.forEach((it) => { owned.add(it.id); uses.set(it.id, (uses.get(it.id) || 0) + 1); });
    const k = best.main.map((x) => x.id).sort().join('|');
    usedKeys.set(k, (usedKeys.get(k) || 0) + 1);
    result[i].parts = toParts(best.main);
  }
  addAccessories(items, result, owned);

  // Đồ bơi, đồ ngủ, áo khoác dự phòng
  const extras = [];
  const pickExtra = (cat, need) => {
    const list = items.filter((it) => it.cat === cat).sort((a, b) => fitScore(b, need.occ, need.weather) - fitScore(a, need.occ, need.weather));
    return list[0] || null;
  };
  if (needs.some((n) => n.occ === 'dibien')) {
    const s = pickExtra('doboi', { occ: 'dibien', weather: 'nong' });
    if (s) extras.push(s.id); else warnings.push('Có ngày đi biển nhưng tủ đồ chưa có đồ bơi.');
  }
  if (opts.sleep) {
    const s = pickExtra('dongu', { occ: 'onha', weather: needs[0]?.weather });
    if (s) extras.push(s.id); else warnings.push('Tủ đồ chưa có đồ ngủ. Bạn nhớ tự mang theo nhé.');
  }
  const hasOuter = result.some((r) => r.parts?.outer);
  if (opts.coolEvening && !hasOuter) {
    const o = pickExtra('khoac', { occ: '', weather: 'mat' });
    if (o) extras.push(o.id); else warnings.push('Buổi tối trời se lạnh nhưng tủ đồ chưa có áo khoác.');
  }

  result.forEach((r) => {
    if (!r.parts) warnings.push(`Chưa có bộ hợp cho ${labelOf(r)}. Tủ đồ cần thêm đầm, hoặc áo và quần/váy hợp dịp này.`);
  });
  return { assign: result, extras, warnings };
}
let labelOf = (r) => r.date;
export function setNeedLabel(fn) { labelOf = fn; }

/** Thêm giày, túi, áo khoác cho từng bộ, ưu tiên dùng lại món đã có trong vali. */
function addAccessories(items, result, owned) {
  const pool = (slot) => items.filter((it) => SLOT_OF[it.cat] === slot);
  const shoes = pool('shoes'), bags = pool('bag'), outers = pool('outer');
  const choose = (list, r, newCost) => {
    let best = null, bc = Infinity;
    const main = mainOf(r.parts).map((id) => items.find((x) => x.id === id)).filter(Boolean);
    for (const it of list) {
      const f = fitScore(it, r.occ, r.weather);
      if (f <= -2) continue;
      const cost = (owned.has(it.id) ? 0 : newCost) - f - colorScore([...main, it]);
      if (cost < bc) { bc = cost; best = it; }
    }
    return best;
  };
  for (const r of result) {
    if (!r.parts) continue;
    const s = choose(shoes, r, 6); if (s) { r.parts.shoes = s.id; owned.add(s.id); }
    const b = choose(bags, r, 8); if (b) { r.parts.bag = b.id; owned.add(b.id); }
    if (r.weather === 'lanh') { const o = choose(outers, r, 8); if (o) { r.parts.outer = o.id; owned.add(o.id); } }
  }
}

/** Đổi một bộ trong lịch sang phương án khác, giữ nguyên các bộ còn lại. */
export function alternative(items, plan, index) {
  const r = plan.assign[index];
  const others = plan.assign.filter((_, i) => i !== index && plan.assign[i].parts);
  const owned = new Set([...others.flatMap((o) => partIds(o.parts)), ...plan.extras]);
  const uses = new Map();
  others.forEach((o) => mainOf(o.parts).forEach((id) => uses.set(id, (uses.get(id) || 0) + 1)));
  const cur = r.parts ? key({ ...emptyParts(), top: r.parts.top, bottom: r.parts.bottom, dress: r.parts.dress }) : '';
  r.tried = r.tried || [];
  if (cur && !r.tried.includes(cur)) r.tried.push(cur);
  const list = candidates(items, r)
    .filter((c) => !c.main.some((it) => (uses.get(it.id) || 0) >= LIMITS[SLOT_OF[it.cat]]))
    .map((c) => ({ c, k: c.main.map((x) => x.id).sort().join('|'), cost: c.main.filter((it) => !owned.has(it.id)).length * 10 - c.score }))
    .sort((a, b) => a.cost - b.cost);
  let next = list.find((x) => !r.tried.includes(x.k));
  if (!next) { r.tried = cur ? [cur] : []; next = list.find((x) => x.k !== cur); }
  if (!next) return false;
  r.tried.push(next.k);
  r.parts = toParts(next.c.main);
  next.c.main.forEach((it) => owned.add(it.id));
  addAccessories(items, [r], owned);
  return true;
}

export function packedItems(plan) {
  const ids = new Set(plan.extras || []);
  (plan.assign || []).forEach((r) => r.parts && partIds(r.parts).forEach((id) => ids.add(id)));
  (plan.added || []).forEach((id) => ids.add(id));
  return [...ids];
}

// ---------- Đồ dùng cá nhân ----------
// Danh sách đồ dùng gốc. Thu Hằng tự sửa được trong "Đồ dùng của tôi" (lưu ở setting essTemplate).
// "Đồ lót" và "Tất" được app tự ghi số lượng theo số ngày.
export const BASE_ESSENTIALS = [
  { group: 'Giấy tờ', names: ['Căn cước / hộ chiếu', 'Ví, thẻ, tiền mặt', 'Vé, xác nhận đặt phòng'] },
  { group: 'Điện tử', names: ['Điện thoại', 'Sạc điện thoại', 'Sạc dự phòng', 'Tai nghe'] },
  { group: 'Vệ sinh cá nhân', names: ['Bàn chải, kem đánh răng', 'Sữa rửa mặt', 'Kem dưỡng', 'Kem chống nắng', 'Đồ trang điểm', 'Dầu gội, sữa tắm cỡ nhỏ'] },
  { group: 'Đồ lót', names: ['Đồ lót', 'Tất'] },
  { group: 'Khác', names: ['Thuốc cá nhân', 'Kính râm', 'Túi đựng đồ bẩn'] },
];

export function defaultEssentials(nDays, rainy, beach, template = BASE_ESSENTIALS) {
  const nights = Math.max(1, nDays - 1);
  const qty = (name) => (name === 'Đồ lót' ? `Đồ lót (${nDays + 1} bộ)` : name === 'Tất' ? `Tất (${nDays} đôi)` : name);
  const list = template.map((g) => ({ group: g.group, names: g.names.map(qty) }));
  // Món theo chuyến: chỉ thêm khi danh sách chưa có
  const extras = [];
  if (rainy) extras.push('Ô hoặc áo mưa');
  if (beach) extras.push('Khăn đi biển');
  if (nights >= 4) extras.push('Bột giặt gói nhỏ');
  const low = (x) => x.trim().toLowerCase();
  const have = new Set(list.flatMap((g) => g.names.map(low)));
  const add = extras.filter((x) => !have.has(low(x)));
  if (add.length) {
    let g = list.find((x) => x.group === 'Khác');
    if (!g) list.push((g = { group: 'Khác', names: [] }));
    g.names.push(...add);
  }
  let n = 0;
  return list.flatMap(({ group, names }) => names.map((name) => ({ id: 'e' + n++, group, name })));
}
