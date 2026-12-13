'use strict';

import { is_fake_ip, is_private_ipv4, is_link_local_ipv6, compress_ipv6 } from './iputil.uc';

// Connection flow graph aggregation: LAN devices -> remote targets / Fake-IP with per-flow live rates.

const ACTIVE_RATE_TIER = 4096;

const WELL_KNOWN_IPS = {
	'223.5.5.5': 'AliDNS',
	'223.6.6.6': 'AliDNS',
	'2400:3200:0000:0000:0000:0000:0000:0001': 'AliDNS',
	'119.29.29.29': 'DNSPod',
	'119.28.28.28': 'DNSPod',
	'114.114.114.114': '114DNS',
	'114.114.115.115': '114DNS',
	'180.76.76.76': 'BaiduDNS',
	'8.8.8.8': 'Google DNS',
	'8.8.4.4': 'Google DNS',
	'2001:4860:4860:0000:0000:0000:0000:8888': 'Google DNS',
	'2001:4860:4860:0000:0000:0000:0000:8844': 'Google DNS',
	'1.1.1.1': 'Cloudflare DNS',
	'1.0.0.1': 'Cloudflare DNS',
	'2606:4700:4700:0000:0000:0000:0000:1111': 'Cloudflare DNS',
	'2606:4700:4700:0000:0000:0000:0000:1001': 'Cloudflare DNS',
	'9.9.9.9': 'Quad9 DNS',
	'208.67.222.222': 'OpenDNS',
	'208.67.220.220': 'OpenDNS'
};

const WELL_KNOWN_SERVICES = {
	'tcp:22': 'SSH',
	'tcp:53': 'DNS',
	'udp:53': 'DNS',
	'tcp:80': 'HTTP',
	'udp:123': 'NTP',
	'tcp:443': 'HTTPS',
	'udp:443': 'QUIC',
	'tcp:445': 'SMB',
	'tcp:853': 'DoT',
	'tcp:1883': 'MQTT',
	'tcp:3389': 'RDP',
	'tcp:5353': 'mDNS',
	'udp:5353': 'mDNS',
	'tcp:7890': 'Proxy',
	'tcp:7893': 'Proxy',
	'tcp:8080': 'HTTP-Alt',
	'tcp:8443': 'HTTPS-Alt'
};

function round_num(x) {
	if (x == null || x != x || x <= 0)
		return 0;
	return int(x + 0.5);
}

function service_label(proto, port) {
	if (port == null)
		return uc(proto ?? '');
	let k = lc(proto ?? '') + ':' + port;
	return WELL_KNOWN_SERVICES[k] ?? (uc(proto ?? '') + ':' + port);
}

function classify_remote_scope(remote_canon, router_ips, ip_map) {
	if (type(remote_canon) != 'string' || !length(remote_canon))
		return 'wan';

	if (index(remote_canon, ':') >= 0) {
		let s = lc(remote_canon);
		if (s == '0000:0000:0000:0000:0000:0000:0000:0001' || s == '::1' || substr(s, 0, 2) == 'ff')
			return 'noise';
		if (router_ips && router_ips[remote_canon])
			return 'router';
		if (ip_map && ip_map[remote_canon])
			return 'lan';
		let p2 = substr(s, 0, 2);
		if (p2 == 'fc' || p2 == 'fd' || is_link_local_ipv6(s))
			return 'lan';
		return 'wan';
	}

	let parts = split(remote_canon, '.');
	if (length(parts) == 4) {
		let a = +parts[0];
		if (a == 127 || a >= 224 || remote_canon == '0.0.0.0')
			return 'noise';
	}
	if (router_ips && router_ips[remote_canon])
		return 'router';
	if (ip_map && ip_map[remote_canon])
		return 'lan';
	if (is_fake_ip(remote_canon))
		return 'fakeip';
	if (is_private_ipv4(remote_canon))
		return 'lan';
	return 'wan';
}

