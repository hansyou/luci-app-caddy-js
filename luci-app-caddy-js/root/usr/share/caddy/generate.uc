#!/usr/bin/ucode
/* Caddyfile 生成器 —— 全项目唯一实现（AGENTS.md §5）
 *
 * 由 /etc/init.d/caddy 启动路径与 RPC (luci.caddy) 保存事务共用，
 * 保证两处逻辑不漂移。UCI (/etc/config/caddy) 是唯一事实来源，
 * 生成结果不允许手工编辑。
 *
 * 输出结构（结构化分节）：
 *   # ========== 全局配置 ==========   admin off / auto_https / acme_ca
 *   # ========== 通用片段 ==========   (common)：header / encode gzip / log
 *   # ========== 证书片段 ==========   (custom-cert)：tls <cert> <key>（自动证书关闭时）
 *   # ========== 站点：<域名> ==========  依次列出各站点条目
 *
 * 用法: ucode /usr/share/caddy/generate.uc <输出文件路径>
 *   成功: 生成结果写入输出路径，退出码 0
 *   失败: 错误信息写入 stderr，退出码 1，不写输出文件
 */

'use strict';

import { popen, writefile } from 'fs';
import { cursor } from 'uci';

const CH_PORT = '0123456789';
const CH_DOMAIN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-';
const CH_UPSTREAM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-:/[]';
const CH_PATH = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._/-+@';
const CH_USER = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-@';

function fail(msg) {
	warn('generate.uc: ' + msg + '\n');
	exit(1);
}

/* UCI 取值：非字符串/空值回退默认值 */
function opt(ctx, name, dflt) {
	let v = ctx.get('caddy', 'main', name);
	return (type(v) == 'string' && v != '') ? v : dflt;
}

function sval(v) {
	return (type(v) == 'string') ? v : '';
}

function is_on(v) {
	return sval(v) == '1';
}

/* 字符白名单校验，同时阻断 Caddyfile 注入（换行/花括号等） */
function check(v, allowed, what) {
	for (let i = 0; i < length(v); i++) {
		if (index(allowed, substr(v, i, 1)) < 0)
			fail(what + ' 含有非法字符: "' + v + '"');
	}
}

/* shell 单引号转义：popen 走 shell，参数一律转义，杜绝注入 */
function sq(s) {
	let t = (s == null) ? '' : (s + '');
	return "'" + replace(t, "'", "'\\''") + "'";
}

function hash_password(bin, pw, name) {
	let p = popen(sq(bin) + ' hash-password --plaintext ' + sq(pw), 'r');
	if (!p)
		fail('站点 ' + name + ': 无法执行 ' + bin + ' hash-password');
	let out = p.read('all');
	let code = p.close();
	let hash = trim((out == null) ? '' : out);
	if (code != 0 || index(hash, '$') != 0)
		fail('站点 ' + name + ': 生成密码哈希失败（' + bin + ' hash-password）');
	return hash;
}

/* ---------- 站点条目 ---------- */

function render_site(s, st) {
	let lines = [];
	let name = sval(s['.name']);

	/* enabled 未显式填 0 视为启用（与 Schema 默认一致） */
	if (sval(s.enabled) == '0')
		return lines;

	let stype = sval(s.type);
	if (stype == '')
		return lines;	/* 刚添加未配置的空条目，跳过 */
	if (stype != 'reverse_proxy' && stype != 'static')
		fail('站点 ' + name + ': type 必须为 reverse_proxy 或 static');

	/* 站点地址（含义随全局「自动 HTTPS」模式变化） */
	let domain = sval(s.domain);
	/* HTTPS 默认开启：未显式填 '0' 即视为启用——自定义证书模式下站点自动携带证书 */
	let tls_on = (sval(s.tls) != '0');
	let addr;
	if (domain != '') {
		if (index(domain, '*') >= 0)
			fail('站点 ' + name + ': 暂不支持通配域名');
		check(domain, CH_DOMAIN, '站点 ' + name + ' domain');
		if (tls_on) {
			if (!st.auto_https && st.auto_cert)
				fail('站点 ' + name + ': 已关闭自动 HTTPS 时无法使用自动证书签发，请在设置中关闭「自动证书」并配置自定义证书');
			addr = st.auto_https ? domain : (domain + ':' + st.listen_port);
		} else {
			addr = 'http://' + domain + ':' + st.listen_port;
		}
	} else {
		/* 无域名站点无法使用 HTTPS/SNI，固定通配明文监听 */
		addr = ':' + st.listen_port;
	}

	let label = (domain != '') ? domain : name;
	push(lines, '# ========== 站点：' + label + ' ==========');
	push(lines, addr + ' {');
	push(lines, '\timport common');
	if (tls_on && domain != '' && !st.auto_cert)
		push(lines, '\timport custom-cert');

	/* Basic Auth（密码现场 hash，不落盘明文） */
	if (is_on(s.auth)) {
		let user = sval(s.username);
		let pass = sval(s.password);
		check(user, CH_USER, '站点 ' + name + ' username');
		if (user == '' || pass == '')
			fail('站点 ' + name + ': 启用认证时必须填写用户名和密码');
		push(lines, '\tbasic_auth {');
		push(lines, '\t\t' + user + ' ' + hash_password(st.bin, pass, name));
		push(lines, '\t}');
	}

	/* 站点本体 */
	if (stype == 'reverse_proxy') {
		let upstream = sval(s.upstream);
		if (upstream == '')
			fail('站点 ' + name + ': 反向代理必须填写 upstream');
		check(upstream, CH_UPSTREAM, '站点 ' + name + ' upstream');
		push(lines, '\treverse_proxy ' + upstream);
	} else {
		let root = sval(s.static_root);
		if (root == '')
			root = st.data_dir;
		check(root, CH_PATH, '站点 ' + name + ' static_root');
		push(lines, '\troot * ' + root);
		push(lines, is_on(s.browse) ? '\tfile_server browse' : '\tfile_server');
	}

	push(lines, '}');
	return lines;
}

