'use strict';
'require view';
'require fs';
'require poll';
'require ui';

// 家庭上网守护（本地版）LuCI 状态页：展示运行状态、自检结果与本地手机/电脑 Web 控制台直达链接

var CSS = [
	'.fg{--fg-card:#f8faff;--fg-line:#dce3ff;--fg-ink:#111827;--fg-text:#4b5563;--fg-brand:#4f46e5;--fg-ok:#059669;--fg-bad:#dc2626;--fg-warn:#d97706}',
	'.fg.fg-dark{--fg-card:#1b2032;--fg-line:#333c5c;--fg-ink:#f3f4f6;--fg-text:#9ca3af;--fg-brand:#818cf8;--fg-ok:#34d399;--fg-bad:#f87171;--fg-warn:#fbbf24}',
	'.fg-hero{background:var(--fg-card);border:1px solid var(--fg-line);border-radius:12px;padding:16px 18px;margin-bottom:16px}',
	'.fg-hero h3{margin:0 0 8px 0;color:var(--fg-ink);font-size:16px}',
	'.fg-url{display:inline-flex;align-items:center;flex-wrap:wrap;gap:10px;margin:10px 0}',
	'.fg-link-box{display:inline-block;padding:8px 14px;border-radius:8px;border:1px solid var(--fg-line);background:rgba(79,70,229,.08);color:var(--fg-brand);font-family:monospace;font-size:15px;font-weight:700;text-decoration:none}',
	'.fg-tips{margin-top:10px;font-size:13px;line-height:1.85;color:var(--fg-text)}',
	'.fg-muted{color:var(--fg-text)}',
	'.fg-warn-txt{color:var(--fg-warn);font-weight:600}'
].join('');

function addCss() {
	if (document.getElementById('fg-css')) return;
	document.head.appendChild(E('style', { 'id': 'fg-css' }, CSS));
}

function isDark() {
	var m = document.documentElement.getAttribute('data-darkmode');
	if (m === 'true') return true;
	if (m === 'false') return false;
	var els = [ document.getElementById('maincontent'), document.body, document.documentElement ];
	for (var i = 0; i < els.length; i++) {
		if (!els[i]) continue;
		var c = (getComputedStyle(els[i]).backgroundColor || '').match(/[\d.]+/g);
		if (!c || (c.length > 3 && +c[3] === 0)) continue;
		return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) < 128;
	}
	return false;
}

function good(ok, yes, no) {
	return E('span', { 'style': 'color:' + (ok ? '#059669' : '#dc2626') + ';font-weight:600' }, ok ? yes : no);
}
function row(k, v) {
	return E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td left', 'width': '33%' }, k), E('td', { 'class': 'td left' }, v) ]);
}
function table(rows) { return E('table', { 'class': 'table' }, rows); }

var HC_ITEMS = [
	[ 'web', '本地 Web 控制台（8899 / 8900）', '手机端管理界面依赖 uhttpd，请尝试重启路由器或执行 /etc/init.d/uhttpd restart' ],
	[ 'nft', 'nftables 防火墙限速与计数表', '孩子网络的限速、计时依赖 nftables；可尝试重启服务 /etc/init.d/doti restart' ],
	[ 'wdrv', '无线开源驱动', '' ],
	[ 'kids', '已启用的孩子 WiFi', '配好了但未正常广播，请到「网络 → 无线」确认射频未关闭' ],
	[ 'dns', '孩子 DNS 屏蔽进程', '每个孩子网段独立运行的屏蔽 dnsmasq 未就绪，通常重启 doti 服务即可恢复' ]
];

function ago(t) {
	var m = Math.max(0, Math.round((Date.now() / 1000 - t) / 60));
	return m < 1 ? '刚刚' : m < 60 ? m + ' 分钟前' : Math.round(m / 60) + ' 小时前';
}

function healthSection(h) {
	if (!h || !Array.isArray(h.bad)) {
		return E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, '运行自检'),
			E('p', { 'class': 'fg-muted' }, '守护服务启动约 90 秒后开始自检，每 5 分钟更新一次，请稍后刷新查看。')
		]);
	}
	var rows = HC_ITEMS.map(function(x) {
		var bad = h.bad.indexOf(x[0]) >= 0, tip = x[2];
		if (x[0] === 'wdrv') {
			var drv = h.wdrv || '';
			tip = '检测到无线驱动为 ' + (drv || '未知') + '（非开源 mac80211），可能无法自动创建或开关孩子 WiFi；建议使用官方 OpenWrt 开源驱动固件';
			return row(x[1], bad ? [ good(false, '', '不支持'), E('div', { 'class': 'fg-muted', 'style': 'margin-top:4px' }, tip) ] : good(true, '正常' + (drv ? '（' + drv + '）' : ''), ''));
		}
		if (x[0] === 'kids' && h.bad.indexOf('wdrv') >= 0) tip = '无线驱动不支持，见上一行';
		return row(x[1], bad ? [ good(false, '', '有问题'), E('div', { 'class': 'fg-muted', 'style': 'margin-top:4px' }, tip) ] : good(true, '正常', ''));
	});
	var n = h.bad.length;
	return E('div', { 'class': 'cbi-section' }, [
		E('h3', {}, '运行自检'),
		E('p', {}, [ n ? good(false, '', n + ' 项需要关注') : good(true, '各项核心组件均正常', ''), E('span', { 'class': 'fg-muted' }, '（' + ago(h.at) + '检查）') ]),
		table(rows)
	]);
}

