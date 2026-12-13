'use strict';

import * as fs from 'fs';
import { connect } from 'ubus';
import { cursor } from 'uci';
import { is_public_ipv4 } from './iputil.uc';
import { discover_wans } from './wan.uc';

// Domestic public IPv4 probe with Bilibili -> Tencent fallback, WAN interface binding + retry,
// strict public IPv4 validation, and RAM cache with transient-failure preservation.

const PUBLIC_IP_PATH = '/tmp/netdash-public-ip.json';
const PUBLIC_IP_TMP = '/tmp/netdash-public-ip.json.new';
const PUBLIC_IP_LOCK = '/tmp/netdash-public-ip.lock';
const LOCK_STALE_SECONDS = 45;

const DEFAULT_DOMESTIC_URLS = [
	'https://api.live.bilibili.com/xlive/web-room/v1/index/getIpInfo',
	'https://r.inews.qq.com/api/ip2city'
];

function strip_region_suffix(s) {
	if (type(s) != 'string')
		return '';
	let v = trim(s);
	if (!length(v))
		return '';
	v = replace(v, /(省|市|特别行政区|回族自治区|维吾尔自治区|壮族自治区|自治区)$/, '');
	return trim(v);
}

function build_location_parts(country, province, city, isp) {
	let p_raw = trim('' + (province ?? ''));
	let c_raw = trim('' + (city ?? ''));
	let i_raw = trim('' + (isp ?? ''));
	let co_raw = trim('' + (country ?? ''));

	let p = strip_region_suffix(p_raw);
	let c = strip_region_suffix(c_raw);
	let i = replace(i_raw, /^中国/, '');
	i = trim(i);

	// Build compact tag for KPI card: prefer "省·运营商" (e.g. 广东·联通), else "省·市" (e.g. 广东·深圳)
	let short_parts = [];
	if (length(p))
		push(short_parts, p);
	if (length(i)) {
		push(short_parts, i);
	} else if (length(c) && c != p) {
		push(short_parts, c);
	} else if (!length(p) && length(c)) {
		push(short_parts, c);
	} else if (!length(short_parts) && length(co_raw)) {
		push(short_parts, co_raw);
	}

	let detail_parts = [];
	let seen = {};
	for (let seg in [co_raw, p_raw, c_raw, i_raw]) {
		if (length(seg) && !seen[seg]) {
			seen[seg] = true;
			push(detail_parts, seg);
		}
	}

	return {
		location: join('·', short_parts),
		detail: join(' ', detail_parts)
	};
}

