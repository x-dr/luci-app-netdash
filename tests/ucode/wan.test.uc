'use strict';

import {
	parse_wan_config,
	strip_vlan,
	extract_gateway,
	extract_dns,
	extract_ipv6,
	parse_kernel_global_ipv6,
	format_wan_label,
	resolve_wans,
	collect_router_ips,
	sample_wan_counters
} from '../../root/usr/share/netdash/wan.uc';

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

// 1. parse_wan_config
assert_eq(parse_wan_config(null).mode, 'auto', 'null -> auto');
assert_eq(parse_wan_config('').mode, 'auto', 'empty -> auto');
assert_eq(parse_wan_config('auto').mode, 'auto', 'auto -> auto');
assert_eq(parse_wan_config('AUTO').mode, 'auto', 'AUTO -> auto');
let p_multi = parse_wan_config('wan1, wan2 wan1 bad-name!');
assert_eq(p_multi.mode, 'explicit', 'multi explicit');
assert_eq(length(p_multi.names), 2, 'deduplicated & sanitized');
assert_eq(p_multi.names[0], 'wan1', 'first');
assert_eq(p_multi.names[1], 'wan2', 'second');

// 2. strip_vlan & labels
assert_eq(strip_vlan('eth0.2'), 'eth0', 'strip vlan');
assert_eq(strip_vlan('wan'), 'wan', 'plain dev');
assert_eq(format_wan_label('wan', 1), 'WAN', 'single label');
assert_eq(format_wan_label('wan1', 2), 'WAN1', 'multi label');

// 3. Single WAN + wan6
let single_dump = [
	{ interface: 'lan', up: true, l3_device: 'br-lan', device: 'br-lan', proto: 'static', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] },
	{ interface: 'wan', up: true, l3_device: 'pppoe-wan', device: 'wan', proto: 'pppoe', metric: 0, 'ipv4-address': [{ address: '112.94.4.58', mask: 32, ptpaddress: '112.94.4.1' }], route: [{ target: '0.0.0.0', mask: 0, nexthop: '112.94.4.1' }], 'dns-server': ['223.5.5.5'] },
	{ interface: 'wan6', up: true, l3_device: 'pppoe-wan', device: 'pppoe-wan', proto: 'dhcpv6', 'ipv6-address': [{ address: '240e:0390:0001::1', mask: 128 }], 'ipv6-prefix': [{ address: '240e:0390:0002::', mask: 56 }] }
];
let r_single = resolve_wans('auto', single_dump, [{ name: 'lan', network: 'lan' }, { name: 'wan', network: ['wan', 'wan6'] }]);
assert_eq(r_single.total_count, 1, 'single wan count');
assert_eq(r_single.wans[0].ip, '112.94.4.58', 'single wan ip');
assert_eq(r_single.wans[0].gateway, '112.94.4.1', 'single wan gw');
assert_eq(r_single.wans[0].ipv6_addr, '240e:390:1::1', 'single wan6 compressed');
assert_eq(r_single.wans[0].ipv6_prefix, '240e:390:2::/56', 'single wan6 prefix');

// 4. Multi-WAN sorted by metric + partial outage failover
let dual_dump = [
	{ interface: 'lan', up: true, l3_device: 'br-lan', device: 'br-lan', proto: 'static', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] },
	{ interface: 'wan2', up: true, uptime: 1000, l3_device: 'pppoe-wan2', device: 'eth0', proto: 'pppoe', metric: 20, 'ipv4-address': [{ address: '100.64.2.20', mask: 32, ptpaddress: '100.64.2.1' }], route: [{ target: '0.0.0.0', mask: 0, nexthop: '100.64.2.1' }] },
	{ interface: 'wan1', up: false, l3_device: 'pppoe-wan1', device: 'eth1', proto: 'pppoe', metric: 10 }
];
let r_dual = resolve_wans('auto', dual_dump, [{ name: 'lan', network: 'lan' }, { name: 'wan', network: ['wan1', 'wan2'] }]);
assert_eq(r_dual.signature, 'wan1,wan2', 'sorted by metric');
assert_eq(r_dual.online_count, 1, '1 online');
assert_eq(r_dual.primary.name, 'wan2', 'primary shifts to online wan2');

// 5. Empty wan6 does not shadow PPPoE dynamic wan_6
let pppoe_v6_dump = [
	{ interface: 'lan', up: true, l3_device: 'br-lan', device: 'br-lan', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }], 'ipv6-prefix-assignment': [{ address: 'fd00::', mask: 60 }] },
	{ interface: 'wan', up: true, l3_device: 'pppoe-wan', device: 'eth0', proto: 'pppoe', 'ipv4-address': [{ address: '100.64.9.9', mask: 32, ptpaddress: '100.64.9.1' }] },
	{ interface: 'wan6', up: false, device: 'eth0', proto: 'dhcpv6' },
	{ interface: 'wan_6', up: true, l3_device: 'pppoe-wan', device: '@wan', proto: 'dhcpv6', 'ipv6-address': [{ address: '240e:390:4a10::1', mask: 128 }], 'ipv6-prefix': [{ address: '240e:390:4a10::', mask: 56 }] }
];
let r_v6 = resolve_wans('auto', pppoe_v6_dump, [{ name: 'lan', network: ['lan'] }, { name: 'wan', network: ['wan', 'wan6'] }]);
assert_eq(r_v6.total_count, 1, 'pppoe single wan');
assert_eq(r_v6.wans[0].ipv6_addr, '240e:390:4a10::1', 'wan_6 picked');
assert_eq(r_v6.wans[0].ipv6_prefix, '240e:390:4a10::/56', 'wan_6 prefix picked');

