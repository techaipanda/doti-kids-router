// 运行自检（纯本地）：关键组件和功能在不在、起没起来。
//   o = { stat(path) → 真假, sh(cmd) → 输出, ubus, nft, wdrv 无线驱动（逗号分隔）,
//         kidsWant 开着的孩子网络数, kidsUp 实际起来的孩子网络数, dnsOk 屏蔽名单 DNS 是否全部就绪 }
'use strict';

// 开源无线驱动（mac80211 = mt76、ath 等）才能被直接管控：联发科闭源 mtwifi 等需换开源驱动固件
export function wdrvBad(wdrv) {
	for (let t in split(wdrv ?? '', ',')) if (t != '' && t != 'mac80211') return true;
	return false;
};

// uhttpd 两个实例（孩子查看页 8899、家长控制台 8900）是否在跑
export function webOk(text, ports) {
	let s = null;
	try { s = json(text || 'null'); } catch (e) { return false; }
	const ins = s?.uhttpd?.instances;
	if (type(ins) != 'object') return false;
	for (let p in ports ?? [ 8899, 8900 ]) {
		let ok = false;
		for (let k in keys(ins)) {
			const x = ins[k];
			if (x?.running === true && type(x?.command) == 'array' && index(join(' ', x.command), ':' + p) >= 0) ok = true;
		}
		if (!ok) return false;
	}
	return true;
};

export function check(o) {
	const bad = [];
	if (!webOk(o.sh(o.ubus + " -t 3 call service list '{\"name\":\"uhttpd\"}' 2>/dev/null"))) push(bad, 'web');
	if (trim(o.sh(o.nft + ' list table inet doti >/dev/null 2>&1; echo $?')) != '0') push(bad, 'nft');
	if (wdrvBad(o.wdrv)) push(bad, 'wdrv');
	if ((o.kidsUp ?? 0) < (o.kidsWant ?? 0)) push(bad, 'kids');
	if (o.dnsOk === false) push(bad, 'dns');
	return { bad: sort(bad) };
};
