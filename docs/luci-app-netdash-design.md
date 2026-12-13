# `luci-app-netdash` 通用 OpenWrt 网络仪表盘设计文档

> 项目形态：独立 GitHub 仓库（`luci-app-netdash`），单包一体化交付，适用于 OpenWrt / ImmortalWrt / LibWrt / iStoreOS（23.05 / 24.10 / 25.12+ ucode LuCI）。  
> 文档范围：架构设计、仓库目录结构、数据接口协议、前后端模块拆分、通用硬件适配、开发里程碑与验收标准（本文档不包含具体实现代码）。

---

## 1. 项目定位与设计原则

### 1.1 项目定位

`luci-app-netdash` 是一个**主题无关、零第三方编译依赖、低闪存写入**的通用 OpenWrt 家庭网络仪表盘插件。设计上参考了 `luci-app-maofan` 与 `maofan-data` 的信息组织与交互体验，但彻底剥离主题外壳、STUN 二进制、壁纸抓取、在线覆盖升级等耦合能力，面向现代 ucode LuCI 从零进行模块化重写。

### 1.2 核心设计原则

1. **单包一体化**：前端视图、后端 `rpcd` 接口、`procd` 采集守护进程、菜单与 ACL、默认配置全部打包进单一架构无关包 `luci-app-netdash`（`PKGARCH:=all`），同时原生支持 OpenWrt 25.12+ `.apk` 与 23.05/24.10 `.ipk`。
2. **纯仪表盘、不侵入主题**：不提供也不修改 LuCI 主题外壳；默认完美融合原生 **Bootstrap**（浅色/深色），同时通过 `.nd-` 隔离样式兼容其他 ucode LuCI 主题。
3. **数据诚实与低开销**：
   - 实时波形、连接缓存、境内公网 IP 全部驻留 `/tmp` 内存盘；
   - 每日/近 7 天统计每 6 小时、跨天或关机时原子落盘一次到 `/etc/netdash/daily-stats.json`，保护嵌入式路由器 Flash 寿命；
   - 无 `nlbwmon` 时自动使用内核 `nf_conntrack` 零依赖统计，高连接数时自动降频采样保护低算力 CPU。
4. **境内外双出口 IP 原生分离**：
   - 彻底去除 STUN 探测与「NAT 类型」卡片，顶部第 4 卡原生设计为 **「出口 IP」**（境内 + 境外双行 + 右上角统一刷新）；
   - 境内公网由路由器后端 `curl` 多源兜底查询并缓存；境外出口由浏览器直接 `fetch` 查询，不依赖代理插件是否开启本机代理，切换代理节点后即时可刷。
5. **通用硬件优先，同时补齐高通 NSS 短板**：覆盖 ARM（高通 IPQ / 联发科 MTK / 博通等）与 x86_64 软路由，原生支持识别 **QCA NSS / ECM 硬件加速**。
6. **开源许可**：采用 **Apache-2.0** 许可证开源；在 `NOTICE` 与 `README.md` 中清晰署名致谢 `luci-theme-maofan` 的设计参考与 OpenWrt/LuCI 开源生态。

### 1.3 与 MaoFan 套件的结构对比

| 维度 | MaoFan 原套件 | `luci-app-netdash`（本设计） |
|---|---|---|
| 软件包数量 | 3~4 个（主题 + 应用 + 数据 + C 静态 STUN） | **1 个**（纯 `PKGARCH:=all`，零 C 编译） |
| LuCI 主题影响 | 自带主题外壳与登录壁纸页 | **无主题侵入**，默认原生 Bootstrap |
| 顶部第 4 卡 | NAT 类型（依赖 STUN） | **出口 IP**（境内多源兜底 + 境外浏览器直查） |
| 流量加速识别 | MTK HNAT / SFE / 流卸载（不识别高通 NSS） | 新增 **QCA NSS / ECM** 识别，兼容 HNAT / SFE / 流卸载 |
| 后台外联项 | STUN + 必应壁纸 + 浏览器版本更新检查 | **仅境内公网 IP（12h/重连）** + 按需网关 ping；无壁纸、无在线覆盖升级 |
| 代码可维护性 | 单文件 3000~5000 行，耦合主题与多场景补丁 | 按功能拆分为高内聚小模块，自主仓库零补丁漂移 |

---

## 2. 系统兼容性与通用硬件适配矩阵

### 2.1 固件与环境兼容性

| 固件 / 版本 | 包管理器 | 兼容级别 | 说明 |
|---|---|---|---|
| OpenWrt / ImmortalWrt / LibWrt **25.12+** | `apk` | 一级支持 | 主力验证环境（含 360V6 `LibWrt 25.12-nss`），源码编入与 `.apk` 独立安装均支持 |
| OpenWrt / ImmortalWrt **24.10** | `opkg` | 一级支持 | ucode LuCI 原生支持 |
| OpenWrt / ImmortalWrt / iStoreOS **23.05** | `opkg` | 兼容支持 | 需具备 ucode LuCI（23.05 默认具备） |
| OpenWrt 22.03 及更早 Lua LuCI | `opkg` | 不支持 | 仅面向现代 JS + ucode LuCI，不背旧版 Lua 历史包袱 |

