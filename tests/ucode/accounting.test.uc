'use strict';

import {
	adaptive_conntrack_interval,
	parse_conntrack_line,
	sample_conntrack_flow,
	prune_conntrack_flows,
	process_conntrack_lines,
	parse_nlbw_json,
	build_daily_views
} from '../../root/usr/share/netdash/accounting.uc';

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

// 1. Adaptive load shedding thresholds (>3500 -> 6s, >6000 -> 9s)
assert_eq(adaptive_conntrack_interval(1200, 3), 3, '<=3500 keeps 3s');
assert_eq(adaptive_conntrack_interval(3500, 3), 3, '3500 keeps 3s');
assert_eq(adaptive_conntrack_interval(3501, 3), 6, '>3500 drops to 6s');
assert_eq(adaptive_conntrack_interval(6000, 3), 6, '6000 stays 6s');
assert_eq(adaptive_conntrack_interval(6001, 3), 9, '>6000 drops to 9s');
assert_eq(adaptive_conntrack_interval(100, 10), 10, 'respects larger base interval');

// 2. parse_conntrack_line (IPv4, IPv6, HW_OFFLOAD)
let v4_line = 'ipv4     2 tcp      6 431999 ESTABLISHED src=192.168.1.10 dst=1.1.1.1 sport=54321 dport=443 packets=10 bytes=1200 src=1.1.1.1 dst=112.94.4.58 sport=443 dport=54321 packets=20 bytes=24000 [ASSURED] [HW_OFFLOAD] mark=0 use=2';
let p4 = parse_conntrack_line(v4_line);
assert_eq(p4.proto, 'tcp', 'v4 proto');
assert_eq(p4.s1, '192.168.1.10', 'v4 s1');
assert_eq(p4.d1, '1.1.1.1', 'v4 d1');
assert_eq(p4.sp1, '54321', 'v4 sp1');
assert_eq(p4.dp1, '443', 'v4 dp1');
assert_eq(p4.b1, 1200, 'v4 b1');
assert_eq(p4.b2, 24000, 'v4 b2');
assert_eq(p4.hw_offload, true, 'v4 hw_offload');

// 3. sample_conntrack_flow: warmup, new-flow spike cap, reset, non-negative
let baselines = {};
let d0 = sample_conntrack_flow(baselines, 'f1', 18000000000, 200000000, 10, { warmup: true });
assert_eq(d0[0], 0, 'warmup rx=0');
assert_eq(d0[1], 0, 'warmup tx=0');

let d1 = sample_conntrack_flow(baselines, 'f1', 18000001000, 200000500, 13, { warmup: false });
assert_eq(d1[0], 1000, 'delta rx');
assert_eq(d1[1], 500, 'delta tx');

// New short-lived flow after warmup: modest bytes counted, huge stale bytes capped
let d_new = sample_conntrack_flow(baselines, 'short', 50000, 8000, 16, { warmup: false });
assert_eq(d_new[0], 50000, 'new modest flow rx counted');
assert_eq(d_new[1], 8000, 'new modest flow tx counted');

let d_spike = sample_conntrack_flow(baselines, 'huge', 5000000000, 100, 16, { warmup: false });
assert_eq(d_spike[0], 0, 'new flow exceeding spike cap rejected');
assert_eq(d_spike[1], 100, 'non-spiking direction still counted');

// Counter reset never negative
let d_reset = sample_conntrack_flow(baselines, 'f1', 400, 200000700, 19, { warmup: false });
assert_eq(d_reset[0], 400, 'reset direction uses post-reset bytes');
assert_eq(d_reset[1], 200, 'unaffected direction computes normal delta');

// 4. Prune expired & capped baselines
prune_conntrack_flows(baselines, 200);
assert_eq(length(keys(baselines)), 0, 'expired flows pruned after TTL');

for (let i = 0; i < 4100; i++)
	sample_conntrack_flow(baselines, 'm-' + i, 10, 10, 300, { warmup: true });
sample_conntrack_flow(baselines, 'active', 100, 50, 306, { warmup: true });
prune_conntrack_flows(baselines, 306);
assert(length(keys(baselines)) == 4097 && baselines.active != null, 'missing cache cap enforced while active kept');

