import { Cpu } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatBytes, tempPercent, tempTone } from '@/lib/format';
import type { SnapshotResponse } from '@/types/api';
import { cn } from '@/lib/utils';

function CpuSegments({ percent }: { percent: number | null }) {
  const pct = percent != null && Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  let filled = Math.round((pct / 100) * 6);
  if (pct > 0 && filled === 0) filled = 1;
  const activeColor =
    pct >= 85 ? 'bg-[var(--nd-danger)]' : pct >= 65 ? 'bg-[var(--nd-warn)]' : 'bg-[var(--nd-up)]';

  return (
    <div className="grid w-full flex-1 grid-cols-6 gap-1" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <span
          key={i}
          className={cn(
            'h-2 rounded-full transition-colors',
            i < filled ? activeColor : 'bg-[var(--nd-surface-hover)]'
          )}
        />
      ))}
    </div>
  );
}

function MetricRow({
  label,
  valueText,
  metaText,
  bar
}: {
  label: string;
  valueText: string;
  metaText: string;
  bar: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 text-[13px] @[430px]/hw:grid @[430px]/hw:grid-cols-[42px_42px_minmax(72px,1fr)_auto] @[430px]/hw:items-center @[430px]/hw:gap-2.5">
      <div className="flex items-center justify-between gap-2 @[430px]/hw:contents">
        <div className="flex items-center gap-2 @[430px]/hw:contents">
          <span className="text-[var(--nd-muted)]">{label}</span>
          <strong className="font-semibold text-[var(--nd-ink)]">{valueText}</strong>
        </div>
        <span className="truncate text-right text-[12px] text-[var(--nd-muted)] @[430px]/hw:order-4">
          {metaText}
        </span>
      </div>
      <div className="w-full @[430px]/hw:order-3">{bar}</div>
    </div>
  );
}

