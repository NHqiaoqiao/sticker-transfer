const { app, BrowserWindow, ipcMain, dialog, clipboard, Menu, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const { fileURLToPath } = require('node:url');
const { ClipboardItem } = require('electron');

const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
const MAX_CLIPBOARD_FILES = 40;
const WEB_FETCH_TIMEOUT_MS = 20000;
const WECHAT_HOST = /(^|\.)(qpic\.cn|weixin\.qq\.com|wechat\.com)$/i;
const CLIP_TEMP_ROOT = path.join(os.tmpdir(), 'sticker-transfer');
const MAX_COPY_FILES = 100;

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('in-process-gpu');

let mainWindow = null;

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 700,
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: '#F2EEE3',
    title: 'Sticker Transfer',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow.webContents.getURL();
    if (url !== current) event.preventDefault();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function cleanImportName(name, fallbackExt = '') {
  const raw = String(name || '').trim();
  if (raw) return raw;
  return `未命名${fallbackExt}`;
}

async function readFileForImport(filePath, displayName) {
  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    return {
      name: displayName || path.basename(filePath),
      size: 0,
      presetError: { code: 'READ_FAILED', title: '读取失败', message: '这个文件不见了或没有读取权限。' },
    };
  }
  if (!stat.isFile()) return null;
  const name = cleanImportName(displayName || path.basename(filePath));
  if (stat.size === 0) {
    return { name, size: 0, presetError: { code: 'EMPTY_FILE', title: '文件为空', message: '这个文件是 0 字节，里面没有图片内容。' } };
  }
  if (stat.size > MAX_IMPORT_BYTES) {
    return {
      name,
      size: stat.size,
      presetError: {
        code: 'FILE_TOO_LARGE',
        title: '文件过大',
        message: `文件大小 ${(stat.size / 1048576).toFixed(1)} MB，超过 64 MB 上限，请先压缩或裁剪后再导入。`,
      },
    };
  }
  try {
    const buf = await fsp.readFile(filePath);
    return { name, size: buf.length, bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  } catch {
    return {
      name,
      size: stat.size,
      presetError: { code: 'READ_FAILED', title: '读取失败', message: '无法读取这个文件，可能正被其他程序占用。' },
    };
  }
}

async function payloadToBuffer(payload) {
  if (payload == null) return null;
  if (typeof payload === 'string') return Buffer.from(payload, 'utf8');
  if (Buffer.isBuffer(payload)) return payload;
  if (typeof payload.arrayBuffer === 'function') return Buffer.from(await payload.arrayBuffer());
  if (payload instanceof ArrayBuffer) return Buffer.from(new Uint8Array(payload));
  if (ArrayBuffer.isView(payload)) return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  return null;
}

async function readClipboard() {
  let items;
  try {
    items = await clipboard.read();
  } catch {
    return { kind: 'empty', files: [] };
  }
  if (!Array.isArray(items) || items.length === 0) return { kind: 'empty', files: [] };

  // 1) Copied files (Explorer / Finder style): the OS exposes a text/uri-list of file:// URLs.
  const filePaths = [];
  for (const item of items) {
    if (!item.types.includes('text/uri-list')) continue;
    try {
      const buf = await payloadToBuffer(await item.getType('text/uri-list'));
      if (!buf) continue;
      buf.toString('utf8').split(/\r?\n/).forEach((line) => {
        const uri = line.trim();
        if (!uri || uri.startsWith('#') || !/^file:\/\//i.test(uri)) return;
        try {
          const p = fileURLToPath(uri);
          if (p && fs.existsSync(p)) filePaths.push(p);
        } catch { /* ignore malformed uri */ }
      });
    } catch { /* try next item */ }
  }
  if (filePaths.length) {
    const unique = [...new Set(filePaths)].slice(0, MAX_CLIPBOARD_FILES);
    const fileItems = [];
    for (const p of unique) {
      const fileItem = await readFileForImport(p);
      if (fileItem) fileItems.push(fileItem);
    }
    if (fileItems.length) return { kind: 'files', files: fileItems };
  }

  // 2) Bitmap data (screenshots, copied images, browser "copy image").
  const imageOrder = [
    ['image/png', 'png'],
    ['image/gif', 'gif'],
    ['image/webp', 'webp'],
    ['image/jpeg', 'jpg'],
    ['image/bmp', 'bmp'],
  ];
  for (const item of items) {
    for (const [mime, ext] of imageOrder) {
      if (!item.types.includes(mime)) continue;
      try {
        const buf = await payloadToBuffer(await item.getType(mime));
        if (!buf || buf.length === 0) continue;
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        const ss = String(now.getSeconds()).padStart(2, '0');
        const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        return {
          kind: 'image',
          files: [{
            name: `粘贴表情_${hh}${mm}${ss}.${ext}`,
            size: buf.length,
            bytes: arrayBuffer,
          }],
        };
      } catch { /* try next mime */ }
    }
  }

  return { kind: 'empty', files: [] };
}

function isBlockedHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  const allowLocal = process.env.STICKER_ALLOW_LOCAL_URL === '1';
  if (host === 'localhost' || host.endsWith('.localhost')) return !allowLocal;
  if (host === '::1' || host === '0.0.0.0') return !allowLocal;
  if (/^127\./.test(host)) return !allowLocal;
  if (/^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/^f[cd]|^fe80::/i.test(host)) return true;
  return false;
}

function parseRemoteUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || ''));
  } catch {
    throw new Error('这个图片地址无效。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('只支持 http 或 https 的图片地址。');
  if (url.username || url.password) throw new Error('不支持带账号密码的图片地址。');
  if (isBlockedHost(url.hostname)) throw new Error('不允许从本机或内网地址下载图片。');
  return url;
}

function magicLooksLikeImage(buf) {
  if (!buf || buf.length < 8) return false;
  const ascii = (start, end) => buf.toString('ascii', start, end);
  if (buf[0] === 0x89 && ascii(1, 4) === 'PNG') return true;
  if (buf[0] === 0xff && buf[1] === 0xd8) return true;
  if (ascii(0, 3) === 'GIF') return true;
  if (buf[0] === 0x42 && buf[1] === 0x4d) return true;
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return true;
  if (ascii(4, 8) === 'ftyp' && /avif|avis/.test(ascii(8, 40))) return true;
  const head = buf.toString('utf8', 0, Math.min(512, buf.length)).trimStart();
  return /^<svg[\s>]/i.test(head) || /^<\?xml[^>]*\?>[\s\S]{0,200}<svg/i.test(head);
}

function extensionFromImage(buf, contentType) {
  const type = String(contentType || '').split(';')[0].toLowerCase();
  const map = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/bmp': 'bmp',
    'image/avif': 'avif',
    'image/svg+xml': 'svg',
  };
  if (map[type]) return map[type];
  const ascii = (start, end) => buf.toString('ascii', start, end);
  if (buf[0] === 0x89 && ascii(1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (ascii(0, 3) === 'GIF') return 'gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (ascii(4, 8) === 'ftyp' && /avif|avis/.test(ascii(8, 40))) return 'avif';
  return 'img';
}

async function fetchRemoteImage(raw) {
  const url = parseRemoteUrl(raw);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEB_FETCH_TIMEOUT_MS);
  const referer = WECHAT_HOST.test(url.hostname) ? 'https://mp.weixin.qq.com/' : `${url.protocol}//${url.host}/`;
  try {
    const res = await net.fetch(url.href, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': referer,
        'Accept': 'image/avif,image/webp,image/apng,image/png,image/jpeg,image/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`图片服务器返回 ${res.status}，可能触发了防盗链或登录限制。`);
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > MAX_IMPORT_BYTES) throw new Error('这张网络图片超过 64 MB，无法导入。');
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    const chunks = [];
    let total = 0;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        total += chunk.length;
        if (total > MAX_IMPORT_BYTES) {
          await reader.cancel();
          throw new Error('这张网络图片超过 64 MB，无法导入。');
        }
        chunks.push(chunk);
      }
    } else {
      const chunk = Buffer.from(await res.arrayBuffer());
      total = chunk.length;
      if (total > MAX_IMPORT_BYTES) throw new Error('这张网络图片超过 64 MB，无法导入。');
      chunks.push(chunk);
    }
    const buf = Buffer.concat(chunks, total);
    if (!buf.length) throw new Error('图片服务器返回了空文件。');
    if (!contentType.startsWith('image/') && !magicLooksLikeImage(buf)) {
      throw new Error('这个地址返回的不是图片，可能是公众号的登录或验证页面。');
    }
    let name = '';
    try {
      name = decodeURIComponent(path.basename(url.pathname)) || '';
    } catch { /* keep fallback */ }
    const stem = name.replace(/\.[a-z0-9]+$/i, '');
    if (!name || /^\d+$/.test(stem) || !/\.[a-z0-9]+$/i.test(name)) {
      name = `公众号图片_${Date.now().toString(36)}.${extensionFromImage(buf, contentType)}`;
    }
    return {
      name: name.slice(0, 120),
      bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      fromUrl: url.href,
    };
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('下载图片超时，请检查网络后重试。');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function sanitizeBaseName(input, fallback = '表情') {
  let name = String(input ?? '').normalize('NFC');
  name = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  name = name.replace(/^\.+/, '').replace(/[. ]+$/g, '');
  if (!name) name = fallback;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) name = `${name}_表情`;
  const chars = Array.from(name);
  if (chars.length > 48) name = chars.slice(0, 48).join('').replace(/[. ]+$/g, '') || fallback;
  return name;
}

