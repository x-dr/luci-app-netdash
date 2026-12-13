'use strict';
'require baseclass';
'require netdash.core as core';
'require netdash.exit_ip as exitIp';
'require netdash.charts as charts';
'require netdash.clients as clientsMod';
'require netdash.drawer as drawerMod';
'require netdash.connections as connectionsMod';
'require netdash.settings as settingsMod';

// Main dashboard assembler, 3s polling loop, visibility pause, and hardware/NSS/port rendering.

function renderCpuSegments(percent) {
	var pct = (percent != null && Number.isFinite(percent)) ? Math.max(0, Math.min(100, percent)) : 0;
	var filled = Math.round((pct / 100) * 6);
	if (pct > 0 && filled === 0) filled = 1;
	var tone = pct >= 85 ? 'is-danger' : (pct >= 65 ? 'is-warn' : 'is-up');
	var segs = [];
	for (var i = 0; i < 6; i++) {
		segs.push(core.el('span', {
			'class': 'nd-cpu-seg' + (i < filled ? (' is-on ' + tone) : '')
		}));
	}
	return core.el('div', { 'class': 'nd-cpu-segs', 'aria-hidden': 'true' }, segs);
}

function tempTone(c) {
	if (c == null || !Number.isFinite(c)) return 'is-muted';
	if (c >= 80) return 'is-danger';
	if (c >= 65) return 'is-warn';
	return 'is-ok';
}

function tempPercent(c) {
	if (c == null || !Number.isFinite(c)) return 0;
	return Math.max(8, Math.min(100, Math.round(((c - 20) / 75) * 100)));
}

function makeCopyableValue(text, label, extraTitle) {
	if (!text)
		return core.el('span', { 'class': 'nd-info-muted', 'text': '—' });
	return core.el('button', {
		'type': 'button',
		'class': 'nd-copy-val',
		'title': (extraTitle || text) + '（点击复制）',
		'aria-label': '复制' + label + '：' + text,
		'text': text,
		'onclick': function() {
			core.copyText(text).then(function(ok) {
				core.showToast(ok ? ('已复制 ' + label + '：' + text) : '复制失败', ok ? 'ok' : 'error');
			});
		}
	});
}

