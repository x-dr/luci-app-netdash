'use strict';
'require baseclass';
'require netdash.core as core';

// Realtime Connections Tab Panel: flicker-free incremental updates, compact SVG flow graph, Fake-IP badges, and click drill-down.

var MAX_ANIMATED_FLOWS = 6;
var MAX_EDGE_PILLS = 6;

function calcEdgeWidth(link, maxMetric, weight) {
	var v = weight === 'bytes' ? (link.bytes || 0) : (weight === 'count' ? (link.count || 0) : (link.bps || 0));
	if (!maxMetric || v <= 0) return 1.5;
	var norm = Math.log10(1 + v) / Math.log10(1 + maxMetric);
	return Math.max(1.5, Math.min(7, 1.5 + norm * 5.5));
}

function edgeToneClass(link) {
	if (link.direction === 'down') return 'is-down';
	if (link.direction === 'up') return 'is-up';
	if (link.state === 'connecting') return 'is-connecting';
	if (link.state === 'closing') return 'is-closing';
	return 'is-idle';
}

function bezierPoint(x1, y1, cx, x2, y2, t) {
	var u = 1 - t;
	var u2 = u * u;
	var t2 = t * t;
	return {
		x: u2 * u * x1 + 3 * u2 * t * cx + 3 * u * t2 * cx + t2 * t * x2,
		y: u2 * u * y1 + 3 * u2 * t * y1 + 3 * u * t2 * y2 + t2 * t * y2
	};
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

	var W = 1140;
	var nodeW = 276;
	var nodeH = 44;
	var gapY = 8;
	var padX = 12;
	var padY = 22;
	var leftX = padX;
	var rightX = W - padX - nodeW;
	var rowCount = Math.max(left.length, right.length);
	var H = Math.max(200, padY * 2 + rowCount * nodeH + Math.max(0, rowCount - 1) * gapY);

	var leftPos = {};
	var leftSpan = left.length * nodeH + Math.max(0, left.length - 1) * gapY;
	var leftStart = padY + Math.max(0, (H - padY * 2 - leftSpan) / 2);
	left.forEach(function(n, i) {
		var y = leftStart + i * (nodeH + gapY);
		leftPos[n.id] = { x: leftX, y: y, cy: y + nodeH / 2, node: n };
	});

	var rightPos = {};
	var rightSpan = right.length * nodeH + Math.max(0, right.length - 1) * gapY;
	var rightStart = padY + Math.max(0, (H - padY * 2 - rightSpan) / 2);
	right.forEach(function(n, i) {
		var y = rightStart + i * (nodeH + gapY);
		rightPos[n.id] = { x: rightX, y: y, cy: y + nodeH / 2, node: n };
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

	// Select top active edges for animated flow overlay & pill labels (keeps paint cost low)
	var visibleLinks = links.filter(function(lk) {
		return !!(leftPos[lk.source] && rightPos[lk.target]);
	});
	var nonDimLinks = visibleLinks.filter(function(lk) {
		return !(connectedNodes && !(lk.source === focusedId || lk.target === focusedId));
	});

	var animatedIds = {};
	nonDimLinks.filter(function(lk) { return (lk.bps || 0) >= 128; })
		.sort(function(a, b) { return (b.bps || 0) - (a.bps || 0); })
		.slice(0, MAX_ANIMATED_FLOWS)
		.forEach(function(lk) { animatedIds[lk.id] = true; });

	var labelCandidates = nonDimLinks.filter(function(lk) {
		return (lk.bps || 0) >= 1024 || lk.state === 'connecting';
	}).sort(function(a, b) {
		var ab = a.bps || 0, bb = b.bps || 0;
		if (bb !== ab) return bb - ab;
		return (b.connecting || 0) - (a.connecting || 0);
	}).slice(0, MAX_EDGE_PILLS);

	// Paint idle/dimmed links first so active colored streams sit cleanly on top
	var paintLinks = visibleLinks.slice().sort(function(a, b) {
		var ad = connectedNodes && !(a.source === focusedId || a.target === focusedId) ? 0 : 1;
		var bd = connectedNodes && !(b.source === focusedId || b.target === focusedId) ? 0 : 1;
		if (ad !== bd) return ad - bd;
		var ap = (a.bps || 0) >= 128 ? 3 : (a.state === 'connecting' ? 2 : 1);
		var bp = (b.bps || 0) >= 128 ? 3 : (b.state === 'connecting' ? 2 : 1);
		if (ap !== bp) return ap - bp;
		return (a.bps || 0) - (b.bps || 0);
	});

	var edgeGroup = svgEl('g', { 'class': 'nd-fg-edges' });
	var labelGroup = svgEl('g', { 'class': 'nd-fg-edge-labels' });

	paintLinks.forEach(function(lk) {
		var s = leftPos[lk.source];
		var t = rightPos[lk.target];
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

		if (animatedIds[lk.id] && !dimmed) {
			edgeGroup.appendChild(svgEl('path', {
				'd': d,
				'fill': 'none',
				'stroke-width': Math.max(1.6, sw * 0.52).toFixed(2),
				'class': 'nd-fg-flow ' + tone
			}));
		}
	});

	// Place rate / connecting pills with boundary clamping and collision avoidance
	var placedPills = [];
	var minPillY = padY + 12;
	var maxPillY = H - padY - 12;
	var candidateTs = [0.5, 0.36, 0.64];

	labelCandidates.forEach(function(lk) {
		var s = leftPos[lk.source];
		var t = rightPos[lk.target];
		var x1 = leftX + nodeW;
		var y1 = s.cy;
		var x2 = rightX;
		var y2 = t.cy;
		var cx = (x1 + x2) / 2;
		var tone = edgeToneClass(lk);

		var pillText = (lk.bps || 0) >= 1024
			? ((lk.direction === 'up' ? '↑ ' : '↓ ') + core.formatRate(lk.direction === 'up' ? lk.tx_bps : lk.rx_bps))
			: ('连接中 ×' + lk.connecting);
		var pw = Math.max(74, pillText.length * 7.2 + 16);

		var chosen = null;
		for (var ci = 0; ci < candidateTs.length; ci++) {
			var pt = bezierPoint(x1, y1, cx, x2, y2, candidateTs[ci]);
			var py = Math.max(minPillY, Math.min(maxPillY, pt.y));
			var px = pt.x;
			var collides = false;
			for (var pi = 0; pi < placedPills.length; pi++) {
				var p = placedPills[pi];
				if (Math.abs(p.y - py) < 23 && Math.abs(p.x - px) < (pw / 2 + p.w / 2 + 8)) {
					collides = true;
					break;
				}
			}
			if (!collides) {
				chosen = { x: px, y: py, w: pw };
				break;
			}
		}
		if (!chosen) return;
		placedPills.push(chosen);

		labelGroup.appendChild(svgEl('g', { 'class': 'nd-fg-pill ' + tone }, [
			svgEl('rect', {
				'x': (chosen.x - pw / 2).toFixed(1),
				'y': (chosen.y - 10.5).toFixed(1),
				'width': pw.toFixed(1),
				'height': '21',
				'rx': '10.5'
			}),
			svgEl('text', {
				'x': chosen.x.toFixed(1),
				'y': (chosen.y + 4).toFixed(1),
				'text-anchor': 'middle'
			}, pillText)
		]));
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
			svgEl('rect', { 'width': nodeW, 'height': nodeH, 'rx': '9', 'class': 'nd-fg-box' }),
			svgEl('rect', { 'x': nodeW - 4, 'y': '8', 'width': '4', 'height': nodeH - 16, 'rx': '2', 'class': 'nd-fg-bar ' + barTone }),
			svgEl('text', { 'x': '13', 'y': '19', 'class': 'nd-fg-title' }, trunc(n.name || n.ip, 24)),
			svgEl('text', { 'x': '13', 'y': '35', 'class': 'nd-fg-sub' }, trunc(sub, 34)),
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
			svgEl('rect', { 'width': nodeW, 'height': nodeH, 'rx': '9', 'class': 'nd-fg-box' }),
			svgEl('rect', { 'x': '0', 'y': '8', 'width': '4', 'height': nodeH - 16, 'rx': '2', 'class': 'nd-fg-bar ' + barTone }),
			svgEl('text', { 'x': '13', 'y': '19', 'class': 'nd-fg-title' }, trunc(n.label || n.ip, 26)),
			svgEl('text', { 'x': '13', 'y': '35', 'class': 'nd-fg-sub' }, trunc(sub, 34)),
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

function createConnectionsPanel(api) {
	api = api || {};
	var el = core.el;
	var pollTimer = null;
	var isActive = false;
	var isDocHidden = false;
	var inFlight = false;
	var pendingRefresh = false;
	var reqSeq = 0;
	var lastData = null;
	var deferredData = null;
	var isGraphHovering = false;
	var lastContentKey = '';
	var lastDevOrderKey = '';
	var devPillRefs = null;
	var fgWrapEl = null;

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
			if (fgWrapEl) fgWrapEl.classList.toggle('is-paused', state.paused);
			if (state.paused) {
				clearTimeout(pollTimer);
			} else {
				refresh(true);
			}
		}
	});
	var refreshBtn = el('button', {
		'type': 'button', 'class': 'nd-icon-btn',
		'onclick': function() { refresh(true); }
	}, [core.icon('refresh', 13), el('span', { 'text': '刷新' })]);

	function syncPauseBtn() {
		pauseBtn.textContent = '';
		pauseBtn.appendChild(core.icon(state.paused ? 'play' : 'pause', 12));
		pauseBtn.appendChild(el('span', { 'text': state.paused ? '继续刷新' : '暂停刷新' }));
	}
	syncPauseBtn();

	// Persistent 4-card KPI strip (zero DOM teardown on 3s ticks)
	var kpiSpecs = ['TCP 连接', 'UDP 连接', '其他 / Fake-IP', '连接池占用'];
	var kpiRefs = kpiSpecs.map(function(title) {
		var numEl = el('strong', { 'class': 'nd-conn-kpi-num', 'text': '—' });
		var subEl = el('span', { 'class': 'nd-mini-sub', 'text': '—' });
		var cardEl = el('div', { 'class': 'nd-conn-kpi' }, [
			el('span', { 'class': 'nd-mini-k', 'text': title }),
			numEl,
			subEl
		]);
		return { card: cardEl, num: numEl, sub: subEl };
	});
	var kpiStrip = el('div', { 'class': 'nd-conn-kpis' }, kpiRefs.map(function(r) { return r.card; }));

	var devPillsEl = el('div', { 'class': 'nd-conn-devs' });

	var searchInput = el('input', {
		'type': 'search',
		'class': 'nd-search-input',
		'placeholder': '搜索设备名、IP、端口或 Fake-IP…',
		'aria-label': '搜索实时连接'
	});
	searchInput.addEventListener('input', core.debounce(function() {
		state.q = searchInput.value.trim();
		syncClearBtn();
		refresh(true);
	}, 200));

	var clearFilterBtn = el('button', {
		'type': 'button',
		'class': 'nd-conn-clear-btn',
		'text': '清除筛选',
		'hidden': true,
		'onclick': function() {
			state.ip = '';
			state.proto = '';
			state.stateFilter = '';
			state.q = '';
			state.focusedId = null;
			searchInput.value = '';
			protoGroup.sync();
			stateGroup.sync();
			syncClearBtn();
			lastContentKey = '';
			refresh(true);
		}
	});

	function syncClearBtn() {
		clearFilterBtn.hidden = !(state.ip || state.proto || state.stateFilter || state.q);
	}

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
					syncClearBtn();
					refresh(true);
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

	// Persistent list table shell (keeps scrollTop/scrollLeft intact across 3s refreshes)
	var listTbodyEl = el('tbody');
	var listTableWrapEl = el('div', {
		'class': 'nd-table-wrap nd-conn-table-wrap',
		'tabindex': '0',
		'role': 'region',
		'aria-label': '实时连接明细表'
	}, [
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
			listTbodyEl
		])
	]);

	var contentEl = el('div', { 'class': 'nd-conn-content' }, [
		el('div', { 'class': 'nd-graph-empty', 'text': '正在加载实时连接数据…' })
	]);
	contentEl.addEventListener('pointerenter', function() {
		if (state.view === 'graph') isGraphHovering = true;
	});
	contentEl.addEventListener('pointerleave', function() {
		isGraphHovering = false;
		if (deferredData && isActive && state.view === 'graph') {
			var next = deferredData;
			deferredData = null;
			renderContent(next, true);
		}
	});

	var footerMetaEl = el('div', { 'class': 'nd-conn-foot-meta', 'text': '' });

	var panelEl = el('section', {
		'class': 'nd-conn-panel',
		'aria-label': '实时连接监控'
	}, [
		kpiStrip,
		el('div', { 'class': 'nd-card nd-conn-card' }, [
			el('div', { 'class': 'nd-conn-head' }, [
				el('div', { 'class': 'nd-modal-title-group' }, [
					core.icon('link', 16, 'nd-card-ico'),
					el('h3', { 'class': 'nd-conn-title', 'text': '实时连接监控' }),
					totalBadge
				]),
				el('div', { 'class': 'nd-modal-head-actions' }, [
					el('div', { 'class': 'nd-seg' }, [viewGraphBtn, viewListBtn]),
					pauseBtn,
					refreshBtn
				])
			]),
			devPillsEl,
			el('div', { 'class': 'nd-conn-filters' }, [
				protoGroup.el,
				stateGroup.el,
				el('div', { 'class': 'nd-search-box' }, [
					core.icon('search', 14, 'nd-search-ico'),
					searchInput
				]),
				clearFilterBtn
			]),
			graphToolbar,
			contentEl,
			el('div', { 'class': 'nd-conn-foot' }, [
				el('span', { 'class': 'nd-info-muted', 'text': '每 3 秒自动刷新 · 198.18.0.0/15 自动标注 Fake-IP · 点击节点聚焦或钻取明细' }),
				footerMetaEl
			])
		])
	]);

	function setView(next) {
		state.view = next;
		isGraphHovering = false;
		deferredData = null;
		lastContentKey = '';
		viewGraphBtn.classList.toggle('is-active', next === 'graph');
		viewListBtn.classList.toggle('is-active', next === 'list');
		graphToolbar.hidden = next !== 'graph';
		if (lastData) renderContent(lastData, true);
		refresh(true);
	}

	function renderSummary(data) {
		var total = data.total || 0;
		totalBadge.textContent = '共 ' + total.toLocaleString() + ' 条';
		if (typeof api.onTotalChange === 'function')
			api.onTotalChange(total);

		var pct = (data.total != null && data.max > 0) ? ((data.total / data.max) * 100) : 0;
		var values = [
			[String(data.tcp || 0), '已建立 ' + (data.tcp_established || 0) + ' · 等待关闭 ' + (data.tcp_closing || 0)],
			[String(data.udp || 0), '活跃会话 ' + (data.udp_assured || 0)],
			[String(data.other || 0), 'Fake-IP 连接 ' + (data.fake_ip_count || 0) + ' 条'],
			[(pct < 10 ? pct.toFixed(1) : Math.round(pct)) + '%', total + ' / ' + (data.max || '—')]
		];
		for (var i = 0; i < kpiRefs.length; i++) {
			kpiRefs[i].num.textContent = values[i][0];
			kpiRefs[i].sub.textContent = values[i][1];
		}

		var devs = data.devices || [];
		var orderKey = devs.map(function(d) {
			return (d.is_router ? '__router__' : (d.mac || d.ip || d.id)) + '|' + (d.name || d.ip || '');
		}).join('\n');

		if (devPillRefs && orderKey === lastDevOrderKey) {
			// Patch existing device pills in-place (zero flicker, preserves horizontal scroll)
			devPillRefs.allBtn.classList.toggle('is-active', !state.ip);
			devPillRefs.allCount.textContent = String(total);
			for (var di = 0; di < devs.length; di++) {
				var item = devs[di];
				var ref = devPillRefs.items[di];
				var active = state.ip === ref.key || (item.ip && state.ip === item.ip);
				ref.btn.classList.toggle('is-active', !!active);
				ref.countEl.textContent = item.count + ' 条';
			}
			return;
		}

		var prevScroll = devPillsEl.scrollLeft || 0;
		lastDevOrderKey = orderKey;
		devPillsEl.textContent = '';

		var allCountEl = el('strong', { 'text': String(total) });
		var allBtn = el('button', {
			'type': 'button',
			'class': 'nd-dev-pill' + (!state.ip ? ' is-active' : ''),
			'onclick': function() {
				state.ip = '';
				state.focusedId = null;
				syncClearBtn();
				refresh(true);
			}
		}, [el('span', { 'text': '全部设备' }), allCountEl]);
		devPillsEl.appendChild(allBtn);

		var itemRefs = [];
		devs.forEach(function(d) {
			var key = d.is_router ? '__router__' : (d.mac || d.ip || d.id);
			var active = state.ip === key || (d.ip && state.ip === d.ip);
			var countEl = el('strong', { 'text': d.count + ' 条' });
			var btn = el('button', {
				'type': 'button',
				'class': 'nd-dev-pill' + (active ? ' is-active' : ''),
				'onclick': function() {
					var curActive = state.ip === key || (d.ip && state.ip === d.ip);
					state.ip = curActive ? '' : key;
					state.focusedId = null;
					syncClearBtn();
					refresh(true);
				}
			}, [el('span', { 'text': d.name || d.ip }), countEl]);
			devPillsEl.appendChild(btn);
			itemRefs.push({ key: key, btn: btn, countEl: countEl });
		});

		devPillRefs = { allBtn: allBtn, allCount: allCountEl, items: itemRefs };
		devPillsEl.scrollLeft = prevScroll;
	}

	function updateListTable(items) {
		var prevTop = listTableWrapEl.scrollTop || 0;
		var prevLeft = listTableWrapEl.scrollLeft || 0;
		if (listTableWrapEl.parentNode !== contentEl) {
			contentEl.textContent = '';
			fgWrapEl = null;
			contentEl.appendChild(listTableWrapEl);
		}
		listTbodyEl.textContent = '';
		if (!items || !items.length) {
			listTbodyEl.appendChild(el('tr', { 'class': 'nd-empty-row' }, [
				el('td', { 'colspan': '6', 'text': '没有匹配的实时连接记录' })
			]));
		} else {
			items.forEach(function(it) {
				var dstNode = el('div', { 'class': 'nd-conn-dst' }, [
					el('span', { 'class': 'nd-conn-addr', 'text': it.dst + (it.dport != null ? (':' + it.dport) : ''), 'title': it.dst }),
					it.fake_ip ? el('span', { 'class': 'nd-fakeip-tag', 'text': 'Fake-IP' }) : null,
					it.offload ? el('span', { 'class': 'nd-hw-tag', 'text': 'HW' }) : null
				]);
				listTbodyEl.appendChild(el('tr', {}, [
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
		listTableWrapEl.scrollTop = prevTop;
		listTableWrapEl.scrollLeft = prevLeft;
	}

	function renderContent(data, force) {
		if (state.view === 'graph') {
			if (isGraphHovering && !force) {
				deferredData = data;
				return;
			}
			var graph = data.graph || {};
			var nextKey = 'g|' + (state.focusedId || '') + '|' + JSON.stringify(graph);
			if (!force && nextKey === lastContentKey)
				return;
			lastContentKey = nextKey;

			var svg = renderFlowGraph(graph, {
				focusedId: state.focusedId,
				onClickLeft: function(node) {
					if (state.focusedId === node.id) {
						state.ip = node.is_router ? '__router__' : (node.mac || node.ip || node.id);
						state.focusedId = null;
						syncClearBtn();
						refresh(true);
					} else {
						state.focusedId = node.id;
						renderContent(lastData, true);
					}
				},
				onClickRight: function(node) {
					state.q = node.filter_q || node.ip || '';
					searchInput.value = state.q;
					state.focusedId = null;
					syncClearBtn();
					setView('list');
				},
				onDrillEdge: function(srcNode, dstNode) {
					state.ip = srcNode.is_router ? '__router__' : (srcNode.mac || srcNode.ip || srcNode.id);
					state.q = dstNode.filter_q || dstNode.ip || '';
					searchInput.value = state.q;
					state.focusedId = null;
					syncClearBtn();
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
			fgWrapEl = el('div', { 'class': 'nd-fg-wrap' + (state.paused ? ' is-paused' : '') }, [svg, legend]);
			contentEl.textContent = '';
			contentEl.appendChild(fgWrapEl);
			footerMetaEl.textContent = '展示 ' + (graph.left ? graph.left.length : 0) + ' 台设备 → ' +
				(graph.right ? graph.right.length : 0) + ' 个目标（' + (graph.links ? graph.links.length : 0) + ' 条边）' +
				(meta.hidden_targets ? (' · 折叠其余 ' + meta.hidden_targets + ' 个目标') : '');
		} else {
			var items = data.items || [];
			var listKey = 'l|' + (data.matched || 0) + '|' + JSON.stringify(items);
			if (!force && listKey === lastContentKey && listTableWrapEl.parentNode === contentEl)
				return;
			lastContentKey = listKey;
			updateListTable(items);
			footerMetaEl.textContent = '已匹配 ' + (data.matched || 0) + ' 条连接（展示前 ' + items.length + ' 条）';
		}
	}

	function scheduleNext() {
		clearTimeout(pollTimer);
		if (!isActive || state.paused || isDocHidden) return;
		pollTimer = setTimeout(function() { refresh(false); }, 3000);
	}

	function refresh(forceUser) {
		if (!isActive || typeof api.connections !== 'function') return;
		if (inFlight) {
			if (forceUser) pendingRefresh = true;
			return;
		}
		clearTimeout(pollTimer);
		inFlight = true;
		pendingRefresh = false;
		var mySeq = ++reqSeq;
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
			if (!isActive || mySeq !== reqSeq) {
				if (isActive && pendingRefresh) refresh(true);
				return;
			}
			lastData = data || {};
			renderSummary(lastData);
			renderContent(lastData, !!forceUser);
			if (pendingRefresh) {
				refresh(true);
			} else {
				scheduleNext();
			}
		}, function() {
			inFlight = false;
			refreshBtn.classList.remove('is-spinning');
			if (isActive) {
				if (pendingRefresh) refresh(true);
				else scheduleNext();
			}
		});
	}

	function activate(opts) {
		var hasOpts = !!(opts && typeof opts === 'object' &&
			('ip' in opts || 'q' in opts || 'view' in opts || opts.reset));
		var filtersChanged = false;
		if (hasOpts) {
			var nextIp = opts.ip || '';
			var nextQ = opts.q || '';
			var nextView = opts.view || 'graph';
			if (nextIp !== state.ip || nextQ !== state.q || nextView !== state.view || opts.reset)
				filtersChanged = true;
			state.ip = nextIp;
			state.q = nextQ;
			state.view = nextView;
			if (opts.reset) {
				state.proto = '';
				state.stateFilter = '';
				protoGroup.sync();
				stateGroup.sync();
			}
			state.focusedId = null;
			searchInput.value = state.q;
		}
		state.paused = false;
		isGraphHovering = false;
		deferredData = null;
		syncPauseBtn();
		syncClearBtn();
		viewGraphBtn.classList.toggle('is-active', state.view === 'graph');
		viewListBtn.classList.toggle('is-active', state.view === 'list');
		graphToolbar.hidden = state.view !== 'graph';
		if (fgWrapEl) fgWrapEl.classList.remove('is-paused');

		isActive = true;
		reqSeq++;
		if (filtersChanged) {
			lastContentKey = '';
		} else if (lastData) {
			renderSummary(lastData);
			renderContent(lastData, false);
		}
		refresh(true);
	}

	function deactivate() {
		isActive = false;
		pendingRefresh = false;
		isGraphHovering = false;
		deferredData = null;
		reqSeq++;
		clearTimeout(pollTimer);
		refreshBtn.classList.remove('is-spinning');
	}

	function setHidden(hidden) {
		isDocHidden = !!hidden;
		if (!isActive) return;
		if (isDocHidden) {
			clearTimeout(pollTimer);
		} else if (!state.paused) {
			refresh(false);
		}
	}

	function destroy() {
		deactivate();
		if (panelEl.parentNode) panelEl.remove();
	}

	return {
		el: panelEl,
		activate: activate,
		deactivate: deactivate,
		open: activate,
		close: deactivate,
		isActive: function() { return isActive; },
		setHidden: setHidden,
		refresh: function() { refresh(true); },
		destroy: destroy
	};
}

return baseclass.extend({
	calcEdgeWidth: calcEdgeWidth,
	edgeToneClass: edgeToneClass,
	renderFlowGraph: renderFlowGraph,
	createConnectionsPanel: createConnectionsPanel,
	createConnectionsModal: createConnectionsPanel
});
