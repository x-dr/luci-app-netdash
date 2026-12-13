'use strict';
'require baseclass';
'require netdash.core as core';
'require netdash.charts as charts';

// Clients card: online/offline toggle, debounced search, band filter, sorting, sparklines, and collapsible table.

var DEFAULT_VISIBLE_LIMIT = 8;

function classifyBand(client) {
	if (!client) return 'wired';
	if (client.custom_access) {
		var ca = String(client.custom_access).toLowerCase();
		if (ca === 'wired') return 'wired';
		if (ca === '2.4g' || ca === '5g' || ca === '6g') return ca;
		if (ca === 'wifi') return 'wifi';
	}
	var w = client.wireless;
	if (w && w.band) {
		var b = String(w.band).toLowerCase();
		if (b.indexOf('6') >= 0) return '6g';
		if (b.indexOf('5') >= 0) return '5g';
		if (b.indexOf('2.4') >= 0) return '2.4g';
		return 'wifi';
	}
	var acc = String(client.access || '').toLowerCase();
	if (acc.indexOf('6 ghz') >= 0 || acc.indexOf('6g') >= 0) return '6g';
	if (acc.indexOf('5 ghz') >= 0 || acc.indexOf('5g') >= 0) return '5g';
	if (acc.indexOf('2.4') >= 0) return '2.4g';
	if (acc.indexOf('wi-fi') >= 0 || acc.indexOf('wifi') >= 0) return 'wifi';
	return 'wired';
}

function ipSortKey(ip) {
	if (typeof ip !== 'string') return 4294967295;
	var m = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
	if (!m) return 4294967294;
	return ((Number(m[1]) * 16777216) + (Number(m[2]) * 65536) + (Number(m[3]) * 256) + Number(m[4])) >>> 0;
}

function enrichClients(list, accounting) {
	var rates = (accounting && accounting.rates) || {};
	var today = (accounting && accounting.today) || {};
	var totals = (accounting && accounting.totals) || {};

	return (list || []).map(function(c) {
		var mac = String(c.mac || '').toLowerCase();
		var r = rates[mac] || null;
		var td = today[mac] || null;
		var tt = totals[mac] || null;
		var rxRate = (r && Number.isFinite(r.rx)) ? r.rx : 0;
		var txRate = (r && Number.isFinite(r.tx)) ? r.tx : 0;
		var todayBytes = td ? ((Number(td.rx) || 0) + (Number(td.tx) || 0)) : 0;
		var periodBytes = tt ? ((Number(tt.rx) || 0) + (Number(tt.tx) || 0)) : todayBytes;

		return Object.assign({}, c, {
			_bandKey: classifyBand(c),
			_rxRate: rxRate,
			_txRate: txRate,
			_totalRate: rxRate + txRate,
			_history: (r && Array.isArray(r.h)) ? r.h : [],
			_todayBytes: todayBytes,
			_periodBytes: periodBytes
		});
	});
}

function filterAndSortClients(list, opts) {
	opts = opts || {};
	var query = String(opts.query || '').trim().toLowerCase();
	var band = opts.band || 'all';
	var sortBy = opts.sortBy || 'rate';
	var trafficMode = opts.trafficMode || 'today';
	var isOffline = !!opts.isOffline;

	var filtered = (list || []).filter(function(c) {
		if (band !== 'all') {
			if (band === 'wired' && c._bandKey !== 'wired')
				return false;
			if (band === '2.4g' && c._bandKey !== '2.4g')
				return false;
			if (band === '5g' && c._bandKey !== '5g')
				return false;
			if (band === '6g' && c._bandKey !== '6g')
				return false;
		}
		if (query) {
			var hay = [
				c.name, c.hostname, c.ip, c.ipv6, c.mac,
				c.wireless && c.wireless.ssid,
				c.access
			].filter(Boolean).join(' ').toLowerCase();
			if (hay.indexOf(query) < 0)
				return false;
		}
		return true;
	});

	var getTraffic = function(c) {
		return trafficMode === 'period' ? (c._periodBytes || 0) : (c._todayBytes || 0);
	};

	filtered.sort(function(a, b) {
		if (sortBy === 'rate' && !isOffline) {
			if (b._totalRate !== a._totalRate)
				return b._totalRate - a._totalRate;
			var td = getTraffic(b) - getTraffic(a);
			if (td !== 0) return td;
		} else if (sortBy === 'traffic') {
			var tr = getTraffic(b) - getTraffic(a);
			if (tr !== 0) return tr;
		} else if (sortBy === 'ip') {
			var ipd = ipSortKey(a.ip) - ipSortKey(b.ip);
			if (ipd !== 0) return ipd;
		} else if (sortBy === 'conns') {
			var cd = (b.conns || 0) - (a.conns || 0);
			if (cd !== 0) return cd;
		} else if (isOffline && sortBy === 'rate') {
			var ld = (b.last_seen || 0) - (a.last_seen || 0);
			if (ld !== 0) return ld;
		}
		return String(a.name || a.mac || '').localeCompare(String(b.name || b.mac || ''));
	});

	return filtered;
}

