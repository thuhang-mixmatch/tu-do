// Bộ não phần phối đồ: xếp ảnh thành bảng phối, chấm điểm, gợi ý nhanh không cần mạng.

// Mỗi loại đồ nằm ở vị trí nào trong một bộ
export const SLOT_OF = {
  ao: 'top', quan: 'bottom', chanvay: 'bottom', dam: 'dress', doboi: 'dress', dongu: 'dress',
  khoac: 'outer', giay: 'shoes', tui: 'bag', phukien: 'acc',
};
export const SLOTS = [
  { id: 'top', name: 'Áo' },
  { id: 'bottom', name: 'Quần, váy' },
  { id: 'dress', name: 'Đầm, đồ liền' },
  { id: 'outer', name: 'Áo khoác' },
  { id: 'shoes', name: 'Giày dép' },
  { id: 'bag', name: 'Túi' },
  { id: 'acc', name: 'Phụ kiện' },
];
export const MAX_ACC = 3;

export function emptyParts() {
  return { top: null, bottom: null, dress: null, outer: null, shoes: null, bag: null, acc: [] };
}
export function partIds(p) {
  return [p.outer, p.top, p.bottom, p.dress, p.shoes, p.bag, ...(p.acc || [])].filter(Boolean);
}
export function isComplete(p) {
  return !!(p.dress || (p.top && p.bottom));
}

// ---------- Xếp ảnh thành bảng phối (đơn vị: % khung) ----------
export function layout(p) {
  const B = {};
  const out = !!p.outer;
  const mx = out ? 30 : 16;
  const mw = out ? 44 : 50;
  if (p.dress) B.dress = { x: mx, y: 4, w: mw, h: 72, z: 3 };
  else {
    if (p.top && p.bottom) {
      B.top = { x: mx, y: 3, w: mw, h: 40, z: 3 };
      B.bottom = { x: mx + 3, y: 40, w: mw - 6, h: 50, z: 2 };
    } else if (p.top) B.top = { x: mx, y: 8, w: mw, h: 55, z: 3 };
    else if (p.bottom) B.bottom = { x: mx + 3, y: 8, w: mw - 6, h: 70, z: 2 };
  }
  if (out) B.outer = { x: 2, y: 6, w: 38, h: 52, z: 1 };
  if (p.bag) B.bag = { x: 72, y: 44, w: 26, h: 28, z: 4 };
  if (p.shoes) B.shoes = { x: p.bag ? 66 : 64, y: 76, w: 32, h: 21, z: 4 };
  (p.acc || []).slice(0, MAX_ACC).forEach((id, i) => {
    B['acc' + i] = { x: 76, y: 3 + i * 13.5, w: 21, h: 12.5, z: 5 };
  });
  return B;
}

/** Vẽ bảng phối. getItem(id) trả về món đồ, getUrl(item) trả về đường dẫn ảnh. */
export function collageHtml(p, getItem, getUrl, extraClass = '') {
  const B = layout(p);
  const slots = { top: p.top, bottom: p.bottom, dress: p.dress, outer: p.outer, shoes: p.shoes, bag: p.bag };
  (p.acc || []).forEach((id, i) => (slots['acc' + i] = id));
  let html = '';
  for (const [k, box] of Object.entries(B)) {
    const it = slots[k] && getItem(slots[k]);
    if (!it) continue;
    const raw = !(it.useCutout && it.cutout);
    html += `<img src="${getUrl(it)}" alt="" class="${raw ? 'raw' : ''}" style="left:${box.x}%;top:${box.y}%;width:${box.w}%;height:${box.h}%;z-index:${box.z}">`;
  }
  return `<div class="collage ${extraClass}">${html || '<span class="collage-empty">Chọn món ở bên dưới</span>'}</div>`;
}

// ---------- Chấm điểm và gợi ý nhanh ----------
const NEUTRAL = new Set(['trang', 'kem', 'den', 'xam', 'nau', 'navy', 'anhkim']);

export function colorScore(items) {
  const bright = new Set();
  let pattern = 0;
  for (const it of items) {
    for (const c of it.colors || []) {
      if (c === 'hoatiet') pattern++;
      else if (!NEUTRAL.has(c)) bright.add(c);
    }
  }
  let s = 0;
  if (bright.size <= 1) s += 2;
  else if (bright.size === 2) s += 0.5;
  else s -= 1.5 * (bright.size - 2);
  if (pattern > 1) s -= 2.5;
  return s;
}

/** Món này hợp với dịp và thời tiết tới đâu. Món chưa gắn dịp hay thời tiết thì coi là trung lập. */
export function fitScore(it, occ, weather) {
  if (it.cat === 'dongu' && occ && occ !== 'onha') return -99;
  if (it.cat === 'doboi' && occ && occ !== 'dibien') return -99;
  let s = 0;
  if (occ) {
    if ((it.occ || []).includes(occ)) s += 3;
    else if ((it.occ || []).length) s -= 2;
  }
  if (weather) {
    if ((it.weather || []).includes(weather)) s += 1.5;
    else if ((it.weather || []).length) s -= 3;
  }
  return s;
}

