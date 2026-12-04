# AGENTS.md — luci-app-caddy-js 开发计划与技术约束

本文档记录**开发计划、技术决策、架构设计与约束**（技术性内容）。
产品介绍、使用方法、部署说明见 `README.md`。两者必须随代码同步更新。

## 1. 项目定位

全新的 Caddy Web 管理软件，目标：

- **结构化配置**：用户通过 Web 面板管理反向代理/静态站点条目，**不直接面对 Caddyfile**。
- **零本地编译**：Caddy 使用官方 release 二进制，页面内查看当前/最新版本并一键升级。
- **事务性保存**：配置生成 → 校验通过才落盘 → 传统 reload，错误配置永远不会到达运行中的服务。

## 2. 已确认决策（用户拍板，不得擅自更改）

| # | 决策 | 内容 |
|---|------|------|
| D1 | 官方二进制 | Caddy 使用 GitHub Release 官方 Linux 二进制，页面展示当前版本 vs 最新版本，支持一键升级。**不需要 webdav / cgi 模块**，功能聚焦纯反代 + 静态站点 |
| D2 | 无自动防火墙 | 绝不写入 firewall 配置（放行提示仅保留在文档中，页面说明文案已按用户要求精简移除） |
| D3 | 统一配置存储 | **UCI (`/etc/config/caddy`) 为唯一事实来源**，Caddyfile 完全由生成器产出。提供快捷的反代条目配置面板 |
| D4 | 热加载暂缓 | **不做 Admin API 热加载**（`caddy reload`），沿用传统 `/etc/init.d/caddy reload`（stop + start）。因此 `admin off` 保持默认关闭，无需开放 2019 端口。热加载列为远期可选项 |
| D5 | 小优化可做 | RPC 层加固、配置正确性检测、状态采集改进——照做（见 §6、§7） |
| D6 | 自动证书 acme.sh | 自动证书走 **acme.sh DNS-01**（官方二进制无 DNS 插件，家庭宽带无公网 80/443）；**仅通配证书**（用户填基础域，一张 `*.域 + 域` 覆盖全部站点）；P1 仅 Cloudflare（API Token 单字段）；CA 默认 **ZeroSSL**、可选 Let's Encrypt；证书落 `/etc/caddy/{基础域}.crt(fullchain)/.key`，acme.sh 装 `/etc/caddy/acme`。**证书直接落 `/etc/caddy/{基础域}.crt(fullchain)/.key`（不建 certs 子目录——子目录无人 mkdir 曾导致 install-cert 失败且不可恢复）**。详细设计见 §11 |

推论（由 D1/D4 派生，实施时遵循）：

- 基础 Caddyfile 全局块只需 `admin off`。
- `caddy validate` 是独立进程、不依赖 Admin API，**仍然是保存事务的强制关卡**（见 §5）。
- 传统 reload 会重置 uptime、有秒级中断——这是 D4 接受的代价，不视为 bug。

## 3. 目录结构（已实现）

```
luci-app-caddy-js/
├── AGENTS.md                          # 本文件（技术/计划）
├── README.md                          # 产品介绍/使用/部署
├── luci-app-caddy-js/
│   ├── Makefile
│   ├── htdocs/luci-static/resources/view/caddy/
│   │   ├── sites.js                   # 站点条目 CRUD 面板（核心页）
│   │   ├── status.js                  # 状态监控 + 版本查看/一键升级
│   │   ├── settings.js                # 全局设置（监听端口、HTTPS/证书、默认根目录、日志开关）
│   │   └── logs.js                    # 日志查看（沿用现有实现）
│   ├── root/
│   │   ├── etc/
│   │   │   ├── config/caddy           # UCI：全局段 + proxy_site 条目段
│   │   │   ├── caddy/Caddyfile        # 生成产物（运行时覆盖，不再手工编辑）
│   │   │   ├── init.d/caddy           # 只负责：读 UCI → 调生成器 → procd 拉起
│   │   │   └── uci-defaults/luci-caddy-js
│   │   └── usr/share/
│   │       ├── caddy/generate.uc      # 唯一的配置生成器（init.d 与 RPC 共用）
│   │       ├── luci/menu.d/luci-app-caddy-js.json
│   │       └── rpcd/
│   │           ├── ucode/luci.caddy   # RPC 方法（见 §6）
│   │           └── acl.d/luci-app-caddy-js.json  # 新增 RPC 必须同步登记
│   └── po/                            # 多语言（新增词条同步 pot/po）
└── .github/workflows/release-build.yml # 仅构建 luci-app-caddy-js（caddy/ 目录已删除）
```

