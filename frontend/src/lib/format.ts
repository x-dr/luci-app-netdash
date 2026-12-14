import type { ClientRecord, HistorySample, RawHistorySample, SnapshotResponse, WanInfo } from '@/types/api';

export const DEFAULT_OVERSEAS_URL = 'https://ip.xxd.workers.dev/';
export const OVERSEAS_TIMEOUT_MS = 6000;

export type DeviceIconKey =
  | 'devices'
  | 'laptop'
  | 'phone'
  | 'tablet'
  | 'server'
  | 'tv'
  | 'iot'
  | 'router';

const KNOWN_DEVICE_ICONS = new Set<string>([
  'devices',
  'laptop',
  'phone',
  'tablet',
  'server',
  'tv',
  'iot',
  'router'
]);

export function isValidSnapshot(snap: unknown): snap is SnapshotResponse {
  if (!snap || typeof snap !== 'object' || Array.isArray(snap)) return false;
  const s = snap as Record<string, unknown>;
  return s.version != null || s.board != null || s.wan != null || s.uptime != null;
}

export function isPublicIpv4(ip: unknown): boolean {
  if (typeof ip !== 'string' || !/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip.trim())) {
    return false;
  }
  const parts = ip.trim().split('.');
  const nums: number[] = [];
  for (let i = 0; i < 4; i++) {
    if (parts[i].length > 1 && parts[i][0] === '0') return false;
    const v = Number(parts[i]);
    if (!Number.isInteger(v) || v < 0 || v > 255) return false;
    nums.push(v);
  }
  const [a, b, c] = nums;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 168) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

export function isValidIpv4(ip: string): boolean {
  return /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(
    ip.trim()
  );
}

export function isSafeHttpUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  return /^https?:\/\/[A-Za-z0-9._:/?&=+%~-]+$/.test(url.trim());
}

export function rateParts(bytesPerSec: number | null | undefined): { num: string; unit: string } {
  if (bytesPerSec == null || !Number.isFinite(bytesPerSec) || bytesPerSec < 0) {
    return { num: '—', unit: '' };
  }
  const bits = bytesPerSec * 8;
  if (bits >= 1e9) return { num: (bits / 1e9).toFixed(2), unit: 'Gbps' };
  if (bits >= 1e6) return { num: (bits / 1e6).toFixed(1), unit: 'Mbps' };
  if (bits >= 1e3) return { num: (bits / 1e3).toFixed(0), unit: 'Kbps' };
  return { num: bits.toFixed(0), unit: 'bps' };
}

export function formatRate(bytesPerSec: number | null | undefined): string {
  const p = rateParts(bytesPerSec);
  return p.unit ? `${p.num} ${p.unit}` : p.num;
}

export function formatBytes(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v < 0) return '—';
  if (v >= 1099511627776) return `${(v / 1099511627776).toFixed(2)} TB`;
  if (v >= 1073741824) return `${(v / 1073741824).toFixed(1)} GB`;
  if (v >= 1048576) return `${(v / 1048576).toFixed(1)} MB`;
  if (v >= 1024) return `${(v / 1024).toFixed(0)} KB`;
  return `${Math.round(v)} B`;
}

export function formatDuration(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return '—';
  const s = Math.floor(sec);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${mins} 分钟`;
  if (mins > 0) return `${mins} 分钟`;
  return '< 1 分钟';
}

export function formatRelativeTime(ts: number | null | undefined, nowSec?: number): string {
  if (ts == null || !Number.isFinite(ts)) return '—';
  const now = nowSec != null ? nowSec : Math.floor(Date.now() / 1000);
  const diff = Math.max(0, Math.floor(now - ts));
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  return `${Math.floor(diff / 86400)} 天前`;
}

export function formatClock(ts: number | null | undefined): string {
  if (ts == null || !Number.isFinite(ts)) return '';
  const d = new Date(ts * 1000);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatShortDate(dateStr: unknown): string {
  if (typeof dateStr !== 'string') return '';
  const m = dateStr.match(/^\d{4}-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}-${m[2]}` : dateStr;
}

export function formatSpeed(mbps: number | null | undefined): string {
  if (mbps == null || !Number.isFinite(mbps) || mbps <= 0) return '未连接';
  if (mbps >= 1000) {
    const g = mbps / 1000;
    return `${Number.isInteger(g) ? String(g) : g.toFixed(1)}G`;
  }
  return `${mbps}M`;
}

