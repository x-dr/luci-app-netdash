'use strict';

import { canon_ip, normalize_mac } from './iputil.uc';

// Per-flow nf_conntrack delta accounting, adaptive load shedding, 7-day / 24-hour ledger helpers,
// and optional nlbwmon JSON parser.

const MISSING_FLOW_TTL = 120;
const MAX_MISSING_FLOWS = 4096;
const DEFAULT_NEW_FLOW_CAP = 536870912; // 512 MiB sanity cap for a newly seen short-lived flow
const DAILY_KEEP_DAYS = 7;

function adaptive_conntrack_interval(conntrack_count, base_interval) {
	let base = +(base_interval ?? 3);
	if (base != base || base < 1)
		base = 3;
	if (base > 30)
		base = 30;
	let cnt = +(conntrack_count ?? 0);
	if (cnt > 6000)
		return base > 9 ? base : 9;
	if (cnt > 3500)
		return base > 6 ? base : 6;
	return base;
}

function parse_conntrack_line(line) {
	if (type(line) != 'string')
		return null;
	let tline = trim(line);
	if (!length(tline))
		return null;
	let parts = split(tline, /\s+/);
	let plen = length(parts);
	if (plen < 12)
		return null;

	let proto = parts[2];
	let s1 = null, d1 = null, sp1 = '', dp1 = '', b1 = null;
	let s2 = null, d2 = null, b2 = null;
	let hw_offload = index(tline, '[HW_OFFLOAD]') >= 0;

	for (let i = 4; i < plen; i++) {
		let tok = parts[i];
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
				if (!length(sp1)) sp1 = substr(tok, 6);
			} else if (p6 == 'dport=') {
				if (!length(dp1)) dp1 = substr(tok, 6);
			} else if (p6 == 'bytes=') {
				if (b1 == null) b1 = +substr(tok, 6);
				else if (b2 == null) {
					b2 = +substr(tok, 6);
					break;
				}
			}
		}
	}

	if (b1 == null || b2 == null || !s1 || !d1)
		return null;

	return { proto, s1, d1, sp1, dp1, s2, d2, b1, b2, hw_offload };
}

function sample_conntrack_flow(baselines, key, rx, tx, mono, opts) {
	let is_warmup = !!(opts?.warmup);
	let allow_new = opts?.allow_new !== false;
	let cap = opts?.new_flow_cap ?? DEFAULT_NEW_FLOW_CAP;
	let prior = baselines[key];
	baselines[key] = [rx, tx, mono];

	if (is_warmup)
		return [0, 0];

	if (!prior) {
		if (!allow_new)
			return [0, 0];
		return [
			(rx > 0 && rx <= cap) ? rx : 0,
			(tx > 0 && tx <= cap) ? tx : 0
		];
	}

	let drx = (rx >= prior[0])
		? (rx - prior[0])
		: ((allow_new && rx > 0 && rx <= cap) ? rx : 0);
	let dtx = (tx >= prior[1])
		? (tx - prior[1])
		: ((allow_new && tx > 0 && tx <= cap) ? tx : 0);

	return [drx, dtx];
}

function prune_conntrack_flows(baselines, mono) {
	let missing_count = 0;
	for (let key, baseline in baselines) {
		if (baseline[2] == mono)
			continue;
		if ((mono - baseline[2]) >= MISSING_FLOW_TTL || missing_count >= MAX_MISSING_FLOWS)
			delete baselines[key];
		else
			missing_count++;
	}
}