## 4. UCI 配置 Schema（D3）

```uci
config caddy 'main'                    # 全局段
    option enabled '0'
    option data_dir '/mnt'             # 默认静态根目录
    option log '1'
    option log_dir '/tmp/caddy/requests.log'
    option bin_dir '/usr/bin/caddy'
    option version ''                  # 当前已安装版本（升级时写入）
    option auto_cert '1'               # 单开关：1 = ACME 自动证书（80/443）；0 = 自定义证书模式（生成 auto_https off、站点走 listen_port + custom-cert，tls_cert/tls_key 必填）
    option acme_method 'caddy'          # 自动证书方法：caddy = 自带 ACME；dns = acme.sh DNS-01
    option acme_ca 'zerossl'            # acme.sh 用：zerossl | letsencrypt
    option acme_base_domain ''          # acme.sh 用：通配基础域
    option dns_provider 'cf'            # DNS 服务商：cf | ali | tencent | aws | gd
    option acme_token ''                # cf：Cloudflare API Token
    option acme_ali_key ''              # ali：AccessKey ID
    option acme_ali_secret ''           # ali：AccessKey Secret
    option acme_tencent_id ''           # tencent：SecretId
    option acme_tencent_key ''          # tencent：SecretKey
    option acme_aws_id ''               # aws：Access Key ID
    option acme_aws_key ''              # aws：Access Key Secret
    option acme_gd_key ''               # gd：API Key
    option acme_gd_secret ''            # gd：API Secret
    option acme_email ''                # acme.sh 用：ACME 账户邮箱
    option proxy ''                     # 下载代理（可选，如 http://192.168.1.2:7890）；留空纯直连
    option tls_cert ''                 # 自定义证书路径（PEM）
    option tls_key ''                  # 自定义私钥路径（PEM）

config proxy_site 'blog'               # 每个站点一个匿名/named section
    option type 'reverse_proxy'        # reverse_proxy | static
    option enabled '1'
    option domain 'blog.example.com'   # 空 = 通配明文（按本条目 port 监听）
    option port '8443'                 # 每站点独立端口；留空默认：HTTPS 8443 / 其余 8080
    option upstream '192.168.1.10:8080'# type=reverse_proxy
    option static_root '/mnt/www/blog' # type=static
    option browse '0'                  # type=static 时目录浏览
    option tls '0'                     # 1 = 启用 HTTPS（地址含义随 auto_https 变化，见 §5.1）
    option auth '0'                    # Basic Auth 开关
    option username 'admin'
    option password '123456'           # 明文存储，生成时调 caddy hash-password 现场 hash
```

约束：
- 配置迁移：由 `uci-defaults` 自动完成（迁移前备份原 Caddyfile）。
- 不提供 raw Caddyfile 编辑逃生口（用户未采纳）；复杂需求属远期范围。

## 5. 保存/应用事务（核心流程）

```
面板保存
  → 写 UCI（此时尚不生效）
  → 调 generate.uc 渲染到临时文件 /etc/caddy/Caddyfile.gen
  → caddy validate --config /etc/caddy/Caddyfile.gen --adapter caddyfile
  ├─ 失败 → 返回错误（含行号/上下文）到页面；UCI 回滚为上一次值；旧 Caddyfile 与服务原样不动
  └─ 通过 → 原子替换 /etc/caddy/Caddyfile
           → /etc/init.d/caddy reload（D4：传统 stop+start）
           → 提示成功
```

要点：
- **校验是保存的前置关卡**，不提供"先应用再手动 validate"的旧顺序。
- 生成器 `generate.uc` 只有一份实现，init.d 启动路径与 RPC 保存路径都调它，避免两处逻辑漂移。
- 密码不落盘到 Caddyfile 明文：生成时执行 `caddy hash-password --plaintext <pw>`（现有做法保留）。
- **实现偏差（已落实）**：临时文件用 `/etc/caddy/Caddyfile.gen` 而非 `/tmp` 下——`rename()` 与目标同目录才是真正原子替换（跨文件系统 mv 不原子）。校验/回滚语义与上图一致。
- 失败回滚后前端会 `uci.unload + load` 重新拉取服务端状态并重渲染表单，避免客户端残留"看似已保存"的假状态。
- 面板唯一保存入口是 `save_config`（表单的 `handleSaveApply` 钩子接管）；`handleSave` 置空隐藏普通"保存"按钮，避免出现只暂存不生效的中间态。

