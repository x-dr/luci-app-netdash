# luci-app-netdash

面向 **OpenWrt / ImmortalWrt / LibWrt（23.05 / 24.10 / 25.12+ ucode LuCI）** 的通用轻量级家庭网络仪表盘插件。

## 核心特性

- **单包一体化（`PKGARCH:=all`）**：纯 `ucode` + 原生 JS/CSS，无架构相关二进制依赖，打包体积 ~100 KB，同时原生支持 `apk`（25.12+）与 `opkg`（23.05 / 24.10）。
- **主题无关**：不修改或捆绑 LuCI 主题外壳，默认融合原生 **Bootstrap**（浅色 / 深色自动适配），注册在顶栏首位 **「主页」**。
- **境内外双出口 IP 卡片**：顶部第 4 卡原生展示境内公网 IPv4（路由器端 B 站 → 腾讯多源兜底）与境外出口 IPv4/IPv6（浏览器直查 `https://ip.xxd.workers.dev/`，不落盘，切换代理节点后点右上角「刷新」即时更新）。
- **零依赖 SVG 可视化**：15 分钟实时双线曲线、今日 24 小时柱状图、近 7 天趋势图、单设备微折线，以及实时连接监控弹窗中的 **SVG 流向关系图**（节点点击聚焦/钻取 + `198.18.0.0/15` Fake-IP 自动标注）。
- **终端管理闭环**：点击任意客户端滑出右侧详情抽屉，查看无线协商规格与近 7 天流量，支持自定义设备名/图标/接入方式覆盖、就地增删改原生 `/etc/config/dhcp` 静态 IP 绑定，以及一键跳转到该设备的实时连接视图。
- **低闪存写入与高负载保护**：实时曲线与境内 IP 缓存驻留 `/tmp` 内存盘，每日统计按 6 小时 / 跨天 / 退出原子落盘至 `/etc/netdash/daily-stats.json`；高连接数自动降频（> 3500 降为 6s，> 6000 降为 9s）。
- **通用硬件与加速识别**：支持 ARM/x86/IPQ60xx（含 `wcss` Wi-Fi 热区）CPU 与 Wi-Fi 双温度、DSA/`br-lan`/`swconfig`/USB 物理接口自动探测（无 Wi-Fi / 无 USB 自动隐藏）、多 WAN 与旁路由自适应，以及 **QCA NSS ECM** / MTK HNAT / SFE / nftables 流卸载识别。

## 安装与卸载

从 [GitHub Releases](https://github.com/x-dr/luci-app-netdash/releases) 下载对应格式安装包上传至路由器 `/tmp`：

### OpenWrt 25.12+（`apk`）

```sh
apk add --allow-untrusted /tmp/luci-app-netdash-*.apk
```

卸载（干净恢复默认菜单，不改动任何网络/防火墙配置）：

```sh
apk del luci-app-netdash
```

### OpenWrt 23.05 / 24.10（`opkg`）

```sh
opkg install /tmp/luci-app-netdash_*_all.ipk
```

卸载：

```sh
opkg remove luci-app-netdash
```

## 源码集成到 OpenWrt / 360V6 CI 编译

### 方式一：直接克隆到 `package/`

```sh
git clone --depth 1 https://github.com/x-dr/luci-app-netdash.git package/luci-app-netdash
```

在 `.config` 中启用（同时确保移除旧的主题型仪表盘）：

```text
# CONFIG_PACKAGE_luci-theme-maofan is not set
# CONFIG_PACKAGE_luci-app-maofan is not set
CONFIG_PACKAGE_luci-app-netdash=y
```

### 方式二：作为自定义 Feed 引入

在 `feeds.conf.default` 中追加：

```text
src-git netdash https://github.com/x-dr/luci-app-netdash.git
```

随后执行：

```sh
./scripts/feeds update netdash
./scripts/feeds install luci-app-netdash
```

## UCI 配置说明（`/etc/config/netdash`）

```uci
config main 'main'
	option brand_title ''                        # 页头自定义标题（留空自动读取设备型号）
	option wan 'auto'                            # 上联监控接口：auto 或逗号分隔的接口名（如 wan,wan2）
	option wifi_query 'auto'                     # 无线探测方式：auto / ubus / cli
	option collector '1'                         # 是否启用后台低频采集守护进程
	option interval '3'                          # 采样间隔（1-30 秒）
	option history_minutes '15'                  # 内存实时曲线窗口（1-60 分钟）
	option temp_layout 'grid'                    # 双温度排布：grid（双列） / stack（纵向）
	option domestic_ip_auto '1'                  # 开机 / 重连 / 每 12 小时自动刷新境内公网 IP
	list domestic_ip_urls 'https://api.live.bilibili.com/xlive/web-room/v1/index/getIpInfo'
	list domestic_ip_urls 'https://r.inews.qq.com/api/ip2city'
	option overseas_ip_enabled '1'               # 是否启用浏览器端境外出口 IP 直查
	option overseas_ip_url 'https://ip.xxd.workers.dev/'
```

所有设置均可在仪表盘右上角 **「设置」** 弹窗中可视化修改，并支持一键导出 / 导入 JSON 备份（含全部自定义设备名与图标）。

## 实机验收命令（OpenWrt SSH）

```sh
# 1. 验证 ubus 快照与 NSS / 境内外设置字段
ubus call netdash snapshot '{"history":true}'

# 2. 验证连接计数与 conntrack 字节统计已自动开启
cat /proc/sys/net/netfilter/nf_conntrack_acct

# 3. 检查后台采集器运行状态与内存占用（目标 RSS < 10 MB）
/etc/init.d/netdash-collector status
ps w | grep collector.uc
```

## 本地测试与检查

```sh
# 包结构、ACL/Menu 一致性、版本号同步、Shell / JS / ucode 语法检查
python3 tests/check_package.py

# 全部 ucode 后端单元测试（需本地已安装 ucode）
for t in tests/ucode/*.test.uc; do ucode -L "$PWD/tests/ucode/mocks" "$t"; done

# 全部前端核心逻辑与 DOM 集成测试（Node.js 24+）
node --test tests/js/*.test.mjs
```

## 设计文档与许可证

- 完整架构、接口协议与里程碑设计见 [docs/luci-app-netdash-design.md](docs/luci-app-netdash-design.md)。
- 本项目基于 [Apache-2.0](LICENSE) 开源，致谢与版权声明见 [NOTICE](NOTICE)。
