import { BarChart3, Link2, Monitor, Power, Settings } from 'lucide-react';
import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import { Button } from '@/components/ui/button';
import { useNetdashStore, type ActiveTab } from '@/store/useNetdashStore';
import type { SnapshotResponse } from '@/types/api';

export function Header({ snap }: { snap?: SnapshotResponse }) {
  const activeTab = useNetdashStore((s) => s.activeTab);
  const setActiveTab = useNetdashStore((s) => s.setActiveTab);
  const totalConnectionsBadge = useNetdashStore((s) => s.totalConnectionsBadge);
  const setSettingsOpen = useNetdashStore((s) => s.setSettingsOpen);
  const setRebootOpen = useNetdashStore((s) => s.setRebootOpen);

  const title = snap?.settings?.brand_title || snap?.board?.model || 'OpenWrt';
  const onlineClientsCount = snap?.clients ? snap.clients.length : null;

  const tabClass =
    'nd-touch-target inline-flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-2.5 py-1.5 text-[13px] font-medium text-[var(--nd-muted)] transition-[background-color,color,box-shadow] outline-none cursor-pointer select-none hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] data-[active]:bg-[var(--nd-surface)] data-[active]:font-semibold data-[active]:text-[var(--nd-ink)] @[720px]/shell:px-3 @[720px]/shell:py-1';

  return (
    <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 @[760px]/shell:flex @[760px]/shell:items-center @[760px]/shell:justify-between">
      <div className="contents @[760px]/shell:flex @[760px]/shell:min-w-0 @[760px]/shell:items-center @[760px]/shell:gap-3.5">
        <h1 className="min-w-0 truncate text-[clamp(1.125rem,1rem+0.45vw,1.3125rem)] font-bold tracking-[-0.02em] text-[var(--nd-ink)]">
          {title}
        </h1>

        <BaseTabs.Root
          value={activeTab}
          onValueChange={(val) => {
            if (val === 'overview' || val === 'clients' || val === 'connections') {
              setActiveTab(val as ActiveTab);
            }
          }}
          className="col-span-2 order-3 w-full @[760px]/shell:order-none @[760px]/shell:w-auto"
        >
          <BaseTabs.List
            aria-label="视图切换"
            className="grid w-full grid-cols-3 items-center gap-0.5 rounded-[11px] border border-[var(--nd-border)] bg-[var(--nd-card)] p-1 shadow-[var(--nd-shadow)] @[760px]/shell:inline-flex @[760px]/shell:w-auto"
          >
            <BaseTabs.Tab value="overview" className={tabClass}>
              <BarChart3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">概览</span>
            </BaseTabs.Tab>
            <BaseTabs.Tab value="clients" className={tabClass}>
              <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">客户端</span>
              {onlineClientsCount != null ? (
                <span className="shrink-0 rounded-full bg-[var(--nd-ok-bg)] px-1.5 py-0.5 text-[11px] leading-none font-semibold text-[var(--nd-ok)]">
                  {onlineClientsCount}
                </span>
              ) : null}
            </BaseTabs.Tab>
            <BaseTabs.Tab value="connections" className={tabClass}>
              <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">实时连接</span>
              {totalConnectionsBadge != null ? (
                <span className="hidden shrink-0 rounded-full bg-[var(--nd-up-bg)] px-1.5 py-0.5 text-[11px] leading-none font-semibold text-[var(--nd-up)] @[380px]/shell:inline-flex">
                  {totalConnectionsBadge.toLocaleString()}
                </span>
              ) : null}
            </BaseTabs.Tab>
          </BaseTabs.List>
        </BaseTabs.Root>
      </div>

      <div className="order-2 flex shrink-0 items-center gap-1.5 @[420px]/shell:gap-2 @[760px]/shell:order-none">
        <Button
          variant="default"
          size="sm"
          aria-label="打开仪表盘设置"
          onClick={() => setSettingsOpen(true)}
          className="px-2.5 @[420px]/shell:px-3"
        >
          <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>设置</span>
        </Button>
        <Button
          variant="primary"
          size="sm"
          aria-label="重启路由器"
          onClick={() => setRebootOpen(true)}
          className="px-2.5 @[420px]/shell:px-3"
        >
          <Power className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden @[400px]/shell:inline">重启路由器</span>
          <span className="@[400px]/shell:hidden" aria-hidden="true">重启</span>
        </Button>
      </div>
    </header>
  );
}
