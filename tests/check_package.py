#!/usr/bin/env python3
"""Static, structural, bundle integrity, and syntax checks for luci-app-netdash."""

import hashlib
import json
import re
import shutil
import stat
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

REQUIRED_FILES = [
    "LICENSE",
    "NOTICE",
    "README.md",
    "Makefile",
    ".github/workflows/ci.yml",
    ".github/workflows/release.yml",
    "docs/luci-app-netdash-design.md",
    "frontend/package.json",
    "frontend/tsconfig.json",
    "frontend/vite.config.ts",
    "frontend/components.json",
    "root/etc/config/netdash",
    "root/etc/init.d/netdash-collector",
    "root/etc/sysctl.d/99-netdash.conf",
    "root/usr/libexec/netdash-run",
    "root/usr/share/luci/menu.d/zzz-luci-app-netdash.json",
    "root/usr/share/rpcd/acl.d/luci-app-netdash.json",
    "root/usr/share/rpcd/ucode/netdash.uc",
    "root/usr/share/netdash/iputil.uc",
    "root/usr/share/netdash/wan.uc",
    "root/usr/share/netdash/wifi.uc",
    "root/usr/share/netdash/hosts.uc",
    "root/usr/share/netdash/hardware.uc",
    "root/usr/share/netdash/accounting.uc",
    "root/usr/share/netdash/public_ip.uc",
    "root/usr/share/netdash/collector.uc",
    "root/usr/share/netdash/snapshot.uc",
    "root/usr/share/netdash/connections_graph.uc",
    "root/usr/share/netdash/connections.uc",
    "root/usr/share/netdash/device_ops.uc",
    "root/usr/share/netdash/static_ip.uc",
    "root/usr/share/netdash/settings.uc",
    "htdocs/luci-static/resources/view/netdash/overview.js",
    "htdocs/luci-static/resources/netdash/manifest.js",
    "htdocs/luci-static/resources/netdash/app/netdash.js",
]

EXECUTABLE_FILES = [
    "root/etc/init.d/netdash-collector",
    "root/usr/libexec/netdash-run",
]

UCODE_SCRIPT_FILES = {
    "root/usr/share/netdash/collector.uc",
    "root/usr/share/rpcd/ucode/netdash.uc",
}

ESM_BUNDLE_FILES = {
    "htdocs/luci-static/resources/netdash/app/netdash.js",
}


def fail(msg: str) -> None:
    print(f"FAIL: {msg}", file=sys.stderr)
    sys.exit(1)


def check_required_files() -> None:
    for rel in REQUIRED_FILES:
        path = ROOT / rel
        if not path.is_file():
            fail(f"missing required file: {rel}")

    for rel in EXECUTABLE_FILES:
        mode = (ROOT / rel).stat().st_mode
        if not (mode & stat.S_IXUSR):
            fail(f"expected executable bit on {rel}")


def check_makefile() -> None:
    mk = (ROOT / "Makefile").read_text(encoding="utf-8")
    for pattern in [
        r"^PKG_NAME:=luci-app-netdash$",
        r"^PKG_LICENSE:=Apache-2\.0$",
        r"^\$\(eval \$\(call BuildPackage,luci-app-netdash\)\)$",
    ]:
        if not re.search(pattern, mk, re.MULTILINE):
            fail(f"Makefile missing expected directive matching {pattern}")

    pkg_block = re.search(
        r"define Package/luci-app-netdash\b(.*?)^endef$",
        mk,
        re.MULTILINE | re.DOTALL,
    )
    if not pkg_block or not re.search(r"^\s*PKGARCH:=all\s*$", pkg_block.group(1), re.MULTILINE):
        fail("Makefile must set PKGARCH:=all inside define Package/luci-app-netdash")

    ver_mk = re.search(r"^PKG_VERSION:=([^\s]+)$", mk, re.MULTILINE)
    snap_src = (ROOT / "root/usr/share/netdash/snapshot.uc").read_text(encoding="utf-8")
    ver_uc = re.search(r"^const VERSION = '([^']+)';$", snap_src, re.MULTILINE)
    if not ver_mk or not ver_uc or ver_mk.group(1) != ver_uc.group(1):
        fail(
            f"version mismatch between Makefile ({ver_mk.group(1) if ver_mk else None}) "
            f"and snapshot.uc ({ver_uc.group(1) if ver_uc else None})"
        )

    for tmp_file in [
        "/tmp/netdash-history.json",
        "/tmp/netdash-daily.json",
        "/tmp/netdash-public-ip.json",
        "/tmp/netdash-conn-rate.tsv",
    ]:
        if tmp_file not in mk:
            fail(f"Makefile prerm must clean up runtime file {tmp_file}")