### 2.2 核心运行依赖（均为现代 LuCI 常见内置组件）

- 必选依赖：`luci-base`、`ucode`、`ucode-mod-fs`、`ucode-mod-ubus`、`ucode-mod-uci`、`rpcd`、`rpcd-mod-ucode`
- 推荐/自动探测（非强制依赖）：
  - `curl` 或 `uclient-fetch`：用于后端查询境内公网 IP（优先 `curl`，缺失时自动回退 `uclient-fetch`）；
  - `rpcd-mod-iwinfo` 或 `/usr/bin/iwinfo`：用于无线网络与 Wi-Fi 终端协商速率/信号查询（无无线网卡的 x86 软路由自动隐藏无线筛选项）；
  - `ip-full` 或 BusyBox `ip`：用于邻居表与内核 IPv6 地址查询；
  - `nlbwmon`：可选增强，未安装时无缝使用内置 `nf_conntrack` 统计；已安装时可按配置选择启用月度统计。

### 2.3 通用硬件适配策略

| 能力维度 | 通用检测与回退链路 |
|---|---|
| **CPU 温度** | 1. `/sys/class/thermal/thermal_zone*`（优先匹配 `cpu` / `soc` / `nss` / `x86_pkg_temp` / `coretemp` / `k10temp`，最低优先级 `acpitz`）<br>2. x86 回退读取 `/sys/class/hwmon/hwmon*`（`k10temp`、`zenpower`、`coretemp`）<br>3. 无传感器时优雅隐藏温度条或显示 `—` |
| **Wi-Fi 温度** | 1. `/sys/class/ieee80211/phy*/device/hwmon/hwmon*/temp1_input`<br>2. `/sys/class/hwmon/hwmon*` 匹配 `ath*`（含 `ath11k`）/ `mt7*` / `iwl*` / `wifi` / `wlan` / `phy`<br>3. 无无线硬件或无传感器时仅显示 CPU 温度，自动调整布局 |
| **无线查询** | 默认 `auto`：常规设备走 `ubus iwinfo`（含 `ath11k`、`mt76`）；检测到 Wi-Fi 7 `mld-*` 接口时自动切换独立 `iwinfo` CLI，避免旧版 `rpcd-mod-iwinfo` 崩溃 |
| **流量加速识别** | 按优先级依次检测：<br>1. **QCA NSS / ECM**：检测 `/sys/module/ecm`（及 `/sys/module/qca_nss_drv`）与内核调试节点，标记为 `NSS 硬件加速`<br>2. **MTK HNAT**：`/sys/kernel/debug/hnat/hook_toggle` 或 `turboacc`<br>3. **nftables 硬件/软件流卸载**：`firewall.@defaults[0].flow_offloading_hw` / `flow_offloading` 及 conntrack `[HW_OFFLOAD]`<br>4. **SFE**：`turboacc` fastpath 配置 |
| **物理网口面板** | 1. WAN 口：由活动 WAN 接口反推底层物理网卡（去 VLAN 后缀）<br>2. LAN 口：自动合并 DSA `lan*`、`/sys/class/net/<br-lan>/brif/*`、UCI `br-lan` ports 与 `/etc/board.json`（兼容 360V6 `wan`+`lan1..3` 与 x86 多网口 `eth0..N`）<br>3. 外部交换机：存在 `/sbin/swconfig` 且 `board.json` 定义 `switch` 时自动补充交换机端口<br>4. USB 接口：扫描 `/sys/bus/usb/devices/*`，无 USB 控制器时自动隐藏 USB 区域 |
| **上联模式** | 支持单 WAN、多 WAN（按 metric 排序并支持切换查看），以及无活动 WAN 且 LAN 带默认网关时的**旁路由自动回退** |

---

## 3. 独立 GitHub 仓库目录结构与打包规划

### 3.1 独立仓库目录树（`github.com/<owner>/luci-app-netdash`）

