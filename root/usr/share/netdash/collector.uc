'use strict';

import * as fs from 'fs';
import { connect } from 'ubus';
import { cursor } from 'uci';
import { canon_ip, is_valid_ipv4, is_public_ipv4, normalize_mac } from './iputil.uc';
import { discover_wans, sample_wan_counters } from './wan.uc';
import { query_wireless } from './wifi.uc';
import { read_dhcp_leases, read_host_hints } from './hosts.uc';
import { parse_cpu_stat, calc_cpu_percent } from './hardware.uc';
import {
	adaptive_conntrack_interval,
	process_conntrack_file,
	parse_nlbw_json,
	date_key,
	recent_date_keys,
	empty_hourly
} from './accounting.uc';
import {
	PUBLIC_IP_PATH,
	is_public_ip_running,
	read_public_ip_cache,
	trigger_public_ip_refresh
} from './public_ip.uc';

const HISTORY_PATH = '/tmp/netdash-history.json';
const HISTORY_TMP = '/tmp/netdash-history.json.new';
const DAILY_RAM_PATH = '/tmp/netdash-daily.json';
const DAILY_RAM_TMP = '/tmp/netdash-daily.json.new';
const DAILY_FLASH_DIR = '/etc/netdash';
const DAILY_FLASH_PATH = '/etc/netdash/daily-stats.json';
const DAILY_FLASH_TMP = '/etc/netdash/daily-stats.json.new';

const CLIENT_KEEP_DAYS = 30;
const CLIENT_MAX_KNOWN = 128;
const DAILY_FLUSH_INTERVAL = 21600;       // 6 hours (minimizes Flash wear)
const DEVICE_HISTORY_POINTS = 16;
const DEVICE_TTL = 1800;
const DEVICE_ROSTER_INTERVAL_CT = 12;
const DEVICE_ROSTER_INTERVAL_NLBW = 30;
const PING_INTERVAL = 15;
const PING_BACKOFF_INTERVAL = 60;
const PUBLIC_IP_REFRESH_INTERVAL = 43200; // 12 hours
const PUBLIC_IP_RETRY_COOLDOWN = 300;     // 5 minutes

let running = true;
signal('SIGTERM', () => { running = false; });
signal('SIGINT', () => { running = false; });

const cfg = cursor();
let wifi_query_mode = lc(trim('' + (cfg.get('netdash', 'main', 'wifi_query') ?? 'auto')));
let domestic_ip_auto = (cfg.get('netdash', 'main', 'domestic_ip_auto') ?? '1') != '0';

let interval = +(cfg.get('netdash', 'main', 'interval') ?? 3);
if (interval != interval || interval < 1) interval = 3;
if (interval > 30) interval = 30;

let history_minutes = +(cfg.get('netdash', 'main', 'history_minutes') ?? 15);
if (history_minutes != history_minutes || history_minutes < 1) history_minutes = 15;
if (history_minutes > 60) history_minutes = 60;

const history_seconds = history_minutes * 60;
const max_samples = int(history_seconds / interval) + 2;

let bus = null;

function ubus_call(obj, method, args) {
	if (!bus)
		bus = connect(null, 5);
	if (!bus)
		return {};
	try {
		return bus.call(obj, method, args ?? {}) ?? {};
	} catch (e) {
		try {
			bus.disconnect();
		} catch (err) {}
		bus = connect(null, 5);
		if (!bus)
			return {};
		try {
			return bus.call(obj, method, args ?? {}) ?? {};
		} catch (err) {
			return {};
		}
	}
}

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

function read_uptime() {
	let raw = fs.readfile('/proc/uptime');
	if (!raw)
		return null;
	let parts = split(trim(raw), /\s+/);
	return length(parts) ? +parts[0] : null;
}

