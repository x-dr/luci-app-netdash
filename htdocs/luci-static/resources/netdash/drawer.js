'use strict';
'require baseclass';
'require netdash.core as core';
'require netdash.charts as charts';

// Right slide-over client detail drawer: Wi-Fi quality, 7-day bar chart, custom device editing, and in-place static IP binding.

var ICON_OPTIONS = [
	['auto', '自动识别'],
	['devices', '通用设备'],
	['laptop', '笔记本'],
	['phone', '手机'],
	['tablet', '平板'],
	['server', '服务器 / NAS'],
	['tv', '电视 / 主机'],
	['iot', '智能家居'],
	['router', '网络设备']
];

var ACCESS_OPTIONS = [
	['auto', '自动识别'],
	['wired', '有线'],
	['wifi', 'Wi-Fi'],
	['2.4g', 'Wi-Fi · 2.4 GHz'],
	['5g', 'Wi-Fi · 5 GHz'],
	['6g', 'Wi-Fi · 6 GHz']
];

function signalQuality(dbm) {
	if (dbm == null || !Number.isFinite(dbm)) return { label: '—', tone: 'muted' };
	if (dbm >= -55) return { label: '极佳', tone: 'ok' };
	if (dbm >= -67) return { label: '良好', tone: 'ok' };
	if (dbm >= -78) return { label: '一般', tone: 'warn' };
	return { label: '较弱', tone: 'danger' };
}

function renderDevice7DayChart(dates, series) {
	var W = 380, H = 112;
	var padL = 6, padR = 6, padT = 10, padB = 22;
	var plotW = W - padL - padR;
	var plotH = H - padT - padB;
	var baseY = padT + plotH;

	var items = Array.isArray(series) && series.length ? series : [[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0]];
	var lbls = Array.isArray(dates) && dates.length === items.length
		? dates
		: items.map(function(_, i) { return 'D-' + (items.length - 1 - i); });

	var maxV = 0;
	items.forEach(function(pair) {
		var rx = Number(pair[0] || 0);
		var tx = Number(pair[1] || 0);
		if (rx > maxV) maxV = rx;
		if (tx > maxV) maxV = tx;
	});
	var yMax = charts.niceMax(maxV, 1048576);
	var slotW = plotW / items.length;
	var barW = Math.max(5, Math.min(13, slotW * 0.34));
	var gap = 2;

	var children = [
		core.svgEl('line', { 'x1': padL, 'x2': W - padR, 'y1': baseY, 'y2': baseY, 'class': 'nd-grid-line' })
	];

	items.forEach(function(pair, i) {
		var rx = Number(pair[0] || 0);
		var tx = Number(pair[1] || 0);
		var cx = padL + (i + 0.5) * slotW;
		var rxH = rx > 0 ? Math.max(2, (rx / yMax) * plotH) : 0;
		var txH = tx > 0 ? Math.max(2, (tx / yMax) * plotH) : 0;
		if (rxH > 0) {
			children.push(core.svgEl('rect', {
				'x': (cx - barW - gap / 2).toFixed(1),
				'y': (baseY - rxH).toFixed(1),
				'width': barW.toFixed(1),
				'height': rxH.toFixed(1),
				'rx': '2',
				'class': 'nd-bar is-down'
			}, [core.svgEl('title', {}, lbls[i] + ' 下载 ' + core.formatBytes(rx))]));
		}
		if (txH > 0) {
			children.push(core.svgEl('rect', {
				'x': (cx + gap / 2).toFixed(1),
				'y': (baseY - txH).toFixed(1),
				'width': barW.toFixed(1),
				'height': txH.toFixed(1),
				'rx': '2',
				'class': 'nd-bar is-up'
			}, [core.svgEl('title', {}, lbls[i] + ' 上传 ' + core.formatBytes(tx))]));
		}
		children.push(core.svgEl('text', {
			'x': cx.toFixed(1),
			'y': H - 5,
			'text-anchor': 'middle',
			'class': 'nd-axis-text' + (i === items.length - 1 ? ' is-current' : '')
		}, i === items.length - 1 ? '今天' : core.formatShortDate(lbls[i])));
	});

	return core.svgEl('svg', {
		'class': 'nd-mini-chart-svg',
		'viewBox': '0 0 ' + W + ' ' + H,
		'role': 'img',
		'aria-label': '该设备近 7 天流量柱状图'
	}, children);
}