```text
luci-app-netdash/
├── LICENSE                                  # Apache-2.0
├── NOTICE                                   # 设计参考与开源致谢声明
├── README.md                                # 安装方式（源码集成 / apk / opkg）、配置与特性说明
├── Makefile                                 # OpenWrt 单包 Makefile（PKGARCH:=all，含 conffiles/postinst/prerm）
├── root/
│   ├── etc/
│   │   ├── config/
│   │   │   └── netdash                      # 默认 UCI 配置文件
│   │   ├── init.d/
│   │   │   └── netdash-collector            # procd 采集守护进程服务脚本
│   │   └── sysctl.d/
│   │       └── 99-netdash.conf              # 开机启用 net.netfilter.nf_conntrack_acct=1（低开销）
│   └── usr/
│       ├── libexec/
│       │   └── netdash-run                  # 有界超时命令包装器（防外网请求/子命令挂死）
│       └── share/
│           ├── luci/
│           │   └── menu.d/
│           │       └── zzz-luci-app-netdash.json   # 注册顶栏首位「主页」(admin/dashboard, order: 1)
│           ├── rpcd/
│           │   ├── acl.d/
│           │   │   └── luci-app-netdash.json       # 严格分离 read / write ubus 权限
│           │   └── ucode/
│           │       └── netdash.uc                  # rpcd-mod-ucode 插件入口（内存内调度各模块）
│           └── netdash/
│               ├── collector.uc             # 后台常驻采集循环（速率/CPU/设备/7天账本/境内IP/网关延迟）
│               ├── snapshot.uc              # 聚合仪表盘全量快照
│               ├── public_ip.uc             # 境内多源兜底公网 IPv4 探测（B 站 → 腾讯）
│               ├── connections.uc           # 实时 conntrack 列表解析、筛选与 Fake-IP 识别
│               ├── connections_graph.uc     # SVG 实时连接流向图节点/边聚合
│               ├── accounting.uc            # per-flow conntrack 增量算法（与可选 nlbwmon 适配）
│               ├── wan.uc                   # 单/多 WAN 与旁路由自动发现、网卡速率采样
│               ├── wifi.uc                  # iwinfo ubus / CLI 双模式无线与终端采集
│               ├── hardware.uc              # CPU/Wi-Fi 温度、NSS/HNAT/SFE 加速识别、网口/USB 探测
│               ├── device_ops.uc            # 自定义设备名/图标/接入方式保存
│               ├── static_ip.uc             # 原地 DHCP 静态租约读写与解绑
│               ├── settings.uc              # 设置保存与 JSON 备份导入/导出
│               └── iputil.uc                # IPv4/IPv6 规范化、压缩与公网段判定
├── htdocs/
│   └── luci-static/
│       └── resources/
│           ├── view/
│           │   └── netdash/
│           │       └── overview.js          # LuCI view 入口、RPC 声明与挂载生命周期
│           └── netdash/
│               ├── core.js                  # 格式化、速率/字节换算、剪贴板复制、轻量 DOM 工具
│               ├── exit_ip.js               # 顶部「出口 IP」双行卡片 + 浏览器直查境外 IP 逻辑
│               ├── charts.js                # 零依赖 SVG 15m/24h/7d 平滑曲线与微折线/柱状图
│               ├── clients.js               # 客户端表格、在线/离线切换、搜索/排序/频段筛选
│               ├── drawer.js                # 终端详情抽屉与原地静态 IP 分配表单
│               ├── connections.js           # 实时连接监控弹窗（SVG 流向关系图 + 连接列表双视图）
│               ├── settings.js              # 轻量设置弹窗（含配置备份恢复）
│               ├── dashboard.js             # 主页面装配、轮询调度与状态分发
│               └── netdash.css              # 带 .nd- 前缀、兼容 Bootstrap 浅/深色的独立样式表
├── tests/
│   ├── ucode/                               # 后端纯逻辑单元测试（WAN/conntrack/公网IP解析/连接图）
│   ├── js/                                  # 前端纯函数单元测试（core/exit_ip/图表缩放）
│   └── check_package.py                     # 打包结构、JSON/JS 语法、ACL/menu 一致性校验
└── .github/
    └── workflows/
        └── release.yml                      # 自动测试 + 产出 .ipk / .apk + SHA256SUMS.txt
```

### 3.2 与 `openwrt-ci`（360V6 及其他固件）的集成方式

- **源码编入固件（推荐）**：在 `libwrt-360v6.sh` 中将独立仓库 `luci-app-netdash` 克隆到 `package/luci-app-netdash`，在 `configs/360v6-ipq60xx-6.12-wifi.config` 中仅勾选 `CONFIG_PACKAGE_luci-app-netdash=y`（保持 `luci-theme-bootstrap=y`，不勾选 `nlbwmon`），并在 workflow 中校验 `luci-app-netdash` 存在、且无旧 MaoFan/STUN/`nlbwmon` 包。
- **独立安装（便于其他机型试用）**：独立仓库的 Release 同时产出架构无关的 `luci-app-netdash-<ver>.apk`（OpenWrt 25.12+）与 `luci-app-netdash_<ver>_all.ipk`（OpenWrt 23.05/24.10），直接通过包管理器安装/卸载，干净进入系统包数据库，不做绕过包管理器的解包覆盖。

---

## 4. 系统总体架构与数据流

### 4.1 架构流向图

