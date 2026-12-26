import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Crop, LoaderCircle, Move, RotateCcw, Timer, X, ZoomIn, ZoomOut } from 'lucide-react';
import { formatSeconds } from '../lib/format.js';

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

export default function CropModal({ item, originalUrl, busy, onApply, onClose }) {
  const initial = item.crop || { zoom: 1, offsetX: 0, offsetY: 0, durationMode: 'speed' };
  const [zoom, setZoom] = useState(clamp(Number(initial.zoom) || 1, 1, 3));
  const [offsetX, setOffsetX] = useState(clamp(Number(initial.offsetX) || 0, -1, 1));
  const [offsetY, setOffsetY] = useState(clamp(Number(initial.offsetY) || 0, -1, 1));
  const [durationMode, setDurationMode] = useState(initial.durationMode === 'trim' ? 'trim' : 'speed');
  const [stageSize, setStageSize] = useState(400);
  const [dragging, setDragging] = useState(false);
  const stageRef = useRef(null);
  const dragRef = useRef(null);

  const sw = item.source.width;
  const sh = item.source.height;
  const longGif = item.kind === 'animated' && item.source.durationMs > 3000;

  const layout = useMemo(() => {
    const base = Math.max(stageSize / sw, stageSize / sh);
    const s = base * zoom;
    const scaledW = sw * s;
    const scaledH = sh * s;
    const overflowX = Math.max(0, (scaledW - stageSize) / 2);
    const overflowY = Math.max(0, (scaledH - stageSize) / 2);
    return {
      scaledW,
      scaledH,
      overflowX,
      overflowY,
      left: (stageSize - scaledW) / 2 + offsetX * overflowX,
      top: (stageSize - scaledH) / 2 + offsetY * overflowY,
    };
  }, [stageSize, sw, sh, zoom, offsetX, offsetY]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const measure = () => setStageSize(el.clientWidth || 400);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (busy) return;
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.08 : 0.08;
      setZoom((z) => Number(clamp(z + delta, 1, 3).toFixed(3)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [busy]);

  const onPointerDown = (e) => {
    if (busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { px: e.clientX, py: e.clientY, ox: offsetX, oy: offsetY };
    setDragging(true);
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    if (layout.overflowX > 1) {
      const nx = clamp(d.ox + (e.clientX - d.px) / layout.overflowX, -1, 1);
      setOffsetX(Number(nx.toFixed(3)));
    }
    if (layout.overflowY > 1) {
      const ny = clamp(d.oy + (e.clientY - d.py) / layout.overflowY, -1, 1);
      setOffsetY(Number(ny.toFixed(3)));
    }
  };

  const endDrag = (e) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };

  const reset = useCallback(() => {
    if (busy) return;
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
    setDurationMode('speed');
  }, [busy]);

  const stepZoom = (delta) => {
    if (busy) return;
    setZoom((z) => Number(clamp(z + delta, 1, 3).toFixed(3)));
  };

  const apply = () => {
    if (busy) return;
    onApply({
      zoom: Number(zoom.toFixed(3)),
      offsetX: Number(offsetX.toFixed(3)),
      offsetY: Number(offsetY.toFixed(3)),
      durationMode,
    });
  };

  const atDefault = Math.abs(zoom - 1) < 0.001 && Math.abs(offsetX) < 0.001 && Math.abs(offsetY) < 0.001 && durationMode === (initial.durationMode || 'speed');

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal crop-modal" role="dialog" aria-modal="true" aria-label="裁剪与缩放" data-testid="crop-modal">
        <div className="modal-head">
          <div className="modal-head-title">
            <span className="modal-icon"><Crop size={19} /></span>
            <div>
              <h3>裁剪与缩放</h3>
              <p>{item.name} · 原图 {sw}×{sh}，成品固定 240×240</p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={busy} aria-label="关闭裁剪窗口">
            <X size={19} />
          </button>
        </div>

        <div className="crop-layout">
          <div className="crop-left">
            <div
              ref={stageRef}
              className={`crop-stage checker ${dragging ? 'is-dragging' : ''}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              data-testid="crop-stage"
            >
              <img
                src={originalUrl}
                alt="原始素材"
                draggable="false"
                style={{
                  width: `${layout.scaledW}px`,
                  height: `${layout.scaledH}px`,
                  left: `${layout.left}px`,
                  top: `${layout.top}px`,
                }}
              />
              <div className="crop-grid" aria-hidden="true"><i /><i /><i /><i /></div>
              <div className="crop-corner tl" /><div className="crop-corner tr" />
              <div className="crop-corner bl" /><div className="crop-corner br" />
              <span className="crop-tag"><Move size={12} /> 框内即成品 · 拖动取景</span>
            </div>

            <div className="zoom-row">
              <button type="button" className="zoom-btn" onClick={() => stepZoom(-0.1)} disabled={busy || zoom <= 1} aria-label="缩小">
                <ZoomOut size={17} />
              </button>
              <input
                type="range"
                min="1"
                max="3"
                step="0.01"
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                disabled={busy}
                aria-label="缩放比例"
                data-testid="zoom-range"
                style={{ '--fill': `${((zoom - 1) / 2) * 100}%` }}
              />
              <button type="button" className="zoom-btn" onClick={() => stepZoom(0.1)} disabled={busy || zoom >= 3} aria-label="放大">
                <ZoomIn size={17} />
              </button>
              <span className="zoom-value" data-testid="zoom-value">{Math.round(zoom * 100)}%</span>
            </div>
            <div className="crop-tools-row">
              <span className="crop-hint">1× 为铺满裁切；放大后拖动画面，把主体挪到框中央。滚轮也可缩放。</span>
              <button type="button" className="text-btn" onClick={reset} disabled={busy || atDefault}>
                <RotateCcw size={13} /> 重置
              </button>
            </div>

            {item.kind === 'animated' && (
              <div className="duration-block">
                <div className="duration-title">
                  <Timer size={15} />
                  {longGif ? (
                    <span>原动图 <b>{formatSeconds(item.source.durationMs)}</b>，超过 3 秒上限，怎么处理？</span>
                  ) : (
                    <span>动图时长 <b>{formatSeconds(item.source.durationMs)}</b>，在 3 秒以内，无需截短。</span>
                  )}
                </div>
                {longGif && (
                  <>
                    <div className="seg" role="group" aria-label="过长动图处理方式">
                      <button
                        type="button"
                        className={durationMode === 'speed' ? 'is-active' : ''}
                        onClick={() => setDurationMode('speed')}
                        disabled={busy}
                        data-testid="duration-speed"
                      >
                        加速全程
                        <small>保留全部动作，播放更快</small>
                      </button>
                      <button
                        type="button"
                        className={durationMode === 'trim' ? 'is-active' : ''}
                        onClick={() => setDurationMode('trim')}
                        disabled={busy}
                        data-testid="duration-trim"
                      >
                        只取前 3 秒
                        <small>保持原速，截掉后面内容</small>
                      </button>
                    </div>
                    <p className="duration-note">微信自定义动图建议控制在 3 秒内；两种方式都会重新抽帧并压进 500 KB。</p>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="crop-right">
            <div className="crop-preview-card">
              <div className="crop-preview-head">
                <span>当前成品</span>
                <span className="crop-preview-size">240×240</span>
              </div>
              <div className="crop-preview-stage checker">
                <img src={item.previewUrl} alt="当前成品预览" draggable="false" />
                {busy && (
                  <div className="crop-busy">
                    <LoaderCircle size={20} className="spin" />
                    <span>正在重新生成…</span>
                  </div>
                )}
              </div>
              <div className="crop-preview-meta">
                <span><b>{(item.output.bytes / 1024).toFixed(1)} KB</b></span>
                <span>{item.kind === 'animated' ? `${item.output.frames} 帧 · ${formatSeconds(item.output.durationMs)}` : 'PNG 静图'}</span>
              </div>
              <p className="crop-preview-note">点击「应用」后，会按新的取景重新生成并更新这里。</p>
            </div>

            <div className="crop-tips">
              <b>取景小提示</b>
              <span>· 表情在聊天里只有巴掌大，主体占画面 70% 左右最醒目</span>
              <span>· 主体靠边时先放大，再拖动画面把它挪回取景框中间</span>
              <span>· 非正方形原图只能保留其中一块，先想好最想留下哪个表情</span>
              <span>· 原图不足 240 像素时放大后会变糊，建议换清晰原图</span>
            </div>
          </div>
        </div>

        <div className="modal-foot">
          <span className="foot-note">缩放 {Math.round(zoom * 100)}% · 水平 {Math.round(offsetX * 100)}% · 垂直 {Math.round(offsetY * 100)}%</span>
          <div className="foot-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>取消</button>
            <button type="button" className="btn btn-primary" onClick={apply} disabled={busy || atDefault} data-testid="apply-crop">
              {busy ? <LoaderCircle size={16} className="spin" /> : <Check size={17} />}
              {busy ? '正在重新生成…' : '应用并重新生成'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
