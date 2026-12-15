import { describe, expect, it, vi } from 'vitest';
import {
  calcCpu,
  calcDeltaRate,
  fetchOverseasIp,
  formatBytes,
  formatDuration,
  formatRate,
  formatSpeed,
  isPublicIpv4,
  isSafeHttpUrl,
  mergeHistory,
  parseOverseasResponse,
  rateParts,
  summarizeWans,
  uplinkMeta
} from '@/lib/format';
import { classifyBand, enrichClients, filterAndSortClients } from '@/lib/clients';
import { buildAreaPath, buildSmoothPath, niceMax } from '@/lib/charts';
import { calcEdgeWidth, computeFlowGraphLayout, edgeTone } from '@/lib/connections';
import { detectHostTopOffset, extractAtPropertyRules, injectShadowStyles } from '@/lib/shadow-dom';

describe('core formatting & network helpers', () => {
  it('detects public vs private/CGNAT/Fake-IP IPv4 accurately', () => {
    expect(isPublicIpv4('112.97.45.128')).toBe(true);
    expect(isPublicIpv4('1.1.1.1')).toBe(true);
    expect(isPublicIpv4('192.168.1.1')).toBe(false);
    expect(isPublicIpv4('10.0.0.1')).toBe(false);
    expect(isPublicIpv4('100.64.0.1')).toBe(false);
    expect(isPublicIpv4('198.18.0.12')).toBe(false);
    expect(isPublicIpv4('01.2.3.4')).toBe(false);
    expect(isPublicIpv4('256.1.1.1')).toBe(false);
  });

  it('formats rates, bytes, durations, and speeds', () => {
    expect(rateParts(125_000_000)).toEqual({ num: '1.00', unit: 'Gbps' });
    expect(formatRate(12_500_000)).toBe('100.0 Mbps');
    expect(formatBytes(1073741824 * 2.5)).toBe('2.5 GB');
    expect(formatDuration(90061)).toBe('1 天 1 小时');
    expect(formatSpeed(2500)).toBe('2.5G');
    expect(formatSpeed(1000)).toBe('1G');
    expect(formatSpeed(0)).toBe('未连接');
  });

  it('merges history samples, computes delta rates and CPU usage', () => {
    const merged = mergeHistory(
      [[1000, 100, 50], [1003, 200, 80]],
      [[1003, 250, 90], [1006, 300, 120]],
      1006,
      900
    );
    expect(merged).toHaveLength(3);
    expect(merged[1].rx).toBe(250);
    expect(calcDeltaRate(4000, 1000, 3)).toBe(1000);
    expect(calcDeltaRate(500, 1000, 3)).toBeNull();
    expect(calcCpu([120, 0, 30, 850], [100, 0, 20, 780])).toBe(30);
  });

  it('summarizes multi-WAN and bypass LAN uplinks', () => {
    const summary = summarizeWans([
      { name: 'wan', up: true, proto: 'pppoe' },
      { name: 'wan2', label: 'WAN2', up: false, proto: 'dhcp' }
    ]);
    expect(summary.state).toBe('partial');
    expect(summary.offlineNames).toEqual(['WAN2']);

    const bypass = uplinkMeta({ name: 'lan', role: 'lan', bypass: true, up: true, proto: 'static' });
    expect(bypass.status).toBe('旁路由 · 已联网');
    expect(bypass.protoText).toBe('旁路由');
  });

  it('parses and fetches overseas exit IP payloads cleanly', async () => {
    const parsed = parseOverseasResponse({
      clientIp: '172.64.229.104',
      country: 'SG',
      colo: 'SIN',
      city: 'Singapore',
      asOrganization: 'Cloudflare, Inc.',
      asn: '13335'
    });
    expect(parsed).toMatchObject({ ip: '172.64.229.104', tag: 'SG·SIN' });

    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ ip: '8.8.4.4', country: 'US', city: 'Los Angeles' }), {
        status: 200
      })
    ) as unknown as typeof fetch;
    const res = await fetchOverseasIp('https://ip.xxd.workers.dev/', { fetchFn: mockFetch });
    expect(res.ok).toBe(true);
    expect(res.ip).toBe('8.8.4.4');
    expect(res.tag).toBe('US·Los Angeles');
    expect(isSafeHttpUrl('https://ip.xxd.workers.dev/')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('clients, charts, flow graph & Shadow DOM CSS utilities', () => {
  it('classifies, enriches, filters, and sorts clients', () => {
    const clients = enrichClients(
      [
        { mac: 'aa:01', name: 'Phone', ip: '192.168.1.20', wireless: { band: '5 GHz' }, conns: 12 },
        { mac: 'aa:02', name: 'NAS', ip: '192.168.1.5', access: '有线', conns: 90 }
      ],
      {
        rates: { 'aa:01': { rx: 5000, tx: 1000 }, 'aa:02': { rx: 20000, tx: 5000 } },
        today: { 'aa:01': { rx: 100, tx: 50 }, 'aa:02': { rx: 500, tx: 100 } }
      }
    );
    expect(classifyBand(clients[0])).toBe('5g');
    expect(classifyBand(clients[1])).toBe('wired');

    const byRate = filterAndSortClients(clients, { sortBy: 'rate' });
    expect(byRate[0].mac).toBe('aa:02');

    const only5g = filterAndSortClients(clients, { band: '5g' });
    expect(only5g).toHaveLength(1);
    expect(only5g[0].name).toBe('Phone');
  });

  it('computes nice chart bounds and SVG paths', () => {
    expect(niceMax(1350, 1000)).toBe(2000);
    const pts = [
      { x: 0, y: 100 },
      { x: 50, y: 40 },
      { x: 100, y: 80 }
    ];
    const line = buildSmoothPath(pts, 0, 120);
    expect(line.startsWith('M 0.0 100.0 C')).toBe(true);
    const area = buildAreaPath(line, pts, 120);
    expect(area.endsWith('Z')).toBe(true);
  });

  it('computes flow graph layout with focus dimming and edge width', () => {
    expect(edgeTone({ direction: 'down', state: 'established' })).toBe('down');
    expect(calcEdgeWidth({ bps: 1000, bytes: 0, count: 1 }, 1000, 'rate')).toBe(7);

    const layout = computeFlowGraphLayout(
      {
        meta: { weight: 'rate' },
        left: [
          { id: 'l1', name: 'Laptop', ip: '192.168.1.10', count: 10, bps: 50000, rx_bps: 45000, tx_bps: 5000 },
          { id: 'l2', name: 'TV', ip: '192.168.1.11', count: 4, bps: 2000, rx_bps: 2000, tx_bps: 0 }
        ],
        right: [
          { id: 'r1', label: '198.18.0.2', ip: '198.18.0.2', fake_ip: true, count: 10, devices: 1, bps: 50000, rx_bps: 45000, tx_bps: 5000 }
        ],
        links: [
          { id: 'e1', source: 'l1', target: 'r1', count: 10, bytes: 1e6, bps: 50000, rx_bps: 45000, tx_bps: 5000, direction: 'down', state: 'established' }
        ]
      },
      'l1'
    );
    expect(layout).not.toBeNull();
    expect(layout!.leftNodes.find((n) => n.node.id === 'l1')?.active).toBe(true);
    expect(layout!.leftNodes.find((n) => n.node.id === 'l2')?.dimmed).toBe(true);
    expect(layout!.rightNodes[0].barTone).toBe('fakeip');
    expect(layout!.pills).toHaveLength(1);
  });

  it('extracts Tailwind v4 @property rules cleanly and injects them into document.head', () => {
    const css = `@property --tw-shadow { syntax: "*"; inherits: false; initial-value: 0 0 #0000; } :root { --nd-ink: #111; } .a { color: red; } @property --tw-ring { syntax: "*"; inherits: false; }`;
    const { propertiesCss, shadowCss } = extractAtPropertyRules(css);
    expect(propertiesCss).toContain('@property --tw-shadow');
    expect(propertiesCss).toContain('@property --tw-ring');
    expect(shadowCss).not.toContain('@property');
    expect(shadowCss).toContain('.a { color: red; }');

    const host = document.createElement('div');
    const sr = host.attachShadow({ mode: 'open' });
    injectShadowStyles(sr, css);
    const hostStyle = document.getElementById('netdash-tw-properties');
    expect(hostStyle?.textContent).toContain('@property --tw-shadow');
    hostStyle?.remove();
  });

  it('detects fixed host top navbar offset while ignoring narrow sidebars and shadow host descendants', () => {
    const host = document.createElement('div');
    const nav = document.createElement('header');
    nav.style.position = 'fixed';
    nav.getBoundingClientRect = () =>
      ({ top: 0, bottom: 44, left: 0, right: 1280, width: 1280, height: 44 }) as DOMRect;

    const sidebar = document.createElement('nav');
    sidebar.style.position = 'fixed';
    sidebar.getBoundingClientRect = () =>
      ({ top: 0, bottom: 900, left: 0, right: 220, width: 220, height: 900 }) as DOMRect;

    document.body.append(nav, sidebar, host);
    expect(detectHostTopOffset(host)).toBe(44);
    nav.remove();
    sidebar.remove();
    host.remove();
  });
});
