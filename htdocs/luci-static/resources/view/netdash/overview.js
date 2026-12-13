'use strict';
'require view';
'require rpc';

var callSnapshot = rpc.declare({
	object: 'netdash',
	method: 'snapshot',
	params: ['history'],
	expect: {}
});

function ensureStylesheet() {
	var id = 'netdash-stylesheet';
	if (document.getElementById(id))
		return;
	var link = document.createElement('link');
	link.id = id;
	link.rel = 'stylesheet';
	link.href = L.resource('netdash/netdash.css');
	document.head.appendChild(link);
}

return view.extend({
	load: function() {
		ensureStylesheet();
		return callSnapshot(true).catch(function() {
			return {};
		});
	},

	render: function(data) {
		var board = (data && data.board) || {};
		var title = (data && data.settings && data.settings.brand_title) || board.model || 'OpenWrt';

		return E('div', { 'id': 'netdash-root', 'class': 'nd-shell' }, [
			E('div', { 'class': 'nd-header' }, [
				E('h2', { 'class': 'nd-title' }, title),
				E('span', { 'class': 'nd-badge' }, 'NetDash v' + ((data && data.version) || '0.1.0'))
			]),
			E('section', { 'class': 'nd-card' }, [
				E('p', { 'class': 'nd-muted' },
					'NetDash M0 脚手架已就绪，核心采集与可视化模块将按设计文档 M1–M3 里程碑逐步接入。')
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
