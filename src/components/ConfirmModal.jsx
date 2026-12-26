import React, { useEffect } from 'react';
import { TriangleAlert, X } from 'lucide-react';

export default function ConfirmModal({ title, message, confirmLabel = '确认删除', onConfirm, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal confirm-modal" role="alertdialog" aria-modal="true" aria-label={title} data-testid="confirm-modal">
        <button type="button" className="icon-btn confirm-close" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        <div className="confirm-icon"><TriangleAlert size={24} /></div>
        <h3>{title}</h3>
        <p>{message}</p>
        <div className="confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>取消</button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} data-testid="confirm-delete">{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
