'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';

const bus = connect();

function ubus_call(obj, method, args) {
	try {
		return bus.call(obj, method, args ?? {}) ?? {};
	} catch (e) {
		return {};
	}
}

const methods = {
	snapshot: {
		args: { history: true },
		call: function(request) {
			const cfg = cursor();
			const board = ubus_call('system', 'board');
			const info = ubus_call('system', 'info');
			return {
				version: '0.1.0',
				time: time(),
				uptime: info.uptime ?? 0,
				board: {
					model: board.model ?? 'OpenWrt',
					release: board.release?.description ?? ''
				},
				settings: {
					brand_title: trim('' + (cfg.get('netdash', 'main', 'brand_title') ?? '')),
					wan: trim('' + (cfg.get('netdash', 'main', 'wan') ?? 'auto')) || 'auto',
					overseas_ip_enabled: (cfg.get('netdash', 'main', 'overseas_ip_enabled') ?? '1') != '0',
					overseas_ip_url: trim('' + (cfg.get('netdash', 'main', 'overseas_ip_url') ?? 'https://ip.xxd.workers.dev/'))
				},
				stub: true
			};
		}
	},

	connections: {
		args: {
			ip: '',
			proto: '',
			state: '',
			q: '',
			limit: 200,
			group_by: '',
			scope: '',
			weight: '',
			view: ''
		},
		call: function(request) {
			return { total: 0, tcp: 0, udp: 0, other: 0, items: [], graph: { nodes: [], links: [] }, stub: true };
		}
	},

	public_ip_refresh: {
		call: function() {
			return { started: false, reason: 'M1 not implemented yet', stub: true };
		}
	},

	device_save: {
		args: { mac: '', name: '', icon: '', access: '' },
		call: function() {
			return { ok: false, error: 'M3 not implemented yet', stub: true };
		}
	},

	static_ip_get: {
		args: { mac: '' },
		call: function() {
			return { ok: false, error: 'M3 not implemented yet', stub: true };
		}
	},

	static_ip_save: {
		args: { mac: '', action: '', ip: '', name: '' },
		call: function() {
			return { ok: false, error: 'M3 not implemented yet', stub: true };
		}
	},

	settings_save: {
		args: {
			wan: '',
			brand_title: '',
			temp_layout: '',
			domestic_ip_auto: true,
			overseas_ip_enabled: true,
			overseas_ip_url: ''
		},
		call: function() {
			return { ok: false, error: 'M3 not implemented yet', stub: true };
		}
	},

	config_export: {
		call: function() {
			return { ok: false, error: 'M3 not implemented yet', stub: true };
		}
	},

	config_import: {
		args: { payload: '' },
		call: function() {
			return { ok: false, error: 'M3 not implemented yet', stub: true };
		}
	}
};

return { netdash: methods };
