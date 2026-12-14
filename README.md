# luci-app-netdash

面向 **OpenWrt / ImmortalWrt / LibWrt（23.05 / 24.10 / 25.12+ ucode LuCI）** 的通用轻量级家庭网络仪表盘插件。

> 本项目基于 [huladabang/luci-theme-maofan](https://github.com/huladabang/luci-theme-maofan)（Apache-2.0）修改与重构而来：将其内置仪表盘剥离主题外壳、重构为独立通用的 `PKGARCH:=all` 单包应用，并新增境内外双出口 IP 卡片、QCA NSS 硬件加速识别、Fake-IP 流向标注等特性，同时移除 STUN 探测、壁纸与在线更新器以保持极致轻量。

## 核心特性

- **单包一体化（`PKGARCH:=all`）**：后端纯 `ucode + rpcd + UCI + procd`，前端基于 **React 19 + TypeScript + Tailwind CSS 4 + shadcn/ui（Base UI）+ Zustand + TanStack Query / Virtual + Lucide React** 通过 Vite 预构建为单文件静态产物（无架构相关二进制依赖、OpenWrt 源码编译无需 Node.js），打包体积 ~250 KB，同时原生支持 `apk`（25.12+）与 `opkg`（23.05 / 24.10）。
- **主题无关（Shadow DOM 隔离）**：不修改或捆绑 LuCI 主题外壳，通过 Shadow DOM + Tailwind CSS 4 `@property` 宿主注入实现样式双向隔离，自动同步原生 **Bootstrap** 浅色 / 深色模式，注册在顶栏首位 **「主页」**。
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

## 本地开发、构建与测试

```sh
# 1. 前端本地开发预览（内置 Mock OpenWrt 数据）
cd frontend && npm install && npm run dev

# 2. 前端类型检查、Vitest 单测与生产构建（自动产出 htdocs/luci-static/resources/netdash/app/netdash.js 与 manifest.js）
cd frontend && npm run typecheck && npm run test && npm run build

# 3. 包结构、ACL/Menu 一致性、manifest 哈希校验、Shell / JS / ucode 语法检查
python3 tests/check_package.py

# 4. 全部 ucode 后端单元测试（需本地已安装 ucode）
for t in tests/ucode/*.test.uc; do ucode -L "$PWD/tests/ucode/mocks" "$t"; done
```

## 项目来源、致谢与许可证

- **项目来源与致谢**：本项目基于开源项目 [huladabang/luci-theme-maofan](https://github.com/huladabang/luci-theme-maofan)（Apache-2.0）修改开发，感谢原作者出色的仪表盘信息架构与交互设计。相比原项目，本项目主要做了以下改动：
  - 将仪表盘从主题包彻底解耦为独立、主题无关的 LuCI 应用插件，原生适配 Bootstrap 浅色 / 深色模式；
  - 拆分前后端模块化架构，合并为单个 `PKGARCH:=all` 轻量包，同时支持 OpenWrt 23.05/24.10（`opkg`）与 25.12+（`apk`）；
  - 将「NAT 类型」卡片替换为「境内外双出口 IP」卡片（后端 B 站 → 腾讯境内探测 + 浏览器直查境外接口）；
  - 增强高通 QCA NSS ECM 加速与 IPQ60xx `wcss` 热区识别、Fake-IP（`198.18.0.0/15`）连接标注；
  - 移除 STUN 探测、壁纸管理、在线更新器等非核心功能，降低内存与闪存写入开销。
- **设计文档**：完整架构、接口协议与里程碑设计见 [docs/luci-app-netdash-design.md](docs/luci-app-netdash-design.md)。
- **许可证**：本项目继续遵循 [Apache-2.0](LICENSE) 开源，详见 [NOTICE](NOTICE)。
