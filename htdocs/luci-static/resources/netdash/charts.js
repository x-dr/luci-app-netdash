'use strict';
'require baseclass';
'require netdash.core as core';

// Zero-dependency SVG traffic charts (15m realtime smooth curves, 24h today, 7d daily, and sparklines).

function niceMax(rawMax, minFloor) {
	var floor = minFloor == null ? 1000 : minFloor;
	var v = Math.max(Number(rawMax) || 0, floor);
	var exp = Math.floor(Math.log10(v));
	var pow = Math.pow(10, exp);
	var norm = v / pow;
	var step;
	if (norm <= 1) step = 1;
	else if (norm <= 1.2) step = 1.2;
	else if (norm <= 2) step = 2;
	else if (norm <= 3) step = 3;
	else if (norm <= 4) step = 4;
	else if (norm <= 6) step = 6;
	else if (norm <= 8) step = 8;
	else step = 10;
	return step * pow;
}

function buildSmoothPath(points, yTop, yBottom) {
	if (!points || !points.length)
		return '';
	if (points.length === 1)
		return 'M ' + points[0].x.toFixed(1) + ' ' + points[0].y.toFixed(1);

	var clampY = function(y) {
		return Math.max(yTop, Math.min(yBottom, y));
	};

	var d = 'M ' + points[0].x.toFixed(1) + ' ' + points[0].y.toFixed(1);
	for (var i = 0; i < points.length - 1; i++) {
		var p0 = points[i > 0 ? i - 1 : i];
		var p1 = points[i];
		var p2 = points[i + 1];
		var p3 = points[i + 2 < points.length ? i + 2 : i + 1];

		var dx = p2.x - p1.x;
		var cp1x = p1.x + dx / 3;
		var cp2x = p2.x - dx / 3;
		var cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
		var cp2y = clampY(p2.y - (p3.y - p1.y) / 6);

		d += ' C ' + cp1x.toFixed(1) + ' ' + cp1y.toFixed(1) + ', ' +
			cp2x.toFixed(1) + ' ' + cp2y.toFixed(1) + ', ' +
			p2.x.toFixed(1) + ' ' + p2.y.toFixed(1);
	}
	return d;
}

function buildAreaPath(linePath, points, baselineY) {
	if (!linePath || !points || points.length < 2)
		return '';
	var first = points[0];
	var last = points[points.length - 1];
	return linePath +
		' L ' + last.x.toFixed(1) + ' ' + baselineY.toFixed(1) +
		' L ' + first.x.toFixed(1) + ' ' + baselineY.toFixed(1) + ' Z';
}

function renderSparkline(history, dirIndex, strokeClass) {
	var w = 56, h = 18, pad = 2;
	var vals = [];
	if (Array.isArray(history)) {
		for (var i = 0; i < history.length; i++) {
			var pt = history[i];
			var v = Array.isArray(pt) ? Number(pt[dirIndex] || 0) : 0;
			vals.push(Number.isFinite(v) && v > 0 ? v : 0);
		}
	}
	while (vals.length < 2)
		vals.unshift(0);

	var maxV = 0;
	for (var j = 0; j < vals.length; j++) {
		if (vals[j] > maxV) maxV = vals[j];
	}
	var scaleMax = maxV > 0 ? maxV * 1.15 : 1;
	var stepX = (w - pad * 2) / Math.max(1, vals.length - 1);
	var pts = vals.map(function(v, idx) {
		var x = pad + idx * stepX;
		var y = (h - pad) - (v / scaleMax) * (h - pad * 2);
		return { x: x, y: y };
	});

	var pathD = buildSmoothPath(pts, pad, h - pad);
	return core.svgEl('svg', {
		'class': 'nd-spark ' + (strokeClass || ''),
		'width': w,
		'height': h,
		'viewBox': '0 0 ' + w + ' ' + h,
		'aria-hidden': 'true'
	}, [
		core.svgEl('path', {
			'd': pathD,
			'fill': 'none',
			'stroke': 'currentColor',
			'stroke-width': '1.6',
			'stroke-linecap': 'round',
			'stroke-linejoin': 'round'
		})
	]);
}

