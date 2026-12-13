'use strict';
'require baseclass';

// NetDash core formatting, network classification, DOM/SVG builders, icons, and clipboard utilities.

var SVG_NS = 'http://www.w3.org/2000/svg';

function isPublicIpv4(ip) {
	if (typeof ip !== 'string' || !/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip.trim()))
		return false;
	var parts = ip.trim().split('.');
	var nums = [];
	for (var i = 0; i < 4; i++) {
		if (parts[i].length > 1 && parts[i][0] === '0')
			return false;
		var v = Number(parts[i]);
		if (!Number.isInteger(v) || v < 0 || v > 255)
			return false;
		nums.push(v);
	}
	var a = nums[0], b = nums[1], c = nums[2];
	if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
	if (a === 100 && b >= 64 && b <= 127) return false;
	if (a === 169 && b === 254) return false;
	if (a === 172 && b >= 16 && b <= 31) return false;
	if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
	if (a === 192 && b === 168) return false;
	if (a === 198 && (b === 18 || b === 19)) return false;
	if (a === 198 && b === 51 && c === 100) return false;
	if (a === 203 && b === 0 && c === 113) return false;
	return true;
}

function rateParts(bytesPerSec) {
	if (bytesPerSec == null || !Number.isFinite(bytesPerSec) || bytesPerSec < 0)
		return { num: '—', unit: '' };
	var bits = bytesPerSec * 8;
	if (bits >= 1e9)
		return { num: (bits / 1e9).toFixed(2), unit: 'Gbps' };
	if (bits >= 1e6)
		return { num: (bits / 1e6).toFixed(1), unit: 'Mbps' };
	if (bits >= 1e3)
		return { num: (bits / 1e3).toFixed(0), unit: 'Kbps' };
	return { num: bits.toFixed(0), unit: 'bps' };
}

function formatRate(bytesPerSec) {
	var p = rateParts(bytesPerSec);
	return p.unit ? (p.num + ' ' + p.unit) : p.num;
}

function formatBytes(v) {
	if (v == null || !Number.isFinite(v) || v < 0)
		return '—';
	if (v >= 1099511627776)
		return (v / 1099511627776).toFixed(2) + ' TB';
	if (v >= 1073741824)
		return (v / 1073741824).toFixed(1) + ' GB';
	if (v >= 1048576)
		return (v / 1048576).toFixed(1) + ' MB';
	if (v >= 1024)
		return (v / 1024).toFixed(0) + ' KB';
	return Math.round(v) + ' B';
}

function formatDuration(sec) {
	if (sec == null || !Number.isFinite(sec) || sec < 0)
		return '—';
	var s = Math.floor(sec);
	var days = Math.floor(s / 86400);
	var hours = Math.floor((s % 86400) / 3600);
	var mins = Math.floor((s % 3600) / 60);
	if (days > 0)
		return days + ' 天 ' + hours + ' 小时';
	if (hours > 0)
		return hours + ' 小时 ' + mins + ' 分钟';
	if (mins > 0)
		return mins + ' 分钟';
	return '< 1 分钟';
}

function formatRelativeTime(ts, nowSec) {
	if (ts == null || !Number.isFinite(ts))
		return '—';
	var now = nowSec != null ? nowSec : Math.floor(Date.now() / 1000);
	var diff = Math.max(0, Math.floor(now - ts));
	if (diff < 60) return '刚刚';
	if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
	if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
	return Math.floor(diff / 86400) + ' 天前';
}

function formatClock(ts) {
	if (ts == null || !Number.isFinite(ts))
		return '';
	var d = new Date(ts * 1000);
	var hh = String(d.getHours()).padStart(2, '0');
	var mm = String(d.getMinutes()).padStart(2, '0');
	return hh + ':' + mm;
}

function formatShortDate(dateStr) {
	if (typeof dateStr !== 'string')
		return '';
	var m = dateStr.match(/^\d{4}-(\d{2})-(\d{2})$/);
	return m ? (m[1] + '-' + m[2]) : dateStr;
}

function formatSpeed(mbps) {
	if (mbps == null || !Number.isFinite(mbps) || mbps <= 0)
		return '未连接';
	if (mbps >= 1000) {
		var g = mbps / 1000;
		return (Number.isInteger(g) ? String(g) : g.toFixed(1)) + 'G';
	}
	return mbps + 'M';
}

