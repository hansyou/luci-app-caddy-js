# luci-app-caddy-js

[OpenWrt LuCI](https://github.com/openwrt/luci) 插件，用于通过 Web 界面管理 [Caddy Web Server](https://caddyserver.com/)：反向代理、静态站点、自动 HTTPS、一键升级官方二进制。

面向 [OpenWrt LuCI](https://github.com/openwrt/luci) 的 Caddy 管理插件。开发计划、技术决策与架构设计见 [AGENTS.md](AGENTS.md)。

## 特性

- **结构化配置，不面对 Caddyfile**：在「站点管理」中维护反向代理 / 静态站点条目，Caddyfile 完全由生成器自动产出，禁止手工编辑。
- **统一配置存储**：UCI（`/etc/config/caddy`）是唯一配置来源，消除 UCI 与 Caddyfile 双写不同步问题。
- **事务性保存**：保存 = 生成 → `caddy validate` 校验 → 通过才落盘并 reload；错误配置永远不会到达运行中的服务，校验失败自动回滚。
- **官方二进制，零本地编译**：页面内查看当前版本与最新版本，一键升级（sha256 校验、原子替换、失败自动回滚旧二进制）；也可上传自行编译的 Caddy 二进制（同样校验、原子替换、失败回滚）。
- **自动证书**：单一开关决定证书模式——开启走 ACME 自动签发/续期（需公网域名，站点在 80/443）；关闭则为自定义证书模式（不占用 80/443，强制填写证书/私钥路径并生成统一证书片段），适合内网自签或域名服务商签发的通配证书场景。
- **反向代理**：支持 `host:port` 与 Unix Socket 后端。
- **静态站点**：支持独立根目录与目录浏览。
- **HTTP Basic 认证**：可为单个条目设置账号密码（密码以 hash 形式生成，不明文写入 Caddyfile）。
- **状态监控**：运行状态、版本、运行时长、CPU/内存占用（读取 `/proc`，不依赖 top）。
- **日志查看**：访问日志实时查看、暂停刷新与清空。
- **无自动防火墙写操作**：不修改防火墙配置，仅在页面提示需要放行的端口。
- **自动证书（acme.sh DNS-01）**：DNS 验证签发通配证书（`*.基础域`），支持 Cloudflare / 阿里云 / 腾讯云 / AWS Route 53 / GoDaddy，ZeroSSL / Let's Encrypt 可选，crond 每日自动续期——家庭宽带无公网 80/443 也能用自动证书。
- **多语言**：简体中文、繁体中文、日语、韩语。

## 页面说明

安装后在 LuCI 导航至 **服务 > Caddy**，包含四个页面：

| 页面         | 功能                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| **站点管理** | 反向代理 / 静态网站两个模块，行式表格增删改与排序。每站点独立端口（留空默认：HTTPS 8443、其余 8080）；填写域名 = HTTPS 站点（证书来源由「自动证书」开关决定），留空域名 = 通配明文站点 |
| **状态**     | 运行状态、版本信息（当前 vs 最新）、重启服务、一键升级官方二进制、上传自定义二进制                          |
| **设置**     | 全局设置：启用开关、自动证书、默认根目录、日志开关；只读查看生成的 Caddyfile                |
| **日志**     | 访问日志结构化展示（表格，状态着色，最近 50 条）+ 运行日志 + **acme.sh 证书任务日志**（申请/续期状态与完整输出）；状态筛选与搜索、自动刷新、清空；展示日志文件路径供终端查看                                  |

## 使用

### 添加反向代理

1. **服务 > Caddy > 站点管理 > 添加**
2. 类型选择「反向代理」，填写 `域名`（可留空）与 `上游地址`（如 `192.168.1.10:8080`）
3. 点击「保存并应用」——配置会先校验再生效，校验失败会显示错误原因并回滚

### 添加静态站点

1. 类型选择「静态站点」，填写 `文档根目录`（留空则用全局默认根目录）
2. 需要目录列表时勾选「目录浏览」

### 启用自动 HTTPS（公网域名）

1. 条目填写公网域名并勾选「启用 HTTPS」
2. 确保域名 A 记录指向本设备，且防火墙放行 80/443 端口
3. Caddy 自动申请并续期证书，HTTP 自动跳转 HTTPS

### 自定义证书（内网 / 通配证书场景）

1. **设置**：关闭「自动证书」——自动切换为自定义证书模式（不占用 80/443，站点改在监听端口提供服务）
2. 填写「证书文件路径」与「私钥文件路径」（如 `/mnt/certs/_.example.com.crt` / `.key`）
3. 所有填写域名的站点自动启用 HTTPS 并使用该证书（HTTPS 默认开启，个别条目可显式关闭）

### 生成的 Caddyfile 结构

配置全部由面板维护，生成结果保持结构化分节，便于排障阅读：

```
# ========== 全局配置 ==========
{
	admin off
	auto_https off
}

# ========== 通用片段 ==========
(common) {
	header { -Server; Strict-Transport-Security ...; X-Content-Type-Options "nosniff" }
	encode gzip
	log { output file /tmp/caddy/requests.log { ... } }
}

# ========== 证书片段 ==========
(custom-cert) {
	tls /mnt/certs/_.example.com.crt /mnt/certs/_.example.com.key
}

# ========== 站点：gitea.example.com ==========
gitea.example.com:56789 {
	import common
	import custom-cert
	reverse_proxy 10.0.0.111:3000
}
```

> 生成结果只保留 `# ==========` 分节横幅注释，不生成细粒度注释。`(common)` 通用片段恒定包含安全响应头（隐藏版本号、HSTS、禁止 MIME 嗅探）与 gzip 压缩，访问日志跟随「启用日志」开关。

### 外网访问

出于安全考虑，本插件**不会自动修改防火墙**。如需外网访问，请在 **网络 > 防火墙** 中手动放行各站点的端口（自动证书条目还需放行 80/443 用于签发验证）。

### 自动证书（DNS 验证，无需公网端口）

勾选「自动证书」→ 方法选「DNS（acme.sh）」→ 选择 DNS 服务商（Cloudflare / 阿里云 / 腾讯云 / AWS Route 53 / GoDaddy）并填写对应凭据、通配基础域与注册邮箱，**保存并应用**即可：后台自动申请 `*.基础域 + 基础域` 通配证书（ZeroSSL / Let's Encrypt 可选），成功后自动生效并每日自动续期；失败原因显示在状态页「acme.sh 管理」。acme.sh 本体在状态页安装（官方下载或上传均可）。

### 一键升级 Caddy

**服务 > Caddy > 状态 > 一键升级**：从 GitHub Release 下载官方二进制 → sha256 校验 → 原子替换 → 重启服务。任一步失败均保留旧二进制。下载慢时可先开启代理（脚本会自动尝试 `http://10.0.0.1:7890` / `http://127.0.0.1:7890`）。

## 编译

> **日常开发无需本地构建树**：本包为 `PKGARCH:=all` 纯 LuCI 包（无编译代码），推代码后在 GitHub Actions 手动触发（或推 tag 自动触发）即可产出 ipk + apk 两种格式，从 run 页面或 Releases 下载即可。CI 构建约需 **10-15 分钟**（apk 约 10 分钟、ipk 约 15 分钟，两条腿并行）。以下本地编译流程仅在需要离线迭代时使用。

```bash
# 克隆 OpenWrt SDK
git clone https://github.com/openwrt/openwrt.git
cd openwrt

# 更新 feeds
./scripts/feeds update -a
./scripts/feeds install -a

# 将本项目放入 package 目录
git clone https://github.com/hansyou/luci-app-caddy-js.git package/luci-app-caddy-js

# 配置编译选项
make menuconfig
# LuCI -> 3. Applications -> 选择 luci-app-caddy-js

# 编译
make package/luci-app-caddy-js/compile V=s
```

> Caddy 本体不再随包编译，安装后在「状态」页一键下载官方二进制即可。依赖 `rpcd-mod-ucode`、`ucode`、`ucode-mod-fs`、`ucode-mod-uci`（均由 LUCI_DEPENDS 自动安装）。

### 同时产出 ipk 与 apk 两种包

包格式由构建树决定：**OpenWrt 24.10 及更早（opkg）产 `.ipk`，25.12 及更新（apk）产 `.apk`**，同一棵树无法同时产出两种格式。需要两种包时分别用对应版本的 SDK 各编一次即可，本项目 Makefile 无需改动（`conffiles`/`preinst`/`postrm` 由构建系统自动转换）。

CI 的 release 构建已按此配置：matrix 分 `openwrt-24.10`（→ ipk）与 `openwrt-25.12`（→ apk）两条腿，产物分别命名 `x86_64-openwrt-24.10-ipk.tar.gz`、`x86_64-openwrt-25.12-apk.tar.gz`。本地手动双编：

```bash
# 24.10 SDK → .ipk
git clone -b openwrt-24.10 https://github.com/openwrt/openwrt.git sdk-24.10
# 25.12 SDK → .apk
git clone -b openwrt-25.12 https://github.com/openwrt/openwrt.git sdk-25.12
# 两个目录里分别执行：
#   ./scripts/feeds update -a && ./scripts/feeds install -a
#   将本项目放入 package/luci-app-caddy-js 后 make defconfig
#   make package/luci-app-caddy-js/compile V=s
```

## 安装

```bash
# OpenWrt 24.10 及更早（opkg / .ipk）
opkg install luci-app-caddy-js_*.ipk

# OpenWrt 25.12 及更新（apk / .apk）
apk add --allow-untrusted luci-app-caddy-js_*.apk

# 重启 LuCI 后端
/etc/init.d/rpcd restart
```

安装后进入 **服务 > Caddy > 状态**，点击「一键升级」下载 Caddy 二进制，然后在「站点管理」添加条目即可。

## 路线图

- **P2 备选**（acme.sh 自动证书二期）：更多 DNS 服务商、自定义 env 透传、按站点单域名证书、申请日志/失败重试、staging 测试模式。设计见 [AGENTS.md](AGENTS.md) §11。

## 许可证

[Apache License 2.0](LICENSE)

## 致谢

- [caddyserver/caddy](https://github.com/caddyserver/caddy) - Caddy Web Server
- [sbwml/luci-app-mosdns](https://github.com/sbwml/luci-app-mosdns) - JS 版 LuCI 插件参考