function copyBufferFrom(value) {
  if (value == null) return null;
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === 'string') return Buffer.from(value, 'utf8');
  if (value instanceof ArrayBuffer) return Buffer.from(new Uint8Array(value));
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  if (value && value.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data);
  return null;
}

function fileUri(filePath) {
  return `file:///${filePath.replace(/\\/g, '/').replace(/^\/+/, '')}`;
}

async function writeStickersToClipboard(files) {
  const list = (Array.isArray(files) ? files : []).slice(0, MAX_COPY_FILES);
  const prepared = [];
  for (let i = 0; i < list.length; i += 1) {
    const raw = list[i] || {};
    const buf = copyBufferFrom(raw.bytes);
    if (!buf || buf.length === 0) continue;
    const ext = raw.kind === 'animated' ? 'gif' : 'png';
    const base = sanitizeBaseName(raw.name, `表情_${pad2(i + 1)}`).slice(0, 48);
    const poster = raw.poster ? copyBufferFrom(raw.poster) : null;
    prepared.push({ name: `${pad2(i + 1)}_${base}.${ext}`, buf, ext, poster: poster && poster.length ? poster : null });
  }
  if (!prepared.length) throw new Error('没有可复制的成品');

  const stamp = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const dir = path.join(CLIP_TEMP_ROOT, stamp);
  await fsp.mkdir(dir, { recursive: true });
  const written = [];
  for (const item of prepared) {
    const filePath = path.join(dir, item.name);
    await fsp.writeFile(filePath, item.buf);
    written.push({ ...item, filePath });
  }

  const uriList = written.map((item) => fileUri(item.filePath)).join('\r\n');
  const entries = { 'text/uri-list': new Blob([uriList], { type: 'text/uri-list' }) };
  const imageItem = written.find((item) => item.poster && item.poster.length);
  if (imageItem) {
    entries['image/png'] = new Blob([new Uint8Array(imageItem.poster)], { type: 'image/png' });
  }
  await clipboard.write([new ClipboardItem(entries)]);

  try {
    const roots = await fsp.readdir(CLIP_TEMP_ROOT).catch(() => []);
    const stale = roots.filter((name) => name !== stamp).slice(0, -20);
    for (const name of stale) {
      await fsp.rm(path.join(CLIP_TEMP_ROOT, name), { recursive: true, force: true }).catch(() => {});
    }
  } catch { /* best effort cleanup */ }

  return { count: written.length, dir };
}

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    isPackaged: app.isPackaged,
  }));

  ipcMain.handle('dialog:pickFiles', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(win, {
      title: '选择要导入的图片或动图',
      buttonLabel: '导入这些图片',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '图片与动图 (PNG / JPG / WebP / GIF / BMP)', extensions: ['png', 'jpg', 'jpeg', 'jfif', 'webp', 'gif', 'bmp', 'apng'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return { canceled: true, files: [] };
    const files = [];
    for (const p of result.filePaths) {
      const item = await readFileForImport(p);
      if (item) files.push(item);
    }
    return { canceled: false, files };
  });

  ipcMain.handle('clipboard:read', async () => {
    try {
      return await readClipboard();
    } catch {
      return { kind: 'empty', files: [] };
    }
  });

  ipcMain.handle('clipboard:writeStickers', async (_event, files) => {
    try {
      return await writeStickersToClipboard(files);
    } catch (err) {
      return { error: { message: err && err.message ? err.message : '复制到剪贴板失败，请重试。' } };
    }
  });

  ipcMain.handle('image:fetchUrl', async (_event, url) => {
    try {
      return await fetchRemoteImage(url);
    } catch (err) {
      return { error: { message: err && err.message ? err.message : '下载图片失败，请重试。' } };
    }
  });

  ipcMain.handle('window:setAlwaysOnTop', (_event, pinned) => {
    if (!mainWindow) return { pinned: false };
    mainWindow.setAlwaysOnTop(!!pinned);
    return { pinned: mainWindow.isAlwaysOnTop() };
  });

}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.stickertransfer.desktop');
    registerIpc();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
