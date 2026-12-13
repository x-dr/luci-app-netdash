'use strict';

import { cursor } from 'uci';
import { normalize_mac } from './iputil.uc';
import { parse_wan_config } from './wan.uc';
import { DEFAULT_DOMESTIC_URLS, is_safe_http_url } from './public_ip.uc';
import { ALLOWED_ICONS, ALLOWED_ACCESS, clean_text } from './device_ops.uc';

// Dashboard settings persistence and JSON configuration backup / restore.

const BACKUP_FORMAT = 'luci-app-netdash-backup';
const DEFAULT_OVERSEAS_URL = 'https://ip.xxd.workers.dev/';

function to_bool_str(val, default_true) {
	if (val == null)
		return default_true ? '1' : '0';
	if (type(val) == 'bool')
		return val ? '1' : '0';
	let s = lc(trim('' + val));
	return (s == '0' || s == 'false' || s == 'no' || s == 'off') ? '0' : '1';
}

function sanitize_wan(raw) {
	let parsed = parse_wan_config(raw);
	return parsed.mode == 'explicit' ? join(',', parsed.names) : 'auto';
}

function clamp_int(val, def_val, min_v, max_v) {
	let n = +(val ?? def_val);
	if (n != n) n = def_val;
	n = int(n);
	if (n < min_v) n = min_v;
	if (n > max_v) n = max_v;
	return '' + n;
}

function restart_collector(opts) {
	if (opts?.no_reload)
		return;
	if (type(opts?.reload_fn) == 'function') {
		opts.reload_fn();
		return;
	}
	system('/etc/init.d/netdash-collector restart >/dev/null 2>&1 &');
}

function ensure_main_section(cfg) {
	if (cfg.get('netdash', 'main') == null)
		cfg.set('netdash', 'main', 'main');
}

function save_settings(req, opts) {
	req = req ?? {};
	let cfg = opts?.cfg ?? cursor();
	ensure_main_section(cfg);

	let prev_wan = '' + (cfg.get('netdash', 'main', 'wan') ?? 'auto');
	let prev_dom_auto = '' + (cfg.get('netdash', 'main', 'domestic_ip_auto') ?? '1');
	let prev_interval = '' + (cfg.get('netdash', 'main', 'interval') ?? '3');
	let prev_hist = '' + (cfg.get('netdash', 'main', 'history_minutes') ?? '15');

	let wan = exists(req, 'wan') ? sanitize_wan(req.wan) : prev_wan;
	let brand_title = exists(req, 'brand_title') ? clean_text(req.brand_title, 48) : clean_text(cfg.get('netdash', 'main', 'brand_title') ?? '', 48);
	let temp_layout = exists(req, 'temp_layout')
		? (lc(trim('' + (req.temp_layout ?? ''))) == 'stack' ? 'stack' : 'grid')
		: (lc(trim('' + (cfg.get('netdash', 'main', 'temp_layout') ?? 'grid'))) == 'stack' ? 'stack' : 'grid');
	let dom_auto = exists(req, 'domestic_ip_auto') ? to_bool_str(req.domestic_ip_auto, true) : prev_dom_auto;
	let ovs_enabled = exists(req, 'overseas_ip_enabled')
		? to_bool_str(req.overseas_ip_enabled, true)
		: to_bool_str(cfg.get('netdash', 'main', 'overseas_ip_enabled'), true);

	let ovs_url = trim('' + (exists(req, 'overseas_ip_url') ? (req.overseas_ip_url ?? '') : (cfg.get('netdash', 'main', 'overseas_ip_url') ?? DEFAULT_OVERSEAS_URL)));
	if (!length(ovs_url))
		ovs_url = DEFAULT_OVERSEAS_URL;
	if (!is_safe_http_url(ovs_url))
		return { ok: false, error: '境外出口 IP 接口地址必须为有效的 http:// 或 https:// URL' };

	let interval_s = exists(req, 'interval') ? clamp_int(req.interval, 3, 1, 30) : prev_interval;
	let hist_s = exists(req, 'history_minutes') ? clamp_int(req.history_minutes, 15, 1, 60) : prev_hist;

	cfg.set('netdash', 'main', 'wan', wan);
	cfg.set('netdash', 'main', 'brand_title', brand_title);
	cfg.set('netdash', 'main', 'temp_layout', temp_layout);
	cfg.set('netdash', 'main', 'domestic_ip_auto', dom_auto);
	cfg.set('netdash', 'main', 'overseas_ip_enabled', ovs_enabled);
	cfg.set('netdash', 'main', 'overseas_ip_url', ovs_url);
	if (exists(req, 'interval'))
		cfg.set('netdash', 'main', 'interval', interval_s);
	if (exists(req, 'history_minutes'))
		cfg.set('netdash', 'main', 'history_minutes', hist_s);

	if (exists(req, 'domestic_ip_urls') && type(req.domestic_ip_urls) == 'array') {
		let clean_urls = [];
		for (let u in req.domestic_ip_urls) {
			let su = trim('' + (u ?? ''));
			if (is_safe_http_url(su))
				push(clean_urls, su);
		}
		if (length(clean_urls))
			cfg.set('netdash', 'main', 'domestic_ip_urls', clean_urls);
	}

	if (!cfg.commit('netdash'))
		return { ok: false, error: '保存配置失败' };

	let need_restart = (wan != prev_wan || dom_auto != prev_dom_auto || interval_s != prev_interval || hist_s != prev_hist || exists(req, 'domestic_ip_urls'));
	if (need_restart)
		restart_collector(opts);

	return {
		ok: true,
		restarted_collector: need_restart,
		settings: {
			wan,
			brand_title,
			temp_layout,
			domestic_ip_auto: dom_auto != '0',
			overseas_ip_enabled: ovs_enabled != '0',
			overseas_ip_url: ovs_url
		}
	};
}

