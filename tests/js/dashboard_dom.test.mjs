import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLuciModule } from './luci_loader.mjs';

// Minimal DOM shim for testing real dashboard.js mounting & user interactions in Node.js
class FakeClassList {
	constructor(el) { this.el = el; }
	_set() { return new Set((this.el.className || '').split(/\s+/).filter(Boolean)); }
	_save(s) { this.el.className = [...s].join(' '); }
	add(...cls) { const s = this._set(); cls.forEach(c => s.add(c)); this._save(s); }
	remove(...cls) { const s = this._set(); cls.forEach(c => s.delete(c)); this._save(s); }
	contains(c) { return this._set().has(c); }
	toggle(c, force) {
		const s = this._set();
		const on = force !== undefined ? !!force : !s.has(c);
		if (on) s.add(c); else s.delete(c);
		this._save(s);
		return on;
	}
}

class FakeNode {
	constructor(nodeType, text) {
		this.nodeType = nodeType;
		this._text = text || '';
		this.parentNode = null;
	}
	get textContent() { return this._text; }
	set textContent(v) { this._text = String(v ?? ''); }
}

class FakeElement extends FakeNode {
	constructor(tag) {
		super(1);
		this.tagName = tag.toUpperCase();
		this.children = [];
		this.attributes = {};
		this.dataset = {};
		this.style = {};
		this.listeners = {};
		this.hidden = false;
		this.value = '';
		this.clientWidth = 640;
		this.className = '';
		this.classList = new FakeClassList(this);
	}
	get isConnected() {
		let cur = this;
		while (cur) {
			if (cur === globalThis.document.body) return true;
			cur = cur.parentNode;
		}
		return false;
	}
	appendChild(child) {
		if (!child) return child;
		child.parentNode = this;
		this.children.push(child);
		return child;
	}
	remove() {
		if (!this.parentNode) return;
		const idx = this.parentNode.children.indexOf(this);
		if (idx >= 0) this.parentNode.children.splice(idx, 1);
		this.parentNode = null;
	}
	setAttribute(k, v) {
		this.attributes[k] = String(v);
		if (k === 'class') this.className = String(v);
		if (k === 'hidden') this.hidden = true;
	}
	getAttribute(k) { return this.attributes[k] ?? null; }
	addEventListener(type, fn) {
		(this.listeners[type] ||= []).push(fn);
	}
	removeEventListener(type, fn) {
		if (!this.listeners[type]) return;
		this.listeners[type] = this.listeners[type].filter(f => f !== fn);
	}
	click() {
		for (const fn of (this.listeners.click || [])) fn({ target: this, preventDefault() {} });
	}
	get textContent() {
		return this.children.map(c => c.textContent).join('');
	}
	set textContent(v) {
		this.children = [];
		const s = String(v ?? '');
		if (s.length) this.appendChild(new FakeNode(3, s));
	}
	findAll(pred, out = []) {
		if (pred(this)) out.push(this);
		for (const c of this.children) {
			if (c instanceof FakeElement) c.findAll(pred, out);
		}
		return out;
	}
	findOne(pred) {
		return this.findAll(pred)[0] || null;
	}
}

function installFakeDom() {
	const body = new FakeElement('body');
	const docListeners = {};
	globalThis.document = {
		body,
		hidden: false,
		activeElement: null,
		createElement: (tag) => new FakeElement(tag),
		createElementNS: (_ns, tag) => new FakeElement(tag),
		createTextNode: (t) => new FakeNode(3, t),
		addEventListener: (t, fn) => { (docListeners[t] ||= []).push(fn); },
		removeEventListener: (t, fn) => {
			if (docListeners[t]) docListeners[t] = docListeners[t].filter(f => f !== fn);
		}
	};
	globalThis.window = {
		addEventListener: () => {},
		removeEventListener: () => {}
	};
	return { body };
}

