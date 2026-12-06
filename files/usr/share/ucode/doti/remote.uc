// 状态快照与差分生成（本地网页轮询共用）
'use strict';

export function keyState(status, settings, day) {
	const vers = { global: settings?.globalVer ?? 0 };
	for (let n in (settings?.networks ?? [])) vers[n.key] = n.ver;
	return { day, router: { wan: status?.router?.wan ?? null },
		networks: map(status?.networks ?? [], n => [n.key, n.period, n.periodName ?? '', n.since ?? 0,
			n.period == 'smartOpen' ? 0 : (n.next ?? 0), !!n.want, n.plan?.seq ?? 0, n.wifiOn]),
		vers };
};

export const SNAP_V = 1;
export const SNAP_PARTS = ['router', 'networks', 'settings', 'wifi', 'parents'];

export function fnv(s) {
	let h = 0x811c9dc5;
	for (let i = 0; i < length(s); i++) { h = h ^ ord(s, i); h = (h * 0x01000193) & 0xffffffff; }
	return sprintf('%08x', h);
};

// { v, at, tags, router, networks, settings, wifi, parents }（不含任何密码）
export function snapshotOf(status, settings, wifi, parents, ks) {
	const J = x => sprintf('%J', x);
	return { v: SNAP_V, at: status.at, router: status.router, networks: status.networks, settings, wifi, parents,
		tags: { router: fnv(J(status.router)), networks: fnv(J([ks?.networks, ks?.router, map(status.networks ?? [], n => { const x = { ...n }; delete x.speed; return x; })])), settings: fnv(J(ks?.vers)), wifi: fnv(J(wifi)), parents: fnv(J(parents)) } };
};

export function snapshotDiff(snap, have) {
	const out = { v: snap.v, at: snap.at, tags: snap.tags };
	let changed = false;
	for (let p in SNAP_PARTS) if (type(have) != 'object' || have[p] != snap.tags[p]) { out[p] = snap[p]; changed = true; }
	if (!changed) out.same = true;
	return out;
};
