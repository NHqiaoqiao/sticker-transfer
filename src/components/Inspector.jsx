import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CircleAlert,
  ClipboardCopy,
  Crop,
  Film,
  Heart,
  LoaderCircle,
  Pause,
  Play,
  ShieldCheck,
  Smile,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { exactKb, formatBytes, formatSeconds, outputExtension, sanitizeDisplayName } from '../lib/format.js';
import { ChatPreview } from './Brand.jsx';

function SpecEmpty() {
  return (
    <div className="insp-empty">
      <div className="insp-empty-art">
        <span className="mini-sticker mini-a"><Smile size={24} /></span>
        <span className="mini-sticker mini-b"><Sparkles size={19} /></span>
        <span className="mini-sticker mini-c"><Heart size={19} fill="currentColor" /></span>
      </div>
      <h3>选中一张表情，查看细节</h3>
      <p>改名字、调裁剪，或者看看它有没有通过微信规范自检。</p>
      <div className="steps">
        <div className="step"><span>01</span><div><b>导入</b><small>拖进来、选文件，或 Ctrl+V 粘贴</small></div></div>
        <div className="step"><span>02</span><div><b>修剪</b><small>自动裁成 240×240，可手动缩放取景</small></div></div>
        <div className="step"><span>03</span><div><b>发送</b><small>点「复制到微信」，在聊天框 Ctrl+V 直接发</small></div></div>
      </div>
      <div className="rule-card">
        <div className="rule-title"><ShieldCheck size={15} /> 贴贴按这套稳妥规格生成</div>
        <div className="rule-grid">
          <span><b>240×240</b> 像素</span>
          <span><b>≤ 500 KB</b> 单张</span>
          <span><b>PNG</b> 静态 / <b>GIF</b> 动图</span>
          <span><b>≤ 3 秒</b> 无限循环</span>
        </div>
      </div>
    </div>
  );
}

