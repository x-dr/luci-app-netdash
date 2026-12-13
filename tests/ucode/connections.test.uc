'use strict';

import * as fs from 'fs';
import { __set_mock_uci, cursor } from 'uci';
import {
	classify_remote_scope,
	target_group_key,
	resolve_target_label,
	parse_rate_state_tsv,
	serialize_rate_state_tsv,
	compute_single_flow_rate,
	create_graph_accumulator
} from '../../root/usr/share/netdash/connections_graph.uc';
import {
	parse_conntrack_detail,
	query_connections,
	reset_connections_state
} from '../../root/usr/share/netdash/connections.uc';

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

// 1. Scope classification (including Fake-IP 198.18.0.0/15, noise, lan, router, wan)
let router_ips = { '192.168.1.1': true };
let ip_map = { '192.168.1.50': { name: 'NAS', ip: '192.168.1.50' } };

assert_eq(classify_remote_scope('1.1.1.1', router_ips, ip_map), 'wan', 'public ipv4 -> wan');
assert_eq(classify_remote_scope('198.18.0.12', router_ips, ip_map), 'fakeip', '198.18.x -> fakeip');
assert_eq(classify_remote_scope('198.19.255.10', router_ips, ip_map), 'fakeip', '198.19.x -> fakeip');
assert_eq(classify_remote_scope('192.168.1.1', router_ips, ip_map), 'router', 'router ip -> router');
assert_eq(classify_remote_scope('192.168.1.50', router_ips, ip_map), 'lan', 'known lan host -> lan');
assert_eq(classify_remote_scope('10.0.0.8', router_ips, ip_map), 'lan', 'rfc1918 -> lan');
assert_eq(classify_remote_scope('224.0.0.251', router_ips, ip_map), 'noise', 'multicast -> noise');
assert_eq(classify_remote_scope('127.0.0.1', router_ips, ip_map), 'noise', 'loopback -> noise');
assert_eq(classify_remote_scope('ff02:0000:0000:0000:0000:0000:0000:00fb', router_ips, ip_map), 'noise', 'ipv6 multicast -> noise');
assert_eq(classify_remote_scope('fd00:0000:0000:0000:0000:0000:0000:0001', router_ips, ip_map), 'lan', 'ipv6 ula -> lan');
assert_eq(classify_remote_scope('2606:4700:4700:0000:0000:0000:0000:1111', router_ips, ip_map), 'wan', 'ipv6 global -> wan');

// 2. Target grouping & label resolution
let gk_port = target_group_key('1.1.1.1', '1.1.1.1', 443, 'ip_port');
assert_eq(gk_port.display, '1.1.1.1:443', 'ip_port display');
let gk_sub = target_group_key('142.250.190.46', '142.250.190.46', 443, 'subnet');
assert_eq(gk_sub.display, '142.250.190.0/24', 'ipv4 /24 subnet grouping');
assert_eq(gk_sub.filter_q, '142.250.190.', 'ipv4 /24 filter_q prefix');
let gk_sub6 = target_group_key('2606:4700:4700:0000:0000:0000:0000:1111', '2606:4700:4700::1111', 443, 'subnet');
assert_eq(gk_sub6.display, '2606:4700:4700::/48', 'ipv6 /48 subnet grouping');

let lbl_dns = resolve_target_label('223.5.5.5', '223.5.5.5', 'wan', 'ip', ip_map, {}, 53);
assert_eq(lbl_dns.label, 'AliDNS', 'well-known DNS resolved');
let lbl_fake = resolve_target_label('198.18.0.12', '198.18.0.12', 'fakeip', 'ip', ip_map, {}, 443);
assert_eq(lbl_fake.sublabel, 'Fake-IP', 'fakeip sublabel');
let lbl_host = resolve_target_label('8.8.4.9', '8.8.4.9', 'wan', 'ip', ip_map, { '8.8.4.9': 'my-vps.example' }, 443);
assert_eq(lbl_host.label, 'my-vps.example', 'hosts_map label resolved');

// 3. Rate state TSV roundtrip & flow rate computation
let serialized = serialize_rate_state_tsv(123.456, false, { 'tcp|192.168.1.10|50000|1.1.1.1|443': [10000, 2000] });
let parsed_st = parse_rate_state_tsv(serialized);
assert(parsed_st != null, 'parsed TSV state');
assert_eq(parsed_st.truncated, false, 'not truncated');
assert_eq(parsed_st.flows['tcp|192.168.1.10|50000|1.1.1.1|443'][0], 10000, 'prev rx preserved');
let rp = compute_single_flow_rate('tcp|192.168.1.10|50000|1.1.1.1|443', 16000, 5000, parsed_st.flows, false, 3.0);
assert_eq(int(rp[0]), 2000, 'rx delta / dt = 2000 B/s');
assert_eq(int(rp[1]), 1000, 'tx delta / dt = 1000 B/s');
let rp_trunc = compute_single_flow_rate('brand-new-flow', 9000, 3000, parsed_st.flows, true, 3.0);
assert_eq(int(rp_trunc[0]), 0, 'truncated prev skips unseen flow spike');