### 5.1 Caddyfile 生成结构（结构化分节）

生成器按固定分节输出，与手工维护的结构一致：

```
# ========== 全局配置 ==========
{ admin off [+ auto_https off] }      # auto_https off 仅在 auto_cert=0（自定义证书模式）生成
# ========== 通用片段 ==========
(common) { header{...} encode gzip [log{...}] }      # 恒定包含；log 跟随 main.log 开关
# ========== 证书片段 ==========
(custom-cert) { tls <tls_cert> <tls_key> }           # 仅 auto_cert=0 时
# ========== 站点：<域名> ==========
<地址> { import common [import custom-cert] [basic_auth] reverse_proxy|root+file_server }
```

站点地址规则（**HTTPS 默认开启**：`tls` 未显式填 `0` 即视为启用，自定义证书模式下站点自动携带证书）：

| 条目 | auto_cert=1（自动证书） | auto_cert=0（自定义证书） |
|------|--------------------------|---------------------------|
| 有域名 + HTTPS | `域名:端口`（ACME 自动 HTTPS，验证走 80/443） | `域名:端口`（import custom-cert） |
| 有域名 + 显式关闭 HTTPS | `http://域名:端口` | `http://域名:端口` |
| 无域名 | `:端口`（忽略 HTTPS 标志，通配明文） | 同左 |

端口规则：每站点独立 `port` 字段（设置页不再有全局监听端口）；留空时按条目生效形态取默认——HTTPS 条目（有域名）8443，其余 8080。

约束：auto_cert=0 时 `tls_cert`/`tls_key` 必填（页面与生成器双重强制）；`import custom-cert` 仅在 有域名 + HTTPS + auto_cert=0 时生成。

## 6. RPC 层设计（`luci.caddy`）

| 方法 | 用途 | 备注 |
|------|------|------|
| `get_status` | 运行状态/版本/uptime/CPU/内存 | CPU/内存改读 `/proc/<pid>/stat`、`/proc/<pid>/status`，弃用 `top\|grep`；CPU 为运行时长内的均值占用 |
| `get_log` / `clear_log` | 日志读取/清空 | `get_log` 返回尾部 300KB（`tail -c`）+ `path` 字段；前端负责结构化展示（请求日志表格 + 运行日志，兼容 2.11 嵌套 `request.*` 与旧扁平格式） |
| `validate` | 重新生成临时文件并执行校验 | 不落盘、不生效，排障/预检用 |
| `save_config` | 执行 §5 完整事务 | 前端唯一保存入口；DNS 模式证书未就绪时改为：提交 UCI → 后台申请 → 成功后自动生效（返回 `pending: true`） |
| `get_latest_version` | GitHub `releases/latest` | 结果本地缓存 24h（缓存文件内含时间戳）；超时/失败返回"获取失败"，不阻塞页面 |
| `upgrade_binary` | 下载并替换新版二进制 | 无参数，始终升级到最新版；见 §7 |
| `install_binary` | 安装前端上传的自定义二进制 | 消费 `/tmp/caddy/caddy-upload`（前端 256KB 分块 base64 上传）；与 `upgrade_binary` 共用 `activate_binary`（校验 → 原子替换 → 失败回滚 → 记录版本 → reload） |
| `get_generated_config` | 只读展示生成结果 | 排障用，设置页底部展示 |
| `acme_status` | acme.sh 版本/依赖(curl,openssl)/证书列表 | 证书信息用 `openssl x509` 解析自 `/etc/caddy/*.crt` |
| `acme_latest_version` | acme.sh 最新版本 | GitHub releases，24h 缓存 |
| `acme_issue` | 申请通配证书（issue + install-cert） | DNS-01 via Cloudflare；fullchain 落 `/etc/caddy/{基础域}.crt`，注册续期 reloadcmd |
| `acme_renew` | 立即续期 | `acme.sh --renew` |
| `acme_install` | 安装/更新 acme.sh | 优先消费 `/tmp/caddy/acme-upload`（前端上传），否则下载官方 release；归档 cp 覆盖以保留账户/域名状态 |
| `acme_log` | 任务日志（尾部 100KB）+ 任务状态 | `/tmp/caddy/acme-task.log`；日志页「acme.sh 日志」区块展示 |