test('dashboard mounts 360V6 NSS snapshot, dual exit IPs, 6-row netinfo, interactions, and cleans up', async () => {
	const { body } = installFakeDom();
	const dashboard = loadLuciModule('netdash.dashboard');
	const root = document.createElement('div');
	body.appendChild(root);

	let domesticRefreshCalls = 0;
	let overseasFetchCalls = 0;
	const now = 1765632000;

	const snap = {
		version: '1.0.0',
		time: now,
		uptime: 435600,
		board: { model: 'Qihoo 360V6', release: 'LibWrt 25.12-nss' },
		wan: {
			name: 'wan', label: 'WAN', role: 'wan', bypass: false, up: true,
			device: 'pppoe-wan', proto: 'pppoe', ip: '100.64.1.10',
			gateway: '100.64.1.1', gateway_latency_ms: 3.2,
			dns: ['223.5.5.5', '119.29.29.29'],
			ipv6_addr: '240e:390:4a10::1', ipv6_prefix: '240e:390:4a10::/56',
			public_ip: { ip: '112.94.4.58', location: '广东·联通', source: 'bilibili' }
		},
		wans: [{
			name: 'wan', label: 'WAN', role: 'wan', bypass: false, up: true,
			device: 'pppoe-wan', proto: 'pppoe', ip: '100.64.1.10',
			gateway: '100.64.1.1', gateway_latency_ms: 3.2,
			dns: ['223.5.5.5', '119.29.29.29'],
			ipv6_addr: '240e:390:4a10::1', ipv6_prefix: '240e:390:4a10::/56',
			public_ip: { ip: '112.94.4.58', location: '广东·联通', source: 'bilibili' }
		}],
		public_ip: { ip: '112.94.4.58', location: '广东·联通', source: 'bilibili' },
		public_ip_running: false,
		latest_rate: { time: now, rx: 2500000, tx: 500000 },
		connections: { count: 642, max: 65536 },
		traffic_stats: {
			dates: ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'],
			daily: [[1e9, 2e8],[2e9, 3e8],[1e9, 1e8],[3e9, 4e8],[2e9, 2e8],[2.5e9, 3e8],[1.5e9, 2e8]],
			hourly: Array.from({ length: 24 }, () => [1e8, 2e7]),
			current_hour: 15
		},
		history: { interval: 3, wan: [[now - 6, 2000000, 400000], [now - 3, 2500000, 500000]], devices: {} },
		clients: [
			{ mac: 'aa:bb:cc:dd:ee:01', name: 'MacBook Pro', ip: '192.168.1.101', online: true, dhcp_static: true, wireless: { band: '5 GHz', ssid: 'NetDash_5G' } },
			{ mac: 'aa:bb:cc:dd:ee:02', name: 'NAS', ip: '192.168.1.10', online: true, access: '有线' }
		],
		offline_clients: [
			{ mac: 'aa:bb:cc:dd:ee:99', name: 'OldPhone', ip: '192.168.1.99', online: false, last_seen: now - 3600 }
		],
		accounting: {
			available: true, source: 'conntrack', period: '近 7 天',
			rates: { 'aa:bb:cc:dd:ee:01': { rx: 1250000, tx: 250000, h: [[1000000, 200000], [1250000, 250000]] } },
			today: { 'aa:bb:cc:dd:ee:01': { rx: 5e9, tx: 1e9 } },
			totals: { 'aa:bb:cc:dd:ee:01': { rx: 20e9, tx: 3e9 } }
		},
		cpu_cores: 4, cpu_freq_mhz: 1200, cpu_percent: 12.5,
		memory: { total: 536870912, free: 250000000, buffered: 20000000, cached: 80000000 },
		storage: { total: 134217728, used: 31457280, avail: 102760448 },
		temperatures: { cpu: 52.4, wifi: 56.8 },
		features: {
			offload: { enabled: true, mode: 'nss', label: 'NSS 硬件加速' },
			congestion: { enabled: true, algo: 'bbr', label: 'BBR 拥塞控制' },
			fullcone: { enabled: true, label: 'FullCone NAT' }
		},
		radios: [{ device: 'phy1-ap0', ssid: 'NetDash_5G', band: '5 GHz', channel: 36, htmode: 'HE80', encryption: 'WPA3', clients: 1 }],
		ports: [
			{ name: 'wan', label: 'WAN', role: 'wan', media: 'rj45', up: true, speed: 1000 },
			{ name: 'lan1', label: 'LAN1', role: 'lan', media: 'rj45', up: true, speed: 1000 },
			{ name: 'lan2', label: 'LAN2', role: 'lan', media: 'rj45', up: false, speed: null },
			{ name: 'lan3', label: 'LAN3', role: 'lan', media: 'rj45', up: false, speed: null }
		],
		usb_ports: [],
		settings: { brand_title: 'Qihoo 360V6', interval: 30, overseas_ip_enabled: true, overseas_ip_url: 'https://ip.xxd.workers.dev/' }
	};

	const inst = dashboard.mount(root, {
		initialSnapshot: snap,
		snapshot: async () => snap,
		publicIpRefresh: async () => { domesticRefreshCalls++; return { started: true }; },
		fetchFn: async () => {
			overseasFetchCalls++;
			return {
				ok: true,
				status: 200,
				json: async () => ({
					clientIp: '2605:52c0:1:bd2::1',
					country: 'US',
					colo: 'LAX',
					asOrganization: 'DMIT Cloud Services',
					asn: 906
				})
			};
		}
	});

	// Wait for microtask queue so initial overseas fetch resolves
	await new Promise(r => setTimeout(r, 15));

	// 1. Verify top 4 KPI cards & Exit IP dual rows
	assert.equal(root.findAll(e => e.classList.contains('nd-kpi')).length, 4);
	assert.equal(overseasFetchCalls, 1);
	const exitText = root.findOne(e => e.classList.contains('nd-kpi-exit')).textContent;
	assert.match(exitText, /112\.94\.4\.58/);
	assert.match(exitText, /广东·联通/);
	assert.match(exitText, /2605:52c0:1:bd2::1/);
	assert.match(exitText, /US·LAX/);

	// 2. Unified refresh button triggers BOTH overseas fetch AND backend domestic refresh
	const refreshBtn = root.findOne(e => e.classList.contains('nd-exit-refresh'));
	refreshBtn.click();
	await new Promise(r => setTimeout(r, 15));
	assert.equal(overseasFetchCalls, 2);
	assert.equal(domesticRefreshCalls, 1);

	// 3. Strictly 6 rows in Internet Info card
	assert.equal(root.findAll(e => e.classList.contains('nd-info-row')).length, 6);

	// 4. NSS hardware acceleration shown
	const featText = root.findOne(e => e.classList.contains('nd-feat-grid')).textContent;
	assert.match(featText, /NSS 硬件加速/);

	// 5. Physical ports: 4 Ethernet ports, zero USB divider/items
	assert.equal(root.findAll(e => e.classList.contains('nd-port-item')).length, 4);
	assert.equal(root.findOne(e => e.classList.contains('nd-ports-divider')), null);

	// 6. Chart tabs switch cleanly (15m -> today -> 7d)
	const chartTabs = root.findOne(e => e.classList.contains('nd-chart-card')).findAll(e => e.classList.contains('nd-seg-btn'));
	assert.equal(chartTabs.length, 3);
	chartTabs[1].click();
	assert.equal(chartTabs[1].classList.contains('is-active'), true);
	chartTabs[2].click();
	assert.equal(chartTabs[2].classList.contains('is-active'), true);

	// 7. Clients online/offline switching
	const clientRowsOnline = root.findAll(e => e.classList.contains('nd-client-row'));
	assert.equal(clientRowsOnline.length, 2);
	const offlineTab = root.findOne(e => e.classList.contains('nd-clients-card')).findAll(e => e.classList.contains('nd-seg-btn'))[1];
	offlineTab.click();
	const clientRowsOffline = root.findAll(e => e.classList.contains('nd-client-row'));
	assert.equal(clientRowsOffline.length, 1);
	assert.match(clientRowsOffline[0].textContent, /OldPhone/);

	// 8. Graceful no-WiFi soft router adaptation hides wireless card & band filter pills
	inst.applySnapshot({
		...snap,
		radios: [],
		clients: [{ mac: 'aa:bb:cc:dd:ee:02', name: 'NAS', ip: '192.168.1.10', online: true, access: '有线' }],
		wan: { ...snap.wan, role: 'lan', bypass: true, label: 'LAN' },
		wans: [{ ...snap.wans[0], role: 'lan', bypass: true, label: 'LAN' }]
	});
	assert.equal(root.findOne(e => e.classList.contains('nd-wifi-card')).hidden, true);
	assert.equal(root.findOne(e => e.classList.contains('nd-filter-pills')).hidden, true);
	assert.match(root.findOne(e => e.classList.contains('nd-status-banner')).textContent, /旁路由/);

	// 9. Header must use <div> (not <header>) so LuCI Bootstrap global header CSS cannot hijack it
	const ndHeader = root.findOne(e => e.classList.contains('nd-header'));
	assert.equal(ndHeader.tagName, 'DIV');

	inst.destroy();
});

