'use strict';

import * as fs from 'fs';
import { __set_mock_uci, cursor } from 'uci';
import { __set_mock_ubus } from 'ubus';
import { build_snapshot } from '../../root/usr/share/netdash/snapshot.uc';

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

const NOW = 1765632000;
const TMP_PREFIX = '/tmp/netdash-test-' + NOW;
const HIST_FILE = TMP_PREFIX + '-history.json';
const DAILY_FILE = TMP_PREFIX + '-daily.json';
const PUBIP_FILE = TMP_PREFIX + '-pubip.json';

// Seed temporary collector & public_ip cache files
fs.writefile(HIST_FILE, sprintf('%J', {
	version: 1,
	updated: NOW - 2,
	interval: 3,
	wan: 'wan',
	wan_sig: 'wan',
	cpu_percent: 12.5,
	gateway_latency_ms: 3.4,
	gateway_latency_ip: '100.64.1.1',
	wan_latencies: { wan: { ms: 3.4, ip: '100.64.1.1' } },
	wan_rates: { wan: { time: NOW - 2, rx: 1250000, tx: 250000 } },
	wan_latest: { time: NOW - 2, rx: 1250000, tx: 250000 },
	wan_samples: [[NOW - 5, 1000000, 200000], [NOW - 2, 1250000, 250000]],
	accounting_source: 'conntrack',
	device_interval: 3,
	device_updated: NOW - 2,
	devices: {
		'aa:bb:cc:dd:ee:01': { rx: 900000, tx: 100000, history: [[800000, 90000], [900000, 100000]], seen: NOW - 2 }
	}
}));

fs.writefile(DAILY_FILE, sprintf('%J', {
	version: 1,
	updated: NOW - 2,
	today: '2025-12-13',
	days: {
		'2025-12-13': { 'aa:bb:cc:dd:ee:01': [500000000, 80000000] }
	},
	wan_days: {
		'2025-12-13': [600000000, 100000000]
	},
	wan_hourly_day: '2025-12-13',
	wan_hourly: [
		[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],
		[0,0],[0,0],[0,0],[0,0],[1000,500],[0,0],[0,0],[0,0],
		[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0]
	],
	known_clients: {
		'aa:bb:cc:dd:ee:01': { name: 'MacBook', ip: '192.168.1.10', access: 'Wi-Fi · 5 GHz', last_seen: NOW - 2 },
		'aa:bb:cc:dd:ee:99': { name: 'OldPhone', ip: '192.168.1.99', access: 'Wi-Fi · 2.4 GHz', last_seen: NOW - 3600 }
	}
}));

fs.writefile(PUBIP_FILE, sprintf('%J', {
	ok: true,
	ip: '112.94.4.58',
	location: '广东·联通',
	detail: '中国 广东省 深圳市 中国联通',
	source: 'bilibili',
	method: 'curl_iface',
	time: NOW - 60,
	wan_ip: '100.64.1.10',
	device: 'pppoe-wan',
	error: null
}));

// Configure mocked UCI & ubus
__set_mock_uci({
	netdash: {
		main: {
			'.type': 'main',
			brand_title: '360V6 Home',
			wan: 'auto',
			wifi_query: 'ubus',
			temp_layout: 'grid',
			domestic_ip_auto: '1',
			domestic_ip_urls: [
				'https://api.live.bilibili.com/xlive/web-room/v1/index/getIpInfo',
				'https://r.inews.qq.com/api/ip2city'
			],
			overseas_ip_enabled: '1',
			overseas_ip_url: 'https://ip.xxd.workers.dev/'
		},
		dev1: {
			'.type': 'device',
			mac: 'AA:BB:CC:DD:EE:01',
			name: '主力笔记本',
			icon: 'laptop',
			access: '5g'
		}
	},
	firewall: {
		zone_lan: { '.type': 'zone', name: 'lan', network: ['lan'] },
		zone_wan: { '.type': 'zone', name: 'wan', network: ['wan', 'wan6'] },
		defaults: { '.type': 'defaults', flow_offloading: '1', fullcone: '1' }
	},
	dhcp: {
		host1: { '.type': 'host', mac: 'aa:bb:cc:dd:ee:01', ip: '192.168.1.10', name: 'MacBook' }
	}
});