加固要求（D5，已落实）：
- 所有 shell 拼接的路径/参数一律经 `sq()` 单引号转义后由 `popen` 执行（`run(argv)` 统一入口）；未校验的 UCI 值绝不裸拼命令。注：不使用 `popen` 数组、`mkdtemp` 等较新特性，保证对较早 ucode 运行时的兼容。
- 读文件一律经 `readfile`，不 `popen("cat ...")`。
- `acl.d/luci-app-caddy-js.json` 每新增一个方法必须同步登记，否则前端调不通。

## 7. 官方二进制下载与升级（D1）

- **架构映射表**（已按 OpenWrt `DISTRIB_ARCH` 实现，缺省回退 `uname -m`）：
  `aarch64_*` → `linux_arm64`；`arm_*`/`armv7*` → `linux_armv7`；`x86_64` → `linux_amd64`；`i386/i486/i586/i686` → `linux_386`；`mips*` → **官方无资产，页面明确提示不支持**（提示可将 bin_dir 指向自备二进制）。
- 下载流程：`releases/latest` 取版本 → 拉 `caddy_<ver>_checksums.txt` → 下载 tar.gz 到临时目录 → sha256 校验（`sha256sum`）→ 解出 `caddy` → 检查目标分区剩余空间（`df -k`，二进制约 40-50MB，不足时提示改用外接盘 `bin_dir`）→ 拷贝到目标目录 `.caddy.new` → 原子 rename 替换 `bin_dir` → `caddy version` 运行验证 → 写 UCI `version` → reload。
- 任一步失败：保留旧二进制（替换前先改名 `.caddy.bak`，验证失败自动改回），回滚并报告错误。
- 网络：GitHub 属大陆外资源，下载按 直连 → `http://10.0.0.1:7890` → `http://127.0.0.1:7890` 依次尝试（curl 存在时才走代理分支，uclient-fetch/wget 兜底）；持续慢/不通时返回"获取失败"并提示用户开启代理，不长时间等待。
- 升级按钮属**有风险操作**，页面弹确认框后才执行（涉及替换二进制 + 服务中断）。

## 8. 里程碑与验收 —— ✅ M1–M4 全部完成

**M1 — 清理与二进制管理** ✅
- 官方二进制管理落地；`status.js` 展示当前/最新版本（有新版本时高亮提示）；一键升级走通（含 sha256 校验失败、下载失败、运行验证失败的回滚路径）。
- 验收：`make package/luci-app-caddy-js/compile` 可通过；干净安装后菜单（站点管理/状态/设置/日志）可见、ACL 已登记全部 RPC 方法。

**M2 — 生成器与事务保存** ✅
- `generate.uc` 实现 §4 schema → Caddyfile；`save_config` 实现 §5 事务；校验失败时服务不受影响。
- 验收要点：故意写入非法 upstream/域名 → 生成器字符白名单或 `caddy validate` 拦截，保存报错且旧服务继续运行；合法配置 → reload 后新配置生效。

**M3 — 站点条目面板** ✅
- `sites.js` 完成 reverse_proxy / static 两类条目的增删改列表（`form.TypedSection` 声明式实现，支持排序、匿名条目一键添加）。
- 验收要点：纯面板操作完成"新增反代条目 → 编辑 upstream → 删除条目"闭环，全程不接触 Caddyfile。

**M4 — 打磨** ✅
- 状态采集 `/proc` 化、防火墙只读提示（设置页 + 站点页）、日志页、i18n 词条补全（81 条 × 简繁日韩）、README 同步。
- 验收：§2 全部决策落实；README/AGENTS 与代码一致。

## 9. 实现备注与已知限制（实施偏差记录）

实现与计划的偏差（均已与目标语义一致，记录备查）：

