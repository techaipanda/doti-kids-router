// 不良网站屏蔽
'use strict';

export const OPTIONAL = [ 'game', 'short-video-live', 'movie-tv-vod' ];
export const RENAMED = { shortvideo: 'short-video-live', film: 'movie-tv-vod' };   // 旧版本存的分类代号 → 现在的
export const DOH_IPS = [
	'1.0.0.1', '1.1.1.1', '1.12.12.12',
	'8.8.4.4', '8.8.8.8', '9.9.9.9',
	'45.90.28.0/24', '45.90.30.0/24',
	'94.140.14.14', '94.140.15.15',
	'101.226.4.6', '104.16.248.249', '104.16.249.249',
	'119.28.28.28', '119.29.29.29', '119.29.29.98', '119.29.29.99',
	'120.53.53.53', '123.125.81.6', '149.112.112.112',
	'180.76.76.76', '180.184.1.1', '180.184.2.2',
	'182.254.116.116', '182.254.118.118',
	'203.107.1.0/24',
	'208.67.220.220', '208.67.222.222',
	'223.5.5.5', '223.6.6.6'
];

// 用哪份名单
export function pickDir(etcDir, etcManifest, shareDir, shareManifest) {
	return (etcManifest?.ver ?? 0) > (shareManifest?.ver ?? 0) ? [etcDir, etcManifest] : [shareDir, shareManifest];
};

// 生成一个孩子网络（每个孩子网络一个屏蔽 DNS）的 dnsmasq 主配置（空目标返回 NXDOMAIN，同时拦截 A / AAAA / HTTPS TYPE 65）
export function mainConf(dir, manifest, custom, nb) {
	let s = '';
	const on = filter(map(nb?.categories ?? [], x => RENAMED[x] ?? x), x => index(OPTIONAL, x) >= 0);
	for (let c in ['base', 'always', ...on])
		if (manifest?.files?.[c]) s += 'conf-file=' + dir + '/' + c + '.conf\n';
	for (let d in custom ?? []) if (index(nb?.off ?? [], d) < 0) s += sprintf('address=/%s/\n', d);
	return s;
};

// 状态里的条数：custom 是自己加的网站总数
export function counts(manifest, custom) {
	const n = { custom: length(custom ?? []) };
	for (let c in keys(manifest?.files ?? {})) n[c] = manifest.files[c].n;
	return n;
};
