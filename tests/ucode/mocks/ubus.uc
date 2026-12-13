'use strict';

// Mock OpenWrt ubus module for host-side ucode compile checks and unit tests.

if (type(global.__netdash_mock_ubus) != 'object')
	global.__netdash_mock_ubus = {};

export function __set_mock_ubus(handlers) {
	global.__netdash_mock_ubus = handlers ?? {};
};

export function connect() {
	return {
		call: function(obj, method, args) {
			let store = global.__netdash_mock_ubus ?? {};
			let key = obj + '.' + method;
			let fn = store[key];
			if (type(fn) == 'function')
				return fn(args ?? {});
			if (exists(store, key))
				return fn;
			return {};
		},
		disconnect: function() {}
	};
};