1. **临时文件路径**：§5 流程图已更新为 `/etc/caddy/Caddyfile.gen`（与目标 `/etc/caddy/Caddyfile` 同目录，`rename()` 才是真正原子替换）。
2. **端口**：已由全局 `listen_port` 改为**每站点 `port`**（留空默认 HTTPS 8443 / 其余 8080）。与 uhttpd 的 80/443 冲突时 caddy 起不来，改站点端口即可。
3. **Caddyfile 语法与结构**：认证使用 `basic_auth`（Caddy ≥ 2.8，官方二进制均为 2.8+）；全局块恒含 `admin off`（D4），自定义证书模式再加 `auto_https off`。**`http_port 0`/`https_port 0`/`acme_ca none` 经分析为冗余配置，已移除**（auto_https off 后无自动监听/ACME 可禁；`auto_https`/`auto_cert` 双开关合并为 `auto_cert` 单开关统一控制）。输出按 §5.1 分节（全局配置 → 通用片段 `(common)`（含 header/encode gzip/log）→ 证书片段 `(custom-cert)` → 依次站点），站点统一 `import common`，自定义证书模式下 `import custom-cert`。**注释只保留 `# ==========` 分节横幅**，不生成块内细粒度注释。
4. **ucitrack**：不注册 ucitrack——保存事务自行 commit + reload，ucitrack 会造成双重 reload（D4 的 reload 是 stop+start，有秒级中断）。
5. **配置迁移**：Makefile 的 conffiles 含 `/etc/config/caddy`；`preinst` 将其备份到 `/etc/caddy/uci_caddy_backup`，`uci-defaults` 按 live → 备份 → `caddy-opkg` 三个来源探测历史配置格式（特征字段 `port`/`cmd`），迁移完成后清理备份避免二次迁移。
6. **生成器宽容度**：空条目（刚添加未配置）跳过不报错，非法值严格报错——配合 LuCI「添加即暂存」的行为，避免半成品条目阻断服务启动。
7. **RPC 全部无参数**：`upgrade_binary` 始终升级到最新版，`validate` 校验当前 UCI 生成结果，规避 rpcd ucode 插件传参差异。
8. **ucode 兼容性**：只使用长期稳定的全局函数（`substr/index/rindex/replace/trim/split/join/push/int/sprintf/time/warn/exit`）与 fs/uci 模块基础 API（`readfile/writefile/stat/unlink/rename/popen/cursor`）；不用 `popen` 数组、`mkdtemp`、`statvfs`、`json()` 等较新特性。
9. **已知限制**：
   - 多站点共用同一 `log_dir` 时，日志滚动各自独立，可能出现滚动竞争（建议条目多时改为每站点独立日志——远期项）。
   - 通配域名（`*.example.com`）不支持（官方二进制无 DNS 插件，自动 HTTPS 无法签发通配证书）。
   - mips 系列架构无官方二进制，仅支持使用自备二进制（`bin_dir`）。
   - Admin API 热加载仍为远期可选项（D4）。
10. **服务端错误信息**（RPC/generate 返回的校验与升级错误）目前为中文固定文案，未走 i18n（用户界面文案已全量四语言）。
11. **包格式（ipk / apk）**：包格式由构建树决定——24.10 树产 `.ipk`（opkg），25.12+ 树产 `.apk`（apk），单树不能双产。双格式发布 = 双 SDK 各编一次；同一份 Makefile 通用（`include/package-pack` 按树配置自动选打包器并转换 `conffiles`/`preinst`/`postrm`）。CI 已按 `openwrt-24.10`（ipk）/`openwrt-25.12`（apk）分腿构建，产物命名带格式后缀。依赖写法避免带版本约束（两种格式的约束语法不同，当前 `LUCI_DEPENDS` 无约束，安全）。
12. **运行时依赖**：`rpcd-mod-ucode`（rpcd 的 ucode 插件，负责加载 `/usr/share/rpcd/ucode/` 下的脚本，**非 rpcd 核心自带**）、`ucode`、`ucode-mod-fs`、`ucode-mod-uci`。缺任何一项都会导致 `luci.caddy` ubus 对象不注册，前端所有 RPC 报错。`fs`/`uci` 均为 ucode 的独立模块包，不是内置。
13. **ucode 语法踩坑（实测于路由器 ucode 2025-08）**：
    - **`join(sep, array)` 参数顺序与 JS 相反**（分隔符在前）；`split/substr/index/replace/trim/sprintf/push` 均为 JS 习惯顺序，已逐一实测。
    - **`#` 不是注释**！ucode 只支持 `//` 和 `/* */`；shebang 行（`#!`）除外。写 `#` 注释会直接语法错误、脚本静默加载失败（前端表现为所有 RPC 报错）。
    - 排查口诀：`ubus -v list luci.caddy` 看对象是否注册 → `ucode /usr/share/rpcd/ucode/luci.caddy` 看语法 → `logread` 看 rpcd 报错。
