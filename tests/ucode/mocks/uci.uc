'use strict';

// Mock OpenWrt uci module for host-side ucode compile checks and unit tests.

if (type(global.__netdash_mock_uci) != 'object')
	global.__netdash_mock_uci = {};

export function __set_mock_uci(data) {
	global.__netdash_mock_uci = data ?? {};
};

export function cursor() {
	return {
		get: function(pkg, sec, opt) {
			let store = global.__netdash_mock_uci ?? {};
			let p = store[pkg];
			if (!p)
				return null;
			let s = p[sec];
			if (!s)
				return null;
			return opt == null ? s : (s[opt] ?? null);
		},
		foreach: function(pkg, stype, cb) {
			let store = global.__netdash_mock_uci ?? {};
			let p = store[pkg];
			if (type(p) != 'object')
				return;
			for (let sname, sec in p) {
				if (type(sec) != 'object')
					continue;
				if (stype == null || sec['.type'] == stype) {
					let copy = { '.name': sname };
					for (let k, v in sec)
						copy[k] = v;
					cb(copy);
				}
			}
		}
	};
};