// 4. Graph accumulator: external fallback to all when only LAN flows exist
let acc_lan = create_graph_accumulator({ scope: 'external', router_ips, ip_map });
acc_lan.add({
	dev_key: 'aa:bb:cc:dd:ee:01', dev_name: 'MacBook', dev_ip: '192.168.1.10', dev_mac: 'aa:bb:cc:dd:ee:01',
	is_router: false, remote_canon: '192.168.1.50', remote_disp: '192.168.1.50', remote_port: 445,
	proto: 'tcp', state_group: 'established', bytes: 1024, rx_bytes: 512, tx_bytes: 512, rx_bps: 0, tx_bps: 0
});
let g_lan = acc_lan.finish({ rate_ready: false });
assert_eq(g_lan.meta.scope, 'all', 'external scope auto-falls back to all when no external flows');
assert_eq(length(g_lan.right), 1, 'LAN target shown after fallback');
assert_eq(g_lan.right[0].label, 'NAS', 'LAN target uses ip_map name');

// 5. parse_conntrack_detail
let ct_tcp = parse_conntrack_detail('ipv4     2 tcp      6 431999 ESTABLISHED src=192.168.1.10 dst=198.18.0.12 sport=54321 dport=443 packets=120 bytes=12000 src=198.18.0.12 dst=192.168.1.10 sport=443 dport=54321 packets=240 bytes=60000 [ASSURED] [HW_OFFLOAD] mark=0 use=2');
assert(ct_tcp != null, 'parsed tcp conntrack line');
assert_eq(ct_tcp.proto, 'tcp', 'proto tcp');
assert_eq(ct_tcp.state_group, 'established', 'tcp established');
assert_eq(ct_tcp.b1, 12000, 'orig bytes');
assert_eq(ct_tcp.b2, 60000, 'reply bytes');
assert_eq(ct_tcp.offload, true, 'HW_OFFLOAD detected');

let ct_udp = parse_conntrack_detail('ipv4     2 udp      17 28 src=192.168.1.10 dst=223.5.5.5 sport=55555 dport=53 packets=1 bytes=64 [UNREPLIED] src=223.5.5.5 dst=100.64.1.10 sport=53 dport=55555 packets=0 bytes=0');
assert_eq(ct_udp.proto, 'udp', 'proto udp');
assert_eq(ct_udp.state_group, 'connecting', 'unreplied udp -> connecting');

// 6. End-to-end query_connections (2 passes for live rate + Fake-IP + filtering)
__set_mock_uci({
	netdash: {
		dev1: { '.type': 'device', mac: 'aa:bb:cc:dd:ee:01', name: '主力笔记本', icon: 'laptop' }
	}
});

let call_fn = (obj, method) => {
	let key = obj + '.' + method;
	if (key == 'network.interface.dump') {
		return {
			interface: [
				{ interface: 'lan', up: true, l3_device: 'br-lan', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] },
				{ interface: 'wan', up: true, l3_device: 'pppoe-wan', 'ipv4-address': [{ address: '100.64.1.10', mask: 32 }] }
			]
		};
	}
	if (key == 'luci-rpc.getDHCPLeases') {
		return {
			dhcp_leases: [
				{ macaddr: 'aa:bb:cc:dd:ee:01', ipaddr: '192.168.1.10', hostname: 'MacBook' },
				{ macaddr: 'aa:bb:cc:dd:ee:02', ipaddr: '192.168.1.20', hostname: 'iPhone' }
			]
		};
	}
	return {};
};

let rate_tmp_path = '/tmp/netdash-test-conn-rate-' + time() + '.tsv';
fs.unlink(rate_tmp_path);

