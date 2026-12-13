'use strict';

import { __set_mock_uci, __get_mock_uci, cursor } from 'uci';
import { __set_mock_ubus } from 'ubus';
import { save_device } from '../../root/usr/share/netdash/device_ops.uc';
import { get_static_ip, save_static_ip } from '../../root/usr/share/netdash/static_ip.uc';
import { BACKUP_FORMAT, save_settings, export_config, import_config } from '../../root/usr/share/netdash/settings.uc';

function assert(cond, msg) {
	if (!cond) {
		print('ASSERTION FAILED: ' + msg + '\n');
		exit(1);
	}
}

function assert_eq(actual, expected, msg) {
	if (actual !== expected) {
		print('ASSERTION FAILED: ' + msg + ' (got=' + sprintf('%J', actual) + ', expected=' + sprintf('%J', expected) + ')\n');
		exit(1);
	}
}

// =========================================================================
// 1. device_ops.uc: create, update, sanitize, delete on empty
// =========================================================================
__set_mock_uci({ netdash: { main: { '.type': 'main', wan: 'auto' } } });

let d_bad = save_device({ mac: 'not-a-mac', name: 'Bad' }, { cfg: cursor() });
assert_eq(d_bad.ok, false, 'invalid MAC rejected');

let d_add = save_device({ mac: 'AA-BB-CC-DD-EE-01', name: '  书房 MacBook\n ', icon: 'LAPTOP', access: '5G' }, { cfg: cursor() });
assert_eq(d_add.ok, true, 'device created');
assert_eq(d_add.mac, 'aa:bb:cc:dd:ee:01', 'MAC normalized lowercase');
assert_eq(d_add.name, '书房 MacBook', 'name trimmed and control chars stripped');
assert_eq(d_add.icon, 'laptop', 'valid icon saved');
assert_eq(d_add.access, '5g', 'valid access override saved');

let d_upd = save_device({ mac: 'aa:bb:cc:dd:ee:01', name: '主力机', icon: 'invalid_ico', access: 'auto' }, { cfg: cursor() });
assert_eq(d_upd.ok, true, 'device updated');
assert_eq(d_upd.name, '主力机', 'name updated');
assert_eq(d_upd.icon, null, 'invalid icon cleared');
assert_eq(d_upd.access, null, 'auto access cleared');

let d_del = save_device({ mac: 'aa:bb:cc:dd:ee:01', name: '', icon: 'auto', access: 'auto' }, { cfg: cursor() });
assert_eq(d_del.ok, true, 'empty values clear device');
assert_eq(d_del.deleted, true, 'device section deleted');

// =========================================================================
// 2. static_ip.uc: get, assign, conflict check, router IP guard, multi-MAC split, delete
// =========================================================================
__set_mock_uci({
	network: { lan: { '.type': 'interface', ipaddr: '192.168.1.1/24' } },
	dhcp: {
		h_nas: { '.type': 'host', mac: 'aa:bb:cc:dd:ee:10', ip: '192.168.1.10', name: 'NAS' },
		h_multi: { '.type': 'host', mac: ['aa:bb:cc:dd:ee:21', 'aa:bb:cc:dd:ee:22'], ip: '192.168.1.20', name: 'DualNIC' }
	}
});

let ubus_call = (obj, method) => {
	if (obj == 'network.interface.lan' && method == 'status')
		return { 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] };
	if (obj == 'luci-rpc' && method == 'getDHCPLeases') {
		return {
			dhcp_leases: [
				{ macaddr: 'aa:bb:cc:dd:ee:30', ipaddr: '192.168.1.130', hostname: 'iPad', expires: 3600 }
			]
		};
	}
	return {};
};

let reloads = 0;
let sip_opts = { cfg: cursor(), no_backup: true, reload_fn: () => { reloads++; } };

let g_unbound = get_static_ip({ mac: 'aa:bb:cc:dd:ee:30' }, ubus_call, { cfg: cursor() });
assert_eq(g_unbound.ok, true, 'get_static_ip ok');
assert_eq(g_unbound.lan_subnet, '192.168.1.0/24', 'lan subnet detected');
assert_eq(g_unbound.binding.bound, false, 'unbound initially');
assert_eq(g_unbound.suggested_ip, '192.168.1.130', 'suggests current lease IP');