function protoLabel(proto, bypass) {
	if (bypass)
		return '旁路由';
	var p = String(proto || '').toLowerCase();
	if (p === 'pppoe') return 'PPPoE 拨号';
	if (p === 'dhcp') return 'DHCP 自动';
	if (p === 'static') return '静态 IP';
	if (p === 'dhcpv6') return 'DHCPv6';
	if (p === 'wwan' || p === 'qmi' || p === 'mbim' || p === 'ncm' || p === 'lte') return '蜂窝网络';
	return p ? p.toUpperCase() : '未配置';
}

function uplinkMeta(wan) {
	var w = wan || {};
	var role = w.role === 'lan' ? 'lan' : 'wan';
	var bypass = role === 'lan' && !!w.bypass;
	var name = role === 'lan' ? 'LAN' : 'WAN';
	var up = !!w.up;
	return {
		role: role,
		bypass: bypass,
		up: up,
		name: name,
		status: up
			? (bypass ? '旁路由 · 已联网' : (role === 'lan' ? 'LAN 已连接' : '网络正常'))
			: (role === 'lan' ? 'LAN 未连接' : 'WAN 未连接'),
		rxNote: name + ' 实际接收速率',
		txNote: name + ' 实际发送速率',
		ipLabel: name + ' IPv4',
		protoText: protoLabel(w.proto, bypass)
	};
}

function summarizeWans(wans, fallbackWan) {
	var list = Array.isArray(wans) && wans.length
		? wans
		: (fallbackWan ? [fallbackWan] : []);
	var online = 0;
	var offlineNames = [];
	var primary = null;
	for (var i = 0; i < list.length; i++) {
		var w = list[i];
		if (!w) continue;
		if (w.up) {
			online++;
			if (!primary) primary = w;
		} else {
			offlineNames.push(w.label || w.name || 'WAN');
		}
	}
	if (!primary && list.length)
		primary = list[0];
	var total = list.length;
	var state = 'down';
	if (online > 0)
		state = (total > 1 && online < total) ? 'partial' : 'ok';
	return {
		list: list,
		total: total,
		online: online,
		offlineNames: offlineNames,
		state: state,
		primary: primary
	};
}

function pickActiveWan(wans, selectedName, fallbackWan) {
	var list = Array.isArray(wans) && wans.length
		? wans
		: (fallbackWan ? [fallbackWan] : []);
	if (!list.length)
		return fallbackWan || null;
	if (selectedName) {
		for (var i = 0; i < list.length; i++) {
			if (list[i] && list[i].name === selectedName)
				return list[i];
		}
	}
	for (var j = 0; j < list.length; j++) {
		if (list[j] && list[j].up)
			return list[j];
	}
	return list[0];
}

function normalizeSample(pt) {
	if (Array.isArray(pt) && pt.length >= 3) {
		var t = Number(pt[0]);
		var rx = pt[1] == null ? null : Number(pt[1]);
		var tx = pt[2] == null ? null : Number(pt[2]);
		if (!Number.isFinite(t)) return null;
		return {
			time: t,
			rx: Number.isFinite(rx) ? rx : null,
			tx: Number.isFinite(tx) ? tx : null
		};
	}
	if (pt && typeof pt === 'object' && Number.isFinite(Number(pt.time))) {
		return {
			time: Number(pt.time),
			rx: pt.rx == null || !Number.isFinite(Number(pt.rx)) ? null : Number(pt.rx),
			tx: pt.tx == null || !Number.isFinite(Number(pt.tx)) ? null : Number(pt.tx)
		};
	}
	return null;
}

function mergeHistory(existing, incoming, now, maxAge) {
	var age = maxAge == null ? 900 : maxAge;
	var cutoff = now - age;
	var byTime = Object.create(null);

	(existing || []).forEach(function(item) {
		var s = normalizeSample(item);
		if (s && s.time >= cutoff && s.time <= now + 10)
			byTime[s.time] = s;
	});
	(incoming || []).forEach(function(item) {
		var s = normalizeSample(item);
		if (s && s.time >= cutoff && s.time <= now + 10)
			byTime[s.time] = s;
	});

	return Object.keys(byTime)
		.map(Number)
		.sort(function(a, b) { return a - b; })
		.map(function(k) { return byTime[k]; });
}

