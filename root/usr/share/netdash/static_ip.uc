'use strict';

import * as fs from 'fs';
import { cursor } from 'uci';
import { is_valid_ipv4, ipv4_to_int, int_to_ipv4, normalize_mac } from './iputil.uc';
import { read_dhcp_leases } from './hosts.uc';

// In-place native /etc/config/dhcp static host binding read, assign, update, and unbind.

const DHCP_CONFIG_PATH = '/etc/config/dhcp';

function normalize_mac_list(val) {
	let out = [];
	let chunks = type(val) == 'array' ? val : (type(val) == 'string' ? [val] : []);
	for (let item in chunks) {
		if (type(item) != 'string') continue;
		for (let tok in split(trim(item), /\s+/)) {
			let nm = normalize_mac(tok);
			if (nm) push(out, nm);
		}
	}
	return out;
}

function clean_hostname(val) {
	if (type(val) != 'string')
		return '';
	let s = trim(replace(replace(val, '\0', ''), /[[:cntrl:]]/g, ''));
	s = replace(s, /[^A-Za-z0-9._-]/g, '-');
	s = replace(s, /^-+|-+$/g, '');
	if (length(s) > 48)
		s = substr(s, 0, 48);
	return s;
}

function get_lan_info(cfg, call_fn) {
	let st = call_fn ? call_fn('network.interface.lan', 'status', {}) : {};
	let addr = st?.['ipv4-address']?.[0]?.address;
	let mask = st?.['ipv4-address']?.[0]?.mask ?? 24;
	if (!is_valid_ipv4(addr)) {
		let uci_ip = cfg.get('network', 'lan', 'ipaddr');
		if (type(uci_ip) == 'array' && length(uci_ip)) uci_ip = uci_ip[0];
		if (type(uci_ip) == 'string') {
			let parts = split(trim(uci_ip), '/');
			if (is_valid_ipv4(parts[0])) {
				addr = parts[0];
				if (length(parts) >= 2 && +parts[1] > 0 && +parts[1] <= 32)
					mask = +parts[1];
			}
		}
	}
	if (!is_valid_ipv4(addr))
		return { ip: null, mask: 24, subnet: null };
	let ip_n = ipv4_to_int(addr);
	let shift_bits = 32 - mask;
	let net_n = (ip_n >> shift_bits) << shift_bits;
	return {
		ip: addr,
		mask,
		subnet: int_to_ipv4(net_n) + '/' + mask,
		net_int: net_n
	};
}

function find_dhcp_host(cfg, mac) {
	let found = null;
	cfg.foreach('dhcp', 'host', (s) => {
		if (found) return;
		let macs = normalize_mac_list(s.mac);
		for (let m in macs) {
			if (m == mac) {
				found = {
					sid: s['.name'],
					section: s,
					macs,
					multi_mac: length(macs) > 1
				};
				break;
			}
		}
	});
	return found;
}

function check_ip_conflict(cfg, ip, mac) {
	let conflict = null;
	cfg.foreach('dhcp', 'host', (s) => {
		if (conflict) return;
		if (type(s.ip) != 'string' || trim(s.ip) != ip) return;
		let macs = normalize_mac_list(s.mac);
		let is_self = false;
		for (let m in macs) {
			if (m == mac) { is_self = true; break; }
		}
		if (!is_self) {
			let who = (type(s.name) == 'string' && length(trim(s.name))) ? trim(s.name) : (macs[0] ?? '其他设备');
			conflict = 'IP ' + ip + ' 已被静态租约「' + who + '」占用';
		}
	});
	return conflict;
}

function suggest_static_ip(cfg, lan_info, lease_ip) {
	if (is_valid_ipv4(lease_ip))
		return lease_ip;
	if (!lan_info?.ip)
		return '';
	let used = {};
	used[lan_info.ip] = true;
	cfg.foreach('dhcp', 'host', (s) => {
		if (type(s.ip) == 'string' && is_valid_ipv4(s.ip))
			used[trim(s.ip)] = true;
	});
	let base = lan_info.net_int;
	for (let host = 100; host <= 240; host++) {
		let cand = int_to_ipv4(base + host);
		if (cand && !used[cand])
			return cand;
	}
	return '';
}

function reload_dnsmasq(opts) {
	if (opts?.no_reload)
		return;
	if (type(opts?.reload_fn) == 'function') {
		opts.reload_fn();
		return;
	}
	system('/etc/init.d/dnsmasq reload >/dev/null 2>&1 || true');
}

