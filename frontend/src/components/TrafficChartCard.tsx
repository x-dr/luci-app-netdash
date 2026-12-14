import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { buildAreaPath, buildSmoothPath, niceMax } from '@/lib/charts';
import { formatBytes, formatClock, formatRate, formatShortDate, rateParts } from '@/lib/format';
import { useNetdashStore, type ChartRange } from '@/store/useNetdashStore';
import type { HistorySample, TrafficStats } from '@/types/api';

export function Sparkline({
  history,
  dirIndex,
  tone
}: {
  history: [number, number][];
  dirIndex: 0 | 1;
  tone: 'down' | 'up';
}) {
  const w = 56;
  const h = 18;
  const pad = 2;

  const pathD = useMemo(() => {
    const vals: number[] = [];
    if (Array.isArray(history)) {
      for (const pt of history) {
        const v = Array.isArray(pt) ? Number(pt[dirIndex] || 0) : 0;
        vals.push(Number.isFinite(v) && v > 0 ? v : 0);
      }
    }
    while (vals.length < 2) vals.unshift(0);
    const maxV = Math.max(...vals, 0);
    const scaleMax = maxV > 0 ? maxV * 1.15 : 1;
    const stepX = (w - pad * 2) / Math.max(1, vals.length - 1);
    const pts = vals.map((v, idx) => ({
      x: pad + idx * stepX,
      y: h - pad - (v / scaleMax) * (h - pad * 2)
    }));
    return buildSmoothPath(pts, pad, h - pad);
  }, [history, dirIndex]);

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
      className={tone === 'down' ? 'nd-client-sparkline shrink-0 text-[var(--nd-down)]' : 'nd-client-sparkline shrink-0 text-[var(--nd-up)]'}
    >
      <path
        d={pathD}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface TooltipState {
  xPct: number;
  title: string;
  rxText: string;
  txText: string;
  hoverX?: number;
  hoverRxY?: number;
  hoverTxY?: number;
}

export function TrafficChartCard({
  history,
  trafficStats
}: {
  history: HistorySample[];
  trafficStats?: TrafficStats;
}) {
  const mode = useNetdashStore((s) => s.chartRange);
  const setMode = useNetdashStore((s) => s.setChartRange);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const stageRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState(640);
  const [tip, setTip] = useState<TooltipState | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    if (el.clientWidth > 120) setMeasuredWidth(el.clientWidth);
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cw = Math.round(entry.contentRect.width);
        if (cw > 120) {
          setMeasuredWidth((prev) => (Math.abs(cw - prev) >= 8 ? cw : prev));
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = Math.max(260, Math.round(measuredWidth || 640));
  const isCompact = W < 420;
  const H = isCompact ? 198 : 228;
  const padL = isCompact ? 56 : 62;
  const padR = isCompact ? 8 : 14;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  // 15m realtime computation
  const realtime = useMemo(() => {
    const valid = (history || []).filter((s) => s && Number.isFinite(s.time));
    let maxBps = 0;
    for (const s of valid) {
      const r = (s.rx || 0) * 8;
      const t = (s.tx || 0) * 8;
      if (r > maxBps) maxBps = r;
      if (t > maxBps) maxBps = t;
    }
    const yMaxBps = niceMax(maxBps, 400000);
    const yMaxBytes = yMaxBps / 8;

    const rxPts: { x: number; y: number; sample: HistorySample }[] = [];
    const txPts: { x: number; y: number; sample: HistorySample }[] = [];
    const xLabels: { x: number; anchor: 'start' | 'middle' | 'end'; text: string }[] = [];

    if (valid.length >= 2) {
      const tMin = valid[0].time;
      const tMax = valid[valid.length - 1].time;
      const tSpan = Math.max(1, tMax - tMin);
      for (const s of valid) {
        const x = padL + ((s.time - tMin) / tSpan) * plotW;
        const ry = baseY - Math.min(1, Math.max(0, (s.rx || 0) / yMaxBytes)) * plotH;
        const ty = baseY - Math.min(1, Math.max(0, (s.tx || 0) / yMaxBytes)) * plotH;
        rxPts.push({ x, y: ry, sample: s });
        txPts.push({ x, y: ty, sample: s });
      }
      const targetLabels = W < 360 ? 3 : W < 480 ? 4 : 6;
      const labelCount = Math.min(targetLabels, valid.length);
      for (let li = 0; li < labelCount; li++) {
        const fracL = labelCount === 1 ? 0 : li / (labelCount - 1);
        xLabels.push({
          x: padL + fracL * plotW,
          anchor: li === 0 ? 'start' : li === labelCount - 1 ? 'end' : 'middle',
          text: formatClock(tMin + fracL * tSpan)
        });
      }
    }

    const rxLine = buildSmoothPath(rxPts, padT, baseY);
    const txLine = buildSmoothPath(txPts, padT, baseY);
    const rxArea = buildAreaPath(rxLine, rxPts, baseY);
    const txArea = buildAreaPath(txLine, txPts, baseY);

    return { yMaxBytes, rxPts, txPts, xLabels, rxLine, txLine, rxArea, txArea };
  }, [history, W, padL, plotW, plotH, baseY]);

  // Bar data for today (24h) or 7d
  const barChart = useMemo(() => {
    const stats = trafficStats || {};
    let buckets: [number, number][];
    let labels: { short: string; full: string }[];
    let highlightIndex: number | undefined;
    let ariaLabel: string;

    if (mode === 'today') {
      buckets =
        Array.isArray(stats.hourly) && stats.hourly.length === 24
          ? stats.hourly
          : Array.from({ length: 24 }, () => [0, 0] as [number, number]);
      labels = buckets.map((_, idx) => {
        const hh = String(idx).padStart(2, '0');
        return { short: `${hh}:00`, full: `今日 ${hh}:00 – ${hh}:59` };
      });
      highlightIndex = stats.current_hour;
      ariaLabel = '今日 24 小时每小时流量分布';
    } else {
      const dates = Array.isArray(stats.dates) ? stats.dates : [];
      const daily = Array.isArray(stats.daily) ? stats.daily : [];
      if (daily.length) {
        buckets = daily;
        labels = dates.map((d, idx) => ({
          short: idx === dates.length - 1 ? '今天' : formatShortDate(d),
          full: d
        }));
      } else {
        buckets = [[0, 0]];
        labels = [{ short: '今天', full: '今天' }];
      }
      highlightIndex = buckets.length - 1;
      ariaLabel = '近 7 天每日流量统计';
    }

    let maxVal = 0;
    for (const b of buckets) {
      maxVal = Math.max(maxVal, Number(b[0] || 0), Number(b[1] || 0));
    }
    const yMax = niceMax(maxVal, 1048576);
    const count = buckets.length || 1;
    const slotW = plotW / count;
    const barW = Math.max(3, Math.min(16, slotW * 0.34));
    const gap = Math.max(1.5, Math.min(4, slotW * 0.08));

    return { buckets, labels, highlightIndex, ariaLabel, yMax, count, slotW, barW, gap };
  }, [mode, trafficStats, plotW]);

  const inspectRealtimeAtClientX = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || realtime.rxPts.length < 2) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let k = 0; k < realtime.rxPts.length; k++) {
      const dist = Math.abs(realtime.rxPts[k].x - svgX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = k;
      }
    }
    const pRx = realtime.rxPts[bestIdx];
    const pTx = realtime.txPts[bestIdx];
    setTip({
      xPct: (pRx.x / W) * 100,
      title: formatClock(pRx.sample.time),
      rxText: formatRate(pRx.sample.rx),
      txText: formatRate(pRx.sample.tx),
      hoverX: pRx.x,
      hoverRxY: pRx.y,
      hoverTxY: pTx.y
    });
  };

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <CardTitle>
          <BarChart3 className="h-4 w-4 text-[var(--nd-muted)]" aria-hidden="true" />
          <h2>实时流量</h2>
        </CardTitle>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex items-center gap-3 text-[12px] text-[var(--nd-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <i className="h-0.5 w-3 rounded-full bg-[var(--nd-down)]" aria-hidden="true" />
              下载
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="h-0.5 w-3 rounded-full bg-[var(--nd-up)]" aria-hidden="true" />
              上传
            </span>
          </div>

          <BaseTabs.Root
            value={mode}
            onValueChange={(v) => {
              if (v === '15m' || v === 'today' || v === '7d') {
                setTip(null);
                setMode(v as ChartRange);
              }
            }}
          >
            <BaseTabs.List
              aria-label="流量趋势时间范围"
              className="inline-flex items-center gap-0.5 rounded-[9px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-0.5"
            >
              {(
                [
                  ['15m', '15 分钟'],
                  ['today', '今日'],
                  ['7d', '7 天']
                ] as const
              ).map(([k, lbl]) => (
                <BaseTabs.Tab
                  key={k}
                  value={k}
                  className="min-h-7 whitespace-nowrap rounded-[7px] px-2.5 py-0.5 text-[12px] font-medium text-[var(--nd-muted)] transition-[background-color,color,box-shadow] outline-none cursor-pointer hover:text-[var(--nd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] data-[active]:bg-[var(--nd-card)] data-[active]:text-[var(--nd-ink)] data-[active]:shadow-xs"
                >
                  {lbl}
                </BaseTabs.Tab>
              ))}
            </BaseTabs.List>
          </BaseTabs.Root>
        </div>
      </CardHeader>

      <CardContent className="relative flex-1 pt-1">
        <div ref={stageRef} className="w-full overflow-hidden">
          {mode === '15m' ? (
            <svg
              ref={svgRef}
              viewBox={`0 0 ${W} ${H}`}
              width={W}
              height={H}
              role="img"
              aria-label="近 15 分钟实时下载与上传速率曲线"
              style={{ height: H }}
              className="block w-full select-none touch-pan-y"
            >
              <defs>
                <linearGradient id={`${uid}-down`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--nd-down)" stopOpacity="0.26" />
                  <stop offset="100%" stopColor="var(--nd-down)" stopOpacity="0.01" />
                </linearGradient>
                <linearGradient id={`${uid}-up`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--nd-up)" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="var(--nd-up)" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {[0, 1, 2, 3, 4].map((g) => {
                const frac = g / 4;
                const gy = baseY - frac * plotH;
                const labelVal = realtime.yMaxBytes * frac;
                return (
                  <g key={g}>
                    <line
                      x1={padL}
                      x2={W - padR}
                      y1={gy.toFixed(1)}
                      y2={gy.toFixed(1)}
                      stroke="var(--nd-border)"
                      strokeDasharray={g === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 6}
                      y={(gy + 3.5).toFixed(1)}
                      textAnchor="end"
                      fill="var(--nd-muted)"
                      fontSize={isCompact ? '10' : '11'}
                    >
                      {frac === 0
                        ? `0 ${rateParts(realtime.yMaxBytes).unit || 'bps'}`
                        : formatRate(labelVal)}
                    </text>
                  </g>
                );
              })}

              {realtime.rxPts.length >= 2 ? (
                realtime.xLabels.map((xl, i) => (
                  <text
                    key={i}
                    x={xl.x.toFixed(1)}
                    y={H - 6}
                    textAnchor={xl.anchor}
                    fill="var(--nd-muted)"
                    fontSize={isCompact ? '10.5' : '11'}
                  >
                    {xl.text}
                  </text>
                ))
              ) : (
                <text
                  x={(padL + plotW / 2).toFixed(1)}
                  y={(padT + plotH / 2).toFixed(1)}
                  textAnchor="middle"
                  fill="var(--nd-muted)"
                  fontSize="13"
                >
                  正在采集实时速率数据…
                </text>
              )}

              {realtime.rxArea ? <path d={realtime.rxArea} fill={`url(#${uid}-down)`} /> : null}
              {realtime.txArea ? <path d={realtime.txArea} fill={`url(#${uid}-up)`} /> : null}
              {realtime.txLine ? (
                <path
                  d={realtime.txLine}
                  fill="none"
                  stroke="var(--nd-up)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}
              {realtime.rxLine ? (
                <path
                  d={realtime.rxLine}
                  fill="none"
                  stroke="var(--nd-down)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}

              {tip?.hoverX != null ? (
                <g pointerEvents="none">
                  <line
                    x1={tip.hoverX.toFixed(1)}
                    x2={tip.hoverX.toFixed(1)}
                    y1={padT}
                    y2={baseY}
                    stroke="var(--nd-border-strong)"
                    strokeDasharray="3 3"
                  />
                  {tip.hoverTxY != null ? (
                    <circle
                      cx={tip.hoverX.toFixed(1)}
                      cy={tip.hoverTxY.toFixed(1)}
                      r="4"
                      fill="var(--nd-up)"
                      stroke="var(--nd-card)"
                      strokeWidth="2"
                    />
                  ) : null}
                  {tip.hoverRxY != null ? (
                    <circle
                      cx={tip.hoverX.toFixed(1)}
                      cy={tip.hoverRxY.toFixed(1)}
                      r="4"
                      fill="var(--nd-down)"
                      stroke="var(--nd-card)"
                      strokeWidth="2"
                    />
                  ) : null}
                </g>
              ) : null}

              {realtime.rxPts.length >= 2 ? (
                <rect
                  x={padL}
                  y={padT}
                  width={plotW}
                  height={plotH}
                  fill="transparent"
                  className="cursor-crosshair"
                  onPointerDown={(ev) => inspectRealtimeAtClientX(ev.clientX)}
                  onPointerMove={(ev) => inspectRealtimeAtClientX(ev.clientX)}
                  onPointerLeave={() => setTip(null)}
                />
              ) : null}
            </svg>
          ) : (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              width={W}
              height={H}
              role="img"
              aria-label={barChart.ariaLabel}
              style={{ height: H }}
              className="block w-full select-none touch-pan-y"
              onPointerLeave={() => setTip(null)}
            >
              {[0, 1, 2, 3, 4].map((g) => {
                const frac = g / 4;
                const gy = baseY - frac * plotH;
                return (
                  <g key={g}>
                    <line
                      x1={padL}
                      x2={W - padR}
                      y1={gy.toFixed(1)}
                      y2={gy.toFixed(1)}
                      stroke="var(--nd-border)"
                      strokeDasharray={g === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 6}
                      y={(gy + 3.5).toFixed(1)}
                      textAnchor="end"
                      fill="var(--nd-muted)"
                      fontSize={isCompact ? '10' : '11'}
                    >
                      {g === 0 ? '0' : formatBytes(barChart.yMax * frac)}
                    </text>
                  </g>
                );
              })}

              {barChart.buckets.map((b, i) => {
                const rx = Number(b[0] || 0);
                const tx = Number(b[1] || 0);
                const cx = padL + (i + 0.5) * barChart.slotW;
                const rxH = rx > 0 ? Math.max(2, (rx / barChart.yMax) * plotH) : 0;
                const txH = tx > 0 ? Math.max(2, (tx / barChart.yMax) * plotH) : 0;
                const isCur = i === barChart.highlightIndex;
                const lbl = barChart.labels[i] || { short: '', full: '' };
                const step = W < 440 ? 6 : 4;
                const showTick =
                  barChart.count <= 8 ||
                  (i % step === 0 && i <= barChart.count - step / 2) ||
                  i === barChart.count - 1;

                const showBarTip = () =>
                  setTip({
                    xPct: (cx / W) * 100,
                    title: lbl.full || lbl.short,
                    rxText: formatBytes(rx),
                    txText: formatBytes(tx)
                  });

                return (
                  <g
                    key={i}
                    className="cursor-pointer"
                    onPointerEnter={showBarTip}
                    onClick={showBarTip}
                  >
                    <rect
                      x={(cx - barChart.slotW / 2).toFixed(1)}
                      y={padT}
                      width={barChart.slotW.toFixed(1)}
                      height={plotH}
                      fill="transparent"
                    />
                    {rxH > 0 ? (
                      <rect
                        x={(cx - barChart.barW - barChart.gap / 2).toFixed(1)}
                        y={(baseY - rxH).toFixed(1)}
                        width={barChart.barW.toFixed(1)}
                        height={rxH.toFixed(1)}
                        rx="2.5"
                        fill="var(--nd-down)"
                        opacity={isCur ? 1 : 0.84}
                      />
                    ) : null}
                    {txH > 0 ? (
                      <rect
                        x={(cx + barChart.gap / 2).toFixed(1)}
                        y={(baseY - txH).toFixed(1)}
                        width={barChart.barW.toFixed(1)}
                        height={txH.toFixed(1)}
                        rx="2.5"
                        fill="var(--nd-up)"
                        opacity={isCur ? 1 : 0.84}
                      />
                    ) : null}
                    {showTick ? (
                      <text
                        x={cx.toFixed(1)}
                        y={H - 6}
                        textAnchor={
                          i === 0 ? 'start' : i === barChart.count - 1 ? 'end' : 'middle'
                        }
                        fill={isCur ? 'var(--nd-ink)' : 'var(--nd-muted)'}
                        fontWeight={isCur ? 600 : 400}
                        fontSize={isCompact ? '10' : '11'}
                      >
                        {lbl.short}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        {tip ? (
          <div
            aria-hidden="true"
            style={{ left: `${Math.max(20, Math.min(80, tip.xPct))}%` }}
            className="pointer-events-none absolute top-2 z-20 -translate-x-1/2 rounded-[10px] border border-[var(--nd-border-strong)] bg-[var(--nd-card)]/96 px-3 py-2 text-[12px] shadow-[var(--nd-shadow-lg)] backdrop-blur-xs"
          >
            <div className="mb-1 whitespace-nowrap font-semibold text-[var(--nd-ink)]">{tip.title}</div>
            <div className="flex items-center justify-between gap-4 whitespace-nowrap text-[var(--nd-down)]">
              <span>下载</span>
              <strong className="font-mono">{tip.rxText}</strong>
            </div>
            <div className="flex items-center justify-between gap-4 whitespace-nowrap text-[var(--nd-up)]">
              <span>上传</span>
              <strong className="font-mono">{tip.txText}</strong>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
