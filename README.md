# Sticker Transfer

把图片和动图做成 240×240 的微信表情。导入后自动处理并写进剪贴板，切到微信 Ctrl+V 发送。

## 下载

- **Windows 轻量版**：到 [Releases](https://github.com/NHqiaoqiao/sticker-transfer/releases/latest) 下载 `StickerTransfer-1.0.5-win-x64.exe`，双击使用，离线，约 12 MB。
- **在线版**：https://nhqiaoqiao.github.io/sticker-transfer/ （Chrome 或 Edge）
- **离线网页版**：`npm run build:offline` 生成 `release/StickerTransfer-离线网页版.html`，双击用 Chrome 或 Edge 打开，单文件，不需要网络。

轻量版把首帧位图和 GIF 文件一起放进剪贴板，粘贴到微信发送后，右键或长按有「添加到表情」。浏览器只允许网页写 PNG 位图，不能写 GIF 或文件列表；在线版、离线网页版发到微信的是普通图片，没有「添加到表情」，动图也只保留首帧。

## 功能

- 静态图输出 PNG，动图输出 GIF：≤ 3 秒、≤ 24 帧、≤ 500 KB、无限循环，自动裁成 240×240。
- 支持 PNG、JPG、WebP、GIF、BMP、SVG、AVIF、APNG；拖入、粘贴、选文件都可以，也能把网页上的图拖进来。
- 可改名、手动裁剪、多选删除、筛选。轻量版支持窗口置顶和一次复制多张。
- 图片全部在本地处理，不上传。

## 本地运行

```bash
npm install
npm run dev:renderer        # 开发模式，http://localhost:5173
npm run build:renderer      # 构建网页到 dist/
npm run build:offline       # 构建单文件离线版到 release/StickerTransfer-离线网页版.html
npm run test:e2e:webpage    # 网页版端到端测试
npm run test:e2e:offline    # 离线单文件端到端测试（有头浏览器 + 读取 Windows 剪贴板）
npm run tauri:build         # 构建 Windows 轻量版（Rust）
npm run dist                # 构建 Electron 便携版
```

## 发布

推送到 `main` 后，GitHub Actions 自动构建并部署到 GitHub Pages。仓库 Settings → Pages 的 Source 设为 GitHub Actions。

Windows 轻量版构建后位于 `src-tauri/target/release/sticker-transfer.exe`，重命名为 `StickerTransfer-<version>-win-x64.exe` 上传到 GitHub Releases。

## 目录

```
src/          前端（React + Vite），worker/ 负责图片解码和编码
src-tauri/    Windows 轻量版（Tauri 2 + Rust）
electron/     Electron 便携版主进程与 preload
scripts/      复制离线单文件
test/         Playwright 端到端测试与素材
public/       图标
```
