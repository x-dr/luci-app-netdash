'use strict';

import {
	clean_board_model,
	parse_cpu_stat,
	calc_cpu_percent,
	pick_cpu_temperature,
	pick_wifi_temperatures,
	detect_features,
	parse_swconfig_links
} from '../../root/usr/share/netdash/hardware.uc';

function assert_eq(actual, expected, msg) {
	if (actual !== expected) {
		print('ASSERTION FAILED: ' + msg + ' (got=' + sprintf('%J', actual) + ', expected=' + sprintf('%J', expected) + ')\n');
		exit(1);
	}
}

// 1. Board model cleanup
assert_eq(clean_board_model({ model: 'Qihoo 360V6' }), 'Qihoo 360V6', 'clean ARM model');
assert_eq(clean_board_model({ model: 'Default string Default string', system: 'Intel N100' }), 'Intel N100', 'strip x86 DMI junk');
assert_eq(clean_board_model({ model: 'To be filled by O.E.M.', hostname: 'SoftRouter' }), 'SoftRouter', 'fallback hostname');

// 2. CPU stat & percentage
let st1 = parse_cpu_stat('cpu  1000 0 500 8500 0 0 0 0\ncpu0 500 0 250 4250 0 0 0 0\ncpu1 500 0 250 4250 0 0 0 0\n');
let st2 = parse_cpu_stat('cpu  1200 0 600 9200 0 0 0 0\ncpu0 600 0 300 4600 0 0 0 0\ncpu1 600 0 300 4600 0 0 0 0\n');
assert_eq(st1.cores, 2, '2 cores');
assert_eq(calc_cpu_percent(st2.ticks, st1.ticks), 30.0, '30.0% cpu usage');

// 3. CPU temperature priority (ARM NSS/tsens, x86 k10temp/coretemp over bogus acpitz)
assert_eq(
	pick_cpu_temperature([
		{ type: 'acpitz', temp: 56000 },
		{ type: 'nss-top-thermal', temp: 61500 },
		{ type: 'cpu-thermal', temp: 63200 }
	], []),
	63.2,
	'prefers cpu/nss over acpitz'
);
assert_eq(
	pick_cpu_temperature(
		[{ type: 'acpitz', temp: 56000 }],
		[{ name: 'coretemp', inputs: [{ label: 'Core 0', temp: 41000 }, { label: 'Package id 0', temp: 44500 }] }]
	),
	44.5,
	'x86 coretemp Package preferred over bogus acpitz'
);
assert_eq(
	pick_cpu_temperature([{ type: 'acpitz', temp: 50000 }], []),
	50.0,
	'acpitz used only as last resort'
);
assert_eq(pick_cpu_temperature([], []), null, 'no sensor -> null');

// 4. Wi-Fi temperature (ath11k on 360V6, mt7915, no Wi-Fi)
let wt_ath11k = pick_wifi_temperatures([], [{ name: 'ath11k_hwmon', label: 'ath11k_hwmon', temp: 54000 }], []);
assert_eq(wt_ath11k.wifi, 54.0, 'ath11k hwmon detected');
assert_eq(length(wt_ath11k.wifi_details), 1, '1 wifi sensor');

let wt_ieee = pick_wifi_temperatures([{ name: 'phy0', label: 'Wi-Fi (phy0)', temp: 52500 }, { name: 'phy1', label: 'Wi-Fi (phy1)', temp: 58000 }], [], []);
assert_eq(wt_ieee.wifi, 58.0, 'max across phys');
assert_eq(pick_wifi_temperatures([], [], []).wifi, null, 'no wifi sensor -> null');

// 5. Feature detection priority: QCA NSS/ECM > MTK HNAT > nftables HW > SFE > SW > off
let f_nss = detect_features({
	ecm_loaded: true,
	qca_nss_drv: true,
	ecm_front_end_selection: 0,
	fw_sw: false,
	congestion_algo: 'bbr',
	fw_fc: true
});
assert_eq(f_nss.offload.enabled, true, 'nss enabled');
assert_eq(f_nss.offload.mode, 'nss', 'nss mode');
assert_eq(f_nss.offload.label, 'NSS 硬件加速', 'nss label');
assert_eq(f_nss.congestion.enabled, true, 'bbr enabled');
assert_eq(f_nss.congestion.algo, 'bbr', 'bbr algo');
assert_eq(f_nss.fullcone.enabled, true, 'fullcone enabled');

let f_ecm_sfe = detect_features({
	ecm_loaded: true,
	qca_nss_drv: false,
	ecm_front_end_selection: 2,
	congestion_algo: 'cubic'
});
assert_eq(f_ecm_sfe.offload.mode, 'sfe', 'ecm sfe-only mode');
assert_eq(f_ecm_sfe.congestion.enabled, false, 'cubic not bbr');

let f_hnat = detect_features({ hnat_hook: 'enabled' });
assert_eq(f_hnat.offload.mode, 'hw', 'mtk hnat mode');
assert_eq(f_hnat.offload.label, 'MTK HNAT 硬件加速', 'mtk hnat label');

let f_hw = detect_features({ fw_hw: true, hw_flows: true });
assert_eq(f_hw.offload.mode, 'hw', 'nft hw offload');
assert_eq(f_hw.offload.hw_flows, true, 'hw_flows flag set');

let f_sfe = detect_features({ sfe_mod: true });
assert_eq(f_sfe.offload.mode, 'sfe', 'sfe module detected');

let f_sw = detect_features({ fw_sw: true });
assert_eq(f_sw.offload.mode, 'sw', 'nft sw offload');

let f_off = detect_features({ ta_has_fp: true, ta_fp: 'none', fw_hw: true });
assert_eq(f_off.offload.enabled, false, 'turboacc explicit none overrides stale fw_hw');
assert_eq(f_off.offload.mode, 'off', 'off mode');

// 6. swconfig parser
let sw_links = parse_swconfig_links(
	'Port 0:\n\tlink: port:0 link:up speed:1000baseT full-duplex\n' +
	'Port 1:\n\tlink: port:1 link:down\n' +
	'Port 2:\n\tlink: port:2 link:up speed:2500baseT full-duplex\n'
);
assert_eq(sw_links[0].up, true, 'port 0 up');
assert_eq(sw_links[0].speed, 1000, 'port 0 1000M');
assert_eq(sw_links[0].duplex, 'full', 'port 0 full');
assert_eq(sw_links[1].up, false, 'port 1 down');
assert_eq(sw_links[2].speed, 2500, 'port 2 2.5G');

print('ALL_HARDWARE_TESTS_PASSED\n');