```mermaid
flowchart LR
    subgraph Browser["浏览器（Bootstrap / 任意 ucode 主题）"]
        View["overview.js + dashboard.js"]
        ExitCard["顶部第4卡：出口 IP（境内 + 境外 + 统一刷新）"]
        Charts["流量趋势图（15m/24h/7d）& 上网信息（6行）"]
        Clients["客户端列表 + 终端详情抽屉"]
        ConnModal["实时连接弹窗（SVG关系图 + 列表）"]
    end

    subgraph Router["路由器后端（rpcd-mod-ucode + procd）"]
        RPC["ubus: netdash.*"]
        Col["netdash-collector（3s 内存采样 / 6h 落盘）"]
        PubIP["public_ip.uc（境内双源兜底）"]
        Mem["/tmp/netdash-*.json（内存环缓存）"]
        Disk["/etc/netdash/daily-stats.json（低频持久化）"]
        Sys["内核 sysfs / /proc/net/nf_conntrack / ubus"]
    end

    subgraph External["外部接口"]
        Bili["B 站 getIpInfo（境内主源）"]
        QQ["腾讯 ip2city（境内兜底）"]
        CF["ip.xxd.workers.dev（境外，CORS *）"]
    end

    Col --> Sys
    Col -->|"开机 / WAN重连 / 12h / 手动触发"| PubIP
    PubIP -->|"curl -4 优先绑WAN口"| Bili
    PubIP -.->|"主源失败兜底"| QQ
    PubIP --> Mem
    Col --> Mem
    Col -->|"6h / 跨天 / 退出"| Disk

    View -->|"3s 轮询 snapshot / 按需 connections"| RPC
    RPC --> Mem
    RPC --> Disk
    RPC --> Sys
    RPC --> ExitCard
    RPC --> Charts
    RPC --> Clients
    RPC --> ConnModal

    ExitCard -->|"首次打开 + 点击刷新：浏览器直连 fetch"| CF
    ExitCard -.->|"点击刷新：同步触发境内重查"| RPC
```

### 4.2 运行时存储与 Flash 写入控制

| 路径 | 介质 | 写入频率 | 用途 |
|---|---|---|---|
| `/tmp/netdash-history.json` | RAM (`tmpfs`) | 每 3 秒原子替换 | 15 分钟 WAN 速率环缓存、CPU 占用、网关延迟、单设备实时速率与微折线 |
| `/tmp/netdash-daily.json` | RAM (`tmpfs`) | 每 12~30 秒（有变化时） | 当日 24 小时分段、近 7 天全屋与单设备账本、已知客户端名单 |
| `/tmp/netdash-public-ip.json` | RAM (`tmpfs`) | 开机 / WAN 变动 / 12 小时 / 手动刷新 | 境内公网 IPv4、归属地摘要、来源接口与时间戳 |
| `/etc/netdash/daily-stats.json` | Flash (`overlay`) | **每 6 小时 / 跨天 / 服务退出**（仅脏数据原子写） | 重启后恢复近 7 天全屋/单设备流量与历史已知客户端 |
| `/etc/config/netdash` | Flash (`overlay`) | 仅用户手动保存设置/设备备注时 | 插件配置与自定义设备名/图标/接入覆盖 |

> **零额外 Flash 写入保证**：无壁纸缓存落盘、无定时日志落盘、无包覆盖写入。

### 4.3 默认 UCI 配置规范（`/etc/config/netdash`）

**主配置段 `config main 'main'`**：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `brand_title` | `''` | 留空自动读取设备型号/系统发行名，支持自定义标题 |
| `wan` | `'auto'` | 上联识别：`auto`（自动单/多 WAN 与旁路由回退）、单接口名或逗号分隔列表 |
| `wifi_query` | `'auto'` | 无线查询模式：`auto` / `ubus` / `cli` |
| `collector` | `'1'` | 是否启用后台内存采集守护进程 |
| `interval` | `'3'` | 实时采样间隔（秒，范围 1~30） |
| `history_minutes` | `'15'` | 内存实时波形保留时长（分钟，范围 1~60） |
| `temp_layout` | `'grid'` | 温度排布：`grid`（双列并排）/ `stack`（纵向对齐） |
| `domestic_ip_auto` | `'1'` | 是否在开机 / WAN 变动 / 每 12 小时自动查询境内公网 IP |
| `domestic_ip_urls` | list（B 站、腾讯） | 境内公网 IP 接口列表（按顺序兜底，用户可增删改） |
| `overseas_ip_enabled` | `'1'` | 是否启用顶部「出口 IP」卡片的境外出口浏览器直查 |
| `overseas_ip_url` | `'https://ip.xxd.workers.dev/'` | 境外出口 IP 查询接口（要求支持浏览器 CORS） |

**自定义设备段 `config device`**（每个自定义备注设备一条）：
- `mac`（规范小写 MAC）、`name`（自定义显示名）、`icon`（设备类型图标键）、`access`（可选覆盖：`auto` / `wired` / `wifi` / `2.4g` / `5g`）。

---

## 5. 后端模块拆分与核心逻辑规范

### 5.1 模块职责一览

