'use strict';

import {
	is_valid_ipv4,
	ipv4_to_int,
	int_to_ipv4,
	ipv4_in_cidr,
	is_fake_ip,
	is_public_ipv4,
	is_private_ipv4,
	expand_ipv6,
	compress_ipv6,
	is_global_ipv6,
	is_link_local_ipv6,
	canon_ip,
	format_display_ip,
	normalize_mac
} from '../../root/usr/share/netdash/iputil.uc';

function assert_eq(actual, expected, msg) {
	if (actual !== expected) {
		print('ASSERTION FAILED: ' + msg + ' (got=' + sprintf('%J', actual) + ', expected=' + sprintf('%J', expected) + ')\n');
		exit(1);
	}
}

// 1. IPv4 validation & integer conversion
assert_eq(is_valid_ipv4('112.94.4.58'), true, 'valid public ipv4');
assert_eq(is_valid_ipv4('0.0.0.0'), true, 'valid zero ipv4');
assert_eq(is_valid_ipv4('255.255.255.255'), true, 'valid broadcast ipv4');
assert_eq(is_valid_ipv4('256.1.1.1'), false, 'octet > 255 rejected');
assert_eq(is_valid_ipv4('01.2.3.4'), false, 'leading zero octet rejected');
assert_eq(is_valid_ipv4('192.168.1'), false, '3 octets rejected');
assert_eq(is_valid_ipv4('192.168.1.1/24'), false, 'cidr suffix rejected');
assert_eq(is_valid_ipv4(null), false, 'null rejected');

assert_eq(int_to_ipv4(ipv4_to_int('192.168.1.1')), '192.168.1.1', 'roundtrip ipv4 int');
assert_eq(ipv4_in_cidr('192.168.1.42', '192.168.1.0', 24), true, 'in /24');
assert_eq(ipv4_in_cidr('192.168.2.42', '192.168.1.0', 24), false, 'not in /24');
assert_eq(ipv4_in_cidr('198.19.255.1', '198.18.0.0', 15), true, 'in 198.18/15');
assert_eq(ipv4_in_cidr('198.20.0.1', '198.18.0.0', 15), false, 'outside 198.18/15');

// 2. Public vs Private vs Fake-IP classification
assert_eq(is_fake_ip('198.18.0.1'), true, '198.18 is fake-ip');
assert_eq(is_fake_ip('198.19.255.254'), true, '198.19 is fake-ip');
assert_eq(is_fake_ip('198.20.0.1'), false, '198.20 is not fake-ip');

for (let pub in ['1.1.1.1', '8.8.8.8', '112.94.4.58', '172.32.0.1', '100.128.0.1', '198.20.0.1', '223.5.5.5']) {
	assert_eq(is_public_ipv4(pub), true, 'public: ' + pub);
	assert_eq(is_private_ipv4(pub), false, 'not private: ' + pub);
}

for (let priv in [
	'0.0.0.0', '10.0.0.1', '100.64.0.1', '100.127.255.254',
	'127.0.0.1', '169.254.1.1', '172.16.0.1', '172.31.255.254',
	'192.0.0.1', '192.0.2.1', '192.168.1.1',
	'198.18.0.1', '198.19.1.2', '198.51.100.1', '203.0.113.1',
	'224.0.0.1', '240.0.0.1', '255.255.255.255'
]) {
	assert_eq(is_public_ipv4(priv), false, 'non-public: ' + priv);
	assert_eq(is_private_ipv4(priv), true, 'private/reserved: ' + priv);
}

// 3. IPv6 expansion, RFC 5952 compression & global unicast
assert_eq(expand_ipv6('240e:390:4a10::1'), '240e:0390:4a10:0000:0000:0000:0000:0001', 'expand ipv6');
assert_eq(expand_ipv6('FE80::1%eth0'), 'fe80:0000:0000:0000:0000:0000:0000:0001', 'expand ipv6 with zone');
assert_eq(expand_ipv6('::ffff:192.168.1.1'), '0000:0000:0000:0000:0000:ffff:c0a8:0101', 'expand ipv4-mapped ipv6');
assert_eq(expand_ipv6('2001:db8::1::2'), null, 'double :: invalid');

assert_eq(compress_ipv6('240e:0390:4a10:0000:0000:0000:0000:0001'), '240e:390:4a10::1', 'compress ipv6');
assert_eq(compress_ipv6('2001:0db8:0000:0001:0001:0001:0001:0001'), '2001:db8:0:1:1:1:1:1', 'single 0 not compressed per RFC 5952');
assert_eq(compress_ipv6('2001:0db8:0000:0000:0001:0000:0000:0001'), '2001:db8::1:0:0:1', 'leftmost tie-break per RFC 5952');
assert_eq(compress_ipv6('0000:0000:0000:0000:0000:0000:0000:0001'), '::1', 'loopback compress');

assert_eq(is_global_ipv6('240e:390::1'), true, '240e is global');
assert_eq(is_global_ipv6('3fff::1'), true, '3xxx is global');
assert_eq(is_global_ipv6('fe80::1'), false, 'fe80 not global');
assert_eq(is_global_ipv6('fd00::1'), false, 'fd00 ULA not global');
assert_eq(is_global_ipv6('::1'), false, '::1 not global');
assert_eq(is_link_local_ipv6('fe80::1234'), true, 'fe80 is link-local');
assert_eq(is_link_local_ipv6('febf::1'), true, 'febf is link-local');
assert_eq(is_link_local_ipv6('fec0::1'), false, 'fec0 not link-local');

assert_eq(canon_ip('240E:390::1'), '240e:0390:0000:0000:0000:0000:0000:0001', 'canon_ip expands uppercase v6');
assert_eq(canon_ip('240e:0390:0000:0000:0000:0000:0000:0001'), '240e:0390:0000:0000:0000:0000:0000:0001', 'canon_ip fast path');
assert_eq(format_display_ip('240e:0390:0000:0000:0000:0000:0000:0001'), '240e:390::1', 'format_display_ip compresses v6');
assert_eq(format_display_ip(' 192.168.1.1 '), '192.168.1.1', 'format_display_ip trims v4');

// 4. MAC normalization
assert_eq(normalize_mac('AA:BB:CC:DD:EE:FF'), 'aa:bb:cc:dd:ee:ff', 'uppercase colon mac');
assert_eq(normalize_mac('AA-BB-CC-01-02-03'), 'aa:bb:cc:01:02:03', 'hyphen mac');
assert_eq(normalize_mac('invalid'), null, 'invalid mac');

print('ALL_IPUTIL_TESTS_PASSED\n');
