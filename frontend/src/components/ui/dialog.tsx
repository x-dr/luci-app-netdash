import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { usePortalContainer } from '@/hooks/useNetdashApi';
import { cn } from '@/lib/utils';

export interface ModalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  variant?: 'modal' | 'drawer';
  className?: string;
  closeLabel?: string;
}

export function ModalDialog({
  open,
  onOpenChange,
  title,
  subtitle,
  icon,
  children,
  footer,
  variant = 'modal',
  className,
  closeLabel = '关闭'
}: ModalDialogProps) {
  const portalContainer = usePortalContainer();
  const isDrawer = variant === 'drawer';

  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal container={portalContainer}>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-[var(--nd-backdrop)] backdrop-blur-[2px] overscroll-contain transition-opacity duration-150 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0" />
        <BaseDialog.Viewport
          className={cn(
            'fixed inset-0 z-60 flex overscroll-contain',
            isDrawer ? 'justify-end' : 'items-center justify-center p-4'
          )}
        >
          <BaseDialog.Popup
            className={cn(
              'flex flex-col border-[var(--nd-border-strong)] bg-[var(--nd-card)] text-[var(--nd-ink)] shadow-[var(--nd-shadow-lg)] outline-none overscroll-contain transition-all duration-200',
              isDrawer
                ? 'h-full w-full max-w-[460px] border-l data-[starting-style]:translate-x-full data-[ending-style]:translate-x-full'
                : 'max-h-[88vh] w-full max-w-[540px] rounded-[16px] border data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0',
              className
            )}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--nd-border)] px-5 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {icon}
                  <BaseDialog.Title className="truncate text-[16px] font-semibold text-[var(--nd-ink)]">
                    {title}
                  </BaseDialog.Title>
                </div>
                {subtitle ? <div className="mt-1">{subtitle}</div> : null}
              </div>
              <BaseDialog.Close
                aria-label={closeLabel}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--nd-muted)] transition-colors hover:bg-[var(--nd-surface-hover)] hover:text-[var(--nd-ink)] focus-visible:ring-2 focus-visible:ring-[var(--nd-up)]/40 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </BaseDialog.Close>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 nd-scroll">{children}</div>
            {footer ? (
              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--nd-border)] px-5 py-3">
                {footer}
              </div>
            ) : null}
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