function get_static_ip(req, call_fn, opts) {
	req = req ?? {};
	let mac = normalize_mac(req.mac);
	if (!mac)
		return { ok: false, error: '缺少有效的 MAC 地址' };

	let cfg = opts?.cfg ?? cursor();
	let lan_info = get_lan_info(cfg, call_fn);
	let dhcp_entry = find_dhcp_host(cfg, mac);

	let lease = null;
	let leases_res = read_dhcp_leases(cfg, call_fn, {
		in_rpcd: !!opts?.in_rpcd,
		lease_files: opts?.lease_files
	});
	let lmatch = leases_res.by_mac[mac];
	if (lmatch) {
		lease = {
			ip: lmatch.ipaddr ?? null,
			hostname: lmatch.hostname ?? null,
			expires: lmatch.expires ?? null
		};
	}

	let binding = {
		bound: false,
		multi_mac: false,
		ip: '',
		name: ''
	};
	if (dhcp_entry) {
		binding = {
			bound: true,
			multi_mac: dhcp_entry.multi_mac,
			ip: type(dhcp_entry.section.ip) == 'string' ? trim(dhcp_entry.section.ip) : '',
			name: type(dhcp_entry.section.name) == 'string' ? trim(dhcp_entry.section.name) : ''
		};
	}

	return {
		ok: true,
		mac,
		lan_ip: lan_info.ip,
		lan_subnet: lan_info.subnet,
		lease,
		binding,
		suggested_ip: binding.bound && length(binding.ip) ? binding.ip : suggest_static_ip(cfg, lan_info, lease?.ip)
	};
}

function save_static_ip(req, call_fn, opts) {
	req = req ?? {};
	let mac = normalize_mac(req.mac);
	if (!mac)
		return { ok: false, error: '缺少有效的 MAC 地址' };

	let action = req.action == 'delete' ? 'delete' : 'save';
	let cfg = opts?.cfg ?? cursor();
	let backup = opts?.no_backup ? null : fs.readfile(DHCP_CONFIG_PATH);

	let restore = () => {
		if (type(backup) == 'string')
			fs.writefile(DHCP_CONFIG_PATH, backup);
	};

	if (action == 'delete') {
		let entry = find_dhcp_host(cfg, mac);
		if (!entry)
			return { ok: true, mac, action: 'delete', removed: false };

		if (entry.multi_mac) {
			let remain = filter(entry.macs, m => m != mac);
			if (length(remain))
				cfg.set('dhcp', entry.sid, 'mac', remain);
			else
				cfg.delete('dhcp', entry.sid);
		} else {
			cfg.delete('dhcp', entry.sid);
		}

		if (!cfg.commit('dhcp')) {
			restore();
			return { ok: false, error: '提交 DHCP 配置失败，已回滚' };
		}
		reload_dnsmasq(opts);
		return { ok: true, mac, action: 'delete', removed: true };
	}

	let ip = type(req.ip) == 'string' ? trim(req.ip) : '';
	if (!is_valid_ipv4(ip))
		return { ok: false, error: '请输入有效的 IPv4 地址' };

	let lan_info = get_lan_info(cfg, call_fn);
	if (lan_info.ip && ip == lan_info.ip)
		return { ok: false, error: '不能将静态 IP 设为路由器自身 LAN 地址' };

	let conflict = check_ip_conflict(cfg, ip, mac);
	if (conflict)
		return { ok: false, error: conflict };

	let name = clean_hostname(req.name);
	let entry = find_dhcp_host(cfg, mac);
	let sid = null;

	if (entry && !entry.multi_mac) {
		sid = entry.sid;
	} else {
		if (entry && entry.multi_mac) {
			let remain = filter(entry.macs, m => m != mac);
			cfg.set('dhcp', entry.sid, 'mac', remain);
		}
		sid = cfg.add('dhcp', 'host');
	}

	if (!sid)
		return { ok: false, error: '无法创建 DHCP 静态租约段' };

	cfg.set('dhcp', sid, 'mac', mac);
	cfg.set('dhcp', sid, 'ip', ip);
	if (length(name))
		cfg.set('dhcp', sid, 'name', name);
	else
		cfg.delete('dhcp', sid, 'name');

	if (!cfg.commit('dhcp')) {
		restore();
		return { ok: false, error: '保存 DHCP 静态租约失败，已回滚' };
	}

	reload_dnsmasq(opts);
	return {
		ok: true,
		mac,
		action: 'save',
		binding: { bound: true, ip, name }
	};
}

export {
	clean_hostname,
	check_ip_conflict,
	get_static_ip,
	save_static_ip
};