function export_config(opts) {
	let cfg = opts?.cfg ?? cursor();
	let raw_urls = cfg.get('netdash', 'main', 'domestic_ip_urls');
	let urls = type(raw_urls) == 'array' ? raw_urls : (type(raw_urls) == 'string' ? [raw_urls] : DEFAULT_DOMESTIC_URLS);

	let main = {
		brand_title: trim('' + (cfg.get('netdash', 'main', 'brand_title') ?? '')),
		wan: trim('' + (cfg.get('netdash', 'main', 'wan') ?? 'auto')) || 'auto',
		wifi_query: trim('' + (cfg.get('netdash', 'main', 'wifi_query') ?? 'auto')) || 'auto',
		collector: (cfg.get('netdash', 'main', 'collector') ?? '1') != '0',
		interval: +(cfg.get('netdash', 'main', 'interval') ?? 3) || 3,
		history_minutes: +(cfg.get('netdash', 'main', 'history_minutes') ?? 15) || 15,
		temp_layout: lc(trim('' + (cfg.get('netdash', 'main', 'temp_layout') ?? 'grid'))) == 'stack' ? 'stack' : 'grid',
		domestic_ip_auto: (cfg.get('netdash', 'main', 'domestic_ip_auto') ?? '1') != '0',
		domestic_ip_urls: urls,
		overseas_ip_enabled: (cfg.get('netdash', 'main', 'overseas_ip_enabled') ?? '1') != '0',
		overseas_ip_url: trim('' + (cfg.get('netdash', 'main', 'overseas_ip_url') ?? DEFAULT_OVERSEAS_URL)) || DEFAULT_OVERSEAS_URL
	};

	let devices = [];
	cfg.foreach('netdash', 'device', (s) => {
		let mac = normalize_mac(s.mac);
		if (!mac) return;
		push(devices, {
			mac,
			name: clean_text(s.name ?? '', 48),
			icon: lc(clean_text(s.icon ?? '', 24)),
			access: lc(clean_text(s.access ?? '', 16))
		});
	});
	sort(devices, (a, b) => a.mac < b.mac ? -1 : (a.mac > b.mac ? 1 : 0));

	return {
		ok: true,
		backup: {
			format: BACKUP_FORMAT,
			version: 1,
			exported_at: opts?.now ?? time(),
			main,
			devices
		}
	};
}

