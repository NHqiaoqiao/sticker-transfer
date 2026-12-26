import { dataUriToEntry } from './webdrop.js';

const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15000;

let capturedPaste = null;

function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    binary += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function extFromMime(mime) {
  switch (String(mime || '').toLowerCase()) {
    case 'image/jpeg': return 'jpg';
    case 'image/gif': return 'gif';
    case 'image/webp': return 'webp';
    case 'image/bmp': return 'bmp';
    case 'image/avif': return 'avif';
    case 'image/svg+xml': return 'svg';
    default: return 'png';
  }
}

function sniffImage(bytes, contentType) {
  const u = new Uint8Array(bytes);
  if (u.length < 4) return '';
  const ascii = (start, end) => Array.from(u.slice(start, end)).map((v) => String.fromCharCode(v)).join('');
  if (u[0] === 0x89 && ascii(1, 4) === 'PNG') return 'png';
  if (u[0] === 0xff && u[1] === 0xd8) return 'jpg';
  if (ascii(0, 3) === 'GIF') return 'gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (u[0] === 0x42 && u[1] === 0x4d) return 'bmp';
  if (ascii(4, 8) === 'ftyp' && /avif|avis/.test(ascii(8, 40))) return 'avif';
  const head = new TextDecoder().decode(u.slice(0, 512)).trimStart();
  if (/^<svg[\s>]/i.test(head) || /^<\?xml[^>]*\?>[\s\S]{0,200}<svg/i.test(head)) return 'svg';
  const ct = String(contentType || '').toLowerCase();
  if (/^image\/(png|jpe?g|gif|webp|bmp|avif|svg\+xml)/.test(ct)) return extFromMime(ct.split(';')[0]);
  return '';
}

function nameForRemote(url, ext) {
  let name = '';
  try {
    name = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
  } catch { /* keep fallback */ }
  const stem = name.replace(/\.[a-z0-9]+$/i, '');
  if (!name || /^\d+$/.test(stem) || !/\.[a-z0-9]+$/i.test(name)) {
    return `网页图片_${Date.now().toString(36)}.${ext}`;
  }
  return name.slice(0, 120);
}

function proxiedCandidates(href) {
  const u = new URL(href);
  return [
    href,
    `https://images.weserv.nl/?url=${encodeURIComponent(`${u.host}${u.pathname}${u.search}`)}`,
    `https://corsproxy.io/?url=${encodeURIComponent(href)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(href)}`,
  ];
}

async function fetchOnce(href) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(href, {
      signal: controller.signal,
      redirect: 'follow',
      credentials: 'omit',
      headers: { Accept: 'image/avif,image/webp,image/apng,image/png,image/jpeg,image/*;q=0.8' },
    }).catch(() => null);
    if (!res) return null;
    if (!res.ok) throw new Error(`图片服务器返回 ${res.status}`);
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > MAX_IMPORT_BYTES) throw new Error('这张网络图片超过 64 MB，无法导入。');
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_IMPORT_BYTES) throw new Error('这张网络图片超过 64 MB，无法导入。');
    if (!buf.byteLength) throw new Error('图片服务器返回了空文件。');
    const ext = sniffImage(buf, res.headers.get('content-type'));
    if (!ext) throw new Error('这个地址返回的不是图片，可能触发了防盗链或需要登录。');
    return { bytes: buf, ext };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchImage(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    return { error: { message: '图片地址不正确' } };
  }
  if (!/^https?:$/.test(url.protocol)) return { error: { message: '只支持 http 或 https 图片地址' } };
  let lastError = '下载失败';
  for (const candidate of proxiedCandidates(url.href)) {
    try {
      const got = await fetchOnce(candidate);
      if (!got) { lastError = '网络不可用或被浏览器拦截'; continue; }
      return { name: nameForRemote(url.href, got.ext), bytes: got.bytes, fromUrl: url.href };
    } catch (err) {
      lastError = err?.name === 'AbortError' ? '下载图片超时' : (err?.message || '下载失败');
    }
  }
  return { error: { message: lastError } };
}

function capturePaste(dt) {
  if (!dt) {
    capturedPaste = null;
    return;
  }
  const entries = [];
  const sources = [];
  const pushFile = (file) => {
    if (!file || entries.some((e) => e.file === file)) return;
    const fallback = `粘贴图片_${Date.now().toString(36)}.${extFromMime(file.type)}`;
    entries.push({ name: file.name || fallback, file });
  };
  Array.from(dt.files || []).forEach(pushFile);
  if (!entries.length) {
    Array.from(dt.items || []).forEach((it) => {
      if (it.kind !== 'file') return;
      const f = it.getAsFile();
      if (f) pushFile(f);
    });
  }
  if (!entries.length) {
    const html = dt.getData('text/html') || '';
    const match = /<img[^>]+src=["']([^"']+)["']/i.exec(html);
    if (match) sources.push(match[1]);
  }
  capturedPaste = entries.length || sources.length ? { entries, sources } : null;
}

