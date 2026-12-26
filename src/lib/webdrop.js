const MAX_SOURCE_DIMENSION = 4096;

function addSource(list, value) {
  const raw = String(value || '').trim();
  if (!raw) return;
  if (/^data:image\//i.test(raw)) {
    if (!list.includes(raw)) list.push(raw);
    return;
  }
  if (!/^https?:\/\//i.test(raw)) return;
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol)) return;
    if (!list.includes(url.href)) list.push(url.href);
  } catch { /* ignore malformed url */ }
}

function sourceFromElement(el) {
  if (!el) return '';
  const candidates = [
    el.getAttribute('src'),
    el.getAttribute('data-src'),
    el.getAttribute('data-original'),
  ];
  const srcset = el.getAttribute('srcset') || el.getAttribute('data-srcset') || '';
  if (srcset) candidates.push(srcset.split(',').pop().trim().split(/\s+/)[0]);
  return candidates.find(Boolean) || '';
}

export function extractWebImageSources(dt) {
  const sources = [];
  if (!dt) return sources;
  const html = dt.getData('text/html');
  if (html) {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const imgs = Array.from(doc.querySelectorAll('img, source'));
      for (const el of imgs) {
        const src = sourceFromElement(el);
        if (!src || /^data:/i.test(src)) continue;
        addSource(sources, src);
        if (sources.length) return sources;
      }
    } catch { /* fall through to plain text */ }
  }
  const uriList = dt.getData('text/uri-list');
  if (uriList) {
    for (const line of uriList.split(/\r?\n/)) {
      const uri = line.trim();
      if (!uri || uri.startsWith('#')) continue;
      addSource(sources, uri);
      if (sources.length) return sources.slice(0, 1);
    }
  }
  for (const type of ['DownloadURL', 'text/x-moz-url']) {
    let value = '';
    try {
      value = dt.getData(type) || '';
    } catch { /* unsupported format */ }
    const match = /(https?:\/\/[^\s"'<>]+)/i.exec(value || '');
    if (match) {
      addSource(sources, match[1]);
      if (sources.length) return sources.slice(0, 1);
    }
  }
  addSource(sources, (dt.getData('text/plain') || '').trim());
  return sources.slice(0, 1);
}

export function looksLikeImageBytes(bytes) {
  return guessMime(bytes) !== 'application/octet-stream';
}

export function dataUriToEntry(uri) {
  const match = /^data:image\/([a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(uri);
  if (!match) return null;
  const ext = match[1].toLowerCase() === 'svg+xml' ? 'svg' : match[1].replace('jpeg', 'jpg');
  try {
    const bin = atob(match[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return { name: `网页图片_${Date.now().toString(36)}.${ext}`, bytes: bytes.buffer };
  } catch {
    return null;
  }
}

function guessMime(bytes) {
  const u = new Uint8Array(bytes);
  const ascii = (start, end) => Array.from(u.slice(start, end)).map((v) => String.fromCharCode(v)).join('');
  if (u[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (u[0] === 0xff && u[1] === 0xd8) return 'image/jpeg';
  if (ascii(0, 3) === 'GIF') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (u[0] === 0x42 && u[1] === 0x4d) return 'image/bmp';
  if (ascii(4, 8) === 'ftyp' && /avif|avis/.test(ascii(8, 40))) return 'image/avif';
  const head = new TextDecoder().decode(u.slice(0, 512)).trimStart();
  if (/^<svg[\s>]/i.test(head) || /^<\?xml[^>]*\?>[\s\S]{0,200}<svg/i.test(head)) return 'image/svg+xml';
  return 'application/octet-stream';
}

function canvasToPngBytes(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.min(MAX_SOURCE_DIMENSION, Math.round(width)));
  canvas.height = Math.max(1, Math.min(MAX_SOURCE_DIMENSION, Math.round(height)));
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('canvas unavailable'));
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error('png encode failed'));
      else blob.arrayBuffer().then(resolve, reject);
    }, 'image/png');
  });
}

export async function decodeFallback(bytes) {
  const blob = new Blob([bytes], { type: guessMime(bytes) });
  try {
    const bitmap = await createImageBitmap(blob);
    try {
      return await canvasToPngBytes(bitmap, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  } catch { /* try img element, required for SVG */ }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('decode failed'));
      img.src = url;
    });
    const width = img.naturalWidth || img.width || 512;
    const height = img.naturalHeight || img.height || 512;
    return await canvasToPngBytes(img, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
}