function import_config(req, opts) {
	req = req ?? {};
	let data = req.payload;
	if (type(data) == 'string') {
		try {
			data = json(data);
		} catch (e) {
			return { ok: false, error: '备份文件不是有效的 JSON 格式' };
		}
	}
	if (type(data) != 'object')
		return { ok: false, error: '备份数据结构无效' };

	// Support importing either the raw backup object or the { backup: {...} } wrapper
	if (type(data.backup) == 'object' && data.backup.format == BACKUP_FORMAT)
		data = data.backup;

	if (data.format != BACKUP_FORMAT)
		return { ok: false, error: '不支持的备份格式（需为 luci-app-netdash-backup）' };

	let main = type(data.main) == 'object' ? data.main : {};
	let ovs_url = trim('' + (main.overseas_ip_url ?? DEFAULT_OVERSEAS_URL)) || DEFAULT_OVERSEAS_URL;
	if (!is_safe_http_url(ovs_url))
		return { ok: false, error: '备份中的境外出口 IP URL 无效' };

	let cfg = opts?.cfg ?? cursor();
	ensure_main_section(cfg);

	cfg.set('netdash', 'main', 'brand_title', clean_text(main.brand_title ?? '', 48));
	cfg.set('netdash', 'main', 'wan', sanitize_wan(main.wan ?? 'auto'));
	let wq = lc(trim('' + (main.wifi_query ?? 'auto')));
	cfg.set('netdash', 'main', 'wifi_query', (wq == 'ubus' || wq == 'cli') ? wq : 'auto');
	cfg.set('netdash', 'main', 'collector', to_bool_str(main.collector, true));
	cfg.set('netdash', 'main', 'interval', clamp_int(main.interval, 3, 1, 30));
	cfg.set('netdash', 'main', 'history_minutes', clamp_int(main.history_minutes, 15, 1, 60));
	cfg.set('netdash', 'main', 'temp_layout', lc(trim('' + (main.temp_layout ?? 'grid'))) == 'stack' ? 'stack' : 'grid');
	cfg.set('netdash', 'main', 'domestic_ip_auto', to_bool_str(main.domestic_ip_auto, true));
	cfg.set('netdash', 'main', 'overseas_ip_enabled', to_bool_str(main.overseas_ip_enabled, true));
	cfg.set('netdash', 'main', 'overseas_ip_url', ovs_url);

	if (type(main.domestic_ip_urls) == 'array') {
		let clean_urls = [];
		for (let u in main.domestic_ip_urls) {
			let su = trim('' + (u ?? ''));
			if (is_safe_http_url(su))
				push(clean_urls, su);
		}
		if (length(clean_urls))
			cfg.set('netdash', 'main', 'domestic_ip_urls', clean_urls);
	}

	// Replace custom device entries cleanly
	let old_sids = [];
	cfg.foreach('netdash', 'device', (s) => {
		push(old_sids, s['.name']);
	});
	for (let sid in old_sids)
		cfg.delete('netdash', sid);

	let imported = 0;
	let seen_mac = {};
	for (let d in (type(data.devices) == 'array' ? data.devices : [])) {
		let mac = normalize_mac(d?.mac);
		if (!mac || seen_mac[mac])
			continue;
		let name = clean_text(d?.name ?? '', 48);
		let icon = lc(clean_text(d?.icon ?? '', 24));
		if (!ALLOWED_ICONS[icon]) icon = '';
		let access = lc(clean_text(d?.access ?? '', 16));
		if (!ALLOWED_ACCESS[access]) access = '';
		if (!length(name) && !length(icon) && !length(access))
			continue;
		let sid = cfg.add('netdash', 'device');
		if (!sid) continue;
		cfg.set('netdash', sid, 'mac', mac);
		if (length(name)) cfg.set('netdash', sid, 'name', name);
		if (length(icon)) cfg.set('netdash', sid, 'icon', icon);
		if (length(access)) cfg.set('netdash', sid, 'access', access);
		seen_mac[mac] = true;
		imported++;
	}

	if (!cfg.commit('netdash'))
		return { ok: false, error: '恢复配置写入失败' };

	restart_collector(opts);
	return { ok: true, devices_imported: imported };
}

export {
	BACKUP_FORMAT,
	DEFAULT_OVERSEAS_URL,
	save_settings,
	export_config,
	import_config
};
