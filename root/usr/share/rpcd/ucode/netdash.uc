'use strict';

import { connect } from 'ubus';
import { build_snapshot } from '../../netdash/snapshot.uc';
import { trigger_public_ip_refresh } from '../../netdash/public_ip.uc';
import { query_connections } from '../../netdash/connections.uc';
import { save_device } from '../../netdash/device_ops.uc';
import { get_static_ip, save_static_ip } from '../../netdash/static_ip.uc';
import { save_settings, export_config, import_config } from '../../netdash/settings.uc';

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
			return query_connections(request?.args ?? {}, ubus_call);
		}
	},

	device_save: {
		args: { mac: '', name: '', icon: '', access: '' },
		call: function(request) {
			return save_device(request?.args ?? {});
		}
	},

	static_ip_get: {
		args: { mac: '' },
		call: function(request) {
			return get_static_ip(request?.args ?? {}, ubus_call);
		}
	},

	static_ip_save: {
		args: { mac: '', action: '', ip: '', name: '' },
		call: function(request) {
			return save_static_ip(request?.args ?? {}, ubus_call);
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
			return import_config(request?.args ?? {});
		}
	}
};

return { netdash: methods };
