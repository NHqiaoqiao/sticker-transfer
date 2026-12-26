import React from 'react';
import { Check, CircleAlert, Info, TriangleAlert, X } from 'lucide-react';

const ICONS = {
  success: Check,
  error: CircleAlert,
  warn: TriangleAlert,
  info: Info,
};

export default function Toasts({ toasts, onDismiss }) {
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => {
        const Icon = ICONS[toast.tone] || Info;
        return (
          <div key={toast.id} className={`toast toast-${toast.tone || 'info'}`}>
            <span className="toast-icon"><Icon size={16} /></span>
            <span className="toast-msg">{toast.message}</span>
            <button type="button" className="toast-x" onClick={() => onDismiss(toast.id)} aria-label="关闭提示">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
