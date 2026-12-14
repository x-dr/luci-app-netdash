'use strict';

import * as fs from 'fs';
import { cursor } from 'uci';
import {
	is_valid_ipv4,
	is_public_ipv4,
	is_link_local_ipv6,
	canon_ip,
	format_display_ip,
	normalize_mac
} from './iputil.uc';
import { discover_wans } from './wan.uc';
import { query_wireless } from './wifi.uc';
import { read_dhcp_leases, read_host_hints } from './hosts.uc';
import {
	clean_board_model,
	parse_cpu_stat,
	read_cpu_freq_mhz,
	collect_temperatures,
	collect_features,
	collect_ports,
	collect_usb_ports,
	collect_storage
} from './hardware.uc';
import {
	parse_nlbw_json,
	build_daily_views
} from './accounting.uc';
import {
	PUBLIC_IP_PATH,
	get_configured_urls,
	read_public_ip_cache,
	is_public_ip_running
} from './public_ip.uc';

const VERSION = '1.1.0';
const MAX_SNAPSHOT_CT_LINES = 12000;
const HISTORY_PATH = '/tmp/netdash-history.json';
const DAILY_RAM_PATH = '/tmp/netdash-daily.json';
const DAILY_FLASH_PATH = '/etc/netdash/daily-stats.json';

const STATE_RANK = {
	REACHABLE: 5,
	DELAY: 4,
	PROBE: 3,
	STALE: 2,
	PERMANENT: 1
};

function read_num(path) {
	let v = fs.readfile(path);
	if (v == null)
		return null;
	let s = trim(v);
	if (!length(s))
		return null;
	let n = +s;
	return n == n ? n : null;
}

function parse_json_safe(s) {
	if (type(s) != 'string' || !length(s))
		return null;
	try {
		return json(s);
	} catch (e) {
		return null;
	}
}

function run_cmd(cmd) {
	let p = fs.popen(cmd, 'r');
	if (!p)
		return '';
	let out = '';
	while (true) {
		let chunk = p.read(65536);
		if (chunk == null) {
			if (fs.error() == 'Interrupted system call')
				continue;
			break;
		}
		if (!length(chunk))
			break;
		out += chunk;
		if (length(out) > 2097152)
			break;
	}
	p.close();
	return out;
}

function format_custom_access(val) {
	if (val == 'wired') return '有线';
	if (val == 'wifi') return 'Wi-Fi';
	if (val == '2.4g') return 'Wi-Fi · 2.4 GHz';
	if (val == '5g') return 'Wi-Fi · 5 GHz';
	if (val == '6g') return 'Wi-Fi · 6 GHz';
	return null;
}

function parse_neighbors(raw_neigh, lan_dev, host_hints) {
	let neigh_clients = {};
	for (let line in split(raw_neigh ?? '', '\n')) {
		let m = match(line, /^([0-9a-fA-F:.]+)\s+dev\s+([A-Za-z0-9_.:-]+).*lladdr\s+([0-9a-fA-F:]{17}).*\s+(REACHABLE|STALE|DELAY|PROBE|PERMANENT)/);
		if (!m || (lan_dev && m[2] != lan_dev))
			continue;
		let addr = m[1];
		let mac = normalize_mac(m[3]);
		if (!mac)
			continue;
		let state = m[4];
		let rank = STATE_RANK[state] ?? 0;
		let is_active = (state == 'REACHABLE' || state == 'DELAY' || state == 'PROBE' || state == 'PERMANENT');
		let is_router = index(line, ' router ') >= 0;

		let entry = neigh_clients[mac];
		if (!entry) {
			entry = {
				mac,
				name: host_hints?.[mac]?.name ?? mac,
				ip: null,
				ipv6: null,
				device: m[2],
				state,
				_rank: rank,
				_v4rank: -1,
				_v6rank: -1,
				_v4_active: false,
				_v4_stale: false,
				_v6_active: false
			};
			neigh_clients[mac] = entry;
		}

		if (rank > entry._rank) {
			entry.state = state;
			entry._rank = rank;
		}

		if (is_valid_ipv4(addr)) {
			if (rank > entry._v4rank || entry.ip == null) {
				entry.ip = addr;
				entry._v4rank = rank;
			}
			if (is_active)
				entry._v4_active = true;
			else if (state == 'STALE')
				entry._v4_stale = true;
		} else {
			let v6rank = (is_link_local_ipv6(addr) ? 0 : 10) + rank;
			if (v6rank > entry._v6rank || entry.ipv6 == null) {
				entry.ipv6 = format_display_ip(addr);
				entry._v6rank = v6rank;
			}
			if (is_active && !is_router)
				entry._v6_active = true;
		}
	}
	return neigh_clients;
}

