// Xóa phông nền ngay trong điện thoại, miễn phí.
// Lần đầu dùng, trình duyệt tải bộ xử lý về (khoảng vài chục MB) rồi giữ lại cho các lần sau.
const LIB_URL = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm';
let libPromise;

function loadLib() {
  if (!libPromise) {
    libPromise = import(LIB_URL).catch((e) => {
      libPromise = null;
      throw e;
    });
  }
  return libPromise;
}

export async function removeBackground(blob, onProgress) {
  const lib = await loadLib();
  const fn = lib.removeBackground || (lib.default && lib.default.removeBackground) || lib.default;
  return fn(blob, {
    model: 'isnet_quint8', // bản gọn nhất (~40 MB), chạy nhanh trên điện thoại
    output: { format: 'image/png' },
    progress: (key, current, total) => onProgress && onProgress(key, current, total),
  });
}