// Reject router LAN IP
let s_router = save_static_ip({ mac: 'aa:bb:cc:dd:ee:30', action: 'save', ip: '192.168.1.1', name: 'iPad' }, ubus_call, sip_opts);
assert_eq(s_router.ok, false, 'rejects router LAN IP');

// Reject conflicting IP owned by NAS
let s_conflict = save_static_ip({ mac: 'aa:bb:cc:dd:ee:30', action: 'save', ip: '192.168.1.10', name: 'iPad' }, ubus_call, sip_opts);
assert_eq(s_conflict.ok, false, 'rejects IP conflict');
assert(index(s_conflict.error, 'NAS') >= 0, 'conflict error names occupant');

// Save new static IP
let s_new = save_static_ip({ mac: 'aa:bb:cc:dd:ee:30', action: 'save', ip: '192.168.1.130', name: 'My iPad!' }, ubus_call, sip_opts);
assert_eq(s_new.ok, true, 'new static IP saved');
assert_eq(s_new.binding.ip, '192.168.1.130', 'binding ip matches');
assert_eq(s_new.binding.name, 'My-iPad', 'hostname sanitized');
assert_eq(reloads, 1, 'dnsmasq reloaded once');

let g_bound = get_static_ip({ mac: 'aa:bb:cc:dd:ee:30' }, ubus_call, { cfg: cursor() });
assert_eq(g_bound.binding.bound, true, 'now bound');
assert_eq(g_bound.binding.ip, '192.168.1.130', 'bound ip read back');

// Multi-MAC safe split on save: modifying ee:21 must preserve ee:22 on original section
let s_split = save_static_ip({ mac: 'aa:bb:cc:dd:ee:21', action: 'save', ip: '192.168.1.21', name: 'NIC1' }, ubus_call, sip_opts);
assert_eq(s_split.ok, true, 'multi-MAC split save ok');
let g_sib = get_static_ip({ mac: 'aa:bb:cc:dd:ee:22' }, ubus_call, { cfg: cursor() });
assert_eq(g_sib.binding.bound, true, 'sibling MAC stays bound');
assert_eq(g_sib.binding.ip, '192.168.1.20', 'sibling MAC keeps original IP');
assert_eq(g_sib.binding.multi_mac, false, 'original section now single MAC');

// Delete single-MAC binding
let s_del = save_static_ip({ mac: 'aa:bb:cc:dd:ee:30', action: 'delete' }, ubus_call, sip_opts);
assert_eq(s_del.ok, true, 'delete static IP ok');
assert_eq(s_del.removed, true, 'static IP removed');
let g_after_del = get_static_ip({ mac: 'aa:bb:cc:dd:ee:30' }, ubus_call, { cfg: cursor() });
assert_eq(g_after_del.binding.bound, false, 'unbound after delete');

// =========================================================================
// 3. settings.uc: save_settings, selective restart, export_config, import_config
// =========================================================================
__set_mock_uci({
	netdash: {
		main: {
			'.type': 'main',
			wan: 'auto',
			brand_title: '',
			temp_layout: 'grid',
			domestic_ip_auto: '1',
			overseas_ip_enabled: '1',
			overseas_ip_url: 'https://ip.xxd.workers.dev/'
		},
		d1: { '.type': 'device', mac: 'aa:bb:cc:dd:ee:01', name: 'NAS', icon: 'server', access: 'wired' }
	}
});

let collector_restarts = 0;
let set_opts = { cfg: cursor(), reload_fn: () => { collector_restarts++; } };

// Reject unsafe overseas URL
let bad_url = save_settings({ overseas_ip_url: 'javascript:alert(1)' }, set_opts);
assert_eq(bad_url.ok, false, 'unsafe overseas URL rejected');

// UI-only change should NOT restart collector
let ui_only = save_settings({
	brand_title: 'Home 360V6',
	temp_layout: 'stack',
	overseas_ip_enabled: false,
	overseas_ip_url: 'https://ip.xxd.workers.dev/'
}, set_opts);
assert_eq(ui_only.ok, true, 'UI-only settings saved');
assert_eq(ui_only.restarted_collector, false, 'UI-only change skips collector restart');
assert_eq(collector_restarts, 0, 'reload_fn not called');