test('dashboard renders 0% progress bar, placeholders, and error retry state when snapshot RPC fails', async () => {
	const { body } = installFakeDom();
	const dashboard = loadLuciModule('netdash.dashboard');
	const root = document.createElement('div');
	body.appendChild(root);

	let attempts = 0;
	const inst = dashboard.mount(root, {
		// Simulate LuCI rpc.declare returning numeric ubus status code 7 (timeout)
		initialSnapshot: 7,
		snapshot: async () => {
			attempts++;
			throw new Error('RPC timeout');
		}
	});

	// Connections bar starts at 0% width (not full-width block default)
	const connFill = root.findOne(e => e.classList.contains('nd-kpi-clickable')).findOne(e => e.classList.contains('nd-progress-fill'));
	assert.equal(connFill.style.width, '0%');

	// Placeholders populate Internet Info (6 rows) and Router Status (3 rows) immediately
	assert.equal(root.findAll(e => e.classList.contains('nd-info-row')).length, 6);
	assert.equal(root.findAll(e => e.classList.contains('nd-hw-row')).length, 3);

	await new Promise(r => setTimeout(r, 15));
	assert.equal(attempts, 1);

	const banner = root.findOne(e => e.classList.contains('nd-status-banner'));
	assert.equal(banner.classList.contains('is-warn'), true);
	assert.match(banner.textContent, /数据获取失败/);
	const retryBtn = root.findOne(e => e.classList.contains('nd-banner-retry'));
	assert.equal(retryBtn.hidden, false);

	inst.destroy();
});
