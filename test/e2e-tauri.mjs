import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const fixtures = path.join(root, 'test', 'fixtures');
const shots = path.join(root, 'test', 'shots-tauri');
fs.mkdirSync(shots, { recursive: true });

const port = process.env.STICKER_CDP_PORT || '9223';
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
const ctx = browser.contexts()[0];
const page = ctx.pages()[0];
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text()); });

const names = ['cat_happy.png', 'dance.gif', 'panda.jpg', 'big_party.gif', 'dog_small.png', 'broken.png'];
const files = names.map((n) => ({
  name: n,
  type: n.endsWith('.gif') ? 'image/gif' : n.endsWith('.jpg') ? 'image/jpeg' : 'image/png',
  b64: fs.readFileSync(path.join(fixtures, n)).toString('base64'),
}));

const dropFiles = async (list) => {
  await page.evaluate((payload) => {
    const dt = new DataTransfer();
    payload.forEach((f) => {
      const bin = atob(f.b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
      dt.items.add(new File([arr], f.name, { type: f.type }));
    });
    ['dragenter', 'dragover', 'drop'].forEach((type) => {
      window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
  }, list);
};

const waitDone = async () => {
  for (let i = 0; i < 600; i += 1) {
    if ((await page.locator('.card.is-processing').count()) === 0) return;
    await page.waitForTimeout(200);
  }
  throw new Error('processing timeout');
};
const log = (...a) => console.log('•', ...a);

let exit = 0;
try {
  await page.waitForSelector('.app', { timeout: 15000 });
  const cardsBefore = await page.locator('.card').count();
  assert.equal(cardsBefore, 0, '启动时应无卡片');

  await dropFiles(files);
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 6, null, { timeout: 15000 });
  await waitDone();

  const list = await page.evaluate(() => Array.from(document.querySelectorAll('.card')).map((c) => ({
    name: c.dataset.name,
    status: c.dataset.status,
    error: c.querySelector('.card-error-msg')?.innerText || null,
  })));
  log('cards:', JSON.stringify(list));
  assert.equal(list.filter((c) => c.status === 'ready').length, 5);
  assert.equal(list.find((c) => c.name === 'broken').status, 'error');

  const ready = await page.locator('.card[data-status="ready"]').count();
  await page.getByTestId('copy-all').click();
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some((t) => /Ctrl\+V/.test(t.textContent || '')), null, { timeout: 8000 });
  await page.waitForTimeout(500);

  const clip = await page.evaluate(() => window.stickerAPI.readClipboard());
  const clipFiles = (clip.files || []).map((f) => f.name).sort();
  log('clipboard kind:', clip.kind, 'files:', JSON.stringify(clipFiles));
  assert.equal(clip.kind, 'files', '复制后剪贴板应有文件列表');
  assert.equal(clipFiles.length, ready, '剪贴板文件数应等于成品数');

  const gifCopied = clipFiles.some((n) => /\.gif$/i.test(n));
  assert.ok(gifCopied, '应包含 GIF 成品文件');

  await page.getByTestId('copy-all').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(shots, 'e2e.png') });
  assert.deepEqual(pageErrors, [], '不应有页面错误');
  log('TAURI E2E OK');
} catch (e) {
  exit = 1;
  console.error('TAURI E2E FAILED:', e.message);
  await page.screenshot({ path: path.join(shots, 'failure.png') }).catch(() => {});
} finally {
  await browser.close();
}
process.exit(exit);
