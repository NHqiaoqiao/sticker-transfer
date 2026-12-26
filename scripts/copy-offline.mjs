import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const src = path.join(root, 'dist-offline', 'index.html');
const outDir = path.join(root, 'release');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'StickerTransfer-离线网页版.html');
fs.copyFileSync(src, out);
console.log(`offline html -> ${out} (${(fs.statSync(out).size / 1024).toFixed(1)} KB)`);
