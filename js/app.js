import { db } from './db.js';
import { removeBackground } from './bg.js';
import { SLOT_OF, SLOTS, MAX_ACC, emptyParts, partIds, isComplete, collageHtml, suggestRules, cleanParts, parseContext } from './phoi.js';
import { getKey, connectKey, forgetKey, askJson } from './ai.js';
import { tryItems, makeItemsImage, buildPrompt } from './thudo.js';
import {
  TRIP_OCC, daysBetween, dayLabel, isoDate, tempToWeather, wmoText, searchPlace, fetchWeather,
  planTrip, setNeedLabel, alternative, packedItems, defaultEssentials, BASE_ESSENTIALS,
} from './vali.js';

// ================== Danh mục ==================
export const CATS = [
  { id: 'ao', name: 'Áo' },
  { id: 'quan', name: 'Quần' },
  { id: 'chanvay', name: 'Chân váy' },
  { id: 'dam', name: 'Đầm' },
  { id: 'khoac', name: 'Áo khoác' },
  { id: 'doboi', name: 'Đồ bơi' },
  { id: 'dongu', name: 'Đồ ngủ, mặc nhà' },
  { id: 'giay', name: 'Giày dép' },
  { id: 'tui', name: 'Túi' },
  { id: 'phukien', name: 'Phụ kiện' },
];
export const COLORS = [
  { id: 'trang', name: 'Trắng', css: '#FFFFFF' },
  { id: 'kem', name: 'Kem, be', css: '#E8D9BF' },
  { id: 'den', name: 'Đen', css: '#1E1E1E' },
  { id: 'xam', name: 'Xám', css: '#9A9A9A' },
  { id: 'nau', name: 'Nâu', css: '#7A4E2D' },
  { id: 'do', name: 'Đỏ', css: '#C62828' },
  { id: 'hong', name: 'Hồng', css: '#F2A2B8' },
  { id: 'cam', name: 'Cam', css: '#EF7C2E' },
  { id: 'vang', name: 'Vàng', css: '#F2C94C' },
  { id: 'xanhla', name: 'Xanh lá', css: '#4F8A4B' },
  { id: 'xanhduong', name: 'Xanh dương', css: '#5B9BD5' },
  { id: 'navy', name: 'Xanh navy', css: '#1F2F5C' },
  { id: 'tim', name: 'Tím', css: '#8E6BBF' },
  { id: 'hoatiet', name: 'Họa tiết', css: 'repeating-linear-gradient(45deg,#E8D9BF 0 5px,#A85C42 5px 9px)' },
  { id: 'anhkim', name: 'Ánh kim', css: 'linear-gradient(135deg,#F5E6B8,#C9A44C 50%,#F5E6B8)' },
];
export const WEATHER = [
  { id: 'nong', name: 'Trời nóng' },
  { id: 'mat', name: 'Trời mát' },
  { id: 'lanh', name: 'Trời lạnh' },
];
export const OCCASIONS = [
  { id: 'dilam', name: 'Đi làm' },
  { id: 'daopho', name: 'Dạo phố' },
  { id: 'tiec', name: 'Tiệc, sự kiện' },
  { id: 'trangtrong', name: 'Trang trọng' },
  { id: 'dibien', name: 'Đi biển' },
  { id: 'vandong', name: 'Vận động, leo núi' },
  { id: 'onha', name: 'Ở nhà, ngủ' },
];
const nameIn = (arr) => (id) => (arr.find((c) => c.id === id) || {}).name || '';
const catName = nameIn(CATS);
const colorName = nameIn(COLORS);
const weatherName = nameIn(WEATHER);
const occName = nameIn(OCCASIONS);

// ================== Trạng thái ==================
const S = {
  tab: 'closet',
  items: [],
  cat: 'all',
  q: '',
  showFilter: false,
  f: { colors: new Set(), weather: new Set(), occ: new Set() },
  autoBg: true,
  outfits: [],
  ocat: 'all', // lọc bộ phối theo dịp
  trips: [],
  tripId: null, // chuyến đi đang mở
  essT: null, // danh sách đồ dùng của tôi
  essOpen: null, // nhóm đang mở ô thêm đồ trong chuyến đi
  essRemember: true,
};
let NT = null; // chuyến đi đang tạo
const wx = {}; // trạng thái tải thời tiết theo chuyến: 'loading' | 'error'
let E = null; // món đang thêm hoặc sửa
let O = null; // bộ phối đang tạo hoặc sửa
let G = { occ: '', weather: '', note: '', results: [], busy: false, msg: '', avoid: [] }; // phần gợi ý
let T = null; // phần thử lên người
let sheetMode = null; // 'item' | 'outfit' | 'suggest' | 'tryon'
const getItem = (id) => S.items.find((i) => i.id === id);

const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet');
const $picker = document.getElementById('picker');
const $toast = document.getElementById('toast');

// ================== Tiện ích ==================
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();

const urlCache = new Map();
function imgUrl(item) {
  const blob = item.useCutout && item.cutout ? item.cutout : item.original;
  if (!blob) return '';
  const key = item.id + ':' + item.updatedAt + ':' + (item.useCutout ? 1 : 0);
  const old = urlCache.get(item.id);
  if (old && old.key === key) return old.url;
  if (old) URL.revokeObjectURL(old.url);
  const url = URL.createObjectURL(blob);
  urlCache.set(item.id, { key, url });
  return url;
}

let toastTimer;
function toast(msg) {
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($toast.hidden = true), 2600);
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh')); };
    img.src = url;
  });
}
function fit(src, max) {
  const w = src.naturalWidth || src.width;
  const h = src.naturalHeight || src.height;
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c;
}
function toBlob(canvas, type, q) {
  return new Promise((res) => canvas.toBlob(res, type, q));
}
// Cắt bớt phần trong suốt thừa quanh món đồ sau khi xóa phông
function trim(img) {
  const c = fit(img, 1200);
  const ctx = c.getContext('2d');
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 12) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return c; // ảnh trống, giữ nguyên
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

