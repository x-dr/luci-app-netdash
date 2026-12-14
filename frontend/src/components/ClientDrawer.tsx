import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ModalDialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SimpleSelect, type SelectOption } from '@/components/ui/select';
import { CopyValueButton } from '@/components/CopyValueButton';
import {
  useDeviceSaveMutation,
  useStaticIpQuery,
  useStaticIpSaveMutation
} from '@/hooks/useMutations';
import { niceMax } from '@/lib/charts';
import {
  copyText,
  formatBytes,
  formatDuration,
  formatRate,
  formatShortDate,
  isValidIpv4,
  signalQuality
} from '@/lib/format';
import { useNetdashStore } from '@/store/useNetdashStore';
import type { ClientRecord, SnapshotResponse } from '@/types/api';

const ICON_OPTIONS: SelectOption[] = [
  { value: 'auto', label: '自动识别' },
  { value: 'devices', label: '通用设备' },
  { value: 'laptop', label: '笔记本' },
  { value: 'phone', label: '手机' },
  { value: 'tablet', label: '平板' },
  { value: 'server', label: '服务器 / NAS' },
  { value: 'tv', label: '电视 / 主机' },
  { value: 'iot', label: '智能家居' },
  { value: 'router', label: '网络设备' }
];

const ACCESS_OPTIONS: SelectOption[] = [
  { value: 'auto', label: '自动识别' },
  { value: 'wired', label: '有线' },
  { value: 'wifi', label: 'Wi-Fi' },
  { value: '2.4g', label: 'Wi-Fi · 2.4 GHz' },
  { value: '5g', label: 'Wi-Fi · 5 GHz' },
  { value: '6g', label: 'Wi-Fi · 6 GHz' }
];

