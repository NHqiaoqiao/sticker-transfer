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
  const out = { types: items.flatMap((i) => i.types), html: '', pngBytes: 0 };
  for (const item of items) {
    if (item.types.includes('text/html')) out.html = await (await item.getType('text/html')).text();
    if (item.types.includes('image/png')) out.pngBytes = (await item.getType('image/png')).size;
  }
  return out;
});
console.log('clipboard', JSON.stringify({ types: clip.types, pngBytes: clip.pngBytes, htmlHead: clip.html.slice(0, 48), htmlLen: clip.html.length }));
assert.ok(clip.types.includes('text/html'), '剪贴板应含 text/html');
assert.ok(clip.types.includes('image/png'), '剪贴板应含 image/png 位图');
assert.ok(clip.html.includes('data:image/gif;base64,'), 'html 里应是 GIF data URL');
const b64 = clip.html.match(/data:image\/gif;base64,([^"']+)/)[1];
const gifBuf = Buffer.from(b64, 'base64');
assert.equal(gifBuf.toString('ascii', 0, 6), 'GIF89a', '剪贴板 GIF 头应为 GIF89a');
assert.equal(gifBuf.readUInt16LE(6), 240, '剪贴板 GIF 宽 240');
assert.equal(gifBuf.readUInt16LE(8), 240, '剪贴板 GIF 高 240');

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
  let html = '';
  for (const item of items) if (item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
  return html.includes('data:image/gif;base64,');
});
assert.ok(pastedReady, '粘贴导入的图处理完也应自动写入剪贴板');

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
