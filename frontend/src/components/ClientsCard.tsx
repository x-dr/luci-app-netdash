import { useDeferredValue, useEffect, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Cable, Monitor, Search, Wifi } from 'lucide-react';
import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SimpleSelect, type SelectOption } from '@/components/ui/select';
import { DeviceIcon } from '@/components/DeviceIcon';
import { Sparkline } from '@/components/TrafficChartCard';
import {
  enrichClients,
  filterAndSortClients,
  formatAccessShort,
  type ClientBandFilter,
  type ClientSortKey,
  type EnrichedClient
} from '@/lib/clients';
import { formatBytes, formatRate, formatRelativeTime, guessDeviceIcon, signalMeta } from '@/lib/format';
import { useNetdashStore, type ClientsTab } from '@/store/useNetdashStore';
import { cn } from '@/lib/utils';
import type { SnapshotResponse } from '@/types/api';

const SORT_OPTIONS: SelectOption[] = [
  { value: 'rate', label: '按实时速率' },
  { value: 'traffic', label: '按流量大小' },
  { value: 'conns', label: '按连接数' },
  { value: 'name', label: '按设备名称' },
  { value: 'ip', label: '按 IP 地址' }
];

const BAND_FILTERS: { key: ClientBandFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'wired', label: '有线' },
  { key: '5g', label: '5 GHz' },
  { key: '2.4g', label: '2.4 GHz' },
  { key: '6g', label: '6 GHz' }
];

