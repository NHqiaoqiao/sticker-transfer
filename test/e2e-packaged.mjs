import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const fixtures = path.join(root, 'test', 'fixtures');
const shots = path.join(root, 'test', 'shots-packaged');
const exportRoot = path.join(root, 'test', 'pack-export');
fs.mkdirSync(shots, { recursive: true });
fs.rmSync(exportRoot, { recursive: true, force: true });
fs.mkdirSync(exportRoot, { recursive: true });

const clipGif = path.join(fixtures, 'clipboard_dance.gif');
fs.copyFileSync(path.join(fixtures, 'dance.gif'), clipGif);

const fileNames = fs.readdirSync(fixtures).filter((f) => f !== 'clipboard_dance.gif').sort();
const pickPaths = fileNames.map((f) => path.join(fixtures, f));

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const packagedExe = process.env.STICKER_TEST_EXE || path.join(root, 'release', 'win-unpacked', 'Sticker Transfer.exe');
const app = await electron.launch({ executablePath: packagedExe, args: ['--no-sandbox', '--disable-gpu', '--in-process-gpu'], env });
const page = await app.firstWindow();
const pageErrors = [];
page.on('console', (msg) => { if (msg.type() === 'error') console.log('[console.error]', msg.text()); });
page.on('pageerror', (err) => { pageErrors.push(err.message); console.log('[pageerror]', err.message); });
await page.waitForLoadState('domcontentloaded');
await page.waitForTimeout(500);
await page.evaluate(() => { window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); });

await app.evaluate(({ dialog }, payload) => {
  dialog.showOpenDialog = async (_win, opts) => {
    if (String(opts.title).includes('导入')) return { canceled: false, filePaths: payload.pickPaths };
    if (String(opts.title).includes('导出')) return { canceled: false, filePaths: [payload.exportRoot] };
    return { canceled: true, filePaths: [] };
  };
}, { pickPaths, exportRoot });

const shot = async (name) => { await page.screenshot({ path: path.join(shots, name) }); };
const cardNames = () => page.evaluate(() => Array.from(document.querySelectorAll('.card')).map((c) => ({ name: c.dataset.name, status: c.dataset.status, sub: c.querySelector('.card-sub')?.innerText.replace(/\n/g, ' '), error: c.querySelector('.card-error-msg')?.innerText || null })));
const waitProcessingDone = async (timeoutMs = 90000) => {
  const start = Date.now();
  for (;;) {
    const processing = await page.locator('.card.is-processing').count();
    if (processing === 0 && (await page.locator('.card').count()) > 0) return;
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for processing');
    await page.waitForTimeout(300);
  }
};
const log = (...args) => console.log('•', ...args);

