include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-netdash
PKG_VERSION:=1.0.0
PKG_RELEASE:=2
PKG_LICENSE:=Apache-2.0
PKG_LICENSE_FILES:=LICENSE
PKG_MAINTAINER:=x-dr

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-netdash
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=NetDash - Lightweight OpenWrt Network Dashboard
  URL:=https://github.com/x-dr/luci-app-netdash
  PKGARCH:=all
  DEPENDS:=+luci-base +rpcd +rpcd-mod-ucode +ucode +ucode-mod-fs +ucode-mod-ubus +ucode-mod-uci
endef

define Package/luci-app-netdash/description
  Lightweight, theme-independent OpenWrt network dashboard with real-time
  per-device speed monitoring, traffic trends, dual domestic/overseas exit IP
  display, connection flow graph, and hardware/NSS status overview.
endef

define Package/luci-app-netdash/conffiles
/etc/config/netdash
endef

define Build/Compile
endef

define Package/luci-app-netdash/install
	$(CP) ./root/. $(1)/
	chmod 0755 \
		$(1)/etc/init.d/netdash-collector \
		$(1)/usr/libexec/netdash-run
	$(INSTALL_DIR) $(1)/www
	$(CP) ./htdocs/. $(1)/www/
endef

define Package/luci-app-netdash/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
rm -rf /tmp/luci-indexcache.* /tmp/luci-modulecache
[ -f /usr/lib/opkg/status ] && touch /usr/lib/opkg/status 2>/dev/null || true
[ -f /lib/apk/db/installed ] && touch /lib/apk/db/installed 2>/dev/null || true
[ -w /proc/sys/net/netfilter/nf_conntrack_acct ] && echo 1 > /proc/sys/net/netfilter/nf_conntrack_acct 2>/dev/null || true
/etc/init.d/rpcd reload >/dev/null 2>&1 || true
/etc/init.d/netdash-collector enable >/dev/null 2>&1 || true
/etc/init.d/netdash-collector restart >/dev/null 2>&1 || true
exit 0
endef

define Package/luci-app-netdash/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
[ "$${PKG_UPGRADE}" = "1" ] && exit 0
[ "$$1" = "upgrade" ] && exit 0
/etc/init.d/netdash-collector stop >/dev/null 2>&1 || true
/etc/init.d/netdash-collector disable >/dev/null 2>&1 || true
rm -rf /tmp/netdash-history.json /tmp/netdash-history.json.new \
       /tmp/netdash-daily.json /tmp/netdash-daily.json.new \
       /tmp/netdash-public-ip.json /tmp/netdash-public-ip.json.new \
       /tmp/netdash-public-ip.lock \
       /tmp/netdash-conn-rate.tsv /tmp/netdash-conn-rate.tsv.new
exit 0
endef

define Package/luci-app-netdash/postrm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
[ "$${PKG_UPGRADE}" = "1" ] && exit 0
[ "$$1" = "upgrade" ] && exit 0
rm -rf /tmp/luci-indexcache.* /tmp/luci-modulecache
[ -f /usr/lib/opkg/status ] && touch /usr/lib/opkg/status 2>/dev/null || true
[ -f /lib/apk/db/installed ] && touch /lib/apk/db/installed 2>/dev/null || true
/etc/init.d/rpcd reload >/dev/null 2>&1 || true
exit 0
endef

$(eval $(call BuildPackage,luci-app-netdash))
