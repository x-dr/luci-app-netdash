'use strict';

import * as fs from 'fs';
import { normalize_mac } from './iputil.uc';

// Dual-mode wireless collector: ubus iwinfo (default) and standalone CLI iwinfo.
// Automatically falls back to CLI on Wi-Fi 7 MLO (mld-*) devices to avoid legacy rpcd-mod-iwinfo crashes.

function find_iwinfo_bin() {
	for (let p in ['/usr/bin/iwinfo', '/sbin/iwinfo', '/usr/sbin/iwinfo']) {
		if (fs.access(p, 'x'))
			return p;
	}
	return null;
}

function run_cmd(cmd) {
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
		if (length(out) > 1048576)
			break;
	}
	p.close();
	return out;
}

function has_mld_interfaces(glob_fn) {
	let g = glob_fn ?? fs.glob;
	if (length(g('/sys/class/net/mld-*') ?? []) > 0)
		return true;
	if (length(g('/sys/kernel/debug/ieee80211/mld-phy*') ?? []) > 0)
		return true;
	if (length(g('/sys/class/ieee80211/mld-phy*') ?? []) > 0)
		return true;
	return false;
}

function has_wireless_hardware(glob_fn) {
	let g = glob_fn ?? fs.glob;
	if (length(g('/sys/class/ieee80211/phy*') ?? []) > 0)
		return true;
	if (length(g('/sys/class/net/*/wireless') ?? []) > 0)
		return true;
	return false;
}

function freq_to_band(freq) {
	let f = +(freq ?? 0);
	if (f >= 5900)
		return '6 GHz';
	if (f >= 5000)
		return '5 GHz';
	return '2.4 GHz';
}

function detect_wifi_gen(sta) {
	let rx = sta?.rx ?? {};
	let tx = sta?.tx ?? {};
	if (rx.eht || tx.eht) return 'Wi-Fi 7';
	if (rx.he || tx.he) return 'Wi-Fi 6';
	if (rx.vht || tx.vht) return 'Wi-Fi 5';
	if (rx.ht || tx.ht) return 'Wi-Fi 4';
	return null;
}

function format_wifi_encryption(enc) {
	if (type(enc) != 'object')
		return null;
	if (!enc.enabled)
		return '无加密';
	let wpa = type(enc.wpa) == 'array' ? enc.wpa : [];
	let auth = type(enc.authentication) == 'array' ? enc.authentication : [];
	let has1 = false, has2 = false, has3 = false;
	for (let v in wpa) {
		if (+v == 1) has1 = true;
		if (+v == 2) has2 = true;
		if (+v == 3) has3 = true;
	}
	let has_sae = false, has_owe = false;
	for (let a in auth) {
		let la = lc('' + a);
		if (index(la, 'sae') >= 0) has_sae = true;
		if (la == 'owe') has_owe = true;
	}
	if (has2 && (has3 || has_sae))
		return 'WPA2/WPA3';
	if (has3 || has_sae)
		return 'WPA3';
	if (has1 && has2)
		return 'WPA/WPA2';
	if (has2)
		return 'WPA2';
	if (has1)
		return 'WPA';
	if (has_owe)
		return 'OWE';
	if (enc.wep)
		return 'WEP';
	if (type(enc.description) == 'string' && length(trim(enc.description))) {
		let d = lc(enc.description);
		if (index(d, 'wpa2') >= 0 && (index(d, 'wpa3') >= 0 || index(d, 'sae') >= 0))
			return 'WPA2/WPA3';
		if (index(d, 'wpa3') >= 0 || index(d, 'sae') >= 0)
			return 'WPA3';
		if (index(d, 'wpa2') >= 0)
			return 'WPA2';
		if (index(d, 'wpa') >= 0)
			return 'WPA';
		if (index(d, 'owe') >= 0)
			return 'OWE';
		if (index(d, 'wep') >= 0)
			return 'WEP';
	}
	return '已加密';
}

function parse_cli_devices(text) {
	let devs = [];
	let seen = {};
	for (let line in split(text ?? '', '\n')) {
		let m = match(line, /^([A-Za-z0-9_.:-]+)\s+ESSID:/);
		if (m && !seen[m[1]]) {
			seen[m[1]] = true;
			push(devs, m[1]);
		}
	}
	return devs;
}

