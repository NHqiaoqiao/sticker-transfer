export const OUT_SIZE = 240;
export const MAX_BYTES = 500000;
export const MAX_DURATION_MS = 3000;
export const MAX_FRAMES = 24;
export const MAX_LIBRARY_ITEMS = 200;
export const MAX_IMPORT_BYTES = 64 * 1024 * 1024;

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1000 * 1000) {
    const kb = bytes / 1024;
    return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  }
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

export function exactKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function formatSeconds(ms) {
  if (!ms || ms <= 0) return '0 秒';
  const s = ms / 1000;
  return `${s >= 10 ? s.toFixed(0) : s.toFixed(1)} 秒`;
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function sanitizeDisplayName(raw, fallback = '表情') {
  let name = String(raw ?? '').normalize('NFC');
  name = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  name = name.replace(/^\.+/, '').replace(/[. ]+$/g, '');
  if (!name) name = fallback;
  if (RESERVED.test(name)) name = `${name}_表情`;
  const chars = Array.from(name);
  if (chars.length > 32) name = chars.slice(0, 32).join('').replace(/[. ]+$/g, '') || fallback;
  return name;
}

export function makeUniqueName(base, takenLower) {
  const clean = sanitizeDisplayName(base);
  if (!takenLower.has(clean.toLowerCase())) return clean;
  let n = 2;
  for (;;) {
    const suffix = `_${n}`;
    const chars = Array.from(clean);
    const prefix = chars.slice(0, Math.max(1, 32 - suffix.length)).join('').replace(/[. ]+$/g, '');
    const candidate = `${prefix}${suffix}`;
    if (!takenLower.has(candidate.toLowerCase())) return candidate;
    n += 1;
  }
}

const GENERIC_BASE = /^(image|img|picture|pic|photo|dsc|screenshot|screen[\s_-]?shot|snipaste|paste|clipboard|untitled|animation|anim|frame|temp|tmp|微信图片|微信截图|图片|照片|截图|截屏|屏幕截图|粘贴|粘贴表情|粘贴图片|未命名|动画|新建|捕获|wx[\s_-]?camera|mmexport)[\s_\-.()（）\d]*$/i;

export function isGenericFileName(fileName) {
  const base = String(fileName ?? '').replace(/\.[^.]+$/, '').trim();
  return !base || GENERIC_BASE.test(base);
}

export function nextAutoName(takenLower, prefix = '表情') {
  let index = 1;
  for (;;) {
    const candidate = `${prefix}_${pad2(index)}`;
    if (!takenLower.has(candidate.toLowerCase())) return candidate;
    index += 1;
  }
}

export function defaultNameForFile(fileName, takenLower) {
  const rawBase = String(fileName ?? '').replace(/\.[^.]+$/, '');
  if (!rawBase || isGenericFileName(fileName)) {
    return nextAutoName(takenLower);
  }
  return makeUniqueName(rawBase, takenLower);
}

export function outputExtension(output) {
  return output && output.format === 'GIF' ? '.gif' : '.png';
}

export function extensionForKind(kind) {
  return kind === 'animated' ? '.gif' : '.png';
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
