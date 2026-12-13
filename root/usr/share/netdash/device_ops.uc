'use strict';

import { cursor } from 'uci';
import { normalize_mac } from './iputil.uc';

// Save, update, or remove custom device name, icon, and access override in /etc/config/netdash.

const ALLOWED_ICONS = {
	devices: true, laptop: true, phone: true, server: true,
	tv: true, tablet: true, iot: true, router: true
};

const ALLOWED_ACCESS = {
	wired: true, wifi: true, '2.4g': true, '5g': true, '6g': true
};

function clean_text(raw, max_len) {
	if (type(raw) != 'string')
		return '';
	let s = trim(replace(replace(raw, '\0', ''), /[[:cntrl:]]/g, ''));
	if (length(s) > max_len)
		s = substr(s, 0, max_len);
	return s;
}

function save_device(req, opts) {
	req = req ?? {};
	let mac = normalize_mac(req.mac);
	if (!mac)
		return { ok: false, error: '缺少有效的 MAC 地址' };

	let name = clean_text(req.name, 48);
	let raw_icon = lc(clean_text(req.icon, 24));
	let icon = (raw_icon && raw_icon != 'auto' && ALLOWED_ICONS[raw_icon]) ? raw_icon : '';
	let raw_acc = lc(clean_text(req.access, 16));
	let access = (raw_acc && raw_acc != 'auto' && ALLOWED_ACCESS[raw_acc]) ? raw_acc : '';

	let cfg = opts?.cfg ?? cursor();
	let existing_sid = null;
	cfg.foreach('netdash', 'device', (s) => {
		if (existing_sid)
			return;
		if (normalize_mac(s.mac) == mac)
			existing_sid = s['.name'];
	});

	if (!length(name) && !length(icon) && !length(access)) {
		if (existing_sid) {
			cfg.delete('netdash', existing_sid);
			if (!cfg.commit('netdash'))
				return { ok: false, error: '提交设备配置失败' };
		}
		return { ok: true, mac, name: null, icon: null, access: null, deleted: !!existing_sid };
	}

	let sid = existing_sid ?? cfg.add('netdash', 'device');
	if (!sid)
		return { ok: false, error: '无法创建设备配置段' };

	cfg.set('netdash', sid, 'mac', mac);
	if (length(name)) cfg.set('netdash', sid, 'name', name);
	else cfg.delete('netdash', sid, 'name');

	if (length(icon)) cfg.set('netdash', sid, 'icon', icon);
	else cfg.delete('netdash', sid, 'icon');

	if (length(access)) cfg.set('netdash', sid, 'access', access);
	else cfg.delete('netdash', sid, 'access');

	if (!cfg.commit('netdash'))
		return { ok: false, error: '保存设备配置失败' };

	return {
		ok: true,
		mac,
		name: length(name) ? name : null,
		icon: length(icon) ? icon : null,
		access: length(access) ? access : null,
		deleted: false
	};
}

export {
	ALLOWED_ICONS,
	ALLOWED_ACCESS,
	clean_text,
	save_device
};
