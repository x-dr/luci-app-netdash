'use strict';

import * as fs from 'fs';
import { strip_vlan } from './wan.uc';

function read_str(path) {
	let v = fs.readfile(path);
	return v == null ? null : trim(v);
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

function parse_json_safe(raw) {
	if (type(raw) != 'string' || !length(raw))
		return null;
	try {
		return json(raw);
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
		if (length(out) > 1048576)
			break;
	}
	p.close();
	return out;
}

function clean_board_model(b) {
	let raw = trim('' + (b?.model ?? ''));
	let cleaned = replace(raw, /(Default string|To be filled by O\.E\.M\.|System Product Name|System manufacturer|Not Specified)/ig, '');
	cleaned = trim(replace(cleaned, /\s+/g, ' '));
	if (length(cleaned) >= 2 && !match(cleaned, /^[\s\/.,_-]+$/))
		return cleaned;
	let sys = trim('' + (b?.system ?? ''));
	if (length(sys) >= 2)
		return sys;
	let host = trim('' + (b?.hostname ?? ''));
	return length(host) ? host : (length(raw) ? raw : 'OpenWrt');
}

function parse_cpu_stat(raw) {
	let lines = split(trim(raw ?? ''), '\n');
	let cpu_line = lines[0] ?? '';
	let ticks = [];
	if (length(cpu_line)) {
		let parts = split(trim(cpu_line), /\s+/);
		shift(parts);
		for (let p in parts)
			push(ticks, +p);
	}
	let cores = 0;
	for (let line in lines) {
		if (match(line, /^cpu[0-9]+\s/))
			cores++;
	}
	return {
		ticks: length(ticks) >= 4 ? ticks : null,
		cores: cores > 0 ? cores : null
	};
}

function calc_cpu_percent(now_ticks, prev_ticks) {
	if (!now_ticks || !prev_ticks || length(now_ticks) < 4 || length(prev_ticks) < 4)
		return null;
	let limit = length(now_ticks) < length(prev_ticks) ? length(now_ticks) : length(prev_ticks);
	if (limit > 8)
		limit = 8;
	let total = 0;
	let diffs = [];
	for (let i = 0; i < limit; i++) {
		let d = now_ticks[i] - prev_ticks[i];
		if (d < 0)
			return null;
		push(diffs, d);
		total += d;
	}
	if (total <= 0)
		return null;
	let idle = diffs[3] + (diffs[4] ?? 0);
	let pct = 100.0 * (1.0 - (idle * 1.0) / total);
	if (pct < 0) pct = 0;
	if (pct > 100) pct = 100;
	return int(pct * 10.0 + 0.5) / 10.0;
}

function read_cpu_freq_mhz() {
	let paths = [
		'/sys/devices/system/cpu/cpufreq/policy0/scaling_cur_freq',
		'/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq',
		'/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_cur_freq',
		'/sys/devices/system/cpu/cpufreq/policy0/cpuinfo_max_freq',
		'/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq'
	];
	for (let p in paths) {
		let khz = read_num(p);
		if (khz != null && khz > 0)
			return int(khz / 1000.0 + 0.5);
	}
	// Fallback for x86 / VMs without cpufreq sysfs
	let cpuinfo = fs.readfile('/proc/cpuinfo');
	if (cpuinfo) {
		let m = match(cpuinfo, /cpu MHz\s*:\s*([0-9.]+)/);
		if (m && +m[1] > 0)
			return int(+m[1] + 0.5);
	}
	return null;
}

function normalize_temp_c(raw_val) {
	if (raw_val == null)
		return null;
	let v = +raw_val;
	if (v != v)
		return null;
	let c = (v > 200 || v < -200) ? (v / 1000.0) : v;
	if (c <= 0 || c >= 150)
		return null;
	return int(c * 10.0 + 0.5) / 10.0;
}

function pick_cpu_temperature(thermal_zones, hwmon_sensors) {
	let primary = [];
	let other = [];
	let acpi = [];

	for (let z in (thermal_zones ?? [])) {
		let c = normalize_temp_c(z?.temp);
		if (c == null)
			continue;
		let zt = lc(trim('' + (z?.type ?? '')));
		if (index(zt, 'cpu') >= 0 || index(zt, 'soc') >= 0 || index(zt, 'nss') >= 0 ||
			index(zt, 'tsens') >= 0 || index(zt, 'cluster') >= 0 || zt == 'x86_pkg_temp' ||
			index(zt, 'coretemp') >= 0 || index(zt, 'k10temp') >= 0 || index(zt, 'zenpower') >= 0) {
			push(primary, c);
		} else if (zt == 'acpitz') {
			push(acpi, c);
		} else if (!match(zt, /wcss|wifi|wlan|ath\d|mt7[69]|iwl/)) {
			push(other, c);
		}
	}

	if (!length(primary)) {
		for (let h in (hwmon_sensors ?? [])) {
			let hname = lc(trim('' + (h?.name ?? '')));
			if (hname == 'k10temp' || hname == 'zenpower' || index(hname, 'cpu_thermal') >= 0 || index(hname, 'soc_thermal') >= 0) {
				let c = normalize_temp_c(h?.temp);
				if (c != null)
					push(primary, c);
			} else if (hname == 'coretemp') {
				let pkgs = [];
				let cores = [];
				for (let s in (h?.inputs ?? [])) {
					let c = normalize_temp_c(s?.temp);
					if (c == null)
						continue;
					let lbl = lc(trim('' + (s?.label ?? '')));
					if (index(lbl, 'package') >= 0)
						push(pkgs, c);
					else
						push(cores, c);
				}
				for (let v in (length(pkgs) ? pkgs : cores))
					push(primary, v);
			}
		}
	}

	if (length(primary)) return max(...primary);
	if (length(other)) return max(...other);
	if (length(acpi)) return max(...acpi);
	return null;
}

function pick_wifi_temperatures(ieee80211_temps, hwmon_sensors, iwpriv_temps, thermal_zones) {
	let details = [];
	for (let item in (ieee80211_temps ?? [])) {
		let c = normalize_temp_c(item?.temp);
		if (c != null)
			push(details, { name: item.name ?? 'phy', label: item.label ?? 'Wi-Fi', temp: c });
	}
	if (!length(details)) {
		for (let h in (hwmon_sensors ?? [])) {
			let hname = lc(trim('' + (h?.name ?? '')));
			if (!match(hname, /ath\d|ath11k|ath10k|ath12k|mt7[69]|iwl|wifi|wlan|phy|brcm|rtw/))
				continue;
			let c = normalize_temp_c(h?.temp);
			if (c != null)
				push(details, { name: hname, label: h.label ?? hname, temp: c });
		}
	}
	if (!length(details)) {
		for (let z in (thermal_zones ?? [])) {
			let zt = lc(trim('' + (z?.type ?? '')));
			if (!match(zt, /wcss|wifi|wlan|ath\d|ath11k|mt7[69]/))
				continue;
			let c = normalize_temp_c(z?.temp);
			if (c != null)
				push(details, { name: zt, label: z.type ?? zt, temp: c });
		}
	}
	if (!length(details)) {
		for (let item in (iwpriv_temps ?? [])) {
			let c = normalize_temp_c(item?.temp);
			if (c != null)
				push(details, { name: item.name ?? 'wifi', label: item.label ?? 'Wi-Fi', temp: c });
		}
	}
	let wifi_max = length(details) ? max(...map(details, x => x.temp)) : null;
	return { wifi: wifi_max, wifi_details: details };
}

function collect_temperatures(radios) {
	let zones = [];
	for (let z in (fs.glob('/sys/class/thermal/thermal_zone*') ?? [])) {
		let t = read_num(z + '/temp');
		if (t != null)
			push(zones, { type: read_str(z + '/type') ?? '', temp: t });
	}

	let hwmons = [];
	for (let h in (fs.glob('/sys/class/hwmon/hwmon*') ?? [])) {
		let hname = read_str(h + '/name') ?? '';
		let t1 = read_num(h + '/temp1_input');
		let inputs = [];
		if (lc(hname) == 'coretemp') {
			for (let tf in (fs.glob(h + '/temp*_input') ?? [])) {
				let tv = read_num(tf);
				if (tv == null)
					continue;
				let lbl_path = replace(tf, /_input$/, '_label');
				push(inputs, { label: read_str(lbl_path) ?? '', temp: tv });
			}
		}
		push(hwmons, { name: hname, label: hname, temp: t1, inputs });
	}

	let ieee = [];
	for (let tp in (fs.glob('/sys/class/ieee80211/phy*/device/hwmon/hwmon*/temp1_input') ?? [])) {
		let t = read_num(tp);
		if (t == null)
			continue;
		let pm = match(tp, /\/ieee80211\/(phy\d+)\//);
		let phy = pm ? pm[1] : 'wifi';
		push(ieee, { name: phy, label: 'Wi-Fi (' + phy + ')', temp: t });
	}

	let iwpriv_list = [];
	if (!length(ieee) && length(radios ?? [])) {
		let has_hwmon_wifi = false;
		for (let h in hwmons) {
			if (match(lc(h.name), /ath\d|ath11k|ath10k|ath12k|mt7[69]|iwl|wifi|wlan|phy|brcm|rtw/) && normalize_temp_c(h.temp) != null) {
				has_hwmon_wifi = true;
				break;
			}
		}
		if (!has_hwmon_wifi) {
			let iwpriv = fs.access('/usr/sbin/iwpriv', 'x') ? '/usr/sbin/iwpriv' : (fs.access('/sbin/iwpriv', 'x') ? '/sbin/iwpriv' : null);
			if (iwpriv) {
				let seen_bands = {};
				for (let r in radios) {
					if (!match(r?.device ?? '', /^[A-Za-z0-9_.-]{1,24}$/) || seen_bands[r.band])
						continue;
					let out = run_cmd(iwpriv + ' ' + r.device + ' stat 2>/dev/null');
					let m = match(out, /CurrentTemperature\s*=\s*(-?\d+)/);
					if (m) {
						push(iwpriv_list, { name: r.device, label: r.band ?? 'Wi-Fi', temp: +m[1] });
						seen_bands[r.band] = true;
					}
				}
			}
		}
	}

	let cpu = pick_cpu_temperature(zones, hwmons);
	let wt = pick_wifi_temperatures(ieee, hwmons, iwpriv_list, zones);
	return {
		cpu,
		wifi: wt.wifi,
		wifi_details: wt.wifi_details
	};
}

function detect_features(env) {
	let e = env ?? {};
	let ecm_loaded = !!e.ecm_loaded;
	let qca_nss_drv = !!e.qca_nss_drv;
	let ecm_fe_sel = e.ecm_front_end_selection; // 0=auto, 1=NSS, 2=SFE, 3=PPE, 4=NSS+SFE
	let hnat_hook = lc(trim('' + (e.hnat_hook ?? '')));
	let fw_sw = !!e.fw_sw;
	let fw_hw = !!e.fw_hw;
	let fw_fc = !!e.fw_fc;
	let ta_has_fp = !!e.ta_has_fp;
	let ta_fp = lc(trim('' + (e.ta_fp ?? '')));
	let ta_fo_hw = !!e.ta_fo_hw;
	let ta_mh_eth = e.ta_mh_eth !== false;
	let ta_has_fc = !!e.ta_has_fc;
	let ta_fc = !!e.ta_fc;
	let sfe_mod = !!e.sfe_mod;
	let fc_mod = !!e.fc_mod;
	let hw_flows = !!e.hw_flows;

	let offload;
	// Priority 1: QCA NSS / ECM hardware acceleration
	let nss_active = (ecm_loaded && qca_nss_drv && ecm_fe_sel != 2) ||
		(ecm_loaded && (ecm_fe_sel == 1 || ecm_fe_sel == 4 || (ecm_fe_sel == null && !sfe_mod))) ||
		(qca_nss_drv && !!e.nss_debug_present);
	let mtk_hnat_on = (hnat_hook == 'enabled' || hnat_hook == '1') ||
		(ta_fp == 'mediatek_hnat' && ta_mh_eth && hnat_hook != 'disabled' && hnat_hook != '0');
	let ta_disabled = ta_has_fp && (ta_fp == 'none' || ta_fp == '0' || ta_fp == 'off' || ta_fp == 'disabled');
	let ta_other_hnat = (ta_fp != 'mediatek_hnat' && index(ta_fp, 'hnat') >= 0);

	if (nss_active) {
		offload = { enabled: true, mode: 'nss', label: 'NSS 硬件加速' };
	} else if (mtk_hnat_on) {
		offload = { enabled: true, mode: 'hw', label: 'MTK HNAT 硬件加速' };
	} else if (ta_disabled) {
		offload = { enabled: false, mode: 'off', label: '未开启加速' };
	} else if (fw_hw || hw_flows || ta_fp == 'hw' || ta_other_hnat || ta_fp == 'flow_offloading_hw' || (ta_fp == 'flow_offloading' && ta_fo_hw)) {
		offload = { enabled: true, mode: 'hw', label: '硬件流卸载' };
	} else if (index(ta_fp, 'shortcut_fe') >= 0 || ta_fp == 'sfe' || ta_fp == 'fast_classifier' || sfe_mod || (ecm_loaded && ecm_fe_sel == 2)) {
		offload = { enabled: true, mode: 'sfe', label: 'SFE 快速转发' };
	} else if (fw_sw || ta_fp == 'flow_offloading' || ta_fp == 'sw') {
		offload = { enabled: true, mode: 'sw', label: '软件流卸载' };
	} else {
		offload = { enabled: false, mode: 'off', label: '未开启加速' };
	}

	if (hw_flows)
		offload.hw_flows = true;

	let cca = lc(trim('' + (e.congestion_algo ?? '')));
	let congestion = {
		enabled: cca == 'bbr' || cca == 'bbr2' || cca == 'bbr3',
		algo: length(cca) ? cca : null,
		label: length(cca) ? (uc(cca) + (index(cca, 'bbr') == 0 ? ' 拥塞控制' : ' 算法')) : null
	};

	let fullcone_on = ta_has_fc ? ta_fc : (fw_fc || fc_mod);
	let fullcone = {
		enabled: !!fullcone_on,
		label: 'FullCone NAT'
	};

	return { offload, congestion, fullcone };
}

function collect_features(cfg, has_hw_offload_flows) {
	let fw_sw = false, fw_hw = false, fw_fc = false;
	let ta_has_fp = false, ta_fp = '', ta_fo_hw = false, ta_mh_eth = true;
	let ta_has_fc = false, ta_fc = false;

	if (cfg) {
		cfg.foreach('firewall', 'defaults', (s) => {
			if (s.flow_offloading == '1') fw_sw = true;
			if (s.flow_offloading_hw == '1') fw_hw = true;
			if (s.fullcone == '1' || s.fullcone == '2') fw_fc = true;
		});
		cfg.foreach('turboacc', 'turboacc', (s) => {
			if (s.fastpath != null && length(trim('' + s.fastpath))) {
				ta_has_fp = true;
				ta_fp = lc(trim('' + s.fastpath));
			}
			if (s.fastpath_fo_hw == '1' || s.hw_flow == '1')
				ta_fo_hw = true;
			if (s.fastpath_mh_eth_hnat == '0')
				ta_mh_eth = false;
			if (s.sfe_flow == '1' && !ta_has_fp) {
				ta_has_fp = true;
				ta_fp = 'sfe';
			}
			if (s.fullcone != null && length(trim('' + s.fullcone))) {
				ta_has_fc = true;
				let fc_val = trim('' + s.fullcone);
				ta_fc = (fc_val == '1' || fc_val == '2');
			} else if (s.fullcone_nat != null && length(trim('' + s.fullcone_nat))) {
				ta_has_fc = true;
				let fc_val = trim('' + s.fullcone_nat);
				ta_fc = (fc_val == '1' || fc_val == '2');
			}
		});
	}

	let ecm_loaded = fs.access('/sys/module/ecm');
	let qca_nss_drv = fs.access('/sys/module/qca_nss_drv') || fs.access('/sys/module/qca_nss_dp') ||
		fs.access('/sys/module/qca_nss_ppe') || fs.access('/proc/sys/dev/nss');
	let nss_debug_present = fs.access('/sys/kernel/debug/ecm') || fs.access('/sys/kernel/debug/qca-nss-drv') ||
		fs.access('/sys/kernel/debug/qca-nss-dp');
	let ecm_fe_sel = read_num('/sys/module/ecm/parameters/front_end_selection');
	let hnat_hook = read_str('/sys/kernel/debug/hnat/hook_toggle') ?? '';
	let sfe_mod = fs.access('/sys/module/shortcut_fe') || fs.access('/sys/module/fast_classifier');
	let fc_mod = fs.access('/sys/module/xt_FULLCONENAT') || fs.access('/sys/module/nft_fullcone');
	let cca = read_str('/proc/sys/net/ipv4/tcp_congestion_control') ?? '';

	return detect_features({
		ecm_loaded,
		qca_nss_drv,
		nss_debug_present,
		ecm_front_end_selection: ecm_fe_sel,
		hnat_hook,
		fw_sw,
		fw_hw,
		fw_fc,
		ta_has_fp,
		ta_fp,
		ta_fo_hw,
		ta_mh_eth,
		ta_has_fc,
		ta_fc,
		sfe_mod,
		fc_mod,
		hw_flows: !!has_hw_offload_flows,
		congestion_algo: cca
	});
}

function parse_hex_num(s) {
	if (type(s) != 'string')
		return 0;
	let m = match(lc(trim(s)), /^0x([0-9a-f]+)$/);
	if (!m)
		return +s || 0;
	return hex(m[1]);
}

function parse_swconfig_links(text) {
	let links = {};
	let cur = null;
	for (let line in split(text ?? '', '\n')) {
		let pm = match(line, /^Port\s+(\d+):/);
		if (pm) {
			cur = +pm[1];
			continue;
		}
		if (cur == null)
			continue;
		let lm = match(line, /link:.*link:(up|down)/);
		if (lm) {
			let up = lm[1] == 'up';
			let sm = match(line, /speed:(\d+)base/);
			let speed = (up && sm) ? +sm[1] : null;
			let duplex = up ? (match(line, /full-duplex/) ? 'full' : (match(line, /half-duplex/) ? 'half' : null)) : null;
			links[cur] = { up, speed, duplex };
		}
	}
	return links;
}

function read_netdev_port(dev, label, role, media) {
	let carrier = read_num('/sys/class/net/' + dev + '/carrier');
	let up = carrier == 1;
	let speed = up ? read_num('/sys/class/net/' + dev + '/speed') : null;
	if (speed != null && speed <= 0)
		speed = null;
	let duplex = up ? read_str('/sys/class/net/' + dev + '/duplex') : null;
	return {
		name: dev,
		label,
		role,
		media: media || 'rj45',
		up,
		speed,
		duplex
	};
}

function is_physical_wired_dev(name, switch_cpu_devs) {
	if (type(name) != 'string' || !length(name) || switch_cpu_devs?.[name])
		return false;
	if (index(name, '.') >= 0 || index(name, ':') >= 0 || !match(name, /^[A-Za-z0-9_-]{1,32}$/))
		return false;
	if (match(lc(name), /^(lo|br-|veth|docker|tun|tap|wg|tailscale|utun|sit|gre|ip6tnl|ip6gre|erspan|gretap|teql|pppoe|ifb|dummy|mihomo|clash|nikki|sing|dae|xray|v2ray|zt|cni|flannel|podman|virbr)/))
		return false;
	if (match(lc(name), /^(wlan|phy[0-9]|ra[0-9]|rai[0-9]|rax[0-9]|apcli|wds|wl[0-9]|ath[0-9]|wifi|mesh|mld-)/))
		return false;
	let base = '/sys/class/net/' + name;
	if (!fs.access(base + '/carrier'))
		return false;
	if (fs.access(base + '/wireless') || fs.access(base + '/phy80211'))
		return false;
	let ntype = read_num(base + '/type');
	if (ntype != null && ntype != 1)
		return false;
	return true;
}

function collect_ports(cfg, wans, lan_status, uplink_role) {
	let ports = [];
	let seen = {};
	let wan_phys_devs = {};
	let board_cfg = parse_json_safe(fs.readfile('/etc/board.json'));

	let switch_cpu_devs = {};
	let sfp_masks = {};
	if (type(board_cfg?.switch) == 'object') {
		for (let sw, swcfg in board_cfg.switch) {
			for (let p in (swcfg?.ports ?? [])) {
				if (type(p?.device) == 'string')
					switch_cpu_devs[p.device] = sw;
			}
		}
	}
	if (type(board_cfg?.led) == 'object') {
		for (let key, led in board_cfg.led) {
			if (led?.type == 'switch' && led?.trigger && led?.port_mask) {
				let lname = lc((key ?? '') + ' ' + (led.name ?? ''));
				if (match(lname, /sfp|fiber|optical/))
					sfp_masks[led.trigger] = (sfp_masks[led.trigger] ?? 0) | parse_hex_num(led.port_mask);
			}
		}
	}

	let resolve_wan_phys = (w) => {
		let d = strip_vlan(w?.phys_device ?? w?.status?.device);
		if (!d && w?.name && cfg) {
			let uci_dev = cfg.get('network', w.name, 'device') ?? cfg.get('network', w.name, 'ifname');
			if (type(uci_dev) == 'string')
				d = strip_vlan(uci_dev);
		}
		return d;
	};

	// 1. WAN physical ports (skipped when running as bypass LAN-only router)
	if (uplink_role != 'lan') {
		for (let w in (wans ?? [])) {
			let wd = resolve_wan_phys(w);
			if (type(wd) == 'string' && length(wd))
				wan_phys_devs[wd] = true;
		}
		if (cfg) {
			cfg.foreach('network', 'interface', (s) => {
				let iname = s['.name'];
				if (!iname || iname == 'loopback' || iname == 'lan')
					return;
				let d = strip_vlan(type(s.device) == 'string' ? s.device : (type(s.ifname) == 'string' ? s.ifname : null));
				if (type(d) == 'string' && is_physical_wired_dev(d, switch_cpu_devs))
					wan_phys_devs[d] = true;
			});
		}

		let wan_count = length(wans ?? []);
		for (let w in (wans ?? [])) {
			let wan_dev = resolve_wan_phys(w);
			if (type(wan_dev) == 'string' && !seen[wan_dev] && fs.access('/sys/class/net/' + wan_dev + '/carrier') && !switch_cpu_devs[wan_dev]) {
				let label = wan_count > 1 ? w.label : 'WAN';
				push(ports, read_netdev_port(wan_dev, label, 'wan', 'rj45'));
				seen[wan_dev] = true;
			}
		}
		if (!length(ports)) {
			let fallback_wan = strip_vlan(board_cfg?.network?.wan?.device);
			if (type(fallback_wan) == 'string' && fs.access('/sys/class/net/' + fallback_wan + '/carrier') && !switch_cpu_devs[fallback_wan]) {
				push(ports, read_netdev_port(fallback_wan, 'WAN', 'wan', 'rj45'));
				seen[fallback_wan] = true;
			}
		}
	}

	// 2. DSA / bridge / standalone LAN ports
	let dsa_lans = [];
	let add_lan_port = (name) => {
		if (type(name) != 'string' || seen[name] || wan_phys_devs[name])
			return;
		if (!is_physical_wired_dev(name, switch_cpu_devs))
			return;
		push(dsa_lans, name);
		seen[name] = true;
	};

	let lan_dev = lan_status?.l3_device ?? lan_status?.device ?? 'br-lan';
	if (type(lan_dev) == 'string' && match(lan_dev, /^[A-Za-z0-9_-]{1,32}$/)) {
		if (fs.access('/sys/class/net/' + lan_dev + '/brif')) {
			for (let p in (fs.glob('/sys/class/net/' + lan_dev + '/brif/*') ?? []))
				add_lan_port(split(p, '/')[6]);
		} else {
			add_lan_port(lan_dev);
		}
		if (cfg) {
			cfg.foreach('network', 'device', (s) => {
				if (s.name != lan_dev)
					return;
				let plist = type(s.ports) == 'array' ? s.ports : (type(s.ports) == 'string' ? split(trim(s.ports), /\s+/) : []);
				for (let p in plist)
					add_lan_port(p);
			});
		}
	}

	for (let path in (fs.glob('/sys/class/net/*/carrier') ?? [])) {
		let name = split(path, '/')[4];
		if (match(name, /^lan[0-9]+$/))
			add_lan_port(name);
	}

	if (!length(dsa_lans)) {
		for (let p in (board_cfg?.network?.lan?.ports ?? []))
			add_lan_port(p);
	}

	sort(dsa_lans, (a, b) => {
		let na = match(a, /^lan(\d+)$/), nb = match(b, /^lan(\d+)$/);
		if (na && nb) return +na[1] - +nb[1];
		if (na && !nb) return -1;
		if (!na && nb) return 1;
		let ea = match(a, /^eth(\d+)$/), eb = match(b, /^eth(\d+)$/);
		if (ea && eb) return +ea[1] - +eb[1];
		return a < b ? -1 : (a > b ? 1 : 0);
	});

	let max_lan_num = 0;
	for (let devname in dsa_lans) {
		let m = match(devname, /^lan(\d+)$/);
		let label = m ? ('LAN' + m[1]) : ('LAN (' + devname + ')');
		if (m && +m[1] > max_lan_num)
			max_lan_num = +m[1];
		push(ports, read_netdev_port(devname, label, 'lan', 'rj45'));
	}

	// 3. External swconfig switch ports
	if (type(board_cfg?.switch) == 'object' && fs.access('/sbin/swconfig', 'x')) {
		for (let sw, swcfg in board_cfg.switch) {
			if (!match(sw, /^[A-Za-z0-9_.-]{1,32}$/))
				continue;
			let links = parse_swconfig_links(run_cmd('/sbin/swconfig dev ' + sw + ' show 2>/dev/null'));
			let mask = sfp_masks[sw] ?? 0;
			let sw_ports = [];
			for (let p in (swcfg?.ports ?? [])) {
				if (type(p?.device) == 'string' || p?.num == null)
					continue;
				push(sw_ports, p);
			}
			sort(sw_ports, (a, b) => (+a.num) - (+b.num));
			for (let p in sw_ports) {
				let pnum = +p.num;
				let is_sfp = (mask & (1 << pnum)) != 0;
				let role = p.role == 'wan' ? 'wan' : 'lan';
				let label = is_sfp ? 'SFP+' : (role == 'wan' ? 'WAN' : ('LAN' + (++max_lan_num)));
				let st = links[pnum] ?? { up: false, speed: null, duplex: null };
				push(ports, {
					name: sw + ':p' + pnum,
					label,
					role,
					media: is_sfp ? 'sfp' : 'rj45',
					up: !!st.up,
					speed: st.speed,
					duplex: st.duplex
				});
			}
		}
	}

	return ports;
}

function collect_usb_ports() {
	let hubs = [];
	let attached = [];
	for (let p in (fs.glob('/sys/bus/usb/devices/*') ?? [])) {
		let name = split(p, '/')[5];
		if (!name || index(name, ':') >= 0)
			continue;
		let cls = read_str(p + '/bDeviceClass');
		if (!cls)
			continue;
		let spd = read_num(p + '/speed');
		if (match(name, /^usb\d+$/)) {
			let mc = read_num(p + '/maxchild') ?? 1;
			push(hubs, { name, bus: +substr(name, 3), speed: spd ?? 480, maxchild: mc > 0 ? mc : 1 });
		} else if (match(name, /^\d+-\d+(\.\d+)*$/)) {
			if (cls == '09')
				continue;
			let parts = split(name, '-');
			let bus = +parts[0];
			let port_num = +(split(parts[1], '.')[0]);
			let prod = read_str(p + '/product');
			let mfg = read_str(p + '/manufacturer');
			let label = prod ? (mfg && index(lc(prod), lc(mfg)) < 0 ? (mfg + ' ' + prod) : prod) : (mfg ?? ('USB 设备 ' + name));
			push(attached, {
				name,
				bus,
				port_num,
				speed: spd ?? 480,
				product: label
			});
		}
	}
	if (!length(hubs))
		return [];

	let max_usb3 = 0, max_usb2 = 0, has_usb3 = false;
	for (let h in hubs) {
		if (h.speed >= 5000) {
			has_usb3 = true;
			if (h.maxchild > max_usb3) max_usb3 = h.maxchild;
		} else {
			if (h.maxchild > max_usb2) max_usb2 = h.maxchild;
		}
	}
	let slot_count = max_usb3 > 0 ? max_usb3 : max_usb2;
	if (slot_count < length(attached))
		slot_count = length(attached);
	if (slot_count > 4)
		slot_count = 4;

	let result = [];
	for (let i = 1; i <= slot_count; i++) {
		let dev_found = null;
		for (let a in attached) {
			if (a.port_num == i) {
				dev_found = a;
				break;
			}
		}
		if (!dev_found && slot_count == 1 && length(attached) > 0)
			dev_found = attached[0];
		let gen_label = has_usb3 ? 'USB 3.0' : 'USB 2.0';
		push(result, {
			name: 'usb' + i,
			label: slot_count == 1 ? gen_label : ('USB ' + i),
			role: 'usb',
			media: 'usb',
			up: dev_found != null,
			speed: dev_found ? dev_found.speed : null,
			usb_gen: dev_found ? (dev_found.speed >= 5000 ? 'USB 3.0' : 'USB 2.0') : gen_label,
			product: dev_found ? dev_found.product : null
		});
	}
	return result;
}

function collect_storage(sys_info) {
	if (type(sys_info?.root) == 'object' && sys_info.root.total != null) {
		let total = (+sys_info.root.total) * 1024;
		let avail = (+(sys_info.root.avail ?? sys_info.root.free ?? 0)) * 1024;
		let used = total >= avail ? (total - avail) : 0;
		let pct = total > 0 ? int((used * 1000.0) / total + 0.5) / 10.0 : 0;
		return {
			total,
			used,
			avail,
			bavail: sys_info.root.avail ?? sys_info.root.free ?? 0,
			btotal: sys_info.root.total,
			frsize: 1024,
			percent: pct,
			mount: '/'
		};
	}
	let target = fs.access('/overlay') ? '/overlay' : '/';
	let out = run_cmd('df -k ' + target + ' 2>/dev/null');
	let lines = split(trim(out), '\n');
	if (length(lines) >= 2) {
		let cols = split(trim(lines[length(lines) - 1]), /\s+/);
		if (length(cols) >= 5 && +cols[1] > 0) {
			let btotal = +cols[1];
			let bused = +cols[2];
			let bavail = +cols[3];
			let total = btotal * 1024;
			let used = bused * 1024;
			let avail = bavail * 1024;
			let pct = total > 0 ? int((used * 1000.0) / total + 0.5) / 10.0 : 0;
			return {
				total,
				used,
				avail,
				bavail,
				btotal,
				frsize: 1024,
				percent: pct,
				mount: cols[5] ?? target
			};
		}
	}
	return null;
}

export {
	clean_board_model,
	parse_cpu_stat,
	calc_cpu_percent,
	read_cpu_freq_mhz,
	normalize_temp_c,
	pick_cpu_temperature,
	pick_wifi_temperatures,
	collect_temperatures,
	detect_features,
	collect_features,
	parse_swconfig_links,
	collect_ports,
	collect_usb_ports,
	collect_storage
};
