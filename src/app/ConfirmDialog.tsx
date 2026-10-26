import { useEffect } from 'react';
import { theme } from './theme';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** In-app confirmation (replaces window.confirm, which some webviews
 * suppress). Danger-styled confirm button; Esc or backdrop cancels. */
export function ConfirmDialog({ title, message, confirmLabel, onConfirm, onCancel }: ConfirmDialogProps) {
  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') onCancel();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div
      onMouseDown={onCancel}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000 }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{ width: 360, maxWidth: '90vw', background: theme.bgPanel, color: theme.text1, border: `1px solid ${theme.borderStrong}`, borderRadius: 10, padding: 18, boxShadow: '0 12px 40px rgba(0,0,0,0.4)', fontFamily: 'system-ui, sans-serif' }}
      >
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>{title}</div>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: theme.text2, marginBottom: 16 }}>{message}</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            onClick={onCancel}
            autoFocus
            style={{ padding: '6px 14px', fontSize: 13, borderRadius: 6, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, cursor: 'pointer' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            style={{ padding: '6px 14px', fontSize: 13, fontWeight: 600, borderRadius: 6, border: '1px solid #d8555a', background: theme.danger, color: '#fff', cursor: 'pointer' }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
