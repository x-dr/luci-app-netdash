'use strict';
'require baseclass';
'require netdash.core as core';

// Settings modal: WAN uplink, title, temperature layout, domestic/overseas exit IP options, and JSON backup/restore.

var DEFAULT_OVERSEAS_URL = 'https://ip.xxd.workers.dev/';

function isSafeHttpUrl(url) {
	if (typeof url !== 'string') return false;
	var u = url.trim();
	return /^https?:\/\/[A-Za-z0-9._:/?&=+%~-]+$/.test(u);
}

function triggerJsonDownload(filename, payloadObj) {
	var text = JSON.stringify(payloadObj, null, 2);
	if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
		var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
		var href = URL.createObjectURL(blob);
		var a = document.createElement('a');
		a.href = href;
		a.download = filename;
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(function() { URL.revokeObjectURL(href); }, 1000);
		return true;
	}
	return false;
}

function createSettingsModal(api) {
	api = api || {};
	var el = core.el;
	var busy = false;
	var currentSnap = null;

	var closeBtn = el('button', {
		'type': 'button',
		'class': 'nd-dialog-close',
		'aria-label': '关闭设置弹窗',
		'onclick': function() { core.closeDialog(dialogEl); }
	}, [core.icon('close', 18)]);

	var bodyEl = el('div', { 'class': 'nd-settings-body' });

	var dialogEl = el('dialog', {
		'class': 'nd-modal nd-settings-modal',
		'aria-labelledby': 'nd-settings-title'
	}, [
		el('div', { 'class': 'nd-modal-head' }, [
			el('div', { 'class': 'nd-modal-title-group' }, [
				core.icon('settings', 17, 'nd-card-ico'),
				el('h1', { 'id': 'nd-settings-title', 'class': 'nd-modal-title', 'text': '仪表盘设置' })
			]),
			closeBtn
		]),
		bodyEl
	]);

	core.enhanceDialog(dialogEl);

	function renderForm(snap) {
		var s = (snap && snap.settings) || {};
		var boardModel = (snap && snap.board && snap.board.model) || 'OpenWrt';
		var ifaces = Array.isArray(s.interfaces) ? s.interfaces : [];

		var titleInput = el('input', {
			'type': 'text',
			'class': 'nd-input',
			'maxlength': '48',
			'placeholder': boardModel + '（留空自动读取设备型号）',
			'value': s.brand_title || ''
		});

		var wanOptions = [el('option', { 'value': 'auto', 'text': '自动识别（推荐，支持多 WAN 与旁路由）', 'selected': !s.wan || s.wan === 'auto' })];
		var seenWan = { auto: true };
		ifaces.forEach(function(iface) {
			if (!iface || !iface.name || seenWan[iface.name]) return;
			seenWan[iface.name] = true;
			wanOptions.push(el('option', {
				'value': iface.name,
				'text': iface.name + (iface.proto ? (' (' + iface.proto + ')') : '') + (iface.up ? '' : ' [离线]'),
				'selected': s.wan === iface.name
			}));
		});
		if (s.wan && !seenWan[s.wan]) {
			wanOptions.push(el('option', { 'value': s.wan, 'text': s.wan + '（自定义）', 'selected': true }));
		}
		var wanSelect = el('select', { 'class': 'nd-input' }, wanOptions);

		var tempLayoutSelect = el('select', { 'class': 'nd-input' }, [
			el('option', { 'value': 'grid', 'text': '双列并排（默认）', 'selected': s.temp_layout !== 'stack' }),
			el('option', { 'value': 'stack', 'text': '纵向对齐', 'selected': s.temp_layout === 'stack' })
		]);

		var domAutoCheck = el('input', { 'type': 'checkbox', 'checked': s.domestic_ip_auto !== false });
		var ovsEnabledCheck = el('input', { 'type': 'checkbox', 'checked': s.overseas_ip_enabled !== false });
		var ovsUrlInput = el('input', {
			'type': 'url',
			'class': 'nd-input',
			'required': true,
			'pattern': 'https?://.+',
			'placeholder': DEFAULT_OVERSEAS_URL,
			'value': s.overseas_ip_url || DEFAULT_OVERSEAS_URL
		});
		var ovsUrlErr = el('div', { 'class': 'nd-field-err', 'text': '请输入以 http:// 或 https:// 开头的有效地址' });

		var form = el('form', {
			'class': 'nd-form',
			'onsubmit': function(ev) {
				ev.preventDefault();
				if (busy || typeof api.settingsSave !== 'function') return;
				var urlVal = (ovsUrlInput.value || '').trim() || DEFAULT_OVERSEAS_URL;
				if (!isSafeHttpUrl(urlVal)) {
					core.showToast('境外出口 IP 接口地址无效', 'error');
					return;
				}
				busy = true;
				api.settingsSave({
					wan: wanSelect.value || 'auto',
					brand_title: titleInput.value.trim(),
					temp_layout: tempLayoutSelect.value === 'stack' ? 'stack' : 'grid',
					domestic_ip_auto: !!domAutoCheck.checked,
					overseas_ip_enabled: !!ovsEnabledCheck.checked,
					overseas_ip_url: urlVal
				}).then(function(res) {
					busy = false;
					if (res && res.ok) {
						core.showToast('设置已保存');
						core.closeDialog(dialogEl);
						if (typeof api.onSaved === 'function') api.onSaved();
					} else {
						core.showToast((res && res.error) || '保存设置失败', 'error');
					}
				}, function() {
					busy = false;
					core.showToast('保存设置失败', 'error');
				});
			}
		}, [
			el('div', { 'class': 'nd-field' }, [
				el('label', { 'text': '页头自定义标题' }),
				titleInput
			]),
			el('div', { 'class': 'nd-field-row' }, [
				el('div', { 'class': 'nd-field' }, [
					el('label', { 'text': '监控上联接口' }),
					wanSelect
				]),
				el('div', { 'class': 'nd-field' }, [
					el('label', { 'text': '双温度排布方式' }),
					tempLayoutSelect
				])
			]),
			el('div', { 'class': 'nd-switch-list' }, [
				el('label', { 'class': 'nd-switch-row' }, [
					domAutoCheck,
					el('span', {}, [
						el('strong', { 'text': '境内公网 IP 自动刷新' }),
						el('span', { 'class': 'nd-mini-sub', 'text': '开机、WAN 重连与每 12 小时由路由器自动探测（B 站 → 腾讯兜底）' })
					])
				]),
				el('label', { 'class': 'nd-switch-row' }, [
					ovsEnabledCheck,
					el('span', {}, [
						el('strong', { 'text': '境外出口 IP 浏览器直查' }),
						el('span', { 'class': 'nd-mini-sub', 'text': '由当前浏览器直连请求（不落盘、切换代理节点后可即时刷新）' })
					])
				])
			]),
			el('div', { 'class': 'nd-field' }, [
				el('label', { 'text': '境外出口 IP 查询接口（需支持 CORS）' }),
				ovsUrlInput,
				ovsUrlErr
			]),
			el('div', { 'class': 'nd-form-actions' }, [
				el('button', { 'type': 'button', 'class': 'nd-btn', 'text': '取消', 'onclick': function() { core.closeDialog(dialogEl); } }),
				el('button', { 'type': 'submit', 'class': 'nd-btn is-primary', 'text': '保存设置' })
			])
		]);

		// Backup & Restore Section
		var fileInput = el('input', {
			'type': 'file',
			'accept': '.json,application/json',
			'class': 'nd-visually-hidden'
		});
		fileInput.addEventListener('change', function() {
			var file = fileInput.files && fileInput.files[0];
			fileInput.value = '';
			if (!file || typeof api.configImport !== 'function') return;
			var reader = new FileReader();
			reader.onload = function() {
				var raw = String(reader.result || '');
				api.configImport(raw).then(function(res) {
					if (res && res.ok) {
						core.showToast('配置已恢复（导入 ' + (res.devices_imported || 0) + ' 条设备备注）');
						core.closeDialog(dialogEl);
						if (typeof api.onSaved === 'function') api.onSaved();
					} else {
						core.showToast((res && res.error) || '导入备份失败', 'error');
					}
				}, function() {
					core.showToast('导入备份失败', 'error');
				});
			};
			reader.readAsText(file);
		});

		var backupBox = el('section', { 'class': 'nd-backup-sec' }, [
			el('div', { 'class': 'nd-drawer-sec-head' }, [
				el('h2', { 'text': '配置备份与恢复' }),
				el('span', { 'class': 'nd-info-muted', 'text': '含基础设置与全部自定义设备名/图标' })
			]),
			el('div', { 'class': 'nd-backup-actions' }, [
				el('button', {
					'type': 'button',
					'class': 'nd-btn',
					'text': '导出 JSON 备份',
					'onclick': function() {
						if (typeof api.configExport !== 'function') return;
						api.configExport().then(function(res) {
							if (res && res.ok && res.backup) {
								var stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
								var ok = triggerJsonDownload('netdash-backup-' + stamp + '.json', res.backup);
								if (!ok) core.copyText(JSON.stringify(res.backup, null, 2));
								core.showToast(ok ? '已导出配置备份 JSON' : '已复制配置备份 JSON 到剪贴板');
							} else {
								core.showToast('导出配置失败', 'error');
							}
						}, function() {
							core.showToast('导出配置失败', 'error');
						});
					}
				}),
				el('button', {
					'type': 'button',
					'class': 'nd-btn',
					'text': '导入 JSON 恢复',
					'onclick': function() { fileInput.click(); }
				}),
				fileInput
			])
		]);

		bodyEl.textContent = '';
		bodyEl.appendChild(form);
		bodyEl.appendChild(backupBox);
	}

	function open(snap) {
		currentSnap = snap || null;
		renderForm(currentSnap);
		core.openDialog(dialogEl);
	}

	function destroy() {
		core.closeDialog(dialogEl);
		if (dialogEl.parentNode) dialogEl.remove();
	}

	return {
		el: dialogEl,
		open: open,
		close: function() { core.closeDialog(dialogEl); },
		destroy: destroy
	};
}

return baseclass.extend({
	isSafeHttpUrl: isSafeHttpUrl,
	createSettingsModal: createSettingsModal
});
