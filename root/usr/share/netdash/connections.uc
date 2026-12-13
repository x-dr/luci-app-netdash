'use strict';

import * as fs from 'fs';
import { cursor } from 'uci';
import {
	is_valid_ipv4,
	ipv4_to_int,
	is_fake_ip,
	canon_ip,
	format_display_ip,
	normalize_mac
} from './iputil.uc';
import { collect_router_ips } from './wan.uc';
import { read_dhcp_leases, read_host_hints, parse_hosts_file } from './hosts.uc';
import {
	service_label,
	parse_rate_state_tsv,
	serialize_rate_state_tsv,
	compute_single_flow_rate,
	create_graph_accumulator
} from './connections_graph.uc';

const RATE_STATE_PATH = '/tmp/netdash-conn-rate.tsv';
const MAX_RATE_TRACKED = 4096;
const META_CACHE_TTL = 10.0;

let mem_rate_state = null;
let mem_meta_cache = null;

function invalidate_connections_cache() {
	mem_meta_cache = null;
}

function reset_connections_state() {
	mem_rate_state = null;
	mem_meta_cache = null;
}

function read_num(path) {
	let v = fs.readfile(path);
	if (v == null) return null;
	let n = +trim(v);
	return n == n ? n : null;
}

function read_uptime() {
	let raw = fs.readfile('/proc/uptime');
	if (!raw) return null;
	let parts = split(trim(raw), /\s+/);
	return length(parts) ? +parts[0] : null;
}

function run_cmd(cmd) {
	let p = fs.popen(cmd, 'r');
	if (!p) return '';
	let out = '';
	while (true) {
		let chunk = p.read(65536);
		if (chunk == null) {
			if (fs.error() == 'Interrupted system call') continue;
			break;
		}
		if (!length(chunk)) break;
		out += chunk;
		if (length(out) > 1048576) break;
	}
	p.close();
	return out;
}

function classify_state(proto, raw_state, assured, unreplied) {
	if (proto == 'tcp') {
		if (raw_state == 'ESTABLISHED') return 'established';
		if (raw_state == 'SYN_SENT' || raw_state == 'SYN_RECV') return 'connecting';
		if (raw_state == 'TIME_WAIT' || raw_state == 'CLOSE_WAIT' || raw_state == 'FIN_WAIT' || raw_state == 'LAST_ACK' || raw_state == 'CLOSE')
			return 'closing';
		return unreplied ? 'connecting' : 'other';
	}
	if (proto == 'udp') {
		if (assured) return 'established';
		if (unreplied) return 'connecting';
		return 'established';
	}
	return 'other';
}

function parse_conntrack_detail(line) {
	if (type(line) != 'string')
		return null;
	let tline = trim(line);
	if (!length(tline))
		return null;
	let parts = split(tline, /\s+/);
	let plen = length(parts);
	if (plen < 10)
		return null;

	let family = parts[0];
	let proto = lc(parts[2] ?? '');
	let ttl = +(parts[4] ?? 0);
	let raw_state = '';
	let idx = 5;
	if (proto == 'tcp' && idx < plen && substr(parts[idx], 0, 4) != 'src=') {
		raw_state = uc(parts[idx]);
		idx++;
	}

	let s1 = null, d1 = null, sp1 = null, dp1 = null, b1 = 0;
	let s2 = null, d2 = null, b2 = 0;
	let has_bytes = false;
	let assured = false, unreplied = false, offload = false;

	for (let i = idx; i < plen; i++) {
		let tok = parts[i];
		if (tok == '[ASSURED]') { assured = true; continue; }
		if (tok == '[UNREPLIED]') { unreplied = true; continue; }
		if (tok == '[HW_OFFLOAD]' || tok == '[OFFLOAD]') { offload = true; continue; }
		let p4 = substr(tok, 0, 4);
		if (p4 == 'src=') {
			if (s1 == null) s1 = substr(tok, 4);
			else if (s2 == null) s2 = substr(tok, 4);
		} else if (p4 == 'dst=') {
			if (d1 == null) d1 = substr(tok, 4);
			else if (d2 == null) d2 = substr(tok, 4);
		} else {
			let p6 = substr(tok, 0, 6);
			if (p6 == 'sport=') {
				if (sp1 == null) sp1 = +substr(tok, 6);
			} else if (p6 == 'dport=') {
				if (dp1 == null) dp1 = +substr(tok, 6);
			} else if (p6 == 'bytes=') {
				has_bytes = true;
				if (s2 == null) b1 = +substr(tok, 6) || 0;
				else b2 = +substr(tok, 6) || 0;
			}
		}
	}

	if (!s1 || !d1)
		return null;

	return {
		family, proto, ttl, raw_state,
		s1, d1, sp1, dp1, s2, d2,
		b1, b2, has_bytes, assured, unreplied, offload,
		state_group: classify_state(proto, raw_state, assured, unreplied)
	};
}

