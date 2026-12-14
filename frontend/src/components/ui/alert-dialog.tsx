import { useEffect, useId, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { closeDialogWithFallback, supportsTopLayerExit } from '@/components/ui/dialog';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  cancelLabel?: string;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  cancelLabel = '取消',
  confirmLabel = '确定',
  busy = false,
  onConfirm
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      dialog.removeAttribute('data-closing');
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          try {
            dialog.showModal();
          } catch {
            dialog.setAttribute('open', '');
          }
        } else {
          dialog.setAttribute('open', '');
        }
        cancelBtnRef.current?.focus();
      }
    } else if (dialog.open) {
      void closeDialogWithFallback(dialog);
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      dialog.removeAttribute('data-closing');
      onOpenChangeRef.current(false);
    };

    const handleCancel = (ev: Event) => {
      if (!supportsTopLayerExit()) {
        ev.preventDefault();
        void closeDialogWithFallback(dialog);
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
    };
  }, []);

  const handleCloseClick = () => {
    const dialog = dialogRef.current;
    if (dialog && dialog.open) {
      void closeDialogWithFallback(dialog);
    } else {
      onOpenChange(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      data-variant="confirm"
      {...({ closedby: 'closerequest' } as Record<string, string>)}
      className="nd-dialog nd-dialog-confirm border-[var(--nd-border-strong)] bg-[var(--nd-card)] text-[var(--nd-ink)] shadow-[var(--nd-shadow-lg)] outline-none"
    >
      {open ? (
        <div className="flex flex-col p-5">
          <h1 id={titleId} className="text-[16px] font-semibold leading-snug text-[var(--nd-ink)]">
            {title}
          </h1>
          <p id={descId} className="mt-2 text-[13.5px] leading-relaxed text-[var(--nd-ink-2)]">
            {description}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <Button
              ref={cancelBtnRef}
              variant="default"
              size="sm"
              autoFocus
              onClick={handleCloseClick}
            >
              {cancelLabel}
            </Button>
            <Button variant="destructiveSolid" size="sm" disabled={busy} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