export function protoLabel(proto: string | null | undefined, bypass?: boolean): string {
  if (bypass) return '旁路由';
  const p = String(proto || '').toLowerCase();
  if (p === 'pppoe') return 'PPPoE 拨号';
  if (p === 'dhcp') return 'DHCP 自动';
  if (p === 'static') return '静态 IP';
  if (p === 'dhcpv6') return 'DHCPv6';
  if (p === 'wwan' || p === 'qmi' || p === 'mbim' || p === 'ncm' || p === 'lte') return '蜂窝网络';
  return p ? p.toUpperCase() : '未配置';
}

export interface UplinkMeta {
  role: 'wan' | 'lan';
  bypass: boolean;
  up: boolean;
  name: 'WAN' | 'LAN';
  status: string;
  rxNote: string;
  txNote: string;
  ipLabel: string;
  protoText: string;
}

export function uplinkMeta(wan?: WanInfo | null): UplinkMeta {
  const w = wan || ({} as WanInfo);
  const role: 'wan' | 'lan' = w.role === 'lan' ? 'lan' : 'wan';
  const bypass = role === 'lan' && !!w.bypass;
  const name: 'WAN' | 'LAN' = role === 'lan' ? 'LAN' : 'WAN';
  const up = !!w.up;
  return {
    role,
    bypass,
    up,
    name,
    status: up
      ? bypass
        ? '旁路由 · 已联网'
        : role === 'lan'
          ? 'LAN 已连接'
          : '网络正常'
      : role === 'lan'
        ? 'LAN 未连接'
        : 'WAN 未连接',
    rxNote: `${name} 实际接收速率`,
    txNote: `${name} 实际发送速率`,
    ipLabel: `${name} IPv4`,
    protoText: protoLabel(w.proto, bypass)
  };
}

export interface WanSummary {
  list: WanInfo[];
  total: number;
  online: number;
  offlineNames: string[];
  state: 'ok' | 'partial' | 'down';
  primary: WanInfo | null;
}

export function summarizeWans(wans?: WanInfo[] | null, fallbackWan?: WanInfo | null): WanSummary {
  const list = Array.isArray(wans) && wans.length ? wans : fallbackWan ? [fallbackWan] : [];
  let online = 0;
  const offlineNames: string[] = [];
  let primary: WanInfo | null = null;
  for (const w of list) {
    if (!w) continue;
    if (w.up) {
      online++;
      if (!primary) primary = w;
    } else {
      offlineNames.push(w.label || w.name || 'WAN');
    }
  }
  if (!primary && list.length) primary = list[0];
  const total = list.length;
  let state: 'ok' | 'partial' | 'down' = 'down';
  if (online > 0) state = total > 1 && online < total ? 'partial' : 'ok';
  return { list, total, online, offlineNames, state, primary };
}

export function pickActiveWan(
  wans?: WanInfo[] | null,
  selectedName?: string | null,
  fallbackWan?: WanInfo | null
): WanInfo | null {
  const list = Array.isArray(wans) && wans.length ? wans : fallbackWan ? [fallbackWan] : [];
  if (!list.length) return fallbackWan || null;
  if (selectedName) {
    const match = list.find((w) => w && w.name === selectedName);
    if (match) return match;
  }
  const firstUp = list.find((w) => w && w.up);
  return firstUp || list[0];
}

export function normalizeSample(pt: RawHistorySample | null | undefined): HistorySample | null {
  if (Array.isArray(pt) && pt.length >= 3) {
    const t = Number(pt[0]);
    const rx = pt[1] == null ? null : Number(pt[1]);
    const tx = pt[2] == null ? null : Number(pt[2]);
    if (!Number.isFinite(t)) return null;
    return {
      time: t,
      rx: rx != null && Number.isFinite(rx) ? rx : null,
      tx: tx != null && Number.isFinite(tx) ? tx : null
    };
  }
  if (pt && typeof pt === 'object' && !Array.isArray(pt) && Number.isFinite(Number(pt.time))) {
    const rx = pt.rx == null ? null : Number(pt.rx);
    const tx = pt.tx == null ? null : Number(pt.tx);
    return {
      time: Number(pt.time),
      rx: rx != null && Number.isFinite(rx) ? rx : null,
      tx: tx != null && Number.isFinite(tx) ? tx : null
    };
  }
  return null;
}

