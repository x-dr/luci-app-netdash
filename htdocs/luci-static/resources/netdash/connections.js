'use strict';
'require baseclass';
'require netdash.core as core';

// Realtime Connections Modal: dual view (SVG live flow graph + filterable list), Fake-IP badges, and click drill-down.

function calcEdgeWidth(link, maxMetric, weight) {
	var v = weight === 'bytes' ? (link.bytes || 0) : (weight === 'count' ? (link.count || 0) : (link.bps || 0));
	if (!maxMetric || v <= 0) return 1.5;
	var norm = Math.log10(1 + v) / Math.log10(1 + maxMetric);
	return Math.max(1.5, Math.min(7.5, 1.5 + norm * 6));
}

function edgeToneClass(link) {
	if (link.direction === 'down') return 'is-down';
	if (link.direction === 'up') return 'is-up';
	if (link.state === 'connecting') return 'is-connecting';
	if (link.state === 'closing') return 'is-closing';
	return 'is-idle';
}

function renderFlowGraph(graph, opts) {
	opts = opts || {};
	var svgEl = core.svgEl;
	var left = (graph && graph.left) || [];
	var right = (graph && graph.right) || [];
	var links = (graph && graph.links) || [];
	var weight = (graph && graph.meta && graph.meta.weight) || 'count';
	var focusedId = opts.focusedId || null;

	if (!left.length || !right.length) {
		return core.el('div', { 'class': 'nd-graph-empty', 'text': '当前筛选条件下暂无可展示的连接流向' });
	}

	var W = 940;
	var nodeW = 244;
	var nodeH = 54;
	var gapY = 10;
	var padX = 14;
	var padY = 14;
	var leftX = padX;
	var rightX = W - padX - nodeW;
	var rowCount = Math.max(left.length, right.length);
	var H = Math.max(220, padY * 2 + rowCount * nodeH + Math.max(0, rowCount - 1) * gapY);

	var leftPos = {};
	var leftSpan = left.length * nodeH + Math.max(0, left.length - 1) * gapY;
	var leftStart = padY + Math.max(0, (H - padY * 2 - leftSpan) / 2);
	left.forEach(function(n, i) {
		leftPos[n.id] = { x: leftX, y: leftStart + i * (nodeH + gapY), cy: leftStart + i * (nodeH + gapY) + nodeH / 2, node: n };
	});

	var rightPos = {};
	var rightSpan = right.length * nodeH + Math.max(0, right.length - 1) * gapY;
	var rightStart = padY + Math.max(0, (H - padY * 2 - rightSpan) / 2);
	right.forEach(function(n, i) {
		rightPos[n.id] = { x: rightX, y: rightStart + i * (nodeH + gapY), cy: rightStart + i * (nodeH + gapY) + nodeH / 2, node: n };
	});

	var maxMetric = 0;
	links.forEach(function(lk) {
		var v = weight === 'bytes' ? (lk.bytes || 0) : (weight === 'count' ? (lk.count || 0) : (lk.bps || 0));
		if (v > maxMetric) maxMetric = v;
	});

	// Determine connected set if a node is focused
	var connectedNodes = null;
	if (focusedId) {
		connectedNodes = {};
		connectedNodes[focusedId] = true;
		links.forEach(function(lk) {
			if (lk.source === focusedId) connectedNodes[lk.target] = true;
			if (lk.target === focusedId) connectedNodes[lk.source] = true;
		});
	}

	var edgeGroup = svgEl('g', { 'class': 'nd-fg-edges' });
	var labelGroup = svgEl('g', { 'class': 'nd-fg-edge-labels' });
	var labeledCount = 0;

	links.forEach(function(lk) {
		var s = leftPos[lk.source];
		var t = rightPos[lk.target];
		if (!s || !t) return;

		var x1 = leftX + nodeW;
		var y1 = s.cy;
		var x2 = rightX;
		var y2 = t.cy;
		var cx = (x1 + x2) / 2;
		var d = 'M ' + x1 + ' ' + y1.toFixed(1) + ' C ' + cx.toFixed(1) + ' ' + y1.toFixed(1) + ', ' + cx.toFixed(1) + ' ' + y2.toFixed(1) + ', ' + x2 + ' ' + y2.toFixed(1);

		var tone = edgeToneClass(lk);
		var sw = calcEdgeWidth(lk, maxMetric, weight);
		var dimmed = connectedNodes && !(lk.source === focusedId || lk.target === focusedId);

		var basePath = svgEl('path', {
			'd': d,
			'fill': 'none',
			'stroke-width': sw.toFixed(2),
			'class': 'nd-fg-edge ' + tone + (dimmed ? ' is-dim' : '')
		}, [
			svgEl('title', {}, s.node.name + ' → ' + t.node.label + ' · ' + lk.count + ' 条' + (lk.bps > 0 ? (' · ' + core.formatRate(lk.bps)) : ''))
		]);
		basePath.addEventListener('click', function() {
			if (typeof opts.onDrillEdge === 'function')
				opts.onDrillEdge(s.node, t.node, lk);
		});
		edgeGroup.appendChild(basePath);

		if (lk.bps >= 128 && !dimmed) {
			edgeGroup.appendChild(svgEl('path', {
				'd': d,
				'fill': 'none',
				'stroke-width': Math.max(1.6, sw * 0.55).toFixed(2),
				'class': 'nd-fg-flow ' + tone
			}));
		}

		if (!dimmed && labeledCount < 6 && (lk.bps >= 1024 || lk.state === 'connecting')) {
			labeledCount++;
			var mx = cx;
			var my = (y1 + y2) / 2;
			var pillText = lk.bps >= 1024
				? ((lk.direction === 'up' ? '↑ ' : '↓ ') + core.formatRate(lk.direction === 'up' ? lk.tx_bps : lk.rx_bps))
				: ('连接中 ×' + lk.connecting);
			var pw = Math.max(76, pillText.length * 7.2 + 16);
			labelGroup.appendChild(svgEl('g', { 'class': 'nd-fg-pill ' + tone }, [
				svgEl('rect', {
					'x': (mx - pw / 2).toFixed(1),
					'y': (my - 11).toFixed(1),
					'width': pw.toFixed(1),
					'height': '22',
					'rx': '11'
				}),
				svgEl('text', {
					'x': mx.toFixed(1),
					'y': (my + 4).toFixed(1),
					'text-anchor': 'middle'
				}, pillText)
			]));
		}
	});

	var nodeGroup = svgEl('g', { 'class': 'nd-fg-nodes' });

	function trunc(s, maxLen) {
		var str = String(s || '');
		return str.length > maxLen ? (str.slice(0, maxLen - 1) + '…') : str;
	}

	left.forEach(function(n) {
		var p = leftPos[n.id];
		var dimmed = connectedNodes && !connectedNodes[n.id];
		var active = focusedId === n.id;
		var barTone = n.rx_bps > n.tx_bps && n.bps >= 128 ? 'is-down' : (n.tx_bps > 0 && n.bps >= 128 ? 'is-up' : 'is-idle');
		var sub = [n.ip, n.count + ' 条', n.bps >= 128 ? core.formatRate(n.bps) : null].filter(Boolean).join(' · ');

		var g = svgEl('g', {
			'class': 'nd-fg-node is-left' + (active ? ' is-focused' : '') + (dimmed ? ' is-dim' : ''),
			'transform': 'translate(' + p.x + ',' + p.y.toFixed(1) + ')'
		}, [
			svgEl('rect', { 'width': nodeW, 'height': nodeH, 'rx': '10', 'class': 'nd-fg-box' }),
			svgEl('rect', { 'x': nodeW - 4, 'y': '10', 'width': '4', 'height': nodeH - 20, 'rx': '2', 'class': 'nd-fg-bar ' + barTone }),
			svgEl('text', { 'x': '14', 'y': '23', 'class': 'nd-fg-title' }, trunc(n.name || n.ip, 22)),
			svgEl('text', { 'x': '14', 'y': '41', 'class': 'nd-fg-sub' }, trunc(sub, 30)),
			svgEl('title', {}, (n.name || n.ip) + ' (' + n.count + ' 条连接，点击聚焦/钻取)')
		]);
		g.addEventListener('click', function() {
			if (typeof opts.onClickLeft === 'function')
				opts.onClickLeft(n);
		});
		nodeGroup.appendChild(g);
	});

	right.forEach(function(n) {
		var p = rightPos[n.id];
		var dimmed = connectedNodes && !connectedNodes[n.id];
		var active = focusedId === n.id;
		var barTone = n.fake_ip ? 'is-fakeip' : (n.rx_bps >= n.tx_bps && n.bps >= 128 ? 'is-down' : (n.tx_bps > 0 && n.bps >= 128 ? 'is-up' : 'is-idle'));
		var svc = (n.services && n.services[0] && n.services[0].label) || '';
		var sub = [
			n.fake_ip ? 'Fake-IP' : svc,
			n.count + ' 条',
			n.devices + ' 台',
			n.bps >= 128 ? core.formatRate(n.bps) : null
		].filter(Boolean).join(' · ');

		var g = svgEl('g', {
			'class': 'nd-fg-node is-right' + (n.fake_ip ? ' is-fakeip' : '') + (active ? ' is-focused' : '') + (dimmed ? ' is-dim' : ''),
			'transform': 'translate(' + p.x + ',' + p.y.toFixed(1) + ')'
		}, [
			svgEl('rect', { 'width': nodeW, 'height': nodeH, 'rx': '10', 'class': 'nd-fg-box' }),
			svgEl('rect', { 'x': '0', 'y': '10', 'width': '4', 'height': nodeH - 20, 'rx': '2', 'class': 'nd-fg-bar ' + barTone }),
			svgEl('text', { 'x': '14', 'y': '23', 'class': 'nd-fg-title' }, trunc(n.label || n.ip, 24)),
			svgEl('text', { 'x': '14', 'y': '41', 'class': 'nd-fg-sub' }, trunc(sub, 30)),
			svgEl('title', {}, (n.label || n.ip) + (n.fake_ip ? ' [Fake-IP]' : '') + ' · 点击查看明细列表')
		]);
		g.addEventListener('click', function() {
			if (typeof opts.onClickRight === 'function')
				opts.onClickRight(n);
		});
		nodeGroup.appendChild(g);
	});

	return svgEl('svg', {
		'class': 'nd-fg-svg',
		'viewBox': '0 0 ' + W + ' ' + H,
		'role': 'img',
		'aria-label': '实时网络连接流向关系图'
	}, [edgeGroup, nodeGroup, labelGroup]);
}