/* ---------- 总装 ---------- */

function render(ctx) {
	let st = {
		listen_port: opt(ctx, 'listen_port', '80'),
		data_dir: opt(ctx, 'data_dir', '/mnt'),
		log_on: is_on(opt(ctx, 'log', '1')),
		log_dir: opt(ctx, 'log_dir', '/tmp/caddy/requests.log'),
		bin: opt(ctx, 'bin_dir', '/usr/bin/caddy'),
		auto_https: is_on(opt(ctx, 'auto_https', '1')),
		auto_cert: is_on(opt(ctx, 'auto_cert', '1')),
		tls_cert: opt(ctx, 'tls_cert', ''),
		tls_key: opt(ctx, 'tls_key', '')
	};

	check(st.listen_port, CH_PORT, 'listen_port');
	let port_num = int(st.listen_port);
	if (port_num < 1 || port_num > 65535)
		fail('listen_port 超出范围: ' + st.listen_port);
	check(st.data_dir, CH_PATH, 'data_dir');
	check(st.log_dir, CH_PATH, 'log_dir');
	check(st.bin, CH_PATH, 'bin_dir');

	/* 自动证书关闭时强制自定义证书路径 */
	if (!st.auto_cert) {
		if (st.tls_cert == '' || st.tls_key == '')
			fail('「自动证书」已关闭：必须填写证书文件路径与私钥文件路径');
		check(st.tls_cert, CH_PATH, 'tls_cert');
		check(st.tls_key, CH_PATH, 'tls_key');
	}

	let out = [];

	/* 全局配置 */
	push(out, '# ========== 全局配置 ==========');
	push(out, '{');
	push(out, '\tadmin off');
	if (!st.auto_https) {
		push(out, '\t# 禁用自动 HTTPS（阻止 Caddy 自动监听 80/443）');
		push(out, '\tauto_https off');
		push(out, '\t# 禁用默认的 HTTP 端口（80）');
		push(out, '\thttp_port 0');
		push(out, '\t# 禁用默认的 HTTPS 端口（443）');
		push(out, '\thttps_port 0');
	}
	if (!st.auto_cert) {
		push(out, '\t# 关闭 ACME 证书自动管理（使用自定义证书）');
		push(out, '\tacme_ca none');
	}
	push(out, '}');
	push(out, '');

	/* 通用片段 */
	push(out, '# ========== 通用片段 ==========');
	push(out, '(common) {');
	push(out, '\theader {');
	push(out, '\t\t# 隐藏 Caddy 版本号');
	push(out, '\t\t-Server');
	push(out, '\t\t# 强制浏览器以后只走 HTTPS');
	push(out, '\t\tStrict-Transport-Security "max-age=31536000; includeSubDomains; preload"');
	push(out, '\t\t# 禁止浏览器猜测响应内容类型');
	push(out, '\t\tX-Content-Type-Options "nosniff"');
	push(out, '\t\t# 防止页面被别人的站点用 <iframe> 嵌进去，启用会导致 PVE 无法看到终端');
	push(out, '\t\t# X-Frame-Options "DENY"');
	push(out, '\t}');
	push(out, '\t# 启用压缩传输');
	push(out, '\tencode gzip');
	if (st.log_on) {
		push(out, '\t# 访问日志');
		push(out, '\tlog {');
		push(out, '\t\toutput file ' + st.log_dir + ' {');
		push(out, '\t\t\troll_size     1MiB');
		push(out, '\t\t\troll_local_time');
		push(out, '\t\t\troll_keep     5');
		push(out, '\t\t\troll_keep_for 120h');
		push(out, '\t\t}');
		push(out, '\t}');
	}
	push(out, '}');
	push(out, '');

	/* 证书片段 */
	if (!st.auto_cert) {
		push(out, '# ========== 证书片段 ==========');
		push(out, '(custom-cert) {');
		push(out, '\ttls ' + st.tls_cert + ' ' + st.tls_key);
		push(out, '}');
		push(out, '');
	}

	/* 站点条目依次列出 */
	let sites = [];
	ctx.foreach('caddy', 'proxy_site', function(s) {
		push(sites, s);
	});

	if (length(sites) == 0)
		push(out, '# 暂无站点条目，请在 LuCI「站点管理」中添加');

	for (let s in sites) {
		let block = render_site(s, st);
		if (length(block) == 0)
			continue;
		for (let l in block)
			push(out, l);
		push(out, '');
	}

	return join('\n', out) + '\n';
}

let out_path = ARGV[0];
if (!out_path)
	fail('用法: generate.uc <输出路径>');

let ctx = cursor();
if (!ctx)
	fail('无法初始化 UCI');

let content = render(ctx);

if (writefile(out_path, content) == null)
	fail('写入 ' + out_path + ' 失败');