export function mergeHistory(
  existing: Array<RawHistorySample | HistorySample> | null | undefined,
  incoming: Array<RawHistorySample | HistorySample> | null | undefined,
  now: number,
  maxAge = 900
): HistorySample[] {
  const cutoff = now - maxAge;
  const byTime = new Map<number, HistorySample>();

  for (const item of existing || []) {
    const s = normalizeSample(item);
    if (s && s.time >= cutoff && s.time <= now + 10) byTime.set(s.time, s);
  }
  for (const item of incoming || []) {
    const s = normalizeSample(item);
    if (s && s.time >= cutoff && s.time <= now + 10) byTime.set(s.time, s);
  }

  return Array.from(byTime.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, sample]) => sample);
}

export function calcDeltaRate(
  nowVal: number,
  prevVal: number,
  dtSec: number,
  maxWindow = 35
): number | null {
  if (
    !Number.isFinite(nowVal) ||
    !Number.isFinite(prevVal) ||
    dtSec <= 0 ||
    dtSec > maxWindow ||
    nowVal < prevVal
  ) {
    return null;
  }
  return (nowVal - prevVal) / dtSec;
}

export function calcCpu(nowTicks?: number[] | null, prevTicks?: number[] | null): number | null {
  if (
    !Array.isArray(nowTicks) ||
    !Array.isArray(prevTicks) ||
    nowTicks.length < 4 ||
    prevTicks.length < 4
  ) {
    return null;
  }
  const len = Math.min(nowTicks.length, prevTicks.length, 8);
  const diffs: number[] = [];
  let total = 0;
  for (let i = 0; i < len; i++) {
    const d = nowTicks[i] - prevTicks[i];
    if (d < 0) return null;
    diffs.push(d);
    total += d;
  }
  if (total <= 0) return null;
  const idle = diffs[3] + (diffs[4] || 0);
  const pct = 100 * (1 - idle / total);
  return Math.round(Math.max(0, Math.min(100, pct)) * 10) / 10;
}

export type Tone = 'ok' | 'warn' | 'danger' | 'muted' | 'up';

export function signalMeta(dbm: number | null | undefined): {
  bars: number;
  tone: Tone;
  label: string;
} {
  if (dbm == null || !Number.isFinite(dbm)) return { bars: 0, tone: 'muted', label: '' };
  if (dbm >= -55) return { bars: 4, tone: 'ok', label: `${dbm} dBm` };
  if (dbm >= -67) return { bars: 3, tone: 'ok', label: `${dbm} dBm` };
  if (dbm >= -78) return { bars: 2, tone: 'warn', label: `${dbm} dBm` };
  return { bars: 1, tone: 'danger', label: `${dbm} dBm` };
}

export function signalQuality(dbm: number | null | undefined): { label: string; tone: Tone } {
  if (dbm == null || !Number.isFinite(dbm)) return { label: '—', tone: 'muted' };
  if (dbm >= -55) return { label: '极佳', tone: 'ok' };
  if (dbm >= -67) return { label: '良好', tone: 'ok' };
  if (dbm >= -78) return { label: '一般', tone: 'warn' };
  return { label: '较弱', tone: 'danger' };
}

export function tempTone(c: number | null | undefined): Tone {
  if (c == null || !Number.isFinite(c)) return 'muted';
  if (c >= 80) return 'danger';
  if (c >= 65) return 'warn';
  return 'ok';
}

export function tempPercent(c: number | null | undefined): number {
  if (c == null || !Number.isFinite(c)) return 0;
  return Math.max(8, Math.min(100, Math.round(((c - 20) / 75) * 100)));
}

export function guessDeviceIcon(client?: Partial<ClientRecord> | null): DeviceIconKey {
  if (client?.icon && KNOWN_DEVICE_ICONS.has(client.icon)) {
    return client.icon as DeviceIconKey;
  }
  const n = String(client?.name || client?.hostname || '').toLowerCase();
  if (/iphone|android|pixel|xiaomi|redmi|huawei|oppo|vivo|oneplus|galaxy|phone/.test(n)) {
    return 'phone';
  }
  if (/ipad|tablet|matepad|galaxy-?tab/.test(n)) {
    return 'tablet';
  }
  if (/macbook|thinkpad|laptop|notebook|surface|dell|lenovo|asus|hp-/.test(n)) {
    return 'laptop';
  }
  if (/nas|server|pve|esxi|unraid|synology|qnap|linux|ubuntu|debian|proxmox/.test(n)) {
    return 'server';
  }
  if (/tv|apple-?tv|chromecast|shield|roku|xbox|ps5|switch|mi-?box/.test(n)) {
    return 'tv';
  }
  if (/router|openwrt|ap-|mesh|ax\d{4}/.test(n)) {
    return 'router';
  }
  return 'devices';
}