export default function Inspector({ item, itemNumber, onCommitName, onOpenCrop, onRequestDelete, onCopy }) {
  const [draft, setDraft] = useState(item?.name || '');
  const [playing, setPlaying] = useState(true);
  const inputRef = useRef(null);

  useEffect(() => {
    setDraft(item?.name || '');
  }, [item?.id, item?.name]);

  useEffect(() => {
    setPlaying(true);
  }, [item?.id]);

  const nameLength = useMemo(() => Array.from(draft || '').length, [draft]);
  const hasIllegal = /[\\/:*?"<>|\u0000-\u001f]/.test(draft || '');

  if (!item) return <aside className="inspector"><SpecEmpty /></aside>;

  const ready = item.status === 'ready';
  const processing = item.status === 'processing';
  const error = item.status === 'error';
  const isAnimated = ready && item.kind === 'animated';
  const ext = ready ? outputExtension(item.output) : '';
  const previewSrc = ready ? (isAnimated && !playing ? item.posterUrl : item.previewUrl) : '';

  const commitName = () => {
    if (!ready && !processing) return;
    const finalName = onCommitName(item.id, draft);
    if (typeof finalName === 'string') setDraft(finalName);
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      setDraft(item.name);
      event.currentTarget.blur();
      event.stopPropagation();
    }
  };

  const pctOfLimit = ready ? Math.min(100, Math.round((item.output.bytes / 500000) * 100)) : 0;

  return (
    <aside className={`inspector ${ready ? 'is-ready' : ''}`} aria-label="表情检查器">
      <div className="insp-head">
        <div className="insp-head-left">
          <span className="eyebrow">当前表情</span>
          <span className="insp-num">#{String(itemNumber).padStart(2, '0')}</span>
        </div>
        {ready && <span className="status-pill ok"><Check size={13} strokeWidth={3} /> 微信可用</span>}
        {processing && <span className="status-pill busy"><LoaderCircle size={13} className="spin" /> 处理中</span>}
        {error && <span className="status-pill bad"><CircleAlert size={13} /> 无法使用</span>}
      </div>

      {processing && (
        <div className="insp-processing">
          <div className="processing-art">
            <span className="spinner-ring big" style={{ '--p': Math.round((item.progress || 0.04) * 360) }} />
          </div>
          <h3>{item.progressLabel || '正在解析图片'}…</h3>
          <p>正在读取每一帧并生成 240×240 成品，请稍等片刻。</p>
          <div className="progress-track"><i style={{ width: `${Math.max(4, Math.round((item.progress || 0) * 100))}%` }} /></div>
          <span className="progress-num">{Math.round((item.progress || 0) * 100)}%</span>
        </div>
      )}

      {error && (
        <div className="insp-error" data-testid="inspector-error">
          <div className="error-art"><CircleAlert size={34} /></div>
          <h3>{item.error?.title || '无法使用这张图片'}</h3>
          <p className="error-detail">{item.error?.message}</p>
          <div className="error-tips">
            <b>可以这样处理</b>
            <span>· 换成 PNG、JPG、WebP、GIF、BMP、SVG 或 AVIF 图片（后两种会自动转成 PNG）</span>
            <span>· 确认图片能正常打开、没有损坏</span>
            <span>· 动图建议先裁到 3 秒以内、尺寸不超过 1080p</span>
          </div>
          <button type="button" className="btn btn-danger-soft btn-block" onClick={() => onRequestDelete(item.id)} data-testid="inspector-delete">
            <Trash2 size={16} /> 从表情库删除
          </button>
        </div>
      )}

      {ready && (
        <div className="insp-body">
          <div className="preview-row">
            <div className="preview-stage checker">
              <img src={previewSrc} alt={`${item.name} 成品预览`} draggable="false" data-testid="inspector-preview" />
              <span className="stage-pill">240 × 240</span>
              {isAnimated && (
                <button
                  type="button"
                  className="stage-play"
                  onClick={() => setPlaying((p) => !p)}
                  title={playing ? '暂停动图预览' : '播放动图预览'}
                  data-testid="play-toggle"
                >
                  {playing ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
                  {playing ? '暂停' : '播放'}
                </button>
              )}
              {item.busy && (
                <span className="stage-busy"><LoaderCircle size={15} className="spin" /> 正在重新生成…</span>
              )}
            </div>
            <ChatPreview src={previewSrc} alt="聊天效果预览" />
          </div>
          <div className="preview-caption">
            {isAnimated
              ? <><Film size={13} /> {playing ? '动图循环播放中' : '动图已暂停'} · {item.output.frames} 帧 · {formatSeconds(item.output.durationMs)}</>
              : <><Sparkles size={13} /> 静态表情 · 透明区域会保留</>}
          </div>

          <div className="name-block">
            <label className="field-label" htmlFor="sticker-name">
              <span>表情名称</span>
              <span className={`name-count ${nameLength > 32 ? 'over' : ''}`}>{nameLength}/32</span>
            </label>
            <div className={`name-input-wrap ${hasIllegal ? 'has-warn' : ''}`}>
              <input
                id="sticker-name"
                ref={inputRef}
                className="name-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitName}
                onKeyDown={handleKeyDown}
                maxLength={48}
                spellCheck={false}
                disabled={item.busy}
                data-testid="name-input"
              />
              <span className="name-ext">{ext}</span>
            </div>
            <div className="field-hint">
              {hasIllegal ? '文件名里不能有 \\ / : * ? " < > |，失焦后会自动替换掉。' : `导出为：${sanitizeDisplayName(draft || item.name)}${ext}`}
            </div>
          </div>

          <div className="meta-grid">
            <div className="meta-cell">
              <span className="meta-label">成品尺寸</span>
              <b className="meta-value">240×240</b>
              <small>原图 {item.source.width}×{item.source.height}</small>
            </div>
            <div className="meta-cell">
              <span className="meta-label">成品体积</span>
              <b className="meta-value">{exactKb(item.output.bytes)}</b>
              <small>占 500 KB 上限的 {pctOfLimit}%</small>
            </div>
            <div className="meta-cell">
              <span className="meta-label">成品格式</span>
              <b className="meta-value">{isAnimated ? 'GIF 动图' : 'PNG 静图'}</b>
              <small>{isAnimated ? `无限循环 · ${item.output.frames} 帧` : '支持透明底'}</small>
            </div>
            <div className="meta-cell">
              <span className="meta-label">原始文件</span>
              <b className="meta-value">{formatBytes(item.source.bytes)}</b>
              <small>{item.source.format} · {item.source.frames > 1 ? `${item.source.frames} 帧 / ${formatSeconds(item.source.durationMs)}` : '单帧'}</small>
            </div>
          </div>

          <div className="insp-actions">
            <button
              type="button"
              className="btn btn-copy-one"
              onClick={() => onCopy(item.id)}
              disabled={item.busy}
              title="复制这张到剪贴板，去微信聊天框 Ctrl+V 发送"
              data-testid="copy-one"
            >
              <ClipboardCopy size={17} /> 复制发微信
            </button>
            <button
              type="button"
              className="btn btn-crop"
              onClick={() => onOpenCrop(item.id)}
              disabled={item.busy}
              data-testid="open-crop"
            >
              {item.busy ? <LoaderCircle size={17} className="spin" /> : <Crop size={17} />}
              {item.busy ? '重新生成中…' : '裁剪/缩放'}
            </button>
            <button
              type="button"
              className="btn btn-icon-danger"
              onClick={() => onRequestDelete(item.id)}
              title="删除这个表情"
              aria-label="删除这个表情"
              disabled={item.busy}
              data-testid="inspector-delete"
            >
              <Trash2 size={17} />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
