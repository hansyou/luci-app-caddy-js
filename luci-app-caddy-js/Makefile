# Copyright (C) 2016 Openwrt.org
#
# This is free software, licensed under the Apache License, Version 2.0 .
#

include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-caddy-js

LUCI_TITLE:=LuCI support for caddy
LUCI_PKGARCH:=all
LUCI_DEPENDS:=+rpcd-mod-ucode +ucode +ucode-mod-fs +ucode-mod-uci +curl +openssl-util
PKG_VERSION:=1.0
PKG_RELEASE:=3

define Package/$(PKG_NAME)/conffiles
/etc/config/caddy
/etc/caddy
endef

# 升级前保存旧 UCI 配置：旧包未将 /etc/config/caddy 声明为 conffile，
# opkg 升级可能覆盖它；uci-defaults 迁移脚本会从该备份找回旧 schema。
define Package/$(PKG_NAME)/preinst
#!/bin/sh
if [ -f /etc/config/caddy ] && [ ! -f /etc/caddy/uci_caddy_backup ]; then
	mkdir -p /etc/caddy
	cp /etc/config/caddy /etc/caddy/uci_caddy_backup
fi
exit 0
endef

define Package/$(PKG_NAME)/postrm
#!/bin/sh
[ -f /etc/caddy/Caddyfile ] && rm -rf /etc/caddy/Caddyfile >/dev/null 2>&1
 return 0
endef

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