| 模块 | 职责边界 |
|---|---|
| `netdash.uc`（`rpcd-mod-ucode`） | 注册 `ubus` 对象 `netdash`，统一分发各方法、校验输入参数、执行权限内调用，避免每次 RPC 额外 fork Shell 进程 |
| `collector.uc` | 常驻 `procd` 循环：采样 WAN 字节速率、计算 CPU%、执行 per-flow conntrack 增量统计、低频 ping 网关（15s，失败自动退避至 60s）、按条件触发 `public_ip.uc`、维护 `/tmp` 缓存与 6h 落盘 |
| `public_ip.uc` | 境内公网 IPv4 探测：若 WAN 口本身已是公网 IPv4 直接短路返回；否则按顺序请求 `domestic_ip_urls`（默认 B 站 → 腾讯），解析 IP 与省市/运营商摘要，瞬时失败保留同 WAN IP 旧缓存 |
| `snapshot.uc` | 合并实时缓存、7 天账本、在线/离线客户端、无线电台、硬件温度、加速特征、物理网口/USB、境内公网 IP 与配置元数据，输出单次全量 JSON |
| `accounting.uc` | per-flow 五元组增量算法（新流防突增上限、连接断开不倒扣、连接数 >3500 降频至 6s / >6000 降频至 9s、过期基线裁剪）；若系统安装了 `nlbwmon` 可选兼容读取月度总账 |
| `connections.uc` | 读取 `/proc/net/nf_conntrack`、结合 LAN IP→MAC 映射与路由器自身 IP 集合，输出按协议/状态/终端/关键词过滤的连接明细，自动标注 `198.18.0.0/15` 为 `Fake-IP` |
| `connections_graph.uc` | 基于连接采样与速率权重聚合「左侧局域网终端 → 右侧目标服务器/Fake-IP」流向图数据结构（节点列表、聚合边列表、单向下载/上传方向与状态标记） |
| `wan.uc` | 从 `network.interface.dump` 与防火墙 zone 自动发现单/多 WAN，过滤 IPTV/光猫管理口与未插硬件热插拔口，自动识别旁路由回退，配对 IPv6 地址与 PD 前缀 |
| `wifi.uc` | `ubus iwinfo` 与独立 `iwinfo` CLI 双模式采集（含 Wi-Fi 4/5/6/7 世代、频宽 MHz、MIMO 空间流、收发协商速率、信号/底噪） |
| `hardware.uc` | 通用 CPU/Wi-Fi 双温度采集、QCA NSS ECM / MTK HNAT / SFE / 流卸载 / 拥塞控制 / FullCone 识别、DSA/`br-lan`/`swconfig`/USB 物理接口状态采集 |
| `device_ops.uc` | 写入/更新/删除 `/etc/config/netdash` 中指定 MAC 的自定义名称、图标与接入方式 |
| `static_ip.uc` | 读取与修改原生 `/etc/config/dhcp` 静态主机绑定（分配/修改/解绑 IP 与主机名，提交后平滑重载 `dnsmasq`） |
| `settings.uc` | 校验并保存 `main` 配置（重载 `netdash-collector`），支持配置与自定义设备表 JSON 导出/导入 |
| `iputil.uc` | IPv4 合法性及公网地址段校验、IPv6 规范展开与压缩显示 |

### 5.2 境内公网 IP 探测与防代理误判策略

1. **优先源与解析规则**：
   - 主源 `https://api.live.bilibili.com/xlive/web-room/v1/index/getIpInfo`：解析 JSON `data.addr` 为 IPv4，拼接 `data.province` / `data.city` / `data.isp` 生成简短归属地（如 `广东 · 联通`）。
   - 兜底 `https://r.inews.qq.com/api/ip2city`：解析 JSON `ip` 为 IPv4，拼接 `province` / `city`。
   - 用户自定义 URL 扩展：除识别常见 JSON 字段（`data.addr`、`ip`、`clientIp`、`geo.clientIp`）外，兜底按非数字字符分词提取首个合法公网 IPv4（纯 POSIX ERE 兼容，不使用 PCRE 语法）。
2. **绕过代理与回退**：
   - 使用 `curl -4 -fsS --connect-timeout 4 --max-time 6`，优先携带 `--interface <wan_dev>` 强制从物理/拨号 WAN 口发出；
   - 若绑网卡失败（如策略路由限制或旁路由无独立 WAN），自动回退执行不带 `--interface` 的 `curl -4` 重试（B 站与腾讯均属国内直连域名）。
3. **严格地址过滤**：排除 `10/8`、`100.64/10`、`127/8`、`169.254/16`、`172.16/12`、`192.168/16`、`198.18/15`（代理 Fake-IP）等全部非公网段。

---

## 6. 数据接口协议规范

### 6.1 `ubus` RPC 接口清单（对象名：`netdash`）