function extract_kv_token(line, prefix, start_pos) {
	let p = index(line, prefix, start_pos);
	if (p < 0)
		return null;
	let vstart = p + length(prefix);
	let sp = index(line, ' ', vstart);
	let tab = index(line, '\t', vstart);
	let nl = index(line, '\n', vstart);
	let vend = length(line);
	if (sp >= 0 && sp < vend) vend = sp;
	if (tab >= 0 && tab < vend) vend = tab;
	if (nl >= 0 && nl < vend) vend = nl;
	return { val: substr(line, vstart, vend - vstart), next: vend };
}

function scan_conntrack_counts() {
	let conn_by_ip = {};
	let has_hw_offload_flows = false;
	let ct_file = fs.open('/proc/net/nf_conntrack', 'r');
	if (ct_file) {
		let line;
		let scanned = 0;
		while ((line = ct_file.read('line')) != null && length(line)) {
			if (!has_hw_offload_flows && index(line, '[HW_OFFLOAD]') >= 0)
				has_hw_offload_flows = true;
			let t1 = extract_kv_token(line, 'src=', 0);
			if (t1 && length(t1.val)) {
				conn_by_ip[t1.val] = (conn_by_ip[t1.val] ?? 0) + 1;
				let t2 = extract_kv_token(line, 'dst=', t1.next);
				if (t2 && length(t2.val) && t2.val != t1.val)
					conn_by_ip[t2.val] = (conn_by_ip[t2.val] ?? 0) + 1;
			}
			scanned++;
			if (scanned >= MAX_SNAPSHOT_CT_LINES)
				break;
		}
		ct_file.close();
	}
	return { conn_by_ip, has_hw_offload_flows };
}

function resolve_wan_public_ip(wan, cached_pubip, now) {
	if (!wan)
		return cached_pubip;
	if (type(wan.ip) == 'string' && is_public_ipv4(wan.ip)) {
		let same = cached_pubip && cached_pubip.ip == wan.ip;
		return {
			ip: wan.ip,
			location: same ? (cached_pubip.location ?? '') : '',
			detail: same && length(cached_pubip.detail ?? '') ? cached_pubip.detail : 'WAN 公网直连',
			source: same ? (cached_pubip.source ?? 'wan') : 'wan',
			method: 'wan_direct',
			time: same ? (cached_pubip.time ?? now) : now,
			wan_ip: wan.ip,
			device: wan.device ?? null,
			error: null
		};
	}
	if (cached_pubip && type(cached_pubip) == 'object') {
		if (cached_pubip.wan_ip == null || cached_pubip.wan_ip == wan.ip)
			return cached_pubip;
	}
	return null;
}

