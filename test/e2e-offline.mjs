import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const fixtures = path.join(root, 'test', 'fixtures');
const htmlPath = path.join(root, 'release', 'StickerTransfer-离线网页版.html');
assert.ok(fs.existsSync(htmlPath), '缺少离线单文件，先运行 npm run build:offline');
const srcText = fs.readFileSync(htmlPath, 'utf8');
assert.ok(!/<script[^>]*\ssrc=/.test(srcText), '离线 HTML 不应引用外部 JS 文件');
assert.ok(!/<link[^>]*rel="stylesheet"/.test(srcText), '离线 HTML 不应引用外部 CSS 文件');

function readClipboard() {
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$d = [System.Windows.Forms.Clipboard]::GetDataObject()',
    "if ($null -eq $d) { 'FORMATS='; 'PNG=' } else {",
    "  'FORMATS=' + (($d.GetFormats($false)) -join '|')",
    "  $s = [System.Windows.Forms.Clipboard]::GetData('PNG')",
    "  if ($s -is [System.IO.MemoryStream]) { 'PNG=' + [Convert]::ToBase64String($s.ToArray()) } elseif ($s -is [byte[]]) { 'PNG=' + [Convert]::ToBase64String($s) } else { 'PNG=' }",
    '}',
  ].join('\n');
  const out = execFileSync('powershell.exe', ['-STA', '-NoProfile', '-Command', ps], { encoding: 'buffer' }).toString('utf8');
  const formats = ((out.match(/FORMATS=(.*)/) || [])[1] || '').trim().split('|').filter(Boolean);
  const b64 = ((out.match(/PNG=(.*)/) || [])[1] || '').trim();
  const png = b64 ? Buffer.from(b64, 'base64') : Buffer.alloc(0);
  return {
    formats,
    pngSize: png.length,
    sig: png.length ? png[0] : 0,
    tag: png.length >= 4 ? png.toString('ascii', 1, 4) : '',
    width: png.length >= 24 ? png.readUInt32BE(16) : 0,
    height: png.length >= 24 ? png.readUInt32BE(20) : 0,
  };
}

const exePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exePath, headless: false, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
const page = await context.newPage();
const pageErrors = [];
const netRequests = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('request', (r) => { if (/^https?:/i.test(r.url())) netRequests.push(r.url()); });

await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
await page.waitForSelector('.app');
assert.equal(await page.evaluate(() => window.stickerAPI?.platform), 'web', '应使用网页版 API');
assert.ok(await page.evaluate(() => document.documentElement.classList.contains('is-web')), '应标记 is-web');
assert.equal(await page.getByTestId('pin-toggle').count(), 0, '离线网页版不显示置顶按钮');

await page.bringToFront();
const chooserPromise = page.waitForEvent('filechooser');
await page.getByTestId('pick-files').click();
const chooser = await chooserPromise;
await chooser.setFiles([path.join(fixtures, 'cat_happy.png'), path.join(fixtures, 'dance.gif')]);
for (let i = 0; i < 200; i += 1) {
  if ((await page.locator('.card[data-status="ready"]').count()) === 2) break;
  await page.waitForTimeout(200);
}
assert.equal(await page.locator('.card[data-status="ready"]').count(), 2, '静态图和动图都应处理完成');
await page.waitForTimeout(900);
const clip = readClipboard();
console.log('clipboard formats:', JSON.stringify(clip.formats), 'png:', clip.pngSize, clip.width + 'x' + clip.height);
assert.ok(clip.formats.includes('PNG'), '剪贴板应写入 PNG 位图');
assert.equal(clip.sig, 0x89, 'PNG 签名首字节');
assert.equal(clip.tag, 'PNG', '剪贴板位图应为 PNG');
assert.equal(clip.width, 240, '剪贴板 PNG 宽 240');
assert.equal(clip.height, 240, '剪贴板 PNG 高 240');
assert.ok(clip.pngSize > 0, '剪贴板 PNG 非空');

const toasts = await page.locator('.toast').allInnerTexts();
console.log('toasts:', JSON.stringify(toasts));
assert.ok(toasts.some((t) => t.includes('已自动复制')), '处理完成应自动复制');
assert.ok(toasts.every((t) => !t.includes('添加表情')), '网页版不应承诺能添加表情');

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
await page.waitForTimeout(800);
assert.equal(await page.locator('.card').count(), before + 1, 'file:// 下 Ctrl+V 粘贴应导入图片');
const afterPaste = readClipboard();
assert.ok(afterPaste.formats.includes('PNG') && afterPaste.width === 240, '粘贴导入后仍应自动写入 PNG 位图');

await page.getByTestId('copy-all').click();
await page.waitForTimeout(500);
const afterCopy = readClipboard();
assert.ok(afterCopy.formats.includes('PNG') && afterCopy.pngSize > 0, '手动复制按钮应再次写入 PNG');

assert.deepEqual(netRequests, [], '离线页面不得发起任何网络请求');
assert.deepEqual(pageErrors, [], '不应有页面错误');
console.log('OFFLINE E2E OK');
await browser.close();