// 5. process_conntrack_lines: LAN->WAN, DNAT WAN->LAN, IPv6, ignore LAN->LAN and router-self
let ctx_baselines = {};
let ctx_totals = {};
let ip_map = {
	'192.168.1.10': 'aa:bb:cc:dd:ee:01',
	'192.168.1.20': 'aa:bb:cc:dd:ee:02',
	'240e:0390:0001:0000:0000:0000:0000:0010': 'aa:bb:cc:dd:ee:01'
};
let self_ips = { '192.168.1.1': true };
let sample_lines = [
	// LAN -> WAN
	'ipv4 2 tcp 6 300 ESTABLISHED src=192.168.1.10 dst=1.1.1.1 sport=50000 dport=443 packets=5 bytes=1000 src=1.1.1.1 dst=112.94.4.58 sport=443 dport=50000 packets=8 bytes=5000 [ASSURED]',
	// WAN -> LAN (DNAT)
	'ipv4 2 udp 17 30 src=8.8.8.8 dst=112.94.4.58 sport=53 dport=40000 packets=2 bytes=3000 src=192.168.1.20 dst=8.8.8.8 sport=40000 dport=53 packets=1 bytes=400',
	// IPv6 LAN -> WAN
	'ipv6 10 tcp 6 300 ESTABLISHED src=240e:0390:0001:0000:0000:0000:0000:0010 dst=2606:4700:4700:0000:0000:0000:0000:1111 sport=60000 dport=443 packets=1 bytes=200 src=2606:4700:4700:0000:0000:0000:0000:1111 dst=240e:0390:0001:0000:0000:0000:0000:0010 sport=443 dport=60000 packets=2 bytes=800',
	// LAN -> Router (must ignore)
	'ipv4 2 tcp 6 300 ESTABLISHED src=192.168.1.10 dst=192.168.1.1 sport=51000 dport=80 packets=10 bytes=9999 src=192.168.1.1 dst=192.168.1.10 sport=80 dport=51000 packets=10 bytes=9999',
	// LAN -> LAN (must ignore)
	'ipv4 2 tcp 6 300 ESTABLISHED src=192.168.1.10 dst=192.168.1.20 sport=52000 dport=445 packets=10 bytes=8888 src=192.168.1.20 dst=192.168.1.10 sport=445 dport=52000 packets=10 bytes=8888'
];

// Warmup pass
let r_warm = process_conntrack_lines(sample_lines, {
	baselines: ctx_baselines,
	totals: ctx_totals,
	lan_ip_to_mac: ip_map,
	lan_self_ips: self_ips,
	mono: 100,
	warmup: true
});
assert_eq(r_warm.has_any_bytes, true, 'detected bytes');
assert_eq(ctx_totals['aa:bb:cc:dd:ee:01'].rx, 0, 'warmup totals zero');

// Second pass with incremented counters
let sample_lines_2 = [
	'ipv4 2 tcp 6 300 ESTABLISHED src=192.168.1.10 dst=1.1.1.1 sport=50000 dport=443 packets=15 bytes=2500 src=1.1.1.1 dst=112.94.4.58 sport=443 dport=50000 packets=28 bytes=15000 [ASSURED]',
	'ipv4 2 udp 17 30 src=8.8.8.8 dst=112.94.4.58 sport=53 dport=40000 packets=4 bytes=5000 src=192.168.1.20 dst=8.8.8.8 sport=40000 dport=53 packets=2 bytes=900',
	'ipv6 10 tcp 6 300 ESTABLISHED src=240e:0390:0001:0000:0000:0000:0000:0010 dst=2606:4700:4700:0000:0000:0000:0000:1111 sport=60000 dport=443 packets=3 bytes=600 src=2606:4700:4700:0000:0000:0000:0000:1111 dst=240e:0390:0001:0000:0000:0000:0000:0010 sport=443 dport=60000 packets=4 bytes=1800',
	'ipv4 2 tcp 6 300 ESTABLISHED src=192.168.1.10 dst=192.168.1.1 sport=51000 dport=80 packets=20 bytes=99999 src=192.168.1.1 dst=192.168.1.10 sport=80 dport=51000 packets=20 bytes=99999',
	'ipv4 2 tcp 6 300 ESTABLISHED src=192.168.1.10 dst=192.168.1.20 sport=52000 dport=445 packets=20 bytes=88888 src=192.168.1.20 dst=192.168.1.10 sport=445 dport=52000 packets=20 bytes=88888'
];
let r_t2 = process_conntrack_lines(sample_lines_2, {
	baselines: ctx_baselines,
	totals: ctx_totals,
	lan_ip_to_mac: ip_map,
	lan_self_ips: self_ips,
	mono: 103,
	warmup: false
});
// client 01: v4 rx=10000, tx=1500; v6 rx=1000, tx=400 => rx=11000, tx=1900
assert_eq(r_t2.step_deltas['aa:bb:cc:dd:ee:01'][0], 11000, 'client 01 v4+v6 rx');
assert_eq(r_t2.step_deltas['aa:bb:cc:dd:ee:01'][1], 1900, 'client 01 v4+v6 tx');
// client 02 (DNAT): rx=2000, tx=500
assert_eq(r_t2.step_deltas['aa:bb:cc:dd:ee:02'][0], 2000, 'client 02 DNAT rx');
assert_eq(r_t2.step_deltas['aa:bb:cc:dd:ee:02'][1], 500, 'client 02 DNAT tx');

// 6. parse_nlbw_json
let nlbw = parse_nlbw_json('{"columns":["mac","rx_bytes","tx_bytes"],"data":[["AA:BB:CC:DD:EE:01",100,200],["AA:BB:CC:DD:EE:01",50,25],["00:00:00:00:00:00",999,999]]}');
assert_eq(nlbw['aa:bb:cc:dd:ee:01'].rx, 150, 'nlbw rx summed');
assert_eq(nlbw['aa:bb:cc:dd:ee:01'].tx, 225, 'nlbw tx summed');
assert_eq(nlbw['00:00:00:00:00:00'], null, 'zero mac skipped');

// 7. build_daily_views
let dv = build_daily_views({}, 1765632000);
assert_eq(length(dv.dates), 7, '7 date buckets');
assert_eq(length(dv.home_daily), 7, '7 daily buckets');
assert_eq(length(dv.home_hourly), 24, '24 hourly buckets');

print('ALL_ACCOUNTING_TESTS_PASSED\n');
