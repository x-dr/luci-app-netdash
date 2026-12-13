import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLuciModule } from './luci_loader.mjs';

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
		this._value = '';
		this.checked = false;
		this.selected = false;
		this.open = false;
		this.returnValue = '';
		this.clientWidth = 640;
		this.className = '';
		this.classList = new FakeClassList(this);
	}
	get value() {
		if (this.tagName === 'SELECT' && !this._valueSet) {
			const sel = this.children.find(c => c instanceof FakeElement && c.selected);
			if (sel) return sel.value;
			const first = this.children.find(c => c instanceof FakeElement && c.tagName === 'OPTION');
			if (first) return first.value;
		}
		return this._value;
	}
	set value(v) {
		this._valueSet = true;
		this._value = String(v ?? '');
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
		if (k === 'open') this.open = true;
	}
	removeAttribute(k) {
		delete this.attributes[k];
		if (k === 'hidden') this.hidden = false;
		if (k === 'open') this.open = false;
	}
	getAttribute(k) { return this.attributes[k] ?? null; }
	addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
	removeEventListener(type, fn) {
		if (!this.listeners[type]) return;
		this.listeners[type] = this.listeners[type].filter(f => f !== fn);
	}
	dispatchEvent(ev) {
		const evt = Object.assign({ target: this, preventDefault() {} }, ev);
		for (const fn of (this.listeners[evt.type] || [])) fn(evt);
	}
	click() { this.dispatchEvent({ type: 'click' }); }
	showModal() {
		this.open = true;
		this.attributes.open = '';
	}
	close() {
		if (!this.open) return;
		this.open = false;
		delete this.attributes.open;
		this.dispatchEvent({ type: 'close' });
	}
	get textContent() { return this.children.map(c => c.textContent).join(''); }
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
	findOne(pred) { return this.findAll(pred)[0] || null; }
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