export function HardwareCard({
  snap,
  cpuPercent
}: {
  snap: SnapshotResponse | undefined;
  cpuPercent: number | null;
}) {
  const cpuMetaParts: string[] = [];
  if (snap?.cpu_cores) cpuMetaParts.push(`${snap.cpu_cores} 核`);
  if (snap?.cpu_freq_mhz) {
    cpuMetaParts.push(
      snap.cpu_freq_mhz >= 1000
        ? `${(snap.cpu_freq_mhz / 1000).toFixed(2).replace(/\.?0+$/, '')} GHz`
        : `${snap.cpu_freq_mhz} MHz`
    );
  }

  // Memory
  const mem = snap?.memory || {};
  const memTotal = Number(mem.total) || 0;
  const memAvail =
    mem.available != null
      ? Number(mem.available)
      : (Number(mem.free) || 0) + (Number(mem.buffered) || 0) + (Number(mem.cached) || 0);
  const memUsed = Math.max(0, memTotal - memAvail);
  const memPct = memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : null;
  const memFill =
    memPct != null && memPct >= 85
      ? 'bg-[var(--nd-danger)]'
      : memPct != null && memPct >= 70
        ? 'bg-[var(--nd-warn)]'
        : 'bg-[var(--nd-up)]';

  // Storage
  const st = snap?.storage || null;
  const stTotal =
    st?.total != null ? Number(st.total) : st?.btotal ? Number(st.btotal) * (st.frsize || 1024) : 0;
  const stAvail =
    st?.avail != null ? Number(st.avail) : st?.bavail ? Number(st.bavail) * (st.frsize || 1024) : 0;
  const stUsed = st?.used != null ? Number(st.used) : Math.max(0, stTotal - stAvail);
  const stPct = stTotal > 0 ? Math.round((stUsed / stTotal) * 100) : null;
  const stFill =
    stPct != null && stPct >= 85
      ? 'bg-[var(--nd-danger)]'
      : stPct != null && stPct >= 70
        ? 'bg-[var(--nd-warn)]'
        : 'bg-[var(--nd-up)]';

  // Temperatures
  const temps = snap?.temperatures || {};
  const cpuTemp = temps.cpu;
  const wifiTemp = temps.wifi;
  const tempItems: { label: string; value: number }[] = [];
  if (cpuTemp != null && Number.isFinite(cpuTemp)) tempItems.push({ label: 'CPU', value: cpuTemp });
  if (wifiTemp != null && Number.isFinite(wifiTemp)) tempItems.push({ label: 'Wi-Fi', value: wifiTemp });
  const tempLayout = snap?.settings?.temp_layout === 'stack' || tempItems.length === 1 ? 'stack' : 'grid';

  // Features (NSS / Congestion / FullCone NAT)
  const feats = snap?.features || {};
  const offload = feats.offload || { enabled: false, mode: 'off', label: '未开启加速' };
  const cong = feats.congestion || { enabled: false, algo: null, label: '默认' };
  const fc = feats.fullcone || { enabled: false, label: 'FullCone NAT' };

  const featTiles = [
    {
      title: '流量加速',
      value: offload.label || (offload.enabled ? '已开启' : '未开启'),
      on: Boolean(offload.enabled)
    },
    {
      title: '拥塞控制',
      value: cong.label || (cong.algo ? String(cong.algo).toUpperCase() : '—'),
      on: Boolean(cong.enabled)
    },
    {
      title: 'FullCone NAT',
      value: fc.enabled ? '已开启' : '未开启',
      on: Boolean(fc.enabled)
    }
  ];

  return (
    <Card className="@container/hw flex h-full flex-col">
      <CardHeader>
        <CardTitle>
          <Cpu className="h-4 w-4 text-[var(--nd-muted)]" aria-hidden="true" />
          <h2>路由器状态</h2>
        </CardTitle>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between gap-3.5">
        {/* CPU */}
        <MetricRow
          label="CPU"
          valueText={cpuPercent != null ? `${Math.round(cpuPercent)}%` : '—'}
          metaText={cpuMetaParts.join(' · ') || '—'}
          bar={<CpuSegments percent={cpuPercent} />}
        />

        {/* Memory */}
        <MetricRow
          label="内存"
          valueText={memPct != null ? `${memPct}%` : '—'}
          metaText={memTotal > 0 ? `${formatBytes(memUsed)} / ${formatBytes(memTotal)}` : '—'}
          bar={
            <div className="h-2 overflow-hidden rounded-full bg-[var(--nd-surface-hover)]" aria-hidden="true">
              <div
                className={cn('h-full rounded-full transition-[width] duration-300', memFill)}
                style={{ width: `${memPct || 0}%` }}
              />
            </div>
          }
        />

        {/* Storage */}
        <MetricRow
          label="存储"
          valueText={stPct != null ? `${stPct}%` : '—'}
          metaText={stTotal > 0 ? `剩余 ${formatBytes(stAvail)}` : '—'}
          bar={
            <div className="h-2 overflow-hidden rounded-full bg-[var(--nd-surface-hover)]" aria-hidden="true">
              <div
                className={cn('h-full rounded-full transition-[width] duration-300', stFill)}
                style={{ width: `${stPct || 0}%` }}
              />
            </div>
          }
        />

        {/* Temperatures */}
        {tempItems.length > 0 ? (
          <div className="flex flex-col gap-1.5 pt-0.5 text-[13px] @[430px]/hw:grid @[430px]/hw:grid-cols-[42px_1fr] @[430px]/hw:items-start @[430px]/hw:gap-2.5">
            <span className="text-[var(--nd-muted)] @[430px]/hw:pt-0.5">温度</span>
            <div
              className={cn(
                'grid gap-3',
                tempLayout === 'grid' ? 'grid-cols-1 @[280px]/hw:grid-cols-2' : 'grid-cols-1'
              )}
            >
              {tempItems.map((item) => {
                const tone = tempTone(item.value);
                const barGradient =
                  tone === 'danger'
                    ? 'bg-gradient-to-r from-[var(--nd-warn)] to-[var(--nd-danger)]'
                    : tone === 'warn'
                      ? 'bg-gradient-to-r from-[var(--nd-ok)] to-[var(--nd-warn)]'
                      : 'bg-gradient-to-r from-[var(--nd-ok)] to-lime-500';
                return (
                  <div key={item.label} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="text-[var(--nd-muted)]">{item.label}</span>
                      <strong
                        className={cn(
                          'font-semibold',
                          tone === 'danger'
                            ? 'text-[var(--nd-danger)]'
                            : tone === 'warn'
                              ? 'text-[var(--nd-warn)]'
                              : 'text-[var(--nd-ink)]'
                        )}
                      >
                        {item.value.toFixed(1)}°C
                      </strong>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--nd-surface-hover)]" aria-hidden="true">
                      <div
                        className={cn('h-full rounded-full transition-[width] duration-300', barGradient)}
                        style={{ width: `${tempPercent(item.value)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Features 3 tiles: 2+1 on compact phones (no truncation!) -> 3 cols >= 440px */}
        {snap ? (
          <div className="grid grid-cols-1 gap-2 pt-1 @[280px]/hw:grid-cols-2 @[440px]/hw:grid-cols-3">
            {featTiles.map((ft, idx) => (
              <div
                key={ft.title}
                className={cn(
                  'flex min-w-0 flex-col gap-1 rounded-[10px] border px-2.5 py-2 text-left transition-colors',
                  idx === 2 && '@[280px]/hw:col-span-2 @[440px]/hw:col-span-1',
                  ft.on
                    ? 'border-[var(--nd-ok-border)] bg-[var(--nd-ok-bg)]'
                    : 'border-[var(--nd-border)] bg-[var(--nd-surface)]'
                )}
              >
                <span className="text-[11.5px] text-[var(--nd-muted)]">{ft.title}</span>
                <span
                  className={cn(
                    'flex min-w-0 items-center gap-1.5 text-[12px] font-semibold leading-snug',
                    ft.on ? 'text-[var(--nd-ok)]' : 'text-[var(--nd-ink-2)]'
                  )}
                >
                  <i
                    aria-hidden="true"
                    className={cn(
                      'h-1.5 w-1.5 shrink-0 rounded-full',
                      ft.on ? 'bg-[var(--nd-ok)]' : 'bg-[var(--nd-muted)]'
                    )}
                  />
                  <span className="truncate" title={ft.value}>
                    {ft.value}
                  </span>
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
