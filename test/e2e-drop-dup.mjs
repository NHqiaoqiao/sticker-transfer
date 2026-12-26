import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const png = fs.readFileSync(path.join(root, 'test', 'fixtures', 'cat_happy.png'));
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'sticker-ud-'));
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/403')) {
    res.writeHead(403, { 'Content-Type': 'text/html' }).end('<html>blocked</html>');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length });
  res.end(png);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const env = { ...process.env, STICKER_ALLOW_LOCAL_URL: '1' };
delete env.ELECTRON_RUN_AS_NODE;
const packagedExe = process.env.STICKER_TEST_EXE;
const launchOptions = packagedExe
  ? { executablePath: packagedExe, args: [`--user-data-dir=${userData}`, '--no-sandbox', '--disable-gpu', '--in-process-gpu'], env }
  : { args: ['.', `--user-data-dir=${userData}`, '--no-sandbox', '--disable-gpu', '--in-process-gpu'], cwd: root, env };
const app = await electron.launch(launchOptions);
const page = await app.firstWindow();
page.on('pageerror', (err) => console.log('[pageerror]', err.message));
await page.waitForLoadState('domcontentloaded');
await page.waitForTimeout(500);

const cards = () => page.evaluate(() => Array.from(document.querySelectorAll('.card')).map((c) => ({
  name: c.dataset.name,
  status: c.dataset.status,
  error: c.querySelector('.card-error-msg')?.innerText || null,
})));
const waitCards = async (n) => {
  for (let i = 0; i < 150; i += 1) {
    if ((await page.locator('.card').count()) === n && (await page.locator('.card.is-processing').count()) === 0) return;
    await page.waitForTimeout(100);
  }
  throw new Error(`waitCards timeout: expected ${n}`);
};
const drop = (file, data) => page.evaluate(({ files, dataMap }) => {
  const dt = new DataTransfer();
  Object.entries(dataMap || {}).forEach(([type, value]) => dt.setData(type, value));
  for (const f of files || []) {
    const bin = atob(f.b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
    dt.items.add(new File([arr], f.name, { type: f.type || '' }));
  }
  ['dragenter', 'dragover', 'drop'].forEach((type) => {
    window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
}, { files: file || [], dataMap: data || {} });

const garbage = Buffer.from('<html><body>blocked</body></html>').toString('base64');
const valid = png.toString('base64');
let exitCode = 0;
try {
  await drop([{ name: '640', b64: garbage }], { 'text/html': `<img src="${base}/640?wx_fmt=png">` });
  await waitCards(1);
  let list = await cards();
  console.log('1: 640 junk file + html url ->', JSON.stringify(list));
  assert.equal(list[0].status, 'ready');
  assert.match(list[0].name, /^公众号图片_/);

  await drop([{ name: '640', b64: valid }], { 'text/html': `<img src="${base}/640?wx_fmt=png">` });
  await waitCards(2);
  list = await cards();
  console.log('2: 640 valid file + html url ->', JSON.stringify(list));
  assert.equal(list.length, 2);
  assert.equal(list[1].status, 'ready');

  await drop([{ name: '640', b64: valid }], { 'text/html': `<img src="${base}/403/640?wx_fmt=png">` });
  await waitCards(3);
  list = await cards();
  console.log('3: source 403 + valid local copy ->', JSON.stringify(list));
  assert.equal(list[2].status, 'ready');
  assert.equal(list[2].name, '640');

  await drop([{ name: 'notes.txt', b64: garbage }]);
  await waitCards(4);
  list = await cards();
  console.log('4: local junk only ->', JSON.stringify(list));
  assert.equal(list[3].status, 'error');

  await drop([{ name: 'cat_happy.png', b64: valid }]);
  await waitCards(5);
  list = await cards();
  console.log('5: local image only ->', JSON.stringify(list));
  assert.equal(list[4].status, 'ready');
  console.log('DROP DUP E2E OK');
} catch (err) {
  exitCode = 1;
  console.error('DROP DUP E2E FAILED:', err);
} finally {
  await app.close().catch(() => {});
  server.close();
  fs.rmSync(userData, { recursive: true, force: true });
}
process.exit(exitCode);