14. **前端布局策略（argon 主题适配）**：
    - 页面无固定宽度上限（与主题其他页一致自适应伸缩）。断点与 argon 对齐：**≥1281px** 强制表格布局 + 显式列宽（表头/输入框对齐、勾选列紧凑）；**≤1280px** 交还主题的响应式堆叠（每格带 data-title 标签、可换行），仅清除桌面遗留的内联列宽。
    - 密码框 DOM 为 `div.control-group > input.cbi-input-password(type=text) + button`——**不是** `input[type=password]`，样式必须按类名选中并用 flex 强制 input 与显示按钮同行。
    - 资源 URL 的 `?v=` 取自 `version.luciversion`（LuCI 版本，**永不变化**）：部署新前端后浏览器可能继续用缓存，需硬刷新。页面右下角常驻 **UI build** 标记用于识别实际运行的前端版本。

## 10. 工程约束（沿用全局规则）

- 不自动 `git commit` / `push`；不自动启动长期服务。一次性编译/测试命令可运行。
- 危险操作（升级二进制、删除、覆盖）执行前向用户确认。
- 每次代码改动后同步更新 `README.md` 与本文件对应章节。
- 包管理：本项目为 OpenWrt make 体系，不涉及 pnpm/uv。
- 新增用户可见文案必须补 `po/templates/caddy.pot` 及 zh_Hans/zh_Hant/ja/ko。

## 11. 自动证书（acme.sh DNS-01）—— ✅ P1 已实现

> 状态：**P1 已实现并部署**。v2 调整（用户反馈）：**取消「申请证书」按钮，改为保存时自动申请**——保存 → 提交 UCI → 后台任务申请证书（防重复并发）→ 成功后自动生成配置+重启；失败则状态页显示"证书任务：失败"，配置不生效。申请为后台异步任务（写 `/tmp/caddy/acme-task.status`），根治同步 RPC 超时问题。下载代理改为 UCI `proxy` 可选项，**代码不再硬编码任何代理地址**。v3（用户拍板）：**日志页新增「acme.sh 日志」区块**展示任务状态+完整输出（申请/续期状态由此可查），cron 续期输出改写入同一日志（失败不再静默）、任务启动即 truncate 日志；请求/运行日志显示条数 200→50；**失败纯手动重试**（改配置再保存触发），不做自动重试（防 CA 频率限制）。

### 11.1 目标与约束

- 家庭宽带普遍无公网 80/443 → Caddy 自带 ACME（HTTP/ALPN 验证）不可用；官方二进制无 DNS 插件（D1）→ 用 **acme.sh 做 DNS-01 验证**签发，产出证书文件供 Caddy `tls` 引用。
- **只做通配证书**：用户填基础域，申请 `*.基础域 + 基础域` 一张证书覆盖全部站点（一般用户够用；高级需求不服务）。
- **服务商**（v4 扩充）：Cloudflare（`dns_cf`/CF_Token）、阿里云（`dns_ali`/Ali_Key+Ali_Secret）、腾讯云（`dns_tencent`/Tencent_SecretId+SecretKey）、AWS Route 53（`dns_aws`）、GoDaddy（`dns_gd`）。UI 按服务商联动显示对应凭据字段（`acme_provider()` 表驱动）；更多服务商按需追加（华为云等因认证复杂暂不收）。
- **CA 默认 ZeroSSL**（与 acme.sh 默认一致），可选 Let's Encrypt（`--server zerossl|letsencrypt` 切换）。

### 11.2 证书流（acme.sh 两步走）

```
设置页：基础域 + CA + CF Token + 注册邮箱 →「申请证书」
  → acme.sh --issue --dns dns_cf -d *.域 -d 域 --server <CA> --home /etc/caddy/acme
  → acme.sh --install-cert -d 域
        --fullchain-file /etc/caddy/{基础域}.crt   ← 必须 fullchain（含中间证书）
        --key-file      /etc/caddy/{基础域}.key
        --reloadcmd     "/etc/init.d/caddy reload"       ← 续期落位后自动重载
crond 每日 acme.sh --cron --home /etc/caddy/acme → 自动续期（路径与 reloadcmd 由 install-cert 承接）
```