function pick(pool, score) {
  let best = null, bestS = -Infinity;
  for (const it of pool) {
    const s = score(it);
    if (s > bestS) { bestS = s; best = it; }
  }
  return best;
}

/**
 * Gợi ý nhanh, chạy ngay trong máy.
 * items: danh sách món. opts: { occ, weather, count, avoid: [chuỗi khóa bộ đã gợi ý] }
 * Trả về [{ parts, reason, key }]
 */
export function suggestRules(items, { occ = '', weather = '', count = 3, avoid = [], preferColors = new Set(), avoidColors = new Set(), bonus = null } = {}) {
  const ok = (it) => fitScore(it, occ, weather) > -2 && !(it.colors || []).some((c) => avoidColors.has(c));
  const likes = (it) => ((it.colors || []).some((c) => preferColors.has(c)) ? 1.5 : 0);
  const pools = {};
  for (const s of SLOTS) pools[s.id] = [];
  for (const it of items) {
    const slot = SLOT_OF[it.cat];
    if (slot && ok(it)) pools[slot].push(it);
  }
  const fs = (it) => fitScore(it, occ, weather) + likes(it) + (bonus ? bonus(it) : 0);

  // Phần chính: đầm, hoặc áo + quần/váy
  const bases = [];
  for (const d of pools.dress) bases.push({ dress: d });
  for (const t of pools.top) for (const b of pools.bottom) bases.push({ top: t, bottom: b });
  if (!bases.length) return [];

  const needOuter = weather === 'lanh';
  const maybeOuter = weather === 'mat' || occ === 'trangtrong';
  const results = [];
  for (const base of bases) {
    const main = Object.values(base);
    let score = main.reduce((a, it) => a + fs(it), 0) / main.length + colorScore(main);
    const parts = { top: base.top?.id || null, bottom: base.bottom?.id || null, dress: base.dress?.id || null, outer: null, shoes: null, bag: null, acc: [] };
    const chosen = [...main];
    const add = (slot, bonus = 0) => {
      const it = pick(pools[slot], (x) => fs(x) + colorScore([...chosen, x]) + Math.random() * 0.6);
      if (it) { parts[slot] = it.id; chosen.push(it); score += 0.4 + bonus; }
      return it;
    };
    add('shoes', 0.6);
    add('bag');
    if (needOuter || (maybeOuter && pools.outer.length && Math.random() < 0.6)) add('outer', needOuter ? 1 : 0);
    score += Math.random() * 1.2; // để mỗi lần bấm ra gợi ý hơi khác nhau
    results.push({ parts, score, main });
  }
  results.sort((a, b) => b.score - a.score);

  // Chọn các bộ khác nhau, hạn chế lặp lại cùng một món chính
  const used = new Map();
  const picked = [];
  const avoidSet = new Set(avoid);
  for (const r of results) {
    const key = partIds(r.parts).sort().join('|');
    if (avoidSet.has(key)) continue;
    const repeat = r.main.reduce((a, it) => a + (used.get(it.id) || 0), 0);
    r.adj = r.score - repeat * 2.5;
  }
  const cands = results.filter((r) => r.adj !== undefined);
  while (picked.length < count && cands.length) {
    cands.forEach((r) => (r.adj = r.score - r.main.reduce((a, it) => a + (used.get(it.id) || 0), 0) * 2.5));
    cands.sort((a, b) => b.adj - a.adj);
    const r = cands.shift();
    r.main.forEach((it) => used.set(it.id, (used.get(it.id) || 0) + 1));
    picked.push({ parts: r.parts, key: partIds(r.parts).sort().join('|'), reason: reasonText(r, occ, weather) });
  }
  return picked;
}

function reasonText(r, occ, weather) {
  const bits = [];
  const fitOcc = occ && r.main.every((it) => (it.occ || []).includes(occ));
  if (fitOcc) bits.push('các món chính đều hợp dịp này');
  const fitW = weather && r.main.every((it) => (it.weather || []).includes(weather));
  if (fitW) bits.push('hợp thời tiết');
  const cs = colorScore(r.main);
  if (cs >= 2) bits.push('màu hài hòa, dễ phối');
  if (!bits.length) bits.push('phối từ những món sẵn có trong tủ');
  const t = bits.join(', ');
  return t.charAt(0).toUpperCase() + t.slice(1) + '.';
}

