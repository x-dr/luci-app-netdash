import { ArrowDown, ArrowUp, ChevronRight, Globe, Link2, RefreshCw } from 'lucide-react';
import { copyText, rateParts, summarizeWans, uplinkMeta } from '@/lib/format';
import { useOverseasIpQuery } from '@/hooks/useOverseasIpQuery';
import { usePublicIpRefreshMutation } from '@/hooks/useMutations';
import { useNetdashStore } from '@/store/useNetdashStore';
import { cn } from '@/lib/utils';
import type { SnapshotResponse } from '@/types/api';

function ExitIpCard({ snap }: { snap?: SnapshotResponse }) {
  const pushToast = useNetdashStore((s) => s.pushToast);
  const overseasEnabled = snap?.settings?.overseas_ip_enabled !== false;
  const overseasUrl = snap?.settings?.overseas_ip_url;

  const overseasQuery = useOverseasIpQuery(overseasEnabled, overseasUrl);
  const domesticRefresh = usePublicIpRefreshMutation();

  const pub = snap?.public_ip || snap?.wan?.public_ip || null;
  const wanUp = snap?.wan?.up;
  const domesticRunning = !!(snap?.public_ip_running || domesticRefresh.isPending);
  const spinning = overseasQuery.isFetching || domesticRunning;

  const handleRefreshAll = () => {
    if (overseasEnabled) {
      void overseasQuery.refetch();
    }
    domesticRefresh.mutate();
  };

  const handleCopyIp = async (label: string, ip?: string | null) => {
    if (!ip) return;
    const ok = await copyText(ip);
    pushToast(ok ? `已复制${label} IP：${ip}` : '复制失败', ok ? 'ok' : 'error');
  };

  // Domestic display logic
  let domText = '未获取';
  let domIp: string | null = null;
  let domTag = '';
  let domTitle = '点击右上角刷新查询境内公网 IP';
  if (pub?.ip) {
    domText = pub.ip;
    domIp = pub.ip;
    domTag = pub.location || (pub.method === 'wan_direct' ? '公网直连' : '');
    const parts = [pub.ip];
    if (pub.detail) parts.push(pub.detail);
    else if (pub.location) parts.push(pub.location);
    if (pub.source) parts.push(`来源：${pub.source}`);
    if (pub.error) parts.push('最近重试失败，显示缓存');
    domTitle = `${parts.join(' · ')}（点击复制）`;
  } else if (domesticRunning) {
    domText = '探测中…';
    domTitle = '正在探测境内公网 IPv4';
  } else if (wanUp === false) {
    domText = '未联网';
    domTitle = 'WAN 接口未连接';
  } else if (pub?.error) {
    domText = '不可达';
    domTitle = `境内查询失败：${pub.error}`;
  }

  // Overseas display logic
  let ovsText = '探测中…';
  let ovsIp: string | null = null;
  let ovsTag = '';
  let ovsTitle = '正在由浏览器直查境外出口 IP';
  const ovsData = overseasQuery.data;
  if (!overseasEnabled) {
    ovsText = '已关闭';
    ovsTitle = '境外出口直查已在设置中关闭';
  } else if (overseasQuery.isPending || (overseasQuery.isFetching && !ovsData?.ip)) {
    ovsText = '探测中…';
  } else if (ovsData?.ok && ovsData.ip) {
    ovsText = ovsData.ip;
    ovsIp = ovsData.ip;
    ovsTag = ovsData.tag || '';
    ovsTitle = `${ovsData.detail || ovsData.ip}（点击复制完整地址）`;
  } else {
    ovsText = ovsData?.error || '不可达';
    ovsTitle = `境外接口不可达（${overseasUrl || 'https://ip.xxd.workers.dev/'}），点击右上角刷新重试`;
  }

  return (
    <article className="col-span-2 flex flex-col justify-between rounded-[14px] border border-[var(--nd-border)] bg-[var(--nd-card)] p-3.5 shadow-[var(--nd-shadow)] @[480px]/shell:p-4 @[600px]/shell:col-span-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--nd-muted)]">
          <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>出口 IP</span>
        </div>
        <button
          type="button"
          onClick={handleRefreshAll}
          aria-label="刷新境内外出口 IP"
          title="同时刷新境内与境外出口 IP"
          className="nd-hit-expand inline-flex min-h-7 items-center gap-1 rounded-[7px] border border-[var(--nd-border)] bg-[var(--nd-surface)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--nd-ink-2)] transition-colors hover:bg-[var(--nd-surface-hover)] hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer"
        >
          <RefreshCw className={cn('h-3 w-3 shrink-0', spinning && 'animate-spin')} aria-hidden="true" />
          <span>刷新</span>
        </button>
      </div>

      <div className="mt-2.5 flex flex-col gap-1.5">
        <div className="flex min-w-0 items-center gap-2" data-kind="domestic">
          <span className="w-8 shrink-0 rounded-[5px] bg-[var(--nd-surface)] px-1 py-0.5 text-center text-[11px] font-semibold text-[var(--nd-muted)]">
            境内
          </span>
          {domIp ? (
            <button
              type="button"
              onClick={() => handleCopyIp('境内', domIp)}
              title={domTitle}
              aria-label={`复制境内出口 IP ${domText}`}
              className="min-w-0 truncate rounded-[5px] px-1 py-0.5 text-left font-mono text-[13px] font-semibold text-[var(--nd-ink)] transition-colors hover:bg-[var(--nd-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer"
            >
              {domText}
            </button>
          ) : (
            <span
              title={domTitle}
              className="min-w-0 truncate px-1 py-0.5 font-mono text-[13px] font-semibold text-[var(--nd-muted)]"
            >
              {domText}
            </span>
          )}
          {domTag ? (
            <span
              title={domTag}
              className="ml-auto max-w-[42%] shrink-0 truncate rounded-full bg-[var(--nd-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--nd-muted)]"
            >
              {domTag}
            </span>
          ) : null}
        </div>

        <div className="flex min-w-0 items-center gap-2" data-kind="overseas">
          <span className="w-8 shrink-0 rounded-[5px] bg-[var(--nd-surface)] px-1 py-0.5 text-center text-[11px] font-semibold text-[var(--nd-muted)]">
            境外
          </span>
          {ovsIp ? (
            <button
              type="button"
              onClick={() => handleCopyIp('境外', ovsIp)}
              title={ovsTitle}
              aria-label={`复制境外出口 IP ${ovsText}`}
              className="min-w-0 truncate rounded-[5px] px-1 py-0.5 text-left font-mono text-[13px] font-semibold text-[var(--nd-ink)] transition-colors hover:bg-[var(--nd-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer"
            >
              {ovsText}
            </button>
          ) : (
            <span
              title={ovsTitle}
              className="min-w-0 truncate px-1 py-0.5 font-mono text-[13px] font-semibold text-[var(--nd-muted)]"
            >
              {ovsText}
            </span>
          )}
          {ovsTag ? (
            <span
              title={ovsData?.detail || ovsTag}
              className="ml-auto max-w-[42%] shrink-0 truncate rounded-full bg-[var(--nd-up-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--nd-up)]"
            >
              {ovsTag}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function KpiCards({
  snap,
  rxRate,
  txRate
}: {
  snap?: SnapshotResponse;
  rxRate: number | null;
  txRate: number | null;
}) {
  const setActiveTab = useNetdashStore((s) => s.setActiveTab);

  const wanSummary = summarizeWans(snap?.wans, snap?.wan);
  const primaryMeta = uplinkMeta(wanSummary.primary || snap?.wan);

  const downP = rateParts(rxRate);
  const upP = rateParts(txRate);

  const cCount = snap?.connections?.count != null ? Number(snap.connections.count) : null;
  const cMax = snap?.connections?.max != null ? Number(snap.connections.max) : null;
  const cPct = cCount != null && cMax && cMax > 0 ? Math.min(100, (cCount / cMax) * 100) : 0;
  const connTone = cPct >= 80 ? 'bg-[var(--nd-danger)]' : cPct >= 60 ? 'bg-[var(--nd-warn)]' : 'bg-[var(--nd-up)]';

  const openConnections = () => {
    setActiveTab('connections', { ip: '', q: '', view: 'graph', reset: true });
  };

  return (
    <div className="grid grid-cols-2 gap-3 @[480px]/shell:gap-3.5 @[1060px]/shell:grid-cols-4">
      {/* Download */}
      <article className="flex min-w-0 flex-col justify-between rounded-[14px] border border-[var(--nd-border)] bg-[var(--nd-card)] p-3.5 shadow-[var(--nd-shadow)] @[480px]/shell:p-4">
        <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--nd-muted)]">
          <ArrowDown className="h-4 w-4 shrink-0 text-[var(--nd-down)]" aria-hidden="true" />
          <span className="truncate">下载速率</span>
        </div>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span className="text-[clamp(1.375rem,1.1rem+1.6vw,1.75rem)] font-bold leading-none tracking-[-0.03em] text-[var(--nd-down)]">
            {downP.num}
          </span>
          {downP.unit ? (
            <span className="text-[12.5px] font-semibold text-[var(--nd-muted)]">{downP.unit}</span>
          ) : null}
        </div>
        <div className="mt-2 truncate text-[12px] text-[var(--nd-muted)]">{primaryMeta.rxNote}</div>
      </article>

      {/* Upload */}
      <article className="flex min-w-0 flex-col justify-between rounded-[14px] border border-[var(--nd-border)] bg-[var(--nd-card)] p-3.5 shadow-[var(--nd-shadow)] @[480px]/shell:p-4">
        <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--nd-muted)]">
          <ArrowUp className="h-4 w-4 shrink-0 text-[var(--nd-up)]" aria-hidden="true" />
          <span className="truncate">上传速率</span>
        </div>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span className="text-[clamp(1.375rem,1.1rem+1.6vw,1.75rem)] font-bold leading-none tracking-[-0.03em] text-[var(--nd-up)]">
            {upP.num}
          </span>
          {upP.unit ? (
            <span className="text-[12.5px] font-semibold text-[var(--nd-muted)]">{upP.unit}</span>
          ) : null}
        </div>
        <div className="mt-2 truncate text-[12px] text-[var(--nd-muted)]">{primaryMeta.txNote}</div>
      </article>

      {/* Connections — native button so visible text matches accessible name */}
      <button
        type="button"
        onClick={openConnections}
        className="group col-span-2 flex min-w-0 flex-col justify-between rounded-[14px] border border-[var(--nd-border)] bg-[var(--nd-card)] p-3.5 text-left shadow-[var(--nd-shadow)] transition-[background-color,border-color] hover:border-[var(--nd-border-strong)] hover:bg-[var(--nd-surface)]/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer @[480px]/shell:p-4 @[600px]/shell:col-span-1"
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--nd-muted)]">
            <Link2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>连接数</span>
          </span>
          <span className="inline-flex items-center gap-0.5 text-[12px] font-medium text-[var(--nd-up)] transition-transform group-hover:translate-x-0.5">
            查看明细
            <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
          <span className="text-[clamp(1.375rem,1.1rem+1.6vw,1.75rem)] font-bold leading-none tracking-[-0.03em] text-[var(--nd-ink)]">
            {cCount != null ? cCount.toLocaleString() : '—'}
          </span>
          {cMax != null ? (
            <span className="text-[12.5px] font-medium text-[var(--nd-muted)]">
              / {cMax.toLocaleString()}
            </span>
          ) : null}
        </div>
        <div className="mt-2.5 flex w-full items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--nd-surface-hover)]" aria-hidden="true">
            <div
              className={cn('h-full rounded-full transition-[width] duration-300', connTone)}
              style={{ width: `${cCount && cCount > 0 ? Math.max(2, cPct) : 0}%` }}
            />
          </div>
          <span className="text-[11.5px] font-semibold text-[var(--nd-muted)]">
            {cPct < 10 ? cPct.toFixed(1) : Math.round(cPct)}%
          </span>
        </div>
      </button>

      {/* Dual Exit IP */}
      <ExitIpCard snap={snap} />
    </div>
  );
}
