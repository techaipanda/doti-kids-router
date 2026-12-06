// 家长操作逻辑（本地接口共用）
'use strict';

export const ACTIONS = ['open', 'openAll', 'limitAll', 'auto'];

export function make(d) {
	const S = d.settings, F = d.store, W = d.wifi;
	const etc = F.etc, readJson = F.readJson, withLock = F.withLock, writeJson = F.writeJson;

	function netKeys() { return map(readJson(etc('nets.json'), []), n => n.key); }
	function settingsNow(code) { return readJson(etc('settings.json'), null) ?? S.defaults(netKeys(), code); }

	function today(b, byIdx, now, at) {
		const act = b?.action;
		if (index(netKeys(), b?.key) < 0 || index(ACTIONS, act) < 0) return [null, 'BAD_REQUEST'];
		if (act == 'open' && index([15, 30, 45, 60, 90, 120, 240, 360], b.minutes) < 0) return [null, 'BAD_REQUEST'];
		const until = act == 'open' ? (at ?? now) + b.minutes * 60 : null;
		if (until != null && until <= now) return [null, 'LATE'];
		const lt = localtime(now), date = sprintf('%04d-%02d-%02d', lt.year, lt.mon, lt.mday);
		const r = withLock(() => {
			const t = readJson(etc('today.json'), null) ?? { seq: 0, plans: {} };
			const old = t.plans[b.key];
			if (at != null && old && old.date == date && (old.at ?? 0) > at) return 'STALE';
			if (act == 'auto') { delete t.plans[b.key]; t.cancel ??= {}; t.cancel[b.key] = { by: byIdx, at: now }; }
			else {
				t.seq++;
				t.plans[b.key] = { seq: t.seq, date, action: act, at: at ?? now, by: byIdx,
					...(act == 'open' ? { minutes: b.minutes, until } : {}) };
			}
			return writeJson(etc('today.json'), t) ? true : 'INTERNAL';
		}, now);
		if (r[1]) return [null, 'INTERNAL'];
		return r[0] === true ? [true, null] : [null, r[0]];
	}

	function saveSettings(code, body, now) {
		const r = withLock(() => {
			const m = S.merge(settingsNow(code), body, netKeys(), code);
			if (!m.err && !length(m.conflicts) && !writeJson(etc('settings.json'), m.settings)) return { err: 'INTERNAL' };
			return m;
		}, now);
		return r[1] ? { err: 'INTERNAL' } : r[0];
	}

	function wifiToggle(key, on) {
		const keys = netKeys();
		if (index(keys, key) < 0 || type(on) != 'bool') return 'BAD_REQUEST';
		const b = W.bins(), o = W.load(b), ifs = W.ifacesOf(o, W.kidNet(key));
		if (!length(ifs)) return 'NO_WIFI';
		if (!on) {
			const st = W.state(b, keys);
			if (st && !length(filter(keys, k => k != key && st[k]))) return 'KEEP_ONE';
		}
		W.apply(b, W.cmdsDisabled(ifs, on));
		return null;
	}

	// 各孩子 WiFi 现在的密码（仅用于本地导出备份 / 家长已认证查看）
	function wifiKeys(code) {
		const o = W.load(W.bins()), out = {};
		for (let k in netKeys()) { const f = W.ifacesOf(o, W.kidNet(k))[0]; if (f?.key) out[k] = f.key; }
		return out;
	}

	// 设孩子 WiFi 密码：返回 [WiFi 名, 错误]
	function setPassword(key, pw, code) {
		if (index(netKeys(), key) < 0) return [null, 'BAD_REQUEST'];
		if (!W.validPassword(pw)) return [null, 'PASSWORD'];
		const b = W.bins(), o = W.load(b), ifs = W.ifacesOf(o, W.kidNet(key));
		if (!length(ifs)) return [null, 'NO_WIFI'];
		W.apply(b, W.cmdsKey(ifs, pw));
		return [ifs[0].ssid, null];
	}

	// 设孩子 WiFi 名称（SSID）：返回 [新 SSID, 错误]
	function setSsid(key, ssid) {
		if (index(netKeys(), key) < 0) return [null, 'BAD_REQUEST'];
		if (!W.validSsid(ssid)) return [null, 'SSID'];
		const s = trim(ssid), b = W.bins(), o = W.load(b), ifs = W.ifacesOf(o, W.kidNet(key));
		if (!length(ifs)) return [null, 'NO_WIFI'];
		W.apply(b, W.cmdsSsid(ifs, s));
		return [s, null];
	}

	function editParents(fn, now) {
		const r = withLock(() => {
			const L = readJson(etc('parents.json'), null) ?? d.parents.empty(), before = L.ver;
			const e = fn(L);
			if (L.ver != before && !writeJson(etc('parents.json'), L)) return [null, 'INTERNAL', false];
			return [L, e ?? null, L.ver != before];
		}, now ?? (d.now ? d.now() : time()));
		if (r[1]) return [null, 'INTERNAL'];
		if (r[0][2]) { d.bumpGen(); if (d.afterParents) d.afterParents(); }
		return [r[0][0], r[0][1]];
	}

	const rejected = reason => ['rejected', { reason }];
	const CMDS = {
		today: (a, x) => {
			const L = readJson(etc('parents.json'), null) ?? d.parents.empty();
			const r = today(a, d.parents.indexOf(L, x.by) + 1, x.now, x.at);
			if (r[1] == 'LATE') return ['expired', {}];
			return r[1] ? rejected(r[1] == 'STALE' ? 'superseded' : lc(r[1])) : ['done', {}];
		},
		settings: (a, x) => {
			const m = saveSettings(x.code, { ...a, base: x.base ?? a.base ?? {} }, x.now);
			if (m.err) return rejected(m.err == 'INTERNAL' ? 'internal' : 'bad');
			return ['done', length(m.conflicts) ? { conflicts: m.conflicts } : {}];
		},
		wifiToggle: (a) => { const e = wifiToggle(a.key, a.on); return e ? rejected(lc(e)) : ['done', {}]; },
		wifiPw: (a, x) => { const r = setPassword(a.key, a.password, x.code); return r[1] ? rejected(lc(r[1])) : ['done', { ssid: r[0] }]; },
		wifiSsid: (a) => { const r = setSsid(a.key, a.ssid); return r[1] ? rejected(lc(r[1])) : ['done', { ssid: r[0] }]; },
		profile: (a, x) => {
			const av = a.avatar, other = a.idx != null;
			if (other && (type(a.idx) != 'int' || a.idx < 1 || a.nick == null || av != null)) return rejected('bad');
			if (av != null && d.parents.cleanAvatar(av) == '') return rejected('bad');
			const r = editParents(L => {
				const p = other ? L.parents[a.idx - 1] : null;
				if (other && !p) return 'BAD';
				return d.parents.setProfile(L, other ? p.o : x.by, a.nick != null ? d.parents.cleanNick(a.nick) : null, av)[1];
			}, x.now);
			return r[1] ? rejected(lc(r[1])) : ['done', {}];
		},
	};
	function cmd(t, a, x) {
		const f = CMDS[t];
		return f ? f(type(a) == 'object' ? a : {}, x) : rejected('bad');
	}

	return { netKeys, settingsNow, today, saveSettings, wifiToggle, setPassword, setSsid, wifiKeys, editParents, cmd };
};