// Changing WAN triggers collector restart
let wan_chg = save_settings({ wan: 'wan,wan2', domestic_ip_auto: false }, set_opts);
assert_eq(wan_chg.ok, true, 'WAN settings saved');
assert_eq(wan_chg.restarted_collector, true, 'WAN change restarts collector');
assert_eq(collector_restarts, 1, 'reload_fn called once');

// Export config
let exp = export_config({ cfg: cursor(), now: 1765632000 });
assert_eq(exp.ok, true, 'export ok');
assert_eq(exp.backup.format, BACKUP_FORMAT, 'backup format matches');
assert_eq(exp.backup.main.brand_title, 'Home 360V6', 'exported brand_title');
assert_eq(exp.backup.main.wan, 'wan,wan2', 'exported wan');
assert_eq(exp.backup.main.temp_layout, 'stack', 'exported temp_layout');
assert_eq(exp.backup.main.domestic_ip_auto, false, 'exported domestic_ip_auto');
assert_eq(exp.backup.main.overseas_ip_enabled, false, 'exported overseas_ip_enabled');
assert_eq(length(exp.backup.devices), 1, 'exported 1 device');
assert_eq(exp.backup.devices[0].name, 'NAS', 'exported device name');

// Reject invalid JSON & wrong format on import
assert_eq(import_config({ payload: '{broken' }, set_opts).ok, false, 'invalid JSON rejected');
assert_eq(import_config({ payload: sprintf('%J', { format: 'wrong' }) }, set_opts).ok, false, 'wrong format rejected');

// Wipe UCI and restore from exported JSON string
__set_mock_uci({ netdash: { main: { '.type': 'main', wan: 'auto' }, stale: { '.type': 'device', mac: 'ff:ee:dd:cc:bb:aa', name: 'Stale' } } });
let imp = import_config({ payload: sprintf('%J', exp.backup) }, { cfg: cursor(), reload_fn: () => { collector_restarts++; } });
assert_eq(imp.ok, true, 'import ok');
assert_eq(imp.devices_imported, 1, '1 device restored');
let store = __get_mock_uci();
assert_eq(store.netdash.main.brand_title, 'Home 360V6', 'restored brand_title');
assert_eq(store.netdash.main.wan, 'wan,wan2', 'restored wan');
assert_eq(store.netdash.stale, null, 'stale device entry removed during restore');

// =========================================================================
// 4. Verify rpcd/ucode/netdash.uc wires M3 methods end-to-end
// =========================================================================
__set_mock_ubus({
	'network.interface.lan.status': { 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] },
	'network.interface.dump': { interface: [{ interface: 'lan', up: true, l3_device: 'br-lan', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] }] },
	'luci-rpc.getDHCPLeases': { dhcp_leases: [] },
	'luci-rpc.getHostHints': {}
});
let rpcd_mod = loadfile('root/usr/share/rpcd/ucode/netdash.uc')();
let rpc_dev = rpcd_mod.netdash.device_save.call({ args: { mac: '11:22:33:44:55:66', name: 'RPC-Dev', icon: 'iot', access: '2.4g' } });
assert_eq(rpc_dev.ok, true, 'rpcd device_save ok');
assert_eq(rpc_dev.name, 'RPC-Dev', 'rpcd device_save returns saved name');

let rpc_exp = rpcd_mod.netdash.config_export.call({});
assert_eq(rpc_exp.ok, true, 'rpcd config_export ok');
assert_eq(length(rpc_exp.backup.devices), 2, 'rpcd config_export includes newly saved RPC device');

let rpc_sip = rpcd_mod.netdash.static_ip_get.call({ args: { mac: '11:22:33:44:55:66' } });
assert_eq(rpc_sip.ok, true, 'rpcd static_ip_get ok');
assert_eq(rpc_sip.lan_subnet, '192.168.1.0/24', 'rpcd static_ip_get resolves LAN subnet');

print('ALL_M3_OPS_TESTS_PASSED\n');
