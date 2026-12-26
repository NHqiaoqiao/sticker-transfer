# 贴贴表情工坊

把静态图片和动图做成可以直接在微信里用的表情包：统一裁成 **240×240**、静态输出 **PNG**、动图压成 **≤3 秒 / ≤24 帧 / ≤500 KB 的循环 GIF**，处理完成后自动写入剪贴板，切到微信 `Ctrl+V` 就能发送。

- 网页版：纯前端，图片全部在浏览器本地处理，不上传服务器，可直接部署到 GitHub Pages。
- 桌面版：Electron 便携版 / Tauri 轻量版（Windows `.exe`）。

## 在线使用（网页版）

部署后地址形如：`https://<你的 GitHub 用户名>.github.io/<仓库名>/`

推荐用 **Chrome / Edge** 打开（需要浏览器支持 `navigator.clipboard.write` 与 `ClipboardItem`）。

## 功能

- 拖入本地图片 / 从网页拖图片 / 粘贴截图 / 选择文件导入
- 支持 PNG、JPG、WebP、GIF、BMP、SVG、AVIF、APNG
- 自动裁剪缩放、透明区域保留、动图压帧压时长
- 处理完成自动复制到剪贴板，无需手动点按钮
- 手动裁剪、单张命名、批量命名、勾选批量复制 / 删除、筛选、置顶（桌面版）
- 全程本地处理，无后端、无上报

## 网页版与桌面版的区别

| 能力 | 网页版 | 桌面版 |
|---|---|---|
| 导入、裁剪、压缩、命名 | 支持 | 支持 |
| 自动写入剪贴板 | 支持（Chrome / Edge） | 支持 |
| 剪贴板内容 | `text/html`（GIF Data URL）+ `image/png` 首帧位图 | 首帧位图 + GIF 文件列表（`CF_HDROP`） |
| 一次复制多张 | 只复制最后一张 | 多张文件列表 |
| 从网页拖图 | 直连失败时走公共 CORS 代理（images.weserv.nl / corsproxy.io / allorigins） | 主进程直接抓取，可带 Referer |
| 窗口置顶 | 无此按钮 | 支持 |

浏览器剪贴板无法写入真正的 GIF 图片格式，网页版用 `text/html` 里的 `<img src="data:image/gif;base64,...">` 弥补；不同版本的微信客户端对 HTML 粘贴的处理不一样，如果粘贴后不是动图，请使用桌面版或微信表情面板手动添加。

## 本地开发

```bash
npm install
npm run dev:renderer        # 本地开发 http://localhost:5173
npm run build:renderer      # 构建静态网页到 dist/
npm run test:e2e:webpage    # 用本机 Chrome/Edge 跑网页版端到端测试
```

桌面版构建（Windows）：

```bash
npm run tauri:build         # Tauri 轻量版，产物在 src-tauri/target/release/
npm run dist                # Electron 便携版，产物在 release/
```

## 部署到 GitHub Pages

仓库已带好 `.github/workflows/deploy.yml`，推送到 `main` 后自动构建并发布。

1. 在 GitHub 新建一个仓库（公开仓库才能免费用 Pages）。
2. 在本地推送代码：

   ```bash
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git push -u origin main
   ```

3. 打开仓库 **Settings → Pages → Build and deployment**，把 **Source** 选成 **GitHub Actions**。
4. 等 **Actions** 里的 `Deploy web to GitHub Pages` 跑完，访问 `https://<你的用户名>.github.io/<仓库名>/`。

`vite.config.js` 里 `base: './'`，资源用相对路径，放在仓库子路径下也能正常加载。

## 目录结构

```
src/                    前端源码（React + Vite）
  App.jsx               主界面与导入/复制/裁剪流程
  lib/web-api.js        网页版 stickerAPI（文件选择、剪贴板、抓图）
  lib/tauri-api.js      Tauri 桌面版接口
  lib/webdrop.js        网页拖图来源解析
  worker/processor.worker.js  图片解码、裁剪、PNG/GIF 编码（Web Worker）
src-tauri/              Tauri 2 轻量版（Rust）
electron/               Electron 便携版主进程与 preload
test/                   Playwright 端到端测试与素材
public/                 静态资源（favicon）
.github/workflows/      GitHub Pages 自动部署
```