function load_hosts_map() {
	return parse_hosts_file(fs.readfile('/etc/hosts'));
}

function query_connections(req, call_fn, opts) {
	req = req ?? {};
	opts = opts ?? {};

	let filter_ip = type(req.ip) == 'string' ? trim(req.ip) : '';
	let filter_proto = type(req.proto) == 'string' ? lc(trim(req.proto)) : '';
	let filter_state = type(req.state) == 'string' ? lc(trim(req.state)) : '';
	let filter_q = type(req.q) == 'string' ? lc(trim(req.q)) : '';
	let group_by = (req.group_by == 'ip_port' || req.group_by == 'subnet') ? req.group_by : 'ip';
	let scope = req.scope == 'all' ? 'all' : 'external';
	let weight = (req.weight == 'count' || req.weight == 'bytes') ? req.weight : 'rate';
	let view_mode = (req.view == 'graph' || req.view == 'list') ? req.view : 'both';
	let want_graph = view_mode != 'list';
	let want_list = view_mode != 'graph';
	let limit = +(req.limit ?? 200);
	if (limit != limit || limit < 10) limit = 200;
	if (limit > 500) limit = 500;

	let mono = opts.mono ?? read_uptime();

	// Per-call IP canonicalization / display memoization
	let canon_cache = {};
	let disp_cache = {};
	function canon_fast(ip) {
		if (type(ip) != 'string' || !length(ip)) return '';
		let c = canon_cache[ip];
		if (c == null) {
			c = canon_ip(ip);
			canon_cache[ip] = c;
		}
		return c;
	}
	function disp_fast(ip) {
		if (type(ip) != 'string' || !length(ip)) return '';
		let d = disp_cache[ip];
		if (d == null) {
			d = format_display_ip(ip);
			disp_cache[ip] = d;
		}
		return d;
	}

	let can_cache_meta = !!opts.in_rpcd &&
		!exists(opts, 'lines') &&
		!exists(opts, 'raw_neigh') &&
		!exists(opts, 'hosts_map') &&
		!exists(opts, 'lease_files') &&
		!exists(opts, 'cfg');

	let router_ips, lan_primary_ip, ip_map, hosts_map;

	if (can_cache_meta && mem_meta_cache && mono != null &&
		(mono - mem_meta_cache.mono) >= 0 && (mono - mem_meta_cache.mono) < META_CACHE_TTL) {
		router_ips = mem_meta_cache.router_ips;
		lan_primary_ip = mem_meta_cache.lan_primary_ip;
		ip_map = mem_meta_cache.ip_map;
		hosts_map = mem_meta_cache.hosts_map;
	} else {
		let cfg = opts.cfg ?? cursor();

		// Custom device metadata
		let custom_by_mac = {};
		cfg.foreach('netdash', 'device', (s) => {
			let nm = normalize_mac(s.mac);
			if (!nm) return;
			custom_by_mac[nm] = {
				name: (type(s.name) == 'string' && length(trim(s.name))) ? trim(s.name) : null,
				icon: (type(s.icon) == 'string' && length(trim(s.icon))) ? trim(s.icon) : null
			};
		});

		// LAN devices, subnets & router self IPs
		let dump = call_fn('network.interface', 'dump', {});
		let dump_list = type(dump.interface) == 'array' ? dump.interface : [];
		router_ips = collect_router_ips(dump_list);
		router_ips['127.0.0.1'] = true;
		router_ips['0000:0000:0000:0000:0000:0000:0000:0001'] = true;

		let lan_subnets = [];
		let lan_devs = {};
		let router_macs = {};
		lan_primary_ip = null;
		for (let item in dump_list) {
			let iname = item?.interface;
			let ldev = item?.l3_device ?? item?.device;
			if (iname != 'lan' && !(type(ldev) == 'string' && substr(ldev, 0, 3) == 'br-'))
				continue;
			if (type(ldev) == 'string' && length(ldev)) {
				lan_devs[ldev] = true;
				let lmac = normalize_mac(fs.readfile('/sys/class/net/' + ldev + '/address'));
				if (lmac) router_macs[lmac] = true;
			}
			for (let a in (item?.['ipv4-address'] ?? [])) {
				if (!lan_primary_ip && is_valid_ipv4(a?.address))
					lan_primary_ip = a.address;
				let base = ipv4_to_int(a?.address);
				let plen = type(a?.mask) == 'int' ? a.mask : 24;
				if (base != null && plen >= 0 && plen <= 32) {
					let shift_bits = 32 - plen;
					push(lan_subnets, { base: base >> shift_bits, shift: shift_bits });
				}
			}
		}

		function in_lan_subnet(ip) {
			let v = ipv4_to_int(ip);
			if (v == null) return false;
			for (let s in lan_subnets) {
				if ((v >> s.shift) == s.base) return true;
			}
			return false;
		}

		ip_map = {};
		let verified_macs = {};
		let raw_neigh = exists(opts, 'raw_neigh') ? opts.raw_neigh : run_cmd('ip neigh show 2>/dev/null');
		hosts_map = opts.hosts_map ?? load_hosts_map();
		let host_opts = {
			in_rpcd: !!opts.in_rpcd,
			lease_files: opts.lease_files,
			raw_neigh,
			hosts_map
		};
		let leases = read_dhcp_leases(cfg, call_fn, host_opts);
		for (let lease in (leases.dhcp_leases ?? [])) {
			let lmac = normalize_mac(lease?.macaddr);
			if (!lmac || !lease?.ipaddr || router_macs[lmac]) continue;
			verified_macs[lmac] = true;
			let k = canon_fast(lease.ipaddr);
			if (length(k) && !router_ips[k]) {
				let cust = custom_by_mac[lmac];
				ip_map[k] = {
					ip: disp_fast(lease.ipaddr),
					mac: lmac,
					name: cust?.name ?? lease.hostname ?? lmac,
					icon: cust?.icon ?? null
				};
			}
		}

		let hints = read_host_hints(cfg, call_fn, {
			in_rpcd: !!opts.in_rpcd,
			leases_by_mac: leases.by_mac,
			raw_neigh,
			hosts_map
		});
		for (let line in split(raw_neigh ?? '', '\n')) {
			let m = match(line, /^([0-9a-fA-F:.]+)\s+dev\s+([A-Za-z0-9_.:-]+).*lladdr\s+([0-9a-fA-F:]{17})/);
			if (!m || (length(keys(lan_devs)) && !lan_devs[m[2]])) continue;
			let lmac = normalize_mac(m[3]);
			if (!lmac || router_macs[lmac]) continue;
			verified_macs[lmac] = true;
			let k = canon_fast(m[1]);
			if (length(k) && !router_ips[k] && !ip_map[k]) {
				let cust = custom_by_mac[lmac];
				let hname = hints[lmac]?.name ?? hints[uc(lmac)]?.name ?? null;
				ip_map[k] = { ip: disp_fast(m[1]), mac: lmac, name: cust?.name ?? hname ?? lmac, icon: cust?.icon ?? null };
			}
		}

		for (let mac, v in hints) {
			let lmac = normalize_mac(mac);
			if (!lmac || router_macs[lmac]) continue;
			let cust = custom_by_mac[lmac];
			let label = cust?.name ?? v?.name ?? lmac;
			for (let ip in (v?.ipaddrs ?? [])) {
				let k = canon_fast(ip);
				if (!length(k) || router_ips[k]) continue;
				if (!ip_map[k] && (verified_macs[lmac] || in_lan_subnet(ip)))
					ip_map[k] = { ip: disp_fast(ip), mac: lmac, name: label, icon: cust?.icon ?? null };
				else if (ip_map[k] && ip_map[k].name == lmac)
					ip_map[k].name = label;
			}
			for (let ip6 in (v?.ip6addrs ?? [])) {
				let k = canon_fast(ip6);
				if (!length(k) || router_ips[k] || !verified_macs[lmac]) continue;
				if (!ip_map[k])
					ip_map[k] = { ip: disp_fast(ip6), mac: lmac, name: label, icon: cust?.icon ?? null };
			}
		}

		if (can_cache_meta && mono != null) {
			mem_meta_cache = { mono, router_ips, lan_primary_ip, ip_map, hosts_map };
		}
	}

	let filter_ip_canon = (length(filter_ip) && filter_ip != '__router__') ? canon_fast(filter_ip) : '';
	let filter_mac = length(filter_ip_canon)
		? (ip_map[filter_ip_canon]?.mac ?? normalize_mac(filter_ip))
		: null;

	// Live per-flow rate state (in-memory inside persistent rpcd VM; file TSV fallback otherwise)
	let use_mem_rate = !!opts.in_rpcd && !opts.rate_state_path;
	let rate_path = opts.rate_state_path ?? RATE_STATE_PATH;
	let rate_tmp = rate_path + '.new';
	let prev_state = null;
	if (want_graph || want_list) {
		if (use_mem_rate) {
			prev_state = mem_rate_state;
		} else {
			let raw_st = fs.readfile(rate_path);
			if (raw_st) prev_state = parse_rate_state_tsv(raw_st);
		}
	}
	let dt = (prev_state && mono != null) ? (mono - prev_state.mono) : null;
	let rate_ready = (dt != null && dt >= 0.4 && dt <= 15.0);
	let save_rate = (mono != null && (dt == null || dt < 0 || dt >= 0.4));
	let next_flows = {};
	let next_flows_cnt = 0;
	let next_truncated = false;

	let graph_acc = want_graph ? create_graph_accumulator({
		group_by, scope, weight, router_ips, ip_map, hosts_map,
		single_device: length(filter_ip) > 0
	}) : null;

	let summary = {
		total: 0,
		max: opts.ct_max ?? read_num('/proc/sys/net/netfilter/nf_conntrack_max'),
		tcp: 0,
		tcp_established: 0,
		tcp_closing: 0,
		udp: 0,
		udp_assured: 0,
		other: 0,
		matched: 0,
		fake_ip_count: 0
	};
	let dev_counts = {};
	let items = [];

	function process_line(line) {
		let d = parse_conntrack_detail(line);
		if (!d) return;

		summary.total++;
		if (d.proto == 'tcp') {
			summary.tcp++;
			if (d.state_group == 'established') summary.tcp_established++;
			else if (d.state_group == 'closing') summary.tcp_closing++;
		} else if (d.proto == 'udp') {
			summary.udp++;
			if (d.assured) summary.udp_assured++;
		} else {
			summary.other++;
		}

		let s1c = canon_fast(d.s1);
		let d1c = canon_fast(d.d1);
		let s2c = d.s2 ? canon_fast(d.s2) : '';

		let m_s1 = ip_map[s1c];
		let m_d1 = ip_map[d1c];
		let m_s2 = length(s2c) ? ip_map[s2c] : null;

		let dev_info = null;
		let is_router = false;
		let remote_canon = d1c;
		let remote_disp = disp_fast(d.d1);
		let remote_port = d.dp1;
		let local_ip = disp_fast(d.s1);
		let local_port = d.sp1;
		let rx_bytes = d.b2;
		let tx_bytes = d.b1;

		if (m_s1) {
			dev_info = m_s1;
		} else if (m_d1 || m_s2) {
			dev_info = m_d1 ?? m_s2;
			remote_canon = s1c;
			remote_disp = disp_fast(d.s1);
			remote_port = d.sp1;
			local_ip = dev_info.ip;
			local_port = d.dp1;
			rx_bytes = d.b1;
			tx_bytes = d.b2;
		} else if (router_ips[s1c]) {
			is_router = true;
		} else if (router_ips[d1c]) {
			is_router = true;
			remote_canon = s1c;
			remote_disp = disp_fast(d.s1);
			remote_port = d.sp1;
			local_ip = disp_fast(d.d1);
			local_port = d.dp1;
			rx_bytes = d.b1;
			tx_bytes = d.b2;
		} else if (is_fake_ip(s1c)) {
			// Local proxy TUN (e.g. mihomo/sing-box 198.18.0.x) belongs to router traffic
			is_router = true;
		}

		let dev_key = is_router ? '__router__' : (dev_info ? (dev_info.mac || dev_info.ip) : s1c);
		let dev_name = is_router ? '路由器自身' : (dev_info?.name ?? local_ip);
		let dev_ip = is_router ? (lan_primary_ip ?? local_ip) : (dev_info?.ip ?? local_ip);
		let dev_mac = dev_info?.mac ?? null;
		let dev_icon = is_router ? 'router' : (dev_info?.icon ?? null);

		// Device pill tally (before per-device filter)
		if (!dev_counts[dev_key]) {
			dev_counts[dev_key] = {
				id: dev_key,
				name: dev_name,
				ip: dev_ip,
				mac: dev_mac,
				icon: dev_icon,
				is_router,
				count: 0
			};
		}
		dev_counts[dev_key].count++;

		let fake = is_fake_ip(remote_canon);
		if (fake) summary.fake_ip_count++;

		// Live rate calculation
		let fkey = d.proto + '|' + s1c + '|' + (d.sp1 ?? '') + '|' + d1c + '|' + (d.dp1 ?? '');
		if (save_rate && d.has_bytes) {
			if (next_flows_cnt < MAX_RATE_TRACKED) {
				next_flows[fkey] = [rx_bytes, tx_bytes];
				next_flows_cnt++;
			} else {
				next_truncated = true;
			}
		}
		let rx_bps = 0, tx_bps = 0;
		if (rate_ready && d.has_bytes) {
			let rp = compute_single_flow_rate(fkey, rx_bytes, tx_bytes, prev_state.flows, prev_state.truncated, dt);
			rx_bps = rp[0];
			tx_bps = rp[1];
		}

		// Filters
		if (length(filter_ip)) {
			if (filter_ip == '__router__') {
				if (!is_router) return;
			} else {
				let match_dev = (dev_key == filter_ip) || (dev_mac && filter_mac && dev_mac == filter_mac) ||
					(s1c == filter_ip_canon) || (d1c == filter_ip_canon) || (s2c == filter_ip_canon);
				if (!match_dev) return;
			}
		}
		if (length(filter_proto) && filter_proto != 'all') {
			if (filter_proto == 'other') {
				if (d.proto == 'tcp' || d.proto == 'udp') return;
			} else if (d.proto != filter_proto) {
				return;
			}
		}
		if (length(filter_state) && filter_state != 'all') {
			if (d.state_group != filter_state) return;
		}
		let svc = service_label(d.proto, remote_port);
		if (length(filter_q)) {
			let hay = lc(dev_name + ' ' + local_ip + ' ' + remote_disp + ' ' + (remote_port ?? '') + ' ' + svc + (fake ? ' fake-ip fakeip' : ''));
			if (index(hay, filter_q) < 0) return;
		}

		summary.matched++;
		let total_bytes = rx_bytes + tx_bytes;

		if (graph_acc) {
			graph_acc.add({
				dev_key, dev_name, dev_ip, dev_mac, dev_icon, is_router,
				remote_canon, remote_disp, remote_port,
				proto: d.proto, state_group: d.state_group, raw_state: d.raw_state,
				offload: d.offload, svc,
				bytes: total_bytes, rx_bytes, tx_bytes, rx_bps, tx_bps
			});
		}

		if (want_list) {
			push(items, {
				proto: d.proto,
				state: d.raw_state || (d.assured ? 'ASSURED' : (d.unreplied ? 'UNREPLIED' : 'ACTIVE')),
				state_group: d.state_group,
				device: dev_name,
				device_ip: dev_ip,
				device_mac: dev_mac,
				src: local_ip,
				sport: local_port,
				dst: remote_disp,
				dport: remote_port,
				service: svc,
				fake_ip: fake,
				offload: d.offload,
				ttl: d.ttl,
				rx_bytes,
				tx_bytes,
				bytes: total_bytes,
				rx_bps: int(rx_bps + 0.5),
				tx_bps: int(tx_bps + 0.5),
				bps: int(rx_bps + tx_bps + 0.5)
			});
		}
	}

	if (type(opts.lines) == 'array') {
		for (let line in opts.lines)
			process_line(line);
	} else {
		let ct = fs.open('/proc/net/nf_conntrack', 'r');
		if (ct) {
			let line;
			while ((line = ct.read('line')) != null && length(line))
				process_line(line);
			ct.close();
		}
	}

	if (save_rate && !opts.no_write_rate) {
		if (use_mem_rate) {
			mem_rate_state = { mono, truncated: next_truncated, flows: next_flows };
		} else if (fs.writefile(rate_tmp, serialize_rate_state_tsv(mono, next_truncated, next_flows))) {
			fs.rename(rate_tmp, rate_path);
		}
	}

	let devices = values(dev_counts);
	sort(devices, (a, b) => {
		if (a.is_router != b.is_router) return a.is_router ? 1 : -1;
		if (b.count != a.count) return b.count - a.count;
		return (a.name ?? '') < (b.name ?? '') ? -1 : 1;
	});

	if (want_list) {
		sort(items, (a, b) => {
			if (b.bps != a.bps) return b.bps - a.bps;
			if (b.bytes != a.bytes) return b.bytes - a.bytes;
			return (a.dst ?? '') < (b.dst ?? '') ? -1 : 1;
		});
		if (length(items) > limit)
			items = slice(items, 0, limit);
	}

	return {
		total: summary.total,
		max: summary.max,
		tcp: summary.tcp,
		tcp_established: summary.tcp_established,
		tcp_closing: summary.tcp_closing,
		udp: summary.udp,
		udp_assured: summary.udp_assured,
		other: summary.other,
		matched: summary.matched,
		fake_ip_count: summary.fake_ip_count,
		rate_ready,
		devices: slice(devices, 0, 16),
		items: want_list ? items : [],
		graph: graph_acc ? graph_acc.finish({ rate_ready }) : { left: [], right: [], links: [], meta: {} }
	};
}

export {
	parse_conntrack_detail,
	query_connections,
	invalidate_connections_cache,
	reset_connections_state
};
