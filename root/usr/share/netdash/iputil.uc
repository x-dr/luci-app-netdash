'use strict';

// IPv4/IPv6 validation, public/private/Fake-IP classification, canonicalization, and MAC normalization.

function parse_ipv4_octets(raw) {
	if (type(raw) != 'string')
		return null;
	let s = trim(raw);
	let m = match(s, /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (!m)
		return null;
	let out = [];
	for (let i = 1; i <= 4; i++) {
		let tok = m[i];
		if (length(tok) > 1 && substr(tok, 0, 1) == '0')
			return null;
		let v = +tok;
		if (v < 0 || v > 255)
			return null;
		push(out, v);
	}
	return out;
}

function is_valid_ipv4(raw) {
	return parse_ipv4_octets(raw) != null;
}

function ipv4_to_int(raw) {
	let o = parse_ipv4_octets(raw);
	if (!o)
		return null;
	return ((o[0] * 256 + o[1]) * 256 + o[2]) * 256 + o[3];
}

function int_to_ipv4(n) {
	if (type(n) != 'int' || n < 0 || n > 4294967295)
		return null;
	let a = (n >> 24) & 255;
	let b = (n >> 16) & 255;
	let c = (n >> 8) & 255;
	let d = n & 255;
	return sprintf('%d.%d.%d.%d', a, b, c, d);
}

function ipv4_in_cidr(ip, base, prefix) {
	let ip_n = ipv4_to_int(ip);
	let base_n = ipv4_to_int(base);
	if (ip_n == null || base_n == null || type(prefix) != 'int' || prefix < 0 || prefix > 32)
		return false;
	if (prefix == 0)
		return true;
	let shift = 32 - prefix;
	return (ip_n >> shift) == (base_n >> shift);
}

function is_fake_ip(raw) {
	let o = parse_ipv4_octets(raw);
	if (!o)
		return false;
	// 198.18.0.0/15 (RFC 2544 benchmarking / transparent proxy Fake-IP pool)
	return o[0] == 198 && (o[1] == 18 || o[1] == 19);
}

function is_public_ipv4(raw) {
	let o = parse_ipv4_octets(raw);
	if (!o)
		return false;
	let a = o[0], b = o[1], c = o[2];

	if (a == 0) return false;                                   // 0.0.0.0/8
	if (a == 10) return false;                                  // 10.0.0.0/8 (RFC 1918)
	if (a == 100 && b >= 64 && b <= 127) return false;          // 100.64.0.0/10 (CGNAT)
	if (a == 127) return false;                                 // 127.0.0.0/8 (loopback)
	if (a == 169 && b == 254) return false;                     // 169.254.0.0/16 (link-local)
	if (a == 172 && b >= 16 && b <= 31) return false;           // 172.16.0.0/12 (RFC 1918)
	if (a == 192 && b == 0 && c == 0) return false;             // 192.0.0.0/24 (IETF)
	if (a == 192 && b == 0 && c == 2) return false;             // 192.0.2.0/24 (TEST-NET-1)
	if (a == 192 && b == 168) return false;                     // 192.168.0.0/16 (RFC 1918)
	if (a == 198 && (b == 18 || b == 19)) return false;         // 198.18.0.0/15 (Fake-IP)
	if (a == 198 && b == 51 && c == 100) return false;          // 198.51.100.0/24 (TEST-NET-2)
	if (a == 203 && b == 0 && c == 113) return false;           // 203.0.113.0/24 (TEST-NET-3)
	if (a >= 224) return false;                                 // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved

	return true;
}

function is_private_ipv4(raw) {
	return is_valid_ipv4(raw) && !is_public_ipv4(raw);
}

function expand_ipv6(raw) {
	if (type(raw) != 'string')
		return null;
	let s = lc(trim(raw));
	if (!length(s) || index(s, ':') < 0)
		return null;

	// Strip optional %zone or /prefix
	let pct = index(s, '%');
	if (pct >= 0)
		s = substr(s, 0, pct);
	let slash = index(s, '/');
	if (slash >= 0)
		s = substr(s, 0, slash);

	// Convert trailing embedded IPv4 (e.g. ::ffff:192.168.1.1) into 2 hex groups
	let v4m = match(s, /^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
	if (v4m) {
		let o = parse_ipv4_octets(v4m[2]);
		if (!o)
			return null;
		s = sprintf('%s%04x:%04x', v4m[1], (o[0] << 8) | o[1], (o[2] << 8) | o[3]);
	}

	let parts = split(s, '::');
	if (length(parts) > 2)
		return null;

	let left = length(parts[0]) ? split(parts[0], ':') : [];
	let right = (length(parts) == 2 && length(parts[1])) ? split(parts[1], ':') : [];
	let groups = [];

	if (length(parts) == 1) {
		if (length(left) != 8)
			return null;
		groups = left;
	} else {
		let missing = 8 - length(left) - length(right);
		if (missing < 1)
			return null;
		for (let g in left)
			push(groups, g);
		for (let i = 0; i < missing; i++)
			push(groups, '0');
		for (let g in right)
			push(groups, g);
	}

	if (length(groups) != 8)
		return null;

	let out = [];
	for (let g in groups) {
		if (!match(g, /^[0-9a-f]{1,4}$/))
			return null;
		while (length(g) < 4)
			g = '0' + g;
		push(out, g);
	}
	return join(':', out);
}

function compress_ipv6(raw) {
	let exp = expand_ipv6(raw);
	if (!exp)
		return type(raw) == 'string' ? trim(raw) : '';
	let nums = map(split(exp, ':'), g => sprintf('%x', hex(g)));

	// RFC 5952: replace longest contiguous run of >= 2 zero groups with '::' (leftmost on tie)
	let best_start = -1, best_len = 0;
	let cur_start = -1, cur_len = 0;
	for (let i = 0; i < 8; i++) {
		if (nums[i] == '0') {
			if (cur_start < 0)
				cur_start = i;
			cur_len++;
			if (cur_len > best_len) {
				best_start = cur_start;
				best_len = cur_len;
			}
		} else {
			cur_start = -1;
			cur_len = 0;
		}
	}
	if (best_len < 2)
		return join(':', nums);

	let pre = join(':', slice(nums, 0, best_start));
	let post = join(':', slice(nums, best_start + best_len));
	return pre + '::' + post;
}

function is_global_ipv6(raw) {
	let exp = expand_ipv6(raw);
	if (!exp)
		return false;
	// 2000::/3 global unicast range (first hex nibble 2 or 3)
	let first = substr(exp, 0, 1);
	return first == '2' || first == '3';
}

function is_link_local_ipv6(raw) {
	let exp = expand_ipv6(raw);
	if (!exp)
		return false;
	// fe80::/10 => first 10 bits are 1111111010 => 0xfe80..0xfebf
	let head = hex(substr(exp, 0, 4));
	return head >= 0xfe80 && head <= 0xfebf;
}

function canon_ip(raw) {
	if (type(raw) != 'string')
		return '';
	let s = trim(raw);
	let slen = length(s);
	if (!slen)
		return '';
	if (index(s, ':') < 0)
		return s;
	// Fast path for already-expanded lowercase IPv6 from /proc/net/nf_conntrack
	if (slen == 39 &&
		substr(s, 4, 1) == ':' && substr(s, 9, 1) == ':' &&
		substr(s, 14, 1) == ':' && substr(s, 19, 1) == ':' &&
		substr(s, 24, 1) == ':' && substr(s, 29, 1) == ':' &&
		substr(s, 34, 1) == ':' &&
		match(s, /^[0-9a-f]{4}(:[0-9a-f]{4}){7}$/))
		return s;
	return expand_ipv6(s) ?? lc(s);
}

function format_display_ip(raw) {
	if (type(raw) != 'string')
		return '';
	let s = trim(raw);
	if (index(s, ':') >= 0)
		return compress_ipv6(s);
	return s;
}

function normalize_mac(raw) {
	if (type(raw) != 'string')
		return null;
	let s = lc(replace(trim(raw), /-/g, ':'));
	if (!match(s, /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/))
		return null;
	return s;
}

export {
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
};
