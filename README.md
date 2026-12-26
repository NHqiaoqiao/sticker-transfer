# 贴贴表情工坊

把图片和动图做成 240×240 的微信表情。导入后自动处理并写进剪贴板，切到微信 Ctrl+V 发送。

在线版：https://nhqiaoqiao.github.io/tietie-sticker-studio/ （请用 Chrome 或 Edge）

离线网页版：`npm run build:offline` 生成 `release/贴贴表情工坊-离线网页版.html`，双击用 Chrome 或 Edge 打开。单个 HTML 文件，不需要服务器和网络。

## 处理规则

- 静态图输出 PNG，动图输出 GIF：≤3 秒、≤24 帧、≤500 KB、无限循环。
- 支持导入 PNG、JPG、WebP、GIF、BMP、SVG、AVIF、APNG；拖入、粘贴、选文件都可以，也能直接拖网页上的图片。
- 支持手动裁剪、单张/批量命名、多选删除和筛选。桌面版还能窗口置顶、一次复制多张。
- 图片在本地处理，不上传服务器。

## 三个版本

| | 网页版 / 离线网页版 | 桌面轻量版 |
|---|---|---|
| 打开方式 | 浏览器打开在线地址，或双击离线 HTML | 双击 exe |
| 剪贴板 | 一张 PNG 位图 | 首帧位图 + GIF 文件列表 |
| 多选复制 | 只复制最后一张 | 全部复制 |
| 从网页拖图 | 直连失败时走公共 CORS 代理 | 本机直接抓取 |
| 窗口置顶 | 无 | 有 |
| 发到微信后「添加到表情」 | 不支持 | 支持 |

网页受浏览器限制：Chrome 只允许网页往系统剪贴板写 PNG 位图，不允许写 GIF 或文件列表。所以网页版、离线网页版粘贴到微信的只是普通 PNG 图片；需要「添加到表情」就用桌面轻量版（`release/贴贴表情工坊-轻量版.exe`，约 12 MB，双击即用、离线）。

桌面版有 Tauri 轻量版和 Electron 便携版，源码分别在 `src-tauri/` 和 `electron/`；Electron 版主要是留作备用。

## 本地运行

```bash
npm install
npm run dev:renderer        # 开发模式，http://localhost:5173
npm run build:renderer      # 构建静态网页到 dist/
npm run build:offline       # 构建单文件离线版到 release/贴贴表情工坊-离线网页版.html
npm run test:e2e:webpage    # 用本机 Chrome/Edge 跑网页版端到端测试
npm run test:e2e:offline    # 双击离线版流程测试（有头浏览器 + 读取 Windows 剪贴板）
```

构建桌面版（Windows）：

```bash
npm run tauri:build         # Tauri 轻量版
npm run dist                # Electron 便携版
```

## 部署

推送到 `main` 后，`.github/workflows/deploy.yml` 会自动构建并发布到 GitHub Pages。新仓库需要在 **Settings → Pages** 里把 Source 设为 **GitHub Actions**。

## 目录

```
src/          前端源码（React + Vite），worker/ 里做图片解码和编码
electron/     Electron 便携版主进程与 preload
src-tauri/    Tauri 轻量版（Rust）
scripts/      离线单文件复制、轻量版构建脚本
test/         Playwright 端到端测试与素材
public/       favicon
```
