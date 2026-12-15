import { useEffect, useRef, useState } from 'react';
import { BarChart3, Link2, Monitor, Power, Router, Settings } from 'lucide-react';
import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import { Button } from '@/components/ui/button';
import { useNetdashStore, type ActiveTab } from '@/store/useNetdashStore';
import { cn } from '@/lib/utils';
import type { SnapshotResponse } from '@/types/api';

export function Header({
  snap,
  stickyTop = 0,
  onHeightChange
}: {
  snap?: SnapshotResponse;
  stickyTop?: number;
  onHeightChange?: (heightPx: number) => void;
}) {
  const activeTab = useNetdashStore((s) => s.activeTab);
  const setActiveTab = useNetdashStore((s) => s.setActiveTab);
  const totalConnectionsBadge = useNetdashStore((s) => s.totalConnectionsBadge);
  const setSettingsOpen = useNetdashStore((s) => s.setSettingsOpen);
  const setRebootOpen = useNetdashStore((s) => s.setRebootOpen);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const [isStuck, setIsStuck] = useState(false);

  // Fallback stuck-state detector for browsers without CSS scroll-state container queries
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver !== 'function') return;

    const topMargin = Math.max(0, Math.round(stickyTop));
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        setIsStuck(!entry.isIntersecting && entry.boundingClientRect.top <= topMargin + 2);
      },
      {
        threshold: [0],
        rootMargin: `-${topMargin + 1}px 0px 0px 0px`
      }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [stickyTop]);

  // Report rendered sticky header height for accurate scroll-padding & viewport height budgets
  useEffect(() => {
    const el = headerRef.current;
    if (!el || !onHeightChange) return;

    const emit = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) onHeightChange(h);
    };
    emit();

    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(emit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onHeightChange]);

  const title = snap?.settings?.brand_title || snap?.board?.model || 'OpenWrt';
  const onlineClientsCount = snap?.clients ? snap.clients.length : null;

  const tabClass =
    'nd-touch-target inline-flex min-h-8 flex-auto items-center justify-center gap-1 whitespace-nowrap rounded-[8px] px-1.5 py-1 text-[12px] font-medium text-[var(--nd-muted)] transition-[background-color,color,box-shadow] duration-150 outline-none cursor-pointer select-none hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nd-up)] data-[active]:bg-[var(--nd-card)] data-[active]:font-semibold data-[active]:text-[var(--nd-ink)] data-[active]:shadow-xs @[480px]/shell:gap-1.5 @[480px]/shell:px-3 @[480px]/shell:text-[13px] @[760px]/shell:flex-none';

  return (
    <>
      <div
        ref={sentinelRef}
        aria-hidden="true"
        className="pointer-events-none -mb-px h-px w-full"
      />
      <div className={cn('nd-sticky-header-wrap', isStuck && 'is-stuck')}>
        <header
          ref={headerRef}
          className="nd-sticky-header relative flex flex-col gap-2 px-3 py-2 @[480px]/shell:px-4 @[760px]/shell:flex-row @[760px]/shell:items-center @[760px]/shell:justify-between @[760px]/shell:gap-3"
        >
          <a href="#nd-main-content" className="nd-skip-link">
            跳至主要内容
          </a>

          {/* Brand wordmark */}
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nd-border)] bg-[var(--nd-surface)] text-[var(--nd-up)] @[480px]/shell:h-8 @[480px]/shell:w-8 @[480px]/shell:rounded-[9px]"
            >
              <Router className="h-4 w-4" />
            </span>
            <h1 className="min-w-0 truncate text-[clamp(1rem,0.94rem+0.35vw,1.1875rem)] font-bold tracking-[-0.025em] text-[var(--nd-ink)]">
              {title}
            </h1>
          </div>

          {/* Primary Navigation + Utility Actions (single DOM tree, strict visual=focus order) */}
          <div className="flex min-w-0 items-center justify-between gap-2 @[760px]/shell:flex-1 @[760px]/shell:gap-3">
            <nav aria-label="主视图" className="min-w-0 flex-1 @[760px]/shell:mx-auto @[760px]/shell:flex-none">
              <BaseTabs.Root
                value={activeTab}
                onValueChange={(val) => {
                  if (val === 'overview' || val === 'clients' || val === 'connections') {
                    setActiveTab(val as ActiveTab);
                  }
                }}
              >
                <BaseTabs.List
                  aria-label="视图切换"
                  className="flex w-full items-center gap-0.5 rounded-[10px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-0.5 @[760px]/shell:inline-flex @[760px]/shell:w-auto"
                >
                  <BaseTabs.Tab
                    id="nd-tab-overview"
                    value="overview"
                    aria-controls="nd-panel-overview"
                    className={tabClass}
                  >
                    <BarChart3 className="hidden h-3.5 w-3.5 shrink-0 @[480px]/shell:inline-block" aria-hidden="true" />
                    <span>概览</span>
                  </BaseTabs.Tab>
                  <BaseTabs.Tab
                    id="nd-tab-clients"
                    value="clients"
                    aria-controls="nd-panel-clients"
                    className={tabClass}
                  >
                    <Monitor className="hidden h-3.5 w-3.5 shrink-0 @[480px]/shell:inline-block" aria-hidden="true" />
                    <span>客户端</span>
                    {onlineClientsCount != null ? (
                      <span className="shrink-0 rounded-full bg-[var(--nd-ok-bg)] px-1 py-0.5 text-[10.5px] leading-none font-semibold text-[var(--nd-ok)] @[480px]/shell:px-1.5 @[480px]/shell:text-[11px]">
                        {onlineClientsCount}
                      </span>
                    ) : null}
                  </BaseTabs.Tab>
                  <BaseTabs.Tab
                    id="nd-tab-connections"
                    value="connections"
                    aria-controls="nd-panel-connections"
                    className={tabClass}
                  >
                    <Link2 className="hidden h-3.5 w-3.5 shrink-0 @[480px]/shell:inline-block" aria-hidden="true" />
                    <span>实时连接</span>
                    {totalConnectionsBadge != null ? (
                      <span className="shrink-0 rounded-full bg-[var(--nd-up-bg)] px-1 py-0.5 text-[10.5px] leading-none font-semibold text-[var(--nd-up)] @[480px]/shell:px-1.5 @[480px]/shell:text-[11px]">
                        {totalConnectionsBadge.toLocaleString()}
                      </span>
                    ) : null}
                  </BaseTabs.Tab>
                </BaseTabs.List>
              </BaseTabs.Root>
            </nav>

            <div className="flex shrink-0 items-center gap-1.5 @[480px]/shell:gap-2">
              <Button
                variant="default"
                size="sm"
                aria-label="打开仪表盘设置"
                title="设置"
                onClick={() => setSettingsOpen(true)}
                className="h-8 w-8 px-0 @[520px]/shell:w-auto @[520px]/shell:px-3"
              >
                <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden @[520px]/shell:inline">设置</span>
              </Button>
              <Button
                variant="default"
                size="sm"
                aria-label="重启路由器"
                title="重启路由器"
                onClick={() => setRebootOpen(true)}
                className="h-8 w-8 px-0 hover:border-[var(--nd-danger-border)] hover:bg-[var(--nd-danger-bg)] hover:text-[var(--nd-danger)] @[520px]/shell:w-auto @[520px]/shell:px-3"
              >
                <Power className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden @[520px]/shell:inline">重启路由器</span>
              </Button>
            </div>
          </div>
        </header>
      </div>
    </>
  );
}
