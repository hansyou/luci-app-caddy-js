# luci-app-caddy

[OpenWrt LuCI](https://github.com/openwrt/luci) 插件，用于通过 Web 界面管理 [Caddy Web Server](https://caddyserver.com/)。

本项目为 [lmq8267/luci-app-caddy](https://github.com/lmq8267/luci-app-caddy) 的 **JS 重构版本**，将原有的 Lua/CBI 架构迁移为现代 LuCI JS 架构。

## 特性

- **文件服务器**：提供基于 Web 的文件浏览和访问功能
- **WebDAV 支持**：可选启用 WebDAV 服务
- **认证功能**：支持为文件服务器和 WebDAV 分别配置账号密码
- **日志查看**：实时日志查看，支持暂停刷新和清空
- **状态监控**：显示 Caddy 运行状态、运行时长、CPU/内存占用、版本信息
- **配置验证**：可验证 Caddyfile 配置文件是否正确
- **防火墙集成**：自动配置 WAN 口访问规则
- **多语言支持**：简体中文、繁体中文、韩语、日语

## 架构对比

| 特性 | 原版 (Lua/CBI) | 本版 (JS) |
|------|---------------|-----------|
| 控制器 | `luasrc/controller/caddy.lua` | `root/usr/share/luci/menu.d/luci-app-caddy.json` |
| 视图 | `luasrc/model/cbi/caddy/*.lua` | `htdocs/luci-static/resources/view/caddy/basic.js` |
| 模板 | `luasrc/view/caddy/*.htm` | JS 中 `E()` 函数动态生成 |
| RPC | Lua controller 中的 `call()` | `root/usr/share/rpcd/ucode/luci.caddy` (Ucode) |
| ACL | 无 | `root/usr/share/rpcd/acl.d/luci-app-caddy.json` |

## 项目结构

```
├── caddy/                         # Caddy 二进制包（预编译下载）
│   └── Makefile
├── luci-app-caddy/                # LuCI Web 管理界面
│   ├── Makefile
│   ├── htdocs/
│   │   └── luci-static/
│   │       └── resources/
│   │           └── view/
│   │               └── caddy/
│   │                   ├── basic.js          # 主设置页面
│   │                   └── logs.js           # 日志查看页面
│   ├── po/
│   │   ├── templates/
│   │   │   └── caddy.pot                     # 翻译模板
│   │   ├── zh_Hans/
│   │   │   └── caddy.po                      # 简体中文
│   │   ├── zh_Hant/
│   │   │   └── caddy.po                      # 繁体中文
│   │   ├── ko/
│   │   │   └── caddy.po                      # 韩语
│   │   └── ja/
│   │       └── caddy.po                      # 日语
│   └── root/
│       ├── etc/
│       │   ├── config/caddy                  # UCI 默认配置
│       │   ├── caddy/Caddyfile               # Caddy 配置文件模板
│       │   ├── init.d/caddy                  # 服务启停脚本
│       │   └── uci-defaults/luci-caddy       # 首次安装初始化脚本
│       └── usr/share/
│           ├── luci/
│           │   └── menu.d/
│           │       └── luci-app-caddy.json   # LuCI 菜单定义
│           └── rpcd/
│               ├── acl.d/
│               │   └── luci-app-caddy.json   # ACL 权限定义
│               └── ucode/
│                   └── luci.caddy            # Ubus RPC 接口
└── README.md
```

## 编译

```bash
# 克隆 OpenWrt SDK
git clone https://github.com/openwrt/openwrt.git
cd openwrt

# 更新 feeds
./scripts/feeds update -a
./scripts/feeds install -a

# 将本项目放入 package 目录
git clone https://github.com/MomoFlora/luci-app-caddy.git package/luci-app-caddy

# 配置编译选项
make menuconfig
# Network -> Web Servers/Proxies -> 选择 caddy
# LuCI -> 3. Applications -> 选择 luci-app-caddy

# 编译
make package/caddy/compile V=s
make package/luci-app-caddy/compile V=s
```

## 安装

```bash
# 上传 ipk 到路由器后安装
opkg install caddy_*.ipk
opkg install luci-app-caddy_*.ipk

# 重启 LuCI
/etc/init.d/uhttpd restart
# 或
/etc/init.d/rpcd restart
```

## 使用

安装完成后，在 LuCI 界面导航至 **服务 > Caddy** 即可访问管理页面。

## 许可证

[Apache License 2.0](LICENSE)

## 致谢

- [lmq8267/luci-app-caddy](https://github.com/lmq8267/luci-app-caddy) - 原版 Lua/CBI 实现
- [caddyserver/caddy](https://github.com/caddyserver/caddy) - Caddy Web Server
- [sbwml/luci-app-mosdns](https://github.com/sbwml/luci-app-mosdns) - JS 版 LuCI 插件参考