// ================== Lọc ==================
function filterCount() {
  return S.f.colors.size + S.f.weather.size + S.f.occ.size;
}
function matches(item, ignoreCat) {
  if (!ignoreCat && S.cat !== 'all' && item.cat !== S.cat) return false;
  if (S.q) {
    const hay = norm([item.name, item.note, catName(item.cat)].join(' '));
    if (!norm(S.q).split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  const any = (set, arr) => set.size === 0 || (arr || []).some((v) => set.has(v));
  return any(S.f.colors, item.colors) && any(S.f.weather, item.weather) && any(S.f.occ, item.occ);
}

// ================== Vẽ màn hình ==================
const ICON = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  filter: '<svg viewBox="0 0 24 24"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
  hanger: '<svg viewBox="0 0 48 48"><path d="M24 9a4 4 0 0 1 4 4c0 1.8-1.2 2.8-2.4 3.6-1 .6-1.6 1.2-1.6 2.4v1l16.4 10.8c1.8 1.2 1 4.2-1.2 4.2H8.8c-2.2 0-3-3-1.2-4.2L24 20"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>',
};

function render() {
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  if (S.tab === 'closet') renderCloset();
  else if (S.tab === 'outfits') renderOutfits();
  else if (S.tab === 'trips') renderTrips();
  else renderSettings();
}

function renderCloset() {
  const total = S.items.length;
  if (!total) {
    $app.innerHTML = `
      <div class="top"><h1>Tủ đồ</h1></div>
      <div class="empty">
        <div class="art">${ICON.hanger}</div>
        <h2>Tủ đồ đang trống</h2>
        <p>Chụp từng món quần áo, giày, túi bạn có. App sẽ tự xóa phông nền cho ảnh gọn đẹp.</p>
        <button class="btn" data-act="add">${ICON.plus} Thêm món đầu tiên</button>
      </div>`;
    return;
  }

  // Ô tìm kiếm chỉ vẽ một lần, để trên iPhone bàn phím không bị đóng khi đang gõ
  if (!document.getElementById('closet-body')) {
    $app.innerHTML = `
      <div class="top"><h1>Tủ đồ</h1><span class="count" id="closet-count"></span></div>
      <div class="search">
        <input type="search" id="q" placeholder="Tìm: sơ mi, váy hoa…" value="${esc(S.q)}" autocomplete="off" enterkeyhint="search">
        <button class="icon-btn" id="filter-btn" data-act="toggle-filter" aria-label="Lọc"></button>
      </div>
      <div id="closet-banner"></div>
      <div id="closet-body"></div>
      <button class="fab" data-act="add" aria-label="Thêm món">${ICON.plus}</button>`;
    renderBanner();
  }
  renderClosetBody();
}

function renderClosetBody() {
  const body0 = document.getElementById('closet-body');
  if (!body0) return;
  const total = S.items.length;
  const counts = {};
  S.items.filter((i) => matches(i, true)).forEach((i) => (counts[i.cat] = (counts[i.cat] || 0) + 1));
  const allCount = Object.values(counts).reduce((a, b) => a + b, 0);
  const list = S.items.filter((i) => matches(i)).sort((a, b) => b.createdAt - a.createdAt);
  const fc = filterCount();
  document.getElementById('closet-count').textContent = `${total} món`;
  const fb = document.getElementById('filter-btn');
  fb.classList.toggle('active', !!(fc || S.showFilter));
  fb.innerHTML = ICON.filter + (fc ? `<span class="dot">${fc}</span>` : '');
  const qEl = document.getElementById('q');
  if (qEl.value !== S.q) qEl.value = S.q;

  let body = '';
  if (!list.length) {
    body = `<div class="empty"><h2>Không có món nào khớp</h2><p>Thử bỏ bớt điều kiện lọc hoặc từ khóa tìm kiếm.</p><button class="btn ghost" data-act="clear-filter">Bỏ lọc</button></div>`;
  } else if (S.cat === 'all') {
    for (const c of CATS) {
      const group = list.filter((i) => i.cat === c.id);
      if (!group.length) continue;
      body += `<div class="section-title">${c.name} <small>${group.length}</small></div><div class="grid">${group.map(card).join('')}</div>`;
    }
  } else {
    body = `<div class="grid" style="margin-top:4px">${list.map(card).join('')}</div>`;
  }

  body0.innerHTML = `
    ${S.showFilter ? filterPanel() : ''}
    <div class="chips scroll">
      <button class="chip ${S.cat === 'all' ? 'on' : ''}" data-cat="all">Tất cả <small>${allCount}</small></button>
      ${CATS.filter((c) => counts[c.id]).map((c) => `<button class="chip ${S.cat === c.id ? 'on' : ''}" data-cat="${c.id}">${c.name} <small>${counts[c.id]}</small></button>`).join('')}
    </div>
    ${body}`;
}

function card(item) {
  const cut = item.useCutout && item.cutout;
  return `<button class="card" data-edit="${item.id}">
    <div class="ph ${cut ? '' : 'nopad'}"><img src="${imgUrl(item)}" alt="" class="${cut ? '' : 'full'}" loading="lazy"></div>
    <div class="nm">${esc(item.name)}</div>
  </button>`;
}

function filterPanel() {
  const chipRow = (group, arr) => `<div class="chips">${arr.map((o) => `<button class="chip ${S.f[group].has(o.id) ? 'on' : ''}" data-f="${group}" data-v="${o.id}">${o.name}</button>`).join('')}</div>`;
  return `<div class="list" style="padding:14px 14px 4px">
    <div class="field"><span class="lbl">Màu</span><div class="swatches">${COLORS.map((c) => `<button class="swatch ${S.f.colors.has(c.id) ? 'on' : ''}" data-f="colors" data-v="${c.id}"><i style="background:${c.css}"></i>${c.name}</button>`).join('')}</div></div>
    <div class="field"><span class="lbl">Thời tiết</span>${chipRow('weather', WEATHER)}</div>
    <div class="field"><span class="lbl">Dịp</span>${chipRow('occ', OCCASIONS)}</div>
    ${filterCount() ? '<div class="field"><button class="btn ghost block" data-act="clear-filter">Bỏ tất cả bộ lọc</button></div>' : ''}
  </div>`;
}

function renderSoon(title, phase, bullets) {
  $app.innerHTML = `
    <div class="top"><h1>${title}</h1></div>
    <div class="soon"><h2>Sắp có ở ${phase}</h2><p>Phần này sẽ dùng chính các món trong tủ đồ của bạn.</p>
    <ul>${bullets.map((b) => `<li>${b}</li>`).join('')}</ul></div>`;
}

async function renderSettings() {
  let used = '';
  try {
    const est = await navigator.storage.estimate();
    used = (est.usage / 1048576).toFixed(1) + ' MB';
  } catch { used = 'Không rõ'; }
  let persisted = false;
  try { persisted = await navigator.storage.persisted(); } catch {}
  const key = await getKey();
  const lastBackup = await db.getSetting('lastBackup', 0);
  const installed = isStandalone();
  if (S.tab !== 'settings') return;
  const aiBox = key
    ? `<div class="row"><span>Đã kết nối Gemini<small>Mã khóa: ••••${esc(key.slice(-4))}</small></span><b style="color:var(--accent)">Đang bật</b></div>
       <div class="row" style="gap:8px;justify-content:flex-start"><button class="btn ghost" data-act="ai-recheck">Kiểm tra lại</button><button class="btn danger" data-act="ai-forget">Ngắt kết nối</button></div>`
    : `<div class="row" style="display:block">
        <ol class="steps">
          <li>Mở <b>aistudio.google.com/apikey</b> bằng tài khoản Google của bạn.</li>
          <li>Bấm <b>Create API key</b> rồi sao chép mã. Bạn cũng dùng lại được mã của app Haha English.</li>
          <li>Dán mã vào ô dưới và bấm <b>Kết nối</b>.</li>
        </ol>
        <div class="search" style="margin:10px 0 0"><input type="password" id="ai-key" placeholder="Dán mã khóa Gemini" autocomplete="off"><button class="btn" data-act="ai-connect" style="height:42px">Kết nối</button></div>
      </div>`;
  $app.innerHTML = `
    <div class="top"><h1>Cài đặt</h1></div>
    <div class="list">
      <div class="row"><span>Số món trong tủ</span><b>${S.items.length}</b></div>
      <div class="row"><span>Dung lượng đang dùng<small>Ảnh và dữ liệu của app</small></span><b>${used}</b></div>
      <div class="row"><span>Giữ dữ liệu lâu dài<small>${persisted ? 'Trình duyệt đã đồng ý giữ dữ liệu' : 'Sẽ ổn định hơn khi bạn thêm app vào màn hình chính'}</small></span><b>${persisted ? 'Có' : 'Chưa'}</b></div>
    </div>
    <div class="switch-row" style="margin-bottom:18px">
      <span>Tự xóa phông nền khi thêm ảnh<small>Tắt đi nếu máy chạy chậm</small></span>
      <button class="switch ${S.autoBg ? 'on' : ''}" data-act="toggle-autobg" aria-label="Tự xóa phông nền"></button>
    </div>
    <div class="section-title">Gợi ý phối đồ bằng AI <small>miễn phí</small></div>
    <div class="list">
      ${aiBox}
      <div class="row"><small>App chỉ gửi mô tả bằng chữ (tên, loại, màu, dịp) cho Google, không gửi ảnh. Không kết nối thì bạn vẫn dùng được "Gợi ý nhanh".</small></div>
    </div>
    <p id="ai-msg" class="note" style="margin:-8px 0 18px"></p>
    <div class="section-title">Sao lưu và khôi phục</div>
    <div class="list">
      <div class="row"><span>Lần sao lưu gần nhất<small>Nên sao lưu mỗi khi thêm nhiều đồ, và trước khi đổi điện thoại</small></span><b>${lastBackup ? shortDate(isoDate(new Date(lastBackup))) : 'Chưa có'}</b></div>
      <div class="row" style="display:block" id="backup-box">${backupBox()}</div>
      <div class="row" style="display:block">
        <button class="btn ghost block" data-act="restore">Khôi phục từ file sao lưu</button>
        <small style="margin-top:8px">Chọn file .json đã lưu trước đó. Dữ liệu đang có vẫn được giữ, món trùng sẽ lấy theo file.</small>
      </div>
    </div>
    <p id="backup-msg" class="note" style="margin:-8px 0 18px"></p>
    ${installed ? '' : `<div class="section-title">Cài app lên màn hình iPhone</div>
    <div class="list"><div class="row" style="display:block">${INSTALL_STEPS}</div></div>`}
    <p class="note" style="text-align:center;margin-top:24px">Tủ Đồ · Ảnh và dữ liệu chỉ nằm trong máy này</p>`;
}

// ================== Bảng thêm/sửa món ==================
function openEditor(item) {
  E = item
    ? { ...item, colors: new Set(item.colors), weather: new Set(item.weather), occ: new Set(item.occ), isNew: false, busy: false, msg: '' }
    : { id: null, isNew: true, original: null, cutout: null, useCutout: false, name: '', cat: S.cat !== 'all' ? S.cat : '', colors: new Set(), weather: new Set(), occ: new Set(), wrinkle: false, note: '', busy: false, msg: '' };
  const chipRow = (group, arr) => `<div class="chips">${arr.map((o) => `<button class="chip ${E[group].has(o.id) ? 'on' : ''}" data-e="${group}" data-v="${o.id}">${o.name}</button>`).join('')}</div>`;
  $sheet.innerHTML = `
    <div class="panel" role="dialog" aria-modal="true" aria-labelledby="ed-title">
      <header>
        <button data-act="close">Hủy</button>
        <h2 id="ed-title">${E.isNew ? 'Thêm món' : 'Sửa món'}</h2>
        <button data-act="save">Lưu</button>
      </header>
      <div class="body">
        <div id="photo-area"></div>
        <div class="field"><label for="ed-name">Tên món</label><input type="text" id="ed-name" placeholder="Ví dụ: Sơ mi trắng cổ đức" value="${esc(E.name)}"></div>
        <div class="field"><span class="lbl">Loại</span><div class="chips">${CATS.map((c) => `<button class="chip ${E.cat === c.id ? 'on' : ''}" data-ecat="${c.id}">${c.name}</button>`).join('')}</div></div>
        <div class="field"><span class="lbl">Màu <span class="hint">(chọn một hoặc nhiều)</span></span><div class="swatches">${COLORS.map((c) => `<button class="swatch ${E.colors.has(c.id) ? 'on' : ''}" data-e="colors" data-v="${c.id}"><i style="background:${c.css}"></i>${c.name}</button>`).join('')}</div></div>
        <div class="field"><span class="lbl">Mặc khi</span>${chipRow('weather', WEATHER)}</div>
        <div class="field"><span class="lbl">Hợp với dịp</span>${chipRow('occ', OCCASIONS)}</div>
        <div class="field"><div class="switch-row"><span>Chất liệu dễ nhăn<small>Để lúc xếp vali app nhắc bạn cuộn hoặc treo</small></span><button class="switch ${E.wrinkle ? 'on' : ''}" data-act="toggle-wrinkle" aria-label="Dễ nhăn"></button></div></div>
        <div class="field"><label for="ed-note">Ghi chú</label><textarea id="ed-note" placeholder="Ví dụ: mua ở Đà Lạt, hợp với chân váy đen">${esc(E.note)}</textarea></div>
        <div class="actions">
          <button class="btn block" data-act="save">Lưu vào tủ đồ</button>
          ${E.isNew ? '' : '<button class="btn danger block" data-act="delete">Xóa món này</button>'}
        </div>
      </div>
    </div>`;
  showSheet('item');
  renderPhoto();
}

function showSheet(mode) {
  sheetMode = mode;
  $sheet.hidden = false;
  document.body.style.overflow = 'hidden';
}
function hideSheet() {
  sheetMode = null;
  $sheet.hidden = true;
  $sheet.innerHTML = '';
  document.body.style.overflow = '';
}

function renderPhoto() {
  const el = document.getElementById('photo-area');
  if (!el || !E) return;
  const blob = E.useCutout && E.cutout ? E.cutout : E.original;
  if (E._url) URL.revokeObjectURL(E._url);
  E._url = blob ? URL.createObjectURL(blob) : null;
  const busy = E.busy ? `<div class="busy"><span class="spin"></span><span id="busy-msg">${esc(E.msg)}</span></div>` : '';
  el.innerHTML = `
    <div class="photo">
      ${blob ? `<img src="${E._url}" alt="Ảnh món đồ">` : `<button class="pick" data-act="pick">${ICON.camera}<b>Chụp hoặc chọn ảnh</b><span>Nên chụp món đồ trải phẳng hoặc treo trên nền trơn</span></button>`}
      ${busy}
    </div>
    ${blob ? `<div class="photo-actions">
      <button class="chip" data-act="pick" ${E.busy ? 'disabled' : ''}>Đổi ảnh</button>
      ${E.cutout ? `<button class="chip ${E.useCutout ? 'on' : ''}" data-act="use-cut">Đã xóa nền</button><button class="chip ${!E.useCutout ? 'on' : ''}" data-act="use-orig">Ảnh gốc</button>`
        : (!E.busy ? `<button class="chip" data-act="remove-bg">Xóa phông nền</button>` : '')}
    </div>` : ''}
    ${!E.busy && E.msg ? `<p class="note ${E.msgWarn ? 'warn' : ''}">${esc(E.msg)}</p>` : ''}
    <div style="height:14px"></div>`;
}

function closeEditor() {
  if (E && E.busy && !confirm('Ảnh đang được xử lý. Bạn vẫn muốn đóng?')) return;
  if (E && E._url) URL.revokeObjectURL(E._url);
  E = null;
  hideSheet();
}

async function onPicked(file) {
  if (!E || !file) return;
  const me = E;
  try {
    me.busy = true; me.msg = 'Đang đọc ảnh…'; me.msgWarn = false;
    renderPhoto();
    const img = await loadImage(file);
    me.original = await toBlob(fit(img, 1400), 'image/jpeg', 0.86);
    me.cutout = null; me.useCutout = false; me.busy = false; me.msg = '';
    if (E !== me) return;
    renderPhoto();
    if (S.autoBg) await doRemoveBg();
  } catch (e) {
    console.error(e);
    me.busy = false; me.msg = 'Không đọc được ảnh này. Bạn thử chọn ảnh khác nhé.'; me.msgWarn = true;
    renderPhoto();
  }
}

async function doRemoveBg() {
  const me = E;
  if (!me || !me.original) return;
  me.busy = true; me.msg = 'Đang chuẩn bị xóa phông nền…'; me.msgWarn = false;
  renderPhoto();
  const setMsg = (m) => {
    me.msg = m;
    const el = document.getElementById('busy-msg');
    if (el && E === me) el.textContent = m;
  };
  try {
    const out = await removeBackground(me.original, (key, cur, total) => {
      if (String(key).startsWith('fetch')) {
        const pct = total ? Math.round((cur / total) * 100) : 0;
        setMsg(`Lần đầu dùng: đang tải bộ xóa phông… ${pct}%`);
      } else {
        setMsg('Đang xóa phông nền…');
      }
    });
    const img = await loadImage(out);
    me.cutout = await toBlob(fit(trim(img), 900), 'image/png');
    me.useCutout = true;
    me.msg = '';
  } catch (e) {
    console.error(e);
    me.msg = 'Chưa xóa được phông nền (có thể do mạng yếu). Bạn vẫn lưu được ảnh gốc, hoặc bấm "Xóa phông nền" để thử lại.';
    me.msgWarn = true;
  }
  me.busy = false;
  if (E === me) renderPhoto();
}

async function saveEditor() {
  if (!E) return;
  if (E.busy) return toast('Đợi xử lý ảnh xong rồi lưu nhé');
  E.name = document.getElementById('ed-name').value;
  E.note = document.getElementById('ed-note').value;
  if (!E.original) return toast('Bạn chưa chọn ảnh');
  if (!E.cat) return toast('Bạn chọn loại cho món này nhé');
  const now = Date.now();
  const item = {
    id: E.id || uid(),
    name: E.name.trim() || catName(E.cat),
    cat: E.cat,
    colors: [...E.colors],
    weather: [...E.weather],
    occ: [...E.occ],
    wrinkle: !!E.wrinkle,
    note: E.note.trim(),
    original: E.original,
    cutout: E.cutout || null,
    useCutout: !!(E.useCutout && E.cutout),
    createdAt: E.createdAt || now,
    updatedAt: now,
  };
  try {
    await db.put('items', item);
  } catch (e) {
    console.error(e);
    return toast('Không lưu được. Có thể điện thoại đã đầy bộ nhớ.');
  }
  const i = S.items.findIndex((x) => x.id === item.id);
  if (i >= 0) S.items[i] = item; else S.items.push(item);
  const isNew = E.isNew;
  E.busy = false;
  closeEditor();
  render();
  toast(isNew ? 'Đã thêm vào tủ đồ' : 'Đã lưu thay đổi');
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch {}
}

async function deleteItem() {
  if (!E || E.isNew) return;
  const id = E.id;
  const inOutfits = S.outfits.filter((o) => partIds(o.parts).includes(id));
  const extra = inOutfits.length ? `\nMón này có trong ${inOutfits.length} bộ phối, sẽ được bỏ ra khỏi các bộ đó.` : '';
  if (!confirm(`Xóa "${E.name}" khỏi tủ đồ? Việc này không hoàn tác được.${extra}`)) return;
  await db.del('items', id);
  S.items = S.items.filter((x) => x.id !== id);
  for (const o of inOutfits) {
    for (const k of Object.keys(o.parts)) {
      if (k === 'acc') o.parts.acc = o.parts.acc.filter((x) => x !== id);
      else if (o.parts[k] === id) o.parts[k] = null;
    }
    o.updatedAt = Date.now();
    await db.put('outfits', o);
  }
  closeEditor();
  render();
  toast('Đã xóa');
}

// ================== Phối đồ: danh sách ==================
const SPARK = '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.5l-1.8-5L5 9.7l5.2-1.8zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></svg>';
const collage = (parts, cls) => collageHtml(parts, getItem, imgUrl, cls);
function defaultOutfitName(p) {
  return partIds({ ...p, outer: null, shoes: null, bag: null, acc: [] }).map((id) => getItem(id)?.name).filter(Boolean).join(' + ') || 'Bộ phối';
}

function renderOutfits() {
  const n = S.outfits.length;
  if (!S.items.length) {
    $app.innerHTML = `<div class="top"><h1>Phối đồ</h1></div>
      <div class="empty"><div class="art">${ICON.hanger}</div><h2>Tủ đồ chưa có món nào</h2>
      <p>Thêm vài món áo, quần hoặc váy, giày vào tủ đồ trước, rồi quay lại đây để phối.</p>
      <button class="btn" data-act="go-closet">Sang Tủ đồ</button></div>`;
    return;
  }
  const counts = {};
  S.outfits.forEach((o) => (o.occ || []).forEach((x) => (counts[x] = (counts[x] || 0) + 1)));
  if (S.ocat !== 'all' && !counts[S.ocat]) S.ocat = 'all';
  const list = S.outfits.filter((o) => S.ocat === 'all' || (o.occ || []).includes(S.ocat)).sort((a, b) => b.updatedAt - a.updatedAt);
  $app.innerHTML = `
    <div class="top"><h1>Phối đồ</h1><span class="count">${n} bộ</span></div>
    <div class="duo">
      <button class="btn" data-act="suggest">${SPARK} Gợi ý cho tôi</button>
      <button class="btn ghost" data-act="new-outfit">${ICON.plus} Tự phối</button>
    </div>
    ${n ? `<div class="chips scroll">
      <button class="chip ${S.ocat === 'all' ? 'on' : ''}" data-ocat="all">Tất cả <small>${n}</small></button>
      ${OCCASIONS.filter((o) => counts[o.id]).map((o) => `<button class="chip ${S.ocat === o.id ? 'on' : ''}" data-ocat="${o.id}">${o.name} <small>${counts[o.id]}</small></button>`).join('')}
    </div>
    <div class="grid2">${list.map(outfitCard).join('')}</div>`
    : `<div class="empty" style="padding-top:28px"><h2>Chưa có bộ phối nào</h2><p>Bấm "Gợi ý cho tôi" để app đề xuất, hoặc "Tự phối" để tự chọn từng món.</p></div>`}`;
}

function tryUrl(o) {
  const key = 'try:' + o.id;
  const old = urlCache.get(key);
  if (old && old.blob === o.tryon) return old.url;
  if (old) URL.revokeObjectURL(old.url);
  const url = URL.createObjectURL(o.tryon);
  urlCache.set(key, { blob: o.tryon, url });
  return url;
}

function outfitCard(o) {
  return `<button class="ocard" data-outfit="${o.id}">
    ${o.tryon ? `<div class="collage"><img class="tryimg" src="${tryUrl(o)}" alt="Ảnh thử lên người"></div>` : collage(o.parts)}
    <div class="nm">${esc(o.name)}</div>
    ${(o.occ || []).length ? `<div class="tags">${o.occ.map(occName).join(' · ')}</div>` : ''}
  </button>`;
}

// ================== Phối đồ: tạo và sửa một bộ ==================
function openOutfit(outfit, preset = {}) {
  O = outfit
    ? { ...outfit, parts: { ...emptyParts(), ...outfit.parts, acc: [...(outfit.parts.acc || [])] }, occ: new Set(outfit.occ), weather: new Set(outfit.weather), isNew: false }
    : { id: null, isNew: true, parts: preset.parts ? { ...preset.parts, acc: [...preset.parts.acc] } : emptyParts(), name: preset.name || '', occ: new Set(preset.occ || []), weather: new Set(preset.weather || []), note: preset.note || '' };
  O.fromSuggest = preset.fromSuggest ?? null;
  O.slot = 'top';
  if (!S.items.some((i) => SLOT_OF[i.cat] === 'top') && S.items.some((i) => SLOT_OF[i.cat] === 'dress')) O.slot = 'dress';
  const chipRow = (group, arr) => `<div class="chips">${arr.map((o) => `<button class="chip ${O[group].has(o.id) ? 'on' : ''}" data-o="${group}" data-v="${o.id}">${o.name}</button>`).join('')}</div>`;
  $sheet.innerHTML = `
    <div class="panel tall" role="dialog" aria-modal="true" aria-labelledby="of-title">
      <header>
        <button data-act="close">${O.fromSuggest !== null ? 'Quay lại' : 'Hủy'}</button>
        <h2 id="of-title">${O.isNew ? 'Phối đồ' : 'Sửa bộ phối'}</h2>
        <button data-act="save">Lưu</button>
      </header>
      <div class="body">
        <div class="stage" id="stage"></div>
        <div class="chips scroll" id="slot-tabs" style="margin-bottom:10px"></div>
        <div class="strip" id="strip"></div>
        <div class="field"><label for="of-name">Tên bộ <span class="hint">(để trống app tự đặt)</span></label><input type="text" id="of-name" value="${esc(O.name)}" placeholder="Ví dụ: Đi làm thứ Hai"></div>
        <div class="field"><span class="lbl">Dịp</span>${chipRow('occ', OCCASIONS)}</div>
        <div class="field"><span class="lbl">Thời tiết</span>${chipRow('weather', WEATHER)}</div>
        <div class="field"><label for="of-note">Ghi chú</label><textarea id="of-note" placeholder="Ví dụ: thêm khuyên tai ngọc trai">${esc(O.note || '')}</textarea></div>
        <div class="actions">
          <button class="btn block" data-act="save">Lưu bộ phối</button>
          <button class="btn ghost block" data-act="tryon">Thử lên người (dùng Gemini)</button>
          ${O.isNew ? '' : '<button class="btn danger block" data-act="delete">Xóa bộ này</button>'}
        </div>
      </div>
    </div>`;
  showSheet('outfit');
  renderBuilder();
}

function renderBuilder() {
  if (!O) return;
  document.getElementById('stage').innerHTML = collage(O.parts, 'big');
  const filled = (s) => (s === 'acc' ? O.parts.acc.length : O.parts[s] ? 1 : 0);
  document.getElementById('slot-tabs').innerHTML = SLOTS.map((s) => {
    const has = S.items.some((i) => SLOT_OF[i.cat] === s.id);
    if (!has) return '';
    return `<button class="chip ${O.slot === s.id ? 'on' : ''}" data-slot="${s.id}">${s.name}${filled(s.id) ? ' <span class="tick">✓</span>' : ''}</button>`;
  }).join('');
  const pool = S.items.filter((i) => SLOT_OF[i.cat] === O.slot).sort((a, b) => b.createdAt - a.createdAt);
  const sel = (id) => (O.slot === 'acc' ? O.parts.acc.includes(id) : O.parts[O.slot] === id);
  document.getElementById('strip').innerHTML = pool.length
    ? pool.map((it) => `<button class="thumb ${sel(it.id) ? 'on' : ''}" data-pick="${it.id}" title="${esc(it.name)}"><img src="${imgUrl(it)}" alt="${esc(it.name)}"></button>`).join('')
    : '<p class="note">Tủ đồ chưa có món nào thuộc nhóm này.</p>';
}

function togglePart(id) {
  const it = getItem(id);
  if (!it) return;
  const slot = SLOT_OF[it.cat];
  const p = O.parts;
  if (slot === 'acc') {
    const i = p.acc.indexOf(id);
    if (i >= 0) p.acc.splice(i, 1);
    else if (p.acc.length >= MAX_ACC) return toast(`Mỗi bộ tối đa ${MAX_ACC} phụ kiện`);
    else p.acc.push(id);
  } else {
    p[slot] = p[slot] === id ? null : id;
    if (slot === 'dress' && p.dress) { p.top = null; p.bottom = null; }
    if ((slot === 'top' || slot === 'bottom') && p[slot]) p.dress = null;
  }
  renderBuilder();
}

function closeOutfit(afterSave) {
  const back = O && O.fromSuggest !== null;
  O = null;
  hideSheet();
  if (back) openSuggest();
  else if (afterSave) render();
}

// Lưu bộ đang mở vào máy, trả về bản đã lưu (dùng chung cho nút Lưu và nút Thử lên người)
async function storeOutfit() {
  const now = Date.now();
  const name = document.getElementById('of-name').value.trim();
  const o = {
    id: O.id || uid(),
    name: name || defaultOutfitName(O.parts),
    parts: O.parts,
    occ: [...O.occ],
    weather: [...O.weather],
    note: document.getElementById('of-note').value.trim(),
    createdAt: O.createdAt || now,
    updatedAt: now,
  };
  if (O.tryon) o.tryon = O.tryon;
  await db.put('outfits', o);
  const i = S.outfits.findIndex((x) => x.id === o.id);
  if (i >= 0) S.outfits[i] = o; else S.outfits.push(o);
  if (O.fromSuggest !== null && G.results[O.fromSuggest]) G.results[O.fromSuggest].saved = true;
  return o;
}

async function saveOutfit() {
  if (!O) return;
  if (!isComplete(O.parts)) return toast('Bộ phối cần có đầm, hoặc áo và quần/váy');
  await storeOutfit();
  const isNew = O.isNew;
  closeOutfit(true);
  if (S.tab === 'outfits' && sheetMode !== 'suggest') render();
  toast(isNew ? 'Đã lưu bộ phối' : 'Đã lưu thay đổi');
}

async function deleteOutfit() {
  if (!O || O.isNew) return;
  if (!confirm(`Xóa bộ "${O.name}"? Các món đồ trong tủ vẫn giữ nguyên.`)) return;
  await db.del('outfits', O.id);
  S.outfits = S.outfits.filter((x) => x.id !== O.id);
  closeOutfit(true);
  toast('Đã xóa bộ phối');
}

function outfitClick(ev) {
  if (ev.target === $sheet) return closeOutfit();
  const t = ev.target.closest('button');
  if (!t || !O) return;
  if (t.dataset.slot) { O.slot = t.dataset.slot; renderBuilder(); return; }
  if (t.dataset.pick) { togglePart(t.dataset.pick); return; }
  if (t.dataset.o) {
    const set = O[t.dataset.o];
    set.has(t.dataset.v) ? set.delete(t.dataset.v) : set.add(t.dataset.v);
    t.classList.toggle('on', set.has(t.dataset.v));
    return;
  }
  if (t.dataset.act === 'close') closeOutfit();
  else if (t.dataset.act === 'save') saveOutfit();
  else if (t.dataset.act === 'delete') deleteOutfit();
  else if (t.dataset.act === 'tryon') startTryOn();
}

// ================== Thử lên người (qua app Gemini) ==================
const GEMINI_URL = 'https://gemini.google.com/app';
const $tryPicker = document.createElement('input');
$tryPicker.type = 'file';
$tryPicker.accept = 'image/*';
$tryPicker.hidden = true;
document.body.appendChild($tryPicker);
let tryPickFor = 'body'; // 'body' | 'result'

async function startTryOn() {
  if (!O) return;
  if (!isComplete(O.parts)) return toast('Bộ phối cần có đầm, hoặc áo và quần/váy');
  const o = await storeOutfit(); // lưu trước để không mất phần vừa chọn
  O = null;
  if (S.tab === 'outfits') render();
  openTryOn(o.id);
}

async function openTryOn(id) {
  const o = S.outfits.find((x) => x.id === id);
  if (!o) return;
  const items = tryItems(o.parts, getItem);
  T = { id, items, prompt: buildPrompt(items, { catName, colorName }), itemsBlob: null, itemsUrl: '', body: null, bodyUrl: '' };
  T.body = await db.getSetting('bodyPhoto', null);
  if (T.body) T.bodyUrl = URL.createObjectURL(T.body);
  showSheet('tryon');
  renderTryOn();
  const blob = await makeItemsImage(items);
  if (!T || T.id !== id) return;
  T.itemsBlob = blob;
  T.itemsUrl = URL.createObjectURL(blob);
  renderTryOn();
}

function renderTryOn() {
  if (!T) return;
  const o = S.outfits.find((x) => x.id === T.id);
  if (!o) return;
  const two = !!T.body;
  const scroll = document.querySelector('#sheet .body')?.scrollTop || 0;
  $sheet.innerHTML = `
    <div class="panel tall" role="dialog" aria-modal="true" aria-labelledby="try-title">
      <header>
        <button data-act="back">‹ Bộ phối</button>
        <h2 id="try-title">Thử lên người</h2>
        <span style="width:84px"></span>
      </header>
      <div class="body">
        ${o.tryon ? `<div class="try-result"><img src="${tryUrl(o)}" alt="Ảnh thử lên người"></div>
          <div class="photo-actions"><button class="chip" data-act="try-attach">Đổi ảnh kết quả</button><button class="chip" data-act="try-unattach">Bỏ ảnh này</button></div>
          <p class="note" style="margin-bottom:18px">Ảnh do AI vẽ để bạn hình dung. Màu, độ dài và độ rộng của đồ có thể lệch đôi chút so với thật.</p>` : ''}
        <div class="try-pair">
          <div class="try-box">
            <div class="try-pic">${T.body ? `<img src="${T.bodyUrl}" alt="Ảnh toàn thân của bạn">`
              : `<button class="pick" data-act="try-body">${ICON.camera}<b>Chọn ảnh toàn thân</b><span>Chọn một lần, app nhớ cho các lần sau</span></button>`}</div>
            <small>Ảnh của bạn</small>
          </div>
          <div class="try-box">
            <div class="try-pic">${T.itemsUrl ? `<img src="${T.itemsUrl}" alt="Ảnh ghép các món">` : '<div class="spin"></div>'}</div>
            <small>Các món trong bộ</small>
          </div>
        </div>
        ${T.body ? '<div class="photo-actions"><button class="chip" data-act="try-body">Đổi ảnh của bạn</button><button class="chip" data-act="try-body-del">Xóa ảnh của bạn</button></div>' : ''}
        <p class="note">Ảnh của bạn chỉ lưu trong máy này. App không tự gửi đi đâu, Google chỉ nhận ảnh khi bạn tự dán vào Gemini.</p>

        <ol class="try-steps">
          <li><b>Lưu ${two ? '2 ảnh' : 'ảnh các món'} vào máy</b>
            <span>Bấm nút dưới, chọn "Lưu ${two ? '2 hình ảnh' : 'hình ảnh'}".${two ? '' : ' Ảnh toàn thân thì bạn chuẩn bị sẵn trong thư viện ảnh.'}</span>
            <button class="btn" data-act="try-save" ${T.itemsBlob ? '' : 'disabled'}>Lưu ảnh</button></li>
          <li><b>Chép câu lệnh</b>
            <button class="btn ghost" data-act="try-copy">Chép câu lệnh</button>
            <details class="profile"><summary>Xem câu lệnh</summary><pre class="try-prompt">${esc(T.prompt)}</pre></details></li>
          <li><b>Mở Gemini và gửi</b>
            <span>Trong Gemini, bấm dấu <b>+</b>, chọn ảnh toàn thân và ảnh các món vừa lưu. Chạm giữ ô nhập chữ, chọn <b>Dán</b>, rồi gửi. Chờ khoảng nửa phút.</span>
            <a class="btn ghost" href="${GEMINI_URL}" target="_blank" rel="noopener">Mở Gemini</a></li>
          <li><b>Gắn ảnh kết quả vào bộ phối</b>
            <span>Chạm giữ ảnh Gemini vẽ, chọn lưu vào Ảnh. Quay lại đây và bấm nút dưới.</span>
            <button class="btn ghost" data-act="try-attach">${o.tryon ? 'Đổi ảnh kết quả' : 'Gắn ảnh kết quả'}</button></li>
        </ol>
      </div>
    </div>`;
  const body = document.querySelector('#sheet .body');
  if (body) body.scrollTop = scroll;
}

function closeTryOn() {
  const id = T && T.id;
  if (T) { if (T.itemsUrl) URL.revokeObjectURL(T.itemsUrl); if (T.bodyUrl) URL.revokeObjectURL(T.bodyUrl); }
  T = null;
  hideSheet();
  if (S.tab === 'outfits') render();
  const o = S.outfits.find((x) => x.id === id);
  if (o) openOutfit(o);
}

async function shareFiles(files, title) {
  try {
    if (navigator.canShare && navigator.canShare({ files })) {
      await navigator.share({ files, title });
      return true;
    }
  } catch (e) {
    if (e.name === 'AbortError') return false;
  }
  for (const f of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  return true;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }
}

async function onTryPicked(file) {
  if (!file || !T) return;
  let blob;
  try {
    const img = await loadImage(file);
    blob = await toBlob(fit(img, tryPickFor === 'body' ? 1400 : 1200), 'image/jpeg', 0.88);
  } catch {
    return toast('Không đọc được ảnh này. Bạn chọn ảnh khác nhé.');
  }
  if (tryPickFor === 'body') {
    await db.setSetting('bodyPhoto', blob);
    if (T.bodyUrl) URL.revokeObjectURL(T.bodyUrl);
    T.body = blob;
    T.bodyUrl = URL.createObjectURL(blob);
    toast('Đã lưu ảnh của bạn');
  } else {
    const o = S.outfits.find((x) => x.id === T.id);
    if (!o) return;
    o.tryon = blob;
    o.updatedAt = Date.now();
    try { await db.put('outfits', o); } catch { return toast('Không lưu được. Có thể điện thoại đã đầy bộ nhớ.'); }
    toast('Đã gắn ảnh vào bộ phối');
    renderTryOn();
    document.querySelector('#sheet .body')?.scrollTo(0, 0);
    return;
  }
  renderTryOn();
}
$tryPicker.addEventListener('change', () => onTryPicked($tryPicker.files[0]));

async function tryOnClick(ev) {
  if (ev.target === $sheet) return closeTryOn();
  const t = ev.target.closest('button');
  if (!t || !T) return;
  switch (t.dataset.act) {
    case 'back': closeTryOn(); break;
    case 'try-body': tryPickFor = 'body'; $tryPicker.value = ''; $tryPicker.click(); break;
    case 'try-attach': tryPickFor = 'result'; $tryPicker.value = ''; $tryPicker.click(); break;
    case 'try-body-del':
      if (!confirm('Xóa ảnh toàn thân của bạn khỏi app?')) break;
      await db.setSetting('bodyPhoto', null);
      if (T.bodyUrl) URL.revokeObjectURL(T.bodyUrl);
      T.body = null; T.bodyUrl = '';
      renderTryOn();
      break;
    case 'try-unattach': {
      const o = S.outfits.find((x) => x.id === T.id);
      if (!o || !confirm('Bỏ ảnh thử lên người của bộ này?')) break;
      delete o.tryon;
      o.updatedAt = Date.now();
      await db.put('outfits', o);
      renderTryOn();
      break;
    }
    case 'try-copy': {
      const ok = await copyText(T.prompt);
      toast(ok ? 'Đã chép câu lệnh' : 'Chưa chép được. Bạn mở "Xem câu lệnh" và tự chép nhé.');
      break;
    }
    case 'try-save': {
      if (!T.itemsBlob) break;
      const files = [new File([T.itemsBlob], 'cac-mon-do.jpg', { type: 'image/jpeg' })];
      if (T.body) files.unshift(new File([T.body], 'anh-cua-toi.jpg', { type: 'image/jpeg' }));
      if (await shareFiles(files, 'Thử lên người')) toast('Xong bước 1. Tiếp theo: chép câu lệnh');
      break;
    }
  }
}


// ================== Gợi ý phối đồ ==================
const CONTEXT_CHIPS = [
  'Gặp đối tác quan trọng', 'Hẹn hò', 'Đám cưới bạn', 'Cà phê cuối tuần', 'Đi bộ nhiều',
  'Muốn chụp ảnh đẹp', 'Thoải mái, dễ vận động', 'Thanh lịch, kín đáo', 'Trẻ trung, năng động', 'Nữ tính, dịu dàng',
  'Ưu tiên giày bệt', 'Không mặc màu đen',
];

async function openSuggest() {
  const key = await getKey();
  if (G.profile === undefined) G.profile = await db.getSetting('styleProfile', '');
  const one = (group, arr) => `<div class="chips">${arr.map((o) => `<button class="chip ${G[group] === o.id ? 'on' : ''}" data-g="${group}" data-v="${o.id}">${o.name}</button>`).join('')}</div>`;
  $sheet.innerHTML = `
    <div class="panel tall" role="dialog" aria-modal="true" aria-labelledby="sg-title">
      <header>
        <button data-act="close">Đóng</button>
        <h2 id="sg-title">Gợi ý phối đồ</h2>
        <span style="width:64px"></span>
      </header>
      <div class="body">
        <div class="field">
          <label for="sg-note">Kể cho app nghe <span class="hint">(càng chi tiết, gợi ý càng hợp)</span></label>
          <textarea id="sg-note" rows="4" placeholder="Ví dụ: Tối thứ Bảy đi ăn sinh nhật bạn thân ở nhà hàng, trời se lạnh. Muốn trông nữ tính nhưng không quá điệu. Phải đi bộ một đoạn nên ưu tiên giày thấp, không mặc màu đen.">${esc(G.note)}</textarea>
          <div class="chips ctx" style="margin-top:8px">${CONTEXT_CHIPS.map((c) => `<button class="chip" data-ctx="${esc(c)}">+ ${esc(c)}</button>`).join('')}</div>
          <p class="note">Nên kể: đi đâu, gặp ai, làm gì, thời tiết, muốn trông thế nào, màu muốn có hoặc muốn tránh.</p>
        </div>
        <div class="field"><span class="lbl">Dịp <span class="hint">(app tự hiểu từ mô tả, hoặc bạn chọn)</span></span>${one('occ', OCCASIONS)}</div>
        <div class="field"><span class="lbl">Thời tiết</span>${one('weather', WEATHER)}</div>
        <details class="field profile" ${G.profile ? '' : 'open'}>
          <summary><span class="lbl" style="display:inline">Về bạn <span class="hint">(app luôn ghi nhớ)</span></span></summary>
          <textarea id="sg-profile" rows="3" placeholder="Ví dụ: Cao 1m58, dáng nhỏ. Thích phong cách thanh lịch, tối giản. Hạn chế màu cam. Hay đi giày bệt.">${esc(G.profile)}</textarea>
          <p class="note">Viết một lần là app dùng cho mọi lần gợi ý sau.</p>
        </details>
        <div class="duo">
          ${key ? `<button class="btn" data-act="run-ai">${SPARK} Gợi ý bằng AI</button><button class="btn ghost" data-act="run-quick">Gợi ý nhanh</button>`
                : `<button class="btn" data-act="run-quick">${SPARK} Gợi ý nhanh</button>`}
        </div>
        ${key ? '' : '<p class="note" style="margin-top:-6px">Gợi ý nhanh hiểu được dịp, thời tiết và màu trong mô tả. Muốn app hiểu hết mô tả (phong cách, dáng người, hoàn cảnh), vào Cài đặt kết nối AI Gemini miễn phí.</p>'}
        <div id="sg-results"></div>
      </div>
    </div>`;
  showSheet('suggest');
  renderResults();
}

function renderResults() {
  const el = document.getElementById('sg-results');
  if (!el) return;
  if (G.busy) { el.innerHTML = `<div class="busy-row"><span class="spin"></span>${esc(G.msg)}</div>`; return; }
  let html = G.understood && !G.lastAi && G.results.length ? `<p class="understood">${esc(G.understood)}</p>` : '';
  html += G.msg ? `<p class="note ${G.msgWarn ? 'warn' : ''}">${esc(G.msg)}</p>` : '';
  html += G.results.map((r, i) => `
    <div class="result">
      ${collage(r.parts)}
      <div class="result-info">
        <b>${esc(r.name || defaultOutfitName(r.parts))}</b>
        <p>${esc(r.reason || '')}</p>
        <div class="duo small">
          ${r.saved ? '<button class="btn ghost" disabled>Đã lưu ✓</button>' : `<button class="btn" data-act="save-res" data-i="${i}">Lưu</button>`}
          <button class="btn ghost" data-act="edit-res" data-i="${i}">Sửa</button>
        </div>
      </div>
    </div>`).join('');
  if (G.results.length) html += `<button class="btn ghost block" data-act="${G.lastAi ? 'run-ai' : 'run-quick'}" style="margin-top:6px">Gợi ý bộ khác</button>`;
  el.innerHTML = html;
}

function readSuggestNote() {
  const n = document.getElementById('sg-note');
  if (n) G.note = n.value;
  const p = document.getElementById('sg-profile');
  if (p && p.value !== G.profile) {
    G.profile = p.value;
    db.setSetting('styleProfile', G.profile.trim());
  }
}

function runQuick() {
  readSuggestNote();
  // Đọc mô tả và hồ sơ: dịp, thời tiết lấy từ mô tả nếu bạn chưa chọn; màu lấy từ cả hai
  const ctx = parseContext(G.note);
  const prof = parseContext(G.profile);
  const occ = G.occ || ctx.occ;
  const weather = G.weather || ctx.weather;
  const avoidColors = new Set([...prof.avoid, ...ctx.avoid]);
  const preferColors = new Set([...prof.prefer, ...ctx.prefer].filter((c) => !avoidColors.has(c)));
  const res = suggestRules(S.items, { occ, weather, count: 3, avoid: G.avoid, preferColors, avoidColors });
  G.lastAi = false;
  G.results = res.map((r) => ({ ...r, name: '', saved: false }));
  G.avoid.push(...res.map((r) => r.key));
  G.msgWarn = !res.length;
  G.msg = res.length ? '' : (G.avoid.length ? 'Hết cách phối mới với các món hiện có. Thử chọn dịp hoặc thời tiết khác, hoặc thêm đồ vào tủ.' : 'Chưa phối được bộ nào. Tủ đồ cần có đầm, hoặc cả áo và quần/váy hợp với lựa chọn này.');
  if (!res.length) G.avoid = [];
  // Cho bạn thấy app đã hiểu những gì
  const bits = [];
  if (occ) bits.push('dịp ' + occName(occ));
  if (weather) bits.push(weatherName(weather).toLowerCase());
  if (preferColors.size) bits.push('ưu tiên màu ' + [...preferColors].map(colorName).join(', ').toLowerCase());
  if (avoidColors.size) bits.push('tránh màu ' + [...avoidColors].map(colorName).join(', ').toLowerCase());
  G.understood = bits.length ? 'App hiểu: ' + bits.join(' · ') : '';
  G.resultOcc = occ; G.resultWeather = weather;
  renderResults();
}

async function runAi() {
  readSuggestNote();
  const ctx = parseContext(G.note);
  G.resultOcc = G.occ || ctx.occ; G.resultWeather = G.weather || ctx.weather;
  G.busy = true; G.msg = 'AI đang chọn đồ cho bạn…'; G.msgWarn = false;
  renderResults();
  const list = S.items.map((i) => ({
    id: i.id, vi_tri: SLOT_OF[i.cat], loai: catName(i.cat), ten: i.name,
    mau: (i.colors || []).map(colorName), thoi_tiet: (i.weather || []).map(weatherName), dip: (i.occ || []).map(occName),
    ...(i.note ? { ghi_chu: i.note } : {}),
  }));
  const prompt = `Bạn là chuyên viên phối đồ (stylist) cho một phụ nữ Việt Nam. Dưới đây là tủ đồ của cô ấy dạng JSON.
"vi_tri" của mỗi món: top (áo), bottom (quần hoặc chân váy), dress (đầm, đồ liền), outer (áo khoác), shoes (giày dép), bag (túi), acc (phụ kiện).

Yêu cầu: gợi ý 3 bộ khác nhau${G.occ ? ` cho dịp "${occName(G.occ)}"` : ''}${G.weather ? `, thời tiết "${weatherName(G.weather)}"` : ''}.
${G.note.trim() ? `\nHoàn cảnh và mong muốn cô ấy kể (đọc kỹ, đây là điều quan trọng nhất):\n"""${G.note.trim()}"""\n` : ''}${G.profile && G.profile.trim() ? `\nThông tin về cô ấy (vóc dáng, gu, điều thích và không thích):\n"""${G.profile.trim()}"""\n` : ''}
Quy tắc:
- Chỉ dùng id có trong tủ đồ, không bịa món mới.
- Tôn trọng tuyệt đối điều cô ấy nói muốn tránh (màu, kiểu dáng, loại giày...).
- Nếu chưa chọn dịp hay thời tiết, tự suy ra từ phần hoàn cảnh.
- Mỗi bộ có hoặc 1 dress, hoặc 1 top cùng 1 bottom. Nên có shoes. bag, outer và acc (tối đa 3) thêm khi hợp lý.
- Ưu tiên màu hài hòa, hợp dịp và thời tiết. Ba bộ nên khác nhau rõ rệt.
${G.avoid.length ? `- Không lặp lại các bộ đã gợi ý trước (mỗi dòng là danh sách id): ${G.avoid.slice(-9).join(' ; ')}\n` : ''}
Trả về JSON đúng dạng:
{"outfits":[{"ten":"tên ngắn cho bộ","parts":{"top":"id hoặc null","bottom":"id hoặc null","dress":"id hoặc null","outer":"id hoặc null","shoes":"id hoặc null","bag":"id hoặc null","acc":["id"]},"ly_do":"1 đến 2 câu tiếng Việt, nói vì sao bộ này hợp với hoàn cảnh và mong muốn của cô ấy"}]}

Tủ đồ:
${JSON.stringify(list)}`;
  try {
    const data = await askJson(prompt);
    const byId = new Map(S.items.map((i) => [i.id, i]));
    const seen = new Set();
    const res = [];
    for (const o of (data && data.outfits) || []) {
      const parts = cleanParts(o.parts, byId);
      if (!isComplete(parts)) continue;
      const key = partIds(parts).sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      res.push({ parts, key, name: String(o.ten || '').slice(0, 60), reason: String(o.ly_do || ''), saved: false });
    }
    G.busy = false;
    G.lastAi = true;
    if (!res.length) {
      G.msg = 'AI chưa đưa ra được bộ hợp lệ. Bạn thử lại, hoặc dùng "Gợi ý nhanh".'; G.msgWarn = true;
    } else {
      G.results = res; G.msg = ''; G.avoid.push(...res.map((r) => r.key));
    }
  } catch (e) {
    console.error(e);
    G.busy = false;
    G.msg = e.message || 'Chưa gọi được AI.'; G.msgWarn = true;
  }
  if (sheetMode === 'suggest') renderResults();
}

async function saveResult(i) {
  const r = G.results[i];
  if (!r || r.saved) return;
  const now = Date.now();
  const o = {
    id: uid(), name: r.name || defaultOutfitName(r.parts), parts: r.parts,
    occ: G.resultOcc ? [G.resultOcc] : [], weather: G.resultWeather ? [G.resultWeather] : [], note: r.reason || '',
    createdAt: now, updatedAt: now,
  };
  await db.put('outfits', o);
  S.outfits.push(o);
  r.saved = true;
  renderResults();
  toast('Đã lưu bộ phối');
}

function suggestClick(ev) {
  if (ev.target === $sheet) { hideSheet(); render(); return; }
  const t = ev.target.closest('button');
  if (!t || t.disabled) return;
  if (t.dataset.ctx) {
    // Bấm cụm từ gợi ý thì thêm vào ô mô tả
    const n = document.getElementById('sg-note');
    const cur = n.value.trim();
    n.value = cur ? `${cur.replace(/[.,;]$/, '')}. ${t.dataset.ctx}.` : `${t.dataset.ctx}.`;
    G.note = n.value;
    G.avoid = [];
    t.classList.add('on');
    return;
  }
  if (t.dataset.g) {
    G[t.dataset.g] = G[t.dataset.g] === t.dataset.v ? '' : t.dataset.v;
    G.avoid = [];
    t.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.v === G[t.dataset.g]));
    return;
  }
  switch (t.dataset.act) {
    case 'close': readSuggestNote(); hideSheet(); render(); break;
    case 'run-quick': if (!G.busy) runQuick(); break;
    case 'run-ai': if (!G.busy) runAi(); break;
    case 'save-res': saveResult(+t.dataset.i); break;
    case 'edit-res': {
      readSuggestNote();
      const i = +t.dataset.i;
      const r = G.results[i];
      openOutfit(null, { parts: r.parts, name: r.name, occ: G.resultOcc ? [G.resultOcc] : [], weather: G.resultWeather ? [G.resultWeather] : [], note: r.reason, fromSuggest: i });
      break;
    }
  }
}