function formatAccessShort(client) {
	var band = client._bandKey;
	if (band === '6g') return { icon: 'wifi', text: '6 GHz' };
	if (band === '5g') return { icon: 'wifi', text: '5 GHz' };
	if (band === '2.4g') return { icon: 'wifi', text: '2.4 GHz' };
	if (band === 'wifi') return { icon: 'wifi', text: 'Wi-Fi' };
	return { icon: 'wired', text: '有线' };
}

function createClientsCard(opts) {
	opts = opts || {};
	var el = core.el;

	var state = {
		tab: 'online',        // 'online' | 'offline'
		trafficMode: 'today', // 'today' | 'period'
		band: 'all',
		sortBy: 'rate',
		query: '',
		expanded: false,
		hasWireless: false,
		has6g: false,
		periodLabel: '近 7 天',
		now: Math.floor(Date.now() / 1000),
		online: [],
		offline: []
	};

	var onlineBtn = el('button', {
		'type': 'button',
		'role': 'tab',
		'class': 'nd-seg-btn is-active',
		'aria-selected': 'true',
		'text': '在线 0',
		'onclick': function() { setTab('online'); }
	});
	var offlineBtn = el('button', {
		'type': 'button',
		'role': 'tab',
		'class': 'nd-seg-btn',
		'aria-selected': 'false',
		'text': '离线 0',
		'onclick': function() { setTab('offline'); }
	});

	var todayBtn = el('button', {
		'type': 'button',
		'class': 'nd-seg-btn is-active',
		'aria-pressed': 'true',
		'text': '今日',
		'onclick': function() { setTrafficMode('today'); }
	});
	var periodBtn = el('button', {
		'type': 'button',
		'class': 'nd-seg-btn',
		'aria-pressed': 'false',
		'text': '近 7 天',
		'onclick': function() { setTrafficMode('period'); }
	});

	var searchInput = el('input', {
		'type': 'search',
		'class': 'nd-search-input',
		'placeholder': '搜索设备名、IP 或 MAC…',
		'aria-label': '搜索客户端'
	});
	searchInput.addEventListener('input', core.debounce(function() {
		state.query = searchInput.value || '';
		renderRows();
	}, 150));

	var sortSelect = el('select', {
		'class': 'nd-select',
		'aria-label': '客户端排序方式'
	}, [
		el('option', { 'value': 'rate', 'text': '按实时速率' }),
		el('option', { 'value': 'traffic', 'text': '按流量大小' }),
		el('option', { 'value': 'conns', 'text': '按连接数' }),
		el('option', { 'value': 'name', 'text': '按设备名称' }),
		el('option', { 'value': 'ip', 'text': '按 IP 地址' })
	]);
	sortSelect.addEventListener('change', function() {
		state.sortBy = sortSelect.value;
		renderRows();
	});

	var bandBtns = {};
	var bandStrip = el('div', { 'class': 'nd-filter-pills', 'role': 'group', 'aria-label': '接入方式筛选', 'hidden': true }, [
		['all', '全部'],
		['wired', '有线'],
		['5g', '5 GHz'],
		['2.4g', '2.4 GHz'],
		['6g', '6 GHz']
	].map(function(pair) {
		var key = pair[0];
		var btn = el('button', {
			'type': 'button',
			'class': 'nd-pill-btn' + (key === 'all' ? ' is-active' : ''),
			'aria-pressed': key === 'all' ? 'true' : 'false',
			'hidden': key === '6g',
			'text': pair[1],
			'onclick': function() { setBand(key); }
		});
		bandBtns[key] = btn;
		return btn;
	}));

	var thDown = el('th', { 'scope': 'col', 'text': '下载' });
	var thUp = el('th', { 'scope': 'col', 'text': '上传' });
	var thTraffic = el('th', { 'scope': 'col', 'class': 'is-num', 'text': '今日流量' });
	var tbodyEl = el('tbody', {}, [
		el('tr', { 'class': 'nd-empty-row' }, [
			el('td', { 'colspan': '5', 'text': '正在加载客户端列表…' })
		])
	]);
	var expandBtn = el('button', {
		'type': 'button',
		'class': 'nd-expand-btn',
		'onclick': function() {
			state.expanded = !state.expanded;
			renderRows();
		}
	});
	var expandWrap = el('div', { 'class': 'nd-expand-wrap', 'hidden': true }, [expandBtn]);

	var tableEl = el('table', { 'class': 'nd-clients-table' }, [
		el('thead', {}, [
			el('tr', {}, [
				el('th', { 'scope': 'col', 'text': '设备' }),
				el('th', { 'scope': 'col', 'text': '接入方式' }),
				thDown,
				thUp,
				thTraffic
			])
		]),
		tbodyEl
	]);

	var cardEl = el('section', { 'class': 'nd-card nd-clients-card' }, [
		el('div', { 'class': 'nd-card-head' }, [
			el('div', { 'class': 'nd-card-title-group' }, [
				el('div', { 'class': 'nd-card-title' }, [
					core.icon('devices', 16, 'nd-card-ico'),
					el('h3', { 'text': '客户端' })
				]),
				el('div', { 'class': 'nd-seg', 'role': 'tablist', 'aria-label': '在线与离线客户端切换' }, [
					onlineBtn,
					offlineBtn
				])
			]),
			el('div', { 'class': 'nd-seg', 'role': 'group', 'aria-label': '流量统计周期' }, [
				todayBtn,
				periodBtn
			])
		]),
		el('div', { 'class': 'nd-clients-toolbar' }, [
			el('div', { 'class': 'nd-search-box' }, [
				core.icon('search', 14, 'nd-search-ico'),
				searchInput
			]),
			bandStrip,
			sortSelect
		]),
		el('div', { 'class': 'nd-table-wrap', 'tabindex': '0', 'role': 'region', 'aria-label': '客户端实时列表' }, [
			tableEl
		]),
		expandWrap
	]);

	function setTab(next) {
		if (state.tab === next) return;
		state.tab = next;
		state.expanded = false;
		onlineBtn.classList.toggle('is-active', next === 'online');
		onlineBtn.setAttribute('aria-selected', next === 'online' ? 'true' : 'false');
		offlineBtn.classList.toggle('is-active', next === 'offline');
		offlineBtn.setAttribute('aria-selected', next === 'offline' ? 'true' : 'false');
		renderRows();
	}

	function setTrafficMode(next) {
		if (state.trafficMode === next) return;
		state.trafficMode = next;
		todayBtn.classList.toggle('is-active', next === 'today');
		todayBtn.setAttribute('aria-pressed', next === 'today' ? 'true' : 'false');
		periodBtn.classList.toggle('is-active', next === 'period');
		periodBtn.setAttribute('aria-pressed', next === 'period' ? 'true' : 'false');
		renderRows();
	}

	function setBand(next) {
		if (state.band === next) return;
		state.band = next;
		Object.keys(bandBtns).forEach(function(k) {
			var active = k === next;
			bandBtns[k].classList.toggle('is-active', active);
			bandBtns[k].setAttribute('aria-pressed', active ? 'true' : 'false');
		});
		renderRows();
	}

	function syncFilterVisibility() {
		bandStrip.hidden = !state.hasWireless;
		bandBtns['6g'].hidden = !state.has6g;
		if (!state.hasWireless && state.band !== 'all')
			setBand('all');
		if (!state.has6g && state.band === '6g')
			setBand('all');
	}

	function renderRows() {
		var isOffline = state.tab === 'offline';
		thDown.textContent = isOffline ? '最后在线' : '下载';
		thUp.hidden = isOffline;
		thTraffic.textContent = state.trafficMode === 'period' ? (state.periodLabel + '流量') : '今日流量';

		var sourceList = isOffline ? state.offline : state.online;
		var items = filterAndSortClients(sourceList, {
			query: state.query,
			band: state.band,
			sortBy: state.sortBy,
			trafficMode: state.trafficMode,
			isOffline: isOffline
		});

		tbodyEl.textContent = '';

		if (!items.length) {
			tbodyEl.appendChild(el('tr', { 'class': 'nd-empty-row' }, [
				el('td', {
					'colspan': isOffline ? '4' : '5',
					'text': state.query || state.band !== 'all'
						? '没有匹配的客户端设备'
						: (isOffline ? '暂无历史离线设备' : '暂无在线客户端')
				})
			]));
			expandWrap.hidden = true;
			return;
		}

		var limit = state.expanded ? items.length : DEFAULT_VISIBLE_LIMIT;
		var visible = items.slice(0, limit);

		visible.forEach(function(c) {
			var acc = formatAccessShort(c);
			var trafficBytes = state.trafficMode === 'period' ? c._periodBytes : c._todayBytes;
			var sig = c.signal != null ? core.signalMeta(c.signal) : null;

			var nameLine = el('div', { 'class': 'nd-client-name-row' }, [
				el('span', { 'class': 'nd-client-name', 'text': c.name || c.mac, 'title': c.name || c.mac }),
				c.dhcp_static ? el('span', { 'class': 'nd-static-dot', 'title': '已分配静态 IP', 'text': '静' }) : null
			]);
			var subText = c.ip || c.ipv6 || c.mac;
			var devCell = el('th', { 'scope': 'row', 'class': 'nd-cell-device' }, [
				el('div', { 'class': 'nd-client-id' }, [
					el('span', { 'class': 'nd-client-ico' + (isOffline ? ' is-offline' : '') }, [
						core.icon(core.guessDeviceIcon(c), 16)
					]),
					el('div', { 'class': 'nd-client-meta' }, [
						nameLine,
						el('div', { 'class': 'nd-client-sub', 'text': subText, 'title': c.mac + (c.ip ? (' · ' + c.ip) : '') })
					])
				])
			]);

			var accessCell = el('td', { 'class': 'nd-cell-access', 'data-label': '接入' }, [
				el('span', {
					'class': 'nd-access-tag',
					'title': (c.wireless && c.wireless.ssid ? ('SSID: ' + c.wireless.ssid + (sig ? (' · ' + sig.label) : '')) : (c.access || acc.text))
				}, [
					core.icon(acc.icon, 13),
					el('span', { 'text': acc.text })
				])
			]);

			var rowChildren;
			if (isOffline) {
				rowChildren = [
					devCell,
					accessCell,
					el('td', { 'class': 'nd-cell-muted', 'data-label': '最后在线', 'text': core.formatRelativeTime(c.last_seen, state.now) }),
					el('td', { 'class': 'nd-cell-traffic is-num', 'data-label': '流量', 'text': trafficBytes > 0 ? core.formatBytes(trafficBytes) : '—' })
				];
			} else {
				var downCell = el('td', { 'class': 'nd-cell-rate', 'data-label': '下载' }, [
					el('div', { 'class': 'nd-rate-cell is-down' }, [
						charts.renderSparkline(c._history, 0, 'is-down'),
						el('span', { 'class': 'nd-rate-val', 'text': c._rxRate > 0 ? core.formatRate(c._rxRate) : '0 bps' })
					])
				]);
				var upCell = el('td', { 'class': 'nd-cell-rate', 'data-label': '上传' }, [
					el('div', { 'class': 'nd-rate-cell is-up' }, [
						charts.renderSparkline(c._history, 1, 'is-up'),
						el('span', { 'class': 'nd-rate-val', 'text': c._txRate > 0 ? core.formatRate(c._txRate) : '0 bps' })
					])
				]);
				var trafficCell = el('td', { 'class': 'nd-cell-traffic is-num', 'data-label': '流量', 'text': trafficBytes > 0 ? core.formatBytes(trafficBytes) : '—' });
				rowChildren = [devCell, accessCell, downCell, upCell, trafficCell];
			}

			var tr = el('tr', {
				'class': 'nd-client-row',
				'tabindex': '0',
				'onclick': function() {
					if (typeof opts.onSelectClient === 'function')
						opts.onSelectClient(c);
				},
				'onkeydown': function(ev) {
					if (ev.key === 'Enter' || ev.key === ' ') {
						ev.preventDefault();
						if (typeof opts.onSelectClient === 'function')
							opts.onSelectClient(c);
					}
				}
			}, rowChildren);
			tbodyEl.appendChild(tr);
		});

		if (items.length > DEFAULT_VISIBLE_LIMIT) {
			expandWrap.hidden = false;
			expandBtn.textContent = state.expanded
				? '收起列表'
				: ('展开全部' + (isOffline ? '离线' : '在线') + '客户端（共 ' + items.length + ' 台）');
		} else {
			expandWrap.hidden = true;
		}
	}

	function update(snap) {
		var accounting = (snap && snap.accounting) || {};
		state.now = (snap && snap.time) || Math.floor(Date.now() / 1000);
		state.periodLabel = accounting.period || '近 7 天';
		periodBtn.textContent = state.periodLabel;

		state.online = enrichClients((snap && snap.clients) || [], accounting);
		state.offline = enrichClients((snap && snap.offline_clients) || [], accounting);

		var radios = (snap && snap.radios) || [];
		var hasWifiClient = state.online.some(function(c) { return c._bandKey !== 'wired'; });
		state.hasWireless = radios.length > 0 || hasWifiClient;
		state.has6g = radios.some(function(r) { return String(r.band || '').indexOf('6') >= 0; }) ||
			state.online.some(function(c) { return c._bandKey === '6g'; });

		onlineBtn.textContent = '在线 ' + state.online.length;
		offlineBtn.textContent = '离线 ' + state.offline.length;

		syncFilterVisibility();
		renderRows();
	}

	return {
		el: cardEl,
		update: update
	};
}

return baseclass.extend({
	classifyBand: classifyBand,
	enrichClients: enrichClients,
	filterAndSortClients: filterAndSortClients,
	createClientsCard: createClientsCard
});
