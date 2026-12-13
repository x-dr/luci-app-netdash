'use strict';

import * as fs from 'fs';
import { __set_mock_uci, cursor } from 'uci';
import {
	normalize_any_mac,
	parse_dnsmasq_leases,
	parse_odhcpd_ipv4_leases,
	parse_ethers,
	parse_hosts_file,
	read_dhcp_leases,
	read_host_hints
} from '../../root/usr/share/netdash/hosts.uc';
import { parse_proc_if_inet6 } from '../../root/usr/share/netdash/wan.uc';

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

// 1. normalize_any_mac supports colon, hyphen, and bare 12-hex odhcpd format
assert_eq(normalize_any_mac('AABBCCDDEE01'), 'aa:bb:cc:dd:ee:01', '12-hex odhcpd MAC normalized');
assert_eq(normalize_any_mac('AA-BB-CC-DD-EE-02'), 'aa:bb:cc:dd:ee:02', 'hyphen MAC normalized');
assert_eq(normalize_any_mac('invalid'), null, 'invalid MAC rejected');

// 2. parse_dnsmasq_leases skips expired, handles infinite (0) and wildcard (*) hostname
let raw_leases =
	(NOW + 3600) + ' aa:bb:cc:dd:ee:01 192.168.1.10 MacBook 01:aa\n' +
	'0 aa:bb:cc:dd:ee:02 192.168.1.20 * *\n' +
	(NOW - 10) + ' aa:bb:cc:dd:ee:03 192.168.1.30 ExpiredHost *\n';
let leases = parse_dnsmasq_leases(raw_leases, NOW);
assert_eq(length(leases), 2, '2 active dnsmasq leases parsed');
assert_eq(leases[0].macaddr, 'aa:bb:cc:dd:ee:01', 'lease 0 mac');
assert_eq(leases[0].hostname, 'MacBook', 'lease 0 hostname');
assert_eq(leases[0].expires, 3600, 'lease 0 remaining seconds');
assert_eq(leases[1].hostname, null, 'wildcard hostname becomes null');
assert_eq(leases[1].expires, 0, 'infinite lease stays 0');

// 3. parse_odhcpd_ipv4_leases handles bare 12-hex MAC
let od = parse_odhcpd_ipv4_leases({
	device: {
		'br-lan': {
			leases: [
				{ mac: 'aabbccddeeff', address: '192.168.1.55', hostname: 'TVBox', valid: 1800 }
			]
		}
	}
});
assert_eq(length(od), 1, '1 odhcpd ipv4 lease parsed');
assert_eq(od[0].macaddr, 'aa:bb:cc:dd:ee:ff', 'odhcpd mac normalized');
assert_eq(od[0].hostname, 'TVBox', 'odhcpd hostname');

// 4. parse_ethers & parse_hosts_file
let eth = parse_ethers('AA:BB:CC:DD:EE:05 192.168.1.5\nAA:BB:CC:DD:EE:06 Printer # office\n');
assert_eq(eth['aa:bb:cc:dd:ee:05'].ip, '192.168.1.5', 'ethers IP parsed');
assert_eq(eth['aa:bb:cc:dd:ee:06'].name, 'Printer', 'ethers hostname parsed');

let hf = parse_hosts_file('127.0.0.1 localhost\n192.168.1.88 NAS-Box\n240e:390::88 nas6\n');
assert_eq(hf['127.0.0.1'], null, 'localhost ignored');
assert_eq(hf['192.168.1.88'], 'NAS-Box', 'IPv4 host parsed');

// 5. read_dhcp_leases + read_host_hints with in_rpcd:true NEVER calls luci-rpc
let tmp_lease = '/tmp/netdash-hosts-test-' + NOW + '.leases';
let tmp_ethers = '/tmp/netdash-hosts-test-' + NOW + '.ethers';
let tmp_hosts = '/tmp/netdash-hosts-test-' + NOW + '.hosts';
fs.writefile(tmp_lease, (NOW + 1200) + ' aa:bb:cc:dd:ee:11 192.168.1.111 Phone *\n');
fs.writefile(tmp_ethers, 'aa:bb:cc:dd:ee:12 Camera\n');
fs.writefile(tmp_hosts, '192.168.1.113 Proxmox\n');

__set_mock_uci({
	dhcp: {
		h1: { '.type': 'host', mac: 'aa:bb:cc:dd:ee:10', ip: '192.168.1.110', name: 'StaticMac' }
	}
});

let forbidden_called = false;
let safe_call = (obj, method) => {
	if (obj == 'luci-rpc' || obj == 'iwinfo')
		forbidden_called = true;
	if (obj == 'dhcp' && method == 'ipv4leases') {
		return {
			device: {
				'br-lan': {
					leases: [{ mac: 'aabbccddee14', address: '192.168.1.114', hostname: 'OdhcpClient', valid: 600 }]
				}
			}
		};
	}
	return {};
};

let lr = read_dhcp_leases(cursor(), safe_call, {
	in_rpcd: true,
	now: NOW,
	lease_files: [tmp_lease]
});
assert_eq(forbidden_called, false, 'read_dhcp_leases in_rpcd never calls luci-rpc');
assert_eq(lr.by_mac['aa:bb:cc:dd:ee:11'].hostname, 'Phone', 'dnsmasq lease loaded');
assert_eq(lr.by_mac['aa:bb:cc:dd:ee:14'].hostname, 'OdhcpClient', 'odhcpd lease merged');

let hr = read_host_hints(cursor(), safe_call, {
	in_rpcd: true,
	leases_by_mac: lr.by_mac,
	ethers_path: tmp_ethers,
	hosts_path: tmp_hosts,
	raw_neigh: '192.168.1.113 dev br-lan lladdr aa:bb:cc:dd:ee:13 REACHABLE\n'
});
assert_eq(forbidden_called, false, 'read_host_hints in_rpcd never calls luci-rpc');
assert_eq(hr['aa:bb:cc:dd:ee:10'].name, 'StaticMac', 'UCI dhcp.host hint');
assert_eq(hr['aa:bb:cc:dd:ee:11'].name, 'Phone', 'dnsmasq lease hint');
assert_eq(hr['aa:bb:cc:dd:ee:12'].name, 'Camera', '/etc/ethers hint');
assert_eq(hr['aa:bb:cc:dd:ee:13'].name, 'Proxmox', '/etc/hosts + neigh hint');
assert_eq(hr['aa:bb:cc:dd:ee:14'].name, 'OdhcpClient', 'odhcpd lease hint');

fs.unlink(tmp_lease);
fs.unlink(tmp_ethers);
fs.unlink(tmp_hosts);

// 6. parse_proc_if_inet6 selects preferred global IPv6 without spawning ip(8)
let proc_v6 =
	'fe80000000000000be2411fffeb61cc9 02 40 20 80 eth0\n' +
	'240e0390000100000000000000000099 05 40 00 20 pppoe-wan\n' +
	'240e0390000100000000000000000001 05 40 00 80 pppoe-wan\n' +
	'240e03900001000000000000000000aa 05 40 00 01 pppoe-wan\n';
let v6_map = parse_proc_if_inet6(proc_v6, { 'pppoe-wan': true });
assert_eq(v6_map['pppoe-wan'], '240e:390:1::1', 'prefers non-deprecated non-temporary global IPv6');
assert_eq(v6_map['eth0'], null, 'link-local and untargeted devices excluded');

print('ALL_HOSTS_TESTS_PASSED\n');
