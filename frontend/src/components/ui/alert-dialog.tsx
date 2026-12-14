import { AlertDialog as BaseAlertDialog } from '@base-ui/react/alert-dialog';
import { Button } from '@/components/ui/button';
import { usePortalContainer } from '@/hooks/useNetdashApi';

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
  const portalContainer = usePortalContainer();

  return (
    <BaseAlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseAlertDialog.Portal container={portalContainer}>
        <BaseAlertDialog.Backdrop className="fixed inset-0 z-50 bg-[var(--nd-backdrop)] backdrop-blur-[2px] overscroll-contain transition-opacity duration-150 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0" />
        <BaseAlertDialog.Viewport className="fixed inset-0 z-60 flex items-center justify-center p-4 overscroll-contain">
          <BaseAlertDialog.Popup className="w-full max-w-[400px] rounded-[16px] border border-[var(--nd-border-strong)] bg-[var(--nd-card)] p-5 text-[var(--nd-ink)] shadow-[var(--nd-shadow-lg)] outline-none transition-all duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0">
            <BaseAlertDialog.Title className="text-[16px] font-semibold text-[var(--nd-ink)]">
              {title}
            </BaseAlertDialog.Title>
            <BaseAlertDialog.Description className="mt-2 text-[13.5px] leading-relaxed text-[var(--nd-ink-2)]">
              {description}
            </BaseAlertDialog.Description>
            <div className="mt-5 flex items-center justify-end gap-2">
              <Button variant="default" size="sm" autoFocus onClick={() => onOpenChange(false)}>
                {cancelLabel}
              </Button>
              <Button variant="destructiveSolid" size="sm" disabled={busy} onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </div>
          </BaseAlertDialog.Popup>
        </BaseAlertDialog.Viewport>
      </BaseAlertDialog.Portal>
    </BaseAlertDialog.Root>
  );
}