// ================== Xếp vali: danh sách chuyến ==================
const SUITCASE = '<svg viewBox="0 0 48 48"><rect x="9" y="14" width="30" height="26" rx="4"/><path d="M18 14v-4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4M18 22v10M30 22v10M15 40v2M33 40v2"/></svg>';
const getTrip = () => S.trips.find((x) => x.id === S.tripId);
setNeedLabel((r) => `${dayLabel(r.date)} (${occName(r.occ)})`);
function shortDate(s) { const [, m, d] = s.split('-'); return `${d}/${m}`; }
function tripTotals(t) {
  if (!t.plan) return null;
  const keys = [...packedItems(t.plan).filter((id) => getItem(id)).map((id) => 'i:' + id), ...(t.essentials || []).map((e) => 'e:' + e.id)];
  return { total: keys.length, done: keys.filter((k) => t.packed[k]).length };
}
async function saveTrip(t) {
  t.updatedAt = Date.now();
  await db.put('trips', t);
}

function renderTrips() {
  if (S.tripId && getTrip()) return renderTrip();
  S.tripId = null;
  const list = [...S.trips].sort((a, b) => a.start.localeCompare(b.start));
  $app.innerHTML = `
    <div class="top"><h1>Xếp vali</h1><span class="count">${list.length ? list.length + ' chuyến' : ''}</span></div>
    <div class="duo">
      <button class="btn" data-act="trip-new">${ICON.plus} Chuyến đi mới</button>
      <button class="btn ghost" data-act="ess-template">Đồ dùng của tôi</button>
    </div>
    ${list.length ? list.map((t) => {
      const tt = tripTotals(t);
      const pct = tt && tt.total ? Math.round((tt.done / tt.total) * 100) : 0;
      return `<button class="trip-card" data-trip="${t.id}">
        <b>${esc(t.name)}</b>
        <span>${esc(t.place.name)} · ${shortDate(t.start)} – ${shortDate(t.end)} · ${t.days.length} ngày</span>
        ${tt ? `<div class="bar"><i style="width:${pct}%"></i></div><small>${tt.done === tt.total && tt.total ? 'Đã xếp đủ' : `Đã xếp ${tt.done}/${tt.total} món`}</small>` : '<small>Chưa lên danh sách vali</small>'}
      </button>`;
    }).join('') : `<div class="empty" style="padding-top:20px"><div class="art">${SUITCASE}</div><h2>Chưa có chuyến đi nào</h2>
      <p>Nhập nơi đến và ngày đi. App lấy thời tiết, chọn ít món nhất mà phối được nhiều bộ, rồi lập danh sách để bạn đánh dấu khi xếp.</p></div>`}`;
}

