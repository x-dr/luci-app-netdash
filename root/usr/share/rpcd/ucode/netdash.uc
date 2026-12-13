'use strict';

import { connect } from 'ubus';
import { build_snapshot } from '../../netdash/snapshot.uc';
import { trigger_public_ip_refresh } from '../../netdash/public_ip.uc';

let bus = connect();

function ubus_call(obj, method, args) {
	if (!bus)
		bus = connect();
	if (!bus)
		return {};
	try {
		return bus.call(obj, method, args ?? {}) ?? {};
	} catch (e) {
		try {
			bus.disconnect();
		} catch (err) {}
		bus = connect();
		if (!bus)
			return {};
		try {
			return bus.call(obj, method, args ?? {}) ?? {};
		} catch (err) {
			return {};
		}
	}
}

const methods = {
	snapshot: {
		args: { history: true },
		call: function(request) {
			return build_snapshot(request?.args ?? {}, ubus_call);
		}
	},

	public_ip_refresh: {
		call: function() {
			return trigger_public_ip_refresh();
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
