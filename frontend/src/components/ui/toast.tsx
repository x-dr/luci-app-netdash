import { useEffect, useRef } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { useNetdashStore } from '@/store/useNetdashStore';
import { cn } from '@/lib/utils';

export function ToastViewport() {
  const toasts = useNetdashStore((s) => s.toasts);
  const dismissToast = useNetdashStore((s) => s.dismissToast);
  const hostRef = useRef<HTMLDivElement | null>(null);

  // Promote active toasts to browser Top Layer via Popover API so they paint above
  // LuCI fixed headers and open modal <dialog> overlays cleanly.
  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof el.showPopover !== 'function' || typeof el.hidePopover !== 'function') {
      return;
    }
    try {
      if (toasts.length > 0) {
        if (el.matches(':popover-open')) {
          // Re-promote to top of the Top Layer stack so new toasts appear above open dialogs
          el.hidePopover();
        }
        el.showPopover();
      } else if (el.matches(':popover-open')) {
        el.hidePopover();
      }
    } catch {
      // Ignore if element is detached or browser rejects popover toggle in tests
    }
  }, [toasts]);

  return (
    <div
      ref={hostRef}
      role="region"
      aria-label="通知"
      aria-live="polite"
      {...({ popover: 'manual' } as Record<string, string>)}
      className="nd-toast-viewport pointer-events-none fixed inset-x-[max(0.75rem,env(safe-area-inset-left,0px))] top-auto bottom-[max(1rem,env(safe-area-inset-bottom,0px))] z-[2147483640] m-0 flex max-w-none flex-col gap-2 border-0 bg-transparent p-0 sm:right-[max(1rem,env(safe-area-inset-right,0px))] sm:left-auto sm:w-[360px]"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={cn(
            'pointer-events-auto flex items-center gap-2 rounded-[11px] border px-3.5 py-2.5 text-[13px] font-medium shadow-[var(--nd-shadow-lg)] backdrop-blur-sm transition-[opacity,transform]',
            t.kind === 'error'
              ? 'border-[var(--nd-danger-border)] bg-[var(--nd-card)] text-[var(--nd-danger)]'
              : 'border-[var(--nd-border-strong)] bg-[var(--nd-card)] text-[var(--nd-ink)]'
          )}
        >
          {t.kind === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-[var(--nd-danger)]" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--nd-ok)]" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1 break-words">{t.message}</span>
          <button
            type="button"
            aria-label="关闭通知"
            onClick={() => dismissToast(t.id)}
            className="nd-hit-expand inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--nd-muted)] transition-colors hover:bg-[var(--nd-surface-hover)] hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
