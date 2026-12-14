'use strict';
'require view';
'require rpc';
'require ui';
'require netdash.manifest as manifest';

var callSnapshot = rpc.declare({
	object: 'netdash',
	method: 'snapshot',
	params: ['history'],
	raise: true
});

var callPublicIpRefresh = rpc.declare({
	object: 'netdash',
	method: 'public_ip_refresh',
	expect: {}
});

var callConnections = rpc.declare({
	object: 'netdash',
	method: 'connections',
	params: ['ip', 'proto', 'state', 'q', 'limit', 'group_by', 'scope', 'weight', 'view'],
	raise: true
});

var callDeviceSave = rpc.declare({
	object: 'netdash',
	method: 'device_save',
	params: ['mac', 'name', 'icon', 'access'],
	expect: {}
});

var callStaticIpGet = rpc.declare({
	object: 'netdash',
	method: 'static_ip_get',
	params: ['mac'],
	expect: {}
});

var callStaticIpSave = rpc.declare({
	object: 'netdash',
	method: 'static_ip_save',
	params: ['mac', 'action', 'ip', 'name'],
	expect: {}
});

var callSettingsSave = rpc.declare({
	object: 'netdash',
	method: 'settings_save',
	params: ['wan', 'brand_title', 'temp_layout', 'domestic_ip_auto', 'overseas_ip_enabled', 'overseas_ip_url'],
	expect: {}
});

var callConfigExport = rpc.declare({
	object: 'netdash',
	method: 'config_export',
	expect: {}
});

var callConfigImport = rpc.declare({
	object: 'netdash',
	method: 'config_import',
	params: ['payload'],
	expect: {}
});

var callReboot = rpc.declare({
	object: 'system',
	method: 'reboot',
	expect: {}
});

function hasMenuPath(tree, path) {
	if (!tree || typeof tree !== 'object' || !path)
		return false;
	var parts = String(path).split('/');
	var node = tree;
	for (var i = 0; i < parts.length; i++) {
		if (!node || !node.children || !node.children[parts[i]])
			return false;
		node = node.children[parts[i]];
	}
	return true;
}

function resolveMenuUrl(tree, candidates, fallback) {
	var picked = fallback;
	if (tree && Array.isArray(candidates)) {
		for (var i = 0; i < candidates.length; i++) {
			if (hasMenuPath(tree, candidates[i])) {
				picked = candidates[i];
				break;
			}
		}
	}
	return (typeof L !== 'undefined' && L.url) ? L.url(picked) : ('/cgi-bin/luci/' + picked);
}

function resolveBundleUrl() {
	var entry = (manifest && manifest.entry) || 'netdash/app/netdash.js';
	var hash = (manifest && manifest.hash) || '';
	var baseHref = L.resource(entry);
	if (!hash)
		return baseHref;
	return baseHref + (baseHref.indexOf('?') >= 0 ? '&' : '?') + 'ndh=' + encodeURIComponent(hash);
}

return view.extend({
	load: function() {
		var menuPromise = (ui && ui.menu && typeof ui.menu.load === 'function')
			? ui.menu.load().catch(function() { return null; })
			: Promise.resolve(null);
		var snapPromise = callSnapshot(true).catch(function() { return null; });
		var bundlePromise = import(resolveBundleUrl()).catch(function(err) {
			return { __loadError: err };
		});
		return Promise.all([menuPromise, snapPromise, bundlePromise]);
	},

	render: function(loaded) {
		var menuTree = loaded && loaded[0];
		var initialSnapshot = loaded && loaded[1];
		var bundle = loaded && loaded[2];
		var root = E('div', { 'id': 'netdash-root' });

		if (!bundle || typeof bundle.mount !== 'function') {
			var errMsg = (bundle && bundle.__loadError && bundle.__loadError.message)
				? String(bundle.__loadError.message)
				: '无法加载前端资源模块';
			root.appendChild(E('div', { 'class': 'alert-message warning' }, [
				E('strong', {}, 'NetDash 加载失败：'),
				' ',
				errMsg,
				'（请确认浏览器支持现代 ES Modules 与 Shadow DOM，并刷新重试）'
			]));
			return root;
		}

		var instance = bundle.mount(root, {
			initialSnapshot: initialSnapshot,
			snapshot: function(includeHistory) {
				return callSnapshot(!!includeHistory);
			},
			publicIpRefresh: function() {
				return callPublicIpRefresh();
			},
			connections: function(opts) {
				opts = opts || {};
				return callConnections(
					opts.ip || '', opts.proto || '', opts.state || '', opts.q || '',
					opts.limit || 500, opts.group_by || 'ip', opts.scope || 'external',
					opts.weight || 'rate', opts.view || ''
				);
			},
			deviceSave: function(mac, name, icon, access) {
				return callDeviceSave(mac || '', name || '', icon || '', access || '');
			},
			staticIpGet: function(mac) {
				return callStaticIpGet(mac || '');
			},
			staticIpSave: function(opts) {
				opts = opts || {};
				return callStaticIpSave(opts.mac || '', opts.action || 'save', opts.ip || '', opts.name || '');
			},
			settingsSave: function(opts) {
				opts = opts || {};
				return callSettingsSave(
					opts.wan != null ? String(opts.wan) : 'auto',
					opts.brand_title != null ? String(opts.brand_title) : '',
					opts.temp_layout === 'stack' ? 'stack' : 'grid',
					opts.domestic_ip_auto !== false,
					opts.overseas_ip_enabled !== false,
					opts.overseas_ip_url != null ? String(opts.overseas_ip_url) : 'https://ip.xxd.workers.dev/'
				);
			},
			configExport: function() {
				return callConfigExport();
			},
			configImport: function(payload) {
				return callConfigImport(typeof payload === 'string' ? payload : JSON.stringify(payload || {}));
			},
			urls: {
				wireless: resolveMenuUrl(menuTree, ['admin/network/wireless'], 'admin/network/wireless'),
				network: resolveMenuUrl(menuTree, ['admin/network/network'], 'admin/network/network'),
				dhcp: resolveMenuUrl(menuTree, ['admin/network/dhcp'], 'admin/network/dhcp'),
				firewall: resolveMenuUrl(menuTree, ['admin/network/firewall'], 'admin/network/firewall')
			},
			reboot: function() {
				return callReboot().then(function() {
					if (ui && typeof ui.awaitReconnect === 'function')
						ui.awaitReconnect();
					return true;
				});
			}
		});

		// Ensure clean unmount when LuCI swaps out the view DOM
		if (typeof MutationObserver === 'function' && instance && typeof instance.destroy === 'function') {
			var mounted = false;
			var observer = new MutationObserver(function() {
				if (root.isConnected) {
					mounted = true;
				} else if (mounted) {
					observer.disconnect();
					instance.destroy();
				}
			});
			if (document.body) {
				observer.observe(document.body, { childList: true, subtree: true });
			}
		}

		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