// ---------- Đọc hiểu mô tả của người dùng (dùng cho Gợi ý nhanh, không cần AI) ----------
const OCC_WORDS = [
  ['trangtrong', ['trang trọng', 'dạ tiệc', 'gala', 'hội nghị', 'lễ trao', 'sự kiện lớn']],
  ['tiec', ['tiệc', 'đám cưới', 'ăn cưới', 'sinh nhật', 'party', 'liên hoan', 'sự kiện', 'nhà hàng']],
  ['dilam', ['đi làm', 'công sở', 'văn phòng', 'họp', 'đối tác', 'phỏng vấn', 'thuyết trình', 'công ty', 'khách hàng']],
  ['dibien', ['biển', 'bãi tắm', 'hồ bơi', 'bể bơi', 'đảo']],
  ['vandong', ['leo núi', 'gym', 'chạy bộ', 'tập thể dục', 'trekking', 'dã ngoại', 'cắm trại', 'đạp xe', 'yoga']],
  ['onha', ['ở nhà', 'đi ngủ', 'mặc nhà']],
  ['daopho', ['cà phê', 'cafe', 'coffee', 'dạo phố', 'đi chơi', 'mua sắm', 'shopping', 'hẹn hò', 'xem phim', 'đi dạo', 'chụp ảnh', 'du lịch']],
];
const WEATHER_WORDS = [
  ['mat', ['se lạnh', 'trời mát', 'mát mẻ', 'mùa thu', 'mùa xuân', 'gió nhẹ']],
  ['lanh', ['lạnh', 'rét', 'mùa đông', 'tuyết', 'dưới 15 độ']],
  ['nong', ['nóng', 'nắng', 'mùa hè', 'oi bức', 'trên 30 độ']],
];
const COLOR_WORDS = [
  ['trang', ['trắng']], ['kem', ['màu kem', 'tông kem', 'áo kem', 'váy kem', 'kem sữa', 'màu be', 'tông be', 'be nhạt', 'nude']], ['den', ['đen']], ['xam', ['xám', 'màu ghi']],
  ['nau', ['nâu']], ['do', ['đỏ']], ['hong', ['hồng']], ['cam', ['cam']], ['vang', ['vàng']],
  ['xanhla', ['xanh lá', 'xanh rêu', 'xanh lục']], ['navy', ['navy', 'xanh than', 'xanh đen']],
  ['xanhduong', ['xanh dương', 'xanh da trời', 'xanh biển', 'xanh nước biển', 'xanh denim']],
  ['tim', ['tím']], ['hoatiet', ['họa tiết', 'hoạ tiết', 'hoa nhí', 'kẻ sọc']], ['anhkim', ['ánh kim', 'kim tuyến', 'lấp lánh']],
];
const NEG = /(không|ko|tránh|hạn chế|ghét|đừng|chẳng|bỏ)\s+(mặc\s+|dùng\s+|thích\s+|chọn\s+)?(đồ\s+|màu\s+|tông\s+)?$/;

/** Đọc mô tả, trả về dịp, thời tiết, màu muốn có và màu muốn tránh. */
export function parseContext(text) {
  const t = ' ' + String(text || '').toLowerCase().normalize('NFC').replace(/\s+/g, ' ') + ' ';
  const has = (w) => t.includes(w);
  const out = { occ: '', weather: '', prefer: new Set(), avoid: new Set() };
  for (const [id, words] of OCC_WORDS) if (!out.occ && words.some(has)) out.occ = id;
  for (const [id, words] of WEATHER_WORDS) if (!out.weather && words.some(has)) out.weather = id;
  for (const [id, words] of COLOR_WORDS) {
    for (const w of words) {
      let i = t.indexOf(w);
      while (i >= 0) {
        // Bỏ qua "hồng" trong "không", "cam" trong "cảm"... bằng cách bắt buộc trước chữ màu là khoảng trắng
        if (/\s/.test(t[i - 1] || ' ')) {
          const before = t.slice(Math.max(0, i - 30), i);
          (NEG.test(before) ? out.avoid : out.prefer).add(id);
        }
        i = t.indexOf(w, i + w.length);
      }
    }
  }
  for (const id of out.avoid) out.prefer.delete(id);
  return out;
}

/** Kiểm tra và sửa một bộ do AI trả về cho đúng với tủ đồ. */
export function cleanParts(raw, byId) {
  const p = emptyParts();
  if (!raw || typeof raw !== 'object') return p;
  const take = (slot, id) => {
    const it = id && byId.get(String(id));
    return it && SLOT_OF[it.cat] === slot ? it.id : null;
  };
  for (const s of ['top', 'bottom', 'dress', 'outer', 'shoes', 'bag']) p[s] = take(s, raw[s]);
  p.acc = (Array.isArray(raw.acc) ? raw.acc : []).map((id) => take('acc', id)).filter(Boolean).slice(0, MAX_ACC);
  if (p.dress) { p.top = null; p.bottom = null; }
  return p;
}
