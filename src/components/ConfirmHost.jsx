import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, HelpCircle } from 'lucide-react';

/**
 * App-styled replacement for window.confirm().
 *   import { confirmDialog } from '../components/ConfirmHost';
 *   if (!(await confirmDialog({ title, message, confirmText, tone: 'danger' }))) return;
 * <ConfirmHost /> is mounted once in main.jsx.
 */
let openDialog = null;

export function confirmDialog(options = {}) {
  const opts = typeof options === 'string' ? { message: options } : options;
  if (!openDialog) return Promise.resolve(window.confirm(opts.message || opts.title || 'Are you sure?'));
  return new Promise((resolve) => openDialog({ ...opts, resolve }));
}

export default function ConfirmHost() {
  const [dialog, setDialog] = useState(null);

  useEffect(() => {
    openDialog = setDialog;
    return () => { openDialog = null; };
  }, []);

  const close = useCallback((result) => {
    setDialog((d) => {
      d?.resolve(result);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!dialog) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') close(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dialog, close]);

  if (!dialog) return null;
  const danger = dialog.tone === 'danger';
  const Icon = danger ? AlertTriangle : HelpCircle;

  return createPortal(
    <div className="fixed inset-0 z-[1000000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150" onMouseDown={() => close(false)}>
      <div
        role="alertdialog"
        aria-modal="true"
        className="modal-glass w-full max-w-sm p-6 text-left animate-in zoom-in-95 duration-150"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span className={`p-2 rounded-xl border ${danger ? 'bg-rose-500/10 text-rose-500 border-rose-500/30' : 'bg-purple-500/10 text-purple-600 dark:text-purple-300 border-purple-500/30'}`}>
            <Icon className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[var(--text-primary)]">{dialog.title || 'Please confirm'}</h3>
            {dialog.message && <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">{dialog.message}</p>}
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => close(false)}
            className="px-4 py-2 rounded-xl text-xs font-bold border border-[var(--glass-border)] text-[var(--text-secondary)] hover:bg-purple-500/10 cursor-pointer"
          >
            {dialog.cancelText || 'Cancel'}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => close(true)}
            className={`px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-purple-600 hover:bg-purple-700'}`}
          >
            {dialog.confirmText || 'Confirm'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