// ================== Xếp vali: tạo chuyến mới ==================
function openNewTrip() {
  const today = new Date();
  const s = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7);
  const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 3);
  NT = { q: '', results: [], place: null, start: isoDate(s), end: isoDate(e), msg: '' };
  $sheet.innerHTML = `
    <div class="panel" role="dialog" aria-modal="true" aria-labelledby="nt-title">
      <header><button data-act="close">Hủy</button><h2 id="nt-title">Chuyến đi mới</h2><button data-act="create">Tạo</button></header>
      <div class="body">
        <div class="field"><label for="nt-q">Bạn đi đâu?</label><input type="text" id="nt-q" placeholder="Ví dụ: Đà Lạt, Seoul, Bangkok" autocomplete="off"></div>
        <div id="nt-places"></div>
        <div class="field two">
          <div><label for="nt-start">Ngày đi</label><input type="date" id="nt-start" value="${NT.start}"></div>
          <div><label for="nt-end">Ngày về</label><input type="date" id="nt-end" value="${NT.end}"></div>
        </div>
        <div class="field"><label for="nt-name">Tên chuyến <span class="hint">(để trống app tự đặt)</span></label><input type="text" id="nt-name" placeholder="Ví dụ: Đà Lạt cùng bạn thân"></div>
        <p class="note warn" id="nt-msg"></p>
        <div class="actions"><button class="btn block" data-act="create">Tạo chuyến đi</button></div>
      </div>
    </div>`;
  showSheet('trip-new');
  renderPlaces();
}

