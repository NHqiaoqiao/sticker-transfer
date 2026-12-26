import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const root = process.cwd();
const fixtures = path.join(root, 'test', 'web-fixtures');
const shots = path.join(root, 'test', 'shots-webdrop');
const exportRoot = path.join(root, 'test', 'webdrop-export');
fs.mkdirSync(shots, { recursive: true });
fs.rmSync(exportRoot, { recursive: true, force: true });
fs.mkdirSync(exportRoot, { recursive: true });

const routes = {
  '/avif_sample.avif': ['avif_sample.avif', 'image/avif'],
  '/vector_sample.svg': ['vector_sample.svg', 'image/svg+xml'],
  '/trap.html': ['trap.html', 'text/html'],
};
const server = http.createServer((req, res) => {
  const route = routes[req.url.split('?')[0]];
  if (!route) {
    res.writeHead(404).end('not found');
    return;
  }
  const [file, type] = route;
  if (file === 'trap.html') {
    const body = '<html><body>环境异常，请验证后访问</body></html>';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
    return;
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': fs.statSync(path.join(fixtures, file)).size });
  fs.createReadStream(path.join(fixtures, file)).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const env = { ...process.env, STICKER_ALLOW_LOCAL_URL: '1' };
delete env.ELECTRON_RUN_AS_NODE;
const packagedExe = process.env.STICKER_TEST_EXE;
const launchOptions = packagedExe
  ? { executablePath: packagedExe, args: ['--no-sandbox', '--disable-gpu', '--in-process-gpu'], env }
  : { args: ['.', '--no-sandbox', '--disable-gpu', '--in-process-gpu'], cwd: root, env };
const app = await electron.launch(launchOptions);
const page = await app.firstWindow();
page.on('pageerror', (err) => console.log('[pageerror]', err.message));
page.on('console', (msg) => { if (msg.type() === 'error') console.log('[console.error]', msg.text()); });
await page.waitForLoadState('domcontentloaded');
await page.waitForTimeout(400);

await app.evaluate(({ dialog }, target) => {
  dialog.showOpenDialog = async (_win, opts) => {
    if (String(opts.title).includes('导出')) return { canceled: false, filePaths: [target] };
    return { canceled: true, filePaths: [] };
  };
}, exportRoot);

const cards = () => page.evaluate(() => Array.from(document.querySelectorAll('.card')).map((c) => ({
  name: c.dataset.name,
  status: c.dataset.status,
  error: c.querySelector('.card-error-msg')?.innerText || null,
})));
const waitDone = async () => {
  for (let i = 0; i < 300; i += 1) {
    if ((await page.locator('.card.is-processing').count()) === 0) return;
    await page.waitForTimeout(200);
  }
  throw new Error('processing timeout');
};
const drop = async (spec) => {
  await page.evaluate(async ({ data, file }) => {
    const dt = new DataTransfer();
    Object.entries(data || {}).forEach(([type, value]) => dt.setData(type, value));
    if (file) {
      const bin = atob(file.b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
      dt.items.add(new File([arr], file.name, { type: file.type }));
    }
    ['dragenter', 'dragover', 'drop'].forEach((type) => {
      window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
  }, spec);
};
const svgDataUri = `data:image/svg+xml;base64,${fs.readFileSync(path.join(fixtures, 'vector_sample.svg')).toString('base64')}`;
const avifB64 = fs.readFileSync(path.join(fixtures, 'avif_sample.avif')).toString('base64');
let exitCode = 0;
try {
  await drop({ data: { 'text/html': `<div><img src="${base}/avif_sample.avif" data-src="${base}/avif_sample.avif"></div>` } });
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1, null, { timeout: 15000 });
  await waitDone();
  let list = await cards();
  console.log('html image ->', JSON.stringify(list[0]));
  assert.equal(list[0].status, 'ready');
  assert.equal(list[0].name, 'avif_sample');

  await drop({ data: { 'text/uri-list': `${base}/vector_sample.svg\r\n` } });
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 2, null, { timeout: 15000 });
  await waitDone();
  list = await cards();
  console.log('uri-list image ->', JSON.stringify(list[1]));
  assert.equal(list[1].status, 'ready');
  assert.equal(list[1].name, 'vector_sample');

  await drop({ file: { name: 'avif_sample.avif', type: 'image/avif', b64: avifB64 } });
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 3, null, { timeout: 15000 });
  await waitDone();
  list = await cards();
  console.log('avif file ->', JSON.stringify(list[2]));
  assert.equal(list[2].status, 'ready');

  await drop({ data: { 'text/plain': svgDataUri } });
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 4, null, { timeout: 15000 });
  await waitDone();
  list = await cards();
  console.log('data uri ->', JSON.stringify(list[3]));
  assert.equal(list[3].status, 'ready');
  assert.match(list[3].name, /^网页图片_/);

  await drop({ data: { 'text/uri-list': `${base}/trap.html\r\n` } });
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast-warn .toast-msg')).some((el) => /不是图片|登录|验证/.test(el.innerText)), null, { timeout: 15000 });
  assert.equal(await page.locator('.card').count(), 4);
  console.log('html trap ->', await page.locator('.toast-warn .toast-msg').last().innerText());

  await page.screenshot({ path: path.join(shots, '01-webdrop.png') });
  await page.getByTestId('copy-all').click();
  await page.waitForTimeout(700);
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
  assert.equal(uriCount, 4);
  console.log('WEB DROP E2E OK');
} catch (err) {
  exitCode = 1;
  console.error('WEB DROP E2E FAILED:', err);
  try { await page.screenshot({ path: path.join(shots, 'failure.png') }); } catch { /* noop */ }
} finally {
  await app.close().catch(() => {});
  server.close();
}
process.exit(exitCode);