test('M3 overlays: client drawer, static IP CRUD, connections flow graph + Fake-IP drill-down, settings & backup', async () => {
	const { body } = installFakeDom();
	const dashboard = loadLuciModule('netdash.dashboard');
	const root = document.createElement('div');
	body.appendChild(root);

	const now = 1765632000;
	const calls = {
		deviceSave: [],
		staticIpGet: [],
		staticIpSave: [],
		connections: [],
		settingsSave: [],
		configExport: 0
	};

	const snap = {
		version: '1.0.0',
		time: now,
		uptime: 86400,
		board: { model: 'Qihoo 360V6', release: 'OpenWrt 25.12' },
		wan: { name: 'wan', label: 'WAN', role: 'wan', up: true, proto: 'pppoe', ip: '100.64.1.10', gateway: '100.64.1.1', dns: ['223.5.5.5'] },
		wans: [{ name: 'wan', label: 'WAN', role: 'wan', up: true, proto: 'pppoe', ip: '100.64.1.10', gateway: '100.64.1.1', dns: ['223.5.5.5'] }],
		public_ip: { ip: '112.94.4.58', location: '广东·联通' },
		latest_rate: { time: now, rx: 1000000, tx: 200000 },
		connections: { count: 42, max: 65536 },
		traffic_stats: {
			dates: ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'],
			daily: [[1e8, 2e7],[1e8, 2e7],[1e8, 2e7],[1e8, 2e7],[1e8, 2e7],[1e8, 2e7],[1e8, 2e7]],
			hourly: Array.from({ length: 24 }, () => [1e7, 2e6]),
			current_hour: 10
		},
		history: { interval: 3, wan: [[now - 3, 1000000, 200000]], devices: {} },
		clients: [{
			mac: 'aa:bb:cc:dd:ee:01',
			name: 'MacBook Pro',
			hostname: 'MacBook',
			custom_name: 'MacBook Pro',
			icon: 'laptop',
			ip: '192.168.1.101',
			ipv6: '240e:390::101',
			online: true,
			conns: 18,
			dhcp_static: true,
			wireless: { ssid: 'Home_5G', band: '5 GHz', wifi_gen: 'Wi-Fi 6', mhz: 80, nss: 2, signal: -52, noise: -94, rx_rate: 1201, tx_rate: 1201 }
		}],
		offline_clients: [],
		accounting: {
			available: true, source: 'conntrack', period: '近 7 天',
			rates: { 'aa:bb:cc:dd:ee:01': { rx: 500000, tx: 100000, h: [[500000, 100000]] } },
			today: { 'aa:bb:cc:dd:ee:01': { rx: 2e9, tx: 3e8 } },
			totals: { 'aa:bb:cc:dd:ee:01': { rx: 10e9, tx: 1e9 } },
			daily: {
				dates: ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'],
				by_mac: { 'aa:bb:cc:dd:ee:01': [[1e9,1e8],[2e9,2e8],[1e9,1e8],[1e9,1e8],[1e9,1e8],[2e9,2e8],[2e9,3e8]] }
			}
		},
		cpu_cores: 4, cpu_percent: 8.5,
		memory: { total: 536870912, free: 250000000, buffered: 20000000, cached: 80000000 },
		storage: { total: 134217728, used: 31457280, avail: 102760448 },
		temperatures: { cpu: 50.0, wifi: 54.0 },
		features: {
			offload: { enabled: true, mode: 'nss', label: 'NSS 硬件加速' },
			congestion: { enabled: true, algo: 'bbr', label: 'BBR 拥塞控制' },
			fullcone: { enabled: true, label: 'FullCone NAT' }
		},
		radios: [{ device: 'phy1-ap0', ssid: 'Home_5G', band: '5 GHz', channel: 36, htmode: 'HE80', encryption: 'WPA3', clients: 1 }],
		ports: [{ name: 'wan', label: 'WAN', role: 'wan', media: 'rj45', up: true, speed: 1000 }],
		usb_ports: [],
		settings: {
			brand_title: 'Qihoo 360V6',
			wan: 'auto',
			temp_layout: 'grid',
			domestic_ip_auto: true,
			overseas_ip_enabled: false,
			overseas_ip_url: 'https://ip.xxd.workers.dev/',
			interval: 30,
			interfaces: [{ name: 'wan', proto: 'pppoe', up: true }, { name: 'wan2', proto: 'dhcp', up: false }]
		}
	};

	const connResp = {
		total: 42, max: 65536, tcp: 30, tcp_established: 25, tcp_closing: 3, udp: 12, udp_assured: 10, other: 0,
		matched: 2, fake_ip_count: 1, rate_ready: true,
		devices: [{ id: 'aa:bb:cc:dd:ee:01', name: 'MacBook Pro', ip: '192.168.1.101', mac: 'aa:bb:cc:dd:ee:01', count: 18, is_router: false }],
		graph: {
			left: [{ id: 'aa:bb:cc:dd:ee:01', name: 'MacBook Pro', ip: '192.168.1.101', mac: 'aa:bb:cc:dd:ee:01', count: 18, rx_bps: 30000, tx_bps: 1000, bps: 31000 }],
			right: [
				{ id: '198.18.0.12', label: '198.18.0.12', sublabel: 'Fake-IP', ip: '198.18.0.12', scope: 'fakeip', fake_ip: true, filter_q: '198.18.0.12', count: 12, devices: 1, rx_bps: 30000, tx_bps: 1000, bps: 31000, services: [{ label: 'HTTPS', count: 12 }] },
				{ id: '223.5.5.5', label: 'AliDNS', sublabel: '223.5.5.5', ip: '223.5.5.5', scope: 'wan', fake_ip: false, filter_q: '223.5.5.5', count: 6, devices: 1, rx_bps: 0, tx_bps: 0, bps: 0, services: [{ label: 'DNS', count: 6 }] }
			],
			links: [
				{ id: 'e1', source: 'aa:bb:cc:dd:ee:01', target: '198.18.0.12', count: 12, bytes: 104000, rx_bps: 30000, tx_bps: 1000, bps: 31000, direction: 'down', state: 'established' },
				{ id: 'e2', source: 'aa:bb:cc:dd:ee:01', target: '223.5.5.5', count: 6, bytes: 2000, rx_bps: 0, tx_bps: 0, bps: 0, direction: 'idle', state: 'established' }
			],
			meta: { weight: 'rate', scope: 'external', hidden_targets: 0 }
		},
		items: [
			{ proto: 'tcp', state: 'ESTABLISHED', state_group: 'established', device: 'MacBook Pro', src: '192.168.1.101', sport: 51234, dst: '198.18.0.12', dport: 443, service: 'HTTPS', fake_ip: true, offload: true, bytes: 104000, bps: 31000 },
			{ proto: 'udp', state: 'ASSURED', state_group: 'established', device: 'MacBook Pro', src: '192.168.1.101', sport: 53000, dst: '223.5.5.5', dport: 53, service: 'DNS', fake_ip: false, offload: false, bytes: 2000, bps: 0 }
		]
	};

	const inst = dashboard.mount(root, {
		initialSnapshot: snap,
		snapshot: async () => snap,
		connections: async (params) => { calls.connections.push(params); return connResp; },
		deviceSave: async (mac, name, icon, access) => { calls.deviceSave.push({ mac, name, icon, access }); return { ok: true }; },
		staticIpGet: async (mac) => {
			calls.staticIpGet.push(mac);
			return { ok: true, mac, lan_subnet: '192.168.1.0/24', binding: { bound: true, ip: '192.168.1.101', name: 'MacBook' }, suggested_ip: '192.168.1.101' };
		},
		staticIpSave: async (params) => { calls.staticIpSave.push(params); return { ok: true }; },
		settingsSave: async (params) => { calls.settingsSave.push(params); return { ok: true }; },
		configExport: async () => { calls.configExport++; return { ok: true, backup: { format: 'luci-app-netdash-backup', version: 1, main: {}, devices: [] } }; },
		configImport: async () => ({ ok: true, devices_imported: 1 })
	});

	try {

	// 1. Click client row -> opens native <dialog class="nd-drawer" closedby="any">
	const clientRow = root.findOne(e => e.classList.contains('nd-client-row'));
	clientRow.click();
	await new Promise(r => setTimeout(r, 10));

	const drawer = root.findOne(e => e.classList.contains('nd-drawer'));
	assert.equal(drawer.open, true);
	assert.equal(drawer.getAttribute('closedby'), 'any');
	assert.equal(calls.staticIpGet.length, 1);
	assert.equal(calls.staticIpGet[0], 'aa:bb:cc:dd:ee:01');
	assert.ok(drawer.findOne(e => e.classList.contains('nd-mini-chart-svg')), '7-day device chart rendered');
	assert.ok(drawer.findOne(e => e.classList.contains('nd-wifi-grid')), 'Wi-Fi quality grid rendered');
	assert.match(drawer.textContent, /192\.168\.1\.0\/24/);

	// 2. Submit device rename & icon form
	const drawerForms = drawer.findAll(e => e.tagName === 'FORM');
	assert.equal(drawerForms.length, 2);
	const devNameInput = drawerForms[0].findOne(e => e.tagName === 'INPUT');
	devNameInput.value = '书房 MacBook';
	drawerForms[0].dispatchEvent({ type: 'submit' });
	await new Promise(r => setTimeout(r, 10));
	assert.equal(calls.deviceSave.length, 1);
	assert.equal(calls.deviceSave[0].name, '书房 MacBook');
	assert.equal(calls.deviceSave[0].icon, 'laptop');

	// 3. Submit static IP save & unbind
	const sipInputs = drawerForms[1].findAll(e => e.tagName === 'INPUT');
	sipInputs[0].value = '192.168.1.188';
	sipInputs[1].value = 'MacBook-Pro';
	drawerForms[1].dispatchEvent({ type: 'submit' });
	await new Promise(r => setTimeout(r, 10));
	assert.equal(calls.staticIpSave.length, 1);
	assert.deepEqual(calls.staticIpSave[0], { mac: 'aa:bb:cc:dd:ee:01', action: 'save', ip: '192.168.1.188', name: 'MacBook-Pro' });

	const unbindBtn = drawer.findOne(e => e.classList.contains('is-danger'));
	assert.ok(unbindBtn, 'unbind button shown for bound static IP');
	unbindBtn.click();
	await new Promise(r => setTimeout(r, 10));
	assert.equal(calls.staticIpSave.length, 2);
	assert.deepEqual(calls.staticIpSave[1], { mac: 'aa:bb:cc:dd:ee:01', action: 'delete' });

	// 4. Jump from drawer to Realtime Connections inline tab filtered by this device
	const overviewTab = root.findOne(e => e.getAttribute('id') === 'nd-tab-overview');
	const connTab = root.findOne(e => e.getAttribute('id') === 'nd-tab-connections');
	const overviewPanel = root.findOne(e => e.getAttribute('id') === 'nd-panel-overview');
	const connPanelWrap = root.findOne(e => e.getAttribute('id') === 'nd-panel-connections');
	assert.equal(overviewTab.getAttribute('aria-selected'), 'true');
	assert.equal(connTab.getAttribute('aria-selected'), 'false');
	assert.equal(overviewPanel.hidden, false);
	assert.equal(connPanelWrap.hidden, true);
	assert.match(connTab.textContent, /42/, 'connections tab badge shows total connection count');

	const jumpBtn = drawer.findOne(e => e.classList.contains('nd-drawer-foot')).findOne(e => e.tagName === 'BUTTON');
	jumpBtn.click();
	await new Promise(r => setTimeout(r, 15));

	const connPanel = root.findOne(e => e.classList.contains('nd-conn-panel'));
	assert.equal(drawer.open, false, 'drawer closed after jump');
	assert.equal(overviewTab.getAttribute('aria-selected'), 'false', 'overview tab deselected');
	assert.equal(connTab.getAttribute('aria-selected'), 'true', 'connections tab selected');
	assert.equal(overviewPanel.hidden, true, 'overview panel hidden');
	assert.equal(connPanelWrap.hidden, false, 'connections tab panel visible');
	assert.equal(calls.connections[0].ip, '192.168.1.101', 'connections pre-filtered by client IP');
	assert.ok(connPanel.findOne(e => e.classList.contains('nd-fg-svg')), 'SVG flow graph rendered');
	assert.ok(connPanel.findOne(e => e.classList.contains('nd-fg-flow')), 'animated flow stroke rendered for active rate');

	// Pause button toggles is-paused on flow graph wrap (WCAG 2.2.2)
	const pauseBtn = connPanel.findOne(e => e.classList.contains('nd-modal-head-actions')).findAll(e => e.classList.contains('nd-icon-btn'))[0];
	pauseBtn.click();
	assert.equal(connPanel.findOne(e => e.classList.contains('nd-fg-wrap')).classList.contains('is-paused'), true, 'pause button pauses flow animation');
	pauseBtn.click();
	await new Promise(r => setTimeout(r, 10));

	// 5. Click left node to focus, then click right Fake-IP node to drill down into list view
	const leftNode = connPanel.findOne(e => e.classList.contains('nd-fg-node') && e.classList.contains('is-left'));
	leftNode.click();
	assert.ok(connPanel.findOne(e => e.classList.contains('is-focused')), 'left node focused on first click');

	const fakeRightNode = connPanel.findOne(e => e.classList.contains('nd-fg-node') && e.classList.contains('is-fakeip'));
	assert.ok(fakeRightNode, 'Fake-IP right node present in flow graph');
	fakeRightNode.click();
	await new Promise(r => setTimeout(r, 15));

	const lastConnReq = calls.connections[calls.connections.length - 1];
	assert.equal(lastConnReq.view, 'list', 'drilled down to list view');
	assert.equal(lastConnReq.q, '198.18.0.12', 'search query pre-filled with Fake-IP');
	assert.ok(connPanel.findOne(e => e.classList.contains('nd-fakeip-tag')), 'Fake-IP badge rendered in list');
	assert.ok(connPanel.findOne(e => e.classList.contains('nd-hw-tag')), 'HW offload badge rendered in list');

	// Clear filter button resets ip and search query
	const clearBtn = connPanel.findOne(e => e.classList.contains('nd-conn-clear-btn'));
	assert.equal(clearBtn.hidden, false, 'clear filter button visible when filtered');
	clearBtn.click();
	await new Promise(r => setTimeout(r, 15));
	assert.equal(calls.connections[calls.connections.length - 1].ip, '', 'ip filter cleared');
	assert.equal(calls.connections[calls.connections.length - 1].q, '', 'search filter cleared');
	assert.equal(clearBtn.hidden, true, 'clear filter button hidden after reset');

	// Switch back to Overview tab & test keyboard roving tabindex on tablist
	overviewTab.click();
	assert.equal(overviewTab.getAttribute('aria-selected'), 'true', 'switched back to overview tab');
	assert.equal(overviewPanel.hidden, false, 'overview panel restored');
	assert.equal(connPanelWrap.hidden, true, 'connections panel hidden again');

	const tabList = root.findOne(e => e.getAttribute('role') === 'tablist');
	tabList.dispatchEvent({ type: 'keydown', key: 'ArrowRight', target: overviewTab });
	assert.equal(connTab.getAttribute('tabindex'), '0', 'ArrowRight moves roving tabindex to connections tab');
	assert.equal(overviewTab.getAttribute('tabindex'), '-1', 'ArrowRight sets overview tabindex to -1');

	// 6. Open Settings modal, save settings, and trigger JSON backup export
	const settingsBtn = root.findOne(e => e.classList.contains('nd-header-actions')).findAll(e => e.tagName === 'BUTTON')[0];
	settingsBtn.click();

	const settingsModal = root.findOne(e => e.classList.contains('nd-settings-modal'));
	assert.equal(settingsModal.open, true, 'settings modal opened');
	assert.equal(settingsModal.getAttribute('closedby'), 'any');

	const setForm = settingsModal.findOne(e => e.tagName === 'FORM');
	const titleInp = setForm.findOne(e => e.tagName === 'INPUT' && e.getAttribute('type') === 'text');
	titleInp.value = '我的主路由';
	const selects = setForm.findAll(e => e.tagName === 'SELECT');
	selects[0].value = 'wan2';
	selects[1].value = 'stack';
	setForm.dispatchEvent({ type: 'submit' });
	await new Promise(r => setTimeout(r, 10));

	assert.equal(calls.settingsSave.length, 1);
	assert.equal(calls.settingsSave[0].brand_title, '我的主路由');
	assert.equal(calls.settingsSave[0].wan, 'wan2');
	assert.equal(calls.settingsSave[0].temp_layout, 'stack');
	assert.equal(settingsModal.open, false, 'settings modal closes on successful save');

	// Re-open settings and click Export JSON Backup
	settingsBtn.click();
	const exportBtn = settingsModal.findOne(e => e.classList.contains('nd-backup-actions')).findAll(e => e.tagName === 'BUTTON')[0];
	exportBtn.click();
	await new Promise(r => setTimeout(r, 10));
	assert.equal(calls.configExport, 1, 'configExport invoked');
	} finally {
		inst.destroy();
	}
});

