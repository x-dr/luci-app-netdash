import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { PortalContainerProvider } from '@/hooks/useNetdashApi';
import { cn } from '@/lib/utils';

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

export function supportsTopLayerExit(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
    canTransitionDisplay()
  );
}

export async function closeDialogWithFallback(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return;
  if (!supportsTopLayerExit() && typeof dialog.getAnimations === 'function') {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400))
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  if (dialog.open) {
    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new Event('close'));
    }
  }
}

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
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const innerPortalRef = useRef<HTMLDivElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const titleId = useId();
  const isDrawer = variant === 'drawer';

  // Sync React open prop -> native <dialog> showModal() / close()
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
      }
    } else if (dialog.open) {
      void closeDialogWithFallback(dialog);
    }
  }, [open]);

  // Listen for native close/cancel events and light-dismiss fallback when closedby is unsupported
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

    // Fallback for browsers without native <dialog closedby="any"> (e.g. Safari)
    const supportsClosedBy =
      typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

    let pressedOutside = false;
    const isOutside = (ev: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      return (
        ev.clientX < r.left ||
        ev.clientX > r.right ||
        ev.clientY < r.top ||
        ev.clientY > r.bottom
      );
    };

    const handlePointerDown = (ev: PointerEvent) => {
      if (!dialog.open) return;
      pressedOutside = isOutside(ev);
    };

    const handlePointerUp = (ev: PointerEvent) => {
      if (!dialog.open) return;
      if (pressedOutside && isOutside(ev)) {
        void closeDialogWithFallback(dialog);
      }
      pressedOutside = false;
    };

    if (!supportsClosedBy) {
      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
      if (!supportsClosedBy) {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      }
    };
  }, []);

  const handleRequestClose = () => {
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
      data-variant={variant}
      {...({ closedby: 'any' } as Record<string, string>)}
      className={cn(
        'nd-dialog border-[var(--nd-border-strong)] bg-[var(--nd-card)] text-[var(--nd-ink)] shadow-[var(--nd-shadow-lg)] outline-none',
        isDrawer ? 'nd-dialog-drawer' : 'nd-dialog-modal',
        className
      )}
    >
      {/* Keep select popups inside the open top-layer dialog so they remain interactive & above the modal */}
      <div ref={innerPortalRef} className="relative flex min-h-0 flex-1 flex-col">
        <PortalContainerProvider containerRef={innerPortalRef}>
          {isDrawer ? (
            <div
              aria-hidden="true"
              className="flex shrink-0 justify-center pt-2.5 pb-0.5 sm:hidden"
            >
              <span className="h-1 w-9 rounded-full bg-[var(--nd-border-strong)]" />
            </div>
          ) : null}

          <div
            className={cn(
              'nd-dialog-header flex shrink-0 items-start justify-between gap-3 border-b border-[var(--nd-border)] px-4 py-3.5 sm:px-5 sm:py-4',
              isDrawer && 'sm:pt-[max(1rem,env(safe-area-inset-top,0px))]'
            )}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {icon}
                <h1
                  id={titleId}
                  className="min-w-0 break-words text-[16px] font-semibold leading-snug text-[var(--nd-ink)]"
                >
                  {title}
                </h1>
              </div>
              {subtitle ? <div className="mt-1 min-w-0">{subtitle}</div> : null}
            </div>
            <button
              type="button"
              aria-label={closeLabel}
              onClick={handleRequestClose}
              className="nd-hit-expand inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] text-[var(--nd-muted)] transition-colors hover:bg-[var(--nd-surface-hover)] hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div
            className={cn(
              'min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5 nd-scroll',
              !footer && 'pb-[max(1rem,env(safe-area-inset-bottom,0px))]'
            )}
          >
            {open ? children : null}
          </div>

          {footer ? (
            <div className="nd-dialog-footer flex shrink-0 items-center justify-end gap-2 border-t border-[var(--nd-border)] bg-[var(--nd-card)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:px-5">
              {footer}
            </div>
          ) : null}
        </PortalContainerProvider>
      </div>
    </dialog>
  );
}
