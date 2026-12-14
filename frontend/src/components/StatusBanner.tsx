import { ChevronRight, Clock, Monitor, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDuration, summarizeWans, uplinkMeta } from '@/lib/format';
import { useNetdashStore } from '@/store/useNetdashStore';
import { cn } from '@/lib/utils';
import type { SnapshotResponse } from '@/types/api';

export function StatusBanner({
  snap,
  isError,
  onRetry
}: {
  snap?: SnapshotResponse;
  isError: boolean;
  onRetry: () => void;
}) {
  const setActiveTab = useNetdashStore((s) => s.setActiveTab);

  const wanSummary = snap ? summarizeWans(snap.wans, snap.wan) : null;
  const primaryMeta = wanSummary ? uplinkMeta(wanSummary.primary || snap?.wan) : null;

  let tone: 'ok' | 'warn' | 'down' = 'ok';
  let statusText = '正在连接…';

  if (!snap && isError) {
    tone = 'warn';
    statusText = '数据获取失败，正在自动重试…';
  } else if (wanSummary && primaryMeta) {
    tone = wanSummary.state === 'ok' ? 'ok' : wanSummary.state === 'partial' ? 'warn' : 'down';
    statusText =
      wanSummary.state === 'partial'
        ? `部分线路离线（${wanSummary.offlineNames.join(', ')}）`
        : primaryMeta.status;
  }

  const onlineCount = snap?.clients?.length ?? 0;
  const uptimeText = snap ? formatDuration(snap.uptime) : '—';
  const showErrorAlert = !snap && isError;

  return (
    <div
      role={showErrorAlert ? 'alert' : undefined}
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-[12px] border px-3.5 py-2 text-[13px] @[520px]/shell:justify-start',
        tone === 'ok' && 'border-[var(--nd-ok-border)] bg-[var(--nd-ok-bg)] text-[var(--nd-ink)]',
        tone === 'warn' && 'border-[var(--nd-warn-border)] bg-[var(--nd-warn-bg)] text-[var(--nd-ink)]',
        tone === 'down' && 'border-[var(--nd-danger-border)] bg-[var(--nd-danger-bg)] text-[var(--nd-ink)]'
      )}
    >
      <span className="inline-flex min-w-0 items-center gap-2 font-semibold">
        <span
          aria-hidden="true"
          className={cn(
            'h-2 w-2 shrink-0 rounded-full',
            tone === 'ok' && 'bg-[var(--nd-ok)]',
            tone === 'warn' && 'bg-[var(--nd-warn)]',
            tone === 'down' && 'bg-[var(--nd-danger)]'
          )}
        />
        <span className="truncate">{statusText}</span>
      </span>

      <span className="hidden h-3.5 w-px bg-[var(--nd-border-strong)] @[520px]/shell:inline-block" aria-hidden="true" />

      <button
        type="button"
        onClick={() => setActiveTab('clients')}
        className="group inline-flex min-h-7 items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[var(--nd-ink-2)] transition-colors hover:bg-[var(--nd-card)]/60 hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer"
      >
        <Monitor className="h-3.5 w-3.5 shrink-0 text-[var(--nd-muted)]" aria-hidden="true" />
        <span>{onlineCount} 台在线客户端</span>
        <ChevronRight
          className="h-3.5 w-3.5 shrink-0 text-[var(--nd-muted)] transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </button>

      <span className="hidden h-3.5 w-px bg-[var(--nd-border-strong)] @[520px]/shell:inline-block" aria-hidden="true" />

      <span className="inline-flex items-center gap-1.5 text-[var(--nd-ink-2)]">
        <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--nd-muted)]" aria-hidden="true" />
        <span>已运行 {uptimeText}</span>
      </span>

      {showErrorAlert ? (
        <Button size="xs" variant="default" onClick={onRetry} className="ml-auto">
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          立即重试
        </Button>
      ) : null}
    </div>
  );
}