function create_conntrack_processor(ctx) {
	let baselines = ctx.baselines;
	let totals = ctx.totals;
	let lan_ip_to_mac = ctx.lan_ip_to_mac ?? {};
	let lan_self_ips = ctx.lan_self_ips ?? {};
	let mono = ctx.mono;
	let sample_opts = {
		warmup: !!ctx.warmup,
		allow_new: ctx.allow_new !== false,
		new_flow_cap: ctx.new_flow_cap ?? DEFAULT_NEW_FLOW_CAP
	};

	let has_any_bytes = false;
	let has_hw_offload = false;
	let step_deltas = {};
	let conn_by_ip = {};
	let canon_cache = {};

	let fast_canon = (ip) => {
		if (!ip)
			return '';
		if (index(ip, ':') < 0)
			return ip;
		let v = canon_cache[ip];
		if (v == null) {
			v = canon_ip(ip);
			canon_cache[ip] = v;
		}
		return v;
	};

	return {
		feed: (line) => {
			if (!has_hw_offload && type(line) == 'string' && index(line, '[HW_OFFLOAD]') >= 0)
				has_hw_offload = true;
			let parsed = parse_conntrack_line(line);
			if (!parsed)
				return;
			has_any_bytes = true;
			if (parsed.hw_offload)
				has_hw_offload = true;

			let s1k = fast_canon(parsed.s1);
			let d1k = fast_canon(parsed.d1);
			let s2k = parsed.s2 ? fast_canon(parsed.s2) : null;
			let m1 = lan_ip_to_mac[s1k];
			let m2 = lan_ip_to_mac[d1k];
			let m2r = s2k ? lan_ip_to_mac[s2k] : null;

			// Track per-LAN-IP connection counts for fast snapshot cache reuse
			if (m1)
				conn_by_ip[s1k] = (conn_by_ip[s1k] ?? 0) + 1;
			if (m2 && d1k != s1k)
				conn_by_ip[d1k] = (conn_by_ip[d1k] ?? 0) + 1;
			else if (m2r && s2k != s1k && s2k != d1k)
				conn_by_ip[s2k] = (conn_by_ip[s2k] ?? 0) + 1;

			let mac = null, rx = 0, tx = 0;
			if (m1 && !m2 && !lan_self_ips[d1k]) {
				mac = m1;
				tx = parsed.b1;
				rx = parsed.b2;
			} else if (!m1 && !lan_self_ips[s1k] && (m2 || m2r)) {
				mac = m2 ?? m2r;
				rx = parsed.b1;
				tx = parsed.b2;
			} else {
				return;
			}

			let fkey = parsed.proto + '|' + s1k + '|' + parsed.sp1 + '|' + d1k + '|' + parsed.dp1;
			let delta = sample_conntrack_flow(baselines, fkey, rx, tx, mono, sample_opts);
			let drx = delta[0];
			let dtx = delta[1];

			if (!totals[mac])
				totals[mac] = { rx: 0, tx: 0 };
			if (drx > 0)
				totals[mac].rx += drx;
			if (dtx > 0)
				totals[mac].tx += dtx;
			if (!step_deltas[mac])
				step_deltas[mac] = [0, 0];
			step_deltas[mac][0] += drx;
			step_deltas[mac][1] += dtx;
		},
		finish: () => {
			prune_conntrack_flows(baselines, mono);
			return {
				has_any_bytes,
				has_hw_offload,
				step_deltas,
				conn_by_ip
			};
		}
	};
}

function process_conntrack_lines(lines, ctx) {
	let proc = create_conntrack_processor(ctx);
	for (let line in (lines ?? []))
		proc.feed(line);
	return proc.finish();
}

function process_conntrack_file(file_handle, ctx) {
	let proc = create_conntrack_processor(ctx);
	let line;
	while ((line = file_handle.read('line')) != null && length(line))
		proc.feed(line);
	return proc.finish();
}

function parse_nlbw_json(raw) {
	if (type(raw) != 'string' || !length(trim(raw)))
		return null;
	let usage = null;
	try {
		usage = json(raw);
	} catch (e) {
		return null;
	}
	if (type(usage?.columns) != 'array')
		return null;
	let cols = {};
	for (let i, k in usage.columns)
		cols[k] = +i;
	if (cols.mac == null || cols.rx_bytes == null || cols.tx_bytes == null)
		return null;

	let totals = {};
	for (let row in (usage.data ?? [])) {
		let mac = normalize_mac(row?.[cols.mac]);
		if (!mac || mac == '00:00:00:00:00:00')
			continue;
		if (!totals[mac])
			totals[mac] = { rx: 0, tx: 0 };
		totals[mac].rx += +row[cols.rx_bytes] || 0;
		totals[mac].tx += +row[cols.tx_bytes] || 0;
	}
	return totals;
}