let sample_lines_t1 = [
	'ipv4 2 tcp 6 431000 ESTABLISHED src=192.168.1.10 dst=198.18.0.12 sport=50001 dport=443 packets=10 bytes=1000 src=198.18.0.12 dst=100.64.1.10 sport=443 dport=50001 packets=50 bytes=10000 [ASSURED] [HW_OFFLOAD]',
	'ipv4 2 udp 17 170 src=192.168.1.20 dst=223.5.5.5 sport=51000 dport=53 packets=2 bytes=128 src=223.5.5.5 dst=100.64.1.10 sport=53 dport=51000 packets=2 bytes=256 [ASSURED]',
	'ipv4 2 tcp 6 120 SYN_SENT src=192.168.1.10 dst=1.1.1.1 sport=50002 dport=443 packets=1 bytes=60 [UNREPLIED] src=1.1.1.1 dst=100.64.1.10 sport=443 dport=50002 packets=0 bytes=0',
	'ipv4 2 tcp 6 300 ESTABLISHED src=192.168.1.10 dst=192.168.1.1 sport=50003 dport=80 packets=5 bytes=500 src=192.168.1.1 dst=192.168.1.10 sport=80 dport=50003 packets=5 bytes=1500 [ASSURED]'
];

let res1 = query_connections(
	{ view: 'both', scope: 'external', weight: 'rate' },
	call_fn,
	{ cfg: cursor(), lines: sample_lines_t1, raw_neigh: '', ct_max: 65536, mono: 100.0, rate_state_path: rate_tmp_path, hosts_map: {} }
);

assert_eq(res1.total, 4, 'total 4 connections');
assert_eq(res1.tcp, 3, '3 tcp connections');
assert_eq(res1.udp, 1, '1 udp connection');
assert_eq(res1.fake_ip_count, 1, '1 fake-ip connection');
assert_eq(res1.rate_ready, false, 'first pass rate_ready false');
assert_eq(length(res1.devices), 2, '2 devices in pill summary');
assert_eq(res1.devices[0].name, '主力笔记本', 'custom UCI name used for top device');
assert_eq(length(res1.graph.right), 3, 'external scope includes Fake-IP + AliDNS + Cloudflare DNS (excludes router)');

// Pass 2 (3 seconds later) with +90000 B download and +3000 B upload on Fake-IP flow
let sample_lines_t2 = [
	'ipv4 2 tcp 6 431000 ESTABLISHED src=192.168.1.10 dst=198.18.0.12 sport=50001 dport=443 packets=40 bytes=4000 src=198.18.0.12 dst=100.64.1.10 sport=443 dport=50001 packets=150 bytes=100000 [ASSURED] [HW_OFFLOAD]',
	sample_lines_t1[1],
	sample_lines_t1[2],
	sample_lines_t1[3]
];

let res2 = query_connections(
	{ view: 'both', scope: 'external', weight: 'rate' },
	call_fn,
	{ cfg: cursor(), lines: sample_lines_t2, raw_neigh: '', ct_max: 65536, mono: 103.0, rate_state_path: rate_tmp_path, hosts_map: {} }
);

assert_eq(res2.rate_ready, true, 'second pass rate_ready true');
assert_eq(res2.items[0].dst, '198.18.0.12', 'highest-rate Fake-IP flow sorted first');
assert_eq(res2.items[0].fake_ip, true, 'Fake-IP tagged on item');
assert_eq(res2.items[0].offload, true, 'HW offload tagged on item');
assert_eq(res2.items[0].rx_bps, 30000, 'live rx_bps = 90000 / 3');
assert_eq(res2.items[0].tx_bps, 1000, 'live tx_bps = 3000 / 3');

let fake_right = filter(res2.graph.right, n => n.fake_ip)[0];
assert(fake_right != null, 'Fake-IP node present in graph.right');
assert_eq(fake_right.rx_bps, 30000, 'Fake-IP right node rx_bps aggregated');
let fake_link = filter(res2.graph.links, l => l.target == '198.18.0.12')[0];
assert_eq(fake_link.direction, 'down', 'Fake-IP link direction is down');

// Filter by query "fake-ip" & proto "tcp" & state "established"
let res_filtered = query_connections(
	{ view: 'list', q: 'fake-ip', proto: 'tcp', state: 'established', ip: '192.168.1.10' },
	call_fn,
	{ cfg: cursor(), lines: sample_lines_t2, raw_neigh: '', ct_max: 65536, mono: 106.0, rate_state_path: rate_tmp_path, no_write_rate: true, hosts_map: {} }
);
assert_eq(res_filtered.matched, 1, 'filtered matched 1 Fake-IP connection');
assert_eq(length(res_filtered.items), 1, 'filtered items length 1');
assert_eq(res_filtered.items[0].device, '主力笔记本', 'filtered item preserves custom name');

