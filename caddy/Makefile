include $(TOPDIR)/rules.mk

PKG_NAME:=caddy
PKG_VERSION:=2.11.3
PKG_RELEASE:=1

PKG_BUILD_DIR:=$(BUILD_DIR)/$(PKG_NAME)-$(PKG_VERSION)

include $(INCLUDE_DIR)/package.mk

define Package/caddy
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=Web Servers/Proxies
  TITLE:=Fast, multi-platform web server with automatic HTTPS
  URL:=https://caddyserver.com
endef

define Download/caddy-amd64
  FILE:=caddy-amd64-upx
  URL_FILE:=caddy-amd64-upx
  URL:=https://github.com/lmq8267/caddy/releases/download/v$(PKG_VERSION)
  HASH:=skip
endef

define Download/caddy-arm64
  FILE:=caddy-arm-upx
  URL_FILE:=caddy-arm-upx
  URL:=https://github.com/lmq8267/caddy/releases/download/v$(PKG_VERSION)
  HASH:=skip
endef

define Build/Prepare
	$(call Download/caddy-amd64)
	$(call Download/caddy-arm64)
endef

define Package/caddy/install
	$(INSTALL_DIR) $(1)/usr/bin
ifeq ($(ARCH),x86_64)
	$(INSTALL_BIN) $(DL_DIR)/caddy-amd64-upx $(1)/usr/bin/caddy
else ifeq ($(ARCH),aarch64)
	$(INSTALL_BIN) $(DL_DIR)/caddy-arm-upx $(1)/usr/bin/caddy
endif
endef

$(eval $(call BuildPackage,caddy))