function renderPlaces() {
  const el = document.getElementById('nt-places');
  if (!el) return;
  if (NT.place) {
    el.innerHTML = `<div class="place on"><b>${esc(NT.place.name)}</b><span>${esc(NT.place.sub)}</span><button class="chip" data-act="place-clear">Đổi</button></div>`;
  } else if (NT.searching) {
    el.innerHTML = '<div class="busy-row" style="padding:4px 0 16px"><span class="spin"></span>Đang tìm…</div>';
  } else {
    el.innerHTML = NT.results.map((p, i) => `<button class="place" data-place="${i}"><b>${esc(p.name)}</b><span>${esc(p.sub)}</span></button>`).join('')
      + (NT.msg ? `<p class="note">${esc(NT.msg)}</p>` : '');
  }
}

let placeTimer;
$sheet.addEventListener('input', (ev) => {
  if (sheetMode !== 'trip-new' || ev.target.id !== 'nt-q') return;
  clearTimeout(placeTimer);
  const q = ev.target.value.trim();
  NT.place = null;
  if (q.length < 2) { NT.results = []; NT.msg = ''; renderPlaces(); return; }
  placeTimer = setTimeout(async () => {
    NT.searching = true; renderPlaces();
    try {
      NT.results = await searchPlace(q);
      NT.msg = NT.results.length ? '' : 'Không thấy địa điểm này. Thử gõ tên khác, có thể bằng tiếng Anh.';
    } catch {
      NT.results = []; NT.msg = 'Không tìm được lúc này. Bạn kiểm tra mạng nhé.';
    }
    NT.searching = false;
    if (sheetMode === 'trip-new') renderPlaces();
  }, 450);
});

