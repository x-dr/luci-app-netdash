'use strict';

import { connect } from 'ubus';
import { build_snapshot } from '../../netdash/snapshot.uc';
import { trigger_public_ip_refresh } from '../../netdash/public_ip.uc';
import { query_connections, invalidate_connections_cache } from '../../netdash/connections.uc';
import { save_device } from '../../netdash/device_ops.uc';
import { get_static_ip, save_static_ip } from '../../netdash/static_ip.uc';
import { save_settings, export_config, import_config } from '../../netdash/settings.uc';

let bus = null;

// Objects hosted by rpcd itself must NEVER be invoked synchronously via ubus
// from inside an rpcd-mod-ucode handler, as rpcd runs a single-threaded uloop
// and self-calls deadlock for the full ubus timeout (30s per call).
const RPCD_SELF_OBJECTS = {
	'iwinfo': true,
	'luci-rpc': true,
	'luci': true,
	'uci': true,
	'file': true,
	'session': true,
	'rc': true,
	'netdash': true
};

function ubus_call(obj, method, args) {
	if (RPCD_SELF_OBJECTS[obj])
		return {};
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

const RPCD_OPTS = { in_rpcd: true };

const methods = {
	snapshot: {
		args: { history: true },
		call: function(request) {
			return build_snapshot(request?.args ?? {}, ubus_call, RPCD_OPTS);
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
			return query_connections(request?.args ?? {}, ubus_call, RPCD_OPTS);
		}
	},

	device_save: {
		args: { mac: '', name: '', icon: '', access: '' },
		call: function(request) {
			let res = save_device(request?.args ?? {});
			invalidate_connections_cache();
			return res;
		}
	},

	static_ip_get: {
		args: { mac: '' },
		call: function(request) {
			return get_static_ip(request?.args ?? {}, ubus_call, RPCD_OPTS);
		}
	},

	static_ip_save: {
		args: { mac: '', action: '', ip: '', name: '' },
		call: function(request) {
			let res = save_static_ip(request?.args ?? {}, ubus_call, RPCD_OPTS);
			invalidate_connections_cache();
			return res;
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
		call: function(request) {
			return save_settings(request?.args ?? {});
		}
	},

	config_export: {
		call: function() {
			return export_config();
		}
	},

	config_import: {
		args: { payload: '' },
		call: function(request) {
			let res = import_config(request?.args ?? {});
			invalidate_connections_cache();
			return res;
		}
	}
};

return { netdash: methods };