export function isValidDisplayIp(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || s.length > 64) return false;
  if (/[\s\x00-\x1f\x7f]/.test(s)) return false;
  return s.includes('.') || s.includes(':');
}

export interface OverseasIpParsed {
  ip: string;
  tag: string;
  detail: string;
  org: string;
  country: string;
  colo: string;
}

export function parseOverseasResponse(data: unknown): OverseasIpParsed | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const geo = (d.geo && typeof d.geo === 'object' ? d.geo : {}) as Record<string, unknown>;
  const rawIp = d.clientIp ?? d.ip ?? geo.clientIp;
  if (!isValidDisplayIp(rawIp)) return null;

  const ip = String(rawIp).trim();
  const country = String(d.country || geo.country || '').trim();
  const region = String(d.region || geo.region || '').trim();
  const city = String(d.city || geo.city || '').trim();
  const colo = String(d.colo || geo.colo || '').trim();
  const org = String(d.asOrganization || d.org || geo.asOrganization || '').trim();
  const asn = d.asn != null ? String(d.asn).trim() : '';

  let tag = '';
  if (country && colo) tag = `${country}·${colo}`;
  else if (country && city) tag = `${country}·${city}`;
  else tag = country || colo || city || '';

  const locParts: string[] = [];
  for (const seg of [country, region, city]) {
    if (seg && !locParts.includes(seg)) locParts.push(seg);
  }

  const detailParts = [ip];
  if (locParts.length) detailParts.push(locParts.join(' / '));
  if (org) {
    detailParts.push(asn ? `${org} (AS${asn.replace(/^AS/i, '')})` : org);
  } else if (asn) {
    detailParts.push(`AS${asn.replace(/^AS/i, '')}`);
  }

  return { ip, tag, detail: detailParts.join(' · '), org, country, colo };
}

export interface OverseasFetchResult {
  ok: boolean;
  aborted?: boolean;
  ip?: string;
  tag?: string;
  detail?: string;
  org?: string;
  error?: string;
  rawError?: string;
}

export async function fetchOverseasIp(
  url: string | undefined,
  opts?: { fetchFn?: typeof fetch; signal?: AbortSignal; timeoutMs?: number }
): Promise<OverseasFetchResult> {
  const targetUrl = typeof url === 'string' && url.trim() ? url.trim() : DEFAULT_OVERSEAS_URL;
  const fetchImpl = opts?.fetchFn ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) return { ok: false, error: '浏览器不支持 fetch' };

  const timeoutMs = opts?.timeoutMs ?? OVERSEAS_TIMEOUT_MS;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const externalSignal = opts?.signal;
  let timedOut = false;

  const onExternalAbort = () => controller?.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller?.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = controller
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;

  try {
    const res = await fetchImpl(targetUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal
    });
    if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 'error'}`);
    const json = await res.json();
    const parsed = parseOverseasResponse(json);
    if (!parsed) throw new Error('invalid payload');
    return {
      ok: true,
      ip: parsed.ip,
      tag: parsed.tag,
      detail: parsed.detail,
      org: parsed.org
    };
  } catch (err) {
    if (externalSignal?.aborted) return { ok: false, aborted: true, error: 'aborted' };
    return {
      ok: false,
      error: timedOut ? '查询超时' : '不可达',
      rawError: err instanceof Error ? err.message : ''
    };
  } finally {
    if (timer) clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;inset-block-start:0;inset-inline-start:-9999px;opacity:0;';
  document.body.appendChild(ta);
  ta.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    ta.remove();
    try {
      previousFocus?.focus({ preventScroll: true });
    } catch {
      // ignore focus restoration failure
    }
  }
}

export async function copyText(text: string | null | undefined): Promise<boolean> {
  const val = String(text || '').trim();
  if (!val) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(val);
      return true;
    } catch {
      return legacyCopy(val);
    }
  }
  return legacyCopy(val);
}

export function triggerJsonDownload(filename: string, payloadObj: unknown): boolean {
  const text = JSON.stringify(payloadObj, null, 2);
  if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    return true;
  }
  return false;
}