function createTrafficChart() {
	var el = core.el;
	var svgEl = core.svgEl;
	var mode = '15m'; // '15m' | 'today' | '7d'
	var latestState = { history: [], traffic_stats: null };
	var uid = 'nd-ch-' + Math.random().toString(36).slice(2, 8);
	var measuredWidth = 640;
	var isHovering = false;
	var pendingRender = false;

	var tabBtns = {};
	var tabsEl = el('div', { 'class': 'nd-seg', 'role': 'tablist', 'aria-label': '流量趋势时间范围' }, [
		['15m', '15 分钟'],
		['today', '今日'],
		['7d', '7 天']
	].map(function(pair) {
		var key = pair[0];
		var btn = el('button', {
			'type': 'button',
			'role': 'tab',
			'class': 'nd-seg-btn' + (key === mode ? ' is-active' : ''),
			'aria-selected': key === mode ? 'true' : 'false',
			'text': pair[1],
			'onclick': function() {
				if (mode === key) return;
				mode = key;
				Object.keys(tabBtns).forEach(function(k) {
					var active = k === mode;
					tabBtns[k].classList.toggle('is-active', active);
					tabBtns[k].setAttribute('aria-selected', active ? 'true' : 'false');
				});
				render();
			}
		});
		tabBtns[key] = btn;
		return btn;
	}));

	var stageEl = el('div', { 'class': 'nd-chart-stage' });
	var tipEl = el('div', { 'class': 'nd-chart-tip', 'aria-hidden': 'true' });

	var cardEl = el('section', { 'class': 'nd-card nd-chart-card' }, [
		el('div', { 'class': 'nd-card-head' }, [
			el('div', { 'class': 'nd-card-title' }, [
				core.icon('chart', 16, 'nd-card-ico'),
				el('h3', { 'text': '实时流量' })
			]),
			el('div', { 'class': 'nd-chart-controls' }, [
				el('div', { 'class': 'nd-chart-legend' }, [
					el('span', { 'class': 'nd-legend-item is-down' }, [
						el('i', { 'class': 'nd-legend-line' }),
						el('span', { 'text': '下载' })
					]),
					el('span', { 'class': 'nd-legend-item is-up' }, [
						el('i', { 'class': 'nd-legend-line' }),
						el('span', { 'text': '上传' })
					])
				]),
				tabsEl
			])
		]),
		el('div', { 'class': 'nd-chart-body' }, [
			stageEl,
			tipEl
		])
	]);

	function hideTip() {
		tipEl.classList.remove('is-visible');
	}

	function showTip(xPct, title, rxText, txText) {
		tipEl.textContent = '';
		tipEl.appendChild(el('div', { 'class': 'nd-chart-tip-title', 'text': title }));
		tipEl.appendChild(el('div', { 'class': 'nd-chart-tip-row is-down' }, [
			el('span', { 'text': '下载' }),
			el('strong', { 'text': rxText })
		]));
		tipEl.appendChild(el('div', { 'class': 'nd-chart-tip-row is-up' }, [
			el('span', { 'text': '上传' }),
			el('strong', { 'text': txText })
		]));
		var clamped = Math.max(14, Math.min(86, xPct));
		tipEl.style.left = clamped + '%';
		tipEl.classList.add('is-visible');
	}

	function renderRealtime(samples) {
		var W = Math.max(300, Math.round(measuredWidth || 640));
		var H = 228;
		var padL = 62, padR = 14, padT = 14, padB = 26;
		var plotW = W - padL - padR;
		var plotH = H - padT - padB;
		var baseY = padT + plotH;

		var valid = (samples || []).filter(function(s) {
			return s && Number.isFinite(s.time);
		});

		var maxBps = 0;
		valid.forEach(function(s) {
			var r = (s.rx || 0) * 8;
			var t = (s.tx || 0) * 8;
			if (r > maxBps) maxBps = r;
			if (t > maxBps) maxBps = t;
		});
		var yMaxBps = niceMax(maxBps, 400000); // min 400 Kbps ceiling
		var yMaxBytes = yMaxBps / 8;

		var defs = svgEl('defs', {}, [
			svgEl('linearGradient', { 'id': uid + '-down', 'x1': '0', 'y1': '0', 'x2': '0', 'y2': '1' }, [
				svgEl('stop', { 'offset': '0%', 'stop-color': 'var(--nd-down)', 'stop-opacity': '0.26' }),
				svgEl('stop', { 'offset': '100%', 'stop-color': 'var(--nd-down)', 'stop-opacity': '0.01' })
			]),
			svgEl('linearGradient', { 'id': uid + '-up', 'x1': '0', 'y1': '0', 'x2': '0', 'y2': '1' }, [
				svgEl('stop', { 'offset': '0%', 'stop-color': 'var(--nd-up)', 'stop-opacity': '0.20' }),
				svgEl('stop', { 'offset': '100%', 'stop-color': 'var(--nd-up)', 'stop-opacity': '0.01' })
			])
		]);

		var gridChildren = [];
		var ticks = 4;
		for (var g = 0; g <= ticks; g++) {
			var frac = g / ticks;
			var gy = baseY - frac * plotH;
			var labelVal = yMaxBytes * frac;
			gridChildren.push(svgEl('line', {
				'x1': padL, 'x2': W - padR, 'y1': gy.toFixed(1), 'y2': gy.toFixed(1),
				'class': 'nd-grid-line'
			}));
			gridChildren.push(svgEl('text', {
				'x': padL - 8, 'y': (gy + 3.5).toFixed(1),
				'text-anchor': 'end',
				'class': 'nd-axis-text'
			}, frac === 0 ? '0 ' + (core.rateParts(yMaxBytes).unit || 'bps') : core.formatRate(labelVal)));
		}

		var rxPts = [];
		var txPts = [];
		var xLabels = [];

		if (valid.length >= 2) {
			var tMin = valid[0].time;
			var tMax = valid[valid.length - 1].time;
			var tSpan = Math.max(1, tMax - tMin);
			valid.forEach(function(s) {
				var x = padL + ((s.time - tMin) / tSpan) * plotW;
				var ry = baseY - Math.min(1, Math.max(0, (s.rx || 0) / yMaxBytes)) * plotH;
				var ty = baseY - Math.min(1, Math.max(0, (s.tx || 0) / yMaxBytes)) * plotH;
				rxPts.push({ x: x, y: ry, sample: s });
				txPts.push({ x: x, y: ty, sample: s });
			});

			var labelCount = Math.min(6, valid.length);
			for (var li = 0; li < labelCount; li++) {
				var fracL = labelCount === 1 ? 0 : li / (labelCount - 1);
				var lx = padL + fracL * plotW;
				var lt = tMin + fracL * tSpan;
				xLabels.push(svgEl('text', {
					'x': lx.toFixed(1), 'y': H - 6,
					'text-anchor': li === 0 ? 'start' : (li === labelCount - 1 ? 'end' : 'middle'),
					'class': 'nd-axis-text'
				}, core.formatClock(lt)));
			}
		} else {
			xLabels.push(svgEl('text', {
				'x': (padL + plotW / 2).toFixed(1), 'y': (padT + plotH / 2).toFixed(1),
				'text-anchor': 'middle',
				'class': 'nd-axis-empty'
			}, '正在采集实时速率数据…'));
		}

		var rxLine = buildSmoothPath(rxPts, padT, baseY);
		var txLine = buildSmoothPath(txPts, padT, baseY);
		var rxArea = buildAreaPath(rxLine, rxPts, baseY);
		var txArea = buildAreaPath(txLine, txPts, baseY);

		var hoverLine = svgEl('line', {
			'x1': padL, 'x2': padL, 'y1': padT, 'y2': baseY,
			'class': 'nd-hover-line'
		});
		var hoverDotRx = svgEl('circle', { 'r': '4', 'class': 'nd-hover-dot is-down' });
		var hoverDotTx = svgEl('circle', { 'r': '4', 'class': 'nd-hover-dot is-up' });

		var svg = svgEl('svg', {
			'class': 'nd-chart-svg',
			'viewBox': '0 0 ' + W + ' ' + H,
			'width': W,
			'height': H,
			'role': 'img',
			'aria-label': '近 15 分钟实时下载与上传速率曲线'
		}, [
			defs,
			svgEl('g', {}, gridChildren),
			svgEl('g', {}, xLabels),
			rxArea ? svgEl('path', { 'd': rxArea, 'fill': 'url(#' + uid + '-down)' }) : null,
			txArea ? svgEl('path', { 'd': txArea, 'fill': 'url(#' + uid + '-up)' }) : null,
			txLine ? svgEl('path', { 'd': txLine, 'fill': 'none', 'class': 'nd-series-line is-up' }) : null,
			rxLine ? svgEl('path', { 'd': rxLine, 'fill': 'none', 'class': 'nd-series-line is-down' }) : null,
			hoverLine,
			hoverDotTx,
			hoverDotRx
		]);

		if (rxPts.length >= 2) {
			var hit = svgEl('rect', {
				'x': padL, 'y': padT, 'width': plotW, 'height': plotH,
				'fill': 'transparent',
				'class': 'nd-chart-hit'
			});
			hit.addEventListener('pointermove', function(ev) {
				isHovering = true;
				var rect = svg.getBoundingClientRect();
				if (!rect.width) return;
				var svgX = ((ev.clientX - rect.left) / rect.width) * W;
				var bestIdx = 0;
				var bestDist = Infinity;
				for (var k = 0; k < rxPts.length; k++) {
					var dist = Math.abs(rxPts[k].x - svgX);
					if (dist < bestDist) {
						bestDist = dist;
						bestIdx = k;
					}
				}
				var pRx = rxPts[bestIdx];
				var pTx = txPts[bestIdx];
				hoverLine.setAttribute('x1', pRx.x.toFixed(1));
				hoverLine.setAttribute('x2', pRx.x.toFixed(1));
				hoverLine.classList.add('is-visible');
				hoverDotRx.setAttribute('cx', pRx.x.toFixed(1));
				hoverDotRx.setAttribute('cy', pRx.y.toFixed(1));
				hoverDotRx.classList.add('is-visible');
				hoverDotTx.setAttribute('cx', pTx.x.toFixed(1));
				hoverDotTx.setAttribute('cy', pTx.y.toFixed(1));
				hoverDotTx.classList.add('is-visible');
				showTip(
					(pRx.x / W) * 100,
					core.formatClock(pRx.sample.time),
					core.formatRate(pRx.sample.rx),
					core.formatRate(pRx.sample.tx)
				);
			});
			hit.addEventListener('pointerleave', function() {
				isHovering = false;
				hoverLine.classList.remove('is-visible');
				hoverDotRx.classList.remove('is-visible');
				hoverDotTx.classList.remove('is-visible');
				hideTip();
				if (pendingRender) {
					pendingRender = false;
					render();
				}
			});
			svg.appendChild(hit);
		}

		stageEl.textContent = '';
		stageEl.appendChild(svg);
	}

	function renderBars(buckets, labels, highlightIndex, ariaLabel) {
		var W = Math.max(300, Math.round(measuredWidth || 640));
		var H = 228;
		var padL = 62, padR = 14, padT = 14, padB = 26;
		var plotW = W - padL - padR;
		var plotH = H - padT - padB;
		var baseY = padT + plotH;

		var maxVal = 0;
		buckets.forEach(function(b) {
			var r = Number(b[0] || 0);
			var t = Number(b[1] || 0);
			if (r > maxVal) maxVal = r;
			if (t > maxVal) maxVal = t;
		});
		var yMax = niceMax(maxVal, 1048576); // min 1 MB

		var gridChildren = [];
		for (var g = 0; g <= 4; g++) {
			var frac = g / 4;
			var gy = baseY - frac * plotH;
			gridChildren.push(svgEl('line', {
				'x1': padL, 'x2': W - padR, 'y1': gy.toFixed(1), 'y2': gy.toFixed(1),
				'class': 'nd-grid-line'
			}));
			gridChildren.push(svgEl('text', {
				'x': padL - 8, 'y': (gy + 3.5).toFixed(1),
				'text-anchor': 'end',
				'class': 'nd-axis-text'
			}, g === 0 ? '0' : core.formatBytes(yMax * frac)));
		}

		var count = buckets.length || 1;
		var slotW = plotW / count;
		var barW = Math.max(3, Math.min(16, slotW * 0.34));
		var gap = Math.max(1.5, Math.min(4, slotW * 0.08));
		var barNodes = [];
		var xLabels = [];

		for (var i = 0; i < count; i++) {
			var rx = Number(buckets[i][0] || 0);
			var tx = Number(buckets[i][1] || 0);
			var cx = padL + (i + 0.5) * slotW;
			var rxH = rx > 0 ? Math.max(2, (rx / yMax) * plotH) : 0;
			var txH = tx > 0 ? Math.max(2, (tx / yMax) * plotH) : 0;
			var isCur = i === highlightIndex;

			var grp = svgEl('g', { 'class': 'nd-bar-group' + (isCur ? ' is-current' : '') }, [
				svgEl('rect', {
					'x': (cx - slotW / 2).toFixed(1),
					'y': padT,
					'width': slotW.toFixed(1),
					'height': plotH,
					'class': 'nd-bar-hit'
				}),
				rxH > 0 ? svgEl('rect', {
					'x': (cx - barW - gap / 2).toFixed(1),
					'y': (baseY - rxH).toFixed(1),
					'width': barW.toFixed(1),
					'height': rxH.toFixed(1),
					'rx': '2.5',
					'class': 'nd-bar is-down'
				}) : null,
				txH > 0 ? svgEl('rect', {
					'x': (cx + gap / 2).toFixed(1),
					'y': (baseY - txH).toFixed(1),
					'width': barW.toFixed(1),
					'height': txH.toFixed(1),
					'rx': '2.5',
					'class': 'nd-bar is-up'
				}) : null
			]);

			(function(idx, xCenter, rxBytes, txBytes) {
				grp.addEventListener('pointerenter', function() {
					showTip(
						(xCenter / W) * 100,
						labels[idx].full || labels[idx].short,
						core.formatBytes(rxBytes),
						core.formatBytes(txBytes)
					);
				});
				grp.addEventListener('pointerleave', hideTip);
			})(i, cx, rx, tx);

			barNodes.push(grp);

			var showTick = count <= 8 || (i % 4 === 0) || (i === count - 1);
			if (showTick) {
				xLabels.push(svgEl('text', {
					'x': cx.toFixed(1),
					'y': H - 6,
					'text-anchor': 'middle',
					'class': 'nd-axis-text' + (isCur ? ' is-current' : '')
				}, labels[i].short));
			}
		}

		var svg = svgEl('svg', {
			'class': 'nd-chart-svg',
			'viewBox': '0 0 ' + W + ' ' + H,
			'width': W,
			'height': H,
			'role': 'img',
			'aria-label': ariaLabel
		}, [
			svgEl('g', {}, gridChildren),
			svgEl('g', {}, xLabels),
			svgEl('g', {}, barNodes)
		]);

		stageEl.textContent = '';
		stageEl.appendChild(svg);
	}

	function render() {
		hideTip();
		var stats = latestState.traffic_stats || {};
		if (mode === '15m') {
			renderRealtime(latestState.history);
		} else if (mode === 'today') {
			var hourly = Array.isArray(stats.hourly) && stats.hourly.length === 24
				? stats.hourly
				: Array.from({ length: 24 }, function() { return [0, 0]; });
			var hLabels = hourly.map(function(_, idx) {
				var hh = String(idx).padStart(2, '0');
				return { short: hh + ':00', full: '今日 ' + hh + ':00 – ' + hh + ':59' };
			});
			renderBars(hourly, hLabels, stats.current_hour, '今日 24 小时每小时流量分布');
		} else {
			var dates = Array.isArray(stats.dates) ? stats.dates : [];
			var daily = Array.isArray(stats.daily) ? stats.daily : [];
			var dLabels = dates.map(function(d, idx) {
				return {
					short: idx === dates.length - 1 ? '今天' : core.formatShortDate(d),
					full: d
				};
			});
			if (!daily.length) {
				daily = [[0, 0]];
				dLabels = [{ short: '今天', full: '今天' }];
			}
			renderBars(daily, dLabels, daily.length - 1, '近 7 天每日流量统计');
		}
	}

	var ro = null;
	if (typeof ResizeObserver === 'function') {
		ro = new ResizeObserver(function(entries) {
			for (var i = 0; i < entries.length; i++) {
				var cw = Math.round(entries[i].contentRect.width);
				if (cw > 120 && Math.abs(cw - measuredWidth) >= 8) {
					measuredWidth = cw;
					render();
				}
			}
		});
		ro.observe(stageEl);
	}

	function update(historySamples, trafficStats) {
		if (stageEl.clientWidth > 120)
			measuredWidth = stageEl.clientWidth;
		latestState.history = historySamples || [];
		latestState.traffic_stats = trafficStats || null;
		if (isHovering && mode === '15m') {
			pendingRender = true;
			return;
		}
		render();
	}

	function destroy() {
		if (ro) {
			ro.disconnect();
			ro = null;
		}
	}

	return {
		el: cardEl,
		update: update,
		destroy: destroy
	};
}

return baseclass.extend({
	niceMax: niceMax,
	buildSmoothPath: buildSmoothPath,
	buildAreaPath: buildAreaPath,
	renderSparkline: renderSparkline,
	createTrafficChart: createTrafficChart
});
