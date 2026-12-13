import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLuciModule } from './luci_loader.mjs';

const core = loadLuciModule('netdash.core');

test('isPublicIpv4 filters private, CGNAT, Fake-IP, and reserved ranges', () => {
	for (const ip of ['1.1.1.1', '8.8.8.8', '112.94.4.58', '223.5.5.5'])
		assert.equal(core.isPublicIpv4(ip), true, ip);

	for (const ip of [
		'0.0.0.0', '10.0.0.1', '100.64.0.1', '100.127.255.254',
		'127.0.0.1', '169.254.1.1', '172.16.0.1', '192.168.1.1',
		'198.18.0.1', '198.19.255.254', '198.51.100.1', '203.0.113.1',
		'224.0.0.1', '255.255.255.255', '01.2.3.4', '256.1.1.1', '::1', ''
	]) {
		assert.equal(core.isPublicIpv4(ip), false, ip);
	}
});

test('rateParts, formatRate, formatBytes, formatDuration, formatSpeed', () => {
	assert.deepEqual(core.rateParts(null), { num: '—', unit: '' });
	assert.deepEqual(core.rateParts(12500000), { num: '100.0', unit: 'Mbps' });
	assert.deepEqual(core.rateParts(250000000), { num: '2.00', unit: 'Gbps' });
	assert.deepEqual(core.rateParts(25000), { num: '200', unit: 'Kbps' });
	assert.equal(core.formatRate(1250000), '10.0 Mbps');

	assert.equal(core.formatBytes(null), '—');
	assert.equal(core.formatBytes(512), '512 B');
	assert.equal(core.formatBytes(2048), '2 KB');
	assert.equal(core.formatBytes(1048576 * 12.5), '12.5 MB');
	assert.equal(core.formatBytes(1073741824 * 5.1), '5.1 GB');

	assert.equal(core.formatDuration(435600), '5 天 1 小时');
	assert.equal(core.formatDuration(7500), '2 小时 5 分钟');
	assert.equal(core.formatDuration(30), '< 1 分钟');

	assert.equal(core.formatSpeed(2500), '2.5G');
	assert.equal(core.formatSpeed(1000), '1G');
	assert.equal(core.formatSpeed(100), '100M');
	assert.equal(core.formatSpeed(null), '未连接');
});

test('uplinkMeta, summarizeWans, and pickActiveWan handle single/multi-WAN and bypass', () => {
	const normal = core.uplinkMeta({ role: 'wan', up: true, proto: 'pppoe' });
	assert.equal(normal.status, '网络正常');
	assert.equal(normal.protoText, 'PPPoE 拨号');
	assert.equal(normal.ipLabel, 'WAN IPv4');

	const bypass = core.uplinkMeta({ role: 'lan', bypass: true, up: true, proto: 'static' });
	assert.equal(bypass.status, '旁路由 · 已联网');
	assert.equal(bypass.ipLabel, 'LAN IPv4');
	assert.equal(bypass.protoText, '旁路由');

	const partial = core.summarizeWans([
		{ name: 'wan1', label: 'WAN1', up: false },
		{ name: 'wan2', label: 'WAN2', up: true }
	]);
	assert.equal(partial.state, 'partial');
	assert.equal(partial.online, 1);
	assert.deepEqual(partial.offlineNames, ['WAN1']);
	assert.equal(partial.primary.name, 'wan2');

	assert.equal(core.pickActiveWan(partial.list, 'wan1').name, 'wan1');
	assert.equal(core.pickActiveWan(partial.list, 'missing').name, 'wan2');
});

test('mergeHistory, calcDeltaRate, calcCpu', () => {
	const merged = core.mergeHistory(
		[{ time: 50, rx: 1, tx: 2 }, { time: 900, rx: 10, tx: 20 }],
		[[900, 15, 25], [903, 30, 40], [897, 5, 6]],
		1000,
		900
	);
	assert.deepEqual(merged, [
		{ time: 897, rx: 5, tx: 6 },
		{ time: 900, rx: 15, tx: 25 },
		{ time: 903, rx: 30, tx: 40 }
	]);

	assert.equal(core.calcDeltaRate(40, 10, 3), 10);
	assert.equal(core.calcDeltaRate(10, 40, 3), null);
	assert.equal(core.calcCpu([1200, 0, 600, 9200, 0], [1000, 0, 500, 8500, 0]), 30.0);
});
