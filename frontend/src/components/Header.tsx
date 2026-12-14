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

  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <h2 className="truncate text-[20px] font-bold tracking-[-0.02em] text-[var(--nd-ink)]">
          {title}
        </h2>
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
            className="inline-flex items-center gap-0.5 rounded-[11px] border border-[var(--nd-border)] bg-[var(--nd-card)] p-1 shadow-[var(--nd-shadow)]"
          >
            <BaseTabs.Tab
              value="overview"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 py-1 text-[13px] font-medium text-[var(--nd-muted)] transition-all outline-none cursor-pointer select-none hover:text-[var(--nd-ink)] focus-visible:ring-2 focus-visible:ring-[var(--nd-up)]/40 data-[active]:bg-[var(--nd-surface)] data-[active]:font-semibold data-[active]:text-[var(--nd-ink)]"
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>概览</span>
            </BaseTabs.Tab>
            <BaseTabs.Tab
              value="clients"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 py-1 text-[13px] font-medium text-[var(--nd-muted)] transition-all outline-none cursor-pointer select-none hover:text-[var(--nd-ink)] focus-visible:ring-2 focus-visible:ring-[var(--nd-up)]/40 data-[active]:bg-[var(--nd-surface)] data-[active]:font-semibold data-[active]:text-[var(--nd-ink)]"
            >
              <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
              <span>客户端</span>
              {onlineClientsCount != null ? (
                <span className="rounded-full bg-[var(--nd-ok-bg)] px-1.5 py-0.2 text-[11px] font-semibold text-[var(--nd-ok)]">
                  {onlineClientsCount}
                </span>
              ) : null}
            </BaseTabs.Tab>
            <BaseTabs.Tab
              value="connections"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 py-1 text-[13px] font-medium text-[var(--nd-muted)] transition-all outline-none cursor-pointer select-none hover:text-[var(--nd-ink)] focus-visible:ring-2 focus-visible:ring-[var(--nd-up)]/40 data-[active]:bg-[var(--nd-surface)] data-[active]:font-semibold data-[active]:text-[var(--nd-ink)]"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>实时连接</span>
              {totalConnectionsBadge != null ? (
                <span className="rounded-full bg-[var(--nd-up)]/12 px-1.5 py-0.2 text-[11px] font-semibold text-[var(--nd-up)]">
                  {totalConnectionsBadge.toLocaleString()}
                </span>
              ) : null}
            </BaseTabs.Tab>
          </BaseTabs.List>
        </BaseTabs.Root>
      </div>

      <div className="flex items-center gap-2">
        <Button
          variant="default"
          size="sm"
          aria-label="打开仪表盘设置"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          <span>设置</span>
        </Button>
        <Button variant="primary" size="sm" onClick={() => setRebootOpen(true)}>
          <Power className="h-3.5 w-3.5" aria-hidden="true" />
          <span>重启路由器</span>
        </Button>
      </div>
    </header>
  );
}