async function createTrip() {
  const msg = document.getElementById('nt-msg');
  const start = document.getElementById('nt-start').value;
  const end = document.getElementById('nt-end').value;
  if (!NT.place) { msg.textContent = 'Bạn gõ nơi đến rồi chọn một địa điểm trong danh sách nhé.'; return; }
  if (!start || !end || end < start) { msg.textContent = 'Ngày về phải bằng hoặc sau ngày đi.'; return; }
  const dates = daysBetween(start, end, 30);
  const t = {
    id: uid(),
    name: document.getElementById('nt-name').value.trim() || NT.place.name,
    place: NT.place, start, end: dates[dates.length - 1],
    days: dates.map((date) => ({ date, occ: ['daopho'], weather: 'mat', w: null, manual: false })),
    sleep: true, plan: null, packed: {}, essentials: null, createdAt: Date.now(), updatedAt: Date.now(),
  };
  await saveTrip(t);
  S.trips.push(t);
  S.tripId = t.id;
  NT = null;
  hideSheet();
  render();
  window.scrollTo(0, 0);
  loadTripWeather(t);
}

function newTripClick(ev) {
  if (ev.target === $sheet) { hideSheet(); return; }
  const t = ev.target.closest('button');
  if (!t || !NT) return;
  if (t.dataset.place) { NT.place = NT.results[+t.dataset.place]; document.getElementById('nt-q').value = NT.place.name; renderPlaces(); return; }
  if (t.dataset.act === 'place-clear') { NT.place = null; renderPlaces(); document.getElementById('nt-q').focus(); return; }
  if (t.dataset.act === 'close') hideSheet();
  if (t.dataset.act === 'create') createTrip();
}

async function loadTripWeather(t) {
  wx[t.id] = 'loading';
  if (S.tripId === t.id) render();
  try {
    const data = await fetchWeather(t.place.lat, t.place.lon, t.days.map((d) => d.date));
    for (const d of t.days) {
      const w = data[d.date];
      if (!w) continue;
      d.w = w;
      if (!d.manual) d.weather = tempToWeather(w.tmax);
    }
    if (t.plan) t.planStale = true;
    delete wx[t.id];
    await saveTrip(t);
  } catch (e) {
    console.error(e);
    wx[t.id] = 'error';
  }
  if (S.tab === 'trips' && S.tripId === t.id && sheetMode === null) render();
}

// ================== Xếp vali: trang một chuyến đi ==================
function renderTrip() {
  const t = getTrip();
  const state = wx[t.id];
  const days = t.days.map((d, i) => {
    const w = d.w;
    const info = w
      ? `${wmoText(w.code)} · ${Math.round(w.tmin)}–${Math.round(w.tmax)}°C${w.rain != null && w.rain >= 30 ? ` · mưa ${w.rain}%` : ''}${w.est ? ' · ước tính' : ''}`
      : state === 'loading' ? 'Đang lấy thời tiết…' : '';
    return `<div class="day">
      <div class="day-head"><b>${dayLabel(d.date)}</b><span>${info}</span></div>
      <div class="chips sm">${WEATHER.map((o) => `<button class="chip ${d.weather === o.id ? 'on' : ''}" data-dw="${i}" data-v="${o.id}">${o.name.replace('Trời ', '')}</button>`).join('')}</div>
      <div class="chips sm">${TRIP_OCC.map((id) => `<button class="chip ${d.occ.includes(id) ? 'on' : ''}" data-do="${i}" data-v="${id}">${occName(id)}</button>`).join('')}</div>
    </div>`;
  }).join('');
  const anyEst = t.days.some((d) => d.w && d.w.est);

  $app.innerHTML = `
    <button class="back" data-act="trip-back">‹ Các chuyến đi</button>
    <div class="top" style="margin-top:2px"><h1>${esc(t.name)}</h1></div>
    <p class="sub">${esc(t.place.name)}${t.place.sub ? ', ' + esc(t.place.sub) : ''} · ${shortDate(t.start)} – ${shortDate(t.end)} · ${t.days.length} ngày</p>

    <div class="section-title">Lịch trình và thời tiết</div>
    <p class="note" style="margin:-4px 0 12px">Mỗi ngày chọn những việc bạn sẽ làm. Mỗi việc là một bộ đồ, ví dụ ngày đi biển, tối đi tiệc là 2 bộ.</p>
    ${state === 'error' ? '<p class="note warn">Chưa lấy được thời tiết. Bạn tự chọn nóng, mát, lạnh cho từng ngày, hoặc <button class="link" data-act="trip-weather">thử lại</button>.</p>' : ''}
    ${anyEst ? '<p class="note" style="margin:-4px 0 12px">Ngày còn xa nên app ước tính theo thời tiết cùng kỳ năm ngoái.</p>' : ''}
    <div class="days">${days}</div>
    <div class="switch-row" style="margin:14px 0">
      <span>Mang đồ ngủ<small>Lấy từ nhóm "Đồ ngủ, mặc nhà" trong tủ đồ</small></span>
      <button class="switch ${t.sleep ? 'on' : ''}" data-act="trip-sleep" aria-label="Mang đồ ngủ"></button>
    </div>
    ${t.plan && t.planStale ? '<p class="note warn">Lịch trình hoặc thời tiết vừa thay đổi. Bấm nút dưới để chọn lại đồ cho khớp.</p>' : ''}
    <button class="btn block" data-act="trip-plan">${ICON.suitcase || ''}${t.plan ? 'Chọn lại đồ cho chuyến đi' : 'Lên danh sách vali'}</button>
    ${t.plan ? renderPlan(t) : ''}
    <div style="margin-top:28px"><button class="btn danger block" data-act="trip-delete">Xóa chuyến đi</button></div>`;
}

function renderPlan(t) {
  const p = t.plan;
  const ids = packedItems(p).filter((id) => getItem(id));
  const clothes = ids.map(getItem).sort((a, b) => CATS.findIndex((c) => c.id === a.cat) - CATS.findIndex((c) => c.id === b.cat));
  const nOut = p.assign.filter((r) => r.parts).length;
  const tt = tripTotals(t);
  const all = tt.total && tt.done === tt.total;
  const row = (key, label, sub, thumb, rmAttr) => `
    <div class="check ${t.packed[key] ? 'done' : ''}">
      <button class="box" data-check="${key}" aria-label="Đánh dấu đã xếp">${t.packed[key] ? '✓' : ''}</button>
      ${thumb ? `<span class="mini"><img src="${thumb}" alt=""></span>` : ''}
      <button class="lbl" data-check="${key}"><span>${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</button>
      ${rmAttr ? `<button class="rm" ${rmAttr} aria-label="Bỏ khỏi danh sách">✕</button>` : ''}
    </div>`;
  const groups = {};
  (t.essentials || []).forEach((e) => (groups[e.group] = groups[e.group] || []).push(e));
  const added = new Set(p.added || []);

  return `
    <div class="stat">
      <div><b>${clothes.length}</b><span>món quần áo, giày, túi</span></div>
      <div class="arrow">→</div>
      <div><b>${nOut}</b><span>bộ cho ${t.days.length} ngày</span></div>
    </div>
    ${p.warnings.length ? `<div class="warns">${p.warnings.map((w) => `<p>${esc(w)}</p>`).join('')}</div>` : ''}

    <div class="section-title">Mặc gì mỗi ngày</div>
    <div class="strip plan-strip">
      ${p.assign.map((r, i) => `<div class="plan-day">
        ${r.parts ? collage(r.parts) : '<div class="collage"><span class="collage-empty">Chưa có bộ</span></div>'}
        <b>${dayLabel(r.date)}</b><span>${occName(r.occ)}</span>
        ${r.parts ? `<button class="chip" data-alt="${i}">Đổi bộ khác</button>` : ''}
      </div>`).join('')}
    </div>

    <div class="section-title" id="checklist">Danh sách xếp vali <small>${tt.done}/${tt.total}</small></div>
    <div class="bar big"><i style="width:${tt.total ? Math.round((tt.done / tt.total) * 100) : 0}%"></i></div>
    ${all ? '<div class="all-done">Đã xếp đủ, không sót món nào. Chúc bạn đi vui!</div>' : ''}
    <div class="group-title">Quần áo, giày, túi</div>
    <div class="list checks">
      ${clothes.map((it) => row('i:' + it.id, it.name, [catName(it.cat), it.wrinkle ? 'dễ nhăn: cuộn tròn hoặc để trên cùng' : ''].filter(Boolean).join(' · '), imgUrl(it), added.has(it.id) ? `data-rm-item="${it.id}"` : '')).join('')}
    </div>
    <button class="btn ghost block" data-act="trip-add-item" style="margin:-8px 0 18px">${ICON.plus} Thêm món từ tủ đồ</button>
    ${Object.entries(groups).map(([g, list]) => `
      <div class="group-title">${esc(g)}</div>
      <div class="list checks">${list.map((e) => row('e:' + e.id, e.name, '', '', `data-rm-ess="${e.id}"`)).join('')}
        ${S.essOpen === g ? essAddBox(false) : `<button class="ess-open" data-ess-open="${esc(g)}">${ICON.plus} Thêm vào ${esc(g)}</button>`}
      </div>`).join('')}
    ${S.essOpen === '__new__' ? `<div class="group-title">Nhóm mới</div><div class="list checks">${essAddBox(true)}</div>`
      : '<button class="btn ghost block" data-ess-open="__new__" style="margin-bottom:10px">' + ICON.plus + ' Tạo nhóm mới</button>'}
    <p class="note">Bấm ✕ chỉ bỏ món khỏi chuyến này. Muốn sửa danh sách cho mọi chuyến sau, vào <button class="link" data-act="ess-template">Đồ dùng của tôi</button>.</p>`;
}

function essAddBox(newGroup) {
  return `<div class="ess-add">
    ${newGroup ? '<input type="text" id="ess-group" placeholder="Tên nhóm, ví dụ: Đồ cho con" autocomplete="off" enterkeyhint="next">' : ''}
    <div class="search" style="margin:0">
      <input type="text" id="ess-new" placeholder="${newGroup ? 'Món đầu tiên' : 'Tên món, ví dụ: máy ảnh'}" autocomplete="off" enterkeyhint="done">
      <button class="btn" data-act="ess-add" style="height:42px">Thêm</button>
    </div>
    <div class="ess-opts">
      <button class="chip ${S.essRemember ? 'on' : ''}" data-act="ess-remember">${S.essRemember ? '✓ ' : ''}Nhớ cho các chuyến sau</button>
      <button class="link" data-act="ess-cancel">Hủy</button>
    </div>
  </div>`;
}

const essTemplate = () => S.essT || BASE_ESSENTIALS;
async function saveEssTemplate(t) {
  S.essT = t;
  await db.setSetting('essTemplate', t);
}
// Thêm một món vào danh sách của tôi (không trùng)
async function rememberEss(group, name) {
  const t = essTemplate().map((g) => ({ group: g.group, names: [...g.names] }));
  let g = t.find((x) => x.group === group);
  if (!g) t.push((g = { group, names: [] }));
  if (!g.names.some((n) => n.toLowerCase() === name.toLowerCase())) g.names.push(name);
  await saveEssTemplate(t);
}