function mount(root, api) {
	api = api || {};
	var el = core.el;
	var destroyed = false;
	var pollTimer = null;
	var fastPollCount = 0;
	var selectedWanName = null;
	var historySeries = [];
	var prevCpuTicks = null;
	var prevCounters = null;
	var prevTime = null;
	var pollIntervalMs = 3000;
	var lastSnap = null;
	var inFlight = false;
	var activeTab = 'overview';

	// Interactive Views & Overlays: Inline Connections Tab, Client Detail Drawer, Settings Modal
	var tabConnCount = el('span', { 'class': 'nd-tab-badge', 'text': '0', 'hidden': true });

	function syncTabConnCount(n) {
		if (n == null || !Number.isFinite(Number(n))) return;
		tabConnCount.textContent = Number(n).toLocaleString();
		tabConnCount.hidden = false;
	}

	var connectionsPanel = connectionsMod.createConnectionsPanel({
		connections: api.connections,
		onTotalChange: syncTabConnCount
	});

	var clientDrawer = drawerMod.createClientDrawer({
		deviceSave: api.deviceSave,
		staticIpGet: api.staticIpGet,
		staticIpSave: api.staticIpSave,
		onChanged: function() { poll(false); },
		onOpenConnections: function(opts) { setActiveTab('connections', opts); }
	});

	var settingsModal = settingsMod.createSettingsModal({
		settingsSave: api.settingsSave,
		configExport: api.configExport,
		configImport: api.configImport,
		onSaved: function() { poll(false); }
	});

	// Header, page tabs & status strip
	var titleEl = el('h2', { 'class': 'nd-title', 'text': 'OpenWrt' });

	var tabOverviewBtn = el('button', {
		'type': 'button',
		'role': 'tab',
		'id': 'nd-tab-overview',
		'class': 'nd-page-tab',
		'aria-selected': 'true',
		'tabindex': '0',
		'onclick': function() { setActiveTab('overview'); }
	}, [core.icon('chart', 14), el('span', { 'text': '概览' })]);

	var tabConnectionsBtn = el('button', {
		'type': 'button',
		'role': 'tab',
		'id': 'nd-tab-connections',
		'class': 'nd-page-tab',
		'aria-selected': 'false',
		'tabindex': '-1',
		'onclick': function() { setActiveTab('connections'); }
	}, [core.icon('link', 14), el('span', { 'text': '实时连接' }), tabConnCount]);

	var pageTabs = [tabOverviewBtn, tabConnectionsBtn];
	var pageTabList = el('div', {
		'class': 'nd-page-tabs',
		'role': 'tablist',
		'aria-label': '视图切换',
		'onkeydown': function(ev) {
			var idx = pageTabs.indexOf(ev.target);
			if (idx < 0) return;
			var nextIdx = -1;
			if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % pageTabs.length;
			else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + pageTabs.length) % pageTabs.length;
			else if (ev.key === 'Home') nextIdx = 0;
			else if (ev.key === 'End') nextIdx = pageTabs.length - 1;
			if (nextIdx >= 0) {
				ev.preventDefault();
				pageTabs.forEach(function(b, i) { b.setAttribute('tabindex', i === nextIdx ? '0' : '-1'); });
				if (typeof pageTabs[nextIdx].focus === 'function')
					pageTabs[nextIdx].focus();
			}
		}
	}, pageTabs);
	var settingsBtn = el('button', {
		'type': 'button',
		'class': 'nd-head-btn',
		'aria-label': '打开仪表盘设置',
		'onclick': function() {
			if (typeof api.openSettings === 'function')
				api.openSettings(lastSnap);
			else
				settingsModal.open(lastSnap);
		}
	}, [core.icon('settings', 15), el('span', { 'text': '设置' })]);

	var rebootBtn = el('button', {
		'type': 'button',
		'class': 'nd-head-btn is-primary',
		'onclick': function() {
			if (typeof api.reboot === 'function') {
				api.reboot().catch(function() {
					core.showToast('重启命令未能执行', 'error');
				});
			}
		}
	}, [core.icon('power', 15), el('span', { 'text': '重启路由器' })]);

	var bannerDot = el('span', { 'class': 'nd-status-dot' });
	var bannerStatus = el('span', { 'class': 'nd-banner-strong', 'text': '正在连接…' });
	var bannerClients = el('span', { 'class': 'nd-banner-item', 'text': '0 台在线客户端' });
	var bannerUptime = el('span', { 'class': 'nd-banner-item', 'text': '已运行 —' });
	var bannerRetryBtn = el('button', {
		'type': 'button',
		'class': 'nd-banner-retry',
		'text': '立即重试',
		'hidden': true,
		'onclick': function() { poll(!lastSnap); }
	});
	var bannerEl = el('div', { 'class': 'nd-status-banner is-ok' }, [
		el('span', { 'class': 'nd-banner-group' }, [bannerDot, bannerStatus]),
		el('span', { 'class': 'nd-banner-sep', 'aria-hidden': 'true' }),
		el('span', { 'class': 'nd-banner-group' }, [core.icon('devices', 14), bannerClients]),
		el('span', { 'class': 'nd-banner-sep', 'aria-hidden': 'true' }),
		el('span', { 'class': 'nd-banner-group' }, [core.icon('clock', 14), bannerUptime]),
		bannerRetryBtn
	]);

	// Top 4 KPI cards
	var downNum = el('span', { 'class': 'nd-kpi-num is-down', 'text': '—' });
	var downUnit = el('span', { 'class': 'nd-kpi-unit', 'text': '' });
	var downNote = el('div', { 'class': 'nd-kpi-note', 'text': 'WAN 实际接收速率' });
	var downCard = el('article', { 'class': 'nd-kpi' }, [
		el('div', { 'class': 'nd-kpi-head' }, [
			el('div', { 'class': 'nd-kpi-title' }, [
				core.icon('download', 15, 'nd-kpi-ico is-down'),
				el('span', { 'text': '下载速率' })
			])
		]),
		el('div', { 'class': 'nd-kpi-value' }, [downNum, downUnit]),
		downNote
	]);

	var upNum = el('span', { 'class': 'nd-kpi-num is-up', 'text': '—' });
	var upUnit = el('span', { 'class': 'nd-kpi-unit', 'text': '' });
	var upNote = el('div', { 'class': 'nd-kpi-note', 'text': 'WAN 实际发送速率' });
	var upCard = el('article', { 'class': 'nd-kpi' }, [
		el('div', { 'class': 'nd-kpi-head' }, [
			el('div', { 'class': 'nd-kpi-title' }, [
				core.icon('upload', 15, 'nd-kpi-ico is-up'),
				el('span', { 'text': '上传速率' })
			])
		]),
		el('div', { 'class': 'nd-kpi-value' }, [upNum, upUnit]),
		upNote
	]);

	var connCountEl = el('span', { 'class': 'nd-kpi-num', 'text': '—' });
	var connMaxEl = el('span', { 'class': 'nd-kpi-sub', 'text': '' });
	var connFillEl = el('div', { 'class': 'nd-progress-fill is-up', 'style': { width: '0%' } });
	var connPctEl = el('span', { 'class': 'nd-kpi-pct', 'text': '0%' });
	var connCard = el('article', {
		'class': 'nd-kpi nd-kpi-clickable',
		'role': 'button',
		'tabindex': '0',
		'aria-label': '查看实时连接明细',
		'onclick': function() {
			if (typeof api.openConnections === 'function')
				api.openConnections(lastSnap);
			else
				setActiveTab('connections', { ip: '', q: '', view: 'graph', reset: true });
		},
		'onkeydown': function(ev) {
			if (ev.key === 'Enter' || ev.key === ' ') {
				ev.preventDefault();
				connCard.click();
			}
		}
	}, [
		el('div', { 'class': 'nd-kpi-head' }, [
			el('div', { 'class': 'nd-kpi-title' }, [
				core.icon('link', 15, 'nd-kpi-ico'),
				el('span', { 'text': '连接数' })
			]),
			el('span', { 'class': 'nd-kpi-action', 'text': '查看明细 ›' })
		]),
		el('div', { 'class': 'nd-kpi-value' }, [connCountEl, connMaxEl]),
		el('div', { 'class': 'nd-kpi-bar-row' }, [
			el('div', { 'class': 'nd-progress' }, [connFillEl]),
			connPctEl
		])
	]);

	var exitCard = exitIp.createExitIpCard({
		fetchFn: api.fetchFn,
		onRefreshDomestic: function() {
			if (typeof api.publicIpRefresh !== 'function')
				return;
			api.publicIpRefresh().then(function() {
				fastPollCount = 8;
				scheduleNextPoll(1200);
			}, function() {
				core.showToast('触发境内公网探测失败', 'error');
			});
		}
	});

	// Middle equal-height row: Traffic Chart + 6-row Internet Info
	var trafficChart = charts.createTrafficChart();

	var wanSwitcherEl = el('div', { 'class': 'nd-wan-tabs', 'hidden': true });
	var wanProtoBadge = el('span', { 'class': 'nd-proto-badge is-ok', 'text': '—' });
	var netRowsEl = el('div', { 'class': 'nd-info-list' });
	var netInfoCard = el('section', { 'class': 'nd-card nd-netinfo-card' }, [
		el('div', { 'class': 'nd-card-head' }, [
			el('div', { 'class': 'nd-card-title' }, [
				core.icon('globe', 16, 'nd-card-ico'),
				el('h3', { 'text': '上网信息' })
			]),
			el('div', { 'class': 'nd-netinfo-head-right' }, [
				wanSwitcherEl,
				wanProtoBadge
			])
		]),
		netRowsEl
	]);

	// Lower dual-column row: Clients + Router Status & Wireless
	var clientsCard = clientsMod.createClientsCard({
		onSelectClient: function(client) {
			if (typeof api.openClientDrawer === 'function')
				api.openClientDrawer(client, lastSnap);
			else
				clientDrawer.open(client, lastSnap);
		}
	});

	var hwBodyEl = el('div', { 'class': 'nd-hw-body' });
	var hwCard = el('section', { 'class': 'nd-card nd-hw-card' }, [
		el('div', { 'class': 'nd-card-head' }, [
			el('div', { 'class': 'nd-card-title' }, [
				core.icon('cpu', 16, 'nd-card-ico'),
				el('h3', { 'text': '路由器状态' })
			])
		]),
		hwBodyEl
	]);

	var wifiManageLink = el('a', {
		'class': 'nd-card-link',
		'href': (api.urls && api.urls.wireless) || '#',
		'text': '管理 ›'
	});
	var wifiListEl = el('div', { 'class': 'nd-radio-list' });
	var wifiCard = el('section', { 'class': 'nd-card nd-wifi-card', 'hidden': true }, [
		el('div', { 'class': 'nd-card-head' }, [
			el('div', { 'class': 'nd-card-title' }, [
				core.icon('wifi', 16, 'nd-card-ico'),
				el('h3', { 'text': '无线网络' })
			]),
			(api.urls && api.urls.wireless) ? wifiManageLink : null
		]),
		wifiListEl
	]);

	// Bottom full-width row: Physical Ports
	var portsSummaryEl = el('span', { 'class': 'nd-ports-summary', 'text': '' });
	var portsGridEl = el('div', { 'class': 'nd-ports-row' });
	var portsCard = el('section', { 'class': 'nd-card nd-ports-card', 'hidden': true }, [
		el('div', { 'class': 'nd-card-head' }, [
			el('div', { 'class': 'nd-card-title-group' }, [
				el('div', { 'class': 'nd-card-title' }, [
					core.icon('port', 16, 'nd-card-ico'),
					el('h3', { 'text': '物理接口' })
				]),
				portsSummaryEl
			]),
			el('div', { 'class': 'nd-ports-legend' }, [
				el('span', { 'class': 'nd-port-legend-item is-up' }, [el('i'), el('span', { 'text': '已连接' })]),
				el('span', { 'class': 'nd-port-legend-item' }, [el('i'), el('span', { 'text': '未连接' })])
			])
		]),
		portsGridEl
	]);

	var overviewPanelEl = el('div', {
		'class': 'nd-tab-panel',
		'role': 'tabpanel',
		'id': 'nd-panel-overview',
		'aria-labelledby': 'nd-tab-overview'
	}, [
		bannerEl,
		el('div', { 'class': 'nd-kpi-grid' }, [
			downCard,
			upCard,
			connCard,
			exitCard.el
		]),
		el('div', { 'class': 'nd-mid-grid' }, [
			trafficChart.el,
			netInfoCard
		]),
		el('div', { 'class': 'nd-lower-grid' }, [
			clientsCard.el,
			el('div', { 'class': 'nd-side-stack' }, [
				hwCard,
				wifiCard
			])
		]),
		portsCard
	]);

	var connectionsPanelEl = el('div', {
		'class': 'nd-tab-panel',
		'role': 'tabpanel',
		'id': 'nd-panel-connections',
		'aria-labelledby': 'nd-tab-connections',
		'hidden': true
	}, [
		connectionsPanel.el
	]);

	var shell = el('div', { 'class': 'nd-shell' }, [
		el('div', { 'class': 'nd-header' }, [
			el('div', { 'class': 'nd-header-left' }, [titleEl, pageTabList]),
			el('div', { 'class': 'nd-header-actions' }, [settingsBtn, rebootBtn])
		]),
		overviewPanelEl,
		connectionsPanelEl,
		clientDrawer.el,
		settingsModal.el
	]);

	function setActiveTab(next, opts) {
		var target = next === 'connections' ? 'connections' : 'overview';
		var changed = activeTab !== target;
		activeTab = target;

		tabOverviewBtn.setAttribute('aria-selected', target === 'overview' ? 'true' : 'false');
		tabOverviewBtn.setAttribute('tabindex', target === 'overview' ? '0' : '-1');
		tabConnectionsBtn.setAttribute('aria-selected', target === 'connections' ? 'true' : 'false');
		tabConnectionsBtn.setAttribute('tabindex', target === 'connections' ? '0' : '-1');

		overviewPanelEl.hidden = target !== 'overview';
		connectionsPanelEl.hidden = target !== 'connections';

		if (target === 'connections') {
			clearTimeout(pollTimer);
			connectionsPanel.activate(opts);
			if (typeof window !== 'undefined' && typeof window.scrollTo === 'function' && (window.scrollY || 0) > 120) {
				window.scrollTo({ top: 0, behavior: 'auto' });
			}
		} else {
			connectionsPanel.deactivate();
			if (changed) poll(false);
		}
	}

	var lastRadiosKey = '';
	var lastPortsKey = '';

	function renderInitialPlaceholders() {
		netRowsEl.textContent = '';
		['WAN IPv4', '公网 IPv4', '默认网关', '网关延迟', 'DNS 服务器', 'IPv6'].forEach(function(key) {
			netRowsEl.appendChild(el('div', { 'class': 'nd-info-row' }, [
				el('span', { 'class': 'nd-info-key', 'text': key }),
				el('div', { 'class': 'nd-info-val' }, [el('span', { 'class': 'nd-info-muted', 'text': '—' })])
			]));
		});

		hwBodyEl.textContent = '';
		['CPU', '内存', '存储'].forEach(function(key, idx) {
			hwBodyEl.appendChild(el('div', { 'class': 'nd-hw-row' }, [
				el('span', { 'class': 'nd-hw-key', 'text': key }),
				el('strong', { 'class': 'nd-hw-pct', 'text': '—' }),
				idx === 0
					? renderCpuSegments(0)
					: el('div', { 'class': 'nd-progress nd-hw-bar' }, [
						el('div', { 'class': 'nd-progress-fill is-up', 'style': { width: '0%' } })
					]),
				el('span', { 'class': 'nd-hw-meta', 'text': '—' })
			]));
		});
	}

	function isValidSnapshot(snap) {
		return !!(snap && typeof snap === 'object' && !Array.isArray(snap) &&
			(snap.version != null || snap.board != null || snap.wan != null || snap.uptime != null));
	}

	renderInitialPlaceholders();
	root.textContent = '';
	root.appendChild(shell);

	function renderNetInfo(snap, wanSummary) {
		var activeWan = core.pickActiveWan(wanSummary.list, selectedWanName, snap.wan);
		if (activeWan)
			selectedWanName = activeWan.name;
		var meta = core.uplinkMeta(activeWan || snap.wan);

		// Multi-WAN switcher
		if (wanSummary.total > 1) {
			wanSwitcherEl.hidden = false;
			wanSwitcherEl.textContent = '';
			wanSummary.list.forEach(function(w) {
				var active = activeWan && w.name === activeWan.name;
				wanSwitcherEl.appendChild(el('button', {
					'type': 'button',
					'class': 'nd-wan-pill' + (active ? ' is-active' : '') + (w.up ? '' : ' is-down'),
					'text': w.label || w.name,
					'onclick': function() {
						selectedWanName = w.name;
						renderNetInfo(lastSnap, core.summarizeWans(lastSnap.wans, lastSnap.wan));
					}
				}));
			});
		} else {
			wanSwitcherEl.hidden = true;
		}

		wanProtoBadge.textContent = meta.protoText;
		wanProtoBadge.className = 'nd-proto-badge ' + (activeWan && activeWan.up ? 'is-ok' : 'is-muted');

		var pubObj = (activeWan && activeWan.public_ip) || snap.public_ip || null;
		var pubIp = pubObj && pubObj.ip ? pubObj.ip : null;
		var pubNote = '';
		if (pubIp && activeWan && activeWan.ip) {
			pubNote = (pubIp === activeWan.ip && core.isPublicIpv4(activeWan.ip)) ? '公网直连' : '经运营商 NAT';
		}

		var latMs = activeWan ? activeWan.gateway_latency_ms : (snap.wan && snap.wan.gateway_latency_ms);
		var latNode;
		if (latMs != null && Number.isFinite(latMs)) {
			var latClass = latMs <= 20 ? 'is-ok' : (latMs <= 80 ? 'is-warn' : 'is-danger');
			latNode = el('span', { 'class': 'nd-latency-pill ' + latClass, 'text': latMs + ' ms' });
		} else {
			latNode = el('span', { 'class': 'nd-info-muted', 'text': '—' });
		}

		var dnsList = (activeWan && Array.isArray(activeWan.dns) && activeWan.dns.length)
			? activeWan.dns.slice(0, 3)
			: [];
		var dnsNode = dnsList.length
			? el('div', { 'class': 'nd-dns-list' }, dnsList.map(function(d) {
				return el('button', {
					'type': 'button',
					'class': 'nd-dns-chip',
					'text': d,
					'title': '点击复制 DNS：' + d,
					'onclick': function() {
						core.copyText(d).then(function(ok) {
							core.showToast(ok ? ('已复制 DNS：' + d) : '复制失败', ok ? 'ok' : 'error');
						});
					}
				});
			}))
			: el('span', { 'class': 'nd-info-muted', 'text': '—' });

		var v6Addr = (activeWan && activeWan.ipv6_addr) || (activeWan && activeWan.ipv6) || null;
		var v6Prefix = activeWan && activeWan.ipv6_prefix;
		var v6Node;
		if (v6Addr || v6Prefix) {
			v6Node = el('div', { 'class': 'nd-v6-wrap' }, [
				v6Addr ? makeCopyableValue(v6Addr, 'IPv6 地址', v6Addr) : null,
				v6Prefix ? el('span', { 'class': 'nd-v6-pd', 'text': 'PD ' + v6Prefix, 'title': v6Prefix }) : null
			]);
		} else {
			v6Node = el('span', { 'class': 'nd-info-muted', 'text': '未获取' });
		}

		// Strictly 6 equal rows
		var rows = [
			[meta.ipLabel, makeCopyableValue(activeWan && activeWan.ip, meta.ipLabel)],
			['公网 IPv4', pubIp
				? el('div', { 'class': 'nd-inline-val' }, [
					makeCopyableValue(pubIp, '境内公网 IPv4', pubObj.detail || pubIp),
					pubNote ? el('span', { 'class': 'nd-mini-note', 'text': pubNote }) : null
				])
				: el('span', { 'class': 'nd-info-muted', 'text': snap.public_ip_running ? '探测中…' : '—' })
			],
			['默认网关', makeCopyableValue(activeWan && activeWan.gateway, '默认网关')],
			['网关延迟', latNode],
			['DNS 服务器', dnsNode],
			['IPv6', v6Node]
		];

		netRowsEl.textContent = '';
		rows.forEach(function(pair) {
			netRowsEl.appendChild(el('div', { 'class': 'nd-info-row' }, [
				el('span', { 'class': 'nd-info-key', 'text': pair[0] }),
				el('div', { 'class': 'nd-info-val' }, [pair[1]])
			]));
		});
	}

	function renderHardware(snap) {
		var cpuPct = snap.cpu_percent;
		if (cpuPct == null && Array.isArray(snap.cpu) && prevCpuTicks)
			cpuPct = core.calcCpu(snap.cpu, prevCpuTicks);
		if (Array.isArray(snap.cpu))
			prevCpuTicks = snap.cpu;

		var cpuMetaParts = [];
		if (snap.cpu_cores) cpuMetaParts.push(snap.cpu_cores + ' 核');
		if (snap.cpu_freq_mhz) {
			cpuMetaParts.push(snap.cpu_freq_mhz >= 1000
				? (snap.cpu_freq_mhz / 1000).toFixed(2).replace(/\.?0+$/, '') + ' GHz'
				: snap.cpu_freq_mhz + ' MHz');
		}

		// Memory calculation (available = free + buffered + cached if available field absent)
		var mem = snap.memory || {};
		var memTotal = Number(mem.total) || 0;
		var memAvail = mem.available != null
			? Number(mem.available)
			: ((Number(mem.free) || 0) + (Number(mem.buffered) || 0) + (Number(mem.cached) || 0));
		var memUsed = Math.max(0, memTotal - memAvail);
		var memPct = memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : null;
		var memTone = memPct >= 85 ? 'is-danger' : (memPct >= 70 ? 'is-warn' : 'is-up');

		// Storage
		var st = snap.storage || null;
		var stTotal = st && st.total != null ? Number(st.total) : (st && st.btotal ? Number(st.btotal) * (st.frsize || 1024) : 0);
		var stAvail = st && st.avail != null ? Number(st.avail) : (st && st.bavail != null ? Number(st.bavail) * (st.frsize || 1024) : 0);
		var stUsed = st && st.used != null ? Number(st.used) : Math.max(0, stTotal - stAvail);
		var stPct = stTotal > 0 ? Math.round((stUsed / stTotal) * 100) : null;
		var stTone = stPct >= 85 ? 'is-danger' : (stPct >= 70 ? 'is-warn' : 'is-up');

		// Temperatures
		var temps = snap.temperatures || {};
		var cpuTemp = temps.cpu;
		var wifiTemp = temps.wifi;
		var tempLayout = (snap.settings && snap.settings.temp_layout === 'stack') ? 'stack' : 'grid';

		var tempRow = null;
		if (cpuTemp != null || wifiTemp != null) {
			var tempItems = [];
			if (cpuTemp != null) {
				tempItems.push(el('div', { 'class': 'nd-temp-item' }, [
					el('div', { 'class': 'nd-temp-head' }, [
						el('span', { 'class': 'nd-temp-label', 'text': 'CPU' }),
						el('strong', { 'class': 'nd-temp-val ' + tempTone(cpuTemp), 'text': cpuTemp.toFixed(1) + '°C' })
					]),
					el('div', { 'class': 'nd-temp-bar' }, [
						el('div', { 'class': 'nd-temp-fill ' + tempTone(cpuTemp), 'style': { width: tempPercent(cpuTemp) + '%' } })
					])
				]));
			}
			if (wifiTemp != null) {
				tempItems.push(el('div', { 'class': 'nd-temp-item' }, [
					el('div', { 'class': 'nd-temp-head' }, [
						el('span', { 'class': 'nd-temp-label', 'text': 'Wi-Fi' }),
						el('strong', { 'class': 'nd-temp-val ' + tempTone(wifiTemp), 'text': wifiTemp.toFixed(1) + '°C' })
					]),
					el('div', { 'class': 'nd-temp-bar' }, [
						el('div', { 'class': 'nd-temp-fill ' + tempTone(wifiTemp), 'style': { width: tempPercent(wifiTemp) + '%' } })
					])
				]));
			}
			tempRow = el('div', { 'class': 'nd-hw-row nd-hw-temp-row' }, [
				el('span', { 'class': 'nd-hw-key', 'text': '温度' }),
				el('div', {
					'class': 'nd-temp-grid' + (tempLayout === 'stack' || tempItems.length === 1 ? ' is-stack' : '')
				}, tempItems)
			]);
		}

		// Features 3 tiles (Traffic Acceleration / NSS, Congestion Control, FullCone NAT)
		var feats = snap.features || {};
		var offload = feats.offload || { enabled: false, mode: 'off', label: '未开启加速' };
		var cong = feats.congestion || { enabled: false, algo: null, label: '默认' };
		var fc = feats.fullcone || { enabled: false, label: 'FullCone NAT' };

		var featTiles = [
			{
				title: '流量加速',
				value: offload.label || (offload.enabled ? '已开启' : '未开启'),
				on: !!offload.enabled,
				highlight: offload.mode === 'nss' || offload.mode === 'hw'
			},
			{
				title: '拥塞控制',
				value: cong.label || (cong.algo ? String(cong.algo).toUpperCase() : '—'),
				on: !!cong.enabled,
				highlight: !!cong.enabled
			},
			{
				title: 'FullCone NAT',
				value: fc.enabled ? '已开启' : '未开启',
				on: !!fc.enabled,
				highlight: !!fc.enabled
			}
		];

		hwBodyEl.textContent = '';
		hwBodyEl.appendChild(el('div', { 'class': 'nd-hw-row' }, [
			el('span', { 'class': 'nd-hw-key', 'text': 'CPU' }),
			el('strong', { 'class': 'nd-hw-pct', 'text': cpuPct != null ? (Math.round(cpuPct) + '%') : '—' }),
			renderCpuSegments(cpuPct),
			el('span', { 'class': 'nd-hw-meta', 'text': cpuMetaParts.join(' · ') || '—' })
		]));

		hwBodyEl.appendChild(el('div', { 'class': 'nd-hw-row' }, [
			el('span', { 'class': 'nd-hw-key', 'text': '内存' }),
			el('strong', { 'class': 'nd-hw-pct', 'text': memPct != null ? (memPct + '%') : '—' }),
			el('div', { 'class': 'nd-progress nd-hw-bar' }, [
				el('div', { 'class': 'nd-progress-fill ' + memTone, 'style': { width: (memPct || 0) + '%' } })
			]),
			el('span', { 'class': 'nd-hw-meta', 'text': memTotal > 0 ? (core.formatBytes(memUsed) + ' / ' + core.formatBytes(memTotal)) : '—' })
		]));

		hwBodyEl.appendChild(el('div', { 'class': 'nd-hw-row' }, [
			el('span', { 'class': 'nd-hw-key', 'text': '存储' }),
			el('strong', { 'class': 'nd-hw-pct', 'text': stPct != null ? (stPct + '%') : '—' }),
			el('div', { 'class': 'nd-progress nd-hw-bar' }, [
				el('div', { 'class': 'nd-progress-fill ' + stTone, 'style': { width: (stPct || 0) + '%' } })
			]),
			el('span', { 'class': 'nd-hw-meta', 'text': stTotal > 0 ? ('剩余 ' + core.formatBytes(stAvail)) : '—' })
		]));

		if (tempRow)
			hwBodyEl.appendChild(tempRow);

		hwBodyEl.appendChild(el('div', { 'class': 'nd-feat-grid' }, featTiles.map(function(ft) {
			return el('div', { 'class': 'nd-feat-tile' + (ft.on ? ' is-on' : '') }, [
				el('span', { 'class': 'nd-feat-k', 'text': ft.title }),
				el('span', { 'class': 'nd-feat-v' }, [
					el('i', { 'class': 'nd-feat-dot' }),
					el('span', { 'text': ft.value })
				])
			]);
		})));
	}

	function renderRadios(snap) {
		var radios = (snap && snap.radios) || [];
		var key = JSON.stringify(radios);
		if (key === lastRadiosKey)
			return;
		lastRadiosKey = key;
		if (!radios.length) {
			wifiCard.hidden = true;
			return;
		}
		wifiCard.hidden = false;
		wifiListEl.textContent = '';

		radios.forEach(function(r) {
			var bShort = String(r.band || '').indexOf('6') >= 0 ? '6G'
				: (String(r.band || '').indexOf('5') >= 0 ? '5G' : '2.4G');
			var metaParts = [];
			if (r.channel != null) metaParts.push('信道 ' + r.channel);
			if (r.htmode) metaParts.push(r.htmode);

			wifiListEl.appendChild(el('div', { 'class': 'nd-radio-item' }, [
				el('span', { 'class': 'nd-band-tag is-' + bShort.replace('.', ''), 'text': bShort }),
				el('div', { 'class': 'nd-radio-info' }, [
					el('div', { 'class': 'nd-radio-head' }, [
						el('span', { 'class': 'nd-radio-ssid', 'text': r.ssid || r.device, 'title': r.ssid || r.device }),
						r.encryption ? el('span', { 'class': 'nd-radio-enc', 'text': r.encryption }) : null
					]),
					el('div', { 'class': 'nd-radio-sub', 'text': metaParts.join(' · ') || r.device })
				]),
				el('span', { 'class': 'nd-radio-cnt', 'text': (r.clients || 0) + ' 台' })
			]));
		});
	}

	function renderPorts(snap) {
		var ethPorts = (snap && snap.ports) || [];
		var usbPorts = (snap && snap.usb_ports) || [];
		var key = JSON.stringify([ethPorts, usbPorts]);
		if (key === lastPortsKey)
			return;
		lastPortsKey = key;
		var total = ethPorts.length + usbPorts.length;
		if (!total) {
			portsCard.hidden = true;
			return;
		}
		portsCard.hidden = false;

		var upCount = 0;
		ethPorts.forEach(function(p) { if (p && p.up) upCount++; });
		usbPorts.forEach(function(p) { if (p && p.up) upCount++; });
		portsSummaryEl.textContent = '已连接 ' + upCount + ' / ' + total;

		portsGridEl.textContent = '';

		ethPorts.forEach(function(p) {
			var isWan = p.role === 'wan';
			var icoName = p.media === 'sfp' ? 'sfp' : 'port';
			var spdText = p.up ? core.formatSpeed(p.speed) : '未连接';
			portsGridEl.appendChild(el('div', {
				'class': 'nd-port-item' + (p.up ? ' is-up' : '') + (isWan ? ' is-wan' : ''),
				'title': p.label + ' (' + p.name + ') · ' + spdText + (p.duplex ? (' · ' + p.duplex) : '')
			}, [
				el('div', { 'class': 'nd-port-jack' }, [
					core.icon(icoName, 20),
					isWan ? el('span', { 'class': 'nd-port-wan-mark', 'text': 'W' }) : null
				]),
				el('div', { 'class': 'nd-port-label', 'text': p.label }),
				el('div', { 'class': 'nd-port-speed', 'text': spdText })
			]));
		});

		if (usbPorts.length) {
			if (ethPorts.length)
				portsGridEl.appendChild(el('div', { 'class': 'nd-ports-divider', 'aria-hidden': 'true' }));
			usbPorts.forEach(function(u) {
				var sub = u.up ? (u.product || u.usb_gen || '已连接') : (u.usb_gen || '未连接');
				portsGridEl.appendChild(el('div', {
					'class': 'nd-port-item is-usb' + (u.up ? ' is-up' : ''),
					'title': u.label + ' · ' + sub
				}, [
					el('div', { 'class': 'nd-port-jack' }, [core.icon('usb', 20)]),
					el('div', { 'class': 'nd-port-label', 'text': u.label }),
					el('div', { 'class': 'nd-port-speed', 'text': u.up ? (u.usb_gen || '已连接') : '未连接' })
				]));
			});
		}
	}

	function applySnapshot(snap) {
		if (!isValidSnapshot(snap))
			return;
		lastSnap = snap;
		bannerRetryBtn.hidden = true;

		var settings = snap.settings || {};
		var board = snap.board || {};
		titleEl.textContent = settings.brand_title || board.model || 'OpenWrt';

		if (settings.interval && Number(settings.interval) >= 1 && Number(settings.interval) <= 30)
			pollIntervalMs = Number(settings.interval) * 1000;

		var wanSummary = core.summarizeWans(snap.wans, snap.wan);
		var primaryMeta = core.uplinkMeta(wanSummary.primary || snap.wan);

		// Banner
		var statusText = primaryMeta.status;
		if (wanSummary.state === 'partial')
			statusText = '部分线路离线（' + wanSummary.offlineNames.join(', ') + '）';
		bannerEl.className = 'nd-status-banner ' + (wanSummary.state === 'ok' ? 'is-ok' : (wanSummary.state === 'partial' ? 'is-warn' : 'is-down'));
		bannerStatus.textContent = statusText;
		bannerClients.textContent = ((snap.clients && snap.clients.length) || 0) + ' 台在线客户端';
		bannerUptime.textContent = '已运行 ' + core.formatDuration(snap.uptime);

		// Live rate (prefer collector latest_rate, fallback to client-side counter delta)
		var rxRate = null;
		var txRate = null;
		if (snap.latest_rate && snap.latest_rate.rx != null && snap.latest_rate.tx != null) {
			rxRate = Number(snap.latest_rate.rx);
			txRate = Number(snap.latest_rate.tx);
		} else if (snap.counters && prevCounters && prevTime != null && snap.time != null) {
			var dt = snap.time - prevTime;
			rxRate = core.calcDeltaRate(snap.counters.rx, prevCounters.rx, dt);
			txRate = core.calcDeltaRate(snap.counters.tx, prevCounters.tx, dt);
		}
		if (snap.counters && snap.time != null) {
			prevCounters = snap.counters;
			prevTime = snap.time;
		}

		var downP = core.rateParts(rxRate);
		downNum.textContent = downP.num;
		downUnit.textContent = downP.unit;
		downNote.textContent = primaryMeta.rxNote;

		var upP = core.rateParts(txRate);
		upNum.textContent = upP.num;
		upUnit.textContent = upP.unit;
		upNote.textContent = primaryMeta.txNote;

		// Connections KPI
		var conns = snap.connections || {};
		var cCount = conns.count != null ? Number(conns.count) : null;
		var cMax = conns.max != null ? Number(conns.max) : null;
		connCountEl.textContent = cCount != null ? cCount.toLocaleString() : '—';
		connMaxEl.textContent = cMax != null ? (' / ' + cMax.toLocaleString()) : '';
		if (cCount != null) syncTabConnCount(cCount);
		var cPct = (cCount != null && cMax > 0) ? Math.min(100, (cCount / cMax) * 100) : 0;
		connFillEl.style.width = (cCount > 0 ? Math.max(2, cPct) : 0) + '%';
		connFillEl.className = 'nd-progress-fill ' + (cPct >= 80 ? 'is-danger' : (cPct >= 60 ? 'is-warn' : 'is-up'));
		connPctEl.textContent = (cPct < 10 ? cPct.toFixed(1) : Math.round(cPct)) + '%';

		// Exit IP card
		exitCard.update(snap);
		if (!snap.public_ip_running && fastPollCount > 0)
			fastPollCount = 0;

		// History merge & chart update
		var nowSec = snap.time || Math.floor(Date.now() / 1000);
		var maxAge = (settings.history_minutes || 15) * 60;
		if (snap.history && Array.isArray(snap.history.wan)) {
			historySeries = core.mergeHistory(historySeries, snap.history.wan, nowSec, maxAge);
		} else if (rxRate != null && txRate != null) {
			historySeries = core.mergeHistory(historySeries, [[nowSec, rxRate, txRate]], nowSec, maxAge);
		}
		trafficChart.update(historySeries, snap.traffic_stats);

		// Right netinfo, clients, hardware, radios, physical ports
		renderNetInfo(snap, wanSummary);
		clientsCard.update(snap);
		renderHardware(snap);
		renderRadios(snap);
		renderPorts(snap);
	}

	function scheduleNextPoll(delayMs) {
		clearTimeout(pollTimer);
		if (destroyed || activeTab !== 'overview' || (typeof document !== 'undefined' && document.hidden))
			return;
		var wait = delayMs != null ? delayMs : (fastPollCount > 0 ? 1500 : pollIntervalMs);
		pollTimer = setTimeout(function() {
			if (destroyed || !root.isConnected) {
				destroy();
				return;
			}
			if (activeTab !== 'overview')
				return;
			if (fastPollCount > 0)
				fastPollCount--;
			poll(false);
		}, wait);
	}

	function showPollError() {
		if (!lastSnap) {
			bannerEl.className = 'nd-status-banner is-warn';
			bannerStatus.textContent = '数据获取失败，正在自动重试…';
			bannerRetryBtn.hidden = false;
		}
	}

	function poll(includeHistory) {
		if (destroyed || inFlight || typeof api.snapshot !== 'function')
			return;
		inFlight = true;
		api.snapshot(!!includeHistory).then(function(data) {
			inFlight = false;
			if (destroyed)
				return;
			if (isValidSnapshot(data)) {
				applySnapshot(data);
				scheduleNextPoll();
			} else {
				showPollError();
				scheduleNextPoll(Math.max(pollIntervalMs, 5000));
			}
		}, function() {
			inFlight = false;
			if (destroyed)
				return;
			showPollError();
			scheduleNextPoll(Math.max(pollIntervalMs, 5000));
		});
	}

	function onVisibilityChange() {
		if (destroyed)
			return;
		if (document.hidden) {
			clearTimeout(pollTimer);
			connectionsPanel.setHidden(true);
		} else {
			connectionsPanel.setHidden(false);
			if (activeTab === 'overview')
				poll(false);
		}
	}

	function destroy() {
		if (destroyed)
			return;
		destroyed = true;
		clearTimeout(pollTimer);
		exitCard.destroy();
		trafficChart.destroy();
		clientDrawer.destroy();
		connectionsPanel.destroy();
		settingsModal.destroy();
		if (typeof document !== 'undefined')
			document.removeEventListener('visibilitychange', onVisibilityChange);
		if (typeof window !== 'undefined')
			window.removeEventListener('pagehide', destroy);
	}

	if (typeof document !== 'undefined')
		document.addEventListener('visibilitychange', onVisibilityChange);
	if (typeof window !== 'undefined')
		window.addEventListener('pagehide', destroy, { once: true });

	if (isValidSnapshot(api.initialSnapshot)) {
		applySnapshot(api.initialSnapshot);
		scheduleNextPoll();
	} else {
		poll(true);
	}

	return {
		destroy: destroy,
		refresh: function() {
			if (activeTab === 'connections') connectionsPanel.refresh();
			else poll(false);
		},
		setActiveTab: setActiveTab,
		applySnapshot: applySnapshot
	};
}

return baseclass.extend({
	mount: mount
});