function parse_cli_info(text) {
	let r = {};
	for (let line in split(text ?? '', '\n')) {
		let essid = match(line, /ESSID:\s*"(.*)"/);
		if (essid) {
			r.ssid = essid[1];
			continue;
		}
		let ap = match(line, /Access Point:\s*([0-9A-Fa-f:]{17})/);
		if (ap) {
			r.bssid = ap[1];
			continue;
		}
		let mode = match(line, /Mode:\s*([A-Za-z0-9_-]+)/);
		if (mode)
			r.mode = mode[1];

		let ch = match(line, /Channel:\s*(\d+)\s*\(([0-9.]+)\s*GHz\)/);
		if (ch) {
			r.channel = +ch[1];
			r.frequency = int(+ch[2] * 1000 + 0.5);
		} else {
			let ch_only = match(line, /Channel:\s*(\d+)/);
			if (ch_only && r.channel == null)
				r.channel = +ch_only[1];
		}

		let txp = match(line, /Tx-Power:\s*(-?\d+)\s*dBm/);
		if (txp)
			r.txpower = +txp[1];

		let htm = match(line, /HT Mode:\s*([A-Za-z0-9_+-]+)/);
		if (htm && htm[1] != 'unknown')
			r.htmode = htm[1];

		let enc = match(line, /Encryption:\s*(.+?)\s*$/);
		if (enc) {
			let desc = trim(enc[1]);
			let is_none = (lc(desc) == 'none' || lc(desc) == 'unknown');
			r.encryption = {
				enabled: !is_none,
				description: desc
			};
		}

		let htmodes = match(line, /HT modes:\s*(.+?)\s*$/);
		if (htmodes)
			r.htmodes = split(trim(htmodes[1]), /\s+/);
	}
	if (!r.htmode && type(r.htmodes) == 'array' && length(r.htmodes))
		r.htmode = r.htmodes[length(r.htmodes) - 1];
	return r;
}

function parse_cli_assoclist(text) {
	if (!text || index(text, 'No station connected') >= 0 || index(text, 'No information') >= 0)
		return [];
	let stations = [];
	let cur = null;

	function parse_rate_line(line) {
		let m = match(line, /(RX|TX):\s+([0-9.]+)\s+Mbit\/s(.*)$/);
		if (!m)
			return null;
		let rest = m[3] ?? '';
		let entry = {
			rate: int(+m[2] * 1000 + 0.5)
		};
		let mhz = match(rest, /(\d+)\s*MHz/);
		if (mhz)
			entry.mhz = +mhz[1];
		let nss = match(rest, /(\d+)\s+spatial\s+streams?/);
		if (nss)
			entry.nss = +nss[1];
		let up = uc(rest);
		if (index(up, 'EHT') >= 0) entry.eht = true;
		else if (index(up, 'HE-MCS') >= 0 || index(up, ' HE ') >= 0) entry.he = true;
		else if (index(up, 'VHT') >= 0) entry.vht = true;
		else if (index(up, 'MCS') >= 0 || index(up, 'HT') >= 0) entry.ht = true;
		return { dir: lc(m[1]), entry };
	}

	for (let line in split(text, '\n')) {
		let mm = match(line, /^([0-9a-fA-F:]{17})\s+(-?\d+)\s+dBm\s*\/\s*(-?\d+)\s+dBm/);
		if (mm) {
			let mac = normalize_mac(mm[1]);
			if (!mac)
				continue;
			cur = {
				mac,
				signal: +mm[2],
				noise: +mm[3],
				connected_time: null,
				rx: {},
				tx: {}
			};
			push(stations, cur);
			continue;
		}
		if (!cur)
			continue;
		let parsed = parse_rate_line(line);
		if (parsed)
			cur[parsed.dir] = parsed.entry;
	}
	return stations;
}

function radio_sort_tier(r) {
	let s = lc(r.ssid ?? '');
	let d = lc(r.device ?? '');
	if (r.is_backhaul)
		return 3;
	if (index(s, 'guest') >= 0 || index(s, '访客') >= 0 || index(d, 'guest') >= 0)
		return 2;
	if (index(s, 'iot') >= 0 || index(d, 'iot') >= 0)
		return 1;
	return 0;
}