let exitCode = 0;
try {
  // 1) Import all fixtures through the (stubbed) native file picker.
  await page.getByTestId('pick-files').click();
  await page.waitForSelector('.card');
  await waitProcessingDone();
  let cards = await cardNames();
  log('imported', cards.length, 'files');
  assert.equal(cards.length, 15);
  const byName = Object.fromEntries(cards.map((c) => [c.name, c]));
  assert.equal(byName.big_party.status, 'ready');
  assert.equal(byName.notes.status, 'error');
  assert.equal(byName.broken.status, 'error');
  assert.equal(byName.tiny.status, 'error');
  assert.equal(byName.bouncy.status, 'ready');
  assert.equal(byName.single.status, 'ready');
  assert.match(byName.big_party.sub, /24 帧/);
  log('big_party:', byName.big_party.sub);
  await shot('01-library.png');

  // 2) Select the big animated GIF and inspect warnings + play/pause.
  await page.locator('.card[data-name="big_party"]').click();
  await page.waitForSelector('[data-testid="inspector-preview"]');
  assert.equal(await page.getByTestId('warnings').count(), 0, '警告展示应已移除');
  const metaBefore = await page.locator('.meta-grid').innerText();
  assert.match(metaBefore, /GIF 动图/);
  log('big_party meta:', metaBefore.replace(/\n/g, ' | '));
  const srcPlaying = await page.getByTestId('inspector-preview').getAttribute('src');
  await page.getByTestId('play-toggle').click();
  const srcPaused = await page.getByTestId('inspector-preview').getAttribute('src');
  assert.notEqual(srcPlaying, srcPaused);
  assert.match(await page.locator('.preview-caption').innerText(), /已暂停/);
  await page.getByTestId('play-toggle').click();
  assert.match(await page.locator('.preview-caption').innerText(), /循环播放中/);
  log('play/pause works');
  await shot('02-inspector-big.png');

  // 3) Trim mode for >3s GIF via crop modal.
  await page.getByTestId('open-crop').click();
  await page.waitForSelector('[data-testid="crop-modal"]');
  await shot('03-crop-modal-big.png');
  await page.getByTestId('duration-trim').click();
  await page.getByTestId('apply-crop').click();
  await page.waitForSelector('[data-testid="crop-modal"]', { state: 'detached', timeout: 30000 });
  assert.match(await page.locator('.preview-caption').innerText(), /动图循环播放中/);
  log('trim mode applied');

  // 4) Crop + zoom + drag on wide_banner.
  await page.locator('.card[data-name="wide_banner"]').click();
  const previewBefore = await page.getByTestId('inspector-preview').getAttribute('src');
  await page.getByTestId('open-crop').click();
  await page.waitForSelector('[data-testid="crop-modal"]');
  const range = page.getByTestId('zoom-range');
  await range.evaluate((el) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, '1.6');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  assert.match(await page.getByTestId('zoom-value').innerText(), /160%/);
  const stage = page.getByTestId('crop-stage');
  const box = await stage.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 55, box.y + box.height / 2 - 35, { steps: 6 });
  await page.mouse.up();
  await shot('04-crop-modal-wide.png');
  await page.getByTestId('apply-crop').click();
  await page.waitForSelector('[data-testid="crop-modal"]', { state: 'detached', timeout: 30000 });
  const previewAfter = await page.getByTestId('inspector-preview').getAttribute('src');
  assert.notEqual(previewBefore, previewAfter);
  log('crop/zoom/drag applied; preview updated');

  // 5) Filters.
  await page.getByTestId('filter-animated').click();
  assert.equal(await page.locator('.card').count(), 5);
  await page.getByTestId('filter-issue').click();
  assert.equal(await page.locator('.card').count(), 10);
  await page.getByTestId('filter-all').click();
  assert.equal(await page.locator('.card').count(), 15);
  log('filters ok');

  // 6) Rename + duplicate handling.
  await page.locator('.card[data-name="wiggle"]').click();
  await page.getByTestId('name-input').fill('生气_wiggle');
  await page.getByTestId('name-input').press('Enter');
  await page.waitForSelector('.card[data-name="生气_wiggle"]');
  await page.locator('.card[data-name="dance"]').click();
  await page.getByTestId('name-input').fill('生气/wiggle:*?');
  await page.getByTestId('name-input').press('Enter');
  await page.waitForTimeout(150);
  let currentName = await page.getByTestId('name-input').inputValue();
  log('sanitized duplicate name ->', currentName);
  assert.equal(currentName, '生气 wiggle');
  await page.getByTestId('name-input').fill('生气_wiggle');
  await page.getByTestId('name-input').press('Enter');
  await page.waitForTimeout(150);
  currentName = await page.getByTestId('name-input').inputValue();
  assert.equal(currentName, '生气_wiggle_2');
  log('duplicate name resolved ->', currentName);

  // 7) Batch rename selected items.
  await page.locator('.card[data-name="panda"] .card-check').click();
  await page.locator('.card[data-name="生气_wiggle_2"] .card-check').click();
  assert.match(await page.getByTestId('batch-bar').innerText(), /已勾选\s*2\s*个/);
  await page.getByTestId('open-rename').click();
  await page.waitForSelector('[data-testid="rename-modal"]');
  assert.equal(await page.getByTestId('scope-checked').getAttribute('class'), 'is-active');
  await page.getByTestId('rename-prefix').fill('打工人');
  await page.getByTestId('rename-start').fill('3');
  await shot('05-rename-modal.png');
  await page.getByTestId('rename-apply').click();
  await page.waitForSelector('[data-testid="rename-modal"]', { state: 'detached' });
  await page.waitForSelector('.card[data-name="打工人_03"]');
  await page.waitForSelector('.card[data-name="打工人_04"]');
  assert.equal(await page.locator('.card[data-name="panda"]').count(), 0);
  await page.locator('.batch-link.muted').click();
  log('batch rename ok');

  // 8) Delete errors: batch + single via inspector.
  await page.locator('.card[data-name="broken"] .card-check').click();
  await page.locator('.card[data-name="notes"] .card-check').click();
  await page.getByTestId('batch-delete').click();
  await page.waitForSelector('[data-testid="confirm-modal"]');
  await shot('06-confirm-delete.png');
  await page.getByTestId('confirm-delete').click();
  await page.waitForSelector('[data-testid="confirm-modal"]', { state: 'detached' });
  assert.equal(await page.locator('.card').count(), 13);
  await page.locator('.card[data-name="tiny"]').click();
  await page.waitForSelector('[data-testid="inspector-error"]');
  await page.getByTestId('inspector-delete').click();
  await page.waitForSelector('[data-testid="confirm-modal"]');
  await page.getByTestId('confirm-delete').click();
  await page.waitForSelector('[data-testid="confirm-modal"]', { state: 'detached' });
  assert.equal(await page.locator('.card').count(), 12);
  log('deletes ok');

  // 9) Clipboard image paste via Ctrl+V.
  const imgPath = path.join(fixtures, 'cat_happy.png').replace(/'/g, "''");
  execFileSync('powershell.exe', ['-NoProfile', '-STA', '-Command', `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $img=[System.Drawing.Image]::FromFile('${imgPath}'); [System.Windows.Forms.Clipboard]::SetImage($img); $img.Dispose();`], { windowsHide: true });
  await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
  await page.keyboard.press('Control+V');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 13, null, { timeout: 15000 });
  await waitProcessingDone();
  cards = await cardNames();
  const pasted = cards.find((c) => !['actually_gif', 'big_party', 'bitmap_sample', 'bouncy', 'cat_happy', 'dog_small', 'golden_block', 'single', 'wide_banner', '生气_wiggle', '打工人_03', '打工人_04'].includes(c.name));
  log('pasted image card:', JSON.stringify(pasted));
  assert.ok(pasted && pasted.status === 'ready' && /静态/.test(pasted.sub));
  assert.match(pasted.name, /^表情_\d+$/);

  // 10) Clipboard file (Explorer-style file drop list) paste via button.
  execFileSync('powershell.exe', ['-NoProfile', '-STA', '-Command', `Set-Clipboard -Path '${clipGif.replace(/'/g, "''")}'`], { windowsHide: true });
  await page.getByTestId('paste-btn').click();
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 14, null, { timeout: 15000 });
  await waitProcessingDone();
  cards = await cardNames();
  const clipCard = cards.find((c) => c.name === 'clipboard_dance');
  log('pasted file card:', JSON.stringify(clipCard));
  assert.ok(clipCard && clipCard.status === 'ready' && /帧/.test(clipCard.sub));

  // 11) Synthetic drag & drop.
  const dropB64 = fs.readFileSync(path.join(fixtures, 'cat_happy.png')).toString('base64');
  await page.evaluate(async (b64) => {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const file = new File([arr], '拖入的猫.png', { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(file);
    const fire = (type) => window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    fire('dragenter');
    fire('dragover');
    fire('drop');
  }, dropB64);
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 15, null, { timeout: 15000 });
  await waitProcessingDone();
  await page.waitForSelector('.card[data-name="拖入的猫"]');
  log('drag & drop import ok, cards =', await page.locator('.card').count());
  await shot('07-library-after-ops.png');

  // 12) Copy to WeChat (no pack/export anymore).
  assert.equal(await page.locator('[data-testid="pack-name"]').count(), 0);
  assert.equal(await page.locator('[data-testid="open-export"]').count(), 0);
  await page.getByTestId('copy-all').click();
  await page.waitForTimeout(800);
  const uriCount = await app.evaluate(async () => {
    const e = process.mainModule.require('electron');
    const items = await e.clipboard.read();
    for (const item of items) {
      if (item.types.includes('text/uri-list')) {
        const b = await item.getType('text/uri-list');
        return (await b.text()).split(/\r?\n/).filter(Boolean).length;
      }
    }
    return 0;
  });
  log('copy-all uri count:', uriCount);
  assert.equal(uriCount, 15);
  await shot('08-copied.png');

  console.log('PAGE ERRORS:', await page.evaluate(() => window.__errs));
  console.log('E2E FLOW OK');
} catch (err) {
  exitCode = 1;
  console.error('E2E FAILED:', err);
  try { await shot('failure.png'); } catch {}
} finally {
  await app.close().catch(() => {});
  try { fs.rmSync(clipGif, { force: true }); } catch {}
}
process.exit(exitCode);
