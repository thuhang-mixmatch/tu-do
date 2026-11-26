// Thử lên người: app ghép ảnh các món của bộ phối thành một tấm có đánh số,
// soạn sẵn câu lệnh. Bạn tự dán ảnh và câu lệnh vào app Gemini (miễn phí).
// App không tự gửi ảnh đi đâu.
const ORDER = ['outer', 'top', 'bottom', 'dress', 'shoes', 'bag'];

/** Danh sách món theo thứ tự đánh số trên ảnh ghép */
export function tryItems(parts, getItem) {
  const ids = [...ORDER.map((k) => parts[k]).filter(Boolean), ...(parts.acc || [])];
  return ids.map(getItem).filter(Boolean);
}

function loadImg(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh')); };
    img.src = url;
  });
}

/** Ghép ảnh các món lên nền trắng, mỗi món một ô, có số và tên bên dưới */
export async function makeItemsImage(items) {
  const n = items.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const CELL = 460, LABEL = 64, GAP = 28, PAD = 36;
  const c = document.createElement('canvas');
  c.width = PAD * 2 + cols * CELL + (cols - 1) * GAP;
  c.height = PAD * 2 + rows * (CELL + LABEL) + (rows - 1) * GAP;
  const g = c.getContext('2d');
  g.fillStyle = '#FFFFFF';
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < n; i++) {
    const it = items[i];
    const x = PAD + (i % cols) * (CELL + GAP);
    const y = PAD + Math.floor(i / cols) * (CELL + LABEL + GAP);
    const blob = it.useCutout && it.cutout ? it.cutout : it.original;
    if (blob) {
      try {
        const img = await loadImg(blob);
        const k = Math.min((CELL - 20) / img.naturalWidth, (CELL - 20) / img.naturalHeight);
        const w = img.naturalWidth * k, h = img.naturalHeight * k;
        g.drawImage(img, x + (CELL - w) / 2, y + (CELL - h) / 2, w, h);
      } catch { /* bỏ qua ảnh lỗi */ }
    }
    g.fillStyle = '#3B2A31';
    g.font = '600 28px -apple-system, "Segoe UI", Roboto, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    let label = `${i + 1}. ${it.name}`;
    while (g.measureText(label).width > CELL - 10 && label.length > 4) label = label.slice(0, -2) + '…';
    g.fillText(label, x + CELL / 2, y + CELL + 14);
  }
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
}

/** Câu lệnh tiếng Việt cho Gemini */
export function buildPrompt(items, { catName, colorName }) {
  const lines = items.map((it, i) => {
    const colors = (it.colors || []).map(colorName).filter(Boolean).join(', ');
    return `${i + 1}. ${it.name} (${catName(it.cat).toLowerCase()}${colors ? ', màu ' + colors.toLowerCase() : ''})`;
  });
  const has = (cat) => items.some((it) => it.cat === cat);
  const num = (cat) => items.map((it, i) => (it.cat === cat ? i + 1 : 0)).filter(Boolean).join(', ');
  const wear = [];
  if (has('khoac')) wear.push(`Món số ${num('khoac')} mặc ngoài cùng.`);
  if (has('giay')) wear.push(`Đi đôi giày số ${num('giay')}.`);
  if (has('tui')) wear.push(`Đeo hoặc cầm túi số ${num('tui')} theo cách tự nhiên nhất với kiểu túi đó.`);
  if (has('phukien')) wear.push(`Đeo phụ kiện số ${num('phukien')} đúng vị trí của nó.`);
  return [
    'Tôi gửi kèm 2 ảnh: một ảnh chụp toàn thân của tôi, và một ảnh ghép các món đồ có đánh số:',
    ...lines,
    '',
    'Hãy tạo một ảnh chân thực cho thấy CHÍNH TÔI đang mặc bộ đồ này:',
    '- Giữ nguyên khuôn mặt, kiểu tóc, màu da, vóc dáng và chiều cao của tôi.',
    '- Giữ đúng màu sắc, họa tiết, chất liệu, độ dài và kiểu dáng của từng món. Không thêm món đồ nào khác.',
    ...wear.map((w) => '- ' + w),
    '- Ảnh toàn thân từ đầu đến chân, đứng tự nhiên, nền đơn giản sáng màu, ánh sáng ban ngày, khung dọc tỉ lệ 3:4.',
  ].join('\n');
}