export function ClientsCard({ snap }: { snap?: SnapshotResponse }) {
  const tab = useNetdashStore((s) => s.clientsTab);
  const setTab = useNetdashStore((s) => s.setClientsTab);
  const trafficMode = useNetdashStore((s) => s.clientsTrafficMode);
  const setTrafficMode = useNetdashStore((s) => s.setClientsTrafficMode);
  const band = useNetdashStore((s) => s.clientsBand);
  const setBand = useNetdashStore((s) => s.setClientsBand);
  const sortBy = useNetdashStore((s) => s.clientsSortBy);
  const setSortBy = useNetdashStore((s) => s.setClientsSortBy);
  const query = useNetdashStore((s) => s.clientsQuery);
  const setQuery = useNetdashStore((s) => s.setClientsQuery);
  const openClientDrawer = useNetdashStore((s) => s.openClientDrawer);

  const deferredQuery = useDeferredValue(query);

  const accounting = snap?.accounting || {};
  const nowSec = snap?.time || Math.floor(Date.now() / 1000);
  const periodLabel = accounting.period || '近 7 天';

  const online = useMemo(
    () => enrichClients(snap?.clients, snap?.accounting),
    [snap?.clients, snap?.accounting]
  );
  const offline = useMemo(
    () => enrichClients(snap?.offline_clients, snap?.accounting),
    [snap?.offline_clients, snap?.accounting]
  );

  const hasWireless = useMemo(() => {
    const radios = snap?.radios || [];
    return radios.length > 0 || online.some((c) => c._bandKey !== 'wired');
  }, [snap?.radios, online]);

  const has6g = useMemo(() => {
    const radios = snap?.radios || [];
    return (
      radios.some((r) => String(r.band || '').includes('6')) ||
      online.some((c) => c._bandKey === '6g')
    );
  }, [snap?.radios, online]);

  useEffect(() => {
    if (!hasWireless && band !== 'all') setBand('all');
    if (!has6g && band === '6g') setBand('all');
  }, [hasWireless, has6g, band, setBand]);

  const isOffline = tab === 'offline';

  const items = useMemo(
    () =>
      filterAndSortClients(isOffline ? offline : online, {
        query: deferredQuery,
        band,
        sortBy,
        trafficMode,
        isOffline
      }),
    [isOffline, offline, online, deferredQuery, band, sortBy, trafficMode]
  );

  const shouldVirtualize = items.length > 24;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualize ? items.length : 0,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 72,
    overscan: 8
  });

  const colCount = isOffline ? 4 : 6;
  const trafficLabel = trafficMode === 'period' ? `${periodLabel}流量` : '今日流量';

  const renderRow = (c: EnrichedClient, virtualIndex?: number) => {
    const acc = formatAccessShort(c);
    const trafficBytes = trafficMode === 'period' ? c._periodBytes : c._todayBytes;
    const sig = c.signal != null ? signalMeta(c.signal) : null;
    const subParts = [c.ip || c.ipv6, c.mac].filter(Boolean);

    return (
      <tr
        key={c.mac}
        data-index={virtualIndex}
        ref={virtualIndex != null ? rowVirtualizer.measureElement : undefined}
        tabIndex={0}
        onClick={() => openClientDrawer(c.mac)}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            openClientDrawer(c.mac);
          }
        }}
        className="nd-client-row border-b border-[var(--nd-border)] last:border-b-0 transition-colors hover:bg-[var(--nd-surface)]/80 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer"
      >
        <th scope="row" className="min-w-0 py-2.5 pr-3 pl-3 text-left font-normal">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={cn(
                'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--nd-surface)] text-[var(--nd-ink-2)]',
                isOffline && 'opacity-60'
              )}
            >
              <DeviceIcon kind={guessDeviceIcon(c)} className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className="min-w-0 truncate text-[13.5px] font-semibold text-[var(--nd-ink)]"
                  title={c.name || c.mac}
                >
                  {c.name || c.mac}
                </span>
                {c.dhcp_static ? (
                  <span
                    title="已分配静态 IP"
                    className="inline-flex h-4 shrink-0 items-center rounded-[4px] border border-[var(--nd-ok-border)] bg-[var(--nd-ok-bg)] px-1 text-[10px] font-bold text-[var(--nd-ok)]"
                  >
                    静
                  </span>
                ) : null}
              </div>
              <div
                className="truncate font-mono text-[11.5px] text-[var(--nd-muted)]"
                title={subParts.join(' · ')}
              >
                {subParts.join(' · ')}
              </div>
            </div>
          </div>
        </th>

        <td className="px-2.5 py-2.5 whitespace-nowrap" data-label="接入方式" data-span="full">
          <div className="inline-flex flex-wrap items-center gap-1.5">
            <span
              title={
                c.wireless?.ssid
                  ? `SSID: ${c.wireless.ssid}${sig ? ` · ${sig.label}` : ''}`
                  : c.access || acc.text
              }
              className="inline-flex items-center gap-1 rounded-[7px] bg-[var(--nd-surface)] px-2 py-0.5 text-[12px] font-medium text-[var(--nd-ink-2)]"
            >
              {acc.icon === 'wifi' ? (
                <Wifi className="h-3 w-3 text-[var(--nd-up)]" aria-hidden="true" />
              ) : (
                <Cable className="h-3 w-3 text-[var(--nd-muted)]" aria-hidden="true" />
              )}
              <span>{acc.text}</span>
            </span>
            {sig?.label ? (
              <span
                className={cn(
                  'inline-block rounded-[6px] px-1.5 py-0.5 font-mono text-[11px] font-medium',
                  sig.tone === 'ok' && 'bg-[var(--nd-ok-bg)] text-[var(--nd-ok)]',
                  sig.tone === 'warn' && 'bg-[var(--nd-warn-bg)] text-[var(--nd-warn)]',
                  sig.tone === 'danger' && 'bg-[var(--nd-danger-bg)] text-[var(--nd-danger)]',
                  sig.tone === 'muted' && 'bg-[var(--nd-surface)] text-[var(--nd-muted)]'
                )}
              >
                {sig.label}
              </span>
            ) : null}
          </div>
        </td>

        {isOffline ? (
          <>
            <td
              className="px-2.5 py-2.5 text-[12.5px] text-[var(--nd-muted)] whitespace-nowrap"
              data-label="最后在线"
            >
              {formatRelativeTime(c.last_seen, nowSec)}
            </td>
            <td
              className="py-2.5 pr-3 pl-2.5 text-right font-mono text-[12.5px] font-medium text-[var(--nd-ink)] whitespace-nowrap"
              data-label={trafficLabel}
            >
              {trafficBytes > 0 ? formatBytes(trafficBytes) : '—'}
            </td>
          </>
        ) : (
          <>
            <td
              className="px-2.5 py-2.5 text-right font-mono text-[12.5px] text-[var(--nd-ink-2)] whitespace-nowrap"
              data-label="连接数"
            >
              {c.conns != null ? c.conns.toLocaleString() : '0'}
            </td>
            <td className="px-2.5 py-2.5 whitespace-nowrap" data-label="下载">
              <div className="inline-flex items-center gap-2">
                <Sparkline history={c._history} dirIndex={0} tone="down" />
                <span className="inline-block min-w-[68px] text-right font-mono text-[12.5px] font-medium text-[var(--nd-down)]">
                  {c._rxRate > 0 ? formatRate(c._rxRate) : '0 bps'}
                </span>
              </div>
            </td>
            <td className="px-2.5 py-2.5 whitespace-nowrap" data-label="上传">
              <div className="inline-flex items-center gap-2">
                <Sparkline history={c._history} dirIndex={1} tone="up" />
                <span className="inline-block min-w-[68px] text-right font-mono text-[12.5px] font-medium text-[var(--nd-up)]">
                  {c._txRate > 0 ? formatRate(c._txRate) : '0 bps'}
                </span>
              </div>
            </td>
            <td
              className="py-2.5 pr-3 pl-2.5 text-right font-mono text-[12.5px] font-medium text-[var(--nd-ink)] whitespace-nowrap"
              data-label={trafficLabel}
            >
              {trafficBytes > 0 ? formatBytes(trafficBytes) : '—'}
            </td>
          </>
        )}
      </tr>
    );
  };

  const virtualItems = shouldVirtualize ? rowVirtualizer.getVirtualItems() : [];
  const paddingTop = shouldVirtualize && virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    shouldVirtualize && virtualItems.length > 0
      ? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end
      : 0;

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2.5">
          <CardTitle>
            <Monitor className="h-4 w-4 text-[var(--nd-muted)]" aria-hidden="true" />
            <h2>客户端</h2>
          </CardTitle>

          <BaseTabs.Root
            value={tab}
            onValueChange={(v) => {
              if (v === 'online' || v === 'offline') setTab(v as ClientsTab);
            }}
          >
            <BaseTabs.List
              aria-label="在线与离线客户端切换"
              className="inline-flex items-center gap-0.5 rounded-[9px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-0.5"
            >
              <BaseTabs.Tab
                value="online"
                className="min-h-7 whitespace-nowrap rounded-[7px] px-2.5 py-0.5 text-[12px] font-medium text-[var(--nd-muted)] transition-[background-color,color,box-shadow] outline-none cursor-pointer hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] data-[active]:bg-[var(--nd-card)] data-[active]:text-[var(--nd-ink)] data-[active]:shadow-xs"
              >
                在线 {online.length}
              </BaseTabs.Tab>
              <BaseTabs.Tab
                value="offline"
                className="min-h-7 whitespace-nowrap rounded-[7px] px-2.5 py-0.5 text-[12px] font-medium text-[var(--nd-muted)] transition-[background-color,color,box-shadow] outline-none cursor-pointer hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] data-[active]:bg-[var(--nd-card)] data-[active]:text-[var(--nd-ink)] data-[active]:shadow-xs"
              >
                离线 {offline.length}
              </BaseTabs.Tab>
            </BaseTabs.List>
          </BaseTabs.Root>
        </div>

        <div
          role="group"
          aria-label="流量统计周期"
          className="inline-flex items-center gap-0.5 rounded-[9px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-0.5"
        >
          <button
            type="button"
            aria-pressed={trafficMode === 'today'}
            onClick={() => setTrafficMode('today')}
            className={cn(
              'min-h-7 whitespace-nowrap rounded-[7px] px-2.5 py-0.5 text-[12px] font-medium transition-[background-color,color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer',
              trafficMode === 'today'
                ? 'bg-[var(--nd-card)] text-[var(--nd-ink)] shadow-xs'
                : 'text-[var(--nd-muted)] hover:text-[var(--nd-ink)]'
            )}
          >
            今日
          </button>
          <button
            type="button"
            aria-pressed={trafficMode === 'period'}
            onClick={() => setTrafficMode('period')}
            className={cn(
              'min-h-7 whitespace-nowrap rounded-[7px] px-2.5 py-0.5 text-[12px] font-medium transition-[background-color,color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer',
              trafficMode === 'period'
                ? 'bg-[var(--nd-card)] text-[var(--nd-ink)] shadow-xs'
                : 'text-[var(--nd-muted)] hover:text-[var(--nd-ink)]'
            )}
          >
            {periodLabel}
          </button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-3">
        {/* Toolbar — responsive full-width search & balanced controls */}
        <div className="flex flex-col gap-2.5 @[640px]/shell:flex-row @[640px]/shell:flex-wrap @[640px]/shell:items-center">
          <div className="relative min-w-0 w-full @[640px]/shell:min-w-[220px] @[640px]/shell:flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nd-muted)]"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索设备名、IP 或 MAC…"
              aria-label="搜索客户端"
              className="min-h-8 py-1 pl-8 text-[12.5px]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 @[640px]/shell:contents">
            {hasWireless ? (
              <div
                role="group"
                aria-label="接入方式筛选"
                className="inline-flex flex-wrap items-center gap-0.5 rounded-[9px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-0.5"
              >
                {BAND_FILTERS.filter((b) => b.key !== '6g' || has6g).map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    aria-pressed={band === b.key}
                    onClick={() => setBand(b.key)}
                    className={cn(
                      'min-h-7 whitespace-nowrap rounded-[7px] px-2.5 py-0.5 text-[12px] font-medium transition-[background-color,color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nd-up)] cursor-pointer',
                      band === b.key
                        ? 'bg-[var(--nd-card)] text-[var(--nd-ink)] shadow-xs'
                        : 'text-[var(--nd-muted)] hover:text-[var(--nd-ink)]'
                    )}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            ) : null}

            <SimpleSelect
              size="sm"
              value={sortBy}
              onValueChange={(val) => setSortBy(val as ClientSortKey)}
              options={SORT_OPTIONS}
              ariaLabel="客户端排序方式"
              className="w-full min-[380px]:w-[140px] shrink-0"
            />
          </div>
        </div>

        {/* Table (transforms cleanly into stacked 2-col metric cards below 680px container width) */}
        <div
          ref={scrollContainerRef}
          tabIndex={0}
          role="region"
          aria-label="客户端实时列表"
          className={cn(
            'nd-clients-table-container nd-scroll overflow-x-auto rounded-[11px] border border-[var(--nd-border)] bg-[var(--nd-surface)]/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] @[680px]/shell:max-h-[max(360px,calc(100dvh-var(--nd-sticky-top,0px)-var(--nd-header-height,58px)-205px))] @[680px]/shell:overflow-y-auto @[680px]/shell:overscroll-contain @[680px]/shell:bg-transparent',
            shouldVirtualize && 'max-h-[620px] overflow-y-auto overscroll-contain'
          )}
        >
          <table className="nd-clients-table w-full border-separate border-spacing-0 text-[13px]">
            <caption className="sr-only">客户端实时列表</caption>
            <thead className="sticky top-0 z-10 bg-[var(--nd-surface)]">
              <tr className="text-[11.5px] font-semibold text-[var(--nd-muted)]">
                <th scope="col" className="border-b border-[var(--nd-border)] py-2 pr-3 pl-3 text-left">
                  设备
                </th>
                <th scope="col" className="border-b border-[var(--nd-border)] px-2.5 py-2 text-left">
                  接入方式
                </th>
                {!isOffline ? (
                  <th scope="col" className="border-b border-[var(--nd-border)] px-2.5 py-2 text-right">
                    连接数
                  </th>
                ) : null}
                <th scope="col" className="border-b border-[var(--nd-border)] px-2.5 py-2 text-left">
                  {isOffline ? '最后在线' : '下载'}
                </th>
                {!isOffline ? (
                  <th scope="col" className="border-b border-[var(--nd-border)] px-2.5 py-2 text-left">
                    上传
                  </th>
                ) : null}
                <th scope="col" className="border-b border-[var(--nd-border)] py-2 pr-3 pl-2.5 text-right">
                  {trafficLabel}
                </th>
              </tr>
            </thead>
            <tbody>
              {!snap ? (
                <tr className="nd-empty-row">
                  <td colSpan={colCount} className="py-10 text-center text-[var(--nd-muted)]">
                    正在加载客户端列表…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr className="nd-empty-row">
                  <td colSpan={colCount} className="py-10 text-center text-[var(--nd-muted)]">
                    {query || band !== 'all'
                      ? '没有匹配的客户端设备'
                      : isOffline
                        ? '暂无历史离线设备'
                        : '暂无在线客户端'}
                  </td>
                </tr>
              ) : shouldVirtualize ? (
                <>
                  {paddingTop > 0 ? (
                    <tr className="nd-spacer-row" aria-hidden="true">
                      <td colSpan={colCount} style={{ height: paddingTop, padding: 0 }} />
                    </tr>
                  ) : null}
                  {virtualItems.map((vRow) => renderRow(items[vRow.index], vRow.index))}
                  {paddingBottom > 0 ? (
                    <tr className="nd-spacer-row" aria-hidden="true">
                      <td colSpan={colCount} style={{ height: paddingBottom, padding: 0 }} />
                    </tr>
                  ) : null}
                </>
              ) : (
                items.map((c) => renderRow(c))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--nd-muted)]">
          <span>点击任意终端可查看无线规格、近 7 天流量趋势、修改备注或绑定静态 IP</span>
          <span className="shrink-0 font-medium">
            共 {items.length} 台{isOffline ? '离线' : '在线'}终端
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