function calcDeltaRate(nowVal, prevVal, dtSec, maxWindow) {
	var limit = maxWindow == null ? 35 : maxWindow;
	if (!Number.isFinite(nowVal) || !Number.isFinite(prevVal) || dtSec <= 0 || dtSec > limit || nowVal < prevVal)
		return null;
	return (nowVal - prevVal) / dtSec;
}

function calcCpu(nowTicks, prevTicks) {
	if (!Array.isArray(nowTicks) || !Array.isArray(prevTicks) || nowTicks.length < 4 || prevTicks.length < 4)
		return null;
	var len = Math.min(nowTicks.length, prevTicks.length, 8);
	var diffs = [];
	var total = 0;
	for (var i = 0; i < len; i++) {
		var d = nowTicks[i] - prevTicks[i];
		if (d < 0) return null;
		diffs.push(d);
		total += d;
	}
	if (total <= 0) return null;
	var idle = diffs[3] + (diffs[4] || 0);
	var pct = 100 * (1 - idle / total);
	return Math.round(Math.max(0, Math.min(100, pct)) * 10) / 10;
}

function signalMeta(dbm) {
	if (dbm == null || !Number.isFinite(dbm))
		return { bars: 0, tone: 'muted', label: '' };
	if (dbm >= -55) return { bars: 4, tone: 'ok', label: dbm + ' dBm' };
	if (dbm >= -67) return { bars: 3, tone: 'ok', label: dbm + ' dBm' };
	if (dbm >= -78) return { bars: 2, tone: 'warn', label: dbm + ' dBm' };
	return { bars: 1, tone: 'danger', label: dbm + ' dBm' };
}

function debounce(fn, delay) {
	var timer = null;
	return function() {
		var ctx = this;
		var args = arguments;
		clearTimeout(timer);
		timer = setTimeout(function() {
			fn.apply(ctx, args);
		}, delay);
	};
}

function el(tag, attrs, children) {
	var node = document.createElement(tag);
	if (attrs) {
		Object.keys(attrs).forEach(function(k) {
			var v = attrs[k];
			if (k === 'checked') {
				node.checked = !!v;
				if (v) node.setAttribute('checked', '');
				return;
			}
			if (k === 'selected') {
				node.selected = !!v;
				if (v) node.setAttribute('selected', '');
				return;
			}
			if (v == null || v === false)
				return;
			if (k === 'class') node.className = String(v);
			else if (k === 'text') node.textContent = String(v);
			else if (k === 'value') {
				node.value = String(v);
				node.setAttribute('value', String(v));
			} else if (k === 'style' && typeof v === 'object') {
				Object.keys(v).forEach(function(sk) { node.style[sk] = v[sk]; });
			} else if (k.slice(0, 2) === 'on' && typeof v === 'function') {
				node.addEventListener(k.slice(2), v);
			} else if (v === true) {
				node.setAttribute(k, '');
			} else {
				node.setAttribute(k, String(v));
			}
		});
	}
	appendChildren(node, children);
	return node;
}

function svgEl(tag, attrs, children) {
	var node = document.createElementNS(SVG_NS, tag);
	if (attrs) {
		Object.keys(attrs).forEach(function(k) {
			var v = attrs[k];
			if (v != null && v !== false)
				node.setAttribute(k, String(v));
		});
	}
	appendChildren(node, children);
	return node;
}

function appendChildren(parent, children) {
	if (children == null || children === false)
		return;
	if (Array.isArray(children)) {
		for (var i = 0; i < children.length; i++)
			appendChildren(parent, children[i]);
		return;
	}
	if (typeof children === 'string' || typeof children === 'number')
		parent.appendChild(document.createTextNode(String(children)));
	else if (children && children.nodeType)
		parent.appendChild(children);
}

