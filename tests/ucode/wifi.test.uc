'use strict';

import {
	freq_to_band,
	detect_wifi_gen,
	format_wifi_encryption,
	parse_cli_devices,
	parse_cli_info,
	parse_cli_assoclist,
	normalize_wifi_data,
	query_wireless
} from '../../root/usr/share/netdash/wifi.uc';

function assert_eq(actual, expected, msg) {
	if (actual !== expected) {
		print('ASSERTION FAILED: ' + msg + ' (got=' + sprintf('%J', actual) + ', expected=' + sprintf('%J', expected) + ')\n');
		exit(1);
	}
}

// 1. Frequency bands & Wi-Fi generations
assert_eq(freq_to_band(2437), '2.4 GHz', '2.4G band');
assert_eq(freq_to_band(5180), '5 GHz', '5G band');
assert_eq(freq_to_band(5955), '6 GHz', '6G band');

assert_eq(detect_wifi_gen({ rx: { eht: true } }), 'Wi-Fi 7', 'EHT -> Wi-Fi 7');
assert_eq(detect_wifi_gen({ tx: { he: true } }), 'Wi-Fi 6', 'HE -> Wi-Fi 6');
assert_eq(detect_wifi_gen({ rx: { vht: true } }), 'Wi-Fi 5', 'VHT -> Wi-Fi 5');
assert_eq(detect_wifi_gen({ tx: { ht: true } }), 'Wi-Fi 4', 'HT -> Wi-Fi 4');

// 2. Encryption formatting
assert_eq(format_wifi_encryption({ enabled: false }), '无加密', 'open wifi');
assert_eq(format_wifi_encryption({ enabled: true, wpa: [2], authentication: ['psk', 'sae'] }), 'WPA2/WPA3', 'mixed sae');
assert_eq(format_wifi_encryption({ enabled: true, wpa: [3], authentication: ['sae'] }), 'WPA3', 'wpa3');
assert_eq(format_wifi_encryption({ enabled: true, description: 'WPA2 PSK (CCMP)' }), 'WPA2', 'cli description');

// 3. CLI iwinfo parsing
let cli_devs = parse_cli_devices('phy0-ap0  ESSID: "Home-2.4G"\n          Access Point: AA:BB:CC:DD:EE:01\nmld-ap0   ESSID: "Home-MLO"\n');
assert_eq(length(cli_devs), 2, '2 cli devices');
assert_eq(cli_devs[0], 'phy0-ap0', 'first dev');
assert_eq(cli_devs[1], 'mld-ap0', 'mld dev');

let cli_info = parse_cli_info(
	'phy1-ap0  ESSID: "Home-5G"\n' +
	'          Access Point: AA:BB:CC:DD:EE:02\n' +
	'          Mode: Master  Channel: 36 (5.180 GHz)  HT Mode: HE160\n' +
	'          Tx-Power: 20 dBm\n' +
	'          Encryption: mixed WPA2/WPA3 PSK/SAE (CCMP)\n'
);
assert_eq(cli_info.ssid, 'Home-5G', 'cli ssid');
assert_eq(cli_info.mode, 'Master', 'cli mode');
assert_eq(cli_info.channel, 36, 'cli channel');
assert_eq(cli_info.frequency, 5180, 'cli freq');
assert_eq(cli_info.htmode, 'HE160', 'cli htmode');
assert_eq(cli_info.txpower, 20, 'cli txpower');

let cli_assoc = parse_cli_assoclist(
	'11:22:33:44:55:66  -52 dBm / -95 dBm (SNR 43)  10 ms ago\n' +
	'        RX: 2401.9 Mbit/s, HE-MCS 11, 160MHz, HE-NSS 2, 2 spatial streams\n' +
	'        TX: 2882.4 Mbit/s, EHT-MCS 13, 160MHz, 2 spatial streams\n'
);
assert_eq(length(cli_assoc), 1, '1 station');
assert_eq(cli_assoc[0].mac, '11:22:33:44:55:66', 'station mac');
assert_eq(cli_assoc[0].signal, -52, 'station signal');
assert_eq(cli_assoc[0].noise, -95, 'station noise');
assert_eq(cli_assoc[0].rx.he, true, 'rx he');
assert_eq(cli_assoc[0].rx.mhz, 160, 'rx mhz');
assert_eq(cli_assoc[0].rx.nss, 2, 'rx nss');
assert_eq(cli_assoc[0].tx.eht, true, 'tx eht');

// 4. Wi-Fi 7 MLD automatic CLI fallback
let ubus_calls = 0;
let res_mld = query_wireless(
	(obj, method) => { ubus_calls++; return {}; },
	'auto',
	{
		iwinfo_bin: '/usr/bin/iwinfo',
		has_mld: true,
		run_cmd: (cmd) => {
			if (index(cmd, ' info ') >= 0)
				return 'mld-ap0 ESSID: "Home-WiFi7"\n Mode: Master Channel: 36 (5.180 GHz) HT Mode: EHT160\n Encryption: WPA3 SAE\n';
			if (index(cmd, ' assoclist ') >= 0)
				return 'AA:BB:CC:11:22:33 -48 dBm / -96 dBm\n RX: 2882.4 Mbit/s, EHT-MCS 13, 160MHz, 2 spatial streams\n TX: 2882.4 Mbit/s, EHT-MCS 13, 160MHz, 2 spatial streams\n';
			return 'mld-ap0 ESSID: "Home-WiFi7"\n';
		}
	}
);
assert_eq(res_mld.mode, 'cli', 'auto switched to cli for mld');
assert_eq(ubus_calls, 0, 'never touched ubus iwinfo when mld detected');
assert_eq(length(res_mld.radios), 1, '1 mld radio');
assert_eq(res_mld.clients['aa:bb:cc:11:22:33'].wifi_gen, 'Wi-Fi 7', 'station detected as Wi-Fi 7');
assert_eq(res_mld.clients['aa:bb:cc:11:22:33'].rx_rate, 2882.4, 'rx rate Mbps');

// 5. No-WiFi x86 soft router graceful empty output
let res_nowifi = query_wireless(
	() => ({ devices: [] }),
	'auto',
	{ iwinfo_bin: null, has_mld: false }
);
assert_eq(res_nowifi.available, false, 'no wifi available');
assert_eq(res_nowifi.mode, 'none', 'mode none');
assert_eq(length(res_nowifi.radios), 0, '0 radios');

// 6. Radio sort order: main -> iot -> guest -> backhaul
let norm = normalize_wifi_data([
	{ device: 'phy1-ap2', info: { mode: 'Master', ssid: 'Home-Guest', frequency: 5180 }, assoc: [] },
	{ device: 'phy0-ap1', info: { mode: 'Master', ssid: 'bh_mesh', frequency: 5745 }, assoc: [] },
	{ device: 'phy0-ap0', info: { mode: 'Master', ssid: 'Home-IoT', frequency: 2412 }, assoc: [] },
	{ device: 'phy1-ap0', info: { mode: 'Master', ssid: 'Home', frequency: 5180 }, assoc: [] }
]);
assert_eq(norm.radios[0].ssid, 'Home', 'main first');
assert_eq(norm.radios[1].ssid, 'Home-IoT', 'iot second');
assert_eq(norm.radios[2].ssid, 'Home-Guest', 'guest third');
assert_eq(norm.radios[3].ssid, 'bh_mesh', 'backhaul last');

print('ALL_WIFI_TESTS_PASSED\n');
