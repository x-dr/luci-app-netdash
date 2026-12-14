'use strict';

import { __set_mock_uci, cursor } from 'uci';
import {
	pick_cpu_temperature,
	pick_wifi_temperatures,
	detect_features
} from '../../root/usr/share/netdash/hardware.uc';
import { adaptive_conntrack_interval } from '../../root/usr/share/netdash/accounting.uc';
import { VERSION, build_snapshot } from '../../root/usr/share/netdash/snapshot.uc';

function assert(cond, msg) {
	if (!cond) {
		print('ASSERTION FAILED: ' + msg + '\n');
		exit(1);
	}
}

function assert_eq(actual, expected, msg) {
	if (actual !== expected) {
		print('ASSERTION FAILED: ' + msg + ' (got=' + sprintf('%J', actual) + ', expected=' + sprintf('%J', expected) + ')\n');
		exit(1);
	}
}

assert_eq(VERSION, '1.1.1', 'release version matches 1.1.1');

// 1. 360V6 (IPQ60xx Linux 6.12 NSS + WCSS thermal zones)
let ipq_zones = [
	{ type: 'nss-top-thermal', temp: 52400 },
	{ type: 'cluster-thermal', temp: 54200 },
	{ type: 'wcss-phya0-thermal', temp: 61800 },
	{ type: 'wcss-phya1-thermal', temp: 59300 }
];
let cpu_c = pick_cpu_temperature(ipq_zones, []);
let wifi_res = pick_wifi_temperatures([], [], [], ipq_zones);
assert_eq(cpu_c, 54.2, 'IPQ60xx CPU picks cluster/nss thermal and ignores WCSS Wi-Fi zones');
assert_eq(wifi_res.wifi, 61.8, 'IPQ60xx Wi-Fi falls back to wcss-phya thermal zones');
assert_eq(length(wifi_res.wifi_details), 2, 'both WCSS Wi-Fi zones captured');

let feat_nss = detect_features({
	ecm_loaded: true,
	qca_nss_drv: true,
	ecm_front_end_selection: 0,
	congestion_algo: 'bbr',
	fw_fc: true
});
assert_eq(feat_nss.offload.mode, 'nss', '360V6 NSS mode detected');
assert_eq(feat_nss.offload.label, 'NSS 硬件加速', '360V6 NSS label');
assert_eq(feat_nss.congestion.enabled, true, 'BBR enabled');
assert_eq(feat_nss.fullcone.enabled, true, 'FullCone enabled');

// 2. High-connection adaptive conntrack back-off (Section 8.2)
assert_eq(adaptive_conntrack_interval(1200, 3), 3, '<=3500 conns keeps 3s');
assert_eq(adaptive_conntrack_interval(3501, 3), 6, '>3500 conns backs off to 6s');
assert_eq(adaptive_conntrack_interval(6001, 3), 9, '>6000 conns backs off to 9s');

const NOW = 1765632000;
const NO_FILE = '/tmp/netdash-nonexistent-m4-test.json';

// 3. No-WiFi soft router: wired clients labeled cleanly as "有线"
__set_mock_uci({
	netdash: { main: { '.type': 'main', wan: 'auto', wifi_query: 'ubus' } },
	firewall: { zone_lan: { '.type': 'zone', name: 'lan', network: ['lan'] }, zone_wan: { '.type': 'zone', name: 'wan', network: ['wan'] } }
});

let soft_call = (obj, method) => {
	let k = obj + '.' + method;
	if (k == 'system.board') return { model: 'x86_64 SoftRouter', release: { description: 'OpenWrt 25.12.6' } };
	if (k == 'system.info') return { uptime: 1200, memory: { total: 1073741824, free: 536870912 } };
	if (k == 'network.interface.dump') {
		return {
			interface: [
				{ interface: 'lan', up: true, l3_device: 'br-lan', device: 'br-lan', proto: 'static', 'ipv4-address': [{ address: '192.168.10.1', mask: 24 }] },
				{ interface: 'wan', up: true, l3_device: 'eth0', device: 'eth0', proto: 'dhcp', 'ipv4-address': [{ address: '10.0.0.2', mask: 24 }], route: [{ target: '0.0.0.0', mask: 0, nexthop: '10.0.0.1' }] }
			]
		};
	}
	if (k == 'luci-rpc.getHostHints') return { 'AA:BB:CC:DD:EE:10': { name: 'PVE', ipaddrs: ['192.168.10.10'] } };
	if (k == 'iwinfo.devices') return { devices: [] };
	return {};
};

let soft_snap = build_snapshot(
	{ history: false },
	soft_call,
	{
		now: NOW,
		cfg: cursor(),
		history_path: NO_FILE,
		daily_ram_path: NO_FILE,
		daily_flash_path: NO_FILE,
		public_ip_path: NO_FILE,
		raw_neigh: '192.168.10.10 dev br-lan lladdr aa:bb:cc:dd:ee:10 REACHABLE\n'
	}
);
assert_eq(length(soft_snap.radios), 0, 'soft router has 0 radios');
assert_eq(length(soft_snap.clients), 1, 'soft router has 1 client');
assert_eq(soft_snap.clients[0].access, '有线', 'no-WiFi router labels client directly as 有线');

