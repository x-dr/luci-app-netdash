'use strict';
'require baseclass';
'require netdash.core as core';

// Top 4th KPI card: Dual domestic (router backend) + overseas (browser direct fetch) Exit IP.

var DEFAULT_OVERSEAS_URL = 'https://ip.xxd.workers.dev/';
var OVERSEAS_TIMEOUT_MS = 6000;

function isValidDisplayIp(raw) {
	if (typeof raw !== 'string')
		return false;
	var s = raw.trim();
	if (!s || s.length > 64)
		return false;
	if (/[\s\x00-\x1f\x7f]/.test(s))
		return false;
	return s.indexOf('.') >= 0 || s.indexOf(':') >= 0;
}

function parseOverseasResponse(data) {
	if (!data || typeof data !== 'object')
		return null;
	var rawIp = data.clientIp || data.ip || (data.geo && data.geo.clientIp);
	if (!isValidDisplayIp(rawIp))
		return null;

	var ip = rawIp.trim();
	var country = String(data.country || (data.geo && data.geo.country) || '').trim();
	var region = String(data.region || (data.geo && data.geo.region) || '').trim();
	var city = String(data.city || (data.geo && data.geo.city) || '').trim();
	var colo = String(data.colo || (data.geo && data.geo.colo) || '').trim();
	var org = String(data.asOrganization || data.org || (data.geo && data.geo.asOrganization) || '').trim();
	var asn = data.asn != null ? String(data.asn).trim() : '';

	var tag = '';
	if (country && colo)
		tag = country + '·' + colo;
	else if (country && city)
		tag = country + '·' + city;
	else
		tag = country || colo || city || '';

	var locParts = [];
	[country, region, city].forEach(function(seg) {
		if (seg && locParts.indexOf(seg) < 0)
			locParts.push(seg);
	});

	var detailParts = [ip];
	if (locParts.length)
		detailParts.push(locParts.join(' / '));
	if (org)
		detailParts.push(asn ? (org + ' (AS' + asn.replace(/^AS/i, '') + ')') : org);
	else if (asn)
		detailParts.push('AS' + asn.replace(/^AS/i, ''));

	return {
		ip: ip,
		tag: tag,
		detail: detailParts.join(' · '),
		org: org,
		country: country,
		colo: colo
	};
}

function fetchOverseasIp(url, opts) {
	opts = opts || {};
	var targetUrl = (typeof url === 'string' && url.trim()) ? url.trim() : DEFAULT_OVERSEAS_URL;
	var fetchImpl = opts.fetchFn || (typeof fetch === 'function' ? fetch : null);
	if (!fetchImpl)
		return Promise.resolve({ ok: false, error: '浏览器不支持 fetch' });

	var timeoutMs = opts.timeoutMs || OVERSEAS_TIMEOUT_MS;
	var controller = typeof AbortController === 'function' ? new AbortController() : null;
	var externalSignal = opts.signal;
	var timedOut = false;
	var timer = null;

	function onExternalAbort() {
		if (controller)
			controller.abort();
	}

	if (externalSignal) {
		if (externalSignal.aborted) {
			if (controller) controller.abort();
		} else if (typeof externalSignal.addEventListener === 'function') {
			externalSignal.addEventListener('abort', onExternalAbort, { once: true });
		}
	}

	if (controller) {
		timer = setTimeout(function() {
			timedOut = true;
			controller.abort();
		}, timeoutMs);
	}

	return Promise.resolve()
		.then(function() {
			return fetchImpl(targetUrl, {
				method: 'GET',
				cache: 'no-store',
				signal: controller ? controller.signal : undefined
			});
		})
		.then(function(res) {
			if (!res || !res.ok)
				throw new Error('HTTP ' + (res ? res.status : 'error'));
			return res.json();
		})
		.then(function(json) {
			var parsed = parseOverseasResponse(json);
			if (!parsed)
				throw new Error('invalid payload');
			return {
				ok: true,
				ip: parsed.ip,
				tag: parsed.tag,
				detail: parsed.detail,
				org: parsed.org
			};
		})
		.catch(function(err) {
			if (externalSignal && externalSignal.aborted)
				return { ok: false, aborted: true, error: 'aborted' };
			return {
				ok: false,
				error: timedOut ? '查询超时' : '不可达',
				rawError: err && err.message ? err.message : ''
			};
		})
		.finally(function() {
			if (timer) clearTimeout(timer);
			if (externalSignal && typeof externalSignal.removeEventListener === 'function')
				externalSignal.removeEventListener('abort', onExternalAbort);
		});
}

