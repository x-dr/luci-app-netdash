'use strict';

// Mock OpenWrt uci module supporting read/write/add/delete/commit for host-side ucode tests.

if (type(global.__netdash_mock_uci) != 'object')
	global.__netdash_mock_uci = {};
if (type(global.__netdash_mock_uci_seq) != 'int')
	global.__netdash_mock_uci_seq = 0;

export function __set_mock_uci(data) {
	global.__netdash_mock_uci = data ?? {};
	global.__netdash_mock_uci_seq = 0;
};

export function __get_mock_uci() {
	return global.__netdash_mock_uci;
};

export function cursor() {
	return {
		get: function(pkg, sec, opt) {
			let store = global.__netdash_mock_uci ?? {};
			let p = store[pkg];
			if (!p) return null;
			let s = p[sec];
			if (!s) return null;
			return opt == null ? s['.type'] ?? s : (s[opt] ?? null);
		},
		set: function(pkg, sec, ...rest) {
			let store = global.__netdash_mock_uci ?? {};
			if (type(store[pkg]) != 'object')
				store[pkg] = {};
			if (length(rest) == 1) {
				if (type(store[pkg][sec]) != 'object')
					store[pkg][sec] = {};
				store[pkg][sec]['.type'] = rest[0];
			} else if (length(rest) >= 2) {
				if (type(store[pkg][sec]) != 'object')
					store[pkg][sec] = {};
				store[pkg][sec][rest[0]] = rest[1];
			}
			global.__netdash_mock_uci = store;
			return true;
		},
		add: function(pkg, stype) {
			let store = global.__netdash_mock_uci ?? {};
			if (type(store[pkg]) != 'object')
				store[pkg] = {};
			global.__netdash_mock_uci_seq = (global.__netdash_mock_uci_seq ?? 0) + 1;
			let sid = 'cfg_' + global.__netdash_mock_uci_seq;
			store[pkg][sid] = { '.type': stype };
			global.__netdash_mock_uci = store;
			return sid;
		},
		delete: function(pkg, sec, opt) {
			let store = global.__netdash_mock_uci ?? {};
			let p = store[pkg];
			if (type(p) != 'object' || type(p[sec]) != 'object')
				return false;
			if (opt == null)
				delete p[sec];
			else
				delete p[sec][opt];
			return true;
		},
		commit: function(pkg) {
			return true;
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