var ICON_PATHS = {
	download: ['M12 4v12', 'M7 11l5 5 5-5', 'M5 20h14'],
	upload: ['M12 20V8', 'M7 13l5-5 5 5', 'M5 4h14'],
	link: ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
	globe: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'M2 12h20', 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'],
	refresh: ['M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16', 'M16 16h5v5'],
	chart: ['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M22 20v-4'],
	devices: ['M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z', 'M8 21h8', 'M12 17v4'],
	server: ['M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5z', 'M4 15a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4z', 'M8 7h.01', 'M8 17h.01'],
	phone: ['M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M12 17h.01'],
	laptop: ['M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9H4V6z', 'M2 18h20'],
	tv: ['M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z', 'M8 21h8'],
	wifi: ['M5 12.55a11 11 0 0 1 14.08 0', 'M8.53 16.11a6 6 0 0 1 6.95 0', 'M12 20h.01'],
	wired: ['M12 3v6', 'M6 15v-3a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3', 'M4 15h4v4H4z', 'M16 15h4v4h-4z', 'M10 3h4v4h-4z'],
	cpu: ['M9 9h6v6H9z', 'M4 9h2', 'M4 15h2', 'M18 9h2', 'M18 15h2', 'M9 4v2', 'M15 4v2', 'M9 18v2', 'M15 18v2', 'M6 6h12v12H6z'],
	settings: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'],
	power: ['M18.36 6.64a9 9 0 1 1-12.73 0', 'M12 2v10'],
	clock: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'M12 6v6l4 2'],
	port: ['M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3l-1 2h-4l-1-2H6a2 2 0 0 1-2-2V6z', 'M8 8v3', 'M10.7 8v3', 'M13.3 8v3', 'M16 8v3'],
	sfp: ['M3 7h18v10H3z', 'M7 11h10', 'M7 14h6'],
	usb: ['M12 4v14', 'M9 7l3-3 3 3', 'M12 14l4-3V8', 'M12 16l-4-3v-2', 'M12 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
	search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M21 21l-4.35-4.35'],
	copy: ['M9 9h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2z', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'],
	check: ['M20 6L9 17l-5-5'],
	close: ['M18 6L6 18', 'M6 6l12 12'],
	tablet: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M12 17h.01'],
	iot: ['M12 2v4', 'M12 18v4', 'M4.93 4.93l2.83 2.83', 'M16.24 16.24l2.83 2.83', 'M2 12h4', 'M18 12h4', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
	router: ['M3 14h18v6H3z', 'M7 17h.01', 'M11 17h.01', 'M7 14V7', 'M17 14V7', 'M5 5a3 3 0 0 1 4 0', 'M15 5a3 3 0 0 1 4 0'],
	pause: ['M6 4h4v16H6z', 'M14 4h4v16h-4z'],
	play: ['M6 4l14 8-14 8z']
};

function icon(name, size, className) {
	var sz = size || 16;
	var paths = ICON_PATHS[name] || ICON_PATHS.devices;
	return svgEl('svg', {
		'class': 'nd-ico' + (className ? (' ' + className) : ''),
		'width': sz,
		'height': sz,
		'viewBox': '0 0 24 24',
		'fill': 'none',
		'stroke': 'currentColor',
		'stroke-width': '1.8',
		'stroke-linecap': 'round',
		'stroke-linejoin': 'round',
		'aria-hidden': 'true'
	}, paths.map(function(d) {
		return svgEl('path', { 'd': d });
	}));
}

function guessDeviceIcon(client) {
	if (client && client.icon && ICON_PATHS[client.icon])
		return client.icon;
	var n = String((client && (client.name || client.hostname)) || '').toLowerCase();
	if (/iphone|android|pixel|xiaomi|redmi|huawei|oppo|vivo|oneplus|galaxy|phone/.test(n)) return 'phone';
	if (/macbook|thinkpad|laptop|notebook|surface|dell|lenovo|asus|hp-/.test(n)) return 'laptop';
	if (/nas|server|pve|esxi|unraid|synology|qnap|linux|ubuntu|debian|proxmox/.test(n)) return 'server';
	if (/tv|apple-?tv|chromecast|shield|roku|xbox|ps5|switch|mi-?box/.test(n)) return 'tv';
	return 'devices';
}

function legacyCopy(text) {
	var prevFocus = document.activeElement;
	var ta = document.createElement('textarea');
	ta.value = text;
	ta.setAttribute('readonly', '');
	ta.style.cssText = 'position:fixed;inset-block-start:0;inset-inline-start:-9999px;opacity:0;';
	document.body.appendChild(ta);
	ta.select();
	try {
		return document.execCommand('copy');
	} catch (e) {
		return false;
	} finally {
		ta.remove();
		if (prevFocus && typeof prevFocus.focus === 'function') {
			try { prevFocus.focus({ preventScroll: true }); } catch (e2) {}
		}
	}
}

function copyText(text) {
	var val = String(text || '').trim();
	if (!val)
		return Promise.resolve(false);
	if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
		return navigator.clipboard.writeText(val).then(function() {
			return true;
		}, function() {
			return legacyCopy(val);
		});
	}
	return Promise.resolve(legacyCopy(val));
}

var toastEl = null;
var toastTimer = null;
var lastToastMsg = '';

function showToast(message, kind) {
	if (typeof document === 'undefined' || !document.body)
		return;
	if (!toastEl || !toastEl.isConnected) {
		toastEl = el('div', {
			'class': 'nd-toast',
			'role': 'status',
			'aria-live': 'polite',
			'popover': 'manual'
		});
		document.body.appendChild(toastEl);
	}
	clearTimeout(toastTimer);
	var msg = String(message || '');
	// Alternate non-breaking space so screen readers announce repeated identical messages
	if (msg === lastToastMsg)
		msg += '\u00A0';
	lastToastMsg = msg;
	toastEl.className = 'nd-toast' + (kind === 'error' ? ' is-error' : '');
	toastEl.textContent = msg;
	if (typeof toastEl.showPopover === 'function') {
		try {
			if (typeof toastEl.hidePopover === 'function')
				toastEl.hidePopover();
		} catch (e) {}
		try { toastEl.showPopover(); } catch (e2) {}
	}
	toastEl.classList.add('is-visible');
	toastTimer = setTimeout(function() {
		if (toastEl) {
			toastEl.classList.remove('is-visible');
			toastEl.textContent = '';
			if (typeof toastEl.hidePopover === 'function') {
				try { toastEl.hidePopover(); } catch (e) {}
			}
		}
	}, 2200);
}

function enhanceDialog(dialog, onClose) {
	dialog.setAttribute('closedby', 'any');
	var hasClosedBy = typeof HTMLDialogElement !== 'undefined' && ('closedBy' in HTMLDialogElement.prototype);
	if (!hasClosedBy) {
		var pressedOutside = false;
		var isOutside = function(ev) {
			if (typeof dialog.getBoundingClientRect !== 'function')
				return false;
			var r = dialog.getBoundingClientRect();
			return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
		};
		dialog.addEventListener('pointerdown', function(ev) {
			pressedOutside = isOutside(ev);
		});
		dialog.addEventListener('pointerup', function(ev) {
			if (pressedOutside && isOutside(ev))
				closeDialog(dialog);
			pressedOutside = false;
		});
	}
	dialog.addEventListener('close', function() {
		dialog.returnValue = '';
		if (typeof onClose === 'function')
			onClose();
	});
}

function openDialog(dialog) {
	if (!dialog.isConnected && document.body)
		document.body.appendChild(dialog);
	if (typeof dialog.showModal === 'function') {
		if (!dialog.open)
			dialog.showModal();
	} else {
		dialog.open = true;
		dialog.setAttribute('open', '');
	}
}

function closeDialog(dialog) {
	if (!dialog)
		return;
	if (typeof dialog.close === 'function') {
		if (dialog.open)
			dialog.close();
	} else {
		dialog.open = false;
		if (typeof dialog.removeAttribute === 'function')
			dialog.removeAttribute('open');
		if (typeof dialog.dispatchEvent === 'function')
			dialog.dispatchEvent({ type: 'close' });
	}
}

return baseclass.extend({
	isPublicIpv4: isPublicIpv4,
	rateParts: rateParts,
	formatRate: formatRate,
	formatBytes: formatBytes,
	formatDuration: formatDuration,
	formatRelativeTime: formatRelativeTime,
	formatClock: formatClock,
	formatShortDate: formatShortDate,
	formatSpeed: formatSpeed,
	protoLabel: protoLabel,
	uplinkMeta: uplinkMeta,
	summarizeWans: summarizeWans,
	pickActiveWan: pickActiveWan,
	mergeHistory: mergeHistory,
	calcDeltaRate: calcDeltaRate,
	calcCpu: calcCpu,
	signalMeta: signalMeta,
	debounce: debounce,
	el: el,
	svgEl: svgEl,
	icon: icon,
	guessDeviceIcon: guessDeviceIcon,
	copyText: copyText,
	showToast: showToast,
	enhanceDialog: enhanceDialog,
	openDialog: openDialog,
	closeDialog: closeDialog
});