function run_command(cmd) {
	let p = fs.popen(cmd, 'r');
	if (p == null)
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

function read_nlbw_totals() {
	if (!fs.access('/usr/sbin/nlbw', 'x'))
		return null;
	let raw = run_command('/usr/libexec/netdash-run accounting 2>/dev/null');
	return parse_nlbw_json(raw);
}

function load_existing_history(now, wan_info) {
	let raw = fs.readfile(HISTORY_PATH);
	if (!raw)
		return null;
	try {
		let data = json(raw);
		if (type(data) != 'object')
			return null;
		if (data.wan_sig != null && data.wan_sig != wan_info.signature)
			return null;
		if (now - (data.updated ?? 0) > history_seconds)
			return null;
		return data;
	} catch (e) {
		return null;
	}
}

function load_daily_state(now_ts) {
	let today_k = date_key(now_ts);
	let state = {
		days: {},
		wan_days: {},
		wan_hourly_day: today_k,
		wan_hourly: empty_hourly(),
		known_clients: {}
	};
	for (let p in [DAILY_RAM_PATH, DAILY_FLASH_PATH]) {
		let raw = fs.readfile(p);
		if (!raw)
			continue;
		try {
			let parsed = json(raw);
			if (type(parsed) != 'object')
				continue;
			if (type(parsed.days) == 'object')
				state.days = parsed.days;
			if (type(parsed.wan_days) == 'object')
				state.wan_days = parsed.wan_days;
			if (parsed.wan_hourly_day == today_k && type(parsed.wan_hourly) == 'array' && length(parsed.wan_hourly) == 24)
				state.wan_hourly = parsed.wan_hourly;
			if (type(parsed.known_clients) == 'object')
				state.known_clients = parsed.known_clients;
			return state;
		} catch (e) {}
	}
	return state;
}

// Runtime state
let wan_device = null;
let wan_names = [];
let wan_sig = '';
let wan_up_devices = [];
let wan_samples = [];
let wan_latest = null;
let wan_rates = {};
let prev_wan_counters = {};
let prev_cpu = null;
let cpu_percent = null;
let last_wan_state = {};
let wan_latencies = {};
let gateway_latency_ms = null;
let gateway_latency_ip = null;
let last_pubip_attempt_mono = -PUBLIC_IP_RETRY_COOLDOWN;

// Accounting state
let accounting_source = 'none';
let nlbw_probe_done = false;
let nlbw_available = false;
let last_nlbw_check_mono = -300;
let ct_enabled_tried = false;
const ct_flow_baselines = {};
let ct_totals = {};
let ct_live_initialized = false;
let ct_live_ready = false;
let ct_live_interval = interval;
let ct_last_poll_mono = -interval;
let ct_live_prev_mono = null;
let devices = {};
let device_updated = null;
let prev_totals = null;
let prev_totals_mono = null;
let last_device_poll_mono = -DEVICE_ROSTER_INTERVAL_NLBW;
let lan_ip_to_mac = {};
let lan_self_ips = {};
let wifi_radios = [];
let wifi_clients = {};
let wifi_updated = null;
let ct_conn_by_ip = {};
let ct_has_hw_offload = false;
let nlbw_cached_totals = null;

// 7-day daily ledger
let daily_init = load_daily_state(time());
let daily_days = daily_init.days;
let wan_days = daily_init.wan_days;
let wan_hourly_day = daily_init.wan_hourly_day;
let wan_hourly = daily_init.wan_hourly;
let known_clients = daily_init.known_clients;
let daily_dirty = false;
let last_daily_day = date_key(time());
let last_daily_flush = time();

function prune_daily_days(now_ts) {
	let allowed = {};
	for (let k in recent_date_keys(now_ts))
		allowed[k] = true;
	for (let d in keys(daily_days)) {
		if (!allowed[d]) {
			delete daily_days[d];
			daily_dirty = true;
		}
	}
	for (let d in keys(wan_days)) {
		if (!allowed[d]) {
			delete wan_days[d];
			daily_dirty = true;
		}
	}
	let cutoff_client = now_ts - CLIENT_KEEP_DAYS * 86400;
	for (let mac in keys(known_clients)) {
		let item = known_clients[mac];
		if (type(item) != 'object' || (item.last_seen ?? 0) < cutoff_client) {
			delete known_clients[mac];
			daily_dirty = true;
		}
	}
	let macs = keys(known_clients);
	if (length(macs) > CLIENT_MAX_KNOWN) {
		sort(macs, (a, b) => (known_clients[b]?.last_seen ?? 0) - (known_clients[a]?.last_seen ?? 0));
		for (let i = CLIENT_MAX_KNOWN; i < length(macs); i++)
			delete known_clients[macs[i]];
		daily_dirty = true;
	}
}

function build_daily_payload(now_ts) {
	prune_daily_days(now_ts);
	return {
		version: 1,
		updated: now_ts,
		today: date_key(now_ts),
		days: daily_days,
		wan_days,
		wan_hourly_day,
		wan_hourly,
		known_clients
	};
}

function write_daily_ram(now_ts) {
	let payload = build_daily_payload(now_ts);
	if (fs.writefile(DAILY_RAM_TMP, sprintf('%J', payload)))
		fs.rename(DAILY_RAM_TMP, DAILY_RAM_PATH);
}

function flush_daily_flash(now_ts) {
	if (!daily_dirty && fs.access(DAILY_FLASH_PATH))
		return;
	if (!fs.access(DAILY_FLASH_DIR))
		fs.mkdir(DAILY_FLASH_DIR, 0o755);
	let payload = build_daily_payload(now_ts);
	if (fs.writefile(DAILY_FLASH_TMP, sprintf('%J', payload))) {
		fs.rename(DAILY_FLASH_TMP, DAILY_FLASH_PATH);
		daily_dirty = false;
		last_daily_flush = now_ts;
	}
}

function probe_all_gateways(mono, wan_info) {
	let active = {};
	for (let w in (wan_info?.wans ?? [])) {
		active[w.name] = true;
		let gw = w.gateway;
		if (!w.up || !is_valid_ipv4(gw)) {
			wan_latencies[w.name] = { ms: null, ip: null, miss: 0, last_mono: mono ?? 0 };
			continue;
		}
		let st = wan_latencies[w.name] ?? { ms: null, ip: gw, miss: 0, last_mono: -PING_INTERVAL };
		if (st.ip != gw) {
			st.ip = gw;
			st.ms = null;
			st.miss = 0;
			st.last_mono = -PING_INTERVAL;
		}
		let ping_gap = st.miss >= 3 ? PING_BACKOFF_INTERVAL : PING_INTERVAL;
		if (mono != null && (mono - st.last_mono) >= ping_gap) {
			st.last_mono = mono;
			let iface_opt = (type(w.device) == 'string' && match(w.device, /^[A-Za-z0-9_.:-]{1,32}$/))
				? ('-I ' + w.device + ' ')
				: '';
			let out = run_command('/bin/ping -c 1 -W 1 ' + iface_opt + gw + ' 2>/dev/null');
			let m = match(out, /time[=<]([0-9.]+)\s*ms/);
			if (m) {
				st.ms = int((+m[1]) * 10.0 + 0.5) / 10.0;
				st.miss = 0;
			} else {
				st.miss++;
				if (st.miss >= 3)
					st.ms = null;
			}
		}
		wan_latencies[w.name] = st;
	}
	for (let k in keys(wan_latencies)) {
		if (!active[k])
			delete wan_latencies[k];
	}
	let p = wan_info?.primary;
	if (p && wan_latencies[p.name]) {
		gateway_latency_ms = wan_latencies[p.name].ms;
		gateway_latency_ip = wan_latencies[p.name].ip;
	} else {
		gateway_latency_ms = null;
		gateway_latency_ip = null;
	}
}

function poll_known_clients(now_ts) {
	let lan = ubus_call('network.interface.lan', 'status');
	let lan_dev = lan.l3_device ?? lan.device;
	let next_self = {};
	for (let a in (lan['ipv4-address'] ?? []))
		if (a?.address) next_self[canon_ip(a.address)] = true;
	for (let a in (lan['ipv6-address'] ?? []))
		if (a?.address) next_self[canon_ip(a.address)] = true;
	for (let p in (lan['ipv6-prefix-assignment'] ?? []))
		if (p?.['local-address']?.address) next_self[canon_ip(p['local-address'].address)] = true;
	lan_self_ips = next_self;
	let wifi_band = {};
	let wifi_res = query_wireless(ubus_call, wifi_query_mode);
	wifi_radios = wifi_res.radios ?? [];
	wifi_clients = wifi_res.clients ?? {};
	wifi_updated = now_ts;
	for (let mac, sta in wifi_clients)
		wifi_band[mac] = sta.band ?? '2.4 GHz';

	if (!lan_dev)
		return false;

	let raw_neigh = run_command('ip neigh show 2>/dev/null');
	let leases_res = read_dhcp_leases(cfg, ubus_call, { in_rpcd: true, now: now_ts });
	let names = read_host_hints(cfg, ubus_call, {
		in_rpcd: true,
		leases_by_mac: leases_res.by_mac,
		raw_neigh
	});

	let neigh_map = {};
	for (let line in split(raw_neigh, '\n')) {
		let m = match(line, /^([0-9a-fA-F:.]+)\s+dev\s+([A-Za-z0-9_.:-]+).*lladdr\s+([0-9a-fA-F:]{17}).*\s+(REACHABLE|STALE|DELAY|PROBE|PERMANENT)/);
		if (!m || m[2] != lan_dev)
			continue;
		let addr = m[1];
		let mac = normalize_mac(m[3]);
		if (!mac)
			continue;
		let state = m[4];
		let is_v4 = is_valid_ipv4(addr);
		let is_active = (state == 'REACHABLE' || state == 'DELAY' || state == 'PROBE' || state == 'PERMANENT');
		let is_router = index(line, ' router ') >= 0;
		let cur = neigh_map[mac] ?? { ip: null, ipv6: null, ipv6s: [], v4_active: false, v4_stale: false, v6_active: false };
		if (is_v4) {
			if (!cur.ip || is_active)
				cur.ip = addr;
			if (is_active)
				cur.v4_active = true;
			else if (state == 'STALE')
				cur.v4_stale = true;
		} else {
			if (!cur.ipv6 || is_active)
				cur.ipv6 = addr;
			if (substr(lc(addr), 0, 5) != 'fe80:')
				push(cur.ipv6s, addr);
			if (is_active && !is_router)
				cur.v6_active = true;
		}
		neigh_map[mac] = cur;
	}

	let seen_now = {};
	for (let mac in keys(wifi_band)) {
		let n = neigh_map[mac] ?? {};
		seen_now[mac] = { ip: n.ip ?? null, ipv6: n.ipv6 ?? null };
	}
	for (let mac, n in neigh_map) {
		if (seen_now[mac])
			continue;
		let prev_acc = known_clients[mac]?.access ?? '';
		let was_wifi = index(prev_acc, 'Wi-Fi') >= 0;
		if (n.v4_active || n.v6_active || (n.v4_stale && !was_wifi))
			seen_now[mac] = { ip: n.ip, ipv6: n.ipv6 };
	}

	let changed = false;
	for (let mac, info in seen_now) {
		let prev = known_clients[mac] ?? {};
		let ip = info.ip ?? (type(names[mac]?.ipaddrs) == 'array' ? names[mac].ipaddrs[0] : null) ?? prev.ip ?? null;
		let ipv6 = info.ipv6 ?? prev.ipv6 ?? null;
		let hname = names[mac]?.name ?? prev.name ?? null;
		if (!wifi_band[mac] && !ip && !hname)
			continue;
		let access = wifi_band[mac]
			? ('Wi-Fi · ' + wifi_band[mac])
			: ((prev.access && index(prev.access, 'Wi-Fi') < 0) ? prev.access : '有线');
		known_clients[mac] = {
			name: hname,
			ip,
			ipv6,
			access,
			last_seen: now_ts
		};
		changed = true;
	}

	let next_ip_map = {};
	let add_ip_map = (addr, mac) => {
		if (!addr || !mac)
			return;
		let k = canon_ip(addr);
		if (!length(k) || lan_self_ips[k] || substr(k, 0, 5) == 'fe80:')
			return;
		next_ip_map[k] = mac;
	};
	for (let mac, item in known_clients) {
		add_ip_map(item?.ip, mac);
		add_ip_map(item?.ipv6, mac);
	}
	for (let mac, v in names) {
		for (let ip in (v?.ipaddrs ?? [])) add_ip_map(ip, mac);
		for (let ip6 in (v?.ip6addrs ?? [])) add_ip_map(ip6, mac);
	}
	for (let lease in (leases_res.dhcp_leases ?? [])) {
		let lm = normalize_mac(lease?.macaddr);
		if (lease?.ipaddr && lm)
			add_ip_map(lease.ipaddr, lm);
	}
	for (let mac, n in neigh_map) {
		add_ip_map(n?.ip, mac);
		add_ip_map(n?.ipv6, mac);
		for (let ip6 in (n?.ipv6s ?? [])) add_ip_map(ip6, mac);
	}
	lan_ip_to_mac = next_ip_map;
	return changed;
}

function poll_conntrack_accounting(mono, now) {
	if (!fs.access('/proc/net/nf_conntrack'))
		return false;
	if (!ct_enabled_tried) {
		ct_enabled_tried = true;
		let acct = trim(fs.readfile('/proc/sys/net/netfilter/nf_conntrack_acct') ?? '');
		if (acct == '0')
			fs.writefile('/proc/sys/net/netfilter/nf_conntrack_acct', '1\n');
	}
	let ct_file = fs.open('/proc/net/nf_conntrack', 'r');
	if (!ct_file)
		return false;

	let is_warmup = !ct_live_initialized;
	let res = process_conntrack_file(ct_file, {
		baselines: ct_flow_baselines,
		totals: ct_totals,
		lan_ip_to_mac,
		lan_self_ips,
		mono,
		warmup: is_warmup
	});
	ct_file.close();
	ct_conn_by_ip = res.conn_by_ip ?? {};
	ct_has_hw_offload = !!res.has_hw_offload;

	let acct_now = trim(fs.readfile('/proc/sys/net/netfilter/nf_conntrack_acct') ?? '');
	let ok = res.has_any_bytes || acct_now == '1';
	if (ok) {
		if (!is_warmup && ct_live_prev_mono != null) {
			let dt_live = mono - ct_live_prev_mono;
			if (dt_live >= 1.0 && dt_live <= 60.0) {
				let touched = {};
				for (let mac, pair in res.step_deltas) {
					touched[mac] = true;
					let rx_rate = int(pair[0] / dt_live + 0.5);
					let tx_rate = int(pair[1] / dt_live + 0.5);
					let entry = devices[mac] ?? { rx: 0, tx: 0, history: [], seen: now };
					entry.rx = rx_rate;
					entry.tx = tx_rate;
					entry.seen = now;
					push(entry.history, [rx_rate, tx_rate]);
					while (length(entry.history) > DEVICE_HISTORY_POINTS)
						shift(entry.history);
					devices[mac] = entry;
				}
				for (let mac, entry in devices) {
					if (touched[mac])
						continue;
					if ((now - (entry.seen ?? 0)) > DEVICE_TTL)
						continue;
					if ((entry.rx ?? 0) > 0 || (entry.tx ?? 0) > 0 || length(entry.history ?? []) > 0) {
						entry.rx = 0;
						entry.tx = 0;
						push(entry.history, [0, 0]);
						while (length(entry.history) > DEVICE_HISTORY_POINTS)
							shift(entry.history);
					}
				}
				device_updated = now;
				ct_live_ready = true;
			}
		}
		ct_live_initialized = true;
		ct_live_prev_mono = mono;
	}
	return ok;
}

function clone_ct_totals() {
	let out = {};
	for (let mac, v in ct_totals)
		out[mac] = { rx: v.rx, tx: v.tx };
	return out;
}

function maybe_trigger_public_ip(now, mono, wan_info) {
	let reconnected = false;
	let primary = wan_info?.primary;
	let active = {};

	for (let w in (wan_info?.wans ?? [])) {
		active[w.name] = true;
		let is_up = !!w.up;
		let prev_st = last_wan_state[w.name];
		if (is_up) {
			if (prev_st && prev_st.up === false)
				reconnected = true;
			else if (prev_st && prev_st.ip != w.ip)
				reconnected = true;
			else if (prev_st && prev_st.uptime != null && w.uptime != null && w.uptime + 10 < prev_st.uptime)
				reconnected = true;
		}
		last_wan_state[w.name] = {
			up: is_up,
			ip: w.ip ?? null,
			uptime: w.uptime ?? prev_st?.uptime ?? null
		};
	}
	for (let k in keys(last_wan_state)) {
		if (!active[k])
			delete last_wan_state[k];
	}

	if (!domestic_ip_auto || !primary || !primary.up)
		return;
	if (is_public_ip_running(now))
		return;
	if (!reconnected && mono != null && (mono - last_pubip_attempt_mono) < PUBLIC_IP_RETRY_COOLDOWN)
		return;

	let cached = read_public_ip_cache(PUBLIC_IP_PATH);
	let need = reconnected || !cached;
	if (!need) {
		if (cached.wan_ip != primary.ip || cached.device != primary.device)
			need = true;
		else if (!is_public_ipv4(cached.ip)) {
			if ((now - (cached.last_attempt ?? cached.time ?? 0)) >= PUBLIC_IP_RETRY_COOLDOWN)
				need = true;
		} else if ((now - (cached.time ?? 0)) >= PUBLIC_IP_REFRESH_INTERVAL) {
			need = true;
		}
	}

	if (!need)
		return;

	last_pubip_attempt_mono = mono ?? 0;
	trigger_public_ip_refresh();
}

function write_history(now, mono, primary_name) {
	let exported_devices = {};
	for (let mac, item in devices) {
		exported_devices[mac] = {
			rx: item.rx,
			tx: item.tx,
			history: item.history,
			seen: item.seen
		};
	}
	let exported_lat = {};
	for (let name, st in wan_latencies)
		exported_lat[name] = { ms: st.ms, ip: st.ip };
	let payload = {
		version: 1,
		updated: now,
		uptime: mono,
		interval,
		wan: primary_name ?? 'wan',
		wan_sig,
		wans: wan_names,
		device: wan_device,
		up_devices: wan_up_devices,
		cpu_percent,
		gateway_latency_ms,
		gateway_latency_ip,
		wan_latencies: exported_lat,
		wan_rates,
		wan_latest,
		wan_samples,
		accounting_source,
		device_interval: ct_live_ready ? ct_live_interval : (accounting_source == 'conntrack' ? DEVICE_ROSTER_INTERVAL_CT : DEVICE_ROSTER_INTERVAL_NLBW),
		device_updated,
		devices: exported_devices,
		radios: wifi_radios,
		wireless: wifi_clients,
		wireless_updated: wifi_updated,
		conn_by_ip: ct_conn_by_ip,
		has_hw_offload_flows: ct_has_hw_offload,
		nlbw_totals: nlbw_available ? nlbw_cached_totals : null
	};
	if (fs.writefile(HISTORY_TMP, sprintf('%J', payload)))
		fs.rename(HISTORY_TMP, HISTORY_PATH);
}

function sleep_interruptible(seconds) {
	let remaining = int(seconds * 1000);
	while (running && remaining > 0) {
		let step = remaining > 500 ? 500 : remaining;
		sleep(step);
		remaining -= step;
	}
}

// Warm restore recent RAM history on reload/restart
write_daily_ram(time());
let init_wan_info = discover_wans(cfg, ubus_call);
wan_names = map(init_wan_info.wans, w => w.name);
wan_sig = init_wan_info.signature;
wan_up_devices = init_wan_info.up_devices;
let existing = load_existing_history(time(), init_wan_info);
if (existing) {
	wan_device = existing.device;
	if (type(existing.wan_samples) == 'array') {
		let cutoff = time() - history_seconds;
		for (let pt in existing.wan_samples) {
			if (type(pt) == 'array' && length(pt) >= 3 && pt[0] >= cutoff)
				push(wan_samples, [pt[0], pt[1], pt[2]]);
		}
	}
	if (type(existing.devices) == 'object') {
		let now_ts = time();
		for (let mac, item in existing.devices) {
			if (type(item) == 'object') {
				devices[mac] = {
					rx: item.rx ?? null,
					tx: item.tx ?? null,
					history: type(item.history) == 'array' ? item.history : [],
					seen: item.seen ?? now_ts
				};
			}
		}
	}
	device_updated = existing.device_updated ?? null;
	cpu_percent = existing.cpu_percent ?? null;
}

while (running) {
	let now = time();
	let mono = read_uptime();

	// 1. Multi-WAN / bypass LAN byte rates & 24h/7d whole-home totals
	let wan_info = discover_wans(cfg, ubus_call);
	let primary = wan_info.primary;
	if (wan_sig != null && wan_info.signature != wan_sig) {
		wan_samples = [];
		wan_latest = null;
		prev_wan_counters = {};
	}
	wan_names = map(wan_info.wans, w => w.name);
	wan_sig = wan_info.signature;
	wan_up_devices = wan_info.up_devices;
	wan_device = primary?.device ?? null;

	let cur_devs = [];
	let seen_dev = {};
	for (let w in wan_info.wans) {
		let dev = w.device;
		if (!w.up || type(dev) != 'string' || !match(dev, /^[A-Za-z0-9_.:-]{1,32}$/) || seen_dev[dev])
			continue;
		seen_dev[dev] = true;
		let rx = read_num('/sys/class/net/' + dev + '/statistics/rx_bytes');
		let tx = read_num('/sys/class/net/' + dev + '/statistics/tx_bytes');
		if (rx != null && tx != null)
			push(cur_devs, { dev, rx, tx });
	}

	if (length(cur_devs) && mono != null) {
		let res = sample_wan_counters(prev_wan_counters, cur_devs, mono, interval);
		prev_wan_counters = res.next_prev;

		let next_rates = {};
		for (let w in wan_info.wans) {
			if (w.up && w.device && res.per_dev[w.device]) {
				let r = res.per_dev[w.device];
				next_rates[w.name] = { time: now, rx: r.rx, tx: r.tx };
			}
		}
		wan_rates = next_rates;

		if (res.has_sample) {
			wan_latest = { time: now, rx: res.total_rx_rate, tx: res.total_tx_rate };
			push(wan_samples, [now, res.total_rx_rate, res.total_tx_rate]);

			let lt_now = localtime(now);
			let cur_day = sprintf('%04d-%02d-%02d', lt_now.year, lt_now.mon, lt_now.mday);
			if (wan_hourly_day != cur_day) {
				wan_hourly_day = cur_day;
				wan_hourly = empty_hourly();
			}
			let hr = lt_now.hour ?? 0;
			if (hr >= 0 && hr < 24 && (res.total_drx > 0 || res.total_dtx > 0)) {
				wan_hourly[hr][0] += res.total_drx;
				wan_hourly[hr][1] += res.total_dtx;
				let wd = wan_days[cur_day] ?? [0, 0];
				wd[0] += res.total_drx;
				wd[1] += res.total_dtx;
				wan_days[cur_day] = wd;
				daily_dirty = true;
			}
		}
	} else {
		prev_wan_counters = {};
		wan_rates = {};
		wan_latest = null;
	}

	let cutoff = now - history_seconds;
	while (length(wan_samples) > max_samples || (length(wan_samples) > 0 && wan_samples[0][0] < cutoff))
		shift(wan_samples);

	// 2. CPU utilization
	let cpu_stat = parse_cpu_stat(fs.readfile('/proc/stat'));
	if (cpu_stat.ticks) {
		let pct = calc_cpu_percent(cpu_stat.ticks, prev_cpu);
		if (pct != null)
			cpu_percent = pct;
		prev_cpu = cpu_stat.ticks;
	}

	// 3. Per-device accounting & adaptive conntrack sampling
	let polled_clients_this_tick = false;
	let ensure_clients_polled = () => {
		if (!polled_clients_this_tick) {
			polled_clients_this_tick = true;
			return poll_known_clients(now);
		}
		return false;
	};

	if (mono != null && (!nlbw_probe_done || (!nlbw_available && (mono - last_nlbw_check_mono) >= 300))) {
		last_nlbw_check_mono = mono;
		nlbw_probe_done = true;
		if (!length(keys(lan_ip_to_mac)))
			ensure_clients_polled();
		let probe = read_nlbw_totals();
		if (probe != null) {
			if (accounting_source != 'nlbwmon') {
				prev_totals = probe;
				prev_totals_mono = mono;
			}
			nlbw_cached_totals = probe;
			nlbw_available = true;
			accounting_source = 'nlbwmon';
		} else {
			nlbw_cached_totals = null;
			nlbw_available = false;
			if (poll_conntrack_accounting(mono, now)) {
				accounting_source = 'conntrack';
				ct_last_poll_mono = mono;
			}
		}
	}

	if (mono != null) {
		let ct_cnt = read_num('/proc/sys/net/netfilter/nf_conntrack_count') ?? 0;
		let ct_gap = adaptive_conntrack_interval(ct_cnt, interval);
		ct_live_interval = ct_gap;
		if ((mono - ct_last_poll_mono) >= ct_gap) {
			if (!length(keys(lan_ip_to_mac)))
				ensure_clients_polled();
			ct_last_poll_mono = mono;
			if (poll_conntrack_accounting(mono, now) && !nlbw_available)
				accounting_source = 'conntrack';
		}
	}

	let eff_dev_interval = (accounting_source == 'conntrack') ? DEVICE_ROSTER_INTERVAL_CT : DEVICE_ROSTER_INTERVAL_NLBW;
	if (mono != null && (mono - last_device_poll_mono) >= eff_dev_interval) {
		last_device_poll_mono = mono;
		let roster_changed = ensure_clients_polled();
		let totals = null;
		if (nlbw_available) {
			totals = read_nlbw_totals();
			if (totals != null) {
				nlbw_cached_totals = totals;
			} else {
				nlbw_cached_totals = null;
				nlbw_available = false;
				prev_totals = null;
				prev_totals_mono = null;
				if (poll_conntrack_accounting(mono, now)) {
					accounting_source = 'conntrack';
					totals = clone_ct_totals();
				}
			}
		} else if (accounting_source == 'conntrack') {
			totals = clone_ct_totals();
		}

		let today_k = date_key(now);
		let need_daily_write = roster_changed || daily_dirty;
		if (totals != null) {
			if (prev_totals != null && prev_totals_mono != null) {
				let dt_dev = mono - prev_totals_mono;
				let min_dt = (accounting_source == 'conntrack') ? 8 : 20;
				if (!daily_days[today_k])
					daily_days[today_k] = {};
				if (dt_dev >= min_dt && dt_dev <= 120) {
					let day_bucket = daily_days[today_k];
					let day_changed = false;
					for (let mac, cur in totals) {
						let before = prev_totals[mac];
						if (!before) {
							if (!ct_live_ready) {
								if (!devices[mac])
									devices[mac] = { rx: null, tx: null, history: [], seen: now };
								else
									devices[mac].seen = now;
							}
							continue;
						}
						let drx = cur.rx - before.rx;
						let dtx = cur.tx - before.tx;
						if (drx < 0 || dtx < 0)
							continue;
						if (!ct_live_ready) {
							let rx_rate = int(drx / dt_dev + 0.5);
							let tx_rate = int(dtx / dt_dev + 0.5);
							let entry = devices[mac] ?? { rx: null, tx: null, history: [], seen: now };
							entry.rx = rx_rate;
							entry.tx = tx_rate;
							entry.seen = now;
							push(entry.history, [rx_rate, tx_rate]);
							while (length(entry.history) > DEVICE_HISTORY_POINTS)
								shift(entry.history);
							devices[mac] = entry;
						}
						if (drx > 0 || dtx > 0) {
							let acc = day_bucket[mac] ?? [0, 0];
							acc[0] += drx;
							acc[1] += dtx;
							day_bucket[mac] = acc;
							day_changed = true;
						}
					}
					if (!ct_live_ready)
						device_updated = now;
					if (day_changed) {
						daily_dirty = true;
						need_daily_write = true;
					}
				}
			}
			prev_totals = totals;
			prev_totals_mono = mono;

			for (let mac, entry in devices) {
				if ((now - (entry.seen ?? 0)) > DEVICE_TTL)
					delete devices[mac];
			}
		}

		if (need_daily_write)
			write_daily_ram(now);
		if (today_k != last_daily_day) {
			last_daily_day = today_k;
			write_daily_ram(now);
			flush_daily_flash(now);
		} else if ((now - last_daily_flush) >= DAILY_FLUSH_INTERVAL) {
			flush_daily_flash(now);
		}
	}

	// 4. Low-frequency per-WAN gateway latency probe
	probe_all_gateways(mono, wan_info);

	// 5. Auto domestic public IPv4 refresh (boot / WAN change / 12h)
	maybe_trigger_public_ip(now, mono, wan_info);

	write_history(now, mono, primary?.name);
	sleep_interruptible(interval);
}

// Graceful shutdown: flush dirty 7-day ledger to Flash once
let exit_now = time();
write_daily_ram(exit_now);
flush_daily_flash(exit_now);