function target_group_key(remote_canon, remote_disp, remote_port, group_by) {
	if (group_by == 'ip_port') {
		let disp = remote_port != null ? (remote_disp + ':' + remote_port) : remote_disp;
		return {
			key: remote_canon + '|' + (remote_port ?? ''),
			display: disp,
			filter_q: disp
		};
	}
	if (group_by == 'subnet') {
		if (index(remote_canon, ':') < 0) {
			let parts = split(remote_canon, '.');
			if (length(parts) == 4) {
				let prefix = parts[0] + '.' + parts[1] + '.' + parts[2] + '.';
				let disp = prefix + '0/24';
				return { key: disp, display: disp, filter_q: prefix };
			}
		} else {
			let groups = split(remote_canon, ':');
			if (length(groups) >= 3) {
				let g3 = slice(groups, 0, 3);
				let canon_net = join(':', g3) + '::/48';
				let comp = compress_ipv6(join(':', g3) + ':0000:0000:0000:0000:0000');
				let disp = comp + '/48';
				let fq = join(':', map(g3, g => sprintf('%x', hex(g)))) + ':';
				return { key: canon_net, display: disp, filter_q: fq };
			}
		}
	}
	return {
		key: remote_canon,
		display: remote_disp,
		filter_q: remote_disp
	};
}

function resolve_target_label(remote_canon, target_display, scope, group_by, ip_map, hosts_map, remote_port) {
	if (group_by == 'subnet') {
		return {
			label: target_display,
			sublabel: scope == 'lan' ? '内网网段' : (scope == 'fakeip' ? 'Fake-IP 网段' : '外网网段')
		};
	}

	let label = target_display;
	let sublabel = scope == 'fakeip' ? 'Fake-IP' : (scope == 'lan' ? '内网主机' : '');

	if (scope == 'router') {
		label = '路由器自身';
		sublabel = target_display;
	} else if (ip_map && ip_map[remote_canon]?.name) {
		label = ip_map[remote_canon].name;
		sublabel = target_display;
	} else if (WELL_KNOWN_IPS[remote_canon]) {
		label = WELL_KNOWN_IPS[remote_canon];
		sublabel = target_display;
	} else if (hosts_map && hosts_map[remote_canon]) {
		label = hosts_map[remote_canon];
		sublabel = target_display;
	}

	if (group_by == 'ip_port' && label != target_display && remote_port != null)
		label = label + ':' + remote_port;

	return { label, sublabel };
}

function parse_rate_state_tsv(raw) {
	if (type(raw) != 'string' || !length(raw))
		return null;
	let lines = split(raw, '\n');
	if (!length(lines))
		return null;
	let hdr = split(trim(lines[0]), '\t');
	if (length(hdr) < 2)
		return null;
	let mono = +hdr[0];
	if (mono != mono || mono <= 0)
		return null;
	let truncated = hdr[1] == '1';
	let flows = {};
	for (let i = 1; i < length(lines); i++) {
		let line = lines[i];
		if (!length(line))
			continue;
		let cols = split(line, '\t');
		if (length(cols) < 3)
			continue;
		flows[cols[0]] = [+cols[1] || 0, +cols[2] || 0];
	}
	return { mono, truncated, flows };
}

function serialize_rate_state_tsv(mono, truncated, flows) {
	let lines = [sprintf('%.3f\t%d', mono ?? 0, truncated ? 1 : 0)];
	for (let fkey, pair in (flows ?? {})) {
		let rx = pair[0] || 0;
		let tx = pair[1] || 0;
		if (rx > 0 || tx > 0)
			push(lines, sprintf('%s\t%d\t%d', fkey, rx, tx));
	}
	return join('\n', lines) + '\n';
}

function compute_single_flow_rate(fkey, rx, tx, prev_flows, prev_truncated, dt) {
	let r = rx || 0;
	let t = tx || 0;
	let pf = prev_flows ? prev_flows[fkey] : null;
	let drx = 0, dtx = 0;
	if (pf) {
		drx = r >= pf[0] ? (r - pf[0]) : r;
		dtx = t >= pf[1] ? (t - pf[1]) : t;
	} else if (!prev_truncated) {
		drx = r <= 536870912 ? r : 0;
		dtx = t <= 536870912 ? t : 0;
	}
	return [drx / dt, dtx / dt];
}

function record_service(svc_map, proto, port, label) {
	let lbl = label || service_label(proto, port);
	if (!length(lbl))
		return;
	let key = (proto ?? '') + '|' + (port ?? '') + '|' + lbl;
	if (!svc_map[key])
		svc_map[key] = { label: lbl, port, proto, count: 0 };
	svc_map[key].count++;
}

function top_services(svc_map, limit) {
	let list = values(svc_map);
	sort(list, (a, b) => {
		if (b.count != a.count) return b.count - a.count;
		return (a.label ?? '') < (b.label ?? '') ? -1 : ((a.label ?? '') > (b.label ?? '') ? 1 : 0);
	});
	return length(list) > limit ? slice(list, 0, limit) : list;
}