test('connections flow graph caps animated overlays, prevents pill clipping, and defers redraw while hovering', async () => {
	installFakeDom();
	const connMod = loadLuciModule('netdash.connections');

	// Build 10 active high-rate links to verify top-6 animated cap and non-clipping pill bounds
	const left = Array.from({ length: 10 }, (_, i) => ({
		id: 'dev' + i, name: 'Dev ' + i, ip: '192.168.1.' + (10 + i), count: 10 - i, rx_bps: 50000 - i * 1000, tx_bps: 1000, bps: 51000 - i * 1000
	}));
	const right = Array.from({ length: 10 }, (_, i) => ({
		id: '1.1.1.' + (i + 1), label: '1.1.1.' + (i + 1), ip: '1.1.1.' + (i + 1), scope: 'wan', fake_ip: false,
		count: 10 - i, devices: 1, rx_bps: 50000 - i * 1000, tx_bps: 1000, bps: 51000 - i * 1000, services: [{ label: 'HTTPS', count: 5 }]
	}));
	const links = Array.from({ length: 10 }, (_, i) => ({
		id: 'e' + i, source: 'dev' + i, target: '1.1.1.' + (i + 1), count: 10 - i,
		bytes: 100000, rx_bps: 50000 - i * 1000, tx_bps: 1000, bps: 51000 - i * 1000, direction: 'down', state: 'established'
	}));

	const svg = connMod.renderFlowGraph({ left, right, links, meta: { weight: 'rate' } });
	const flows = svg.findAll(e => e.classList.contains('nd-fg-flow'));
	assert.equal(flows.length, 6, 'animated flow overlays capped at 6');

	const pillRects = svg.findAll(e => e.classList.contains('nd-fg-pill')).map(g => g.findOne(c => c.tagName === 'RECT'));
	assert.ok(pillRects.length >= 1 && pillRects.length <= 6, 'pills rendered within cap');
	for (const r of pillRects) {
		const y = Number(r.getAttribute('y'));
		assert.ok(y >= 10, 'pill rect y (' + y + ') must never clip at top of SVG');
	}

	// Hover-safe refresh: while pointer is over graph content, non-forced refresh defers SVG swap until pointerleave
	let pass = 0;
	const panel = connMod.createConnectionsPanel({
		connections: async () => {
			pass++;
			return {
				total: pass * 10, max: 65536, tcp: pass * 10, tcp_established: pass * 10, tcp_closing: 0,
				udp: 0, udp_assured: 0, other: 0, matched: 1, fake_ip_count: 0, rate_ready: true,
				devices: [{ id: 'dev0', name: 'Dev 0', ip: '192.168.1.10', count: pass * 10, is_router: false }],
				graph: {
					left: [{ id: 'dev0', name: 'Dev ' + pass, ip: '192.168.1.10', count: pass * 10, rx_bps: 5000, tx_bps: 0, bps: 5000 }],
					right: [right[0]],
					links: [{ ...links[0], count: pass * 10 }],
					meta: { weight: 'rate', scope: 'external', hidden_targets: 0 }
				},
				items: []
			};
		}
	});
	try {
		panel.activate({});
		await new Promise(r => setTimeout(r, 15));
		const contentEl = panel.el.findOne(e => e.classList.contains('nd-conn-content'));
		const firstSvg = contentEl.findOne(e => e.classList.contains('nd-fg-svg'));
		assert.match(firstSvg.textContent, /Dev 1/);

		// Simulate pointer entering graph, then manual/background update
		contentEl.dispatchEvent({ type: 'pointerenter' });
		panel.setHidden(true);
		panel.setHidden(false); // triggers non-forced refresh(false)
		await new Promise(r => setTimeout(r, 15));
		// Still showing Dev 1 while hovered (KPI updated to 20, SVG untouched)
		assert.match(panel.el.findOne(e => e.classList.contains('nd-modal-badge')).textContent, /20/);
		assert.match(contentEl.findOne(e => e.classList.contains('nd-fg-svg')).textContent, /Dev 1/);

		// Leaving graph flushes deferred SVG immediately
		contentEl.dispatchEvent({ type: 'pointerleave' });
		assert.match(contentEl.findOne(e => e.classList.contains('nd-fg-svg')).textContent, /Dev 2/);
	} finally {
		panel.destroy();
	}
});
