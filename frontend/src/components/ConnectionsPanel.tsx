import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowRight, ChevronLeft, ChevronRight, Link2, Pause, Play, RefreshCw, Search, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useConnectionsQuery } from '@/hooks/useConnectionsQuery';
import {
  computeFlowGraphLayout,
  truncLabel,
  type EdgeTone
} from '@/lib/connections';
import { formatBytes, formatRate } from '@/lib/format';
import {
  useNetdashStore,
  type ConnectionsGroupBy,
  type ConnectionsScope,
  type ConnectionsView,
  type ConnectionsWeight
} from '@/store/useNetdashStore';
import type { ConnectionItem, FlowGraphData, FlowGraphLeftNode, FlowGraphLink, FlowGraphRightNode } from '@/types/api';
import { cn } from '@/lib/utils';

function SegGroup<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="nd-scroll inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[9px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-0.5"
    >
      {options.map(([optVal, optLabel]) => (
        <button
          key={optVal}
          type="button"
          aria-pressed={value === optVal}
          onClick={() => onChange(optVal)}
          className={cn(
            'min-h-7 shrink-0 whitespace-nowrap rounded-[7px] px-2 py-1 text-[12px] font-medium transition-[background-color,color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer @[420px]/shell:px-2.5',
            value === optVal
              ? 'bg-[var(--nd-card)] text-[var(--nd-ink)] shadow-xs'
              : 'text-[var(--nd-muted)] hover:text-[var(--nd-ink)]'
          )}
        >
          {optLabel}
        </button>
      ))}
    </div>
  );
}

function edgeStrokeColor(tone: EdgeTone): string {
  switch (tone) {
    case 'down':
      return 'var(--nd-down)';
    case 'up':
      return 'var(--nd-up)';
    case 'connecting':
      return 'var(--nd-warn)';
    case 'closing':
      return 'var(--nd-muted)';
    default:
      return 'var(--nd-border-strong)';
  }
}

function barFillColor(tone: 'fakeip' | 'down' | 'up' | 'idle'): string {
  switch (tone) {
    case 'fakeip':
      return 'var(--nd-fakeip)';
    case 'down':
      return 'var(--nd-down)';
    case 'up':
      return 'var(--nd-up)';
    default:
      return 'var(--nd-border-strong)';
  }
}

function DevicePillsStrip({
  total,
  activeIp,
  devices,
  onSelect
}: {
  total: number;
  activeIp: string;
  devices: NonNullable<ReturnType<typeof useConnectionsQuery>['data']>['devices'];
  onSelect: (ip: string) => void;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const syncOverflow = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    syncOverflow();
    el.addEventListener('scroll', syncOverflow, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(syncOverflow);
      ro.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', syncOverflow);
      ro?.disconnect();
    };
  }, [syncOverflow, devices?.length]);

  if (!devices || devices.length === 0) return null;

  const scrollStrip = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * 240, behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <div className="relative flex items-center gap-1">
      {canPrev ? (
        <button
          type="button"
          aria-label="向左滚动设备筛选列表"
          onClick={() => scrollStrip(-1)}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--nd-border)] bg-[var(--nd-card)] text-[var(--nd-ink-2)] shadow-xs transition-colors hover:bg-[var(--nd-surface-hover)] hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nd-up)] cursor-pointer"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}

      <div
        ref={scrollerRef}
        role="group"
        aria-label="按设备筛选"
        data-fade-start={canPrev ? 'true' : 'false'}
        data-fade-end={canNext ? 'true' : 'false'}
        className="nd-scroll-fade-x flex min-w-0 flex-1 items-center gap-1.5 py-0.5"
      >
        <button
          type="button"
          aria-pressed={!activeIp}
          onClick={() => onSelect('')}
          className={cn(
            'inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer',
            !activeIp
              ? 'border-[var(--nd-up)] bg-[var(--nd-up-bg)] text-[var(--nd-up)]'
              : 'border-[var(--nd-border)] bg-[var(--nd-surface)] text-[var(--nd-ink-2)] hover:text-[var(--nd-ink)]'
          )}
        >
          <span>全部设备</span>
          <strong className="font-mono">{total}</strong>
        </button>

        {devices.map((d) => {
          const key = d.is_router ? '__router__' : d.mac || d.ip || d.id || '';
          const active = activeIp === key || (!!d.ip && activeIp === d.ip);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(active ? '' : key)}
              className={cn(
                'inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer',
                active
                  ? 'border-[var(--nd-up)] bg-[var(--nd-up-bg)] text-[var(--nd-up)]'
                  : 'border-[var(--nd-border)] bg-[var(--nd-surface)] text-[var(--nd-ink-2)] hover:text-[var(--nd-ink)]'
              )}
            >
              <span className="max-w-[140px] truncate">{d.name || d.ip}</span>
              <strong className="font-mono">{d.count} 条</strong>
            </button>
          );
        })}
      </div>

      {canNext ? (
        <button
          type="button"
          aria-label="向右滚动设备筛选列表"
          onClick={() => scrollStrip(1)}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--nd-border)] bg-[var(--nd-card)] text-[var(--nd-ink-2)] shadow-xs transition-colors hover:bg-[var(--nd-surface-hover)] hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nd-up)] cursor-pointer"
        >
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

