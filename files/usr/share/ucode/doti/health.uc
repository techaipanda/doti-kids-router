// 运行自检（报到带 hc，云端存在设备上，新装的有缺项时告警）：关键组件和功能在不在、起没起来。
// 只有组件名和状态，不含家里设备的任何信息。依赖由调用方传入，方便测试：
//   o = { stat(path) → 真假, sh(cmd) → 输出, ubus, nft, wdrv 无线驱动（逗号分隔）,
//         adminWant 家长 WiFi 配了几个（开着的）, adminUp 实际起来几个, kidsWant 开着的孩子网络数, kidsUp 实际起来的孩子网络数 }
// 回 { bad: [缺项], opt: [可选组件没装上的] }，都按名字排序
'use strict';

// 开源无线驱动（mac80211 = mt76、ath 等）才能被一点守护管：别的（联发科闭源 mtwifi 等）WiFi 功能用不了
export function wdrvBad(wdrv) {
	for (let t in split(wdrv ?? '', ',')) if (t != '' && t != 'mac80211') return true;
	return false;
};

// uhttpd 里一点守护的两个实例（小程序用 8899、后台用 8900）在不在跑：ubus call service list 的输出。
// procd 里实例按 instance1、instance2… 编号，不是配置段名，所以按启动参数里的监听端口认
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
	const bad = [], opt = [];
	if (!o.stat('/usr/bin/mosquitto_sub')) push(bad, 'mqtt');            // 门铃组件（远程命令即时送达）
	if (!webOk(o.sh(o.ubus + " -t 3 call service list '{\"name\":\"uhttpd\"}' 2>/dev/null"))) push(bad, 'web');
	if (trim(o.sh(o.nft + ' list table inet doti >/dev/null 2>&1; echo $?')) != '0') push(bad, 'nft');
	if (wdrvBad(o.wdrv)) push(bad, 'wdrv');
	if ((o.adminWant ?? 0) > 0 && (o.adminUp ?? 0) == 0) push(bad, 'admin');   // 家长 WiFi 配了但一个都没起来
	if ((o.kidsUp ?? 0) < (o.kidsWant ?? 0)) push(bad, 'kids');               // 开着的孩子网络没全起来
	if (!o.stat('/usr/lib/ucode/socket.so') && !(o.stat('/usr/lib/lua/nixio.so') && o.stat('/usr/bin/lua'))) push(opt, 'udp');   // 电脑版微信用的 UDP 通道组件
	return { bad: sort(bad), opt: sort(opt) };
};
