'use strict';

import * as fs from 'fs';
import { canon_ip, is_valid_ipv4, format_display_ip, normalize_mac } from './iputil.uc';

// Native DHCP lease and host-hint reader (dnsmasq leasefile, odhcpd ubus, UCI dhcp.host, /etc/ethers, /etc/hosts).
// Avoids calling rpcd-hosted `luci-rpc` over ubus from inside rpcd-mod-ucode, which deadlocks rpcd's single-threaded uloop.

function normalize_any_mac(raw) {
	if (type(raw) != 'string')
		return null;
	let s = lc(trim(raw));
	if (length(s) == 12 && match(s, /^[0-9a-f]{12}$/)) {
		s = substr(s, 0, 2) + ':' + substr(s, 2, 2) + ':' + substr(s, 4, 2) + ':' +
			substr(s, 6, 2) + ':' + substr(s, 8, 2) + ':' + substr(s, 10, 2);
	}
	return normalize_mac(s);
}

function parse_dnsmasq_leases(raw, now_ts) {
	let out = [];
	if (type(raw) != 'string' || !length(raw))
		return out;
	let now = now_ts ?? time();
	for (let line in split(raw, '\n')) {
		let t = trim(line);
		if (!length(t))
			continue;
		let cols = split(t, /\s+/);
		if (length(cols) < 4)
			continue;
		let exp_ts = +cols[0];
		if (exp_ts != exp_ts)
			continue;
		if (exp_ts > 0 && exp_ts <= now)
			continue;
		let mac = normalize_any_mac(cols[1]);
		let ip = cols[2];
		if (!mac || !is_valid_ipv4(ip))
			continue;
		let host = (cols[3] && cols[3] != '*') ? cols[3] : null;
		push(out, {
			macaddr: mac,
			ipaddr: ip,
			hostname: host,
			expires: exp_ts == 0 ? 0 : (exp_ts - now)
		});
	}
	return out;
}

function parse_odhcpd_ipv4_leases(res) {
	let out = [];
	if (type(res?.device) != 'object')
		return out;
	for (let dev, info in res.device) {
		for (let item in (info?.leases ?? [])) {
			let mac = normalize_any_mac(item?.mac);
			let ip = item?.address;
			if (!mac || !is_valid_ipv4(ip))
				continue;
			let host = (type(item?.hostname) == 'string' && length(trim(item.hostname)) && trim(item.hostname) != '*')
				? trim(item.hostname)
				: null;
			let valid = type(item?.valid) == 'int' ? item.valid : null;
			push(out, {
				macaddr: mac,
				ipaddr: ip,
				hostname: host,
				expires: valid != null && valid >= 0 ? valid : null,
				device: dev
			});
		}
	}
	return out;
}

function parse_ethers(raw) {
	let out = {};
	if (type(raw) != 'string' || !length(raw))
		return out;
	for (let line in split(raw, '\n')) {
		let h = index(line, '#');
		if (h >= 0) line = substr(line, 0, h);
		let t = trim(line);
		if (!length(t))
			continue;
		let cols = split(t, /\s+/);
		if (length(cols) < 2)
			continue;
		let mac = normalize_any_mac(cols[0]);
		if (!mac)
			continue;
		let val = cols[1];
		let cur = out[mac] ?? { ip: null, name: null };
		if (is_valid_ipv4(val))
			cur.ip = val;
		else if (length(val) && !cur.name)
			cur.name = val;
		out[mac] = cur;
	}
	return out;
}

function parse_hosts_file(raw) {
	let out = {};
	if (type(raw) != 'string' || !length(raw))
		return out;
	for (let line in split(raw, '\n')) {
		let h = index(line, '#');
		if (h >= 0) line = substr(line, 0, h);
		let t = trim(line);
		if (!length(t))
			continue;
		let cols = split(t, /\s+/);
		if (length(cols) < 2)
			continue;
		let hk = canon_ip(cols[0]);
		let name = cols[1];
		if (!length(hk) || !length(name) || match(lc(name), /^(localhost|ip6-)/))
			continue;
		if (!out[hk])
			out[hk] = name;
	}
	return out;
}

function collect_lease_files(cfg, opts) {
	if (type(opts?.lease_files) == 'array')
		return opts.lease_files;
	let files = [];
	let seen = {};
	if (cfg) {
		cfg.foreach('dhcp', 'dnsmasq', (s) => {
			if (type(s.leasefile) == 'string' && length(trim(s.leasefile))) {
				let p = trim(s.leasefile);
				if (!seen[p]) {
					seen[p] = true;
					push(files, p);
				}
			}
		});
	}
	if (!seen['/tmp/dhcp.leases'])
		push(files, '/tmp/dhcp.leases');
	return files;
}

