import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import path from 'node:path';

const root = process.cwd();
const packaged = process.env.STICKER_TEST_EXE;
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  ...(packaged ? { executablePath: packaged } : {}),
  args: [...(packaged ? [] : ['.']), '--no-sandbox', '--disable-gpu', '--in-process-gpu'],
  cwd: root,
  env,
});
const page = await app.firstWindow();
await page.waitForLoadState('domcontentloaded');
await page.waitForTimeout(400);
let exit = 0;
try {
  const size = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  console.log('• viewport', JSON.stringify(size));
  assert.ok(size.w <= 1080 && size.h <= 700, '默认窗口应缩小');
  const before = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    return { top: w.isAlwaysOnTop(), size: w.getSize() };
  });
  console.log('• window before', JSON.stringify(before));
  await page.getByTestId('pin-toggle').click();
  await page.waitForTimeout(400);
  const on = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop());
  assert.equal(on, true, '点击置顶后应置顶');
  assert.equal(await page.getByTestId('pin-toggle').getAttribute('aria-pressed'), 'true');
  await page.getByTestId('pin-toggle').click();
  await page.waitForTimeout(400);
  const off = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop());
  assert.equal(off, false, '再次点击应取消置顶');
  assert.equal(await page.getByTestId('pin-toggle').getAttribute('aria-pressed'), 'false');
  console.log('• pin toggle OK');
  console.log('PIN E2E OK');
} catch (e) {
  exit = 1;
  console.error('PIN E2E FAILED:', e.message);
} finally {
  await app.close();
}
process.exit(exit);