| 方法名 | 权限分组 | 入参 | 返回概要 |
|---|---|---|---|
| `snapshot` | `read` | `history` (bool) | 全量仪表盘快照（含可选 15 分钟历史点阵） |
| `connections` | `read` | `ip`, `proto`, `state`, `q`, `limit`, `group_by`, `scope`, `weight`, `view` | 连接统计摘要、连接列表与关系图节点/边数据 |
| `static_ip_get` | `read` | `mac` | 指定设备的当前 DHCP 租约、静态绑定与网段建议信息 |
| `config_export` | `read` | 无 | 导出当前 `netdash` 设置与自定义设备列表 JSON |
| `public_ip_refresh` | `write` | 无 | 异步触发一次境内公网 IP 探测（带并发锁，防止连点重复启动） |
| `device_save` | `write` | `mac`, `name`, `icon`, `access` | 保存指定终端的自定义备注/图标/接入方式 |
| `static_ip_save` | `write` | `mac`, `action` (`save`/`delete`), `ip`, `name` | 原地分配、修改或解绑 DHCP 静态 IP |
| `settings_save` | `write` | `wan`, `brand_title`, `temp_layout`, `domestic_ip_auto`, `overseas_ip_enabled`, `overseas_ip_url` | 保存仪表盘配置并按需重启采集器 |
| `config_import` | `write` | `payload` | 校验并恢复备份 JSON |

> 权限设计：通过 `/usr/share/rpcd/acl.d/luci-app-netdash.json` 严格区分只读与写入接口，普通只读账号无法触发配置修改或重启操作；路由器重启直接复用系统 `ubus system.reboot`。

### 6.2 核心数据结构契约

#### A. `netdash.snapshot` 返回结构

| 顶层字段 | 类型 | 核心子字段 |
|---|---|---|
| `time` / `uptime` | number | 路由器当前 Unix 时间戳、运行秒数 |
| `board` | object | `model`（清洗后型号名）、`release`（固件发行描述） |
| `wan` / `wans` | object / array | 当前主 WAN 与全量 WAN 列表：`name`、`label`、`role`（`wan`/`lan`）、`bypass`、`up`、`device`、`proto`、`ip`、`gateway`、`gateway_latency_ms`、`dns[]`、`ipv6`、`ipv6_addr`、`ipv6_prefix`、`rate`（`rx`/`tx`）、`public_ip`（境内公网对象） |
| `public_ip` | object / null | 境内公网缓存：`ip`、`location`（简短地区如 `广东·联通`）、`detail`（完整省市运营商）、`source`（命中接口名）、`method`、`time`、`wan_ip`、`device`、`error` |
| `public_ip_running` | boolean | 境内公网探测锁状态（前端用于控制刷新动画） |
| `latest_rate` | object / null | 聚合总速率 `{ time, rx, tx }`（Bytes/s） |
| `connections` | object | `{ count, max }`（当前连接数与上限） |
| `traffic_stats` | object | `dates[7]`、`daily[7][rx,tx]`、`hourly[24][rx,tx]`、`current_hour` |
| `history` | object（可选） | `interval`、`wan[][ts,rx,tx]`、`devices{ mac: { rx, tx, history } }` |
| `clients` / `offline_clients` | array | 终端列表：`mac`、`name`、`hostname`、`custom_name`、`icon`、`ip`、`ipv6`、`online`、`last_seen`、`access`、`signal`、`wireless`（`ssid`/`band`/`wifi_gen`/`mhz`/`nss`/`rx_rate`/`tx_rate`/`noise`/`connected_time`）、`dhcp_expires`、`dhcp_static`、`conns` |
| `accounting` | object | `available`、`source`（`conntrack`/`nlbwmon`/`none`）、`period`、`interval`、`totals`、`today`、`daily{ dates, by_mac }`、`rates` |
| `cpu` / `cpu_cores` / `cpu_freq_mhz` / `cpu_percent` | mixed | CPU ticks、核心数、频率与使用率 |
| `memory` / `storage` | object | 内存总量/可用/缓存、根分区/overlay 已用与总量 |
| `temperatures` | object | `cpu`、`wifi`、`wifi_details[]` |
| `features` | object | `offload{ enabled, mode, label }`（`mode`: `nss`/`hw`/`sfe`/`sw`/`off`）、`congestion{ enabled, algo, label }`、`fullcone{ enabled, label }` |
| `radios` / `ports` / `usb_ports` | array | 无线电台摘要、以太网物理接口状态、USB 接口状态（无 USB 为空数组） |
| `settings` | object | 当前 UCI 配置与可用接口列表（含 `overseas_ip_enabled`、`overseas_ip_url`） |

#### B. 浏览器直查境外出口接口契约（`https://ip.xxd.workers.dev/`）

- **请求方式**：浏览器原生 `fetch(overseas_ip_url, { method: 'GET', cache: 'no-store', signal })`，超时 6 秒。
- **字段映射**：
  - `ip` ← `clientIp`（兼容 IPv4 与 IPv6，不强制按 IPv4 校验，仅校验非空且不含空白/控制字符）；
  - `tag`（简短地区标签）← 优先 `country + '·' + colo`（如 `US·LAX`），次选 `country + '·' + city`；
  - `detail`（悬停完整说明）← 完整 `clientIp` + `country` / `region` / `city` + `asOrganization` + `asn`。
