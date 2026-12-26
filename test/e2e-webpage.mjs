import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const dist = path.join(root, 'dist');
const fixtures = path.join(root, 'test', 'fixtures');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.gif': 'image/gif',
};

function serve(dir, { cors = false, port } = {}) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = path.join(dir, urlPath === '/' ? 'index.html' : urlPath);
      if (!file.startsWith(dir)) { res.writeHead(403); res.end(); return; }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
      const headers = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' };
      if (cors) headers['Access-Control-Allow-Origin'] = '*';
      res.writeHead(200, headers);
      fs.createReadStream(file).pipe(res);
    });
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

const server = await serve(dist, { port: 4187 });
const corsServer = await serve(fixtures, { cors: true, port: 4188 });
const origin = 'http://127.0.0.1:4187';

const exePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exePath, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(origin, { waitUntil: 'load' });
await page.waitForSelector('.app');
await page.bringToFront();

assert.equal(await page.getByTestId('pin-toggle').count(), 0, '网页版不应显示置顶按钮');
assert.ok(await page.evaluate(() => document.documentElement.classList.contains('is-web')), '应标记 is-web');
assert.equal(await page.evaluate(() => window.stickerAPI.platform), 'web', '应使用网页版 API');

await page.screenshot({ path: path.join(root, 'test', 'tmp-web-empty.png') });

await page.waitForTimeout(300);
const chooserPromise = page.waitForEvent('filechooser');
await page.getByTestId('pick-files').click();
const chooser = await chooserPromise;
await chooser.setFiles([path.join(fixtures, 'cat_happy.png'), path.join(fixtures, 'dance.gif')]);

for (let i = 0; i < 200; i += 1) {
  if ((await page.locator('.card[data-status="ready"]').count()) === 2) break;
  await page.waitForTimeout(200);
}
await page.waitForTimeout(800);
assert.equal(await page.locator('.card[data-status="ready"]').count(), 2, '两个文件应处理完成');

const clip = await page.evaluate(async () => {
  const items = await navigator.clipboard.read();
  const out = { types: items.flatMap((i) => i.types), pngSize: 0, width: 0, height: 0, sig: 0, tag: '' };
  const pngItem = items.find((i) => i.types.includes('image/png'));
  if (pngItem) {
    const u8 = new Uint8Array(await (await pngItem.getType('image/png')).arrayBuffer());
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    out.pngSize = u8.byteLength;
    out.sig = u8[0];
    out.tag = String.fromCharCode(u8[1], u8[2], u8[3]);
    out.width = dv.getUint32(16);
    out.height = dv.getUint32(20);
  }
  return out;
});
console.log('clipboard', JSON.stringify(clip));
assert.deepEqual(clip.types, ['image/png'], '剪贴板只应写入原生 image/png 位图，不能带 text/html 片段');
assert.equal(clip.sig, 0x89, 'PNG 签名首字节');
assert.equal(clip.tag, 'PNG', '剪贴板位图应为 PNG');
assert.equal(clip.width, 240, '剪贴板 PNG 宽 240');
assert.equal(clip.height, 240, '剪贴板 PNG 高 240');
assert.ok(clip.pngSize > 0, '剪贴板 PNG 非空');

const toastTexts = await page.locator('.toast').allInnerTexts();
console.log('toasts', JSON.stringify(toastTexts));
assert.ok(toastTexts.some((t) => t.includes('已自动复制')), '处理完应自动复制并提示');

await page.screenshot({ path: path.join(root, 'test', 'tmp-web-loaded.png') });

const before = await page.locator('.card').count();
await page.evaluate(() => {
  const dt = new DataTransfer();
  dt.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#07c160"/></svg>'], 'paste_test.svg', { type: 'image/svg+xml' }));
  window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
});
for (let i = 0; i < 150; i += 1) {
  if ((await page.locator('.card').count()) > before) break;
  await page.waitForTimeout(200);
}
await page.waitForTimeout(600);
assert.equal(await page.locator('.card').count(), before + 1, '浏览器内 Ctrl+V 粘贴应导入图片');

const pastedReady = await page.evaluate(async () => {
  const items = await navigator.clipboard.read();
  const types = items.flatMap((i) => i.types);
  return types.length === 1 && types[0] === 'image/png';
});
assert.ok(pastedReady, '粘贴导入的图处理完也应自动写入原生 PNG 剪贴板');

const fetchRes = await page.evaluate(async () => {
  const res = await window.stickerAPI.fetchImage('http://127.0.0.1:4188/cat_happy.png');
  return res && res.error ? { error: res.error } : { name: res.name, len: res.bytes.byteLength };
});
console.log('fetchImage(cors)', JSON.stringify(fetchRes));
assert.equal(fetchRes.name, 'cat_happy.png');
assert.ok(fetchRes.len > 0);

const badFetch = await page.evaluate(async () => window.stickerAPI.fetchImage('ftp://example.com/a.png'));
assert.ok(badFetch.error, '非 http 地址应返回错误');

assert.deepEqual(pageErrors, [], '不应有页面错误');
console.log('WEB E2E OK');
await browser.close();
server.close();
corsServer.close();
