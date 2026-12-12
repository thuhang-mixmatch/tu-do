// Sao lưu toàn bộ tủ đồ (kể cả ảnh) ra một file, và khôi phục từ file đó.
// Không đưa mã khóa AI vào file sao lưu.
import { db } from './db.js';

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
async function dataUrlToBlob(url) {
  return (await fetch(url)).blob();
}

export async function makeBackup(onProgress) {
  const [items, rawOutfits, trips, body, wears] = await Promise.all([db.all('items'), db.all('outfits'), db.all('trips'), db.getSetting('bodyPhoto', null), db.all('wears')]);
  // Ảnh thử lên người của từng bộ phối và ảnh toàn thân cũng được đổi sang chữ để nằm trong file
  const outfits = [];
  for (const o of rawOutfits) outfits.push(o.tryon ? { ...o, tryon: await blobToDataUrl(o.tryon) } : o);
  const parts = [
    `{"app":"tu-do","version":1,"createdAt":${Date.now()},"counts":${JSON.stringify({ items: items.length, outfits: outfits.length, trips: trips.length, wears: wears.length })},`,
    `"body":${JSON.stringify(body ? await blobToDataUrl(body) : null)},"essTemplate":${JSON.stringify(await db.getSetting('essTemplate', null))},`,
    `"homePlace":${JSON.stringify(await db.getSetting('homePlace', null))},"wears":${JSON.stringify(wears)},`,
    `"outfits":${JSON.stringify(outfits)},"trips":${JSON.stringify(trips)},"items":[`,
  ];
  for (let i = 0; i < items.length; i++) {
    const { original, cutout, ...rest } = items[i];
    rest.original = original ? await blobToDataUrl(original) : null;
    rest.cutout = cutout ? await blobToDataUrl(cutout) : null;
    parts.push((i ? ',' : '') + JSON.stringify(rest));
    onProgress && onProgress(i + 1, items.length);
  }
  parts.push(']}');
  const d = new Date();
  const name = `tu-do-sao-luu-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  return new File(parts, name, { type: 'application/json' });
}

export async function readBackup(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('File này không đọc được. Bạn chọn đúng file sao lưu của Tủ Đồ nhé.');
  }
  if (!data || data.app !== 'tu-do' || !Array.isArray(data.items)) throw new Error('Đây không phải file sao lưu của Tủ Đồ.');
  return data;
}

/** Gộp bản sao lưu vào dữ liệu hiện có. Món trùng thì lấy theo bản sao lưu. Không xóa gì. */
export async function restoreBackup(data, onProgress) {
  for (let i = 0; i < data.items.length; i++) {
    const it = { ...data.items[i] };
    it.original = it.original ? await dataUrlToBlob(it.original) : null;
    it.cutout = it.cutout ? await dataUrlToBlob(it.cutout) : null;
    await db.put('items', it);
    onProgress && onProgress(i + 1, data.items.length);
  }
  for (const o of data.outfits || []) {
    const rec = { ...o };
    if (typeof rec.tryon === 'string') rec.tryon = await dataUrlToBlob(rec.tryon);
    else delete rec.tryon;
    await db.put('outfits', rec);
  }
  if (data.body) await db.setSetting('bodyPhoto', await dataUrlToBlob(data.body));
  if (Array.isArray(data.essTemplate)) await db.setSetting('essTemplate', data.essTemplate);
  for (const t of data.trips || []) await db.put('trips', t);
  for (const w of data.wears || []) await db.put('wears', w);
  if (data.homePlace) await db.setSetting('homePlace', data.homePlace);
}