- **缓存与刷新**：仅保存在前端页面内存态；页面首次挂载查一次，点击顶部「出口 IP」卡片右上角「刷新」按钮时立即重查并同步触发后端 `netdash.public_ip_refresh`。

---

## 7. 前端模块拆分与页面布局规范

### 7.1 前端模块化拆分

前端摒弃单文件数千行模式，按视图职责拆分为 8 个轻量模块（均使用 LuCI 原生 ESM/L.require 体系，零外部 CDN 依赖、零 Chart.js/ECharts 依赖）：

| 模块 | 职责 |
|---|---|
| `view/netdash/overview.js` | LuCI 页面入口、声明全部 `ubus` RPC、组装菜单跳转链接、处理卸载清理 |
| `netdash/core.js` | 速率/流量/时长/信号格式化、剪贴板复制、DOM 辅助工具、防抖与转义 |
| `netdash/exit_ip.js` | 顶部第 4 卡「出口 IP」组件：渲染境内/境外双行、执行境外直查（含超时与中止）、绑定统一刷新按钮与一键复制 |
| `netdash/charts.js` | 零依赖 SVG 引擎：15 分钟实时双线平滑曲线、今日 24 小时柱/折线、近 7 天趋势图、单设备微折线（sparkline）与抽屉 7 天柱状图 |
| `netdash/clients.js` | 客户端卡片：在线/离线切换、排序下拉防抖、频段筛选胶囊、今日/近 7 天切换、展开/收起长列表 |
| `netdash/drawer.js` | 右侧终端详情抽屉：Wi-Fi 质量卡片、近 7 天统计、自定义设备名/图标/接入方式编辑、原地静态 IP 分配/解绑 |
| `netdash/connections.js` | 实时连接监控弹窗：SVG 实时流向关系图（流光动效、点击节点聚焦钻取）与连接列表双视图切换、终端胶囊筛选、协议/状态过滤与搜索 |
| `netdash/settings.js` | 右上角轻量设置弹窗：WAN 接口、境外接口开关与 URL、温度排版、自定义标题、JSON 备份导出/导入 |
| `netdash/dashboard.js` | 顶层装配：页头状态条（含设置与重启按钮）、顶部 4 卡、中间等高行、底部客户端+硬件状态行、全宽物理接口条、3 秒轮询与页面可见性暂停控制 |
| `netdash/netdash.css` | 统一 `.nd-*` 样式体系，通过 CSS 变量自适应 Bootstrap 浅色与深色模式 |

### 7.2 页面区域布局与核心交互

1. **页头与状态条**：设备名/自定义标题 + 右侧紧凑「设置」按钮与「重启路由器」按钮；下方绿色/告警状态横幅（联网状态、在线客户端数、已运行时长）。
2. **顶部 4 张 KPI 卡片（桌面 4 列 / 平板与手机 2×2）**：
   - 卡 1：**下载速率**（暖橙大字 + 单位 + 备注）
   - 卡 2：**上传速率**（青蓝大字 + 单位 + 备注）
   - 卡 3：**连接数**（当前/上限 + 进度条 + 占比，整卡可点击打开「实时连接监控弹窗」）
   - 卡 4：**出口 IP**（替代原「NAT 类型」卡片）：
     - 顶栏：图标 + `出口 IP` + 右上角 `刷新` 按钮（点击同时刷新境外直查与触发境内重查）
     - 第 1 行：`境内` 标签 + `112.94.4.58`（点击复制）+ 右侧地区后缀 `广东·联通`
     - 第 2 行：`境外` 标签 + `2605:52c0:1:bd2:…`（长 IPv6 单行省略、悬停显示完整地址与 `DMIT Cloud Services`、点击复制完整 IP）+ 右侧地区后缀 `US·LAX`
     - 窄屏（`<= 720px`）：隐藏右侧地区后缀，保证 2×2 卡片高度一致不折行
3. **中间严格等高行**：
   - 左侧：**实时流量**卡片（`15 分钟` / `今日` / `7 天` 原地切换，SVG 双曲线 + 悬停十字提示）
   - 右侧：**上网信息**卡片（严格保持 6 行等高：`WAN IPv4`、`公网 IPv4`（境内）、`默认网关`、`网关延迟`、`DNS 服务器`、`IPv6` 点击复制；多 WAN 时顶栏出现切换胶囊）
4. **下半区双列行**：
   - 左侧：**客户端**卡片（在线/离线、频段筛选、按速率/流量/名称排序、今日/近 7 天切换、每行实时下载/上传微折线；点击任意行打开终端详情抽屉）
   - 右侧：**路由器状态**卡片（CPU 6 段健康条 + 核数/频率、内存、存储、CPU+Wi-Fi 双温度渐变条、底栏 3 枚状态格：`流量加速`（支持显示 `NSS 硬件加速`）/ `拥塞控制` / `FullCone NAT`）
