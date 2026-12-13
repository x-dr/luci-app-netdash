'use strict';

import {
	parse_domestic_ip_response,
	is_safe_http_url,
	probe_domestic_ip,
	DEFAULT_DOMESTIC_URLS
} from '../../root/usr/share/netdash/public_ip.uc';

function assert_eq(actual, expected, msg) {
	if (actual !== expected) {
		print('ASSERTION FAILED: ' + msg + ' (got=' + sprintf('%J', actual) + ', expected=' + sprintf('%J', expected) + ')\n');
		exit(1);
	}
}

// 1. Bilibili getIpInfo parsing
let bili_body = '{"code":0,"message":"0","data":{"addr":"112.94.4.58","country":"中国","province":"广东省","city":"深圳市","isp":"中国联通"}}';
let r_bili = parse_domestic_ip_response(bili_body, DEFAULT_DOMESTIC_URLS[0]);
assert_eq(r_bili.ip, '112.94.4.58', 'bili ip');
assert_eq(r_bili.location, '广东·联通', 'bili compact location');
assert_eq(r_bili.source, 'bilibili', 'bili source');

// 2. Tencent ip2city parsing
let qq_body = '{"ip":"113.108.11.22","province":"广东省","city":"广州市"}';
let r_qq = parse_domestic_ip_response(qq_body, DEFAULT_DOMESTIC_URLS[1]);
assert_eq(r_qq.ip, '113.108.11.22', 'qq ip');
assert_eq(r_qq.location, '广东·广州', 'qq compact location');
assert_eq(r_qq.source, 'tencent', 'qq source');

// 3. Municipality dedupe (上海 / 上海)
let sh_body = '{"ip":"101.88.12.34","province":"上海市","city":"上海市"}';
let r_sh = parse_domestic_ip_response(sh_body, DEFAULT_DOMESTIC_URLS[1]);
assert_eq(r_sh.location, '上海', 'deduped municipality');

// 4. Plain-text fallback skips private/Fake-IP and picks first public IPv4
let txt_body = 'proxy=198.18.0.2 lan=192.168.1.1 cgnat=100.64.5.6 real=183.60.83.19';
let r_txt = parse_domestic_ip_response(txt_body, 'https://ip.example.cn/plain');
assert_eq(r_txt.ip, '183.60.83.19', 'plain text skips private/fake/cgnat');
assert_eq(r_txt.source, 'ip.example.cn', 'custom hostname source');

// 5. Rejects Fake-IP or CGNAT in JSON
assert_eq(parse_domestic_ip_response('{"code":0,"data":{"addr":"198.18.0.5"}}', DEFAULT_DOMESTIC_URLS[0]), null, 'fake-ip rejected');
assert_eq(parse_domestic_ip_response('{"ip":"100.64.10.20"}', DEFAULT_DOMESTIC_URLS[1]), null, 'cgnat rejected');

// 6. Safe URL validation
assert_eq(is_safe_http_url('https://api.live.bilibili.com/xlive/web-room/v1/index/getIpInfo'), true, 'bili url valid');
assert_eq(is_safe_http_url("https://evil.com/';id;"), false, 'shell injection rejected');
assert_eq(is_safe_http_url('file:///etc/passwd'), false, 'non-http rejected');

// 7. Short-circuit when WAN already holds public IPv4
let fetch_calls = 0;
let r_direct = probe_domestic_ip({
	now: 1700000000,
	wan: { ip: '112.94.4.58', device: 'pppoe-wan', bypass: false },
	prev_cache: null,
	fetch_fn: () => { fetch_calls++; return { ok: false, body: '' }; }
});
assert_eq(r_direct.ok, true, 'direct ok');
assert_eq(r_direct.ip, '112.94.4.58', 'direct ip');
assert_eq(r_direct.method, 'wan_direct', 'wan_direct method');
assert_eq(fetch_calls, 0, 'no external fetch when WAN is already public');

// 8. Primary fails (Bilibili returns Fake-IP / error) -> automatic fallback to Tencent
let tried = [];
let r_fb = probe_domestic_ip({
	now: 1700000100,
	wan: { ip: '100.64.1.10', device: 'pppoe-wan', bypass: false },
	urls: DEFAULT_DOMESTIC_URLS,
	prev_cache: null,
	fetch_fn: (url, dev) => {
		push(tried, url);
		if (index(url, 'bilibili') >= 0)
			return { ok: true, body: '{"code":0,"data":{"addr":"198.18.0.9"}}', method: 'curl_iface' };
		return { ok: true, body: qq_body, method: 'curl_direct' };
	}
});
assert_eq(length(tried), 2, 'tried both sources');
assert_eq(r_fb.ok, true, 'fallback succeeded');
assert_eq(r_fb.ip, '113.108.11.22', 'fallback ip');
assert_eq(r_fb.source, 'tencent', 'fallback source tencent');
assert_eq(r_fb.wan_ip, '100.64.1.10', 'wan_ip recorded');

// 9. Transient failure preserves previous valid cache for same WAN IP
let prev_valid = {
	ok: true,
	ip: '112.94.4.58',
	location: '广东·联通',
	detail: '中国 广东省 深圳市 中国联通',
	source: 'bilibili',
	method: 'curl_iface',
	time: 1700000000,
	wan_ip: '100.64.1.10',
	device: 'pppoe-wan'
};
let r_keep = probe_domestic_ip({
	now: 1700000500,
	wan: { ip: '100.64.1.10', device: 'pppoe-wan', bypass: false },
	urls: DEFAULT_DOMESTIC_URLS,
	prev_cache: prev_valid,
	fetch_fn: () => ({ ok: false, body: '' })
});
assert_eq(r_keep.ok, false, 'transient fail ok=false');
assert_eq(r_keep.ip, '112.94.4.58', 'cached ip preserved for same WAN IP');
assert_eq(r_keep.location, '广东·联通', 'cached location preserved');
assert_eq(r_keep.last_attempt, 1700000500, 'last_attempt recorded');

// 10. Failure on DIFFERENT WAN IP does NOT reuse stale IP from previous connection
let r_drop = probe_domestic_ip({
	now: 1700000600,
	wan: { ip: '100.64.2.99', device: 'pppoe-wan', bypass: false },
	urls: DEFAULT_DOMESTIC_URLS,
	prev_cache: prev_valid,
	fetch_fn: () => ({ ok: false, body: '' })
});
assert_eq(r_drop.ip, null, 'stale cache dropped when WAN IP changed');

print('ALL_PUBLIC_IP_TESTS_PASSED\n');
