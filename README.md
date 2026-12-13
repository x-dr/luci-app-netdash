# luci-app-netdash

面向 **OpenWrt / ImmortalWrt / LibWrt（23.05 / 24.10 / 25.12+ ucode LuCI）** 的通用轻量级家庭网络仪表盘插件。

- **单包一体化（`PKGARCH:=all`）**：无架构相关二进制依赖，原生兼容 `apk`（25.12+）与 `opkg`（23.05/24.10）。
- **主题无关**：不修改或捆绑 LuCI 主题外壳，默认融合原生 **Bootstrap**（浅色/深色），注册在顶栏首位 **「主页」**。
- **低闪存写入**：实时曲线与境内 IP 缓存驻留 `/tmp` 内存盘，每日统计按 6 小时 / 跨天 / 退出低频原子落盘。
- **境内外双出口 IP**：顶部第 4 卡原生展示境内公网（后端 B 站 → 腾讯多源兜底）与境外出口（浏览器端直查 `https://ip.xxd.workers.dev/`，兼容 IPv4/IPv6），支持右上角统一刷新。
- **通用硬件与加速识别**：支持 ARM/x86 CPU 与 Wi-Fi 双温度、DSA/`br-lan`/`swconfig`/USB 物理接口，以及 **QCA NSS ECM** / MTK HNAT / SFE / nftables 流卸载识别。

## 设计文档

完整架构、目录结构、数据接口协议与分阶段里程碑见 [docs/luci-app-netdash-design.md](docs/luci-app-netdash-design.md)。

## 源码集成到 OpenWrt 编译

将本仓库克隆至 OpenWrt 源码树的 `package/luci-app-netdash` 并在 `.config` 中启用：

```text
CONFIG_PACKAGE_luci-app-netdash=y
```

## 本地检查

```sh
python3 tests/check_package.py
```

## 许可证

本项目基于 [Apache-2.0](LICENSE) 开源，致谢信息见 [NOTICE](NOTICE)。
