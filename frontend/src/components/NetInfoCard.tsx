import { Globe } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CopyValueButton } from '@/components/CopyValueButton';
import { copyText, isPublicIpv4, pickActiveWan, summarizeWans, uplinkMeta } from '@/lib/format';
import { useNetdashStore } from '@/store/useNetdashStore';
import type { SnapshotResponse } from '@/types/api';
import { cn } from '@/lib/utils';

export function NetInfoCard({ snap }: { snap: SnapshotResponse | undefined }) {
  const selectedWanName = useNetdashStore((s) => s.selectedWanName);
  const setSelectedWanName = useNetdashStore((s) => s.setSelectedWanName);
  const pushToast = useNetdashStore((s) => s.pushToast);

  if (!snap) {
    return (
      <Card className="@container/netinfo flex flex-col">
        <CardHeader>
          <CardTitle>
            <Globe className="h-4 w-4 text-[var(--nd-muted)]" aria-hidden="true" />
            <h2>上网信息</h2>
          </CardTitle>
          <Badge tone="muted">—</Badge>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col justify-between divide-y divide-[var(--nd-border)]">
          {['WAN IPv4', '公网 IPv4', '默认网关', '网关延迟', 'DNS 服务器', 'IPv6'].map((key) => (
            <div key={key} className="flex min-h-[38px] items-center justify-between gap-3 py-1.5 text-[13px]">
              <span className="shrink-0 text-[var(--nd-muted)]">{key}</span>
              <span className="text-[var(--nd-muted)]">—</span>
            </div>
          ))}
        </CardContent>
      </Card>
    );
  }

  const wanSummary = summarizeWans(snap.wans, snap.wan);
  const activeWan = pickActiveWan(wanSummary.list, selectedWanName, snap.wan);
  const meta = uplinkMeta(activeWan || snap.wan);

  const pubObj = activeWan?.public_ip || snap.public_ip || null;
  const pubIp = pubObj?.ip || null;
  let pubNote = '';
  if (pubIp && activeWan?.ip) {
    pubNote = pubIp === activeWan.ip && isPublicIpv4(activeWan.ip) ? '公网直连' : '经运营商 NAT';
  }

  const latMs = activeWan ? activeWan.gateway_latency_ms : snap.wan?.gateway_latency_ms;
  const dnsList = Array.isArray(activeWan?.dns) && activeWan.dns.length ? activeWan.dns.slice(0, 3) : [];
  const v6Addr = activeWan?.ipv6_addr || activeWan?.ipv6 || null;
  const v6Prefix = activeWan?.ipv6_prefix || null;

  const handleCopyDns = async (d: string) => {
    const ok = await copyText(d);
    pushToast(ok ? `已复制 DNS：${d}` : '复制失败', ok ? 'ok' : 'error');
  };

  return (
    <Card className="@container/netinfo flex flex-col">
      <CardHeader>
        <CardTitle>
          <Globe className="h-4 w-4 text-[var(--nd-muted)]" aria-hidden="true" />
          <h2>上网信息</h2>
        </CardTitle>

        <div className="flex flex-wrap items-center gap-1.5">
          {wanSummary.total > 1 ? (
            <div className="flex flex-wrap items-center gap-1">
              {wanSummary.list.map((w) => {
                const isActive = activeWan?.name === w.name;
                return (
                  <button
                    key={w.name}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setSelectedWanName(w.name)}
                    className={cn(
                      'min-h-6 rounded-full border px-2 py-0.5 text-[11.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer',
                      isActive
                        ? 'border-[var(--nd-up)] bg-[var(--nd-up-bg)] text-[var(--nd-up)]'
                        : 'border-[var(--nd-border)] bg-[var(--nd-surface)] text-[var(--nd-muted)] hover:text-[var(--nd-ink)]',
                      !w.up && 'opacity-65 line-through'
                    )}
                  >
                    {w.label || w.name}
                  </button>
                );
              })}
            </div>
          ) : null}

          <Badge tone={activeWan?.up ? 'ok' : 'muted'}>{meta.protoText}</Badge>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between divide-y divide-[var(--nd-border)]">
        {/* 1. WAN/LAN IPv4 */}
        <div className="flex min-h-[38px] items-center justify-between gap-3 py-1.5 text-[13px]">
          <span className="shrink-0 text-[var(--nd-muted)]">{meta.ipLabel}</span>
          <div className="flex min-w-0 items-center justify-end">
            <CopyValueButton value={activeWan?.ip} label={meta.ipLabel} />
          </div>
        </div>

        {/* 2. Public IPv4 */}
        <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5 text-[13px]">
          <span className="shrink-0 text-[var(--nd-muted)]">公网 IPv4</span>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
            {pubIp ? (
              <>
                <CopyValueButton value={pubIp} label="境内公网 IPv4" title={pubObj?.detail || pubIp} />
                {pubNote ? (
                  <span className="rounded bg-[var(--nd-surface)] px-1.5 py-0.5 text-[11px] text-[var(--nd-muted)]">
                    {pubNote}
                  </span>
                ) : null}
              </>
            ) : (
              <span className="text-[var(--nd-muted)]">
                {snap.public_ip_running ? '探测中…' : '—'}
              </span>
            )}
          </div>
        </div>

        {/* 3. Default Gateway */}
        <div className="flex min-h-[38px] items-center justify-between gap-3 py-1.5 text-[13px]">
          <span className="shrink-0 text-[var(--nd-muted)]">默认网关</span>
          <div className="flex min-w-0 items-center justify-end">
            <CopyValueButton value={activeWan?.gateway} label="默认网关" />
          </div>
        </div>

        {/* 4. Gateway Latency */}
        <div className="flex min-h-[38px] items-center justify-between gap-3 py-1.5 text-[13px]">
          <span className="shrink-0 text-[var(--nd-muted)]">网关延迟</span>
          <div className="flex items-center justify-end">
            {latMs != null && Number.isFinite(latMs) ? (
              <Badge tone={latMs <= 20 ? 'ok' : latMs <= 80 ? 'warn' : 'danger'}>
                {latMs} ms
              </Badge>
            ) : (
              <span className="text-[var(--nd-muted)]">—</span>
            )}
          </div>
        </div>

        {/* 5. DNS Servers */}
        <div className="flex min-h-[38px] flex-col items-start gap-1.5 py-1.5 text-[13px] @[320px]/netinfo:flex-row @[320px]/netinfo:items-center @[320px]/netinfo:justify-between @[320px]/netinfo:gap-3">
          <span className="shrink-0 text-[var(--nd-muted)]">DNS 服务器</span>
          <div className="flex min-w-0 flex-wrap items-center gap-1 @[320px]/netinfo:justify-end">
            {dnsList.length ? (
              dnsList.map((d) => (
                <button
                  key={d}
                  type="button"
                  title={`点击复制 DNS：${d}`}
                  onClick={() => handleCopyDns(d)}
                  className="min-h-6 rounded-md border border-[var(--nd-border)] bg-[var(--nd-surface)] px-2 py-0.5 font-mono text-[11.5px] text-[var(--nd-ink-2)] transition-colors hover:bg-[var(--nd-surface-hover)] hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer"
                >
                  {d}
                </button>
              ))
            ) : (
              <span className="text-[var(--nd-muted)]">—</span>
            )}
          </div>
        </div>

        {/* 6. IPv6 */}
        <div className="flex min-h-[38px] flex-col items-start gap-1 py-1.5 text-[13px] @[340px]/netinfo:flex-row @[340px]/netinfo:items-center @[340px]/netinfo:justify-between @[340px]/netinfo:gap-3">
          <span className="shrink-0 text-[var(--nd-muted)]">IPv6</span>
          <div className="flex w-full min-w-0 flex-col items-start gap-0.5 @[340px]/netinfo:w-auto @[340px]/netinfo:items-end">
            {v6Addr || v6Prefix ? (
              <>
                {v6Addr ? (
                  <CopyValueButton value={v6Addr} label="IPv6 地址" title={v6Addr} />
                ) : null}
                {v6Prefix ? (
                  <span
                    title={v6Prefix}
                    className="max-w-full truncate font-mono text-[11px] text-[var(--nd-muted)]"
                  >
                    PD {v6Prefix}
                  </span>
                ) : null}
              </>
            ) : (
              <span className="text-[var(--nd-muted)]">未获取</span>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
