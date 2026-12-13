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
		this.value = '';
		this.open = false;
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
	removeAttribute(k) {
		delete this.attributes[k];
		if (k === 'hidden') this.hidden = false;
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
	showModal() { this.open = true; }
	close() { this.open = false; this.dispatchEvent({ type: 'close' }); }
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
	let copied = '';
	globalThis.document = {
		body,
		hidden: false,
		activeElement: null,
		createElement: (tag) => new FakeElement(tag),
		createElementNS: (_ns, tag) => new FakeElement(tag),
		createTextNode: (t) => new FakeNode(3, t),
		addEventListener: () => {},
		removeEventListener: () => {}
	};
	globalThis.window = {
		addEventListener: () => {},
		removeEventListener: () => {}
	};
	Object.defineProperty(globalThis, 'navigator', {
		configurable: true,
		value: {
			clipboard: {
				writeText: async (txt) => { copied = txt; }
			}
		}
	});
	return { body, getCopied: () => copied };
}

test('M4 compat: multi-WAN partial offline, overseas unreachable degradation, IPv6 copy, high-conn danger bar, and abort cleanup', async () => {
	const { body, getCopied } = installFakeDom();
	const dashboard = loadLuciModule('netdash.dashboard');
	const root = document.createElement('div');
	body.appendChild(root);

	const now = 1765632000;
	let failOverseas = true;
	let lastSignal = null;
	const longIpv6 = '2605:52c0:0001:0bd2:abcd:ef01:2345:6789';

	const baseSnap = {
		version: '1.0.0',
		time: now,
		uptime: 10000,
		board: { model: 'Qihoo 360V6', release: 'OpenWrt 25.12.6' },
		wan: {
			name: 'wan', label: 'WAN', role: 'wan', up: true, proto: 'pppoe',
			ip: '100.64.1.10', gateway: '100.64.1.1', gateway_latency_ms: 4.1,
			dns: ['223.5.5.5'], public_ip: { ip: '112.94.4.58', location: '广东·联通' }
		},
		wans: [
			{
				name: 'wan', label: 'WAN', role: 'wan', up: true, proto: 'pppoe',
				ip: '100.64.1.10', gateway: '100.64.1.1', gateway_latency_ms: 4.1,
				dns: ['223.5.5.5'], public_ip: { ip: '112.94.4.58', location: '广东·联通' }
			},
			{
				name: 'wan2', label: 'WAN2', role: 'wan', up: false, proto: 'dhcp',
				ip: null, gateway: null, dns: []
			}
		],
		public_ip: { ip: '112.94.4.58', location: '广东·联通' },
		latest_rate: { time: now, rx: 100000, tx: 50000 },
		connections: { count: 55000, max: 65536 }, // 83.9% -> danger bar
		traffic_stats: {
			dates: ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'],
			daily: [[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0]],
			hourly: Array.from({ length: 24 }, () => [0, 0]),
			current_hour: 12
		},
		clients: [],
		offline_clients: [],
		accounting: { available: false, source: 'none', totals: {}, today: {}, daily: { dates: [], by_mac: {} } },
		cpu_cores: 4, cpu_percent: 15,
		memory: { total: 536870912, free: 256000000 },
		temperatures: { cpu: 53.0, wifi: 61.5 },
		features: {
			offload: { enabled: true, mode: 'nss', label: 'NSS 硬件加速' },
			congestion: { enabled: true, algo: 'bbr', label: 'BBR 拥塞控制' },
			fullcone: { enabled: true, label: 'FullCone NAT' }
		},
		radios: [],
		ports: [],
		usb_ports: [],
		settings: { interval: 30, overseas_ip_enabled: true, overseas_ip_url: 'https://ip.xxd.workers.dev/' }
	};

	const inst = dashboard.mount(root, {
		initialSnapshot: baseSnap,
		snapshot: async () => baseSnap,
		fetchFn: async (_url, opts) => {
			lastSignal = opts && opts.signal;
			if (failOverseas)
				throw new Error('network unreachable');
			return {
				ok: true,
				status: 200,
				json: async () => ({ clientIp: longIpv6, country: 'US', colo: 'SJC', asOrganization: 'CloudNet', asn: 13335 })
			};
		}
	});

	try {
		await new Promise(r => setTimeout(r, 20));

		// 1. Multi-WAN partial offline banner + WAN switcher pills
		const banner = root.findOne(e => e.classList.contains('nd-status-banner'));
		assert.equal(banner.classList.contains('is-warn'), true, 'partial WAN offline shows amber is-warn banner');
		assert.match(banner.textContent, /部分线路离线/);
		assert.match(banner.textContent, /WAN2/);

		const wanPills = root.findAll(e => e.classList.contains('nd-wan-pill'));
		assert.equal(wanPills.length, 2, '2 WAN switcher pills rendered');
		wanPills[1].click();
		const wanPillsAfter = root.findAll(e => e.classList.contains('nd-wan-pill'));
		assert.equal(wanPillsAfter[1].classList.contains('is-active'), true, 'switched to WAN2');
		assert.match(root.findOne(e => e.classList.contains('nd-netinfo-card')).textContent, /DHCP 自动/);

		// 2. High-connection pool (>80%) renders danger progress bar
		const connFill = root.findOne(e => e.classList.contains('nd-progress-fill'));
		assert.equal(connFill.classList.contains('is-danger'), true, '>=80% connections shows danger bar');

		// 3. Overseas unreachable degrades cleanly without crashing; domestic stays visible
		const exitCard = root.findOne(e => e.classList.contains('nd-kpi-exit'));
		assert.match(exitCard.textContent, /112\.94\.4\.58/);
		assert.match(exitCard.textContent, /不可达/);

		// 4. Recovery on refresh + long IPv6 full-address copy
		failOverseas = false;
		root.findOne(e => e.classList.contains('nd-exit-refresh')).click();
		await new Promise(r => setTimeout(r, 20));
		const ovsBtn = exitCard.findAll(e => e.classList.contains('nd-exit-ip-btn'))[1];
		assert.equal(ovsBtn.dataset.fullIp, longIpv6, 'stores full IPv6 on dataset.fullIp');
		ovsBtn.click();
		await new Promise(r => setTimeout(r, 10));
		assert.equal(getCopied(), longIpv6, 'copies untruncated full IPv6');

		// 5. Complete WAN offline renders is-down banner and 未联网
		inst.applySnapshot({
			...baseSnap,
			wan: { name: 'wan', label: 'WAN', role: 'wan', up: false, proto: 'pppoe', dns: [] },
			wans: [{ name: 'wan', label: 'WAN', role: 'wan', up: false, proto: 'pppoe', dns: [] }],
			public_ip: null
		});
		assert.equal(banner.classList.contains('is-down'), true, 'all WAN down shows is-down banner');
		assert.match(exitCard.findAll(e => e.classList.contains('nd-exit-ip-btn'))[0].textContent, /未联网/);
	} finally {
		inst.destroy();
	}

	// 6. Verify destroy() aborts an in-flight overseas request cleanly
	let abortObserved = false;
	const root2 = document.createElement('div');
	body.appendChild(root2);
	const inst2 = dashboard.mount(root2, {
		initialSnapshot: baseSnap,
		snapshot: async () => baseSnap,
		fetchFn: (_url, opts) => new Promise((_resolve, reject) => {
			if (opts && opts.signal) {
				if (opts.signal.aborted) {
					abortObserved = true;
					reject(new Error('aborted'));
					return;
				}
				opts.signal.addEventListener('abort', () => {
					abortObserved = true;
					reject(new Error('aborted'));
				});
			}
		})
	});
	await new Promise(r => setTimeout(r, 5));
	inst2.destroy();
	assert.equal(abortObserved, true, 'destroy() aborts pending overseas fetch');
});
