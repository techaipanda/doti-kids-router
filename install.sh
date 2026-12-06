#!/bin/sh
# 家庭上网守护（本地版）安装脚本：
#   1) 本地离线包直接安装：sh install.sh /tmp/doti-kids-router_3.0.0-1_all.ipk
#   2) 从 GitHub Releases 自动下载安装：sh install.sh [tag，默认 latest]
REPO='techaipanda/doti-kids-router'
MIRRORS="${DOTI_MIRRORS:-https://gh-proxy.com/https://github.com/$REPO/releases
https://ghfast.top/https://github.com/$REPO/releases
https://github.com/$REPO/releases}"
TMP=/tmp/doti-install

say() { echo "[家庭守护] $*"; }
die() { echo "[家庭守护] ✗ $*" >&2; rm -rf "$TMP"; exit 1; }

[ "$(id -u)" = 0 ] || die "请使用 root 账号执行安装"
[ -r /etc/openwrt_release ] || die "当前系统不是 OpenWrt，无法安装"
. /etc/openwrt_release
v="$DISTRIB_RELEASE"; maj=${v%%.*}; rest=${v#*.}; min=${rest%%.*}
case "$maj$min" in
*[!0-9]*|"") say "系统版本：$v" ;;
*) if [ "$maj" -lt 22 ] || { [ "$maj" -eq 22 ] && [ "$min" -lt 3 ]; }; then
	die "需要 OpenWrt 22.03 及以上版本（当前为 $v）"
   fi
   say "系统版本：OpenWrt $v" ;;
esac

if command -v opkg >/dev/null 2>&1; then PM=opkg
elif command -v apk >/dev/null 2>&1; then PM=apk
else die "未检测到 opkg 或 apk 软件包管理器"; fi

nft -v >/dev/null 2>&1 || command -v fw4 >/dev/null 2>&1 || die "缺少 firewall4（nftables），请使用官方 OpenWrt 22.03 及以上"
free=$(df -k /overlay 2>/dev/null | awk 'NR==2 {print $4}')
[ -n "$free" ] && [ "$free" -lt 600 ] && die "路由器 /overlay 剩余空间只有 ${free}KB，至少需要 600KB"

WDRV=$(uci -q show wireless 2>/dev/null | sed -nE "s/^wireless\.[^.]+\.type='?([^']*)'?$/\1/p" | sort -u | tr '\n' ',' | sed 's/,$//')
case ",$WDRV," in
,,|,mac80211,) ;;
*) say "⚠ 提示：检测到无线驱动为 $WDRV（非开源 mac80211），可能无法自动开关孩子 WiFi。" ;;
esac

rm -rf "$TMP"; mkdir -p "$TMP"
PKGF=""

if [ -n "${1:-}" ] && [ -f "$1" ]; then
	cp "$1" "$TMP/" || die "无法读取本地安装包 $1"
	PKGF="$TMP/${1##*/}"
	say "使用本地安装包：$1"
else
	TAG="${1:-latest}"
	FILE="doti-kids-router_all.$([ "$PM" = apk ] && echo apk || echo ipk)"
	say "正在从 $REPO 下载 $FILE（$TAG）……"
	for m in $MIRRORS; do
		URL=$([ "$TAG" = latest ] && echo "$m/latest/download/$FILE" || echo "$m/download/$TAG/$FILE")
		rm -f "$TMP/$FILE"
		if command -v uclient-fetch >/dev/null 2>&1; then
			uclient-fetch -q -T 45 -O "$TMP/$FILE" "$URL" >/dev/null 2>&1
		else
			wget -q -T 45 -O "$TMP/$FILE" "$URL" >/dev/null 2>&1
		fi
		[ -s "$TMP/$FILE" ] && { PKGF="$TMP/$FILE"; break; }
	done
	[ -n "$PKGF" ] || die "下载失败，请手动下载安装包上传到 /tmp 后执行：sh install.sh /tmp/$FILE"
fi

# 如曾安装过旧版更新器包则一并卸载，避免被覆盖
if [ "$PM" = apk ]; then
	apk info -e doti-kids-router-updater >/dev/null 2>&1 && apk del doti-kids-router-updater >/dev/null 2>&1
else
	opkg status doti-kids-router-updater 2>/dev/null | grep -q '^Status:.* installed' && opkg remove doti-kids-router-updater >/dev/null 2>&1
fi

say "开始安装软件包……"
if [ "$PM" = opkg ]; then
	mkdir -p "$TMP/nolists"
	sed "s#^lists_dir .*#lists_dir ext $TMP/nolists#" /etc/opkg.conf > "$TMP/off.conf"
	grep -q '^lists_dir' "$TMP/off.conf" || echo "lists_dir ext $TMP/nolists" >> "$TMP/off.conf"
	if opkg -f "$TMP/off.conf" install --force-reinstall "$PKGF" > "$TMP/out" 2>&1; then
		cat "$TMP/out"
	else
		say "本地依赖不足，尝试联网更新索引后安装……"
		opkg update >/dev/null 2>&1
		opkg install --force-reinstall "$PKGF" || { cat "$TMP/out"; die "安装失败"; }
	fi
else
	apk add --allow-untrusted --no-network "$PKGF" >/dev/null 2>&1 || apk add --allow-untrusted "$PKGF" || die "安装失败"
fi

rm -rf "$TMP"
LAN_IP=$(uci -q get network.lan.ipaddr 2>/dev/null | awk '{print $1}' | cut -d/ -f1)
say "✓ 安装成功！"
say "请在连接家里主 WiFi 后，用手机或电脑浏览器直接打开："
say "  http://${LAN_IP:-192.168.1.1}:8900/"
say "  （或访问路由器 LuCI 后台「服务 → 家庭上网守护」）"
