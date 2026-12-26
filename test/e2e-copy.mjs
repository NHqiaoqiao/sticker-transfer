import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const fixtures = path.join(root, 'test', 'fixtures');
const shots = path.join(root, 'test', 'shots-copy');
fs.mkdirSync(shots, { recursive: true });

const fileNames = fs.readdirSync(fixtures).filter((f) => f !== 'clipboard_dance.gif').sort();
const pickPaths = fileNames.map((f) => path.join(fixtures, f));

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const packaged = process.env.STICKER_TEST_EXE;
const app = await electron.launch({
  ...(packaged ? { executablePath: packaged } : {}),
  args: [...(packaged ? [] : ['.']), '--no-sandbox', '--disable-gpu', '--in-process-gpu'],
  cwd: root,
  env,
});
const page = await app.firstWindow();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.waitForLoadState('domcontentloaded');
await page.waitForTimeout(400);

await app.evaluate(({ dialog }, payload) => {
  dialog.showOpenDialog = async (_win, opts) => {
    if (String(opts.title).includes('导入')) return { canceled: false, filePaths: payload.pickPaths };
    return { canceled: true, filePaths: [] };
  };
}, { pickPaths });

const clipTypes = () => app.evaluate(async () => {
  const e = process.mainModule.require('electron');
  const items = await e.clipboard.read();
  return items.map((i) => i.types);
});
const clipUriCount = () => app.evaluate(async () => {
  const e = process.mainModule.require('electron');
  const items = await e.clipboard.read();
  for (const item of items) {
    if (item.types.includes('text/uri-list')) {
      const b = await item.getType('text/uri-list');
      const text = await b.text();
      return text.split(/\r?\n/).filter(Boolean).length;
    }
  }
  return 0;
});
const waitDone = async () => {
  const start = Date.now();
  for (;;) {
    if ((await page.locator('.card.is-processing').count()) === 0) return;
    if (Date.now() - start > 90000) throw new Error('processing timeout');
    await page.waitForTimeout(300);
  }
};
const log = (...a) => console.log('•', ...a);
let exit = 0;
try {
  assert.equal(await page.locator('[data-testid="pack-name"]').count(), 0, '命名输入框应已移除');
  assert.equal(await page.locator('[data-testid="open-export"]').count(), 0, '打包按钮应已移除');
  log('命名与打包入口已移除 OK');

  await page.getByTestId('pick-files').click();
  await page.waitForSelector('.card');
  await waitDone();
  const readyCount = await page.locator('.card[data-status="ready"]').count();
  log('ready', readyCount);

  // 单张复制（检查器）
  await page.locator('.card[data-status="ready"]').first().click();
  await page.getByTestId('copy-one').click();
  await page.waitForTimeout(600);
  let types = await clipTypes();
  log('copy-one types', JSON.stringify(types));
  assert.ok(types.length >= 1, '单张复制后剪贴板应有内容');
  assert.ok(types.some((t) => t.includes('text/uri-list') || t.includes('image/png')), '应有文件或位图');
  assert.equal(await clipUriCount(), 1, '单张复制应有 1 个文件 URI');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some((t) => /Ctrl\+V/.test(t.textContent || '')), null, { timeout: 5000 });
  const toast = await page.locator('.toast').filter({ hasText: 'Ctrl+V' }).first().innerText();
  log('单张复制 OK:', toast.replace(/\n/g, ' '));

  // 全部复制（顶栏主按钮）
  await page.getByTestId('copy-all').click();
  await page.waitForTimeout(900);
  const uriCount = await clipUriCount();
  log('copy-all uri count', uriCount);
  assert.equal(uriCount, readyCount, '全部复制应写入所有成品文件');
  types = await clipTypes();
  assert.ok(types.some((t) => t.includes('text/uri-list')), '全部复制应写文件列表');
  log('全部复制 OK');

  // 勾选两张 -> 复制所选
  const readyCards = page.locator('.card[data-status="ready"]');
  await readyCards.nth(0).locator('.card-check').click();
  await readyCards.nth(1).locator('.card-check').click();
  await page.getByTestId('batch-copy').click();
  await page.waitForTimeout(700);
  assert.equal(await clipUriCount(), 2, '复制所选应只写勾选的 2 张');
  log('复制所选 OK');

  // 卡片悬浮复制按钮
  await page.getByTestId('select-all').click();
  await page.getByTestId('select-all').click();
  await readyCards.first().locator('.card-copy').click();
  await page.waitForTimeout(600);
  assert.equal(await clipUriCount(), 1, '卡片复制应只写 1 张');
  log('卡片复制 OK');

  assert.deepEqual(pageErrors, [], '不应有页面错误');
  await page.screenshot({ path: path.join(shots, 'copy-final.png') });
  log('ALL PASS');
} catch (e) {
  exit = 1;
  console.error('FAIL', e.message);
  await page.screenshot({ path: path.join(shots, 'failure.png') }).catch(() => {});
} finally {
  await app.close();
  process.exit(exit);
}