// 4. Multi-WAN partial offline
__set_mock_uci({
	netdash: { main: { '.type': 'main', wan: 'auto', wifi_query: 'ubus' } },
	firewall: {
		zone_lan: { '.type': 'zone', name: 'lan', network: ['lan'] },
		zone_wan: { '.type': 'zone', name: 'wan', network: ['wan', 'wan2'] }
	}
});

let multi_call = (obj, method) => {
	let k = obj + '.' + method;
	if (k == 'system.board') return { model: 'MultiWAN Box', release: { description: 'OpenWrt 24.10.8' } };
	if (k == 'system.info') return { uptime: 7200, memory: { total: 536870912, free: 256000000 } };
	if (k == 'network.interface.dump') {
		return {
			interface: [
				{ interface: 'lan', up: true, l3_device: 'br-lan', proto: 'static', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] },
				{ interface: 'wan', up: true, l3_device: 'pppoe-wan', device: 'wan', proto: 'pppoe', metric: 0, 'ipv4-address': [{ address: '100.64.1.2', mask: 32, ptpaddress: '100.64.1.1' }], route: [{ target: '0.0.0.0', mask: 0, nexthop: '100.64.1.1' }] },
				{ interface: 'wan2', up: false, device: 'eth2', proto: 'dhcp', metric: 10 }
			]
		};
	}
	return {};
};

let multi_snap = build_snapshot(
	{ history: false },
	multi_call,
	{ now: NOW, cfg: cursor(), history_path: NO_FILE, daily_ram_path: NO_FILE, daily_flash_path: NO_FILE, public_ip_path: NO_FILE, raw_neigh: '' }
);
assert_eq(multi_snap.wan.multi, true, 'multi-WAN detected');
assert_eq(multi_snap.wan.total_count, 2, '2 total WANs');
assert_eq(multi_snap.wan.online_count, 1, '1 online WAN');
assert_eq(length(multi_snap.wans), 2, 'wans array contains both WANs');
assert_eq(multi_snap.wans[1].up, false, 'wan2 offline');

// 5. Bypass router (旁路由)
__set_mock_uci({
	netdash: { main: { '.type': 'main', wan: 'auto', wifi_query: 'ubus' } },
	firewall: { zone_lan: { '.type': 'zone', name: 'lan', network: ['lan'] } }
});

let bypass_call = (obj, method) => {
	let k = obj + '.' + method;
	if (k == 'system.board') return { model: 'Bypass N100', release: { description: 'ImmortalWrt 24.10' } };
	if (k == 'system.info') return { uptime: 3600, memory: { total: 4294967296, free: 2147483648 } };
	if (k == 'network.interface.dump') {
		return {
			interface: [
				{
					interface: 'lan', up: true, l3_device: 'br-lan', device: 'br-lan', proto: 'static',
					'ipv4-address': [{ address: '192.168.1.2', mask: 24 }],
					route: [{ target: '0.0.0.0', mask: 0, nexthop: '192.168.1.1' }],
					'dns-server': ['223.5.5.5']
				}
			]
		};
	}
	return {};
};

let bypass_snap = build_snapshot(
	{ history: false },
	bypass_call,
	{ now: NOW, cfg: cursor(), history_path: NO_FILE, daily_ram_path: NO_FILE, daily_flash_path: NO_FILE, public_ip_path: NO_FILE, raw_neigh: '' }
);
assert_eq(bypass_snap.wan.role, 'lan', 'bypass uplink role is lan');
assert_eq(bypass_snap.wan.bypass, true, 'bypass flag set');
assert_eq(bypass_snap.wan.up, true, 'bypass uplink is up');
assert_eq(bypass_snap.wan.gateway, '192.168.1.1', 'bypass gateway points to main router');

// 6. Complete WAN offline degradation without cache files
__set_mock_uci({
	netdash: { main: { '.type': 'main', wan: 'auto', wifi_query: 'ubus' } },
	firewall: { zone_wan: { '.type': 'zone', name: 'wan', network: ['wan'] } }
});
let offline_call = (obj, method) => {
	let k = obj + '.' + method;
	if (k == 'system.board') return { model: 'Offline Router', release: { description: 'OpenWrt 25.12' } };
	if (k == 'system.info') return { uptime: 100 };
	if (k == 'network.interface.dump') {
		return { interface: [{ interface: 'wan', up: false, proto: 'pppoe' }] };
	}
	return {};
};

let offline_snap = build_snapshot(
	{ history: true },
	offline_call,
	{ now: NOW, cfg: cursor(), history_path: NO_FILE, daily_ram_path: NO_FILE, daily_flash_path: NO_FILE, public_ip_path: NO_FILE, raw_neigh: '' }
);
assert_eq(offline_snap.wan.up, false, 'offline wan.up is false');
assert_eq(offline_snap.public_ip, null, 'offline public_ip is null');
assert_eq(offline_snap.latest_rate, null, 'offline latest_rate is null');
assert_eq(length(offline_snap.clients), 0, 'offline clients empty');

print('ALL_M4_COMPAT_TESTS_PASSED\n');
