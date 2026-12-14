import type { AccountingData, ClientRecord } from '@/types/api';

export type BandKey = 'wired' | 'wifi' | '2.4g' | '5g' | '6g';
export type ClientBandFilter = 'all' | 'wired' | '5g' | '2.4g' | '6g';
export type ClientSortKey = 'rate' | 'traffic' | 'conns' | 'name' | 'ip';
export type ClientTrafficMode = 'today' | 'period';

export interface EnrichedClient extends ClientRecord {
  _bandKey: BandKey;
  _rxRate: number;
  _txRate: number;
  _totalRate: number;
  _history: [number, number][];
  _todayBytes: number;
  _periodBytes: number;
}

export const DEFAULT_VISIBLE_LIMIT = 8;

export function classifyBand(client: ClientRecord | null | undefined): BandKey {
  if (!client) return 'wired';
  if (client.custom_access) {
    const ca = String(client.custom_access).toLowerCase();
    if (ca === 'wired') return 'wired';
    if (ca === '2.4g' || ca === '5g' || ca === '6g') return ca;
    if (ca === 'wifi') return 'wifi';
  }
  const w = client.wireless;
  if (w?.band) {
    const b = String(w.band).toLowerCase();
    if (b.includes('6')) return '6g';
    if (b.includes('5')) return '5g';
    if (b.includes('2.4')) return '2.4g';
    return 'wifi';
  }
  const acc = String(client.access || '').toLowerCase();
  if (acc.includes('6 ghz') || acc.includes('6g')) return '6g';
  if (acc.includes('5 ghz') || acc.includes('5g')) return '5g';
  if (acc.includes('2.4')) return '2.4g';
  if (acc.includes('wi-fi') || acc.includes('wifi')) return 'wifi';
  return 'wired';
}

export function ipSortKey(ip: string | null | undefined): number {
  if (typeof ip !== 'string') return 4294967295;
  const m = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return 4294967294;
  return (Number(m[1]) * 16777216 + Number(m[2]) * 65536 + Number(m[3]) * 256 + Number(m[4])) >>> 0;
}

export function enrichClients(
  list: ClientRecord[] | undefined,
  accounting?: AccountingData | null
): EnrichedClient[] {
  const rates = accounting?.rates || {};
  const today = accounting?.today || {};
  const totals = accounting?.totals || {};

  return (list || []).map((c) => {
    const mac = String(c.mac || '').toLowerCase();
    const r = rates[mac] || null;
    const td = today[mac] || null;
    const tt = totals[mac] || null;
    const rxRate = r && Number.isFinite(r.rx) ? Number(r.rx) : 0;
    const txRate = r && Number.isFinite(r.tx) ? Number(r.tx) : 0;
    const todayBytes = td ? (Number(td.rx) || 0) + (Number(td.tx) || 0) : 0;
    const periodBytes = tt ? (Number(tt.rx) || 0) + (Number(tt.tx) || 0) : todayBytes;

    return {
      ...c,
      _bandKey: classifyBand(c),
      _rxRate: rxRate,
      _txRate: txRate,
      _totalRate: rxRate + txRate,
      _history: r && Array.isArray(r.h) ? r.h : [],
      _todayBytes: todayBytes,
      _periodBytes: periodBytes
    };
  });
}

export function filterAndSortClients(
  list: EnrichedClient[],
  opts: {
    query?: string;
    band?: ClientBandFilter;
    sortBy?: ClientSortKey;
    trafficMode?: ClientTrafficMode;
    isOffline?: boolean;
  } = {}
): EnrichedClient[] {
  const query = String(opts.query || '').trim().toLowerCase();
  const band = opts.band || 'all';
  const sortBy = opts.sortBy || 'rate';
  const trafficMode = opts.trafficMode || 'today';
  const isOffline = !!opts.isOffline;

  const filtered = (list || []).filter((c) => {
    if (band !== 'all') {
      if (band === 'wired' && c._bandKey !== 'wired') return false;
      if (band === '2.4g' && c._bandKey !== '2.4g') return false;
      if (band === '5g' && c._bandKey !== '5g') return false;
      if (band === '6g' && c._bandKey !== '6g') return false;
    }
    if (query) {
      const hay = [c.name, c.hostname, c.ip, c.ipv6, c.mac, c.wireless?.ssid, c.access]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const getTraffic = (c: EnrichedClient) => (trafficMode === 'period' ? c._periodBytes : c._todayBytes);

  return filtered.sort((a, b) => {
    if (sortBy === 'rate' && !isOffline) {
      if (b._totalRate !== a._totalRate) return b._totalRate - a._totalRate;
      const td = getTraffic(b) - getTraffic(a);
      if (td !== 0) return td;
    } else if (sortBy === 'traffic') {
      const tr = getTraffic(b) - getTraffic(a);
      if (tr !== 0) return tr;
    } else if (sortBy === 'ip') {
      const ipd = ipSortKey(a.ip) - ipSortKey(b.ip);
      if (ipd !== 0) return ipd;
    } else if (sortBy === 'conns') {
      const cd = (b.conns || 0) - (a.conns || 0);
      if (cd !== 0) return cd;
    } else if (isOffline && sortBy === 'rate') {
      const ld = (b.last_seen || 0) - (a.last_seen || 0);
      if (ld !== 0) return ld;
    }
    return String(a.name || a.mac || '').localeCompare(String(b.name || b.mac || ''));
  });
}

export function formatAccessShort(client: EnrichedClient): { icon: 'wifi' | 'wired'; text: string } {
  const band = client._bandKey;
  if (band === '6g') return { icon: 'wifi', text: '6 GHz' };
  if (band === '5g') return { icon: 'wifi', text: '5 GHz' };
  if (band === '2.4g') return { icon: 'wifi', text: '2.4 GHz' };
  if (band === 'wifi') return { icon: 'wifi', text: 'Wi-Fi' };
  return { icon: 'wired', text: '有线' };
}