function FlowGraphCanvas({
  graph,
  focusedId,
  paused,
  onClickLeft,
  onClickRight,
  onDrillEdge
}: {
  graph: FlowGraphData | undefined;
  focusedId: string | null;
  paused: boolean;
  onClickLeft: (node: FlowGraphLeftNode) => void;
  onClickRight: (node: FlowGraphRightNode) => void;
  onDrillEdge: (src: FlowGraphLeftNode, dst: FlowGraphRightNode, link: FlowGraphLink) => void;
}) {
  const layout = useMemo(() => computeFlowGraphLayout(graph, focusedId), [graph, focusedId]);

  if (!layout) {
    return (
      <div className="flex min-h-[200px] items-center justify-center rounded-[12px] border border-dashed border-[var(--nd-border)] px-4 text-center text-[13px] text-[var(--nd-muted)]">
        当前筛选条件下暂无可展示的连接流向
      </div>
    );
  }

  return (
    <div className={cn('nd-fg-wrap flex flex-col gap-2.5', paused && 'is-paused')}>
      <div className="flex items-center justify-between text-[11.5px] text-[var(--nd-muted)] @[780px]/shell:hidden">
        <span>左右滑动查看完整设备 → 目标流向</span>
        <span aria-hidden="true">↔</span>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="实时连接流向关系图滚动区"
        className="nd-scroll overflow-x-auto rounded-[12px] border border-[var(--nd-border)] bg-[var(--nd-surface)]/45 p-2 touch-pan-x touch-pan-y focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)]"
      >
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="img"
          aria-label="实时网络连接流向关系图"
          className="block h-auto w-full min-w-[760px] select-none"
        >
          {/* Edges */}
          <g>
            {layout.edges.map((e) => {
              const color = edgeStrokeColor(e.tone);
              return (
                <g key={e.link.id}>
                  <path
                    d={e.d}
                    fill="none"
                    stroke={color}
                    strokeWidth={e.strokeWidth.toFixed(2)}
                    strokeOpacity={e.dimmed ? 0.14 : e.tone === 'idle' ? 0.55 : 0.45}
                    strokeDasharray={e.tone === 'connecting' ? '5 4' : undefined}
                    className="cursor-pointer transition-opacity hover:stroke-opacity-90"
                    onClick={() => onDrillEdge(e.sourceNode, e.targetNode, e.link)}
                  >
                    <title>
                      {`${e.sourceNode.name || e.sourceNode.ip} → ${e.targetNode.label || e.targetNode.ip} · ${e.link.count} 条${e.link.bps > 0 ? ` · ${formatRate(e.link.bps)}` : ''}`}
                    </title>
                  </path>
                  {e.animated ? (
                    <path
                      d={e.d}
                      fill="none"
                      stroke={color}
                      strokeWidth={Math.max(1.6, e.strokeWidth * 0.52).toFixed(2)}
                      strokeLinecap="round"
                      className="nd-fg-flow"
                    />
                  ) : null}
                </g>
              );
            })}
          </g>

          {/* Nodes */}
          <g>
            {layout.leftNodes.map((item) => (
              <g
                key={item.node.id}
                transform={`translate(${item.x},${item.y.toFixed(1)})`}
                opacity={item.dimmed ? 0.3 : 1}
                role="button"
                tabIndex={0}
                aria-label={`${item.node.name || item.node.ip}，${item.node.count} 条连接，点击聚焦或筛选`}
                className="cursor-pointer outline-none transition-opacity focus-visible:opacity-100"
                onClick={() => onClickLeft(item.node)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    onClickLeft(item.node);
                  }
                }}
              >
                <rect
                  width={layout.nodeW}
                  height={layout.nodeH}
                  rx="9"
                  fill="var(--nd-card)"
                  stroke={item.active ? 'var(--nd-up)' : 'var(--nd-border-strong)'}
                  strokeWidth={item.active ? 1.8 : 1}
                />
                <rect
                  x={layout.nodeW - 4}
                  y="8"
                  width="4"
                  height={layout.nodeH - 16}
                  rx="2"
                  fill={barFillColor(item.barTone)}
                />
                <text x="13" y="19" fill="var(--nd-ink)" fontSize="12.5" fontWeight="600">
                  {truncLabel(item.node.name || item.node.ip, 24)}
                </text>
                <text x="13" y="35" fill="var(--nd-muted)" fontSize="11">
                  {truncLabel(item.sub, 34)}
                </text>
                <title>{`${item.node.name || item.node.ip} (${item.node.count} 条连接，点击聚焦/钻取)`}</title>
              </g>
            ))}

            {layout.rightNodes.map((item) => (
              <g
                key={item.node.id}
                transform={`translate(${item.x},${item.y.toFixed(1)})`}
                opacity={item.dimmed ? 0.3 : 1}
                role="button"
                tabIndex={0}
                aria-label={`${item.node.label || item.node.ip}${item.node.fake_ip ? ' Fake-IP' : ''}，点击查看明细列表`}
                className="cursor-pointer outline-none transition-opacity focus-visible:opacity-100"
                onClick={() => onClickRight(item.node)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    onClickRight(item.node);
                  }
                }}
              >
                <rect
                  width={layout.nodeW}
                  height={layout.nodeH}
                  rx="9"
                  fill={item.node.fake_ip ? 'var(--nd-fakeip-bg)' : 'var(--nd-card)'}
                  stroke={
                    item.active
                      ? 'var(--nd-up)'
                      : item.node.fake_ip
                        ? 'var(--nd-fakeip-border)'
                        : 'var(--nd-border-strong)'
                  }
                  strokeWidth={item.active ? 1.8 : 1}
                />
                <rect
                  x="0"
                  y="8"
                  width="4"
                  height={layout.nodeH - 16}
                  rx="2"
                  fill={barFillColor(item.barTone)}
                />
                <text x="13" y="19" fill="var(--nd-ink)" fontSize="12.5" fontWeight="600">
                  {truncLabel(item.node.label || item.node.ip, 26)}
                </text>
                <text x="13" y="35" fill="var(--nd-muted)" fontSize="11">
                  {truncLabel(item.sub, 34)}
                </text>
                <title>{`${item.node.label || item.node.ip}${item.node.fake_ip ? ' [Fake-IP]' : ''} · 点击查看明细列表`}</title>
              </g>
            ))}
          </g>

          {/* Rate / connecting pills */}
          <g pointerEvents="none">
            {layout.pills.map((p) => {
              const color = edgeStrokeColor(p.tone);
              return (
                <g key={p.id}>
                  <rect
                    x={(p.x - p.w / 2).toFixed(1)}
                    y={(p.y - 10.5).toFixed(1)}
                    width={p.w.toFixed(1)}
                    height="21"
                    rx="10.5"
                    fill="var(--nd-card)"
                    stroke={color}
                    strokeWidth="1"
                  />
                  <text
                    x={p.x.toFixed(1)}
                    y={(p.y + 4).toFixed(1)}
                    textAnchor="middle"
                    fill={color}
                    fontSize="10.5"
                    fontWeight="600"
                  >
                    {p.text}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--nd-muted)]">
        <span className="font-medium text-[var(--nd-down)]">━ 下载</span>
        <span className="font-medium text-[var(--nd-up)]">━ 上传</span>
        <span>━ 空闲已建立</span>
        <span className="font-medium text-[var(--nd-warn)]">┄ 连接中</span>
        <span className="font-medium text-[var(--nd-fakeip)]">■ Fake-IP</span>
      </div>
    </div>
  );
}

