// Kết nối AI Google Gemini (gói miễn phí). Chỉ gửi MÔ TẢ chữ của từng món, không gửi ảnh.
// Model nào hết lượt miễn phí thì tự chuyển sang model khác.
import { db } from './db.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

export class AIError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

const version = (n) => parseFloat((n.match(/^gemini-([\d.]+)/) || [0, 0])[1]);
const isLite = (n) => /lite/.test(n);
const isStable = (n) => !/preview/.test(n);
function rank(names) {
  return names
    .filter((n) => /^gemini-[\d.]+-flash/.test(n) && !/(image|tts|audio|live|thinking|exp|embedding|8b)/.test(n))
    .sort((a, b) => (isStable(b) - isStable(a)) || (isLite(a) - isLite(b)) || (version(b) - version(a)) || (a.length - b.length));
}

export async function getKey() {
  return (await db.getSetting('geminiKey', '')) || '';
}

/** Kiểm tra mã khóa và lưu danh sách model dùng được. */
export async function connectKey(key) {
  key = key.trim();
  if (!key) throw new AIError('Bạn chưa dán mã khóa.', 'nokey');
  let res;
  try {
    res = await fetch(`${BASE}/models?pageSize=200&key=${encodeURIComponent(key)}`);
  } catch {
    throw new AIError('Không kết nối được tới Google. Bạn kiểm tra lại mạng.', 'network');
  }
  if (!res.ok) {
    if (res.status === 400 || res.status === 403) throw new AIError('Mã khóa không đúng hoặc chưa được bật. Bạn kiểm tra lại mã vừa dán.', 'key');
    throw new AIError(`Google báo lỗi (${res.status}). Thử lại sau ít phút.`, 'http');
  }
  const data = await res.json();
  const names = (data.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace('models/', ''));
  const models = rank(names);
  if (!models.length) throw new AIError('Mã khóa đúng nhưng chưa có model Gemini nào dùng được.', 'nomodel');
  await db.setSetting('geminiKey', key);
  await db.setSetting('geminiModels', models);
  return models;
}

export async function forgetKey() {
  await db.setSetting('geminiKey', '');
  await db.setSetting('geminiModels', []);
}

function thinking(m) {
  if (/gemini-2\.5/.test(m)) return [{ thinkingBudget: 0 }, null];
  if (/gemini-([3-9]|\d\d)/.test(m)) return [{ thinkingLevel: 'low' }, null];
  return [null];
}

/** Gửi câu hỏi, nhận lại JSON. Lần lượt thử các model cho tới khi có kết quả. */
export async function askJson(prompt, { timeoutMs = 45000 } = {}) {
  const key = await getKey();
  if (!key) throw new AIError('Chưa kết nối AI. Vào Cài đặt để dán mã khóa Gemini miễn phí.', 'nokey');
  const models = (await db.getSetting('geminiModels', [])) || [];
  if (!models.length) throw new AIError('Vào Cài đặt bấm "Kiểm tra" mã khóa Gemini một lần nữa.', 'nomodel');
  const cool = (await db.getSetting('geminiCool', {})) || {};
  const now = Date.now();
  const ready = models.filter((m) => !(cool[m] > now)).slice(0, 8);
  if (!ready.length) throw new AIError('Lượt AI miễn phí đang tạm hết. Bạn dùng "Gợi ý nhanh" hoặc thử lại sau ít phút.', 'quota');

  let lastErr;
  for (const m of ready) {
    for (const th of thinking(m)) {
      const body = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.9 },
      };
      if (th) body.generationConfig.thinkingConfig = th;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      let res, data;
      try {
        res = await fetch(`${BASE}/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal,
        });
        data = await res.json().catch(() => ({}));
      } catch (e) {
        clearTimeout(timer);
        lastErr = new AIError(e.name === 'AbortError' ? 'AI trả lời quá lâu. Bạn thử lại nhé.' : 'Mất kết nối mạng. Kiểm tra mạng rồi thử lại.', 'network');
        break; // thử model khác
      }
      clearTimeout(timer);
      if (res.ok) {
        const text = (data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
        try {
          return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
        } catch {
          lastErr = new AIError('AI trả lời sai định dạng. Bạn bấm thử lại nhé.', 'format');
          break;
        }
      }
      const msg = data?.error?.message || '';
      if (res.status === 400 && /API key/i.test(msg)) throw new AIError('Mã khóa AI không đúng. Vào Cài đặt để dán lại.', 'key');
      if (res.status === 400 && th && /thinking/i.test(msg)) continue; // model này không nhận kiểu "nghĩ nhanh", thử lại không kèm
      if (res.status === 429) {
        const sec = /PerDay/i.test(JSON.stringify(data)) ? 4 * 3600 : 70;
        cool[m] = Date.now() + sec * 1000;
        await db.setSetting('geminiCool', cool);
        lastErr = new AIError('Lượt AI miễn phí đang tạm hết. Bạn dùng "Gợi ý nhanh" hoặc thử lại sau ít phút.', 'quota');
        break;
      }
      lastErr = new AIError(res.status >= 500 ? 'Máy chủ AI đang bận. Thử lại sau vài giây.' : `AI báo lỗi: ${msg || res.status}`, 'http');
      break;
    }
  }
  throw lastErr || new AIError('Chưa gọi được AI. Bạn thử lại nhé.', 'unknown');
}
