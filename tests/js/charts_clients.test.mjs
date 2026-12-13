import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLuciModule } from './luci_loader.mjs';

const charts = loadLuciModule('netdash.charts');
const clients = loadLuciModule('netdash.clients');

test('charts.niceMax picks clean scale ceilings', () => {
	assert.equal(charts.niceMax(0, 1000), 1000);
	assert.equal(charts.niceMax(1300, 1000), 2000);
	assert.equal(charts.niceMax(48000000, 400000), 60000000);
	assert.equal(charts.niceMax(85000000, 400000), 100000000);
});

test('charts.buildSmoothPath & buildAreaPath clamp Y within plot bounds', () => {
	const pts = [
		{ x: 0, y: 200 },
		{ x: 50, y: 20 },
		{ x: 100, y: 200 },
		{ x: 150, y: 200 }
	];
	const line = charts.buildSmoothPath(pts, 10, 200);
	assert.ok(line.startsWith('M 0.0 200.0 C '));
	// Every cubic control point Y must stay within [10, 200] (never overshoot below baseline 200)
	const matches = [...line.matchAll(/C ([\d.-]+) ([\d.-]+), ([\d.-]+) ([\d.-]+), ([\d.-]+) ([\d.-]+)/g)];
	assert.equal(matches.length, 3);
	for (const m of matches) {
		for (const y of [Number(m[2]), Number(m[4]), Number(m[6])]) {
			assert.ok(y >= 10 && y <= 200, `Y out of bounds: ${y}`);
		}
	}
	const area = charts.buildAreaPath(line, pts, 200);
	assert.ok(area.endsWith(' L 150.0 200.0 L 0.0 200.0 Z'));
});

test('clients enrich, filter by band/query, and sort accurately', () => {
	const raw = [
		{ mac: 'aa:bb:cc:dd:ee:01', name: 'MacBook Pro', ip: '192.168.1.101', wireless: { band: '5 GHz', ssid: 'Home-5G' }, conns: 45 },
		{ mac: 'aa:bb:cc:dd:ee:02', name: 'NAS-Server', ip: '192.168.1.10', access: '有线', conns: 120 },
		{ mac: 'aa:bb:cc:dd:ee:03', name: 'SmartBulb', ip: '192.168.1.55', wireless: { band: '2.4 GHz', ssid: 'Home-IoT' }, conns: 3 }
	];
	const accounting = {
		rates: {
			'aa:bb:cc:dd:ee:01': { rx: 1400000, tx: 200000, h: [[1000, 200]] },
			'aa:bb:cc:dd:ee:02': { rx: 500000, tx: 100000, h: [[500, 100]] }
		},
		today: {
			'aa:bb:cc:dd:ee:01': { rx: 3000000, tx: 500000 },
			'aa:bb:cc:dd:ee:02': { rx: 9000000, tx: 1000000 }
		},
		totals: {
			'aa:bb:cc:dd:ee:01': { rx: 8000000, tx: 1000000 },
			'aa:bb:cc:dd:ee:02': { rx: 50000000, tx: 4000000 }
		}
	};

	const enriched = clients.enrichClients(raw, accounting);
	assert.equal(enriched[0]._bandKey, '5g');
	assert.equal(enriched[1]._bandKey, 'wired');
	assert.equal(enriched[2]._bandKey, '2.4g');

	// Default sort by live rate
	const byRate = clients.filterAndSortClients(enriched, { sortBy: 'rate' });
	assert.equal(byRate[0].name, 'MacBook Pro');
	assert.equal(byRate[1].name, 'NAS-Server');

	// Sort by traffic
	const byTraffic = clients.filterAndSortClients(enriched, { sortBy: 'traffic', trafficMode: 'today' });
	assert.equal(byTraffic[0].name, 'NAS-Server');

	// Sort by IP numeric order (.10 < .55 < .101)
	const byIp = clients.filterAndSortClients(enriched, { sortBy: 'ip' });
	assert.deepEqual(byIp.map(c => c.ip), ['192.168.1.10', '192.168.1.55', '192.168.1.101']);

	// Band filter
	const wiredOnly = clients.filterAndSortClients(enriched, { band: 'wired' });
	assert.deepEqual(wiredOnly.map(c => c.name), ['NAS-Server']);

	// Search by SSID
	const iotSearch = clients.filterAndSortClients(enriched, { query: 'home-iot' });
	assert.deepEqual(iotSearch.map(c => c.name), ['SmartBulb']);
});