function VirtualConnectionsTable({ items }: { items: ConnectionItem[] }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [isCompact, setIsCompact] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 720 : false
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = (w: number) => {
      if (w > 0) setIsCompact(w < 680);
    };
    update(el.clientWidth);
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        update(entry.contentRect.width);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => (isCompact ? 104 : 50),
    overscan: 10
  });

  useEffect(() => {
    virtualizer.measure();
  }, [isCompact, items.length, virtualizer]);

  if (!items.length) {
    return (
      <div
        role="region"
        aria-label="实时连接明细表"
        className="flex min-h-[180px] items-center justify-center rounded-[11px] border border-[var(--nd-border)] px-4 text-center text-[13px] text-[var(--nd-muted)]"
      >
        没有匹配的实时连接记录
      </div>
    );
  }

  const virtualItems = virtualizer.getVirtualItems();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    virtualItems.length > 0 ? virtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end : 0;

  return (
    <div
      ref={scrollRef}
      tabIndex={0}
      role="region"
      aria-label="实时连接明细表"
      className={cn(
        'nd-scroll max-h-[max(340px,calc(100dvh-var(--nd-sticky-top,0px)-var(--nd-header-height,58px)-330px))] overscroll-contain rounded-[11px] border border-[var(--nd-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)]',
        isCompact
          ? 'overflow-y-auto bg-[var(--nd-surface)]/30 p-2'
          : 'overflow-auto'
      )}
    >
      {isCompact ? (
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
          {virtualItems.map((vRow) => {
            const it = items[vRow.index];
            const proto = String(it.proto || '').toLowerCase();
            const stateTone =
              it.state_group === 'established'
                ? 'ok'
                : it.state_group === 'connecting'
                  ? 'warn'
                  : 'muted';

            return (
              <div
                key={`${vRow.index}-${it.src}-${it.sport}-${it.dst}-${it.dport}-${it.proto}`}
                data-index={vRow.index}
                ref={virtualizer.measureElement}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${vRow.start}px)`
                }}
                className="pb-2"
              >
                <article className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--nd-border)] bg-[var(--nd-card)] p-2.5 text-[12px]">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge tone={proto === 'tcp' ? 'up' : proto === 'udp' ? 'down' : 'default'}>
                        {proto.toUpperCase()}
                      </Badge>
                      <Badge tone={stateTone}>{it.state}</Badge>
                      {it.service ? (
                        <span className="rounded bg-[var(--nd-surface)] px-1.5 py-0.5 text-[11px] text-[var(--nd-muted)]">
                          {it.service}
                        </span>
                      ) : null}
                      {it.fake_ip ? <Badge tone="fakeip">Fake-IP</Badge> : null}
                      {it.offload ? <Badge tone="ok">HW</Badge> : null}
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11.5px]">
                      {it.bps > 0 ? (
                        <strong className="font-semibold text-[var(--nd-ink)]">
                          {formatRate(it.bps)}
                        </strong>
                      ) : null}
                      <span className="text-[var(--nd-muted)]">{formatBytes(it.bytes)}</span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-0.5 text-[12px]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-semibold text-[var(--nd-ink)]">
                        {it.device || it.src}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--nd-muted)]">
                        {it.src}
                        {it.sport != null ? `:${it.sport}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 font-mono text-[11.5px] text-[var(--nd-ink-2)]">
                      <ArrowRight className="h-3 w-3 shrink-0 text-[var(--nd-muted)]" aria-hidden="true" />
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        {it.dst}
                        {it.dport != null ? `:${it.dport}` : ''}
                      </span>
                    </div>
                  </div>
                </article>
              </div>
            );
          })}
        </div>
      ) : (
        <table className="w-full min-w-[680px] border-separate border-spacing-0 text-[12.5px]">
          <caption className="sr-only">实时连接明细表</caption>
          <thead className="sticky top-0 z-10 bg-[var(--nd-surface)]">
            <tr className="text-[11.5px] font-semibold text-[var(--nd-muted)]">
              <th scope="col" className="border-b border-[var(--nd-border)] px-3 py-2 text-left">
                协议 / 状态
              </th>
              <th scope="col" className="border-b border-[var(--nd-border)] px-3 py-2 text-left">
                终端
              </th>
              <th scope="col" className="border-b border-[var(--nd-border)] px-3 py-2 text-left">
                目标地址
              </th>
              <th scope="col" className="border-b border-[var(--nd-border)] px-3 py-2 text-left">
                服务
              </th>
              <th scope="col" className="border-b border-[var(--nd-border)] px-3 py-2 text-right">
                实时速率
              </th>
              <th scope="col" className="border-b border-[var(--nd-border)] px-3 py-2 text-right">
                累计流量
              </th>
            </tr>
          </thead>
          <tbody>
            {paddingTop > 0 ? (
              <tr aria-hidden="true">
                <td colSpan={6} style={{ height: paddingTop, padding: 0 }} />
              </tr>
            ) : null}

            {virtualItems.map((vRow) => {
              const it = items[vRow.index];
              const proto = String(it.proto || '').toLowerCase();
              const stateTone =
                it.state_group === 'established'
                  ? 'ok'
                  : it.state_group === 'connecting'
                    ? 'warn'
                    : 'muted';

              return (
                <tr
                  key={`${vRow.index}-${it.src}-${it.sport}-${it.dst}-${it.dport}-${it.proto}`}
                  className="border-b border-[var(--nd-border)] transition-colors hover:bg-[var(--nd-surface)]/70"
                >
                  <td className="border-b border-[var(--nd-border)] px-3 py-2 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <Badge tone={proto === 'tcp' ? 'up' : proto === 'udp' ? 'down' : 'default'}>
                        {proto.toUpperCase()}
                      </Badge>
                      <Badge tone={stateTone}>{it.state}</Badge>
                    </div>
                  </td>
                  <td className="border-b border-[var(--nd-border)] px-3 py-2">
                    <div className="max-w-[180px] truncate font-medium text-[var(--nd-ink)]">
                      {it.device || it.src}
                    </div>
                    <div className="font-mono text-[11px] text-[var(--nd-muted)]">
                      {it.src}
                      {it.sport != null ? `:${it.sport}` : ''}
                    </div>
                  </td>
                  <td className="border-b border-[var(--nd-border)] px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[var(--nd-ink)]" title={it.dst}>
                        {it.dst}
                        {it.dport != null ? `:${it.dport}` : ''}
                      </span>
                      {it.fake_ip ? <Badge tone="fakeip">Fake-IP</Badge> : null}
                      {it.offload ? <Badge tone="ok">HW</Badge> : null}
                    </div>
                  </td>
                  <td className="border-b border-[var(--nd-border)] px-3 py-2 text-[var(--nd-muted)] whitespace-nowrap">
                    {it.service || '—'}
                  </td>
                  <td className="border-b border-[var(--nd-border)] px-3 py-2 text-right font-mono font-medium text-[var(--nd-ink)] whitespace-nowrap">
                    {it.bps > 0 ? formatRate(it.bps) : '—'}
                  </td>
                  <td className="border-b border-[var(--nd-border)] px-3 py-2 text-right font-mono text-[var(--nd-ink-2)] whitespace-nowrap">
                    {formatBytes(it.bytes)}
                  </td>
                </tr>
              );
            })}

            {paddingBottom > 0 ? (
              <tr aria-hidden="true">
                <td colSpan={6} style={{ height: paddingBottom, padding: 0 }} />
              </tr>
            ) : null}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function ConnectionsPanel() {
  const conn = useNetdashStore((s) => s.conn);
  const setConnFilter = useNetdashStore((s) => s.setConnFilter);
  const patchConnFilters = useNetdashStore((s) => s.patchConnFilters);
  const clearConnFilters = useNetdashStore((s) => s.clearConnFilters);

  const [debouncedQ, setDebouncedQ] = useState(conn.q);
  const [isGraphHovering, setIsGraphHovering] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(conn.q.trim()), 200);
    return () => clearTimeout(t);
  }, [conn.q]);

  const query = useConnectionsQuery(debouncedQ, isGraphHovering);
  const data = query.data;

  const total = data?.total ?? 0;
  const pct = data?.total != null && data.max && data.max > 0 ? (data.total / data.max) * 100 : 0;
  const hasFilters = !!(conn.ip || conn.proto || conn.state || conn.q);

  const kpis = [
    {
      title: 'TCP 连接',
      num: data ? String(data.tcp ?? 0) : '—',
      sub: data ? `已建立 ${data.tcp_established ?? 0} · 等待关闭 ${data.tcp_closing ?? 0}` : '—'
    },
    {
      title: 'UDP 连接',
      num: data ? String(data.udp ?? 0) : '—',
      sub: data ? `活跃会话 ${data.udp_assured ?? 0}` : '—'
    },
    {
      title: '其他 / Fake-IP',
      num: data ? String(data.other ?? 0) : '—',
      sub: data ? `Fake-IP 连接 ${data.fake_ip_count ?? 0} 条` : '—'
    },
    {
      title: '连接池占用',
      num: data ? `${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%` : '—',
      sub: data ? `${total} / ${data.max || '—'}` : '—'
    }
  ];

  const graph = data?.graph;
  const items = data?.items || [];

  const footerMeta =
    conn.view === 'graph'
      ? `展示 ${graph?.left?.length ?? 0} 台设备 → ${graph?.right?.length ?? 0} 个目标（${graph?.links?.length ?? 0} 条边）${
          graph?.meta?.hidden_targets ? ` · 折叠其余 ${graph.meta.hidden_targets} 个目标` : ''
        }`
      : `已匹配 ${data?.matched ?? 0} 条连接（展示前 ${items.length} 条）`;

  return (
    <section aria-label="实时连接监控" className="flex flex-col gap-3">
      {/* Compact 4 KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 @[780px]/shell:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.title}
            className="flex min-w-0 flex-col gap-0.5 rounded-[12px] border border-[var(--nd-border)] bg-[var(--nd-card)] px-3.5 py-2.5 shadow-[var(--nd-shadow)]"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[12px] font-medium text-[var(--nd-muted)]">{k.title}</span>
              <strong className="shrink-0 text-[19px] font-bold leading-tight text-[var(--nd-ink)]">
                {k.num}
              </strong>
            </div>
            <span className="truncate text-[11.5px] text-[var(--nd-muted)]" title={k.sub}>
              {k.sub}
            </span>
          </div>
        ))}
      </div>

      {/* Main Connections Card */}
      <Card>
        <CardContent className="flex flex-col gap-2.5 pt-3.5">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[var(--nd-muted)]" aria-hidden="true" />
              <h2 className="text-[15px] font-semibold text-[var(--nd-ink)]">实时连接监控</h2>
              <Badge tone="up">共 {total.toLocaleString()} 条</Badge>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 @[420px]/shell:gap-2">
              <SegGroup<ConnectionsView>
                label="连接视图切换"
                value={conn.view}
                options={[
                  ['graph', '关系图'],
                  ['list', '连接列表']
                ]}
                onChange={(v) => {
                  setIsGraphHovering(false);
                  setConnFilter('view', v);
                }}
              />
              <Button
                size="xs"
                variant="secondary"
                onClick={() => setConnFilter('paused', !conn.paused)}
              >
                {conn.paused ? (
                  <>
                    <Play className="h-3 w-3" aria-hidden="true" />
                    <span>继续刷新</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3 w-3" aria-hidden="true" />
                    <span>暂停刷新</span>
                  </>
                )}
              </Button>
              <Button size="xs" variant="secondary" onClick={() => void query.refetch()}>
                <RefreshCw
                  className={cn('h-3 w-3', query.isFetching && 'animate-spin')}
                  aria-hidden="true"
                />
                <span>刷新</span>
              </Button>
            </div>
          </div>

          {/* Device Pills Strip with scroll-fade affordance & overflow arrows */}
          <DevicePillsStrip
            total={total}
            activeIp={conn.ip}
            devices={data?.devices}
            onSelect={(ip) => patchConnFilters({ ip, focusedId: null })}
          />

          {/* Unified Filters + Graph Controls (grouped with crisp 1px divider, zero nested boxes) */}
          <div className="flex flex-col gap-2 border-t border-[var(--nd-border)] pt-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <SegGroup
                label="协议筛选"
                value={conn.proto}
                options={[
                  ['', '全部'],
                  ['tcp', 'TCP'],
                  ['udp', 'UDP'],
                  ['other', '其他']
                ]}
                onChange={(v) => setConnFilter('proto', v)}
              />
              <SegGroup
                label="状态筛选"
                value={conn.state}
                options={[
                  ['', '全部状态'],
                  ['established', '已建立'],
                  ['connecting', '连接中'],
                  ['closing', '等待关闭']
                ]}
                onChange={(v) => setConnFilter('state', v)}
              />
              <div className="relative min-w-0 w-full @[640px]/shell:min-w-[200px] @[640px]/shell:flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nd-muted)]"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  value={conn.q}
                  onChange={(e) => setConnFilter('q', e.target.value)}
                  placeholder="搜索设备名、IP、端口或 Fake-IP…"
                  aria-label="搜索实时连接"
                  className="min-h-8 py-1 pl-8 text-[12.5px]"
                />
              </div>
              {hasFilters ? (
                <Button size="xs" variant="ghost" onClick={clearConnFilters}>
                  <X className="h-3 w-3" aria-hidden="true" />
                  清除筛选
                </Button>
              ) : null}
            </div>

            {conn.view === 'graph' ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px]">
                <div className="flex min-w-0 max-w-full items-center gap-1.5">
                  <span className="shrink-0 text-[var(--nd-muted)]">聚合</span>
                  <SegGroup<ConnectionsGroupBy>
                    label="聚合方式"
                    value={conn.groupBy}
                    options={[
                      ['ip', '目标 IP'],
                      ['ip_port', 'IP:端口'],
                      ['subnet', '/24 网段']
                    ]}
                    onChange={(v) => setConnFilter('groupBy', v)}
                  />
                </div>
                <div className="flex min-w-0 max-w-full items-center gap-1.5">
                  <span className="shrink-0 text-[var(--nd-muted)]">粗细</span>
                  <SegGroup<ConnectionsWeight>
                    label="连线粗细"
                    value={conn.weight}
                    options={[
                      ['rate', '按速率'],
                      ['count', '按连接数'],
                      ['bytes', '按流量']
                    ]}
                    onChange={(v) => setConnFilter('weight', v)}
                  />
                </div>
                <div className="flex min-w-0 max-w-full items-center gap-1.5">
                  <span className="shrink-0 text-[var(--nd-muted)]">范围</span>
                  <SegGroup<ConnectionsScope>
                    label="目标范围"
                    value={conn.scope}
                    options={[
                      ['external', '仅外网'],
                      ['all', '含内网']
                    ]}
                    onChange={(v) => setConnFilter('scope', v)}
                  />
                </div>
              </div>
            ) : null}
          </div>

          {/* Content Area */}
          <div
            onPointerEnter={() => {
              if (conn.view === 'graph') setIsGraphHovering(true);
            }}
            onPointerLeave={() => {
              setIsGraphHovering(false);
            }}
          >
            {!data && query.isPending ? (
              <div className="flex min-h-[200px] items-center justify-center text-[13px] text-[var(--nd-muted)]">
                正在加载实时连接数据…
              </div>
            ) : conn.view === 'graph' ? (
              <FlowGraphCanvas
                graph={graph}
                focusedId={conn.focusedId}
                paused={conn.paused}
                onClickLeft={(node) => {
                  if (conn.focusedId === node.id) {
                    patchConnFilters({
                      ip: node.is_router ? '__router__' : node.mac || node.ip || node.id,
                      focusedId: null
                    });
                  } else {
                    setConnFilter('focusedId', node.id);
                  }
                }}
                onClickRight={(node) => {
                  patchConnFilters({
                    q: node.filter_q || node.ip || '',
                    focusedId: null,
                    view: 'list'
                  });
                }}
                onDrillEdge={(srcNode, dstNode) => {
                  patchConnFilters({
                    ip: srcNode.is_router ? '__router__' : srcNode.mac || srcNode.ip || srcNode.id,
                    q: dstNode.filter_q || dstNode.ip || '',
                    focusedId: null,
                    view: 'list'
                  });
                }}
              />
            ) : (
              <VirtualConnectionsTable items={items} />
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nd-border)] pt-2.5 text-[11.5px] text-[var(--nd-muted)]">
            <span>每 3 秒自动刷新 · 198.18.0.0/15 自动标注 Fake-IP · 点击节点聚焦或钻取明细</span>
            <span>{footerMeta}</span>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