function compare_by_metric(a, b, metric) {
	if (metric == 'rate') {
		let ah = (a.bps ?? 0) >= ACTIVE_RATE_TIER ? 1 : 0;
		let bh = (b.bps ?? 0) >= ACTIVE_RATE_TIER ? 1 : 0;
		if (bh != ah) return bh - ah;
		if (ah && b.bps != a.bps) return b.bps - a.bps;
	} else if (metric == 'bytes') {
		if ((b.bytes ?? 0) != (a.bytes ?? 0)) return (b.bytes ?? 0) - (a.bytes ?? 0);
	}
	if ((b.count ?? 0) != (a.count ?? 0)) return (b.count ?? 0) - (a.count ?? 0);
	if ((b.established ?? 0) != (a.established ?? 0)) return (b.established ?? 0) - (a.established ?? 0);
	if ((b.bytes ?? 0) != (a.bytes ?? 0)) return (b.bytes ?? 0) - (a.bytes ?? 0);
	return (a.id ?? '') < (b.id ?? '') ? -1 : ((a.id ?? '') > (b.id ?? '') ? 1 : 0);
}

function create_graph_accumulator(opts) {
	opts = opts ?? {};
	let group_by = opts.group_by ?? 'ip';
	let requested_scope = opts.scope == 'all' ? 'all' : 'external';
	let weight = opts.weight ?? 'rate';
	let router_ips = opts.router_ips ?? {};
	let ip_map = opts.ip_map ?? {};
	let hosts_map = opts.hosts_map ?? {};
	let single_device = !!opts.single_device;
	let max_devices = +(opts.max_devices ?? 12);
	let max_targets = +(opts.max_targets ?? (single_device ? 16 : 12));

	let hidden_noise = 0;
	let has_external = false;
	let left_map = {};
	let right_map = {};
	let edge_map = {};
	let scope_cache = {};
	let tgt_cache = {};
	let fallback_flows = requested_scope == 'external' ? [] : null;

	function resolve_scope(remote_canon) {
		let s = scope_cache[remote_canon];
		if (!s) {
			s = classify_remote_scope(remote_canon, router_ips, ip_map);
			scope_cache[remote_canon] = s;
		}
		return s;
	}

	function resolve_tgt(remote_canon, remote_disp, remote_port) {
		let ck = group_by == 'ip_port' ? (remote_canon + '|' + (remote_port ?? '')) : remote_canon;
		let t = tgt_cache[ck];
		if (!t) {
			t = target_group_key(remote_canon, remote_disp, remote_port, group_by);
			tgt_cache[ck] = t;
		}
		return t;
	}

	function ingest(f, fscope) {
		let tgt = resolve_tgt(f.remote_canon, f.remote_disp, f.remote_port);
		let tkey = tgt.key;

		let ln = left_map[f.dev_key];
		if (!ln) {
			ln = {
				id: f.dev_key,
				name: f.dev_name,
				ip: f.dev_ip,
				mac: f.dev_mac,
				icon: f.dev_icon,
				is_router: !!f.is_router,
				count: 0, tcp: 0, udp: 0, established: 0,
				bytes: 0, rx_bps: 0, tx_bps: 0, bps: 0,
				targets_set: {}
			};
			left_map[f.dev_key] = ln;
		}
		ln.count++;
		if (f.proto == 'tcp') ln.tcp++;
		else if (f.proto == 'udp') ln.udp++;
		if (f.state_group == 'established') ln.established++;
		ln.bytes += (f.bytes ?? 0);
		ln.rx_bps += (f.rx_bps ?? 0);
		ln.tx_bps += (f.tx_bps ?? 0);
		ln.bps = ln.rx_bps + ln.tx_bps;
		ln.targets_set[tkey] = true;

		let rn = right_map[tkey];
		if (!rn) {
			let lbl = resolve_target_label(f.remote_canon, tgt.display, fscope, group_by, ip_map, hosts_map, f.remote_port);
			rn = {
				id: tkey,
				label: lbl.label,
				sublabel: lbl.sublabel,
				ip: f.remote_disp,
				scope: fscope,
				fake_ip: fscope == 'fakeip',
				filter_q: tgt.filter_q,
				count: 0, tcp: 0, udp: 0, established: 0,
				bytes: 0, rx_bps: 0, tx_bps: 0, bps: 0,
				devices_set: {}, services_map: {}, offload: 0
			};
			right_map[tkey] = rn;
		}
		rn.count++;
		if (f.proto == 'tcp') rn.tcp++;
		else if (f.proto == 'udp') rn.udp++;
		if (f.state_group == 'established') rn.established++;
		if (f.offload) rn.offload++;
		rn.bytes += (f.bytes ?? 0);
		rn.rx_bps += (f.rx_bps ?? 0);
		rn.tx_bps += (f.tx_bps ?? 0);
		rn.bps = rn.rx_bps + rn.tx_bps;
		rn.devices_set[f.dev_key] = true;
		record_service(rn.services_map, f.proto, f.remote_port, f.svc);

		let ekey = f.dev_key + '->' + tkey;
		let ed = edge_map[ekey];
		if (!ed) {
			ed = {
				id: ekey,
				source: f.dev_key,
				target: tkey,
				target_filter_q: tgt.filter_q,
				count: 0, tcp: 0, udp: 0, other: 0,
				established: 0, connecting: 0, closing: 0, offload: 0,
				bytes: 0, rx_bytes: 0, tx_bytes: 0,
				rx_bps: 0, tx_bps: 0, bps: 0,
				services_map: {}
			};
			edge_map[ekey] = ed;
		}
		ed.count++;
		if (f.proto == 'tcp') ed.tcp++;
		else if (f.proto == 'udp') ed.udp++;
		else ed.other++;
		if (f.state_group == 'established') ed.established++;
		else if (f.state_group == 'closing') ed.closing++;
		else if (f.state_group == 'connecting') ed.connecting++;
		if (f.offload) ed.offload++;
		ed.bytes += (f.bytes ?? 0);
		ed.rx_bytes += (f.rx_bytes ?? 0);
		ed.tx_bytes += (f.tx_bytes ?? 0);
		ed.rx_bps += (f.rx_bps ?? 0);
		ed.tx_bps += (f.tx_bps ?? 0);
		ed.bps = ed.rx_bps + ed.tx_bps;
		record_service(ed.services_map, f.proto, f.remote_port, f.svc);
	}

	function add(f) {
		let fscope = f.scope ?? resolve_scope(f.remote_canon);
		if (fscope == 'noise') {
			hidden_noise++;
			return;
		}
		if (requested_scope == 'external') {
			if (fscope == 'wan' || fscope == 'fakeip') {
				if (!has_external) {
					has_external = true;
					fallback_flows = null;
				}
				ingest(f, fscope);
			} else if (!has_external && fallback_flows != null && length(fallback_flows) < 512) {
				push(fallback_flows, [f, fscope]);
			}
			return;
		}
		ingest(f, fscope);
	}

	function finish(extra) {
		extra = extra ?? {};
		let effective_scope = requested_scope;
		if (requested_scope == 'external' && !has_external && fallback_flows != null && length(fallback_flows) > 0) {
			effective_scope = 'all';
			for (let pair in fallback_flows)
				ingest(pair[0], pair[1]);
			fallback_flows = null;
		}

		let all_edges = values(edge_map);
		let has_rate = false;
		let has_any_bytes = false;
		for (let ed in all_edges) {
			if (ed.bps >= 128) has_rate = true;
			if (ed.bytes > 0) has_any_bytes = true;
		}

		let sort_metric = 'count';
		if (weight == 'rate' && has_rate) sort_metric = 'rate';
		else if (weight == 'bytes' && has_any_bytes) sort_metric = 'bytes';

		let all_left = values(left_map);
		let all_right = values(right_map);

		sort(all_left, (a, b) => compare_by_metric(a, b, sort_metric));
		sort(all_right, (a, b) => compare_by_metric(a, b, sort_metric));
		sort(all_edges, (a, b) => compare_by_metric(a, b, sort_metric));

		let kept_left = single_device
			? all_left
			: (length(all_left) > max_devices ? slice(all_left, 0, max_devices) : all_left);
		let kept_right = length(all_right) > max_targets ? slice(all_right, 0, max_targets) : all_right;

		let left_set = {};
		for (let ln in kept_left) left_set[ln.id] = true;
		let right_set = {};
		for (let rn in kept_right) right_set[rn.id] = true;

		// Ensure each kept left node retains at least one visible target
		let has_vis = {};
		let best_for_left = {};
		for (let ed in all_edges) {
			if (!left_set[ed.source]) continue;
			if (!best_for_left[ed.source]) best_for_left[ed.source] = ed;
			if (right_set[ed.target]) has_vis[ed.source] = true;
		}
		for (let ln in kept_left) {
			if (has_vis[ln.id]) continue;
			let be = best_for_left[ln.id];
			if (be && right_map[be.target] && !right_set[be.target] && length(kept_right) < max_targets + 4) {
				right_set[be.target] = true;
				push(kept_right, right_map[be.target]);
			}
		}

		// Minimize Bezier edge crossings via 1-pass weighted barycenter ordering of right nodes
		if (length(kept_left) > 1 && length(kept_right) > 1) {
			let left_idx = {};
			for (let i = 0; i < length(kept_left); i++)
				left_idx[kept_left[i].id] = i;
			let orig_rank = {};
			for (let i = 0; i < length(kept_right); i++)
				orig_rank[kept_right[i].id] = i;
			let bary_sum = {};
			let bary_w = {};
			for (let ed in all_edges) {
				if (!left_set[ed.source] || !right_set[ed.target]) continue;
				let li = left_idx[ed.source];
				let w = (ed.bps >= 128 ? (10.0 + ed.bps / 1024.0) : 1.0) + (ed.count ?? 1) * 0.25;
				bary_sum[ed.target] = (bary_sum[ed.target] ?? 0.0) + li * w;
				bary_w[ed.target] = (bary_w[ed.target] ?? 0.0) + w;
			}
			let bary_val = {};
			for (let rn in kept_right) {
				let tw = bary_w[rn.id] ?? 0.0;
				bary_val[rn.id] = tw > 0.0 ? (bary_sum[rn.id] / tw) : 9999.0;
			}
			sort(kept_right, (a, b) => {
				let diff = bary_val[a.id] - bary_val[b.id];
				if (diff < -0.001) return -1;
				if (diff > 0.001) return 1;
				return orig_rank[a.id] - orig_rank[b.id];
			});
		}

		let nodes_left = map(kept_left, ln => ({
			id: ln.id,
			name: ln.name,
			ip: ln.ip,
			mac: ln.mac,
			icon: ln.icon,
			is_router: ln.is_router,
			count: ln.count,
			tcp: ln.tcp,
			udp: ln.udp,
			bytes: ln.bytes,
			rx_bps: round_num(ln.rx_bps),
			tx_bps: round_num(ln.tx_bps),
			bps: round_num(ln.bps),
			targets: length(keys(ln.targets_set))
		}));

		let nodes_right = map(kept_right, rn => ({
			id: rn.id,
			label: rn.label,
			sublabel: rn.sublabel,
			ip: rn.ip,
			scope: rn.scope,
			fake_ip: rn.fake_ip,
			filter_q: rn.filter_q,
			count: rn.count,
			tcp: rn.tcp,
			udp: rn.udp,
			bytes: rn.bytes,
			rx_bps: round_num(rn.rx_bps),
			tx_bps: round_num(rn.tx_bps),
			bps: round_num(rn.bps),
			devices: length(keys(rn.devices_set)),
			services: top_services(rn.services_map, 3),
			offload: rn.offload
		}));

		let links = [];
		for (let ed in all_edges) {
			if (!left_set[ed.source] || !right_set[ed.target])
				continue;
			let rx_r = round_num(ed.rx_bps);
			let tx_r = round_num(ed.tx_bps);
			let dir = 'idle';
			if (rx_r >= 128 || tx_r >= 128)
				dir = rx_r >= tx_r ? 'down' : 'up';
			let state = 'established';
			if (ed.established == 0 && ed.connecting > 0) state = 'connecting';
			else if (ed.established == 0 && ed.closing > 0) state = 'closing';

			push(links, {
				id: ed.id,
				source: ed.source,
				target: ed.target,
				target_filter_q: ed.target_filter_q,
				count: ed.count,
				tcp: ed.tcp,
				udp: ed.udp,
				established: ed.established,
				connecting: ed.connecting,
				closing: ed.closing,
				state,
				direction: dir,
				offload: ed.offload,
				bytes: ed.bytes,
				rx_bytes: ed.rx_bytes,
				tx_bytes: ed.tx_bytes,
				rx_bps: rx_r,
				tx_bps: tx_r,
				bps: rx_r + tx_r,
				services: top_services(ed.services_map, 2)
			});
		}

		return {
			left: nodes_left,
			right: nodes_right,
			links,
			meta: {
				group_by,
				scope: effective_scope,
				weight: sort_metric,
				rate_ready: !!extra.rate_ready,
				total_devices: length(all_left),
				total_targets: length(all_right),
				hidden_targets: max(0, length(all_right) - length(kept_right)),
				hidden_noise
			}
		};
	}

	return { add, finish };
}

export {
	WELL_KNOWN_IPS,
	service_label,
	classify_remote_scope,
	target_group_key,
	resolve_target_label,
	parse_rate_state_tsv,
	serialize_rate_state_tsv,
	compute_single_flow_rate,
	create_graph_accumulator
};