function date_key(ts) {
	let lt = localtime(ts);
	return sprintf('%04d-%02d-%02d', lt.year, lt.mon, lt.mday);
}

function recent_date_keys(now_ts, keep_days) {
	let days = keep_days ?? DAILY_KEEP_DAYS;
	let out = [];
	for (let i = days - 1; i >= 0; i--)
		push(out, date_key(now_ts - i * 86400));
	return out;
}

function empty_hourly() {
	let arr = [];
	for (let h = 0; h < 24; h++)
		push(arr, [0, 0]);
	return arr;
}

function build_daily_views(daily_raw, now_ts) {
	let dates = recent_date_keys(now_ts, DAILY_KEEP_DAYS);
	let today_key = dates[length(dates) - 1];
	let daily_days = (type(daily_raw?.days) == 'object') ? daily_raw.days : {};

	let today_totals = {};
	if (type(daily_days[today_key]) == 'object') {
		for (let mac, pair in daily_days[today_key]) {
			if (type(pair) == 'array' && length(pair) >= 2)
				today_totals[mac] = { rx: +pair[0] || 0, tx: +pair[1] || 0 };
		}
	}

	let daily_by_mac = {};
	for (let i = 0; i < length(dates); i++) {
		let dk = dates[i];
		let bucket = daily_days[dk];
		if (type(bucket) != 'object')
			continue;
		for (let mac, pair in bucket) {
			if (type(pair) != 'array' || length(pair) < 2)
				continue;
			if (!daily_by_mac[mac]) {
				daily_by_mac[mac] = [];
				for (let j = 0; j < length(dates); j++)
					push(daily_by_mac[mac], [0, 0]);
			}
			daily_by_mac[mac][i] = [+pair[0] || 0, +pair[1] || 0];
		}
	}

	let wan_days_raw = (type(daily_raw?.wan_days) == 'object') ? daily_raw.wan_days : {};
	let home_daily = [];
	for (let i = 0; i < length(dates); i++) {
		let dk = dates[i];
		let wd = wan_days_raw[dk];
		let rx = 0, tx = 0;
		if (type(wd) == 'array' && length(wd) >= 2 && ((+wd[0] || 0) + (+wd[1] || 0)) > 0) {
			rx = +wd[0] || 0;
			tx = +wd[1] || 0;
		} else if (type(daily_days[dk]) == 'object') {
			for (let mac, pair in daily_days[dk]) {
				if (type(pair) == 'array' && length(pair) >= 2) {
					rx += (+pair[0] || 0);
					tx += (+pair[1] || 0);
				}
			}
		}
		push(home_daily, [rx, tx]);
	}

	let home_hourly = [];
	if (daily_raw?.wan_hourly_day == today_key && type(daily_raw?.wan_hourly) == 'array' && length(daily_raw.wan_hourly) == 24) {
		for (let h = 0; h < 24; h++) {
			let hp = daily_raw.wan_hourly[h];
			push(home_hourly, (type(hp) == 'array' && length(hp) >= 2) ? [+hp[0] || 0, +hp[1] || 0] : [0, 0]);
		}
	} else {
		home_hourly = empty_hourly();
	}

	let current_hour = localtime(now_ts).hour ?? 0;

	return {
		dates,
		today_key,
		today_totals,
		daily_by_mac,
		home_daily,
		home_hourly,
		current_hour
	};
}

export {
	MISSING_FLOW_TTL,
	MAX_MISSING_FLOWS,
	DEFAULT_NEW_FLOW_CAP,
	DAILY_KEEP_DAYS,
	adaptive_conntrack_interval,
	parse_conntrack_line,
	sample_conntrack_flow,
	prune_conntrack_flows,
	create_conntrack_processor,
	process_conntrack_lines,
	process_conntrack_file,
	parse_nlbw_json,
	date_key,
	recent_date_keys,
	empty_hourly,
	build_daily_views
};