// 6. Kernel global IPv6 fallback (rejecting fe80/fd00)
let k_out = '    inet6 fe80::1/64 scope link\n    inet6 fd12:3456::1/64 scope global\n    inet6 2408:8207:1234::9/64 scope global dynamic\n';
assert_eq(parse_kernel_global_ipv6(k_out), '2408:8207:1234::9', 'kernel v6 skips fe80 & ULA');

// 7. Bypass router (旁路由) auto-fallback vs normal flapping WAN
let bypass_dump = [
	{ interface: 'lan', up: true, l3_device: 'br-lan', device: 'br-lan', proto: 'static', 'ipv4-address': [{ address: '192.168.1.2', mask: 24 }], route: [{ target: '0.0.0.0', mask: 0, nexthop: '192.168.1.1' }] },
	{ interface: 'wan', up: false, device: 'eth1', proto: 'dhcp' }
];
let r_bypass = resolve_wans('auto', bypass_dump, [{ name: 'lan', network: ['lan'] }, { name: 'wan', network: ['wan'] }]);
assert_eq(r_bypass.role, 'lan', 'bypass role');
assert_eq(r_bypass.bypass, true, 'bypass flag');
assert_eq(r_bypass.primary.gateway, '192.168.1.1', 'bypass gateway');

let down_dump = [
	{ interface: 'lan', up: true, l3_device: 'br-lan', proto: 'static', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] },
	{ interface: 'wan', up: false, device: 'eth1', proto: 'pppoe' }
];
let r_down = resolve_wans('auto', down_dump, [{ name: 'lan', network: ['lan'] }, { name: 'wan', network: ['wan'] }]);
assert_eq(r_down.role, 'wan', 'wan down stays wan');
assert_eq(r_down.bypass, false, 'wan down not bypass');

// 8. Filter IPTV, modem helper, and unplugged USB backup WAN
let aux_dump = [
	{ interface: 'lan', up: true, l3_device: 'br-lan', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] },
	{ interface: 'wan', up: true, l3_device: 'pppoe-wan', device: 'eth1', proto: 'pppoe', 'ipv4-address': [{ address: '100.64.1.10', mask: 32, ptpaddress: '100.64.1.1' }], route: [{ target: '0.0.0.0', mask: 0, nexthop: '100.64.1.1' }] },
	{ interface: 'modem', up: true, l3_device: 'eth1', device: 'eth1', proto: 'dhcp', 'ipv4-address': [{ address: '192.168.100.2', mask: 24 }], route: [] },
	{ interface: 'iptv', up: true, l3_device: 'eth1.43', device: 'eth1.43', proto: 'none', route: [] },
	{ interface: 'usbwan', up: false, available: false, device: 'usb0', proto: 'dhcp', errors: [{ code: 'NO_DEVICE' }] }
];
let r_aux = resolve_wans('auto', aux_dump, [{ name: 'lan', network: ['lan'] }, { name: 'wan', network: ['wan', 'modem', 'iptv', 'usbwan'] }]);
assert_eq(r_aux.signature, 'wan', 'aux interfaces filtered');

// 9. sample_wan_counters & collect_router_ips
let rips = collect_router_ips(single_dump);
assert(rips['192.168.1.1'], 'lan ip collected');
assert(rips['112.94.4.58'], 'wan ip collected');
assert(rips['240e:0390:0001:0000:0000:0000:0000:0001'], 'canonical ipv6 collected');

let prev = { 'pppoe-wan1': { rx: 1000, tx: 500, mono: 100.0 }, 'pppoe-wan2': { rx: 2000, tx: 800, mono: 100.0 } };
let s1 = sample_wan_counters(prev, [
	{ dev: 'pppoe-wan1', rx: 4000, tx: 2000 },
	{ dev: 'pppoe-wan2', rx: 5000, tx: 1400 },
	{ dev: 'pppoe-wan2', rx: 5000, tx: 1400 }
], 103.0, 3);
assert_eq(s1.has_sample, true, 'sample valid');
assert_eq(s1.total_rx_rate, 2000, 'sum rx rate');
assert_eq(s1.total_tx_rate, 700, 'sum tx rate');

let s2 = sample_wan_counters(s1.next_prev, [
	{ dev: 'pppoe-wan1', rx: 100, tx: 50 },
	{ dev: 'pppoe-wan2', rx: 8000, tx: 2000 }
], 106.0, 3);
assert_eq(s2.total_rx_rate, 1000, 'reset dev ignored cleanly');
assert_eq(s2.per_dev['pppoe-wan1'], null, 'no spike on counter reset');

print('ALL_WAN_TESTS_PASSED\n');
