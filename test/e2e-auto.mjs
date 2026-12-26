import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const fixtures = path.join(root, 'test', 'fixtures');
const pickPaths = [path.join(fixtures, 'cat_happy.png'), path.join(fixtures, 'dance.gif')];
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ['.', '--no-sandbox', '--disable-gpu', '--in-process-gpu'], cwd: root, env });
const page = await app.firstWindow();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.waitForLoadState('domcontentloaded');
await page.waitForTimeout(400);
await app.evaluate(({ dialog }, payload) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: payload });
}, pickPaths);

const readClip = () => app.evaluate(async () => {
  const e = process.mainModule.require('electron');
  const items = await e.clipboard.read();
  const types = items.map((i) => i.types);
  let files = [];
  for (const item of items) {
    if (item.types.includes('text/uri-list')) {
      const text = await (await item.getType('text/uri-list')).text();
      files = text.split(/\r?\n/).filter(Boolean).map((u) => decodeURIComponent(u.replace(/^file:\/\/\//, '')));
    }
  }
  return { types, files };
});
const waitDone = async () => {
  for (let i = 0; i < 300; i += 1) {
    if ((await page.locator('.card.is-processing').count()) === 0 && (await page.locator('.card[data-status="ready"]').count()) === 2) return;
    await page.waitForTimeout(200);
  }
  throw new Error('processing timeout');
};
let exit = 0;
try {
  assert.equal(await page.getByTestId('save-files').count(), 0, '不应有保存成品按钮');
  await page.getByTestId('pick-files').click();
  await page.waitForSelector('.card');
  await waitDone();
  await page.waitForTimeout(800);
  const toast = await page.locator('.toast').last().innerText();
  console.log('• toast:', toast.replace(/\s+/g, ' ').slice(0, 70));
  assert.ok(toast.includes('已自动复制'), '处理完成应自动复制并提示');
  const clip = await readClip();
  console.log('• types:', JSON.stringify(clip.types));
  console.log('• files:', JSON.stringify(clip.files.map((f) => path.basename(f))));
  assert.ok(clip.types.some((t) => t.includes('image/png')), '剪贴板应含图片位图');
  assert.equal(clip.files.length, 1, '剪贴板应自动写入最新完成的 1 个成品');
  const file = clip.files[0];
  assert.ok(/\.gif$/i.test(file), '剪贴板文件应为 .gif');
  const buf = fs.readFileSync(file);
  assert.equal(buf.toString('ascii', 0, 6), 'GIF89a', '剪贴板文件内容应为 GIF');
  assert.equal(buf.readUInt16LE(6), 240);
  assert.equal(buf.readUInt16LE(8), 240);
  console.log('• gif bytes:', buf.length);
  assert.equal(pageErrors.length, 0, '不应有页面错误');
  console.log('AUTO COPY E2E OK');
} catch (e) {
  exit = 1;
  console.error('AUTO COPY E2E FAILED:', e.message);
} finally {
  await app.close();
}
process.exit(exit);