function build_snapshot(req, call_fn, opts) {
	let include_history = !!(req && req.history);
	let now = opts?.now ?? time();
	let cfg = opts?.cfg ?? cursor();

	let board = call_fn('system', 'board', {});
	let info = call_fn('system', 'info', {});

	let wan_info = discover_wans(cfg, call_fn);
	let primary = wan_info.primary;
	let iface = primary?.name ?? 'wan';
	let lan = wan_info.by_name['lan'] ?? call_fn('network.interface.lan', 'status', {});

	// WAN interface byte counters
	let counters = null;
	let wan_counters = {};
	let seen_cdev = {};
	let sum_rx = 0, sum_tx = 0, have_counters = false;
	for (let w in wan_info.wans) {
		let wdev = w.device;
		if (w.up && type(wdev) == 'string' && match(wdev, /^[A-Za-z0-9_.:-]{1,32}$/)) {
			let rx = read_num('/sys/class/net/' + wdev + '/statistics/rx_bytes');
			let tx = read_num('/sys/class/net/' + wdev + '/statistics/tx_bytes');
			if (rx != null && tx != null) {
				wan_counters[w.name] = { rx, tx };
				if (!seen_cdev[wdev]) {
					seen_cdev[wdev] = true;
					sum_rx += rx;
					sum_tx += tx;
					have_counters = true;
				}
			}
		}
	}
	if (have_counters)
		counters = { rx: sum_rx, tx: sum_tx };

	// Validate collector RAM cache early so snapshot can reuse fresh wireless,
	// conntrack, and nlbwmon telemetry without blocking rpcd's single-threaded loop.
	let history_path = opts?.history_path ?? HISTORY_PATH;
	let daily_ram_path = opts?.daily_ram_path ?? DAILY_RAM_PATH;
	let daily_flash_path = opts?.daily_flash_path ?? DAILY_FLASH_PATH;
	let public_ip_path = opts?.public_ip_path ?? PUBLIC_IP_PATH;

	let cache = parse_json_safe(fs.readfile(history_path));
	let cache_valid = false;
	if (cache && type(cache) == 'object') {
		let max_stale = (cache.interval ?? 3) * 10;
		if (max_stale < 30)
			max_stale = 30;
		let sig_ok = cache.wan_sig != null ? (cache.wan_sig == wan_info.signature) : (cache.wan == iface);
		if (sig_ok && (now - (cache.updated ?? 0)) <= max_stale)
			cache_valid = true;
	}

	// CPU / Memory / Storage
	let cpu_stat = parse_cpu_stat(fs.readfile('/proc/stat'));
	let cpu_freq_mhz = read_cpu_freq_mhz();
	let storage = collect_storage(info);

	// Wireless radios & stations (prefer fresh collector cache; never call rpcd-hosted ubus iwinfo inside rpcd)
	let wifi_query_mode = lc(trim('' + (cfg.get('netdash', 'main', 'wifi_query') ?? 'auto')));
	let radios = [];
	let wireless = {};
	if (cache_valid && type(cache.radios) == 'array' && type(cache.wireless) == 'object') {
		radios = cache.radios;
		wireless = cache.wireless;
	} else {
		let wifi_res = query_wireless(call_fn, wifi_query_mode, opts?.in_rpcd ? { no_ubus: true } : null);
		radios = wifi_res.radios ?? [];
		wireless = wifi_res.clients ?? {};
	}

	// Temperatures
	let temperatures = collect_temperatures(radios);

	// Conntrack counts & HW offload flow hint (prefer fresh collector cache to avoid scanning thousands of lines in rpcd)
	let conn_by_ip = {};
	let has_hw_offload_flows = false;
	if (cache_valid && type(cache.conn_by_ip) == 'object') {
		conn_by_ip = cache.conn_by_ip;
		has_hw_offload_flows = !!cache.has_hw_offload_flows;
	} else {
		let ct_scan = scan_conntrack_counts();
		conn_by_ip = ct_scan.conn_by_ip;
		has_hw_offload_flows = !!ct_scan.has_hw_offload_flows;
	}
	let features = collect_features(cfg, has_hw_offload_flows);

	// Physical Ethernet & USB ports
	let ports = collect_ports(cfg, wan_info.wans, lan, wan_info.role);
	let usb_ports = collect_usb_ports();

	// Read 7-day ledger
	let daily_raw = parse_json_safe(fs.readfile(daily_ram_path)) ?? parse_json_safe(fs.readfile(daily_flash_path));
	let known_map = (type(daily_raw?.known_clients) == 'object') ? daily_raw.known_clients : {};
	let dv = build_daily_views(daily_raw, now);

	// Neighbors, DHCP leases, host hints, static hosts, custom devices (native readers; zero rpcd self-calls)
	let lan_dev = lan?.l3_device ?? lan?.device ?? null;
	let raw_neigh = (type(opts) == 'object' && exists(opts, 'raw_neigh')) ? opts.raw_neigh : run_cmd('ip neigh show 2>/dev/null');

	let leases_res = read_dhcp_leases(cfg, call_fn, {
		in_rpcd: !!opts?.in_rpcd,
		now,
		lease_files: opts?.lease_files
	});
	let dhcp_leases_map = leases_res.by_mac ?? {};

	let names = read_host_hints(cfg, call_fn, {
		in_rpcd: !!opts?.in_rpcd,
		leases_by_mac: dhcp_leases_map,
		raw_neigh
	});

	let static_hosts = {};
	cfg.foreach('dhcp', 'host', (s) => {
		let macs = type(s.mac) == 'array' ? s.mac : (type(s.mac) == 'string' ? split(trim(s.mac), /\s+/) : []);
		for (let m in macs) {
			let nm = normalize_mac(m);
			if (nm) {
				static_hosts[nm] = {
					ip: (type(s.ip) == 'string' && length(trim(s.ip))) ? trim(s.ip) : null,
					name: (type(s.name) == 'string' && length(trim(s.name))) ? trim(s.name) : null
				};
			}
		}
	});

	let custom_devices = {};
	cfg.foreach('netdash', 'device', (s) => {
		let nm = normalize_mac(s.mac);
		if (!nm)
			return;
		let acc = (type(s.access) == 'string' && length(trim(s.access))) ? lc(trim(s.access)) : null;
		custom_devices[nm] = {
			name: (type(s.name) == 'string' && length(trim(s.name))) ? trim(s.name) : null,
			icon: (type(s.icon) == 'string' && length(trim(s.icon))) ? trim(s.icon) : null,
			access: format_custom_access(acc) ? acc : null
		};
	});

	// Neighbors & online client classification
	let neigh_clients = parse_neighbors(raw_neigh, lan_dev, names);

	let online_map = {};
	for (let mac in keys(wireless)) {
		let n = neigh_clients[mac];
		online_map[mac] = n ?? {
			mac,
			name: names[mac]?.name ?? mac,
			ip: null,
			ipv6: null,
			device: lan_dev ?? 'br-lan',
			state: 'REACHABLE'
		};
		if (online_map[mac].state == 'STALE')
			online_map[mac].state = 'REACHABLE';
	}
	for (let mac, n in neigh_clients) {
		if (online_map[mac])
			continue;
		let known_acc = known_map[mac]?.access ?? '';
		let was_wifi = index(known_acc, 'Wi-Fi') >= 0;
		let active_conns = (n.ip ? (conn_by_ip[n.ip] ?? 0) : 0);
		if (n._v4_active || n._v6_active || (n._v4_stale && (!was_wifi || active_conns > 0)))
			online_map[mac] = n;
	}

	let client_list = [];
	for (let mac, client in online_map) {
		let ip = client.ip;
		if (!ip && type(names[mac]?.ipaddrs) == 'array' && length(names[mac].ipaddrs))
			ip = names[mac].ipaddrs[0];
		if (!ip && dhcp_leases_map[mac]?.ipaddr)
			ip = dhcp_leases_map[mac].ipaddr;
		if (!ip && static_hosts[mac]?.ip)
			ip = static_hosts[mac].ip;
		if (!ip && client.ipv6)
			ip = client.ipv6;

		let cust = custom_devices[mac];
		let orig_name = names[mac]?.name ?? dhcp_leases_map[mac]?.hostname ?? static_hosts[mac]?.name ?? mac;
		let display_name = cust?.name ?? orig_name;
		let w = wireless[mac] ?? null;
		let lease = dhcp_leases_map[mac] ?? null;

		let ccount = 0;
		let seen_cip = {};
		let cand_ips = [];
		if (ip) push(cand_ips, ip);
		if (client.ipv6) push(cand_ips, client.ipv6);
		for (let hi in (names[mac]?.ipaddrs ?? [])) push(cand_ips, hi);
		for (let hi6 in (names[mac]?.ip6addrs ?? [])) push(cand_ips, hi6);
		for (let ci in cand_ips) {
			if (!length(ci))
				continue;
			let ckeys = [ci];
			if (index(ci, ':') >= 0) {
				let ck = canon_ip(ci);
				if (length(ck) && ck != ci)
					push(ckeys, ck);
			}
			for (let ck in ckeys) {
				if (!seen_cip[ck]) {
					seen_cip[ck] = true;
					ccount += (conn_by_ip[ck] ?? 0);
				}
			}
		}

		push(client_list, {
			mac: client.mac,
			name: display_name,
			hostname: orig_name,
			custom_name: cust?.name ?? null,
			custom_access: cust?.access ?? null,
			icon: cust?.icon ?? null,
			ip,
			ipv6: client.ipv6,
			device: client.device,
			state: client.state,
			online: true,
			last_seen: now,
			access: format_custom_access(cust?.access) ?? (w ? ('Wi-Fi · ' + w.band) : (length(radios) ? '有线／待识别' : '有线')),
			signal: w?.signal ?? null,
			wireless: w,
			dhcp_expires: lease?.expires ?? null,
			dhcp_static: !!static_hosts[mac],
			conns: ccount
		});
	}

	// Accounting totals (prefer collector cache; never fork slow nlbw CLI synchronously inside rpcd)
	let nlbw_totals = null;
	if (cache_valid && cache.accounting_source == 'nlbwmon' && type(cache.nlbw_totals) == 'object') {
		nlbw_totals = cache.nlbw_totals;
	} else if (!opts?.in_rpcd && !(cache_valid && cache.accounting_source == 'conntrack') && fs.access('/usr/sbin/nlbw', 'x')) {
		nlbw_totals = parse_nlbw_json(run_cmd('/usr/libexec/netdash-run accounting 2>/dev/null'));
	}

	let totals = nlbw_totals ?? {};
	let accounting_period = '本期';
	if (nlbw_totals != null) {
		cfg.foreach('nlbwmon', 'nlbwmon', (s) => {
			let iv = trim('' + (s.database_interval ?? ''));
			if (iv == '1' || match(iv, /^(\d+-\d+-\d+\/1m|\d+)$/))
				accounting_period = '本月';
			else if (iv == '1d')
				accounting_period = '今日';
		});
	}

	let cached_rates = null;
	if (cache_valid && type(cache.devices) == 'object') {
		cached_rates = {};
		for (let mac, item in cache.devices) {
			if (type(item) == 'object' && (item.rx != null || item.tx != null)) {
				cached_rates[mac] = {
					rx: item.rx,
					tx: item.tx,
					h: type(item.history) == 'array' ? item.history : []
				};
			}
		}
	}

	let accounting_available = nlbw_totals != null;
	let accounting_source = accounting_available ? 'nlbwmon' : 'none';
	if (!accounting_available && (
		(cache_valid && cache.accounting_source == 'conntrack') ||
		(fs.access('/proc/net/nf_conntrack') && trim(fs.readfile('/proc/sys/net/netfilter/nf_conntrack_acct') ?? '') == '1')
	)) {
		accounting_available = true;
		accounting_source = 'conntrack';
		accounting_period = '近 7 天';
		for (let mac, series in dv.daily_by_mac) {
			let rx7 = 0, tx7 = 0;
			for (let pt in series) {
				rx7 += (+pt[0] || 0);
				tx7 += (+pt[1] || 0);
			}
			if (rx7 > 0 || tx7 > 0)
				totals[mac] = { rx: rx7, tx: tx7 };
		}
	}

	// Offline clients roster
	let self_macs = {};
	for (let p in (fs.glob('/sys/class/net/*/address') ?? [])) {
		let a = normalize_mac(fs.readfile(p));
		if (a && a != '00:00:00:00:00:00')
			self_macs[a] = true;
	}
	let lan_self_ip = lan?.['ipv4-address']?.[0]?.address ?? null;
	let online_macs = {};
	for (let c in client_list)
		online_macs[c.mac] = true;

	let offline_candidates = {};
	for (let mac in keys(known_map)) offline_candidates[lc(mac)] = true;
	for (let mac in keys(dhcp_leases_map)) offline_candidates[lc(mac)] = true;
	for (let mac in keys(static_hosts)) offline_candidates[lc(mac)] = true;
	for (let mac in keys(custom_devices)) offline_candidates[lc(mac)] = true;
	for (let mac, tot in totals) {
		if (((tot?.rx ?? 0) + (tot?.tx ?? 0)) > 0)
			offline_candidates[lc(mac)] = true;
	}
	for (let mac, series in dv.daily_by_mac) {
		let sum7 = 0;
		for (let pt in series)
			sum7 += (+pt[0] || 0) + (+pt[1] || 0);
		if (sum7 > 0)
			offline_candidates[lc(mac)] = true;
	}

	let offline_list = [];
	for (let mac in keys(offline_candidates)) {
		let nm = normalize_mac(mac);
		if (!nm || online_macs[nm] || self_macs[nm])
			continue;
		let known = known_map[nm] ?? {};
		let cust = custom_devices[nm];
		let lease = dhcp_leases_map[nm] ?? null;
		let shost = static_hosts[nm] ?? null;
		let hint = names[nm] ?? null;
		let orig_name = hint?.name ?? lease?.hostname ?? shost?.name ?? known.name ?? nm;
		let display_name = cust?.name ?? orig_name;
		let ip = known.ip ?? lease?.ipaddr ?? shost?.ip ?? (type(hint?.ipaddrs) == 'array' && length(hint.ipaddrs) ? hint.ipaddrs[0] : null);
		if (lan_self_ip && ip == lan_self_ip)
			continue;
		let has_traffic = ((totals[nm]?.rx ?? 0) + (totals[nm]?.tx ?? 0)) > 0 ||
			((dv.today_totals[nm]?.rx ?? 0) + (dv.today_totals[nm]?.tx ?? 0)) > 0;
		if (!has_traffic && dv.daily_by_mac[nm]) {
			for (let pt in dv.daily_by_mac[nm]) {
				if (((+pt[0] || 0) + (+pt[1] || 0)) > 0) {
					has_traffic = true;
					break;
				}
			}
		}
		if (!ip && display_name == nm && !has_traffic && !lease && !shost && !cust)
			continue;
		let last_seen = (type(known.last_seen) == 'int' || type(known.last_seen) == 'double') ? +known.last_seen : null;
		push(offline_list, {
			mac: nm,
			name: display_name,
			hostname: orig_name,
			custom_name: cust?.name ?? null,
			custom_access: cust?.access ?? null,
			icon: cust?.icon ?? null,
			ip,
			ipv6: known.ipv6 ?? null,
			device: lan_dev ?? 'br-lan',
			state: 'OFFLINE',
			online: false,
			last_seen,
			access: format_custom_access(cust?.access) ?? known.access ?? '历史记录',
			signal: null,
			wireless: null,
			dhcp_expires: lease?.expires ?? null,
			dhcp_static: !!static_hosts[nm],
			conns: 0
		});
	}
	sort(offline_list, (a, b) => {
		let la = a.last_seen ?? 0;
		let lb = b.last_seen ?? 0;
		if (la != lb)
			return lb - la;
		let ta = (totals[a.mac]?.rx ?? 0) + (totals[a.mac]?.tx ?? 0);
		let tb = (totals[b.mac]?.rx ?? 0) + (totals[b.mac]?.tx ?? 0);
		return tb - ta;
	});

	// Domestic public IP cache + per-WAN assembly
	let cached_pubip = read_public_ip_cache(public_ip_path);
	let public_ip_running = is_public_ip_running(now);

	let wans_out = [];
	for (let w in wan_info.wans) {
		let wlat = (cache_valid && cache.wan_latencies?.[w.name]?.ip == w.gateway)
			? cache.wan_latencies[w.name].ms
			: ((cache_valid && w.name == iface && cache.gateway_latency_ip == w.gateway) ? cache.gateway_latency_ms : null);
		let wrate = cache_valid ? (cache.wan_rates?.[w.name] ?? null) : null;
		let wpub = resolve_wan_public_ip(w, cached_pubip, now);
		push(wans_out, {
			name: w.name,
			label: w.label,
			role: w.role,
			bypass: w.bypass,
			up: w.up,
			device: w.device,
			phys_device: w.phys_device,
			proto: w.proto,
			metric: w.metric,
			uptime: w.uptime,
			ip: w.ip,
			gateway: w.gateway,
			gateway_latency_ms: wlat,
			dns: w.dns,
			ipv6: w.ipv6,
			ipv6_addr: w.ipv6_addr,
			ipv6_prefix: w.ipv6_prefix,
			counters: wan_counters[w.name] ?? null,
			rate: wrate,
			public_ip: wpub
		});
	}

	let primary_out = null;
	for (let wo in wans_out) {
		if (wo.name == iface) {
			primary_out = wo;
			break;
		}
	}
	let public_ip = primary_out?.public_ip ?? cached_pubip ?? null;

	let response = {
		version: VERSION,
		time: now,
		uptime: info.uptime ?? 0,
		board: {
			model: clean_board_model(board),
			release: board.release?.description ?? ''
		},
		wan: {
			name: iface,
			label: primary_out?.label ?? 'WAN',
			role: wan_info.role,
			bypass: wan_info.bypass,
			up: wan_info.total_count > 0 ? wan_info.any_up : null,
			device: primary_out?.device ?? null,
			proto: primary_out?.proto ?? null,
			ip: primary_out?.ip ?? null,
			gateway: primary_out?.gateway ?? null,
			gateway_latency_ms: primary_out?.gateway_latency_ms ?? null,
			dns: primary_out?.dns ?? [],
			ipv6: primary_out?.ipv6 ?? null,
			ipv6_addr: primary_out?.ipv6_addr ?? null,
			ipv6_prefix: primary_out?.ipv6_prefix ?? null,
			rate: primary_out?.rate ?? null,
			public_ip,
			online_count: wan_info.online_count,
			total_count: wan_info.total_count,
			multi: wan_info.total_count > 1,
			devices: wan_info.up_devices
		},
		wans: wans_out,
		public_ip,
		public_ip_running,
		counters,
		latest_rate: cache_valid ? cache.wan_latest : null,
		connections: {
			count: read_num('/proc/sys/net/netfilter/nf_conntrack_count'),
			max: read_num('/proc/sys/net/netfilter/nf_conntrack_max')
		},
		traffic_stats: {
			dates: dv.dates,
			daily: dv.home_daily,
			hourly: dv.home_hourly,
			current_hour: dv.current_hour
		},
		clients: client_list,
		offline_clients: offline_list,
		accounting: {
			available: accounting_available,
			source: accounting_source,
			period: accounting_period,
			interval: cache_valid ? (cache.device_interval ?? 30) : 30,
			updated: cache_valid ? cache.device_updated : null,
			totals,
			today: dv.today_totals,
			daily: {
				dates: dv.dates,
				by_mac: dv.daily_by_mac
			},
			rates: cached_rates
		},
		collector: {
			running: cache_valid,
			interval: cache_valid ? cache.interval : null,
			updated: cache_valid ? cache.updated : null,
			samples: cache_valid ? length(cache.wan_samples ?? []) : 0
		},
		cpu: cpu_stat.ticks,
		cpu_cores: cpu_stat.cores,
		cpu_freq_mhz,
		cpu_percent: cache_valid ? cache.cpu_percent : null,
		memory: info.memory ?? null,
		storage,
		temperatures,
		features,
		radios,
		ports,
		usb_ports,
		settings: {
			brand_title: trim('' + (cfg.get('netdash', 'main', 'brand_title') ?? '')),
			wan: trim('' + (cfg.get('netdash', 'main', 'wan') ?? 'auto')) || 'auto',
			wifi_query: wifi_query_mode || 'auto',
			collector: (cfg.get('netdash', 'main', 'collector') ?? '1') != '0',
			interval: +(cfg.get('netdash', 'main', 'interval') ?? 3) || 3,
			history_minutes: +(cfg.get('netdash', 'main', 'history_minutes') ?? 15) || 15,
			temp_layout: lc(trim('' + (cfg.get('netdash', 'main', 'temp_layout') ?? 'grid'))) == 'stack' ? 'stack' : 'grid',
			domestic_ip_auto: (cfg.get('netdash', 'main', 'domestic_ip_auto') ?? '1') != '0',
			domestic_ip_urls: get_configured_urls(cfg),
			overseas_ip_enabled: (cfg.get('netdash', 'main', 'overseas_ip_enabled') ?? '1') != '0',
			overseas_ip_url: trim('' + (cfg.get('netdash', 'main', 'overseas_ip_url') ?? 'https://ip.xxd.workers.dev/')) || 'https://ip.xxd.workers.dev/',
			interfaces: map(
				filter(wan_info.dump_list ?? [], item => item?.interface && item.interface != 'loopback'),
				item => ({
					name: item.interface,
					up: !!item.up,
					proto: item.proto ?? null,
					device: item.l3_device ?? item.device ?? null
				})
			)
		}
	};

	if (include_history && cache_valid) {
		response.history = {
			interval: cache.interval,
			wan: cache.wan_samples ?? [],
			devices: cache.devices ?? {}
		};
	}

	return response;
}

export {
	VERSION,
	format_custom_access,
	parse_neighbors,
	resolve_wan_public_ip,
	build_snapshot
};