function Device7DayChart({
  dates,
  series
}: {
  dates?: string[];
  series?: [number, number][] | null;
}) {
  const W = 380;
  const H = 112;
  const padL = 6;
  const padR = 6;
  const padT = 10;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const items: [number, number][] =
    Array.isArray(series) && series.length
      ? series
      : [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]];
  const lbls =
    Array.isArray(dates) && dates.length === items.length
      ? dates
      : items.map((_, i) => `D-${items.length - 1 - i}`);

  let maxV = 0;
  for (const pair of items) {
    maxV = Math.max(maxV, Number(pair[0] || 0), Number(pair[1] || 0));
  }
  const yMax = niceMax(maxV, 1048576);
  const slotW = plotW / items.length;
  const barW = Math.max(5, Math.min(13, slotW * 0.34));
  const gap = 2;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="该设备近 7 天流量柱状图"
      className="block h-[112px] w-full"
    >
      <line x1={padL} x2={W - padR} y1={baseY} y2={baseY} stroke="var(--nd-border)" />
      {items.map((pair, i) => {
        const rx = Number(pair[0] || 0);
        const tx = Number(pair[1] || 0);
        const cx = padL + (i + 0.5) * slotW;
        const rxH = rx > 0 ? Math.max(2, (rx / yMax) * plotH) : 0;
        const txH = tx > 0 ? Math.max(2, (tx / yMax) * plotH) : 0;
        const isLast = i === items.length - 1;

        return (
          <g key={i}>
            {rxH > 0 ? (
              <rect
                x={(cx - barW - gap / 2).toFixed(1)}
                y={(baseY - rxH).toFixed(1)}
                width={barW.toFixed(1)}
                height={rxH.toFixed(1)}
                rx="2"
                fill="var(--nd-down)"
              >
                <title>{`${lbls[i]} 下载 ${formatBytes(rx)}`}</title>
              </rect>
            ) : null}
            {txH > 0 ? (
              <rect
                x={(cx + gap / 2).toFixed(1)}
                y={(baseY - txH).toFixed(1)}
                width={barW.toFixed(1)}
                height={txH.toFixed(1)}
                rx="2"
                fill="var(--nd-up)"
              >
                <title>{`${lbls[i]} 上传 ${formatBytes(tx)}`}</title>
              </rect>
            ) : null}
            <text
              x={cx.toFixed(1)}
              y={H - 5}
              textAnchor="middle"
              fill={isLast ? 'var(--nd-ink)' : 'var(--nd-muted)'}
              fontWeight={isLast ? 600 : 400}
              fontSize="10.5"
            >
              {isLast ? '今天' : formatShortDate(lbls[i])}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function ClientDrawer({ snap }: { snap?: SnapshotResponse }) {
  const drawerMac = useNetdashStore((s) => s.drawerClientMac);
  const closeDrawer = useNetdashStore((s) => s.closeClientDrawer);
  const setActiveTab = useNetdashStore((s) => s.setActiveTab);
  const pushToast = useNetdashStore((s) => s.pushToast);

  const client: ClientRecord | null = useMemo(() => {
    if (!drawerMac) return null;
    const target = drawerMac.toLowerCase();
    const all = [...(snap?.clients || []), ...(snap?.offline_clients || [])];
    return all.find((c) => c.mac.toLowerCase() === target) || null;
  }, [drawerMac, snap?.clients, snap?.offline_clients]);

  const staticIpQuery = useStaticIpQuery(client?.mac || null);
  const deviceSave = useDeviceSaveMutation();
  const staticIpSave = useStaticIpSaveMutation();

  const [customName, setCustomName] = useState('');
  const [iconVal, setIconVal] = useState('auto');
  const [accessVal, setAccessVal] = useState('auto');

  const [staticIpVal, setStaticIpVal] = useState('');
  const [staticHostVal, setStaticHostVal] = useState('');
  const [ipError, setIpError] = useState('');

  // Sync device edit fields whenever selected client changes
  useEffect(() => {
    if (!client) return;
    setCustomName(client.custom_name || '');
    setIconVal(client.icon || 'auto');
    setAccessVal(client.custom_access || 'auto');
  }, [client?.mac, client?.custom_name, client?.icon, client?.custom_access]);

  // Sync static IP fields when query resolves or client changes
  const staticInfo = staticIpQuery.data;
  const binding = staticInfo?.binding || {
    bound: !!client?.dhcp_static,
    ip: client?.ip || '',
    name: client?.hostname || ''
  };
  const suggestedIp = staticInfo?.suggested_ip || binding.ip || client?.ip || '';

  useEffect(() => {
    if (!client) return;
    setStaticIpVal(binding.bound ? binding.ip || '' : suggestedIp);
    setStaticHostVal(binding.name || (client.hostname && client.hostname !== client.mac ? client.hostname : ''));
    setIpError('');
  }, [client?.mac, binding.bound, binding.ip, binding.name, suggestedIp]);

  const acc = snap?.accounting || {};
  const macLower = (client?.mac || '').toLowerCase();
  const dailyDates = acc.daily?.dates || snap?.traffic_stats?.dates || [];
  const dailySeries = acc.daily?.by_mac?.[macLower] || null;
  const todayObj = acc.today?.[macLower];
  const totalObj = acc.totals?.[macLower];
  const rateObj = acc.rates?.[macLower];

  const todayBytes = todayObj ? (Number(todayObj.rx) || 0) + (Number(todayObj.tx) || 0) : 0;
  const totalBytes = totalObj ? (Number(totalObj.rx) || 0) + (Number(totalObj.tx) || 0) : todayBytes;
  const rxRate = rateObj ? Number(rateObj.rx || 0) : 0;
  const txRate = rateObj ? Number(rateObj.tx || 0) : 0;

  const handleCopyMac = async () => {
    if (!client?.mac) return;
    const ok = await copyText(client.mac);
    pushToast(ok ? `已复制 MAC：${client.mac}` : '复制失败', ok ? 'ok' : 'error');
  };

  const handleSaveDevice = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!client || deviceSave.isPending) return;
    deviceSave.mutate({
      mac: client.mac,
      name: customName.trim(),
      icon: iconVal,
      access: accessVal
    });
  };

  const handleSaveStaticIp = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!client || staticIpSave.isPending) return;
    const ipTrim = staticIpVal.trim();
    if (!isValidIpv4(ipTrim)) {
      setIpError('请输入有效的 IPv4 地址（如 192.168.1.100）');
      pushToast('请输入有效的 IPv4 地址', 'error');
      return;
    }
    setIpError('');
    staticIpSave.mutate({
      mac: client.mac,
      action: 'save',
      ip: ipTrim,
      name: staticHostVal.trim()
    });
  };

  const handleDeleteStaticIp = () => {
    if (!client || staticIpSave.isPending) return;
    staticIpSave.mutate({ mac: client.mac, action: 'delete' });
  };

  return (
    <ModalDialog
      open={!!client}
      onOpenChange={(open) => {
        if (!open) closeDrawer();
      }}
      variant="drawer"
      title={client?.name || client?.mac || '终端详情'}
      subtitle={
        client ? (
          <button
            type="button"
            onClick={handleCopyMac}
            title="点击复制 MAC 地址"
            className="font-mono text-[12px] text-[var(--nd-muted)] transition-colors hover:text-[var(--nd-ink)] cursor-pointer"
          >
            {client.mac}
            {client.ip ? ` · ${client.ip}` : ''}
          </button>
        ) : null
      }
      closeLabel="关闭终端详情"
      footer={
        client ? (
          <Button
            variant="primary"
            className="w-full"
            onClick={() => {
              const target = client.ip || client.mac;
              closeDrawer();
              setActiveTab('connections', { ip: target });
            }}
          >
            查看该设备连接{client.conns != null ? ` (${client.conns})` : ''}
          </Button>
        ) : null
      }
    >
      {client ? (
        <div className="flex flex-col gap-5">
          {/* 1. Live Rate & Traffic Summary */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1 rounded-[11px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-3">
              <span className="text-[11.5px] text-[var(--nd-muted)]">实时下载 / 上传</span>
              <strong className="font-mono text-[13px] font-semibold">
                <span className="text-[var(--nd-down)]">↓ {formatRate(rxRate)}</span>
                <span className="mx-1 text-[var(--nd-muted)]">/</span>
                <span className="text-[var(--nd-up)]">↑ {formatRate(txRate)}</span>
              </strong>
            </div>
            <div className="flex flex-col gap-1 rounded-[11px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-3">
              <span className="text-[11.5px] text-[var(--nd-muted)]">
                今日 / {acc.period || '近 7 天'}
              </span>
              <strong className="font-mono text-[13px] font-semibold text-[var(--nd-ink)]">
                {formatBytes(todayBytes)} / {formatBytes(totalBytes)}
              </strong>
            </div>
          </div>

          {/* 2. 7-Day Traffic Bar Chart */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h4 className="text-[13.5px] font-semibold text-[var(--nd-ink)]">近 7 天流量趋势</h4>
              <span className="text-[11.5px] text-[var(--nd-muted)]">橙: 下载 · 蓝: 上传</span>
            </div>
            <div className="rounded-[11px] border border-[var(--nd-border)] bg-[var(--nd-surface)]/45 p-2.5">
              <Device7DayChart dates={dailyDates} series={dailySeries} />
            </div>
          </section>

          {/* 3. Wi-Fi Quality */}
          {client.wireless ? (
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h4 className="text-[13.5px] font-semibold text-[var(--nd-ink)]">无线连接质量</h4>
                {client.wireless.ssid ? (
                  <span className="text-[12px] text-[var(--nd-muted)]">{client.wireless.ssid}</span>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(() => {
                  const w = client.wireless!;
                  const sq = signalQuality(w.signal);
                  const specParts = [
                    w.mhz ? `${w.mhz} MHz` : null,
                    w.nss ? `${w.nss}×${w.nss} MIMO` : null,
                    w.band || null
                  ].filter(Boolean);

                  return (
                    <>
                      <div className="flex flex-col gap-1 rounded-[10px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-2.5">
                        <span className="text-[11px] text-[var(--nd-muted)]">信号强度</span>
                        <div className="flex items-center gap-1.5">
                          <strong className="text-[13.5px] text-[var(--nd-ink)]">
                            {w.signal != null ? `${w.signal} dBm` : '—'}
                          </strong>
                          <Badge tone={sq.tone}>{sq.label}</Badge>
                        </div>
                        <span className="text-[11px] text-[var(--nd-muted)]">
                          {w.noise != null ? `底噪 ${w.noise} dBm` : '—'}
                        </span>
                      </div>

                      <div className="flex flex-col gap-1 rounded-[10px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-2.5">
                        <span className="text-[11px] text-[var(--nd-muted)]">无线规格</span>
                        <strong className="text-[13.5px] text-[var(--nd-ink)]">
                          {w.wifi_gen || w.band || 'Wi-Fi'}
                        </strong>
                        <span className="truncate text-[11px] text-[var(--nd-muted)]">
                          {specParts.join(' · ') || '—'}
                        </span>
                      </div>

                      <div className="flex flex-col gap-1 rounded-[10px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-2.5">
                        <span className="text-[11px] text-[var(--nd-muted)]">物理协商速率</span>
                        <strong className="text-[13.5px] text-[var(--nd-ink)]">
                          {w.rx_rate != null ? `↓ ${w.rx_rate} Mbps` : '—'}
                        </strong>
                        <span className="text-[11px] text-[var(--nd-muted)]">
                          {w.tx_rate != null ? `↑ ${w.tx_rate} Mbps` : '—'}
                        </span>
                      </div>

                      <div className="flex flex-col gap-1 rounded-[10px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-2.5">
                        <span className="text-[11px] text-[var(--nd-muted)]">活跃连接</span>
                        <strong className="text-[13.5px] text-[var(--nd-ink)]">
                          {client.conns || 0} 条
                        </strong>
                        <span className="truncate text-[11px] text-[var(--nd-muted)]">
                          {client.dhcp_expires != null
                            ? `DHCP 剩余 ${formatDuration(client.dhcp_expires)}`
                            : w.connected_time != null
                              ? `已连 ${formatDuration(w.connected_time)}`
                              : '—'}
                        </span>
                      </div>
                    </>
                  );
                })()}
              </div>
            </section>
          ) : null}

          {/* 4. Network Info */}
          <section className="flex flex-col gap-2">
            <h4 className="text-[13.5px] font-semibold text-[var(--nd-ink)]">网络信息</h4>
            <div className="divide-y divide-[var(--nd-border)] rounded-[11px] border border-[var(--nd-border)] bg-[var(--nd-surface)]/45 px-3">
              <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
                <span className="text-[var(--nd-muted)]">IPv4 地址</span>
                <CopyValueButton value={client.ip} label="IPv4 地址" />
              </div>
              <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
                <span className="text-[var(--nd-muted)]">IPv6 地址</span>
                <CopyValueButton value={client.ipv6} label="IPv6 地址" />
              </div>
              <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
                <span className="text-[var(--nd-muted)]">MAC 地址</span>
                <CopyValueButton value={client.mac} label="MAC 地址" />
              </div>
              <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
                <span className="text-[var(--nd-muted)]">地址分配</span>
                <span className="font-medium text-[var(--nd-ink)]">
                  {binding.bound || client.dhcp_static ? 'DHCP 静态绑定' : 'DHCP 动态分配'}
                </span>
              </div>
            </div>
          </section>

          {/* 5. Custom Device Name / Icon / Access */}
          <section className="flex flex-col gap-2.5">
            <h4 className="text-[13.5px] font-semibold text-[var(--nd-ink)]">设备备注与图标</h4>
            <form onSubmit={handleSaveDevice} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="nd-dev-name" className="text-[12px] font-medium text-[var(--nd-ink-2)]">
                  自定义设备名
                </label>
                <Input
                  id="nd-dev-name"
                  maxLength={48}
                  placeholder={client.hostname || client.mac}
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-[var(--nd-ink-2)]">设备图标</span>
                  <SimpleSelect
                    value={iconVal}
                    onValueChange={setIconVal}
                    options={ICON_OPTIONS}
                    ariaLabel="设备图标"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-[var(--nd-ink-2)]">接入方式覆盖</span>
                  <SimpleSelect
                    value={accessVal}
                    onValueChange={setAccessVal}
                    options={ACCESS_OPTIONS}
                    ariaLabel="接入方式覆盖"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="submit" variant="primary" size="sm" disabled={deviceSave.isPending}>
                  {deviceSave.isPending ? '保存中…' : '保存备注'}
                </Button>
              </div>
            </form>
          </section>

          {/* 6. In-place DHCP Static IP Allocation */}
          <section className="flex flex-col gap-2.5 border-t border-[var(--nd-border)] pt-4">
            <div className="flex items-center justify-between">
              <h4 className="text-[13.5px] font-semibold text-[var(--nd-ink)]">静态 IP 分配</h4>
              <Badge tone={binding.bound ? 'ok' : 'muted'}>
                {binding.bound ? '已绑定' : '动态租约'}
              </Badge>
            </div>

            <form onSubmit={handleSaveStaticIp} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="nd-sip-ip" className="text-[12px] font-medium text-[var(--nd-ink-2)]">
                  静态 IPv4 地址
                </label>
                <span id="nd-sip-hint" className="text-[11.5px] text-[var(--nd-muted)]">
                  {staticInfo?.lan_subnet
                    ? `所属网段：${staticInfo.lan_subnet}`
                    : '分配后需设备重连或续约生效'}
                </span>
                <Input
                  id="nd-sip-ip"
                  required
                  aria-describedby="nd-sip-hint"
                  placeholder="例如 192.168.1.100"
                  value={staticIpVal}
                  onChange={(e) => {
                    setStaticIpVal(e.target.value);
                    if (ipError) setIpError('');
                  }}
                />
                {ipError ? <span className="text-[11.5px] text-[var(--nd-danger)]">{ipError}</span> : null}
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="nd-sip-host" className="text-[12px] font-medium text-[var(--nd-ink-2)]">
                  DHCP 主机名（可选）
                </label>
                <Input
                  id="nd-sip-host"
                  maxLength={48}
                  placeholder="可选，如 MacBook-Pro"
                  value={staticHostVal}
                  onChange={(e) => setStaticHostVal(e.target.value)}
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                {binding.bound ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={staticIpSave.isPending}
                    onClick={handleDeleteStaticIp}
                  >
                    取消静态绑定
                  </Button>
                ) : null}
                <Button type="submit" variant="primary" size="sm" disabled={staticIpSave.isPending}>
                  {staticIpSave.isPending ? '保存中…' : '保存并生效'}
                </Button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </ModalDialog>
  );
}
