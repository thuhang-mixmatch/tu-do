// Giữ một bản app trong máy để mở được cả khi không có mạng (ví dụ trên máy bay).
// Mỗi lần sửa app, tăng số phiên bản dưới đây để điện thoại tải bản mới.
const VERSION = 'tu-do-v6';
const LIB_CACHE = 'tu-do-thu-vien';
const SHELL = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/app.js', 'js/db.js', 'js/bg.js', 'js/phoi.js', 'js/ai.js', 'js/vali.js', 'js/backup.js', 'js/thudo.js', 'js/homnay.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
// Thư viện xóa phông nền: tải một lần rồi giữ lại
const LIB_HOSTS = ['cdn.jsdelivr.net', 'staticimgly.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== LIB_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (LIB_HOSTS.includes(url.hostname)) {
    e.respondWith(
      caches.open(LIB_CACHE).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  if (url.origin === self.location.origin) {
    // Có mạng thì lấy bản mới nhất, mất mạng hoặc mạng quá chậm thì dùng bản đã lưu
    e.respondWith(
      caches.open(VERSION).then(async (c) => {
        const cached = await c.match(req, { ignoreSearch: true });
        const net = fetch(req, { cache: 'no-cache' }).then((res) => {
          if (res.ok) c.put(req, res.clone());
          return res;
        });
        if (!cached) return net;
        const timeout = new Promise((r) => setTimeout(() => r(cached), 3000));
        return Promise.race([net.catch(() => cached), timeout]);
      })
    );
  }
});
