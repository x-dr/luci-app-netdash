import type {
  ConnectionsQueryParams,
  ConnectionsResponse,
  NetdashApi,
  SnapshotResponse
} from '@/types/api';

export function createMockApi(): NetdashApi {
  let tick = 0;
  const baseTime = Math.floor(Date.now() / 1000);
  const wanSamples: Array<[number, number, number]> = Array.from({ length: 45 }, (_, idx) => {
    const t = baseTime - (44 - idx) * 20;
    const rx = Math.round((14 + Math.sin(idx / 3.5) * 9 + (idx % 5) * 1.8) * 125000);
    const tx = Math.round((3.2 + Math.cos(idx / 4) * 1.8 + (idx % 3) * 0.6) * 125000);
    return [t, Math.max(80000, rx), Math.max(40000, tx)];
  });

  const makeSnapshot = (includeHistory: boolean): SnapshotResponse => {
    tick++;
    const now = Math.floor(Date.now() / 1000);
    const rx = Math.round((18.6 + Math.sin(tick / 2) * 6.4) * 125000);
    const tx = Math.round((4.1 + Math.cos(tick / 2.3) * 1.4) * 125000);
    if (tick > 1) {
      wanSamples.push([now, rx, tx]);
      if (wanSamples.length > 60) wanSamples.shift();
    }

    const dates = ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'];

    return {
      version: '1.1.1',
      time: now,
      uptime: 432600 + tick * 3,
      board: { model: 'Qihoo 360V6', release: 'LibWrt 25.12-nss' },
      wan: {
        name: 'wan',
        label: 'WAN',
        role: 'wan',
        bypass: false,
        up: true,
        device: 'pppoe-wan',
        proto: 'pppoe',
        ip: '100.64.28.114',
        gateway: '100.64.0.1',
        gateway_latency_ms: 8 + (tick % 4),
        dns: ['223.5.5.5', '119.29.29.29'],
        ipv6_addr: '240e:3b4:1a20::1',
        ipv6_prefix: '240e:3b4:1a20::/56',
        public_ip: {
          ip: '112.97.54.218',
          location: '广东深圳 · 联通',
          detail: '中国 广东 深圳 联通',
          source: 'bilibili',
          method: 'probe'
        }
      },
      wans: [
        {
          name: 'wan',
          label: 'WAN',
          role: 'wan',
          bypass: false,
          up: true,
          device: 'pppoe-wan',
          proto: 'pppoe',
          ip: '100.64.28.114',
          gateway: '100.64.0.1',
          gateway_latency_ms: 8 + (tick % 4),
          dns: ['223.5.5.5', '119.29.29.29'],
          ipv6_addr: '240e:3b4:1a20::1',
          ipv6_prefix: '240e:3b4:1a20::/56',
          public_ip: {
            ip: '112.97.54.218',
            location: '广东深圳 · 联通',
            detail: '中国 广东 深圳 联通',
            source: 'bilibili',
            method: 'probe'
          }
        }
      ],
      public_ip: {
        ip: '112.97.54.218',
        location: '广东深圳 · 联通',
        detail: '中国 广东 深圳 联通',
        source: 'bilibili',
        method: 'probe'
      },
      public_ip_running: false,
      latest_rate: { rx, tx },
      connections: { count: 428 + (tick % 19), max: 65536 },
      traffic_stats: {
        dates,
        current_hour: 12,
        hourly: Array.from({ length: 24 }, (_, h) =>
          h <= 12 ? [Math.round((120 + (h % 5) * 90) * 1048576), Math.round((35 + (h % 3) * 20) * 1048576)] : [0, 0]
        ),
        daily: [
          [18.4e9, 3.2e9],
          [24.1e9, 4.1e9],
          [15.8e9, 2.7e9],
          [32.6e9, 5.4e9],
          [21.9e9, 3.9e9],
          [28.5e9, 4.8e9],
          [11.2e9, 2.1e9]
        ]
      },
      clients: [
        {
          mac: 'a4:83:e7:11:22:33',
          name: 'MacBook-Pro',
          hostname: 'MacBook-Pro',
          ip: '192.168.1.102',
          ipv6: '240e:3b4:1a20::102',
          online: true,
          access: 'Wi-Fi · 5 GHz',
          signal: -51,
          dhcp_static: true,
          dhcp_expires: 38200,
          conns: 118,
          wireless: {
            ssid: 'HomeNet-5G',
            band: '5 GHz',
            wifi_gen: 'Wi-Fi 6',
            signal: -51,
            noise: -95,
            mhz: 160,
            nss: 2,
            rx_rate: 2402,
            tx_rate: 2161,
            connected_time: 18400
          }
        },
        {
          mac: 'dc:a6:32:44:55:66',
          name: 'Synology-NAS',
          hostname: 'Synology-NAS',
          icon: 'server',
          ip: '192.168.1.10',
          online: true,
          access: '有线',
          dhcp_static: true,
          conns: 142
        },
        {
          mac: 'f0:98:9d:77:88:99',
          name: 'iPhone-16-Pro',
          hostname: 'iPhone-16-Pro',
          ip: '192.168.1.115',
          online: true,
          access: 'Wi-Fi · 5 GHz',
          signal: -61,
          dhcp_static: false,
          conns: 64,
          wireless: {
            ssid: 'HomeNet-5G',
            band: '5 GHz',
            wifi_gen: 'Wi-Fi 6',
            signal: -61,
            noise: -94,
            mhz: 80,
            nss: 2,
            rx_rate: 1201,
            tx_rate: 1080,
            connected_time: 7200
          }
        },
        {
          mac: '58:cb:52:aa:bb:cc',
          name: 'Apple-TV-4K',
          hostname: 'Apple-TV-4K',
          icon: 'tv',
          ip: '192.168.1.130',
          online: true,
          access: '有线',
          dhcp_static: true,
          conns: 28
        },
        {
          mac: '7c:49:eb:dd:ee:01',
          name: 'Xiaomi-AirPurifier',
          hostname: 'zhimi-airpurifier',
          icon: 'iot',
          ip: '192.168.1.188',
          online: true,
          access: 'Wi-Fi · 2.4 GHz',
          signal: -72,
          dhcp_static: false,
          conns: 6,
          wireless: {
            ssid: 'HomeNet-2.4G',
            band: '2.4 GHz',
            wifi_gen: 'Wi-Fi 4',
            signal: -72,
            noise: -92,
            mhz: 20,
            nss: 1,
            rx_rate: 72,
            tx_rate: 65,
            connected_time: 95200
          }
        }
      ],
      offline_clients: [
        {
          mac: '3c:22:fb:99:11:00',
          name: 'iPad-Air',
          hostname: 'iPad-Air',
          icon: 'tablet',
          ip: '192.168.1.142',
          online: false,
          last_seen: now - 5400,
          access: 'Wi-Fi · 5 GHz',
          dhcp_static: false,
          conns: 0
        }
      ],
      accounting: {
        available: true,
        source: 'conntrack',
        period: '近 7 天',
        rates: {
          'a4:83:e7:11:22:33': {
            rx: 1450000,
            tx: 320000,
            h: [[900000, 120000], [1200000, 210000], [1600000, 380000], [1350000, 290000], [1450000, 320000]]
          },
          'dc:a6:32:44:55:66': {
            rx: 680000,
            tx: 410000,
            h: [[400000, 350000], [520000, 420000], [740000, 390000], [650000, 410000], [680000, 410000]]
          },
          'f0:98:9d:77:88:99': {
            rx: 280000,
            tx: 45000,
            h: [[120000, 20000], [450000, 60000], [310000, 48000], [220000, 38000], [280000, 45000]]
          },
          '58:cb:52:aa:bb:cc': {
            rx: 920000,
            tx: 18000,
            h: [[820000, 14000], [950000, 20000], [910000, 16000], [880000, 17000], [920000, 18000]]
          },
          '7c:49:eb:dd:ee:01': { rx: 1200, tx: 900, h: [[800, 600], [1100, 800], [1200, 900]] }
        },
        today: {
          'a4:83:e7:11:22:33': { rx: 4.2e9, tx: 820e6 },
          'dc:a6:32:44:55:66': { rx: 3.1e9, tx: 1.4e9 },
          'f0:98:9d:77:88:99': { rx: 1.6e9, tx: 220e6 },
          '58:cb:52:aa:bb:cc': { rx: 2.8e9, tx: 64e6 },
          '7c:49:eb:dd:ee:01': { rx: 18e6, tx: 12e6 },
          '3c:22:fb:99:11:00': { rx: 340e6, tx: 42e6 }
        },
        totals: {
          'a4:83:e7:11:22:33': { rx: 48.2e9, tx: 9.1e9 },
          'dc:a6:32:44:55:66': { rx: 62.4e9, tx: 28.5e9 },
          'f0:98:9d:77:88:99': { rx: 18.6e9, tx: 2.3e9 },
          '58:cb:52:aa:bb:cc': { rx: 34.1e9, tx: 620e6 },
          '7c:49:eb:dd:ee:01': { rx: 140e6, tx: 92e6 },
          '3c:22:fb:99:11:00': { rx: 6.4e9, tx: 520e6 }
        },
        daily: {
          dates,
          by_mac: {
            'a4:83:e7:11:22:33': [
              [6.2e9, 1.1e9],
              [8.4e9, 1.5e9],
              [5.1e9, 0.9e9],
              [9.8e9, 1.8e9],
              [7.4e9, 1.4e9],
              [7.1e9, 1.6e9],
              [4.2e9, 0.82e9]
            ]
          }
        }
      },
      cpu_cores: 4,
      cpu_freq_mhz: 1510,
      cpu_percent: 8 + (tick % 6),
      memory: {
        total: 393320000,
        available: 143350000
      },
      storage: {
        total: 42991616,
        avail: 36490444,
        used: 6501172
      },
      temperatures: {
        cpu: 63.1,
        wifi: 62.5
      },
      features: {
        offload: { enabled: true, mode: 'nss', label: 'NSS 硬件加速' },
        congestion: { enabled: false, algo: 'cubic', label: 'CUBIC 算法' },
        fullcone: { enabled: true, label: 'FullCone NAT' }
      },
      radios: [
        { device: 'radio0', ssid: 'HomeNet-5G', band: '5 GHz', channel: 36, htmode: 'HE160', encryption: 'WPA3', clients: 2 },
        { device: 'radio1', ssid: 'HomeNet-2.4G', band: '2.4 GHz', channel: 6, htmode: 'HE40', encryption: 'WPA2/WPA3', clients: 1 }
      ],
      ports: [
        { name: 'wan', label: 'WAN', role: 'wan', up: true, speed: 1000, duplex: 'full' },
        { name: 'lan1', label: 'LAN 1', role: 'lan', up: true, speed: 1000, duplex: 'full' },
        { name: 'lan2', label: 'LAN 2', role: 'lan', up: true, speed: 1000, duplex: 'full' },
        { name: 'lan3', label: 'LAN 3', role: 'lan', up: false, speed: null, duplex: null }
      ],
      usb_ports: [],
      settings: {
        brand_title: '',
        wan: 'auto',
        interval: 3,
        history_minutes: 15,
        temp_layout: 'grid',
        domestic_ip_auto: true,
        overseas_ip_enabled: true,
        overseas_ip_url: 'https://ip.xxd.workers.dev/',
        interfaces: [
          { name: 'wan', up: true, proto: 'pppoe', device: 'pppoe-wan' },
          { name: 'lan', up: true, proto: 'static', device: 'br-lan' }
        ]
      },
      history: includeHistory ? { interval: 20, wan: wanSamples } : undefined
    };
  };

  const makeConnections = (opts: ConnectionsQueryParams): ConnectionsResponse => {
    const items = Array.from({ length: 120 }, (_, i) => {
      const isFake = i % 3 === 0;
      const isTcp = i % 4 !== 1;
      const srcs = [
        { dev: 'MacBook-Pro', ip: '192.168.1.102' },
        { dev: 'Synology-NAS', ip: '192.168.1.10' },
        { dev: 'iPhone-16-Pro', ip: '192.168.1.115' },
        { dev: 'Apple-TV-4K', ip: '192.168.1.130' }
      ];
      const s = srcs[i % srcs.length];
      return {
        proto: isTcp ? 'tcp' : 'udp',
        state: isTcp ? (i % 11 === 0 ? 'TIME_WAIT' : 'ESTABLISHED') : 'ASSURED',
        state_group: isTcp ? (i % 11 === 0 ? 'closing' : 'established') : 'established',
        device: s.dev,
        src: s.ip,
        sport: 42000 + i * 7,
        dst: isFake ? `198.18.0.${(i % 40) + 1}` : `104.18.${(i % 20) + 1}.${(i % 200) + 10}`,
        dport: i % 5 === 0 ? 53 : 443,
        service: i % 5 === 0 ? 'DNS' : isTcp ? 'HTTPS' : 'QUIC',
        bps: i < 12 ? (12 - i) * 145000 : i * 240,
        bytes: (120 - i) * 1850000,
        fake_ip: isFake,
        offload: i % 2 === 0
      };
    }).filter((it) => {
      if (opts.proto && it.proto !== opts.proto) return false;
      if (opts.state && it.state_group !== opts.state) return false;
      if (opts.ip && it.src !== opts.ip && it.device !== opts.ip) return false;
      if (opts.q) {
        const hay = `${it.device} ${it.src} ${it.dst}:${it.dport} ${it.service} ${it.fake_ip ? 'fake-ip' : ''}`.toLowerCase();
        if (!hay.includes(opts.q.toLowerCase())) return false;
      }
      return true;
    });

    return {
      total: 428,
      max: 65536,
      matched: items.length,
      tcp: 312,
      tcp_established: 284,
      tcp_closing: 22,
      udp: 108,
      udp_assured: 96,
      other: 8,
      fake_ip_count: 134,
      devices: [
        { id: 'd1', mac: 'dc:a6:32:44:55:66', ip: '192.168.1.10', name: 'Synology-NAS', count: 142 },
        { id: 'd2', mac: 'a4:83:e7:11:22:33', ip: '192.168.1.102', name: 'MacBook-Pro', count: 118 },
        { id: 'd3', mac: 'f0:98:9d:77:88:99', ip: '192.168.1.115', name: 'iPhone-16-Pro', count: 64 },
        { id: 'd4', mac: '58:cb:52:aa:bb:cc', ip: '192.168.1.130', name: 'Apple-TV-4K', count: 28 }
      ],
      items,
      graph: {
        meta: { weight: opts.weight || 'rate', hidden_targets: 14 },
        left: [
          { id: 'l1', name: 'MacBook-Pro', ip: '192.168.1.102', mac: 'a4:83:e7:11:22:33', count: 118, bps: 1770000, rx_bps: 1450000, tx_bps: 320000 },
          { id: 'l2', name: 'Synology-NAS', ip: '192.168.1.10', mac: 'dc:a6:32:44:55:66', count: 142, bps: 1090000, rx_bps: 680000, tx_bps: 410000 },
          { id: 'l3', name: 'Apple-TV-4K', ip: '192.168.1.130', mac: '58:cb:52:aa:bb:cc', count: 28, bps: 938000, rx_bps: 920000, tx_bps: 18000 },
          { id: 'l4', name: 'iPhone-16-Pro', ip: '192.168.1.115', mac: 'f0:98:9d:77:88:99', count: 64, bps: 325000, rx_bps: 280000, tx_bps: 45000 }
        ],
        right: [
          { id: 'r1', label: '198.18.0.12', ip: '198.18.0.12', fake_ip: true, count: 64, devices: 3, bps: 1450000, rx_bps: 1320000, tx_bps: 130000, services: [{ label: 'HTTPS' }] },
          { id: 'r2', label: '104.18.2.44', ip: '104.18.2.44', fake_ip: false, count: 52, devices: 2, bps: 920000, rx_bps: 900000, tx_bps: 20000, services: [{ label: 'QUIC' }] },
          { id: 'r3', label: '183.2.172.185', ip: '183.2.172.185', fake_ip: false, count: 48, devices: 2, bps: 680000, rx_bps: 270000, tx_bps: 410000, services: [{ label: 'HTTPS' }] },
          { id: 'r4', label: '198.18.0.29', ip: '198.18.0.29', fake_ip: true, count: 31, devices: 2, bps: 280000, rx_bps: 240000, tx_bps: 40000, services: [{ label: 'HTTPS' }] }
        ],
        links: [
          { id: 'e1', source: 'l1', target: 'r1', count: 46, bytes: 1.4e9, bps: 1450000, rx_bps: 1320000, tx_bps: 130000, direction: 'down', state: 'established' },
          { id: 'e2', source: 'l3', target: 'r2', count: 22, bytes: 2.2e9, bps: 920000, rx_bps: 900000, tx_bps: 20000, direction: 'down', state: 'established' },
          { id: 'e3', source: 'l2', target: 'r3', count: 38, bytes: 1.1e9, bps: 680000, rx_bps: 270000, tx_bps: 410000, direction: 'up', state: 'established' },
          { id: 'e4', source: 'l4', target: 'r4', count: 18, bytes: 320e6, bps: 280000, rx_bps: 240000, tx_bps: 40000, direction: 'down', state: 'established' },
          { id: 'e5', source: 'l1', target: 'r3', count: 10, bytes: 120e6, bps: 0, rx_bps: 0, tx_bps: 0, direction: 'idle', state: 'established' }
        ]
      }
    };
  };

  return {
    initialSnapshot: makeSnapshot(true),
    snapshot: async (includeHistory) => makeSnapshot(includeHistory),
    publicIpRefresh: async () => ({ ok: true }),
    connections: async (opts) => makeConnections(opts),
    deviceSave: async () => ({ ok: true }),
    staticIpGet: async () => ({
      ok: true,
      lan_subnet: '192.168.1.0/24',
      suggested_ip: '192.168.1.102',
      binding: { bound: true, ip: '192.168.1.102', name: 'MacBook-Pro' }
    }),
    staticIpSave: async () => ({ ok: true }),
    settingsSave: async () => ({ ok: true }),
    configExport: async () => ({ ok: true, backup: { version: '1.1.1', main: { wan: 'auto' }, devices: [] } }),
    configImport: async () => ({ ok: true, devices_imported: 2 }),
    reboot: async () => true,
    urls: {
      wireless: '#wireless',
      network: '#network',
      dhcp: '#dhcp',
      firewall: '#firewall'
    },
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          clientIp: '104.28.204.77',
          country: 'SG',
          colo: 'SIN',
          asOrganization: 'Cloudflare Warp',
          asn: 13335
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
  };
}