let mock_ubus_handlers = {
	'system.board': { model: 'Qihoo 360V6', release: { description: 'LibWrt 25.12-nss' } },
	'system.info': {
		uptime: 86400,
		memory: { total: 536870912, free: 200000000, buffered: 20000000, cached: 80000000 },
		root: { total: 65536, avail: 40000 }
	},
	'network.interface.dump': {
		interface: [
			{ interface: 'lan', up: true, l3_device: 'br-lan', device: 'br-lan', proto: 'static', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] },
			{ interface: 'wan', up: true, l3_device: 'pppoe-wan', device: 'wan', proto: 'pppoe', metric: 0, uptime: 3600, 'ipv4-address': [{ address: '100.64.1.10', mask: 32, ptpaddress: '100.64.1.1' }], route: [{ target: '0.0.0.0', mask: 0, nexthop: '100.64.1.1' }], 'dns-server': ['223.5.5.5'] },
			{ interface: 'wan6', up: true, l3_device: 'pppoe-wan', device: 'pppoe-wan', proto: 'dhcpv6', 'ipv6-address': [{ address: '240e:390::1', mask: 128 }], 'ipv6-prefix': [{ address: '240e:390:1::', mask: 56 }] }
		]
	},
	'luci-rpc.getHostHints': {
		'AA:BB:CC:DD:EE:01': { name: 'MacBook', ipaddrs: ['192.168.1.10'] }
	},
	'luci-rpc.getDHCPLeases': {
		dhcp_leases: [
			{ macaddr: 'aa:bb:cc:dd:ee:01', ipaddr: '192.168.1.10', hostname: 'MacBook', expires: 43000 }
		]
	},
	'iwinfo.devices': { devices: ['phy1-ap0'] },
	'iwinfo.info': { mode: 'Master', ssid: 'Home-5G', channel: 36, frequency: 5180, htmode: 'HE80', encryption: { enabled: true, wpa: [2, 3], authentication: ['psk', 'sae'] } },
	'iwinfo.assoclist': {
		results: [
			{ mac: 'AA:BB:CC:DD:EE:01', signal: -50, noise: -95, connected_time: 1200, rx: { rate: 1201000, he: true, mhz: 80, nss: 2 }, tx: { rate: 1201000, he: true, mhz: 80, nss: 2 } }
		]
	}
};
__set_mock_ubus(mock_ubus_handlers);

let call_fn = (obj, method, args) => {
	let h = mock_ubus_handlers[obj + '.' + method];
	return type(h) == 'function' ? h(args ?? {}) : (h ?? {});
};

let snap = build_snapshot(
	{ history: true },
	call_fn,
	{
		now: NOW,
		cfg: cursor(),
		history_path: HIST_FILE,
		daily_ram_path: DAILY_FILE,
		daily_flash_path: DAILY_FILE,
		public_ip_path: PUBIP_FILE,
		raw_neigh: '192.168.1.10 dev br-lan lladdr aa:bb:cc:dd:ee:01 REACHABLE\n'
	}
);

// Verify Section 6.2 A contract thoroughly
assert_eq(snap.board.model, 'Qihoo 360V6', 'board model');
assert_eq(snap.board.release, 'LibWrt 25.12-nss', 'board release');
assert_eq(snap.uptime, 86400, 'uptime');
assert_eq(snap.wan.name, 'wan', 'primary wan name');
assert_eq(snap.wan.up, true, 'wan up');
assert_eq(snap.wan.ip, '100.64.1.10', 'wan ipv4');
assert_eq(snap.wan.gateway, '100.64.1.1', 'wan gateway');
assert_eq(snap.wan.gateway_latency_ms, 3.4, 'wan gateway latency');
assert_eq(snap.wan.ipv6_addr, '240e:390::1', 'wan ipv6_addr');
assert_eq(snap.wan.ipv6_prefix, '240e:390:1::/56', 'wan ipv6_prefix');
assert_eq(snap.public_ip.ip, '112.94.4.58', 'domestic public ip');
assert_eq(snap.public_ip.location, '广东·联通', 'domestic location');
assert_eq(snap.latest_rate.rx, 1250000, 'latest rx rate');
assert_eq(snap.latest_rate.tx, 250000, 'latest tx rate');
assert_eq(snap.cpu_percent, 12.5, 'cpu percent');
assert_eq(length(snap.traffic_stats.dates), 7, '7 dates');
assert_eq(length(snap.traffic_stats.daily), 7, '7 daily points');
assert_eq(length(snap.traffic_stats.hourly), 24, '24 hourly points');
assert_eq(length(snap.history.wan), 2, 'history included when requested');
assert_eq(snap.accounting.source, 'conntrack', 'conntrack accounting source');
assert_eq(snap.accounting.rates['aa:bb:cc:dd:ee:01'].rx, 900000, 'device live rx rate');
assert_eq(length(snap.clients), 1, '1 online client');
assert_eq(snap.clients[0].name, '主力笔记本', 'custom device name applied');
assert_eq(snap.clients[0].icon, 'laptop', 'custom icon applied');
assert_eq(snap.clients[0].dhcp_static, true, 'static dhcp flagged');
assert_eq(snap.clients[0].wireless.wifi_gen, 'Wi-Fi 6', 'wireless gen');
assert_eq(length(snap.offline_clients), 1, '1 offline client');
assert_eq(snap.offline_clients[0].name, 'OldPhone', 'offline client name');
assert_eq(snap.settings.brand_title, '360V6 Home', 'settings brand_title');
assert_eq(snap.settings.overseas_ip_enabled, true, 'settings overseas enabled');
assert_eq(snap.settings.overseas_ip_url, 'https://ip.xxd.workers.dev/', 'settings overseas url');
assert(snap.features.offload != null && snap.features.congestion != null && snap.features.fullcone != null, 'features complete');