function normalize_wifi_data(raw_list) {
	let radios = [];
	let clients = {};

	for (let entry in (raw_list ?? [])) {
		let radio = entry.device;
		let rinfo = entry.info ?? {};
		let assoc = entry.assoc ?? [];
		let freq = rinfo.frequency ?? 0;
		let band = freq_to_band(freq);
		let ssid_l = lc(rinfo.ssid ?? '');
		let dev_l = lc(radio ?? '');
		let is_bh = match(ssid_l, /^(bh[-_]|backhaul)/) != null || match(dev_l, /(^|[-_])(bh|backhaul|mesh)/) != null;

		if (rinfo.mode == 'Master' && type(rinfo.ssid) == 'string' && length(rinfo.ssid)) {
			push(radios, {
				device: radio,
				ssid: rinfo.ssid,
				band,
				channel: rinfo.channel ?? null,
				frequency: rinfo.frequency ?? null,
				txpower: rinfo.txpower ?? null,
				htmode: rinfo.htmode ?? null,
				encryption: format_wifi_encryption(rinfo.encryption),
				clients: length(assoc),
				is_backhaul: is_bh
			});
		}

		for (let station in assoc) {
			let mac = normalize_mac(station?.mac);
			if (!mac)
				continue;
			let rx_rate = station.rx?.rate ? int(station.rx.rate / 100.0 + 0.5) / 10.0 : null;
			let tx_rate = station.tx?.rate ? int(station.tx.rate / 100.0 + 0.5) / 10.0 : null;
			clients[mac] = {
				device: radio,
				ssid: rinfo.ssid ?? null,
				band,
				channel: rinfo.channel ?? null,
				signal: station.signal ?? null,
				noise: station.noise ?? null,
				connected_time: station.connected_time ?? null,
				wifi_gen: detect_wifi_gen(station),
				mhz: station.rx?.mhz ?? station.tx?.mhz ?? null,
				nss: station.rx?.nss ?? station.tx?.nss ?? null,
				rx_rate,
				tx_rate
			};
		}
	}

	sort(radios, (a, b) => {
		let ta = radio_sort_tier(a);
		let tb = radio_sort_tier(b);
		if (ta != tb)
			return ta - tb;
		let fa = a.frequency ?? 0;
		let fb = b.frequency ?? 0;
		if (fa != fb)
			return fa - fb;
		return (a.ssid ?? '') < (b.ssid ?? '') ? -1 : ((a.ssid ?? '') > (b.ssid ?? '') ? 1 : 0);
	});

	return { radios, clients };
}

function query_wireless(call_fn, cfg_mode, deps) {
	let mode = lc(trim('' + (cfg_mode ?? 'auto')));
	if (mode != 'cli' && mode != 'ubus')
		mode = 'auto';

	let bin = (type(deps) == 'object' && exists(deps, 'iwinfo_bin')) ? deps.iwinfo_bin : find_iwinfo_bin();
	let exec_fn = deps?.run_cmd ?? run_cmd;
	let has_mld = (type(deps) == 'object' && exists(deps, 'has_mld')) ? !!deps.has_mld : has_mld_interfaces();
	let no_ubus = !!(deps?.no_ubus);

	let use_cli = (mode == 'cli') || no_ubus;
	if (mode == 'auto' && has_mld && bin)
		use_cli = true;

	let devices = [];
	if (use_cli) {
		if (bin) {
			let can_probe = (type(deps?.run_cmd) == 'function') || has_wireless_hardware(deps?.glob_fn);
			if (can_probe)
				devices = parse_cli_devices(exec_fn(bin + ' 2>/dev/null'));
		}
	} else {
		let ubus_devs = call_fn('iwinfo', 'devices', {});
		devices = type(ubus_devs?.devices) == 'array' ? ubus_devs.devices : [];
		if (!length(devices) && mode == 'auto' && bin && ubus_devs?.devices == null) {
			// Fallback to CLI when rpcd-mod-iwinfo is not installed
			use_cli = true;
			devices = parse_cli_devices(exec_fn(bin + ' 2>/dev/null'));
		} else if (mode == 'auto' && bin) {
			for (let d in devices) {
				if (type(d) == 'string' && match(d, /^mld-/)) {
					use_cli = true;
					break;
				}
			}
		}
	}

	let list = [];
	for (let dev in devices) {
		if (type(dev) != 'string' || !match(dev, /^[A-Za-z0-9_.:-]{1,32}$/))
			continue;
		let info = {};
		let assoc = [];
		if (use_cli && bin) {
			info = parse_cli_info(exec_fn(bin + ' ' + dev + ' info 2>/dev/null'));
			assoc = parse_cli_assoclist(exec_fn(bin + ' ' + dev + ' assoclist 2>/dev/null'));
		} else {
			info = call_fn('iwinfo', 'info', { device: dev }) ?? {};
			assoc = call_fn('iwinfo', 'assoclist', { device: dev })?.results ?? [];
		}
		push(list, { device: dev, info, assoc });
	}

	let norm = normalize_wifi_data(list);
	return {
		available: length(list) > 0,
		mode: length(list) == 0 ? 'none' : (use_cli ? 'cli' : 'ubus'),
		list,
		radios: norm.radios,
		clients: norm.clients
	};
}

export {
	has_mld_interfaces,
	has_wireless_hardware,
	freq_to_band,
	detect_wifi_gen,
	format_wifi_encryption,
	parse_cli_devices,
	parse_cli_info,
	parse_cli_assoclist,
	normalize_wifi_data,
	query_wireless
};