function read_dhcp_leases(cfg, call_fn, opts) {
	opts = opts ?? {};
	let now = opts.now ?? time();
	let by_mac = {};
	let list = [];

	let add_lease = (item) => {
		let mac = normalize_any_mac(item?.macaddr);
		if (!mac)
			return;
		let prev = by_mac[mac];
		if (!prev) {
			let entry = {
				macaddr: mac,
				ipaddr: item.ipaddr ?? null,
				hostname: item.hostname ?? null,
				expires: item.expires ?? null
			};
			by_mac[mac] = entry;
			push(list, entry);
		} else {
			if (!prev.ipaddr && item.ipaddr) prev.ipaddr = item.ipaddr;
			if (!prev.hostname && item.hostname) prev.hostname = item.hostname;
			if (prev.expires == null && item.expires != null) prev.expires = item.expires;
		}
	};

	for (let p in collect_lease_files(cfg, opts)) {
		let raw = fs.readfile(p);
		if (raw) {
			for (let item in parse_dnsmasq_leases(raw, now))
				add_lease(item);
		}
	}

	// odhcpd runs as an independent daemon on ubus (`dhcp`), safe to query even inside rpcd.
	if (call_fn && !opts.skip_odhcpd) {
		let od4 = call_fn('dhcp', 'ipv4leases', {});
		for (let item in parse_odhcpd_ipv4_leases(od4))
			add_lease(item);
	}

	// Backward-compatible fallback for external/unit-test callers only (NEVER inside rpcd).
	if (!opts.in_rpcd && !length(list) && call_fn) {
		let rpc_leases = call_fn('luci-rpc', 'getDHCPLeases', {});
		for (let item in (rpc_leases?.dhcp_leases ?? []))
			add_lease(item);
	}

	return {
		dhcp_leases: list,
		by_mac
	};
}

function add_unique(arr, val) {
	if (!val)
		return;
	for (let x in arr) {
		if (x == val)
			return;
	}
	push(arr, val);
}

function read_host_hints(cfg, call_fn, opts) {
	opts = opts ?? {};
	let hints = {};

	let ensure = (mac) => {
		if (!hints[mac])
			hints[mac] = { name: null, ipaddrs: [], ip6addrs: [] };
		return hints[mac];
	};

	let add_addr = (entry, addr) => {
		if (type(addr) != 'string' || !length(trim(addr)))
			return;
		let s = trim(addr);
		if (is_valid_ipv4(s))
			add_unique(entry.ipaddrs, s);
		else if (index(s, ':') >= 0)
			add_unique(entry.ip6addrs, format_display_ip(s));
	};

	// 1. UCI dhcp static hosts
	if (cfg) {
		cfg.foreach('dhcp', 'host', (s) => {
			let macs = type(s.mac) == 'array'
				? s.mac
				: (type(s.mac) == 'string' ? split(trim(s.mac), /\s+/) : []);
			let ip = (type(s.ip) == 'string' && length(trim(s.ip))) ? trim(s.ip) : null;
			let name = (type(s.name) == 'string' && length(trim(s.name))) ? trim(s.name) : null;
			for (let m in macs) {
				let nm = normalize_any_mac(m);
				if (!nm)
					continue;
				let e = ensure(nm);
				if (name && !e.name) e.name = name;
				if (ip) add_addr(e, ip);
			}
		});
	}

	// 2. Active DHCP leases
	let leases_map = opts.leases_by_mac;
	if (!leases_map)
		leases_map = read_dhcp_leases(cfg, call_fn, opts).by_mac;
	for (let mac, l in (leases_map ?? {})) {
		let nm = normalize_any_mac(mac);
		if (!nm)
			continue;
		let e = ensure(nm);
		if (l?.hostname && !e.name) e.name = l.hostname;
		if (l?.ipaddr) add_addr(e, l.ipaddr);
	}

	// 3. /etc/ethers
	let ethers_path = exists(opts, 'ethers_path') ? opts.ethers_path : '/etc/ethers';
	if (ethers_path) {
		let ethers = parse_ethers(fs.readfile(ethers_path));
		for (let mac, info in ethers) {
			let e = ensure(mac);
			if (info.name && !e.name) e.name = info.name;
			if (info.ip) add_addr(e, info.ip);
		}
	}

	// 4. Cross-reference /etc/hosts against known IPs & neighbors
	let hosts_path = exists(opts, 'hosts_path') ? opts.hosts_path : '/etc/hosts';
	let hosts_by_ip = opts.hosts_map ?? (hosts_path ? parse_hosts_file(fs.readfile(hosts_path)) : {});
	if (length(keys(hosts_by_ip))) {
		for (let mac, e in hints) {
			if (e.name)
				continue;
			for (let ip in e.ipaddrs) {
				let hn = hosts_by_ip[canon_ip(ip)];
				if (hn) {
					e.name = hn;
					break;
				}
			}
		}
		if (type(opts.raw_neigh) == 'string' && length(opts.raw_neigh)) {
			for (let line in split(opts.raw_neigh, '\n')) {
				let m = match(line, /^([0-9a-fA-F:.]+)\s+dev\s+[A-Za-z0-9_.:-]+.*lladdr\s+([0-9a-fA-F:]{17})/);
				if (!m)
					continue;
				let nm = normalize_any_mac(m[2]);
				if (!nm)
					continue;
				let hn = hosts_by_ip[canon_ip(m[1])];
				if (hn) {
					let e = ensure(nm);
					if (!e.name) e.name = hn;
					add_addr(e, m[1]);
				}
			}
		}
	}

	// 5. Backward-compatible fallback for external/unit-test callers only (NEVER inside rpcd).
	if (!opts.in_rpcd && call_fn) {
		let rpc_hints = call_fn('luci-rpc', 'getHostHints', {});
		for (let mac, v in (rpc_hints ?? {})) {
			let nm = normalize_any_mac(mac);
			if (!nm)
				continue;
			let e = ensure(nm);
			if (v?.name && !e.name) e.name = v.name;
			for (let ip in (v?.ipaddrs ?? [])) add_addr(e, ip);
			for (let ip6 in (v?.ip6addrs ?? [])) add_addr(e, ip6);
		}
	}

	return hints;
}

export {
	normalize_any_mac,
	parse_dnsmasq_leases,
	parse_odhcpd_ipv4_leases,
	parse_ethers,
	parse_hosts_file,
	read_dhcp_leases,
	read_host_hints
};