def check_menu_and_acl() -> None:
    menu_path = ROOT / "root/usr/share/luci/menu.d/zzz-luci-app-netdash.json"
    acl_path = ROOT / "root/usr/share/rpcd/acl.d/luci-app-netdash.json"
    rpcd_path = ROOT / "root/usr/share/rpcd/ucode/netdash.uc"

    for jf in sorted((ROOT / "root").rglob("*.json")):
        try:
            json.loads(jf.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            fail(f"invalid JSON in {jf.relative_to(ROOT)}: {exc}")

    menu = json.loads(menu_path.read_text(encoding="utf-8"))
    acl = json.loads(acl_path.read_text(encoding="utf-8"))

    if "admin/dashboard" not in menu:
        fail("menu.d must define admin/dashboard")

    entry = menu["admin/dashboard"]
    view_path = entry.get("action", {}).get("path")
    if not view_path:
        fail("admin/dashboard missing action.path")

    expected_js = ROOT / "htdocs/luci-static/resources/view" / f"{view_path}.js"
    if not expected_js.is_file():
        fail(f"menu view file not found: {expected_js.relative_to(ROOT)}")

    for acl_name in entry.get("depends", {}).get("acl", []):
        if acl_name not in acl:
            fail(f"menu depends on ACL '{acl_name}' not defined in acl.d")

    rpcd_src = rpcd_path.read_text(encoding="utf-8")
    acl_entry = acl.get("luci-app-netdash", {})
    read_methods = set(acl_entry.get("read", {}).get("ubus", {}).get("netdash", []))
    write_methods = set(acl_entry.get("write", {}).get("ubus", {}).get("netdash", []))
    if read_methods & write_methods:
        fail(f"ACL read/write overlap: {sorted(read_methods & write_methods)}")

    for method in sorted(read_methods | write_methods):
        if not re.search(rf"\b{re.escape(method)}\s*:\s*\{{", rpcd_src):
            fail(f"ACL references ubus method 'netdash.{method}' not defined in netdash.uc")


def check_manifest_hash() -> None:
    manifest_src = (ROOT / "htdocs/luci-static/resources/netdash/manifest.js").read_text(encoding="utf-8")
    bundle_path = ROOT / "htdocs/luci-static/resources/netdash/app/netdash.js"
    m = re.search(r"hash:\s*'([0-9a-f]{12})'", manifest_src)
    if not m:
        fail("manifest.js missing 12-char hex hash")
    expected_hash = hashlib.sha256(bundle_path.read_bytes()).hexdigest()[:12]
    if m.group(1) != expected_hash:
        fail(f"manifest.js hash ({m.group(1)}) does not match app/netdash.js ({expected_hash}); run frontend build")


def check_shell_scripts() -> None:
    for rel in EXECUTABLE_FILES:
        res = subprocess.run(
            ["sh", "-n", str(ROOT / rel)],
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode != 0:
            fail(f"sh -n failed for {rel}: {res.stderr.strip()}")


def check_js_files() -> None:
    node = shutil.which("node")
    if not node:
        print("WARN: node not found, skipping JS syntax check")
        return

    for js_file in sorted((ROOT / "htdocs").rglob("*.js")):
        rel = js_file.relative_to(ROOT).as_posix()
        src = js_file.read_text(encoding="utf-8")
        if rel in ESM_BUNDLE_FILES:
            res = subprocess.run(
                [node, "--check", "--input-type=module"],
                input=src,
                capture_output=True,
                text=True,
                check=False,
            )
        else:
            # LuCI resource/view modules execute inside a function wrapper and use top-level `return`.
            res = subprocess.run(
                [node, "-e", "new Function(require('fs').readFileSync(0, 'utf8'));"],
                input=src,
                capture_output=True,
                text=True,
                check=False,
            )
        if res.returncode != 0:
            fail(f"JS syntax error in {rel}: {res.stderr.strip()}")


def check_ucode_files() -> None:
    ucode = shutil.which("ucode")
    if not ucode:
        print("INFO: ucode not installed locally; skipping ucode compile check")
        return

    mock_dir = ROOT / "tests/ucode/mocks"
    extra_args = ["-L", str(mock_dir)] if mock_dir.is_dir() else []

    for uc_file in sorted((ROOT / "root").rglob("*.uc")):
        rel = uc_file.relative_to(ROOT).as_posix()
        mode_flag = "-c" if rel in UCODE_SCRIPT_FILES else "-cmodule"
        res = subprocess.run(
            [ucode, mode_flag, "-o", "/dev/null", *extra_args, str(uc_file)],
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode != 0:
            fail(f"ucode syntax error in {rel}: {res.stderr.strip()}")


def main() -> None:
    check_required_files()
    check_makefile()
    check_menu_and_acl()
    check_manifest_hash()
    check_shell_scripts()
    check_js_files()
    check_ucode_files()
    print("OK: luci-app-netdash package checks passed")


if __name__ == "__main__":
    main()
