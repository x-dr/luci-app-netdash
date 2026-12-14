import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { useNetdashStore } from '@/store/useNetdashStore';
import { cn } from '@/lib/utils';

export function ToastViewport() {
  const toasts = useNetdashStore((s) => s.toasts);
  const dismissToast = useNetdashStore((s) => s.dismissToast);

  return (
    <div
      role="region"
      aria-label="通知"
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-80 flex max-w-[360px] flex-col gap-2"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={cn(
            'pointer-events-auto flex items-center gap-2 rounded-[11px] border px-3.5 py-2.5 text-[13px] font-medium shadow-[var(--nd-shadow-lg)] backdrop-blur-sm transition-all',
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
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--nd-muted)] hover:bg-[var(--nd-surface-hover)] hover:text-[var(--nd-ink)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