function buildPlan(t) {
  const needs = t.days.flatMap((d) => d.occ.map((occ) => ({ date: d.date, occ, weather: d.weather })));
  const coolEvening = t.days.some((d) => (d.w && d.w.tmin < 18) || d.weather === 'lanh');
  const plan = planTrip(S.items, needs, { sleep: t.sleep, coolEvening });
  plan.added = (t.plan && t.plan.added) || [];
  t.plan = plan;
  t.planStale = false;
  if (!t.essentials) {
    const rainy = t.days.some((d) => d.w && d.w.rain >= 50);
    t.essentials = defaultEssentials(t.days.length, rainy, t.days.some((d) => d.occ.includes('dibien')), essTemplate());
  }
}

async function tripClick(t) {
  const trip = getTrip();
  if (t.dataset.trip) { S.tripId = t.dataset.trip; render(); window.scrollTo(0, 0); const tr = getTrip(); if (tr && !tr.days.some((d) => d.w)) loadTripWeather(tr); return true; }
  switch (t.dataset.act) {
    case 'trip-new': openNewTrip(); return true;
    case 'ess-template': openEssEdit(); return true;
    case 'trip-back': S.tripId = null; S.essOpen = null; render(); window.scrollTo(0, 0); return true;
  }
  if (!trip) return false;
  if (t.dataset.dw) {
    const d = trip.days[+t.dataset.dw];
    d.weather = t.dataset.v; d.manual = true;
    if (trip.plan) trip.planStale = true;
    await saveTrip(trip); render(); return true;
  }
  if (t.dataset.do) {
    const d = trip.days[+t.dataset.do];
    const v = t.dataset.v;
    if (d.occ.includes(v)) {
      if (d.occ.length === 1) { toast('Mỗi ngày cần ít nhất một việc'); return true; }
      d.occ = d.occ.filter((x) => x !== v);
    } else d.occ.push(v);
    if (trip.plan) trip.planStale = true;
    await saveTrip(trip); render(); return true;
  }
  if (t.dataset.alt) {
    const ok = alternative(S.items, trip.plan, +t.dataset.alt);
    if (!ok) toast('Không còn cách phối khác cho dịp này');
    await saveTrip(trip); render(); return true;
  }
  if (t.dataset.check) {
    const k = t.dataset.check;
    trip.packed[k] = !trip.packed[k];
    if (!trip.packed[k]) delete trip.packed[k];
    await saveTrip(trip); render();
    const tt = tripTotals(trip);
    if (tt.total && tt.done === tt.total) toast('Đã xếp đủ, không sót món nào!');
    return true;
  }
  if (t.dataset.essOpen) {
    S.essOpen = t.dataset.essOpen;
    S.essRemember = true;
    render();
    document.getElementById(S.essOpen === '__new__' ? 'ess-group' : 'ess-new')?.focus();
    return true;
  }
  if (t.dataset.rmEss) {
    trip.essentials = trip.essentials.filter((e) => e.id !== t.dataset.rmEss);
    delete trip.packed['e:' + t.dataset.rmEss];
    await saveTrip(trip); render(); return true;
  }
  if (t.dataset.rmItem) {
    trip.plan.added = trip.plan.added.filter((x) => x !== t.dataset.rmItem);
    delete trip.packed['i:' + t.dataset.rmItem];
    await saveTrip(trip); render(); return true;
  }
  switch (t.dataset.act) {
    case 'trip-weather': loadTripWeather(trip); return true;
    case 'trip-sleep':
      trip.sleep = !trip.sleep;
      if (trip.plan) trip.planStale = true;
      await saveTrip(trip); render(); return true;
    case 'trip-plan': {
      if (!S.items.length) { toast('Tủ đồ đang trống. Thêm đồ vào tủ trước nhé.'); return true; }
      buildPlan(trip);
      await saveTrip(trip); render();
      document.querySelector('.stat')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return true;
    }
    case 'ess-add': addEssential(trip); return true;
    case 'ess-remember': S.essRemember = !S.essRemember; t.classList.toggle('on', S.essRemember); t.textContent = (S.essRemember ? '✓ ' : '') + 'Nhớ cho các chuyến sau'; return true;
    case 'ess-cancel': S.essOpen = null; render(); return true;
    case 'trip-add-item': openTripAdd(); return true;
    case 'trip-delete':
      if (!confirm(`Xóa chuyến "${trip.name}"? Đồ trong tủ vẫn giữ nguyên.`)) return true;
      await db.del('trips', trip.id);
      S.trips = S.trips.filter((x) => x.id !== trip.id);
      S.tripId = null; render(); toast('Đã xóa chuyến đi');
      return true;
  }
  return false;
}

async function addEssential(trip) {
  const inp = document.getElementById('ess-new');
  const name = inp && inp.value.trim().replace(/\s+/g, ' ');
  let group = S.essOpen;
  if (group === '__new__') {
    group = (document.getElementById('ess-group')?.value || '').trim().replace(/\s+/g, ' ');
    if (!group) { toast('Bạn đặt tên cho nhóm mới nhé'); document.getElementById('ess-group')?.focus(); return; }
  }
  if (!group) return;
  if (!name) { inp?.focus(); return; }
  if (trip.essentials.some((e) => e.group === group && e.name.toLowerCase() === name.toLowerCase())) { toast('Món này đã có trong nhóm'); return; }
  trip.essentials.push({ id: 'u' + uid(), group, name });
  if (S.essRemember) await rememberEss(group, name);
  await saveTrip(trip);
  S.essOpen = group; // giữ ô mở để thêm tiếp món khác vào cùng nhóm
  render();
  toast(S.essRemember ? 'Đã thêm, các chuyến sau cũng có món này' : 'Đã thêm cho chuyến này');
  document.getElementById('ess-new')?.focus();
}
$app.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter') return;
  if (ev.target.id === 'ess-group') { ev.preventDefault(); document.getElementById('ess-new')?.focus(); }
  if (ev.target.id === 'ess-new') { ev.preventDefault(); const tr = getTrip(); if (tr) addEssential(tr); }
});

// ================== Đồ dùng của tôi (danh sách gốc cho mọi chuyến sau) ==================
let EE = null; // bản đang sửa

function openEssEdit() {
  EE = essTemplate().map((g) => ({ group: g.group, names: [...g.names] }));
  showSheet('ess-edit');
  renderEssEdit();
}

function renderEssEdit(focus) {
  if (!EE) return;
  const scroll = document.querySelector('#sheet .body')?.scrollTop || 0;
  $sheet.innerHTML = `
    <div class="panel tall" role="dialog" aria-modal="true" aria-labelledby="ee-title">
      <header><button data-act="close">Xong</button><h2 id="ee-title">Đồ dùng của tôi</h2><span style="width:64px"></span></header>
      <div class="body">
        <p class="note" style="margin:0 0 6px">Chuyến đi mới sẽ có sẵn các món dưới đây. Những chuyến đã tạo vẫn giữ danh sách cũ.</p>
        <p class="note" style="margin:0 0 6px">App vẫn tự thêm ô hoặc áo mưa khi trời mưa, khăn khi có lịch đi biển, bột giặt khi đi từ 5 ngày. Số đồ lót và tất được tính theo số ngày.</p>
        ${EE.map((g, gi) => `
          <div class="ee-head"><span class="group-title">${esc(g.group)}</span><button class="link danger" data-tg-del="${gi}">Xóa nhóm</button></div>
          <div class="list checks">
            ${g.names.map((n, ii) => `<div class="check"><span class="lbl"><span>${esc(n)}</span></span><button class="rm" data-ti-del="${gi}:${ii}" aria-label="Xóa ${esc(n)}">✕</button></div>`).join('')}
            <div class="ess-add"><div class="search" style="margin:0">
              <input type="text" data-tg-input="${gi}" placeholder="Thêm vào ${esc(g.group)}" autocomplete="off" enterkeyhint="done">
              <button class="btn" data-tg-add="${gi}" style="height:42px">Thêm</button>
            </div></div>
          </div>`).join('')}
        <div class="group-title">Nhóm mới</div>
        <div class="search">
          <input type="text" id="tg-new" placeholder="Tên nhóm, ví dụ: Đồ cho con" autocomplete="off" enterkeyhint="done">
          <button class="btn" data-act="tg-new" style="height:42px">Tạo</button>
        </div>
        <button class="btn ghost block" data-act="tg-reset" style="margin-top:18px">Quay về danh sách gốc của app</button>
      </div>
    </div>`;
  const body = document.querySelector('#sheet .body');
  if (body) body.scrollTop = scroll;
  if (focus) focus();
}

async function essEditAdd(gi) {
  const inp = $sheet.querySelector(`[data-tg-input="${gi}"]`);
  const name = (inp?.value || '').trim().replace(/\s+/g, ' ');
  if (!name) { inp?.focus(); return; }
  const g = EE[gi];
  if (g.names.some((n) => n.toLowerCase() === name.toLowerCase())) { toast('Món này đã có trong nhóm'); return; }
  g.names.push(name);
  await saveEssTemplate(EE.map((x) => ({ group: x.group, names: [...x.names] })));
  renderEssEdit(() => $sheet.querySelector(`[data-tg-input="${gi}"]`)?.focus());
}

async function essEditNewGroup() {
  const inp = document.getElementById('tg-new');
  const name = (inp?.value || '').trim().replace(/\s+/g, ' ');
  if (!name) { inp?.focus(); return; }
  if (EE.some((g) => g.group.toLowerCase() === name.toLowerCase())) { toast('Đã có nhóm tên này'); return; }
  EE.push({ group: name, names: [] });
  await saveEssTemplate(EE.map((x) => ({ group: x.group, names: [...x.names] })));
  const gi = EE.length - 1;
  renderEssEdit(() => $sheet.querySelector(`[data-tg-input="${gi}"]`)?.focus());
}

async function essEditClick(ev) {
  if (ev.target === $sheet) { EE = null; hideSheet(); render(); return; }
  const t = ev.target.closest('button');
  if (!t || !EE) return;
  if (t.dataset.tgAdd !== undefined) return essEditAdd(+t.dataset.tgAdd);
  if (t.dataset.tiDel) {
    const [gi, ii] = t.dataset.tiDel.split(':').map(Number);
    EE[gi].names.splice(ii, 1);
    await saveEssTemplate(EE.map((x) => ({ group: x.group, names: [...x.names] })));
    renderEssEdit();
    return;
  }
  if (t.dataset.tgDel !== undefined) {
    const g = EE[+t.dataset.tgDel];
    if (g.names.length && !confirm(`Xóa nhóm "${g.group}" cùng ${g.names.length} món trong nhóm?`)) return;
    EE.splice(+t.dataset.tgDel, 1);
    await saveEssTemplate(EE.map((x) => ({ group: x.group, names: [...x.names] })));
    renderEssEdit();
    return;
  }
  switch (t.dataset.act) {
    case 'close': EE = null; hideSheet(); render(); break;
    case 'tg-new': essEditNewGroup(); break;
    case 'tg-reset':
      if (!confirm('Quay về danh sách gốc của app? Các món bạn tự thêm vào danh sách sẽ mất (các chuyến đã tạo không bị ảnh hưởng).')) break;
      S.essT = null;
      await db.setSetting('essTemplate', null);
      EE = BASE_ESSENTIALS.map((g) => ({ group: g.group, names: [...g.names] }));
      renderEssEdit();
      toast('Đã quay về danh sách gốc');
      break;
  }
}
$sheet.addEventListener('keydown', (ev) => {
  if (sheetMode !== 'ess-edit' || ev.key !== 'Enter') return;
  if (ev.target.dataset.tgInput !== undefined) { ev.preventDefault(); essEditAdd(+ev.target.dataset.tgInput); }
  else if (ev.target.id === 'tg-new') { ev.preventDefault(); essEditNewGroup(); }
});