// 7. Fake-IP TUN source (e.g. mihomo 198.18.0.2) is attributed to router, not a ghost LAN device
let tun_lines = [
	'ipv4 2 tcp 6 431000 ESTABLISHED src=198.18.0.2 dst=154.17.236.233 sport=40123 dport=12628 packets=20 bytes=2000 src=154.17.236.233 dst=100.64.1.10 sport=12628 dport=40123 packets=30 bytes=9000 [ASSURED]'
];
let res_tun = query_connections(
	{ view: 'both', scope: 'external', weight: 'count' },
	call_fn,
	{ cfg: cursor(), lines: tun_lines, raw_neigh: '', ct_max: 65536, mono: 200.0, rate_state_path: rate_tmp_path, no_write_rate: true, hosts_map: {} }
);
assert_eq(length(res_tun.devices), 1, 'TUN source merges into single router entry');
assert_eq(res_tun.devices[0].id, '__router__', '198.18.0.2 TUN source attributed to __router__');
assert_eq(res_tun.devices[0].name, '路由器自身', '198.18.0.2 TUN source labeled 路由器自身');
assert_eq(res_tun.graph.left[0].id, '__router__', 'graph left node is __router__');
assert_eq(res_tun.graph.right[0].ip, '154.17.236.233', 'proxy server remains right target');

// 8. Barycenter right-node ordering minimizes edge crossings
let acc_bary = create_graph_accumulator({ scope: 'external', weight: 'count', router_ips, ip_map });
// Device A (higher total count -> left[0]) connects to Target Low (2 flows) and Target Mid (2 flows)
for (let i = 0; i < 2; i++) {
	acc_bary.add({
		dev_key: 'dev-a', dev_name: 'DevA', dev_ip: '192.168.1.10', is_router: false,
		remote_canon: '1.1.1.1', remote_disp: '1.1.1.1', remote_port: 443,
		proto: 'tcp', state_group: 'established', bytes: 100, rx_bytes: 50, tx_bytes: 50, rx_bps: 0, tx_bps: 0
	});
	acc_bary.add({
		dev_key: 'dev-a', dev_name: 'DevA', dev_ip: '192.168.1.10', is_router: false,
		remote_canon: '8.8.8.8', remote_disp: '8.8.8.8', remote_port: 443,
		proto: 'tcp', state_group: 'established', bytes: 100, rx_bytes: 50, tx_bytes: 50, rx_bps: 0, tx_bps: 0
	});
}
// Device B (lower total count -> left[1]) connects to Target High (3 flows)
for (let i = 0; i < 3; i++) {
	acc_bary.add({
		dev_key: 'dev-b', dev_name: 'DevB', dev_ip: '192.168.1.20', is_router: false,
		remote_canon: '9.9.9.9', remote_disp: '9.9.9.9', remote_port: 443,
		proto: 'tcp', state_group: 'established', bytes: 100, rx_bytes: 50, tx_bytes: 50, rx_bps: 0, tx_bps: 0
	});
}
let g_bary = acc_bary.finish({ rate_ready: false });
assert_eq(g_bary.left[0].id, 'dev-a', 'DevA at left[0]');
assert_eq(g_bary.left[1].id, 'dev-b', 'DevB at left[1]');
assert_eq(g_bary.right[2].id, '9.9.9.9', 'DevB target placed at bottom to eliminate crossings');

// 9. In-memory rate state in rpcd mode avoids disk TSV writes while computing live rates
reset_connections_state();
let rpcd_r1 = query_connections(
	{ view: 'graph', scope: 'external', weight: 'rate' },
	call_fn,
	{ in_rpcd: true, cfg: cursor(), lines: sample_lines_t1, raw_neigh: '', ct_max: 65536, mono: 300.0, hosts_map: {} }
);
let rpcd_r2 = query_connections(
	{ view: 'graph', scope: 'external', weight: 'rate' },
	call_fn,
	{ in_rpcd: true, cfg: cursor(), lines: sample_lines_t2, raw_neigh: '', ct_max: 65536, mono: 303.0, hosts_map: {} }
);
assert_eq(rpcd_r1.rate_ready, false, 'rpcd mem pass 1 rate_ready false');
assert_eq(rpcd_r2.rate_ready, true, 'rpcd mem pass 2 rate_ready true');
let rpcd_fake = filter(rpcd_r2.graph.right, n => n.fake_ip)[0];
assert_eq(rpcd_fake.rx_bps, 30000, 'rpcd in-memory rate matches 30000 B/s');
reset_connections_state();

fs.unlink(rate_tmp_path);
print('ALL_CONNECTIONS_TESTS_PASSED\n');