function copyUrl(url) {
	if (navigator.clipboard && navigator.clipboard.writeText) {
		navigator.clipboard.writeText(url).then(function() {
			ui.addNotification(null, E('p', {}, '已复制本地控制台地址：' + url), 'info');
		}).catch(function() {
			window.prompt('请复制下方链接在手机浏览器打开：', url);
		});
	} else {
		window.prompt('请复制下方链接在手机浏览器打开：', url);
	}
}

return view.extend({
	load: function() {
		return fs.exec_direct('/usr/sbin/doti', [ 'info' ], 'json').catch(function() { return null; });
	},

	body: function(d) {
		if (!d)
			return E('div', { 'class': 'cbi-section' }, E('p', {}, '读不到守护服务状态，请确认软件包已经正确安装。'));

		var host = window.location.hostname || '192.168.31.1';
		var adminUrl = 'http://' + host + ':8900/';
		var aliasUrl = 'http://guard.lan:8900/';
		var stateNode = d.claimed
			? (d.authSet
				? good(true, '已初始化，正常防护中', '')
				: E('span', { 'class': 'fg-warn-txt' }, '管理密码已重置，请打开控制台设置新密码'))
			: E('span', { 'class': 'fg-warn-txt' }, '尚未初始化（请打开上方手机控制台完成 1 分钟向导）');

		return E('div', {}, [
			E('div', { 'class': 'fg-hero' }, [
				E('h3', {}, d.claimed ? '打开本地家长控制台（手机 / 电脑浏览器直连）' : '最后一步：打开本地控制台完成初始化'),
				E('div', { 'class': 'fg-url' }, [
					E('a', { 'class': 'fg-link-box', 'href': adminUrl, 'target': '_blank', 'rel': 'noopener' }, adminUrl),
					E('a', { 'class': 'cbi-button cbi-button-action', 'href': adminUrl, 'target': '_blank', 'rel': 'noopener' }, '立即打开控制台'),
					E('button', { 'class': 'cbi-button', 'click': function() { copyUrl(adminUrl); } }, '复制链接')
				]),
				E('div', { 'class': 'fg-tips' }, [
					E('div', {}, [ '1. 无需微信、无需下载任何 App。手机连接家里现有的主 WiFi 后，直接在浏览器打开 ', E('b', {}, adminUrl), '（或局域网别名 ', E('b', {}, aliasUrl), '）。' ]),
					E('div', {}, '2. 建议在手机浏览器菜单中选择「添加到主屏幕」，即可像独立应用一样一键调整孩子时长、固定睡眠时段与网站屏蔽规则。'),
					E('div', {}, '3. 如忘记家长控制台密码，可通过路由器 SSH 执行命令 doti reset-pw 清除密码，原有孩子规则不受影响。')
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '服务状态'),
				table([
					row('守护引擎', good(d.running, '运行中', '未运行')),
					row('当前版本', d.version ? 'v' + d.version + (d.released ? '（' + d.released + '）' : '') : '—'),
					row('本机编号', d.code || '—'),
					row('孩子子网数量', (d.kidNets || 0) + ' 个独立受控 WiFi（k1 / k2 / k3）'),
					row('初始化状态', stateNode)
				])
			]),
			healthSection(d.health)
		]);
	},

	render: function(d) {
		var self = this;
		addCss();
		this.box = E('div', { 'class': 'fg' }, this.body(d));
		var theme = function() { self.box.classList.toggle('fg-dark', isDark()); };
		requestAnimationFrame(theme);
		if (window.MutationObserver) new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: [ 'data-darkmode' ] });
		poll.add(function() {
			return self.load().then(function(x) { self.box.replaceChildren(self.body(x)); theme(); });
		}, 15);
		return E('div', {}, [
			E('h2', {}, '家庭上网守护（本地版）'),
			E('div', { 'class': 'cbi-map-descr' }, '纯本地孩子上网时间管理：用一会儿、慢一会儿自动轮换，到点只限速不断网，全量管理均在局域网控制台完成。'),
			this.box
		]);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