5. **底部全宽行**：**物理接口**面板（WAN / LAN1~N 的 RJ45 实时连接态与协商速率，有 USB 控制器时显示分割线与 USB 口，无 USB 时自动隐藏）。
6. **模态层**：
   - **实时连接监控弹窗**：关系图 / 连接列表双模式、按终端聚合筛选、协议与状态过滤、搜索框、暂停/继续自动刷新；
   - **终端详情抽屉**：实时速率曲线 / 近 7 天柱状图、Wi-Fi 质量、网络信息、跳转「查看该设备连接」与「静态 IP 分配」。

---

## 8. 开发里程碑与验收标准

### 8.1 分阶段里程碑

| 阶段 | 目标与交付物 | 完成标志 |
|---|---|---|
| **M0：独立仓库与构建脚手架** | 建立 `luci-app-netdash` 仓库、`Makefile`、目录骨架、`menu.d`、`acl.d`、`init.d`、`sysctl.d`、`LICENSE`/`NOTICE`、GitHub Actions 测试与 `.ipk`/`.apk` 构建流水线 | 空壳包在 OpenWrt 24.10 (`ipk`) 与 25.12 (`apk`) 构建流程下均能打包、安装、卸载且注册「主页」菜单无报错 |
| **M1：后端采集器与 `ubus` 协议** | 完成 `iputil`、`wan`、`wifi`、`hardware`（含 NSS 识别）、`accounting`、`public_ip`（B 站→腾讯双源兜底）、`collector`、`snapshot`、`rpcd` 入口 | `ubus call netdash snapshot '{"history":true}'` 与 `public_ip_refresh` 返回完整合规 JSON；`ucode` 单元测试全绿 |
| **M2：主仪表盘与双出口 IP 卡片** | 完成 `netdash.css`、`core`、`exit_ip`（浏览器直查 `ip.xxd.workers.dev`）、`charts`、`clients`、`dashboard` 与 `overview` 入口 | 在原生 Bootstrap 浅/深色下，顶部 4 卡、中间等高行、客户端实时表、硬件/NSS 状态与物理网口完整工作且控制台零报错 |
| **M3：交互增强与连接可视化** | 完成 `drawer`（终端详情 + `device_ops` + `static_ip`）、`connections`（SVG 实时流向关系图 + 连接列表）、`settings`（设置弹窗与 JSON 备份恢复） | 抽屉静态 IP 增删改、设备重命名、关系图点击聚焦钻取、Fake-IP 标记、设置保存与恢复全部闭环 |
| **M4：通用适配、发布与 360V6 集成** | 完成多场景兼容性回归（无 Wi-Fi / 无 USB / 多 WAN / 旁路由 / NSS / 高连接降频）、发布 `v1.0.0` Release；随后在 `openwrt-ci` 中将 `360V6-IPQ60XX-6.12-WIFI` 从 MaoFan 切换为集成 `luci-app-netdash` | 360V6 CI 编译通过、实机刷机通过全量验收清单 |

### 8.2 资源与质量验收指标（以 360V6 为基准）

| 验收维度 | 目标标准 |
|---|---|
| **体积占用** | 打包后 `.apk` / `.ipk` 体积控制在 ~150 KB 以内，无架构相关二进制依赖 |
| **内存开销** | `netdash-collector` 常驻 RSS 控制在 10 MB 以内；浏览器端关闭页面后无后台轮询 |
| **CPU 与采样保护** | 日常负载下采集器平均 CPU 占用 < 2%；连接数 > 3500 自动降频至 6s、> 6000 降频至 9s |
| **Flash 写入** | 仅 `/etc/netdash/daily-stats.json` 每 6 小时 / 跨天 / 退出有脏数据时写盘一次，无壁纸或日志落盘 |
| **境内外出口 IP** | 顶部「出口 IP」第 1 行准确显示宽带境内公网 IPv4（B 站主源失败时自动切腾讯兜底）；第 2 行准确显示 `ip.xxd.workers.dev` 返回的境外 IPv4/IPv6 与地区标签，Nikki 切换节点后点击「刷新」即时更新 |
| **NSS 与硬件显示** | 360V6 上「流量加速」正确显示 `NSS 硬件加速`；CPU/Wi-Fi 双温度、`WAN`+`LAN1~3` 物理网口、无 USB 自动隐藏均准确 |
| **主题与布局** | 原生 Bootstrap 浅色/深色均无样式错位；桌面 4 列、手机 2×2、中间行严格等高；长 IPv6 单行省略且点击复制完整地址 |
| **保留配置与离线降级** | 断网或境外接口不可达时页面不卡死、不报错，仅境外行降级显示「不可达」；包卸载后干净恢复默认菜单且不改动任何网络/防火墙配置 |
