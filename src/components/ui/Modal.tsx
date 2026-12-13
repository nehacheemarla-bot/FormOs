import { useEffect, useRef, type ReactNode } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { Button, IconButton } from './Button';

export interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
}

/** Accessible keyboard-dismissible dialog container restoring trigger focus on close. */
export function Modal({ open, title, description, onClose, children }: ModalProps) {
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof document !== 'undefined' && open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      return () => {
        if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
          previousFocusRef.current.focus();
        }
      };
    }
  }, [open]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="formos-modal-title"
    >
      <div className="w-full max-w-md rounded-[20px] border border-outline bg-surface-container-low p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="formos-modal-title" className="font-headline text-lg font-semibold text-on-surface">
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-sm text-on-surface-variant">{description}</p>
            )}
          </div>
          <IconButton label="Close dialog" size="sm" variant="ghost" onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

export interface ConfirmationDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Modal confirmation dialog for sensitive destructive or agent-gated actions. */
export function ConfirmationDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmationDialogProps) {
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <div className="flex items-start gap-3 text-sm text-on-surface-variant">
        <ShieldAlert
          className={`mt-0.5 h-5 w-5 shrink-0 ${destructive ? 'text-error' : 'text-warning'}`}
          aria-hidden="true"
        />
        <p>{message}</p>
      </div>
      <div className="mt-6 flex items-center justify-end gap-3">
        <Button size="sm" variant="secondary" onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button
          size="sm"
          variant={destructive ? 'danger' : 'primary'}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
