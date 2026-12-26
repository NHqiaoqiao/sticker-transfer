import React from 'react';
import { ClipboardPaste, ImagePlus, ShieldCheck } from 'lucide-react';
import { EmptyIllustration } from './Brand.jsx';

export default function EmptyState({ onPick, onPaste, pasteBusy }) {
  return (
    <div className="empty">
      <div className="empty-glow" />
      <EmptyIllustration />
      <div className="empty-copy">
        <span className="empty-kicker">WECHAT STICKER STUDIO</span>
        <h2>把表情拖进来，<br />剩下的交给贴贴。</h2>
        <p>
          拖入图片或动图，或按 <kbd>Ctrl</kbd> + <kbd>V</kbd> 粘贴截图。
          自动裁成 240×240、压进 500 KB，点「复制到微信」就能在聊天框直接粘贴发送。
        </p>
      </div>
      <div className="empty-actions">
        <button type="button" className="btn btn-primary btn-lg" onClick={onPick}>
          <ImagePlus size={18} />
          选择图片
        </button>
        <button type="button" className="btn btn-secondary btn-lg" onClick={onPaste} disabled={pasteBusy}>
          <ClipboardPaste size={18} />
          {pasteBusy ? '正在读取剪贴板…' : '粘贴剪贴板'}
        </button>
      </div>
      <div className="empty-specs">
        <span><b>240×240</b> 像素</span>
        <span><b>≤ 500 KB</b> 单张</span>
        <span><b>GIF</b> 动图 · <b>PNG</b> 静图</span>
        <span><b>≤ 3 秒</b> 循环播放</span>
      </div>
      <div className="empty-formats">
        <ShieldCheck size={14} />
        支持 PNG、JPG、WebP、GIF、BMP 批量导入 · 全程本地处理，图片不会上传
      </div>
    </div>
  );
}
