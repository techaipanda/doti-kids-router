// UDP 通道的一次请求交给 cgi：设好和 uhttpd 一样的环境变量，正文从文件读进去，回 [状态码, 正文]。
// ucode 版 doti-udp 直接调用；Lua 版（老系统没有 ucode 的 socket 模块时用）经 /usr/libexec/doti/udp-req 调用，两边一样。
'use strict';
import * as fs from 'fs';

function shq(s) { return "'" + replace('' + s, "'", "'\\''") + "'"; }

const BAD = [400, '{"ok":false,"error":"BAD_REQUEST"}'];

// port：8899 / 8900（cgi 按它分接口）；src：包的来源地址；req：{ m, p, q, h, a, b }
export function run(port, src, req) {
	const CGI = getenv('DOTI_CGI_CMD') || '/usr/libexec/doti/cgi';
	const TMP = getenv('DOTI_RUN') || '/tmp/doti';
	const LIMIT = +(getenv('DOTI_UDP_LIMIT') || 0);   // 测试用：cgi 限时秒数
	if (type(req) != 'object') return BAD;
	const p = req.p, m = req.m;
	if (type(p) != 'string' || !match(p, /^[a-z]{1,16}$/) || (m != 'GET' && m != 'POST')) return BAD;
	const q = type(req.q) == 'string' && length(req.q) <= 512 ? req.q : '';
	const h = type(req.h) == 'string' && length(req.h) <= 64 ? req.h : '';
	const a = type(req.a) == 'string' && length(req.a) <= 4096 ? req.a : '';
	const b = type(req.b) == 'string' ? req.b : '';
	fs.mkdir(TMP);
	const f = TMP + '/udp-body';
	fs.writefile(f, b);
	const env = { REQUEST_METHOD: m, SCRIPT_NAME: '/doti/' + p, SERVER_PORT: '' + port, REMOTE_ADDR: src, HTTP_HOST: h,
		HTTP_AUTHORIZATION: a, CONTENT_LENGTH: '' + length(b), QUERY_STRING: q, GATEWAY_INTERFACE: 'CGI/1.1' };
	let cmd = '';
	for (let k in env) cmd += k + '=' + shq(env[k]) + ' ';
	// 和 uhttpd 的 script_timeout 一样限时（公共 10 秒、管理 15 秒）：cgi 卡住不能让后面的请求一直排队。
	// 计时的子进程不接输出，不然它占着管道，读输出要等满限时
	const lim = LIMIT || (port == 8900 ? 15 : 10);
	const pp = fs.popen('(' + cmd + CGI + ' < ' + shq(f) + ' 2>/dev/null & p=$!; (sleep ' + lim + '; kill $p) </dev/null >/dev/null 2>&1 & w=$!; wait $p; kill $w 2>/dev/null)', 'r');
	const out = pp ? (pp.read('all') ?? '') : '';
	if (pp) pp.close();
	fs.unlink(f);
	const sep = index(out, '\r\n\r\n');
	if (sep < 0) return [500, '{"ok":false,"error":"INTERNAL"}'];
	const st = match(substr(out, 0, sep), /Status: ([0-9]{3})/);
	return [st ? +st[1] : 200, substr(out, sep + 4)];
};

// 拼好的请求内容（JSON 文本）→ 回应内容「状态码\n正文」
export function handle(port, src, body) {
	let req = null;
	try { req = json(body); } catch (e) {}
	const r = run(port, src, req);
	return r[0] + '\n' + r[1];
};
