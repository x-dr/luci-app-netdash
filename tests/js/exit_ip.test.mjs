import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLuciModule } from './luci_loader.mjs';

const exitIp = loadLuciModule('netdash.exit_ip');

test('isValidDisplayIp accepts IPv4 and IPv6 and rejects whitespace/control chars', () => {
	assert.equal(exitIp.isValidDisplayIp('112.94.4.58'), true);
	assert.equal(exitIp.isValidDisplayIp('2605:52c0:1:bd2::1'), true);
	assert.equal(exitIp.isValidDisplayIp('2605:52c0:1:bd2:abcd:ef01:2345:6789'), true);
	assert.equal(exitIp.isValidDisplayIp('bad value'), false);
	assert.equal(exitIp.isValidDisplayIp('1.1.1.1\nrm -rf'), false);
	assert.equal(exitIp.isValidDisplayIp(''), false);
	assert.equal(exitIp.isValidDisplayIp(null), false);
});

test('parseOverseasResponse parses Cloudflare worker JSON (IPv6 + country·colo + org)', () => {
	const parsed = exitIp.parseOverseasResponse({
		clientIp: '2605:52c0:1:bd2:1234:5678:9abc:def0',
		country: 'US',
		region: 'California',
		city: 'Los Angeles',
		colo: 'LAX',
		asOrganization: 'DMIT Cloud Services',
		asn: 906
	});
	assert.equal(parsed.ip, '2605:52c0:1:bd2:1234:5678:9abc:def0');
	assert.equal(parsed.tag, 'US·LAX');
	assert.match(parsed.detail, /DMIT Cloud Services \(AS906\)/);
	assert.match(parsed.detail, /US \/ California \/ Los Angeles/);
});

test('parseOverseasResponse falls back to country·city when colo absent', () => {
	const parsed = exitIp.parseOverseasResponse({
		clientIp: '45.88.12.34',
		country: 'JP',
		city: 'Tokyo',
		asOrganization: 'Example Net'
	});
	assert.equal(parsed.ip, '45.88.12.34');
	assert.equal(parsed.tag, 'JP·Tokyo');
	assert.equal(exitIp.parseOverseasResponse({}), null);
});

test('fetchOverseasIp handles success, HTTP errors, timeout, and abort cleanly', async () => {
	const okRes = await exitIp.fetchOverseasIp('https://ip.xxd.workers.dev/', {
		fetchFn: async () => ({
			ok: true,
			status: 200,
			json: async () => ({ clientIp: '1.2.3.4', country: 'SG', colo: 'SIN' })
		})
	});
	assert.equal(okRes.ok, true);
	assert.equal(okRes.ip, '1.2.3.4');
	assert.equal(okRes.tag, 'SG·SIN');

	const failRes = await exitIp.fetchOverseasIp('https://ip.xxd.workers.dev/', {
		fetchFn: async () => ({ ok: false, status: 503 })
	});
	assert.equal(failRes.ok, false);
	assert.equal(failRes.error, '不可达');

	const timeoutRes = await exitIp.fetchOverseasIp('https://ip.xxd.workers.dev/', {
		timeoutMs: 25,
		fetchFn: (_url, { signal }) => new Promise((_resolve, reject) => {
			signal.addEventListener('abort', () => reject(new Error('aborted')));
		})
	});
	assert.equal(timeoutRes.ok, false);
	assert.equal(timeoutRes.error, '查询超时');

	const ext = new AbortController();
	ext.abort();
	const abortRes = await exitIp.fetchOverseasIp('https://ip.xxd.workers.dev/', {
		signal: ext.signal,
		fetchFn: () => Promise.reject(new Error('aborted'))
	});
	assert.equal(abortRes.ok, false);
	assert.equal(abortRes.aborted, true);
});