function createConnectionsModal(api) {
	api = api || {};
	var el = core.el;
	var pollTimer = null;
	var isOpen = false;
	var inFlight = false;
	var lastData = null;

	var state = {
		view: 'graph',       // 'graph' | 'list'
		paused: false,
		ip: '',              // device filter
		proto: '',           // '' | 'tcp' | 'udp' | 'other'
		stateFilter: '',     // '' | 'established' | 'connecting' | 'closing'
		q: '',
		group_by: 'ip',      // 'ip' | 'ip_port' | 'subnet'
		weight: 'rate',      // 'rate' | 'count' | 'bytes'
		scope: 'external',   // 'external' | 'all'
		focusedId: null
	};

	var totalBadge = el('span', { 'class': 'nd-modal-badge', 'text': '共 0 条' });

	var viewGraphBtn = el('button', {
		'type': 'button', 'class': 'nd-seg-btn is-active', 'text': '关系图',
		'onclick': function() { setView('graph'); }
	});
	var viewListBtn = el('button', {
		'type': 'button', 'class': 'nd-seg-btn', 'text': '连接列表',
		'onclick': function() { setView('list'); }
	});
	var pauseBtn = el('button', {
		'type': 'button', 'class': 'nd-icon-btn',
		'onclick': function() {
			state.paused = !state.paused;
			syncPauseBtn();
			if (!state.paused) refresh();
		}
	});
	var refreshBtn = el('button', {
		'type': 'button', 'class': 'nd-icon-btn',
		'onclick': function() { refresh(); }
	}, [core.icon('refresh', 13), el('span', { 'text': '刷新' })]);
	var closeBtn = el('button', {
		'type': 'button', 'class': 'nd-dialog-close', 'aria-label': '关闭实时连接监控',
		'onclick': function() { core.closeDialog(dialogEl); }
	}, [core.icon('close', 18)]);

	function syncPauseBtn() {
		pauseBtn.textContent = '';
		pauseBtn.appendChild(core.icon(state.paused ? 'play' : 'pause', 12));
		pauseBtn.appendChild(el('span', { 'text': state.paused ? '继续刷新' : '暂停刷新' }));
	}
	syncPauseBtn();

	var kpiStrip = el('div', { 'class': 'nd-conn-kpis' });
	var devPillsEl = el('div', { 'class': 'nd-conn-devs' });

	var searchInput = el('input', {
		'type': 'search',
		'class': 'nd-search-input',
		'placeholder': '搜索设备名、IP、端口或 Fake-IP…',
		'aria-label': '搜索实时连接'
	});
	searchInput.addEventListener('input', core.debounce(function() {
		state.q = searchInput.value.trim();
		refresh();
	}, 200));

	function makeSegGroup(options, getter, setter, label) {
		var btns = {};
		var wrap = el('div', { 'class': 'nd-seg', 'role': 'group', 'aria-label': label }, options.map(function(p) {
			var b = el('button', {
				'type': 'button',
				'class': 'nd-seg-btn' + (getter() === p[0] ? ' is-active' : ''),
				'text': p[1],
				'onclick': function() {
					if (getter() === p[0]) return;
					setter(p[0]);
					Object.keys(btns).forEach(function(k) { btns[k].classList.toggle('is-active', k === p[0]); });
					refresh();
				}
			});
			btns[p[0]] = b;
			return b;
		}));
		return { el: wrap, sync: function() {
			var cur = getter();
			Object.keys(btns).forEach(function(k) { btns[k].classList.toggle('is-active', k === cur); });
		}};
	}

	var protoGroup = makeSegGroup([['', '全部'], ['tcp', 'TCP'], ['udp', 'UDP'], ['other', '其他']], function() { return state.proto; }, function(v) { state.proto = v; }, '协议筛选');
	var stateGroup = makeSegGroup([['', '全部状态'], ['established', '已建立'], ['connecting', '连接中'], ['closing', '等待关闭']], function() { return state.stateFilter; }, function(v) { state.stateFilter = v; }, '状态筛选');
	var groupBySeg = makeSegGroup([['ip', '目标 IP'], ['ip_port', 'IP:端口'], ['subnet', '/24 网段']], function() { return state.group_by; }, function(v) { state.group_by = v; }, '聚合方式');
	var weightSeg = makeSegGroup([['rate', '按速率'], ['count', '按连接数'], ['bytes', '按流量']], function() { return state.weight; }, function(v) { state.weight = v; }, '连线粗细');
	var scopeSeg = makeSegGroup([['external', '仅外网'], ['all', '含内网']], function() { return state.scope; }, function(v) { state.scope = v; }, '目标范围');

	var graphToolbar = el('div', { 'class': 'nd-conn-graph-bar' }, [
		el('span', { 'class': 'nd-bar-label', 'text': '聚合' }), groupBySeg.el,
		el('span', { 'class': 'nd-bar-label', 'text': '粗细' }), weightSeg.el,
		el('span', { 'class': 'nd-bar-label', 'text': '范围' }), scopeSeg.el
	]);

	var contentEl = el('div', { 'class': 'nd-conn-content' });
	var footerMetaEl = el('div', { 'class': 'nd-conn-foot-meta', 'text': '' });

	var dialogEl = el('dialog', {
		'class': 'nd-modal nd-conn-modal',
		'aria-labelledby': 'nd-conn-title'
	}, [
		el('div', { 'class': 'nd-modal-head' }, [
			el('div', { 'class': 'nd-modal-title-group' }, [
				core.icon('link', 17, 'nd-card-ico'),
				el('h1', { 'id': 'nd-conn-title', 'class': 'nd-modal-title', 'text': '实时连接监控' }),
				totalBadge
			]),
			el('div', { 'class': 'nd-modal-head-actions' }, [
				el('div', { 'class': 'nd-seg' }, [viewGraphBtn, viewListBtn]),
				pauseBtn,
				refreshBtn,
				closeBtn
			])
		]),
		el('div', { 'class': 'nd-conn-body' }, [
			kpiStrip,
			devPillsEl,
			el('div', { 'class': 'nd-conn-filters' }, [
				protoGroup.el,
				stateGroup.el,
				el('div', { 'class': 'nd-search-box' }, [
					core.icon('search', 14, 'nd-search-ico'),
					searchInput
				])
			]),
			graphToolbar,
			contentEl
		]),
		el('div', { 'class': 'nd-modal-foot' }, [
			el('span', { 'class': 'nd-info-muted', 'text': '每 3 秒自动刷新 · 198.18.0.0/15 自动标注 Fake-IP' }),
			footerMetaEl
		])
	]);

	core.enhanceDialog(dialogEl, function() {
		isOpen = false;
		clearTimeout(pollTimer);
	});

	function setView(next) {
		state.view = next;
		viewGraphBtn.classList.toggle('is-active', next === 'graph');
		viewListBtn.classList.toggle('is-active', next === 'list');
		graphToolbar.hidden = next !== 'graph';
		if (lastData) renderContent(lastData);
		refresh();
	}

	function renderSummary(data) {
		totalBadge.textContent = '共 ' + (data.total || 0).toLocaleString() + ' 条';
		var pct = (data.total != null && data.max > 0) ? ((data.total / data.max) * 100) : 0;

		kpiStrip.textContent = '';
		[
			['TCP 连接', String(data.tcp || 0), '已建立 ' + (data.tcp_established || 0) + ' · 等待关闭 ' + (data.tcp_closing || 0)],
			['UDP 连接', String(data.udp || 0), '活跃会话 ' + (data.udp_assured || 0)],
			['其他 / Fake-IP', String(data.other || 0), 'Fake-IP 连接 ' + (data.fake_ip_count || 0) + ' 条'],
			['连接池占用', (pct < 10 ? pct.toFixed(1) : Math.round(pct)) + '%', (data.total || 0) + ' / ' + (data.max || '—')]
		].forEach(function(item) {
			kpiStrip.appendChild(el('div', { 'class': 'nd-conn-kpi' }, [
				el('span', { 'class': 'nd-mini-k', 'text': item[0] }),
				el('strong', { 'class': 'nd-conn-kpi-num', 'text': item[1] }),
				el('span', { 'class': 'nd-mini-sub', 'text': item[2] })
			]));
		});

		devPillsEl.textContent = '';
		devPillsEl.appendChild(el('button', {
			'type': 'button',
			'class': 'nd-dev-pill' + (!state.ip ? ' is-active' : ''),
			'onclick': function() { state.ip = ''; state.focusedId = null; refresh(); }
		}, [
			el('span', { 'text': '全部设备' }),
			el('strong', { 'text': String(data.total || 0) })
		]));

		(data.devices || []).forEach(function(d) {
			var key = d.is_router ? '__router__' : (d.mac || d.ip || d.id);
			var active = state.ip === key || (d.ip && state.ip === d.ip);
			devPillsEl.appendChild(el('button', {
				'type': 'button',
				'class': 'nd-dev-pill' + (active ? ' is-active' : ''),
				'onclick': function() {
					state.ip = active ? '' : key;
					state.focusedId = null;
					refresh();
				}
			}, [
				el('span', { 'text': d.name || d.ip }),
				el('strong', { 'text': d.count + ' 条' })
			]));
		});
	}

	function renderListTable(items) {
		var tbody = el('tbody');
		if (!items || !items.length) {
			tbody.appendChild(el('tr', { 'class': 'nd-empty-row' }, [
				el('td', { 'colspan': '6', 'text': '没有匹配的实时连接记录' })
			]));
		} else {
			items.forEach(function(it) {
				var dstNode = el('div', { 'class': 'nd-conn-dst' }, [
					el('span', { 'class': 'nd-conn-addr', 'text': it.dst + (it.dport != null ? (':' + it.dport) : ''), 'title': it.dst }),
					it.fake_ip ? el('span', { 'class': 'nd-fakeip-tag', 'text': 'Fake-IP' }) : null,
					it.offload ? el('span', { 'class': 'nd-hw-tag', 'text': 'HW' }) : null
				]);
				tbody.appendChild(el('tr', {}, [
					el('td', {}, [
						el('span', { 'class': 'nd-proto-mini is-' + it.proto, 'text': String(it.proto || '').toUpperCase() }),
						el('span', { 'class': 'nd-state-mini is-' + it.state_group, 'text': it.state })
					]),
					el('td', { 'class': 'nd-conn-src' }, [
						el('div', { 'class': 'nd-client-name', 'text': it.device || it.src }),
						el('div', { 'class': 'nd-client-sub', 'text': it.src + (it.sport != null ? (':' + it.sport) : '') })
					]),
					el('td', {}, [dstNode]),
					el('td', { 'class': 'nd-cell-muted', 'text': it.service || '—' }),
					el('td', { 'class': 'is-num nd-cell-rate', 'text': it.bps > 0 ? core.formatRate(it.bps) : '—' }),
					el('td', { 'class': 'is-num nd-cell-traffic', 'text': core.formatBytes(it.bytes) })
				]));
			});
		}
		return el('div', { 'class': 'nd-table-wrap nd-conn-table-wrap', 'tabindex': '0', 'role': 'region', 'aria-label': '实时连接明细表' }, [
			el('table', { 'class': 'nd-conn-table' }, [
				el('thead', {}, [
					el('tr', {}, [
						el('th', { 'text': '协议 / 状态' }),
						el('th', { 'text': '终端' }),
						el('th', { 'text': '目标地址' }),
						el('th', { 'text': '服务' }),
						el('th', { 'class': 'is-num', 'text': '实时速率' }),
						el('th', { 'class': 'is-num', 'text': '累计流量' })
					])
				]),
				tbody
			])
		]);
	}

	function renderContent(data) {
		contentEl.textContent = '';
		if (state.view === 'graph') {
			var graph = data.graph || {};
			var svg = renderFlowGraph(graph, {
				focusedId: state.focusedId,
				onClickLeft: function(node) {
					if (state.focusedId === node.id) {
						state.ip = node.is_router ? '__router__' : (node.mac || node.ip || node.id);
						state.focusedId = null;
						refresh();
					} else {
						state.focusedId = node.id;
						renderContent(lastData);
					}
				},
				onClickRight: function(node) {
					state.q = node.filter_q || node.ip || '';
					searchInput.value = state.q;
					state.focusedId = null;
					setView('list');
				},
				onDrillEdge: function(srcNode, dstNode) {
					state.ip = srcNode.is_router ? '__router__' : (srcNode.mac || srcNode.ip || srcNode.id);
					state.q = dstNode.filter_q || dstNode.ip || '';
					searchInput.value = state.q;
					state.focusedId = null;
					setView('list');
				}
			});
			var meta = graph.meta || {};
			var legend = el('div', { 'class': 'nd-fg-legend' }, [
				el('span', { 'class': 'is-down', 'text': '━ 下载' }),
				el('span', { 'class': 'is-up', 'text': '━ 上传' }),
				el('span', { 'class': 'is-idle', 'text': '━ 空闲已建立' }),
				el('span', { 'class': 'is-connecting', 'text': '┄ 连接中' }),
				el('span', { 'class': 'is-fakeip', 'text': '■ Fake-IP' })
			]);
			contentEl.appendChild(el('div', { 'class': 'nd-fg-wrap' }, [svg, legend]));
			footerMetaEl.textContent = '展示 ' + (graph.left ? graph.left.length : 0) + ' 台设备 → ' +
				(graph.right ? graph.right.length : 0) + ' 个目标（' + (graph.links ? graph.links.length : 0) + ' 条边）' +
				(meta.hidden_targets ? (' · 折叠其余 ' + meta.hidden_targets + ' 个目标') : '');
		} else {
			contentEl.appendChild(renderListTable(data.items || []));
			footerMetaEl.textContent = '已匹配 ' + (data.matched || 0) + ' 条连接（展示前 ' + ((data.items && data.items.length) || 0) + ' 条）';
		}
	}

	function scheduleNext() {
		clearTimeout(pollTimer);
		if (!isOpen || state.paused) return;
		pollTimer = setTimeout(refresh, 3000);
	}

	function refresh() {
		if (!isOpen || inFlight || typeof api.connections !== 'function') return;
		inFlight = true;
		refreshBtn.classList.add('is-spinning');
		api.connections({
			ip: state.ip,
			proto: state.proto,
			state: state.stateFilter,
			q: state.q,
			limit: 200,
			group_by: state.group_by,
			scope: state.scope,
			weight: state.weight,
			view: state.view
		}).then(function(data) {
			inFlight = false;
			refreshBtn.classList.remove('is-spinning');
			if (!isOpen) return;
			lastData = data || {};
			renderSummary(lastData);
			renderContent(lastData);
			scheduleNext();
		}, function() {
			inFlight = false;
			refreshBtn.classList.remove('is-spinning');
			if (isOpen) scheduleNext();
		});
	}

	function open(opts) {
		opts = opts || {};
		state.ip = opts.ip || '';
		state.q = opts.q || '';
		state.view = opts.view || 'graph';
		state.focusedId = null;
		state.paused = false;
		searchInput.value = state.q;
		syncPauseBtn();
		viewGraphBtn.classList.toggle('is-active', state.view === 'graph');
		viewListBtn.classList.toggle('is-active', state.view === 'list');
		graphToolbar.hidden = state.view !== 'graph';
		isOpen = true;
		core.openDialog(dialogEl);
		refresh();
	}

	function destroy() {
		isOpen = false;
		clearTimeout(pollTimer);
		core.closeDialog(dialogEl);
		if (dialogEl.parentNode) dialogEl.remove();
	}

	return {
		el: dialogEl,
		open: open,
		close: function() { core.closeDialog(dialogEl); },
		destroy: destroy
	};
}

return baseclass.extend({
	calcEdgeWidth: calcEdgeWidth,
	edgeToneClass: edgeToneClass,
	renderFlowGraph: renderFlowGraph,
	createConnectionsModal: createConnectionsModal
});
