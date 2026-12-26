import React, { useEffect, useMemo, useState } from 'react';
import { ListRestart, X } from 'lucide-react';
import { extensionForKind, pad2, sanitizeDisplayName } from '../lib/format.js';

export default function RenameModal({ items, checkedIds, onApply, onClose }) {
  const checkedCount = checkedIds.size;
  const [scope, setScope] = useState(checkedCount > 0 ? 'checked' : 'all');
  const [prefix, setPrefix] = useState('表情');
  const [start, setStart] = useState('1');

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const activeScope = scope === 'checked' && checkedCount > 0 ? 'checked' : 'all';
  const targets = useMemo(
    () => items.filter((it) => (activeScope === 'checked' ? checkedIds.has(it.id) : true)),
    [items, activeScope, checkedIds],
  );
  const startNum = Math.max(1, Math.min(999, parseInt(start, 10) || 1));
  const cleanPrefix = sanitizeDisplayName(prefix, '表情').slice(0, 24);
  const preview = targets.slice(0, 4).map((it, i) => `${cleanPrefix}_${pad2(startNum + i)}${extensionForKind(it.kind === 'animated' ? 'animated' : 'static')}`);

  const apply = () => {
    if (!targets.length) return;
    onApply({ scope: activeScope, prefix: cleanPrefix, start: startNum });
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal small-modal" role="dialog" aria-modal="true" aria-label="批量命名" data-testid="rename-modal">
        <div className="modal-head">
          <div className="modal-head-title">
            <span className="modal-icon warm"><ListRestart size={19} /></span>
            <div>
              <h3>批量命名</h3>
              <p>按当前表情库顺序，统一改成「前缀_序号」</p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭批量命名"><X size={19} /></button>
        </div>

        <div className="modal-body">
          <div className="form-block">
            <span className="form-label">作用范围</span>
            <div className="seg seg-compact" role="group" aria-label="重命名范围">
              <button type="button" className={activeScope === 'all' ? 'is-active' : ''} onClick={() => setScope('all')} data-testid="scope-all">
                全部表情 <small>{items.length} 个</small>
              </button>
              <button
                type="button"
                className={activeScope === 'checked' ? 'is-active' : ''}
                onClick={() => setScope('checked')}
                disabled={checkedCount === 0}
                title={checkedCount === 0 ? '请先在卡片右上角勾选表情' : ''}
                data-testid="scope-checked"
              >
                仅已勾选 <small>{checkedCount} 个</small>
              </button>
            </div>
          </div>

          <div className="form-row">
            <div className="form-block grow">
              <label className="form-label" htmlFor="rename-prefix">名称前缀</label>
              <input
                id="rename-prefix"
                className="text-input"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                maxLength={24}
                placeholder="例如：小猫、打工人、表情"
                autoFocus
                data-testid="rename-prefix"
              />
              <span className="form-help">非法字符会被自动替换；重名会自动加序号后缀。</span>
            </div>
            <div className="form-block w-110">
              <label className="form-label" htmlFor="rename-start">起始序号</label>
              <input
                id="rename-start"
                className="text-input"
                type="number"
                min="1"
                max="999"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                data-testid="rename-start"
              />
            </div>
          </div>

          <div className="rename-preview">
            <span className="form-label">命名预览</span>
            <div className="rename-chips">
              {preview.map((name, i) => <span key={i} className="rename-chip">{name}</span>)}
              {targets.length > 4 && <span className="rename-more">… 共 {targets.length} 个</span>}
            </div>
          </div>
        </div>

        <div className="modal-foot">
          <span className="foot-note">将重命名 {targets.length} 个表情</span>
          <div className="foot-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>取消</button>
            <button type="button" className="btn btn-primary" onClick={apply} disabled={targets.length === 0} data-testid="rename-apply">
              <ListRestart size={16} /> 应用命名
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