function createClientDrawer(api) {
	api = api || {};
	var el = core.el;
	var currentClient = null;
	var currentSnap = null;
	var staticInfo = null;
	var busy = false;

	var titleEl = el('h1', { 'id': 'nd-drawer-title', 'class': 'nd-drawer-title', 'text': '终端详情' });
	var subMacBtn = el('button', {
		'type': 'button',
		'class': 'nd-drawer-mac',
		'onclick': function() {
			if (!currentClient || !currentClient.mac) return;
			core.copyText(currentClient.mac).then(function(ok) {
				core.showToast(ok ? ('已复制 MAC：' + currentClient.mac) : '复制失败', ok ? 'ok' : 'error');
			});
		}
	});
	var closeBtn = el('button', {
		'type': 'button',
		'class': 'nd-dialog-close',
		'aria-label': '关闭终端详情',
		'onclick': function() { core.closeDialog(dialogEl); }
	}, [core.icon('close', 18)]);

	var bodyEl = el('div', { 'class': 'nd-drawer-body' });
	var connJumpBtn = el('button', {
		'type': 'button',
		'class': 'nd-btn is-primary',
		'onclick': function() {
			if (!currentClient) return;
			var filterTarget = currentClient.ip || currentClient.mac;
			core.closeDialog(dialogEl);
			if (typeof api.onOpenConnections === 'function')
				api.onOpenConnections({ ip: filterTarget });
		}
	});
	var footerEl = el('div', { 'class': 'nd-drawer-foot' }, [connJumpBtn]);

	var dialogEl = el('dialog', {
		'class': 'nd-drawer',
		'aria-labelledby': 'nd-drawer-title'
	}, [
		el('div', { 'class': 'nd-drawer-head' }, [
			el('div', { 'class': 'nd-drawer-head-info' }, [titleEl, subMacBtn]),
			closeBtn
		]),
		bodyEl,
		footerEl
	]);

	core.enhanceDialog(dialogEl, function() {
		currentClient = null;
		staticInfo = null;
	});

	function makeCopyRow(label, val) {
		return el('div', { 'class': 'nd-kv-row' }, [
			el('span', { 'class': 'nd-kv-k', 'text': label }),
			val
				? el('button', {
					'type': 'button',
					'class': 'nd-copy-val',
					'text': val,
					'title': val + '（点击复制）',
					'onclick': function() {
						core.copyText(val).then(function(ok) {
							core.showToast(ok ? ('已复制 ' + label + '：' + val) : '复制失败', ok ? 'ok' : 'error');
						});
					}
				})
				: el('span', { 'class': 'nd-info-muted', 'text': '—' })
		]);
	}

	function renderBody() {
		if (!currentClient) return;
		var c = currentClient;
		var snap = currentSnap || {};
		var acc = snap.accounting || {};
		var mac = String(c.mac || '').toLowerCase();
		var dailyDates = (acc.daily && acc.daily.dates) || (snap.traffic_stats && snap.traffic_stats.dates) || [];
		var dailySeries = (acc.daily && acc.daily.by_mac && acc.daily.by_mac[mac]) || null;
		var todayObj = (acc.today && acc.today[mac]) || null;
		var totalObj = (acc.totals && acc.totals[mac]) || null;
		var rateObj = (acc.rates && acc.rates[mac]) || null;

		var todayBytes = todayObj ? ((Number(todayObj.rx) || 0) + (Number(todayObj.tx) || 0)) : (c._todayBytes || 0);
		var totalBytes = totalObj ? ((Number(totalObj.rx) || 0) + (Number(totalObj.tx) || 0)) : (c._periodBytes || todayBytes);
		var rxRate = rateObj ? Number(rateObj.rx || 0) : (c._rxRate || 0);
		var txRate = rateObj ? Number(rateObj.tx || 0) : (c._txRate || 0);

		titleEl.textContent = c.name || c.mac;
		subMacBtn.textContent = c.mac + (c.ip ? (' · ' + c.ip) : '');
		connJumpBtn.textContent = '查看该设备连接' + (c.conns != null ? (' (' + c.conns + ')') : '');

		bodyEl.textContent = '';

		// 1. Live rate & traffic summary tiles
		bodyEl.appendChild(el('div', { 'class': 'nd-drawer-metrics' }, [
			el('div', { 'class': 'nd-mini-stat' }, [
				el('span', { 'class': 'nd-mini-k', 'text': '实时下载 / 上传' }),
				el('strong', { 'class': 'nd-mini-v' }, [
					el('span', { 'class': 'is-down', 'text': '↓ ' + core.formatRate(rxRate) }),
					el('span', { 'class': 'nd-mini-sep', 'text': ' / ' }),
					el('span', { 'class': 'is-up', 'text': '↑ ' + core.formatRate(txRate) })
				])
			]),
			el('div', { 'class': 'nd-mini-stat' }, [
				el('span', { 'class': 'nd-mini-k', 'text': '今日 / ' + (acc.period || '近 7 天') }),
				el('strong', { 'class': 'nd-mini-v', 'text': core.formatBytes(todayBytes) + ' / ' + core.formatBytes(totalBytes) })
			])
		]));

		// 2. 7-day device traffic bar chart
		bodyEl.appendChild(el('section', { 'class': 'nd-drawer-sec' }, [
			el('div', { 'class': 'nd-drawer-sec-head' }, [
				el('h2', { 'text': '近 7 天流量趋势' }),
				el('span', { 'class': 'nd-info-muted', 'text': '橙: 下载 · 蓝: 上传' })
			]),
			renderDevice7DayChart(dailyDates, dailySeries)
		]));

		// 3. Wi-Fi quality card (when wireless info available)
		if (c.wireless) {
			var w = c.wireless;
			var sq = signalQuality(w.signal);
			var specParts = [];
			if (w.mhz) specParts.push(w.mhz + ' MHz');
			if (w.nss) specParts.push(w.nss + '×' + w.nss + ' MIMO');
			if (w.band) specParts.push(w.band);

			bodyEl.appendChild(el('section', { 'class': 'nd-drawer-sec' }, [
				el('div', { 'class': 'nd-drawer-sec-head' }, [
					el('h2', { 'text': '无线连接质量' }),
					w.ssid ? el('span', { 'class': 'nd-info-muted', 'text': w.ssid }) : null
				]),
				el('div', { 'class': 'nd-wifi-grid' }, [
					el('div', { 'class': 'nd-wifi-box' }, [
						el('span', { 'class': 'nd-mini-k', 'text': '信号强度' }),
						el('div', { 'class': 'nd-wifi-val-row' }, [
							el('strong', { 'text': w.signal != null ? (w.signal + ' dBm') : '—' }),
							el('span', { 'class': 'nd-pill-tone is-' + sq.tone, 'text': sq.label })
						]),
						el('span', { 'class': 'nd-mini-sub', 'text': w.noise != null ? ('底噪 ' + w.noise + ' dBm') : '—' })
					]),
					el('div', { 'class': 'nd-wifi-box' }, [
						el('span', { 'class': 'nd-mini-k', 'text': '无线规格' }),
						el('strong', { 'text': w.wifi_gen || w.band || 'Wi-Fi' }),
						el('span', { 'class': 'nd-mini-sub', 'text': specParts.join(' · ') || '—' })
					]),
					el('div', { 'class': 'nd-wifi-box' }, [
						el('span', { 'class': 'nd-mini-k', 'text': '物理协商速率' }),
						el('strong', { 'text': w.rx_rate != null ? ('↓ ' + w.rx_rate + ' Mbps') : '—' }),
						el('span', { 'class': 'nd-mini-sub', 'text': w.tx_rate != null ? ('↑ ' + w.tx_rate + ' Mbps') : '—' })
					]),
					el('div', { 'class': 'nd-wifi-box' }, [
						el('span', { 'class': 'nd-mini-k', 'text': '活跃连接' }),
						el('strong', { 'text': (c.conns || 0) + ' 条' }),
						el('span', {
							'class': 'nd-mini-sub',
							'text': c.dhcp_expires != null ? ('DHCP 剩余 ' + core.formatDuration(c.dhcp_expires)) : (w.connected_time != null ? ('已连 ' + core.formatDuration(w.connected_time)) : '—')
						})
					])
				])
			]));
		}

		// 4. Network info
		bodyEl.appendChild(el('section', { 'class': 'nd-drawer-sec' }, [
			el('div', { 'class': 'nd-drawer-sec-head' }, [el('h2', { 'text': '网络信息' })]),
			el('div', { 'class': 'nd-kv-list' }, [
				makeCopyRow('IPv4 地址', c.ip),
				makeCopyRow('IPv6 地址', c.ipv6),
				makeCopyRow('MAC 地址', c.mac),
				el('div', { 'class': 'nd-kv-row' }, [
					el('span', { 'class': 'nd-kv-k', 'text': '地址分配' }),
					el('span', { 'class': 'nd-kv-v', 'text': c.dhcp_static ? 'DHCP 静态绑定' : 'DHCP 动态分配' })
				])
			])
		]));

		// 5. Custom Device Name / Icon / Access form
		var nameInput = el('input', {
			'type': 'text',
			'class': 'nd-input',
			'maxlength': '48',
			'placeholder': c.hostname || c.mac,
			'value': c.custom_name || ''
		});
		var iconSelect = el('select', { 'class': 'nd-input' }, ICON_OPTIONS.map(function(p) {
			return el('option', { 'value': p[0], 'text': p[1], 'selected': (c.icon || 'auto') === p[0] });
		}));
		var accessSelect = el('select', { 'class': 'nd-input' }, ACCESS_OPTIONS.map(function(p) {
			return el('option', { 'value': p[0], 'text': p[1], 'selected': (c.custom_access || 'auto') === p[0] });
		}));
		var devForm = el('form', {
			'class': 'nd-form',
			'onsubmit': function(ev) {
				ev.preventDefault();
				if (busy || typeof api.deviceSave !== 'function') return;
				busy = true;
				api.deviceSave(c.mac, nameInput.value.trim(), iconSelect.value, accessSelect.value).then(function(res) {
					busy = false;
					if (res && res.ok) {
						core.showToast('设备信息已保存');
						if (typeof api.onChanged === 'function') api.onChanged();
					} else {
						core.showToast((res && res.error) || '保存设备信息失败', 'error');
					}
				}, function() {
					busy = false;
					core.showToast('保存设备信息失败', 'error');
				});
			}
		}, [
			el('div', { 'class': 'nd-field' }, [
				el('label', { 'text': '自定义设备名' }),
				nameInput
			]),
			el('div', { 'class': 'nd-field-row' }, [
				el('div', { 'class': 'nd-field' }, [
					el('label', { 'text': '设备图标' }),
					iconSelect
				]),
				el('div', { 'class': 'nd-field' }, [
					el('label', { 'text': '接入方式覆盖' }),
					accessSelect
				])
			]),
			el('div', { 'class': 'nd-form-actions' }, [
				el('button', { 'type': 'submit', 'class': 'nd-btn is-primary', 'text': '保存备注' })
			])
		]);

		bodyEl.appendChild(el('section', { 'class': 'nd-drawer-sec' }, [
			el('div', { 'class': 'nd-drawer-sec-head' }, [el('h2', { 'text': '设备备注与图标' })]),
			devForm
		]));

		// 6. In-place DHCP Static IP Allocation
		var binding = (staticInfo && staticInfo.binding) || { bound: !!c.dhcp_static, ip: c.ip || '', name: c.hostname || '' };
		var suggested = (staticInfo && staticInfo.suggested_ip) || binding.ip || c.ip || '';
		var subnetHint = (staticInfo && staticInfo.lan_subnet) ? ('所属网段：' + staticInfo.lan_subnet) : '分配后需设备重连或续约生效';

		var ipInput = el('input', {
			'type': 'text',
			'class': 'nd-input',
			'required': true,
			'pattern': '^((25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)$',
			'placeholder': '例如 192.168.1.100',
			'value': binding.bound ? binding.ip : suggested,
			'aria-describedby': 'nd-sip-hint'
		});
		var hostInput = el('input', {
			'type': 'text',
			'class': 'nd-input',
			'maxlength': '48',
			'placeholder': '可选，如 MacBook-Pro',
			'value': binding.name || (c.hostname && c.hostname !== c.mac ? c.hostname : '')
		});
		var sipErr = el('div', { 'class': 'nd-field-err', 'text': '请输入有效的 IPv4 地址（如 192.168.1.100）' });

		var sipActions = [
			el('button', { 'type': 'submit', 'class': 'nd-btn is-primary', 'text': '保存并生效' })
		];
		if (binding.bound) {
			sipActions.unshift(el('button', {
				'type': 'button',
				'class': 'nd-btn is-danger',
				'text': '取消静态绑定',
				'onclick': function() {
					if (busy || typeof api.staticIpSave !== 'function') return;
					busy = true;
					api.staticIpSave({ mac: c.mac, action: 'delete' }).then(function(res) {
						busy = false;
						if (res && res.ok) {
							core.showToast('已解绑静态 IP 并重载 DHCP');
							c.dhcp_static = false;
							loadStaticIp(c.mac);
							if (typeof api.onChanged === 'function') api.onChanged();
						} else {
							core.showToast((res && res.error) || '解绑失败', 'error');
						}
					}, function() {
						busy = false;
						core.showToast('解绑静态 IP 失败', 'error');
					});
				}
			}));
		}

		var sipForm = el('form', {
			'class': 'nd-form',
			'onsubmit': function(ev) {
				ev.preventDefault();
				if (busy || typeof api.staticIpSave !== 'function') return;
				var ipVal = ipInput.value.trim();
				if (!/^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(ipVal)) {
					core.showToast('请输入有效的 IPv4 地址', 'error');
					return;
				}
				busy = true;
				api.staticIpSave({
					mac: c.mac,
					action: 'save',
					ip: ipVal,
					name: hostInput.value.trim()
				}).then(function(res) {
					busy = false;
					if (res && res.ok) {
						core.showToast('静态 IP ' + ipVal + ' 已生效');
						c.dhcp_static = true;
						loadStaticIp(c.mac);
						if (typeof api.onChanged === 'function') api.onChanged();
					} else {
						core.showToast((res && res.error) || '分配静态 IP 失败', 'error');
					}
				}, function() {
					busy = false;
					core.showToast('分配静态 IP 失败', 'error');
				});
			}
		}, [
			el('div', { 'class': 'nd-field' }, [
				el('label', { 'text': '静态 IPv4 地址' }),
				el('span', { 'id': 'nd-sip-hint', 'class': 'nd-field-hint', 'text': subnetHint }),
				ipInput,
				sipErr
			]),
			el('div', { 'class': 'nd-field' }, [
				el('label', { 'text': 'DHCP 主机名（可选）' }),
				hostInput
			]),
			el('div', { 'class': 'nd-form-actions' }, sipActions)
		]);

		bodyEl.appendChild(el('section', { 'class': 'nd-drawer-sec' }, [
			el('div', { 'class': 'nd-drawer-sec-head' }, [
				el('h2', { 'text': '静态 IP 分配' }),
				el('span', {
					'class': 'nd-pill-tone ' + (binding.bound ? 'is-ok' : 'is-muted'),
					'text': binding.bound ? '已绑定' : '动态租约'
				})
			]),
			sipForm
		]));
	}

	function loadStaticIp(mac) {
		if (typeof api.staticIpGet !== 'function')
			return;
		api.staticIpGet(mac).then(function(res) {
			if (!currentClient || currentClient.mac !== mac)
				return;
			if (res && res.ok) {
				staticInfo = res;
				renderBody();
			}
		}, function() {});
	}

	function open(client, snap) {
		currentClient = Object.assign({}, client);
		currentSnap = snap || null;
		staticInfo = null;
		renderBody();
		core.openDialog(dialogEl);
		loadStaticIp(currentClient.mac);
	}

	function destroy() {
		core.closeDialog(dialogEl);
		if (dialogEl.parentNode)
			dialogEl.remove();
	}

	return {
		el: dialogEl,
		open: open,
		close: function() { core.closeDialog(dialogEl); },
		destroy: destroy
	};
}

return baseclass.extend({
	signalQuality: signalQuality,
	renderDevice7DayChart: renderDevice7DayChart,
	createClientDrawer: createClientDrawer
});