async function readCaptured() {
  const captured = capturedPaste;
  capturedPaste = null;
  if (!captured) return null;
  const files = [];
  for (const entry of captured.entries) {
    try {
      const bytes = await entry.file.arrayBuffer();
      files.push({ name: entry.name, size: bytes.byteLength, bytes });
    } catch { /* skip unreadable */ }
  }
  for (const source of captured.sources.slice(0, 3)) {
    if (/^data:image\//i.test(source)) {
      const item = dataUriToEntry(source);
      if (item) files.push({ name: item.name, size: item.bytes.byteLength, bytes: item.bytes });
      continue;
    }
    const res = await fetchImage(source);
    if (res && !res.error) files.push({ name: res.name, size: res.bytes.byteLength, bytes: res.bytes });
  }
  if (!files.length) return null;
  return { kind: captured.entries.length ? 'image' : 'file', files };
}

async function readSystemClipboard() {
  if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
    throw new Error('当前浏览器不支持读取剪贴板，请直接在这个页面里按 Ctrl+V 粘贴');
  }
  let items;
  try {
    items = await navigator.clipboard.read();
  } catch (err) {
    if (err?.name === 'NotAllowedError') {
      throw new Error('浏览器没有允许读取剪贴板，请直接在这个页面里按 Ctrl+V 粘贴');
    }
    throw err;
  }
  const files = [];
  const sources = [];
  for (const item of items) {
    const imageType = item.types.find((t) => /^image\//.test(t) && t !== 'image/svg+xml');
    if (imageType) {
      const blob = await item.getType(imageType);
      files.push({
        name: `剪贴板图片_${Date.now().toString(36)}.${extFromMime(imageType)}`,
        size: blob.size,
        bytes: await blob.arrayBuffer(),
      });
      continue;
    }
    if (item.types.includes('text/html')) {
      const html = await (await item.getType('text/html')).text();
      const match = /<img[^>]+src=["']([^"']+)["']/i.exec(html);
      if (!match) continue;
      if (/^data:image\//i.test(match[1])) {
        const entry = dataUriToEntry(match[1]);
        if (entry) files.push({ name: entry.name, size: entry.bytes.byteLength, bytes: entry.bytes });
      } else if (/^https?:\/\//i.test(match[1])) {
        sources.push(match[1]);
      }
    }
  }
  for (const source of sources.slice(0, 5)) {
    const res = await fetchImage(source);
    if (res && !res.error) files.push({ name: res.name, size: res.bytes.byteLength, bytes: res.bytes });
  }
  return files;
}

async function copyStickers(files) {
  const list = (files || []).filter((f) => f && f.bytes && (f.bytes.byteLength || f.bytes.length));
  if (!list.length) return { error: { message: '没有可复制的成品' } };
  if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function' || typeof ClipboardItem === 'undefined') {
    return { error: { message: '当前浏览器不支持写入图片到剪贴板，请用 Chrome 或 Edge 打开' } };
  }
  const target = list[list.length - 1];
  const bytes = target.bytes instanceof Uint8Array ? target.bytes : new Uint8Array(target.bytes);
  const gifB64 = bytesToBase64(bytes);
  const html = `<img src="data:image/gif;base64,${gifB64}" alt="">`;
  const data = { 'text/html': new Blob([html], { type: 'text/html' }) };
  if (target.poster && target.poster.byteLength) {
    data['image/png'] = new Blob([target.poster], { type: 'image/png' });
  }
  try {
    await navigator.clipboard.write([new ClipboardItem(data)]);
    return { count: 1 };
  } catch (err) {
    if (data['image/png']) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': data['image/png'] })]);
        return { count: 1 };
      } catch { /* fall through */ }
    }
    const message = err?.name === 'NotAllowedError'
      ? '浏览器没允许写入剪贴板，请保持页面在前台后重试'
      : (err?.message || '写入剪贴板失败');
    return { error: { message } };
  }
}

function pickFiles() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '0';
    let settled = false;
    const finish = (files) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve({ canceled: files.length === 0, files });
    };
    input.addEventListener('change', async () => {
      const picked = Array.from(input.files || []);
      const files = [];
      for (const f of picked) {
        try {
          const bytes = await f.arrayBuffer();
          files.push({ name: f.name || '未命名文件', size: bytes.byteLength, bytes });
        } catch {
          files.push({ name: f.name || '未命名文件', presetError: { code: 'READ_FAILED', title: '读取失败', message: '无法读取这个文件，可能已损坏。' } });
        }
      }
      finish(files);
    });
    input.addEventListener('cancel', () => finish([]));
    document.body.appendChild(input);
    input.click();
  });
}

export const webStickerAPI = {
  platform: 'web',
  getInfo: async () => ({ platform: 'web' }),
  pickFiles,
  capturePaste,
  readClipboard: async () => {
    const captured = await readCaptured();
    if (captured) return captured;
    const files = await readSystemClipboard();
    if (!files.length) return { kind: 'empty', files: [] };
    return { kind: files.length === 1 && /^剪贴板图片/.test(files[0].name) ? 'image' : 'file', files };
  },
  fetchImage,
  copyStickers,
  setAlwaysOnTop: async () => ({ pinned: false }),
};