function createExitIpCard(opts) {
	opts = opts || {};
	var el = core.el;

	var overseasState = {
		enabled: true,
		url: DEFAULT_OVERSEAS_URL,
		loading: false,
		loadedOnce: false,
		ip: null,
		tag: '',
		detail: '',
		error: null
	};
	var domesticRunning = false;
	var activeAbort = null;
	var currentSnapshot = null;

	var refreshBtn = el('button', {
		'type': 'button',
		'class': 'nd-icon-btn nd-exit-refresh',
		'aria-label': '刷新境内外出口 IP',
		'title': '同时刷新境内与境外出口 IP',
		'onclick': function() {
			refreshAll();
		}
	}, [
		core.icon('refresh', 13),
		el('span', { 'text': '刷新' })
	]);

	function makeRow(labelText, rowKind) {
		var ipBtn = el('button', {
			'type': 'button',
			'class': 'nd-exit-ip-btn is-muted',
			'aria-label': '复制' + labelText + '出口 IP',
			'text': '—',
			'onclick': function() {
				var fullIp = ipBtn.dataset.fullIp || '';
				if (!fullIp)
					return;
				core.copyText(fullIp).then(function(ok) {
					core.showToast(ok ? ('已复制' + labelText + ' IP：' + fullIp) : '复制失败', ok ? 'ok' : 'error');
				});
			}
		});
		var tagEl = el('span', { 'class': 'nd-exit-tag', 'text': '' });
		var rowEl = el('div', { 'class': 'nd-exit-row', 'data-kind': rowKind }, [
			el('span', { 'class': 'nd-exit-label', 'text': labelText }),
			ipBtn,
			tagEl
		]);
		return { rowEl: rowEl, ipBtn: ipBtn, tagEl: tagEl };
	}

	var domRow = makeRow('境内', 'domestic');
	var ovsRow = makeRow('境外', 'overseas');

	var cardEl = el('article', { 'class': 'nd-kpi nd-kpi-exit' }, [
		el('div', { 'class': 'nd-kpi-head' }, [
			el('div', { 'class': 'nd-kpi-title' }, [
				core.icon('globe', 15, 'nd-kpi-ico'),
				el('span', { 'text': '出口 IP' })
			]),
			refreshBtn
		]),
		el('div', { 'class': 'nd-exit-rows' }, [
			domRow.rowEl,
			ovsRow.rowEl
		])
	]);

	function syncSpinState() {
		var spinning = overseasState.loading || domesticRunning;
		refreshBtn.classList.toggle('is-spinning', spinning);
	}

	function renderDomestic(snap) {
		var pub = snap && (snap.public_ip || (snap.wan && snap.wan.public_ip));
		var wanUp = snap && snap.wan && snap.wan.up;
		domesticRunning = !!(snap && snap.public_ip_running);

		if (pub && pub.ip) {
			domRow.ipBtn.textContent = pub.ip;
			domRow.ipBtn.dataset.fullIp = pub.ip;
			domRow.ipBtn.className = 'nd-exit-ip-btn';
			var tipParts = [pub.ip];
			if (pub.detail) tipParts.push(pub.detail);
			else if (pub.location) tipParts.push(pub.location);
			if (pub.source) tipParts.push('来源：' + pub.source);
			if (pub.error) tipParts.push('最近重试失败，显示缓存');
			domRow.ipBtn.title = tipParts.join(' · ') + '（点击复制）';
			domRow.tagEl.textContent = pub.location || (pub.method === 'wan_direct' ? '公网直连' : '');
			domRow.tagEl.title = domRow.tagEl.textContent;
		} else if (domesticRunning) {
			domRow.ipBtn.textContent = '探测中…';
			domRow.ipBtn.dataset.fullIp = '';
			domRow.ipBtn.className = 'nd-exit-ip-btn is-muted';
			domRow.ipBtn.title = '正在探测境内公网 IPv4';
			domRow.tagEl.textContent = '';
		} else if (wanUp === false) {
			domRow.ipBtn.textContent = '未联网';
			domRow.ipBtn.dataset.fullIp = '';
			domRow.ipBtn.className = 'nd-exit-ip-btn is-muted';
			domRow.ipBtn.title = 'WAN 接口未连接';
			domRow.tagEl.textContent = '';
		} else {
			domRow.ipBtn.textContent = (pub && pub.error) ? '不可达' : '未获取';
			domRow.ipBtn.dataset.fullIp = '';
			domRow.ipBtn.className = 'nd-exit-ip-btn is-muted';
			domRow.ipBtn.title = (pub && pub.error) ? ('境内查询失败：' + pub.error) : '点击右上角刷新查询境内公网 IP';
			domRow.tagEl.textContent = '';
		}
		syncSpinState();
	}

	function renderOverseas() {
		if (!overseasState.enabled) {
			ovsRow.ipBtn.textContent = '已关闭';
			ovsRow.ipBtn.dataset.fullIp = '';
			ovsRow.ipBtn.className = 'nd-exit-ip-btn is-muted';
			ovsRow.ipBtn.title = '境外出口直查已在设置中关闭';
			ovsRow.tagEl.textContent = '';
			syncSpinState();
			return;
		}
		if (overseasState.loading && !overseasState.ip) {
			ovsRow.ipBtn.textContent = '探测中…';
			ovsRow.ipBtn.dataset.fullIp = '';
			ovsRow.ipBtn.className = 'nd-exit-ip-btn is-muted';
			ovsRow.ipBtn.title = '正在由浏览器直查境外出口 IP';
			ovsRow.tagEl.textContent = '';
		} else if (overseasState.ip) {
			ovsRow.ipBtn.textContent = overseasState.ip;
			ovsRow.ipBtn.dataset.fullIp = overseasState.ip;
			ovsRow.ipBtn.className = 'nd-exit-ip-btn';
			ovsRow.ipBtn.title = (overseasState.detail || overseasState.ip) + '（点击复制完整地址）';
			ovsRow.tagEl.textContent = overseasState.tag || '';
			ovsRow.tagEl.title = overseasState.detail || overseasState.tag || '';
		} else {
			ovsRow.ipBtn.textContent = overseasState.error || '不可达';
			ovsRow.ipBtn.dataset.fullIp = '';
			ovsRow.ipBtn.className = 'nd-exit-ip-btn is-muted';
			ovsRow.ipBtn.title = '境外接口不可达（' + overseasState.url + '），点击右上角刷新重试';
			ovsRow.tagEl.textContent = '';
		}
		syncSpinState();
	}

	function probeOverseas() {
		if (!overseasState.enabled) {
			renderOverseas();
			return;
		}
		if (activeAbort) {
			activeAbort.abort();
			activeAbort = null;
		}
		activeAbort = typeof AbortController === 'function' ? new AbortController() : null;
		overseasState.loading = true;
		overseasState.loadedOnce = true;
		overseasState.error = null;
		renderOverseas();

		fetchOverseasIp(overseasState.url, {
			signal: activeAbort ? activeAbort.signal : undefined,
			fetchFn: opts.fetchFn
		}).then(function(res) {
			if (res && res.aborted)
				return;
			overseasState.loading = false;
			if (res && res.ok) {
				overseasState.ip = res.ip;
				overseasState.tag = res.tag;
				overseasState.detail = res.detail;
				overseasState.error = null;
			} else {
				overseasState.ip = null;
				overseasState.tag = '';
				overseasState.detail = '';
				overseasState.error = (res && res.error) || '不可达';
			}
			renderOverseas();
		});
	}

	function refreshAll() {
		probeOverseas();
		if (typeof opts.onRefreshDomestic === 'function') {
			domesticRunning = true;
			syncSpinState();
			opts.onRefreshDomestic();
		}
	}

	function update(snap) {
		currentSnapshot = snap;
		var settings = (snap && snap.settings) || {};
		var nextEnabled = settings.overseas_ip_enabled !== false;
		var nextUrl = (typeof settings.overseas_ip_url === 'string' && settings.overseas_ip_url.trim())
			? settings.overseas_ip_url.trim()
			: DEFAULT_OVERSEAS_URL;

		var urlChanged = nextUrl !== overseasState.url;
		var turnedOn = nextEnabled && !overseasState.enabled;
		overseasState.enabled = nextEnabled;
		overseasState.url = nextUrl;

		renderDomestic(snap);

		if (nextEnabled && (!overseasState.loadedOnce || urlChanged || turnedOn))
			probeOverseas();
		else
			renderOverseas();
	}

	function destroy() {
		if (activeAbort) {
			activeAbort.abort();
			activeAbort = null;
		}
	}

	return {
		el: cardEl,
		update: update,
		refreshAll: refreshAll,
		destroy: destroy
	};
}

return baseclass.extend({
	DEFAULT_OVERSEAS_URL: DEFAULT_OVERSEAS_URL,
	isValidDisplayIp: isValidDisplayIp,
	parseOverseasResponse: parseOverseasResponse,
	fetchOverseasIp: fetchOverseasIp,
	createExitIpCard: createExitIpCard
});
