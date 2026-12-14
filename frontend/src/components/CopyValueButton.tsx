import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyText } from '@/lib/format';
import { useNetdashStore } from '@/store/useNetdashStore';
import { cn } from '@/lib/utils';

export interface CopyValueButtonProps {
  value?: string | null;
  label: string;
  title?: string;
  className?: string;
  showCopyIcon?: boolean;
}

export function CopyValueButton({
  value,
  label,
  title,
  className,
  showCopyIcon = false
}: CopyValueButtonProps) {
  const pushToast = useNetdashStore((s) => s.pushToast);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!value) {
    return <span className="text-[var(--nd-muted)]">—</span>;
  }

  const handleCopy = async () => {
    const ok = await copyText(value);
    pushToast(ok ? `已复制 ${label}：${value}` : '复制失败', ok ? 'ok' : 'error');
    if (ok) {
      if (timerRef.current) clearTimeout(timerRef.current);
      setCopied(true);
      timerRef.current = setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`${title || value}（点击复制）`}
      aria-label={`复制${label}：${value}`}
      className={cn(
        'group inline-flex max-w-full min-h-6 items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-left font-mono text-[13px] font-medium text-[var(--nd-ink)] transition-colors hover:bg-[var(--nd-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nd-up)]/40 cursor-pointer',
        className
      )}
    >
      <span className="truncate">{value}</span>
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--nd-ok)]" aria-hidden="true" />
      ) : showCopyIcon ? (
        <Copy
          className="h-3 w-3 shrink-0 text-[var(--nd-muted)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}