要点：
- `.crt` 装 **fullchain**（LE/ZeroSSL 均需中间证书，只放叶子浏览器报错）。
- 续期完全由 acme.sh 承接（install-cert 注册的路径 + reloadcmd），插件不写续期逻辑。
- 凭据 UCI 明文存储（本地设备）；acme.sh 的 domain.conf 亦存明文，属工具自身行为。
- **代理不注入 acme.sh**（v5 教训）：实测代理环境变量会把 acme.sh 的出网带断（curl 7），而 ZeroSSL/Cloudflare API 在国内可直连；UCI `proxy` 仅用于插件自身的 GitHub 下载尝试（失败自动直连兜底）。**证书落 `/etc/caddy/` 直放，不建 certs 子目录**（子目录无人 mkdir 会导致 install-cert 静默失败留 0 字节残骸——v5 修复，任务内亦补 `mkdir -p` 兜底）。
- **acme.sh 必须整包安装**（含 `dnsapi/`）：只装主脚本会出现 "Cannot find DNS API hook for: dns_cf" 并回退到手动 TXT 模式；`acme_install` 官方下载路径为整包解压（含 dnsapi），上传单脚本仅应急。

### 11.3 UCI 新增字段（main 段，待实施）

```uci
    option acme_method 'caddy'      # caddy = Caddy 自带 ACME（默认，现状）；dns = acme.sh DNS-01
    option acme_ca 'zerossl'        # zerossl | letsencrypt（acme_method=dns 时生效）
    option acme_base_domain ''      # 通配基础域，如 550293.xyz
    option acme_token ''            # Cloudflare API Token
    option acme_email ''            # ACME 账户邮箱
```

### 11.4 生成器行为

- `auto_cert=1 + acme_method=dns` → 与自定义证书模式同款输出：`auto_https off` + `(custom-cert)` 片段引用 `/etc/caddy/{基础域}.crt/.key`，站点规则不变。
- **证书文件不存在 → 生成器报错**，保存事务拦截并提示"先申请证书"（复用 §5 校验闸门）。
- `acme_method=caddy`（默认）→ 现状行为不变。

### 11.5 RPC（待实施，注册进 acl.d）

| 方法 | 用途 |
|------|------|
| `acme_status` | acme.sh 版本 / 依赖检测（curl、openssl）/ 证书列表（`openssl x509` 解析 `/etc/caddy/*.crt`） |
| `acme_latest_version` | 最新版本检测（24h 缓存；实施时补充） |
| `acme_issue` | 同步申请：issue → install-cert，错误透传前端 |
| `acme_renew` | 立即续期 |
| `acme_install` | 上传的 acme.sh 落位（`/etc/caddy/acme`，chmod +x） |

上传复用现有 cgi-upload 模式（`/tmp/caddy/acme-upload`），与二进制上传同款 UI。

### 11.6 状态页「acme.sh 管理」模块

- **版本行**：当前 / 最新版本、检查更新、**上传安装**（同 caddy 二进制管理的交互）。
- **依赖状态**：curl / openssl 缺失红色提示（包依赖声明 `+curl +openssl-util`）。
- **证书状态**：域名 / 到期时间 / 状态 + 「立即续期」按钮。

### 11.7 依赖与 cron

- Makefile `LUCI_DEPENDS` 追加 `+curl +openssl-util`。
- crontab（uci-defaults 写入并确保 crond 启用）：
  `0 0 * * * /etc/caddy/acme/acme.sh --cron --home /etc/caddy/acme >/dev/null 2>&1`

### 11.8 设置页提示联动

- 方法=默认：现有提示（需本机域名解析且 80/443 可被访问）。
- 方法=DNS：改为"无需公网端口，仅需 DNS 服务商 API 权限"。

### 11.9 实施阶段

- **P1**：上述全量闭环（设置页方法选择 → 申请 → 生成器引用 → crond 续期 → 状态页管理）。
- **P2（备选）**：更多 DNS 服务商、自定义 env 透传、按站点单域名证书、申请日志/失败重试、staging 测试模式。
