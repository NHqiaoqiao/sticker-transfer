import React from 'react';
import { Check, CircleAlert, ClipboardCopy, LoaderCircle, Trash2, TriangleAlert } from 'lucide-react';

export default function StickerCard({
  item,
  index,
  selected,
  checked,
  onSelect,
  onToggleCheck,
  onDelete,
  onOpenCrop,
  onCopy,
}) {
  const ready = item.status === 'ready';
  const processing = item.status === 'processing';
  const error = item.status === 'error';
  const isAnimated = ready && item.kind === 'animated';
  const warnCount = ready ? item.warnings.length : 0;
  const warnTone = ready && item.warnings.some((w) => w.level === 'warn');

  const handleCheck = (event) => {
    event.stopPropagation();
    onToggleCheck(item.id);
  };
  const handleDelete = (event) => {
    event.stopPropagation();
    onDelete(item.id);
  };
  const handleCopy = (event) => {
    event.stopPropagation();
    onCopy?.(item.id);
  };

  return (
    <article
      className={[
        'card',
        selected ? 'is-selected' : '',
        checked ? 'is-checked' : '',
        error ? 'is-error' : '',
        processing ? 'is-processing' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => onSelect(item.id)}
      onDoubleClick={() => { if (ready && onOpenCrop) onOpenCrop(item.id); }}
      aria-label={`表情 ${item.name}`}
      data-testid={`card-${item.id}`}
      data-name={item.name}
      data-status={item.status}
    >
      <div className={`card-preview checker ${error ? 'is-error-bg' : ''}`}>
        {processing && (
          <div className="card-loading">
            <span className="spinner-ring" style={{ '--p': Math.round((item.progress || 0.04) * 360) }} />
            <span className="card-loading-text">{item.progressLabel || '正在解析'} {Math.round((item.progress || 0) * 100)}%</span>
            <span className="shimmer" />
          </div>
        )}
        {error && (
          <div className="card-error">
            <span className="card-error-icon"><CircleAlert size={24} /></span>
            <strong>{item.error?.title || '无法使用'}</strong>
            <span className="card-error-msg">{item.error?.message}</span>
          </div>
        )}
        {ready && (
          <img
            className="card-img"
            src={item.previewUrl}
            alt={item.name}
            draggable="false"
            loading="lazy"
          />
        )}

        {!error && (
          <span className={`fmt-badge ${isAnimated ? 'animated' : 'static'}`}>
            <i />
            {processing ? '解析中' : (isAnimated ? 'GIF 动图' : 'PNG 静图')}
          </span>
        )}

        <button
          type="button"
          className={`card-check ${checked ? 'is-on' : ''}`}
          onClick={handleCheck}
          title={checked ? '取消勾选' : '勾选，用于批量操作'}
          aria-label={checked ? '取消勾选' : '勾选'}
          aria-pressed={checked}
        >
          {checked && <Check size={14} strokeWidth={3} />}
        </button>

        {ready && (
          <button
            type="button"
            className="card-copy"
            onClick={handleCopy}
            title="复制这张，去微信 Ctrl+V 发送"
            aria-label="复制这张到剪贴板"
            data-testid={`card-copy-${item.id}`}
          >
            <ClipboardCopy size={15} />
          </button>
        )}

        <button
          type="button"
          className="card-trash"
          onClick={handleDelete}
          title="删除这个表情"
          aria-label="删除这个表情"
        >
          <Trash2 size={15} />
        </button>

        {ready && item.busy && (
          <span className="card-updating"><LoaderCircle size={14} className="spin" /> 更新中</span>
        )}
      </div>

      <div className="card-meta">
        <div className="card-name-row">
          <span className="card-index">{String(index + 1).padStart(2, '0')}</span>
          <span className="card-name" title={item.name}>{item.name}</span>
        </div>
        <div className="card-sub">
          {error && <span className="danger-text">{item.error?.title || '处理失败'}</span>}
          {processing && <span>正在生成 240×240 成品…</span>}
          {ready && (
            <>
              <span>{isAnimated ? `${item.output.frames} 帧` : '静态'} · {Math.round(item.output.bytes / 1024)} KB</span>
              {warnCount > 0 && (
                <span className={`sub-warn ${warnTone ? 'warn' : 'info'}`} title={item.warnings.map((w) => w.message).join('\n')}>
                  <TriangleAlert size={11} />
                  {warnTone ? '已处理' : '已优化'}
                </span>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  );
}