// Verify history omitted when history=false
let snap_nohist = build_snapshot(
	{ history: false },
	call_fn,
	{
		now: NOW,
		cfg: cursor(),
		history_path: HIST_FILE,
		daily_ram_path: DAILY_FILE,
		daily_flash_path: DAILY_FILE,
		public_ip_path: PUBIP_FILE,
		raw_neigh: ''
	}
);
assert_eq(snap_nohist.history, null, 'history omitted when history=false');

// Verify rpcd plugin entry loads, exposes all declared methods, and NEVER calls
// rpcd-hosted ubus objects (iwinfo / luci-rpc / luci / uci / file / session) that deadlock rpcd.
let forbidden_rpcd_calls = [];
let strict_rpcd_ubus = {};
for (let k, v in mock_ubus_handlers)
	strict_rpcd_ubus[k] = v;
for (let pair in [
	'iwinfo.devices', 'iwinfo.info', 'iwinfo.assoclist',
	'luci-rpc.getHostHints', 'luci-rpc.getDHCPLeases'
]) {
	strict_rpcd_ubus[pair] = () => {
		push(forbidden_rpcd_calls, pair);
		return {};
	};
}
__set_mock_ubus(strict_rpcd_ubus);

let rpcd_mod = loadfile('root/usr/share/rpcd/ucode/netdash.uc')();
assert(type(rpcd_mod?.netdash) == 'object', 'rpcd netdash object exported');
for (let m in ['snapshot', 'public_ip_refresh', 'connections', 'device_save', 'static_ip_get', 'static_ip_save', 'settings_save', 'config_export', 'config_import']) {
	assert(type(rpcd_mod.netdash[m]?.call) == 'function', 'rpcd method exists: ' + m);
}
let rpc_snap = rpcd_mod.netdash.snapshot.call({ args: { history: false } });
assert_eq(rpc_snap.board.model, 'Qihoo 360V6', 'rpcd snapshot call succeeds');
assert_eq(rpc_snap.stub, null, 'rpcd snapshot is no longer a stub');
let rpc_conn = rpcd_mod.netdash.connections.call({ args: { view: 'graph' } });
assert(type(rpc_conn.total) == 'int', 'rpcd connections call succeeds');
let rpc_sip = rpcd_mod.netdash.static_ip_get.call({ args: { mac: 'aa:bb:cc:dd:ee:01' } });
assert_eq(rpc_sip.ok, true, 'rpcd static_ip_get call succeeds');
assert_eq(length(forbidden_rpcd_calls), 0, 'rpcd plugin must never invoke rpcd-hosted ubus objects (no deadlock)');

// Verify snapshot fast path reuses collector-cached radios, wireless, and conn_by_ip
let hist_cached = json(fs.readfile(HIST_FILE));
hist_cached.radios = [{ device: 'phy1-ap0', ssid: 'Cached-5G', band: '5 GHz', channel: 36, htmode: 'HE80', encryption: 'WPA3', clients: 1 }];
hist_cached.wireless = { 'aa:bb:cc:dd:ee:01': { device: 'phy1-ap0', ssid: 'Cached-5G', band: '5 GHz', signal: -48, wifi_gen: 'Wi-Fi 6' } };
hist_cached.conn_by_ip = { '192.168.1.10': 42 };
hist_cached.has_hw_offload_flows = true;
fs.writefile(HIST_FILE, sprintf('%J', hist_cached));

let iwinfo_called_cached = false;
let cached_call = (obj, method, args) => {
	if (obj == 'iwinfo' || obj == 'luci-rpc')
		iwinfo_called_cached = true;
	return call_fn(obj, method, args);
};
let snap_cached = build_snapshot(
	{ history: false },
	cached_call,
	{
		in_rpcd: true,
		now: NOW,
		cfg: cursor(),
		history_path: HIST_FILE,
		daily_ram_path: DAILY_FILE,
		daily_flash_path: DAILY_FILE,
		public_ip_path: PUBIP_FILE,
		raw_neigh: '192.168.1.10 dev br-lan lladdr aa:bb:cc:dd:ee:01 REACHABLE\n'
	}
);
assert_eq(iwinfo_called_cached, false, 'cached snapshot never calls iwinfo or luci-rpc');
assert_eq(snap_cached.radios[0].ssid, 'Cached-5G', 'snapshot reuses cached radios');
assert_eq(snap_cached.clients[0].conns, 42, 'snapshot reuses cached conn_by_ip');
assert_eq(snap_cached.features.offload.hw_flows, true, 'snapshot reuses cached hw_offload flag');

// Clean up temp files
fs.unlink(HIST_FILE);
fs.unlink(DAILY_FILE);
fs.unlink(PUBIP_FILE);

print('ALL_SNAPSHOT_RPCD_TESTS_PASSED\n');