// Thêm món ngoài gợi ý, ví dụ một áo dự phòng
function openTripAdd() {
  const trip = getTrip();
  const inList = new Set(packedItems(trip.plan));
  const rest = S.items.filter((i) => !inList.has(i.id)).sort((a, b) => CATS.findIndex((c) => c.id === a.cat) - CATS.findIndex((c) => c.id === b.cat));
  $sheet.innerHTML = `
    <div class="panel tall" role="dialog" aria-modal="true" aria-labelledby="ta-title">
      <header><button data-act="close">Xong</button><h2 id="ta-title">Thêm món vào vali</h2><span style="width:64px"></span></header>
      <div class="body">
        ${rest.length ? `<p class="note" style="margin:0 0 12px">Chạm vào món muốn mang thêm.</p><div class="grid">${rest.map((it) => `<button class="card" data-add="${it.id}"><div class="ph ${it.useCutout && it.cutout ? '' : 'nopad'}"><img src="${imgUrl(it)}" alt="" class="${it.useCutout && it.cutout ? '' : 'full'}"></div><div class="nm">${esc(it.name)}</div></button>`).join('')}</div>`
          : '<p class="note">Mọi món trong tủ đồ đều đã có trong vali.</p>'}
      </div>
    </div>`;
  showSheet('trip-add');
}
async function tripAddClick(ev) {
  const trip = getTrip();
  if (ev.target === $sheet) { hideSheet(); render(); return; }
  const t = ev.target.closest('button');
  if (!t || !trip) return;
  if (t.dataset.act === 'close') { hideSheet(); render(); return; }
  if (t.dataset.add) {
    trip.plan.added = [...(trip.plan.added || []), t.dataset.add];
    await saveTrip(trip);
    t.remove();
    toast('Đã thêm vào vali');
  }
}

// ================== Sao lưu, khôi phục, cài đặt lên iPhone ==================
const isStandalone = () => navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
const INSTALL_STEPS = `<ol class="steps">
  <li>Mở trang này bằng <b>Safari</b> (không dùng Chrome hay Zalo).</li>
  <li>Bấm nút <b>Chia sẻ</b> (ô vuông có mũi tên đi lên) ở thanh dưới cùng.</li>
  <li>Kéo xuống, chọn <b>Thêm vào MH chính</b>, rồi bấm <b>Thêm</b>.</li>
  <li>Từ nay mở app bằng biểu tượng <b>Tủ Đồ</b> trên màn hình chính. Dữ liệu được giữ an toàn hơn.</li>
</ol>`;
const BK = { file: null, busy: false, msg: '' };
const mb = (n) => (n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1).replace('.', ',') + ' MB');

function backupBox() {
  if (BK.busy) return `<div class="busy-row" style="padding:4px 0"><span class="spin"></span><span id="bk-progress">${esc(BK.msg)}</span></div>`;
  if (BK.file) return `<p style="margin:0 0 10px">Bản sao lưu đã sẵn sàng (${mb(BK.file.size)}).</p>
    <button class="btn block" data-act="backup-save">Lưu file sao lưu</button>
    <small style="margin-top:8px">Trên iPhone, chọn <b>Lưu vào Tệp</b> rồi chọn iCloud Drive để file không mất khi đổi máy.</small>`;
  return `<button class="btn block" data-act="backup-make">Tạo bản sao lưu</button>
    <small style="margin-top:8px">Gồm toàn bộ ảnh, bộ phối (kể cả ảnh thử lên người) và chuyến đi. Không gồm mã khóa AI.</small>`;
}
function refreshBackupBox() {
  const el = document.getElementById('backup-box');
  if (el) el.innerHTML = backupBox();
}

async function makeBackupNow() {
  const { makeBackup } = await import('./backup.js');
  BK.busy = true; BK.msg = 'Đang đóng gói…'; refreshBackupBox();
  try {
    BK.file = await makeBackup((i, n) => {
      BK.msg = `Đang đóng gói ảnh ${i}/${n}…`;
      const p = document.getElementById('bk-progress');
      if (p) p.textContent = BK.msg;
    });
  } catch (e) {
    console.error(e);
    toast('Chưa tạo được bản sao lưu. Bạn thử lại nhé.');
  }
  BK.busy = false;
  refreshBackupBox();
}

async function saveBackupFile() {
  const f = BK.file;
  if (!f) return;
  let ok = false;
  try {
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      await navigator.share({ files: [f], title: 'Sao lưu Tủ Đồ' });
      ok = true;
    }
  } catch (e) {
    if (e.name === 'AbortError') return; // người dùng bấm hủy
  }
  if (!ok) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    ok = true;
  }
  await db.setSetting('lastBackup', Date.now());
  BK.file = null;
  toast('Đã lưu file sao lưu');
  renderSettings();
}

const $restorePicker = document.createElement('input');
$restorePicker.type = 'file';
$restorePicker.accept = 'application/json,.json';
$restorePicker.hidden = true;
document.body.appendChild($restorePicker);
$restorePicker.addEventListener('change', async () => {
  const file = $restorePicker.files[0];
  if (!file) return;
  const msg = document.getElementById('backup-msg');
  const say = (t, warn) => { if (msg) { msg.textContent = t; msg.className = 'note' + (warn ? ' warn' : ''); } };
  const { readBackup, restoreBackup } = await import('./backup.js');
  let data;
  try { data = await readBackup(file); } catch (e) { say(e.message, true); return; }
  const c = data.counts || { items: data.items.length, outfits: (data.outfits || []).length, trips: (data.trips || []).length };
  const when = data.createdAt ? new Date(data.createdAt).toLocaleDateString('vi-VN') : '';
  if (!confirm(`File sao lưu ${when ? 'ngày ' + when + ' ' : ''}có ${c.items} món, ${c.outfits} bộ phối, ${c.trips} chuyến đi.\nKhôi phục vào app? Dữ liệu đang có vẫn được giữ.`)) return;
  try {
    await restoreBackup(data, (i, n) => say(`Đang khôi phục ảnh ${i}/${n}…`));
    S.items = await db.all('items');
    S.outfits = await db.all('outfits');
    S.trips = await db.all('trips');
    S.essT = await db.getSetting('essTemplate', null);
    say(`Đã khôi phục ${c.items} món, ${c.outfits} bộ phối, ${c.trips} chuyến đi.`);
    toast('Khôi phục xong');
  } catch (e) {
    console.error(e);
    say('Khôi phục bị gián đoạn, có thể do máy hết bộ nhớ. Phần đã khôi phục vẫn được giữ.', true);
  }
});

// Lời nhắc ở đầu trang Tủ đồ: cài app lên màn hình chính, hoặc đã lâu chưa sao lưu
async function renderBanner() {
  const el = document.getElementById('closet-banner');
  if (!el) return;
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let html = '';
  if (isIOS && !isStandalone() && !(await db.getSetting('hideInstall', false))) {
    html = `<div class="banner"><div><b>Cài Tủ Đồ lên màn hình chính</b><span>Bấm nút Chia sẻ của Safari, chọn "Thêm vào MH chính". Dữ liệu sẽ được giữ an toàn hơn.</span></div><button data-act="hide-install" aria-label="Ẩn">✕</button></div>`;
  } else if (S.items.length >= 5) {
    const last = await db.getSetting('lastBackup', 0);
    const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
    if (days === null || days >= 14) {
      html = `<div class="banner"><div><b>${days === null ? 'Bạn chưa sao lưu lần nào' : `Đã ${days} ngày chưa sao lưu`}</b><span>Sao lưu để không mất ảnh khi đổi điện thoại.</span></div><button class="chip on" data-act="go-backup">Sao lưu</button></div>`;
    }
  }
  if (document.getElementById('closet-banner') === el) el.innerHTML = html;
}

// ================== Sự kiện ==================
document.getElementById('tabbar').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-tab]');
  if (!b) return;
  if (b.dataset.tab === 'trips' && S.tab === 'trips') S.tripId = null; // bấm lại tab Vali để về danh sách chuyến
  S.tab = b.dataset.tab;
  window.scrollTo(0, 0);
  render();
});

$app.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button');
  if (!t) return;
  if (t.dataset.cat) { S.cat = t.dataset.cat; render(); return; }
  if (t.dataset.edit) { openEditor(S.items.find((i) => i.id === t.dataset.edit)); return; }
  if (t.dataset.f) {
    const set = S.f[t.dataset.f];
    set.has(t.dataset.v) ? set.delete(t.dataset.v) : set.add(t.dataset.v);
    render();
    return;
  }
  if (S.tab === 'trips' && (await tripClick(t))) return;
  if (t.dataset.outfit) { openOutfit(S.outfits.find((o) => o.id === t.dataset.outfit)); return; }
  if (t.dataset.ocat) { S.ocat = t.dataset.ocat; render(); return; }
  switch (t.dataset.act) {
    case 'suggest': openSuggest(); break;
    case 'backup-make': if (!BK.busy) makeBackupNow(); break;
    case 'backup-save': saveBackupFile(); break;
    case 'restore': $restorePicker.value = ''; $restorePicker.click(); break;
    case 'hide-install': await db.setSetting('hideInstall', true); renderBanner(); break;
    case 'go-backup': S.tab = 'settings'; render(); window.scrollTo(0, 0); break;
    case 'new-outfit': openOutfit(null); break;
    case 'go-closet': S.tab = 'closet'; render(); break;
    case 'ai-connect':
    case 'ai-recheck': {
      const msg = document.getElementById('ai-msg');
      const input = document.getElementById('ai-key');
      const key = input ? input.value : await getKey();
      t.disabled = true;
      msg.className = 'note'; msg.textContent = 'Đang kiểm tra mã khóa…';
      try {
        const models = await connectKey(key);
        await renderSettings();
        const m2 = document.getElementById('ai-msg');
        if (m2) m2.textContent = `Kết nối thành công. Có ${models.length} model AI miễn phí dùng được.`;
      } catch (e) {
        msg.className = 'note warn'; msg.textContent = e.message;
        t.disabled = false;
      }
      break;
    }
    case 'ai-forget':
      if (!confirm('Ngắt kết nối AI? Bạn có thể dán lại mã bất cứ lúc nào.')) break;
      await forgetKey();
      renderSettings();
      break;
    case 'add': openEditor(null); break;
    case 'toggle-filter': S.showFilter = !S.showFilter; render(); break;
    case 'clear-filter': S.f.colors.clear(); S.f.weather.clear(); S.f.occ.clear(); S.q = ''; render(); break;
    case 'toggle-autobg':
      S.autoBg = !S.autoBg;
      await db.setSetting('autoBg', S.autoBg);
      render();
      break;
  }
});

let qTimer;
$app.addEventListener('input', (ev) => {
  if (ev.target.id !== 'q') return;
  clearTimeout(qTimer);
  qTimer = setTimeout(() => {
    S.q = ev.target.value;
    renderClosetBody();
  }, 200);
});

$sheet.addEventListener('click', (ev) => {
  if (sheetMode === 'trip-new') return newTripClick(ev);
  if (sheetMode === 'trip-add') return tripAddClick(ev);
  if (sheetMode === 'ess-edit') return essEditClick(ev);
  if (sheetMode === 'outfit') return outfitClick(ev);
  if (sheetMode === 'tryon') return tryOnClick(ev);
  if (sheetMode === 'suggest') return suggestClick(ev);
  if (ev.target === $sheet) { closeEditor(); return; }
  const t = ev.target.closest('button');
  if (!t || !E) return;
  if (t.dataset.ecat) {
    E.cat = t.dataset.ecat;
    t.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === t));
    return;
  }
  if (t.dataset.e) {
    const set = E[t.dataset.e];
    set.has(t.dataset.v) ? set.delete(t.dataset.v) : set.add(t.dataset.v);
    t.classList.toggle('on', set.has(t.dataset.v));
    return;
  }
  switch (t.dataset.act) {
    case 'close': closeEditor(); break;
    case 'save': saveEditor(); break;
    case 'delete': deleteItem(); break;
    case 'pick': if (!E.busy) { $picker.value = ''; $picker.click(); } break;
    case 'remove-bg': doRemoveBg(); break;
    case 'use-cut': E.useCutout = true; renderPhoto(); break;
    case 'use-orig': E.useCutout = false; renderPhoto(); break;
    case 'toggle-wrinkle': E.wrinkle = !E.wrinkle; t.classList.toggle('on', E.wrinkle); break;
  }
});

$picker.addEventListener('change', () => onPicked($picker.files[0]));

// ================== Khởi động ==================
(async function start() {
  try {
    S.items = await db.all('items');
    S.outfits = await db.all('outfits');
    S.trips = await db.all('trips');
    if (isStandalone()) { try { navigator.storage.persist(); } catch {} }
    S.autoBg = await db.getSetting('autoBg', true);
    S.essT = await db.getSetting('essTemplate', null);
  } catch (e) {
    console.error(e);
    $app.innerHTML = '<div class="empty"><h2>Không mở được kho dữ liệu</h2><p>Nếu bạn đang ở chế độ duyệt web riêng tư, hãy mở lại bằng tab thường.</p></div>';
    return;
  }
  render();
  // Lưu app vào máy để mở được cả khi không có mạng
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
})();