function source_name_from_url(url) {
	let u = lc('' + (url ?? ''));
	if (index(u, 'bilibili.com') >= 0)
		return 'bilibili';
	if (index(u, 'inews.qq.com') >= 0 || index(u, 'qq.com') >= 0)
		return 'tencent';
	let m = match(u, /^https?:\/\/([^\/:?#]+)/);
	return m ? m[1] : 'custom';
}

function extract_public_ipv4_from_text(body) {
	if (type(body) != 'string' || !length(body))
		return null;
	// Pure POSIX/ucode tokenization on non-digit/dot delimiters (no PCRE)
	for (let tok in split(body, /[^0-9.]+/)) {
		if (length(tok) >= 7 && length(tok) <= 15 && is_public_ipv4(tok))
			return tok;
	}
	return null;
}

function parse_domestic_ip_response(body, url) {
	if (type(body) != 'string' || !length(trim(body)))
		return null;

	let src_name = source_name_from_url(url);
	let obj = null;
	try {
		obj = json(body);
	} catch (e) {
		obj = null;
	}

	if (type(obj) == 'object') {
		// 1. Bilibili getIpInfo: { code: 0, data: { addr, country, province, city, isp } }
		if (type(obj.data) == 'object' && type(obj.data.addr) == 'string') {
			let ip = trim(obj.data.addr);
			if (is_public_ipv4(ip)) {
				let loc = build_location_parts(obj.data.country, obj.data.province, obj.data.city, obj.data.isp);
				return {
					ip,
					location: loc.location,
					detail: loc.detail,
					source: src_name
				};
			}
			return null;
		}

		// 2. Tencent ip2city or generic JSON fields
		let candidates = [
			obj.ip,
			obj.clientIp,
			obj.geo?.clientIp,
			obj.query,
			obj.origin
		];
		for (let cand in candidates) {
			if (type(cand) == 'string') {
				let ip = trim(cand);
				if (is_public_ipv4(ip)) {
					let loc = build_location_parts(
						obj.country ?? obj.geo?.country,
						obj.province ?? obj.region ?? obj.regionName ?? obj.geo?.region,
						obj.city ?? obj.geo?.city,
						obj.isp ?? obj.org ?? obj.asOrganization ?? obj.geo?.asOrganization
					);
					return {
						ip,
						location: loc.location,
						detail: loc.detail,
						source: src_name
					};
				}
			}
		}
		return null;
	}

	// 3. Plain-text fallback for custom endpoints
	let text_ip = extract_public_ipv4_from_text(body);
	if (text_ip) {
		return {
			ip: text_ip,
			location: '',
			detail: '',
			source: src_name
		};
	}
	return null;
}

function is_safe_http_url(url) {
	if (type(url) != 'string')
		return false;
	let u = trim(url);
	if (!length(u) || length(u) > 512)
		return false;
	return match(u, /^https?:\/\/[A-Za-z0-9._:\/?&=+%~-]+$/) != null;
}

function get_configured_urls(cfg) {
	let urls = [];
	if (cfg) {
		let raw = cfg.get('netdash', 'main', 'domestic_ip_urls');
		let list = type(raw) == 'array' ? raw : (type(raw) == 'string' ? [raw] : []);
		for (let item in list) {
			let u = trim('' + (item ?? ''));
			if (is_safe_http_url(u))
				push(urls, u);
		}
	}
	return length(urls) ? urls : DEFAULT_DOMESTIC_URLS;
}

function run_cmd(cmd) {
	let p = fs.popen(cmd, 'r');
	if (!p)
		return { ok: false, out: '' };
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
		if (length(out) > 131072)
			break;
	}
	let rc = p.close();
	return { ok: rc == 0, out };
}

function find_http_client() {
	for (let p in ['/usr/bin/curl', '/bin/curl', '/usr/local/bin/curl']) {
		if (fs.access(p, 'x'))
			return { kind: 'curl', bin: p };
	}
	for (let p in ['/bin/uclient-fetch', '/usr/bin/uclient-fetch']) {
		if (fs.access(p, 'x'))
			return { kind: 'uclient-fetch', bin: p };
	}
	return null;
}

function fetch_url_text(url, wan_dev, client) {
	if (!is_safe_http_url(url) || !client)
		return { ok: false, body: '', method: 'none' };

	let safe_dev = (type(wan_dev) == 'string' && match(wan_dev, /^[A-Za-z0-9_.:-]{1,32}$/)) ? wan_dev : null;

	if (client.kind == 'curl') {
		if (safe_dev) {
			let r1 = run_cmd(client.bin + " -4 -fsS --connect-timeout 4 --max-time 6 --interface '" + safe_dev + "' '" + url + "' 2>/dev/null");
			if (r1.ok && length(trim(r1.out)))
				return { ok: true, body: r1.out, method: 'curl_iface' };
		}
		let r2 = run_cmd(client.bin + " -4 -fsS --connect-timeout 4 --max-time 6 '" + url + "' 2>/dev/null");
		if (r2.ok && length(trim(r2.out)))
			return { ok: true, body: r2.out, method: 'curl_direct' };
		return { ok: false, body: '', method: 'curl' };
	}

	let r3 = run_cmd(client.bin + " -4 -q -T 6 -O - '" + url + "' 2>/dev/null");
	if (r3.ok && length(trim(r3.out)))
		return { ok: true, body: r3.out, method: 'uclient_fetch' };
	return { ok: false, body: '', method: 'uclient_fetch' };
}

function read_public_ip_cache(path) {
	let raw = fs.readfile(path ?? PUBLIC_IP_PATH);
	if (!raw)
		return null;
	try {
		let obj = json(raw);
		return type(obj) == 'object' ? obj : null;
	} catch (e) {
		return null;
	}
}

function write_public_ip_cache(payload, path, tmp_path) {
	let target = path ?? PUBLIC_IP_PATH;
	let tmp = tmp_path ?? PUBLIC_IP_TMP;
	if (fs.writefile(tmp, sprintf('%J', payload))) {
		fs.rename(tmp, target);
		return true;
	}
	return false;
}

function is_public_ip_running(now_ts) {
	let st = fs.stat(PUBLIC_IP_LOCK);
	if (!st)
		return false;
	let now = now_ts ?? time();
	if (st.mtime != null && (now - st.mtime) > LOCK_STALE_SECONDS) {
		fs.rmdir(PUBLIC_IP_LOCK);
		return false;
	}
	return true;
}

function probe_domestic_ip(opts) {
	let now = opts?.now ?? time();
	let wan = opts?.wan ?? null;
	let wan_ip = wan?.ip ?? null;
	let wan_dev = (wan && !wan.bypass) ? (wan.device ?? null) : null;
	let prev_cache = (type(opts) == 'object' && exists(opts, 'prev_cache')) ? opts.prev_cache : read_public_ip_cache();

	// 1. Short-circuit when WAN interface already holds a public IPv4
	if (type(wan_ip) == 'string' && is_public_ipv4(wan_ip)) {
		let prev_same = (prev_cache && prev_cache.ip == wan_ip);
		return {
			ok: true,
			ip: wan_ip,
			location: prev_same ? (prev_cache.location ?? '') : '',
			detail: prev_same && length(prev_cache.detail ?? '') ? prev_cache.detail : 'WAN 公网直连',
			source: 'wan',
			method: 'wan_direct',
			time: now,
			wan_ip,
			device: wan?.device ?? null,
			error: null
		};
	}

	let urls = opts?.urls ?? DEFAULT_DOMESTIC_URLS;
	let fetch_fn = opts?.fetch_fn;
	if (!fetch_fn) {
		let client = find_http_client();
		fetch_fn = (u, dev) => fetch_url_text(u, dev, client);
	}

	let last_err = 'all domestic sources failed';
	for (let u in urls) {
		if (!is_safe_http_url(u))
			continue;
		let attempts = [];
		if (opts?.fetch_fn) {
			push(attempts, () => fetch_fn(u, wan_dev));
		} else {
			let client = find_http_client();
			if (client && client.kind == 'curl' && wan_dev && match(wan_dev, /^[A-Za-z0-9_.:-]{1,32}$/)) {
				push(attempts, () => {
					let r1 = run_cmd(client.bin + " -4 -fsS --connect-timeout 4 --max-time 6 --interface '" + wan_dev + "' '" + u + "' 2>/dev/null");
					return { ok: r1.ok && length(trim(r1.out)) > 0, body: r1.out, method: 'curl_iface' };
				});
			}
			push(attempts, () => fetch_url_text(u, null, client));
		}

		for (let run_attempt in attempts) {
			let res = run_attempt();
			if (!res || !res.ok || !length(trim(res.body ?? ''))) {
				last_err = 'fetch failed: ' + source_name_from_url(u);
				continue;
			}
			let parsed = parse_domestic_ip_response(res.body, u);
			if (parsed && is_public_ipv4(parsed.ip)) {
				return {
					ok: true,
					ip: parsed.ip,
					location: parsed.location,
					detail: parsed.detail,
					source: parsed.source,
					method: res.method ?? 'http',
					time: now,
					wan_ip,
					device: wan?.device ?? null,
					error: null
				};
			}
			last_err = 'invalid or non-public ip from ' + source_name_from_url(u);
		}
	}

	// Transient failure: preserve previous valid cache if WAN IP has not changed
	if (prev_cache && is_public_ipv4(prev_cache.ip) && prev_cache.wan_ip == wan_ip) {
		return {
			ok: false,
			ip: prev_cache.ip,
			location: prev_cache.location ?? '',
			detail: prev_cache.detail ?? '',
			source: prev_cache.source ?? null,
			method: prev_cache.method ?? 'cached',
			time: prev_cache.time ?? now,
			last_attempt: now,
			wan_ip,
			device: wan?.device ?? prev_cache.device ?? null,
			error: last_err
		};
	}

	return {
		ok: false,
		ip: null,
		location: '',
		detail: '',
		source: null,
		method: null,
		time: now,
		wan_ip,
		device: wan?.device ?? null,
		error: last_err
	};
}

function trigger_public_ip_refresh() {
	if (is_public_ip_running())
		return { started: false, running: true, reason: 'already_running' };
	let rc = system(
		"if mkdir '" + PUBLIC_IP_LOCK + "' 2>/dev/null; then " +
		"( trap 'rmdir \"" + PUBLIC_IP_LOCK + "\" 2>/dev/null' EXIT; " +
		"/usr/libexec/netdash-run public_ip >/dev/null 2>&1 ) </dev/null >/dev/null 2>&1 & " +
		"exit 0; else exit 1; fi"
	);
	if (rc == 0)
		return { started: true, running: true, reason: 'started' };
	return { started: false, running: true, reason: 'locked' };
}

function run_cli() {
	let cfg = cursor();
	let bus = connect();
	let call_fn = (obj, method, args) => {
		try {
			return bus ? (bus.call(obj, method, args ?? {}) ?? {}) : {};
		} catch (e) {
			return {};
		}
	};
	let wan_info = discover_wans(cfg, call_fn);
	let urls = get_configured_urls(cfg);
	let result = probe_domestic_ip({
		now: time(),
		wan: wan_info.primary,
		urls
	});
	write_public_ip_cache(result);
	print(sprintf('%J\n', result));
	return result;
}

export {
	PUBLIC_IP_PATH,
	PUBLIC_IP_LOCK,
	DEFAULT_DOMESTIC_URLS,
	strip_region_suffix,
	build_location_parts,
	source_name_from_url,
	extract_public_ipv4_from_text,
	parse_domestic_ip_response,
	is_safe_http_url,
	get_configured_urls,
	read_public_ip_cache,
	write_public_ip_cache,
	is_public_ip_running,
	probe_domestic_ip,
	trigger_public_ip_refresh,
	run_cli
};
