#!/usr/bin/env python3
"""
MediaList project integrity verifier (stdlib Python 3 only).
Checks manifest/icons, SW precache completeness, HTML/security lint,
ESM imports & static DOM IDs, GAS backend contract, and HTTP smoke test.
"""

import functools
import http.server
import json
import os
import re
import socketserver
import sys
import threading
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
GAS_FILE = ROOT / "gas" / "Code.gs"

errors = []


def fail(msg):
    errors.append(msg)
    print(f"[FAIL] {msg}")


def ok(msg):
    print(f"[OK]   {msg}")


def check_manifest_and_icons():
    manifest_path = WEB_DIR / "manifest.webmanifest"
    if not manifest_path.is_file():
        fail("web/manifest.webmanifest is missing")
        return

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception as exc:
        fail(f"manifest.webmanifest invalid JSON: {exc}")
        return

    for key in ("start_url", "scope"):
        val = manifest.get(key, "")
        if not isinstance(val, str) or not val.startswith("./"):
            fail(f"manifest.{key} must be relative ('./...'), got: {val!r}")

    icons = manifest.get("icons", [])
    if not icons:
        fail("manifest.icons is empty")

    for icon in icons:
        src = icon.get("src", "")
        rel = src[2:] if src.startswith("./") else src
        icon_file = WEB_DIR / rel
        if not icon_file.is_file() or icon_file.stat().st_size == 0:
            fail(f"Manifest icon missing or empty: {src}")
        elif icon_file.suffix.lower() == ".png":
            sig = icon_file.read_bytes()[:8]
            if sig != b"\x89PNG\r\n\x1a\n":
                fail(f"Icon is not a valid PNG: {src}")

    apple_icon = WEB_DIR / "icons" / "apple-touch-icon.png"
    if not apple_icon.is_file() or apple_icon.stat().st_size == 0:
        fail("web/icons/apple-touch-icon.png is missing or empty")

    ok("Manifest and icons validated")


def extract_precache_assets():
    sw_path = WEB_DIR / "sw.js"
    if not sw_path.is_file():
        fail("web/sw.js is missing")
        return []

    sw_text = sw_path.read_text(encoding="utf-8")
    m = re.search(r"PRECACHE_ASSETS\s*=\s*\[(.*?)\];", sw_text, re.S)
    if not m:
        fail("PRECACHE_ASSETS array not found in web/sw.js")
        return []

    assets = re.findall(r"['\"]([^'\"]+)['\"]", m.group(1))
    if not assets:
        fail("PRECACHE_ASSETS is empty")
    return assets


def check_sw_precache(assets):
    if not assets:
        return

    asset_set = set(assets)
    for asset in assets:
        if asset == "./":
            target = WEB_DIR / "index.html"
        else:
            rel = asset[2:] if asset.startswith("./") else asset
            target = WEB_DIR / rel
        if not target.is_file() or target.stat().st_size == 0:
            fail(f"PRECACHE_ASSETS entry missing or empty: {asset}")

    # Every .js and .css under web/ (except sw.js itself) must be in PRECACHE_ASSETS
    for path in sorted(WEB_DIR.rglob("*")):
        if not path.is_file():
            continue
        rel_posix = "./" + path.relative_to(WEB_DIR).as_posix()
        if rel_posix == "./sw.js":
            continue
        if path.suffix.lower() in (".js", ".css") and rel_posix not in asset_set:
            fail(f"File {rel_posix} is missing from PRECACHE_ASSETS in web/sw.js")

    ok(f"SW PRECACHE_ASSETS verified ({len(assets)} entries)")


def check_html_and_security():
    index_path = WEB_DIR / "index.html"
    if not index_path.is_file():
        fail("web/index.html is missing")
        return

    html = index_path.read_text(encoding="utf-8")
    if re.search(r"<script[^>]+telegram\.org", html, re.I):
        fail("Synchronous Telegram SDK <script> tag is forbidden in web/index.html")

    # Scan web/ and gas/Code.gs for hardcoded secrets or query-string tokens
    scan_files = list(WEB_DIR.rglob("*")) + ([GAS_FILE] if GAS_FILE.is_file() else [])
    real_gas_url_re = re.compile(r"https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,}/exec")
    query_token_re = re.compile(r"[?&]token=")
    hardcoded_secret_re = re.compile(r"const\s+(?:SECRET_TOKEN|API_TOKEN)\s*=\s*['\"][^'\"]+['\"]")

    for fp in scan_files:
        if not fp.is_file():
            continue
        if fp.suffix.lower() in (".png", ".ico", ".jpg", ".jpeg", ".webp", ".wasm"):
            continue
        text = fp.read_text(encoding="utf-8", errors="ignore")
        rel = fp.relative_to(ROOT).as_posix()

        if real_gas_url_re.search(text):
            fail(f"Hardcoded personal GAS Web App URL found in {rel}")
        if query_token_re.search(text):
            fail(f"Forbidden query-string token pattern (?token= / &token=) found in {rel}")
        if hardcoded_secret_re.search(text):
            fail(f"Hardcoded secret token constant found in {rel}")

        # Ensure UI modules don't call bare window.confirm() / confirm() outside telegram.js
        if fp.suffix.lower() == ".js" and fp.name != "telegram.js" and WEB_DIR in fp.parents:
            if re.search(r"(?<![.\w])(?:window\.)?confirm\s*\(", text):
                fail(f"Direct confirm() call found in {rel} (use modal.confirmAction / telegram.confirm)")

    ok("HTML and security lint passed")


def check_esm_and_dom_ids():
    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    html_ids = set(re.findall(r'\bid=["\']([^"\']+)["\']', index_html))

    static_import_re = re.compile(r"""(?:import|export)\s+[^'"]*?\bfrom\s+['"](\.[^'"]+)['"]""")
    named_import_re = re.compile(r"""import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]""", re.S)
    dyn_import_re = re.compile(r"""import\(\s*['"](\.[^'"]+)['"]\s*\)""")
    get_by_id_re = re.compile(r"""document\.getElementById\(\s*['"]([^'"]+)['"]\s*\)""")
    export_decl_re = re.compile(r"""export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)""")
    export_list_re = re.compile(r"""export\s*\{([^}]+)\}""")

    js_files = sorted((WEB_DIR / "js").rglob("*.js"))
    exports_by_file = {}
    for js_file in js_files:
        text = js_file.read_text(encoding="utf-8")
        exps = set(export_decl_re.findall(text))
        for blk in export_list_re.findall(text):
            for part in blk.split(","):
                name = part.strip().split(" as ")[-1].strip()
                if name:
                    exps.add(name)
        exports_by_file[js_file.resolve()] = exps

    for js_file in js_files:
        text = js_file.read_text(encoding="utf-8")
        rel = js_file.relative_to(ROOT).as_posix()

        for imp in static_import_re.findall(text) + dyn_import_re.findall(text):
            target = (js_file.parent / imp).resolve()
            if not target.is_file():
                fail(f"Unresolved ESM import {imp!r} in {rel}")

        for raw_names, imp in named_import_re.findall(text):
            target = (js_file.parent / imp).resolve()
            if target in exports_by_file:
                for part in raw_names.split(","):
                    sym = part.strip().split(" as ")[0].strip()
                    if sym and sym not in exports_by_file[target]:
                        fail(f"Missing named export {sym!r} imported from {imp!r} in {rel}")

        for dom_id in get_by_id_re.findall(text):
            if dom_id not in html_ids:
                fail(f"document.getElementById({dom_id!r}) in {rel} not found in web/index.html")

    ok(f"ESM imports and static DOM IDs verified across {len(js_files)} JS modules")


def check_gas_contract():
    if not GAS_FILE.is_file():
        fail("gas/Code.gs is missing")
        return

    code = GAS_FILE.read_text(encoding="utf-8")
    required_symbols = [
        "validateTelegramInitData",
        "constantTimeEquals",
        "LockService.getScriptLock()",
        "tryLock",
        "DATA_REV",
        "syncBatch",
        "setNumberFormat",
        "initApiToken",
        "rotateApiToken",
        "checkTelegramConfig",
        "searchMedia",
        "MediaList_Covers"
    ]
    for sym in required_symbols:
        if sym not in code:
            fail(f"Required symbol {sym!r} missing from gas/Code.gs")

    ok("gas/Code.gs backend contract verified")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def check_http_smoke(assets):
    if not assets:
        return

    handler = functools.partial(QuietHandler, directory=str(WEB_DIR))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        for asset in assets:
            path = "/" if asset == "./" else ("/" + asset[2:] if asset.startswith("./") else "/" + asset)
            url = f"http://127.0.0.1:{port}{path}"
            try:
                with opener.open(url, timeout=5) as resp:
                    body = resp.read()
                    if resp.status != 200 or len(body) == 0:
                        fail(f"HTTP smoke failed for {asset}: status={resp.status}, bytes={len(body)}")
                    if asset.endswith(".wasm") and not body.startswith(b"\x00asm"):
                        fail(f"Invalid WASM magic header for {asset}")
            except Exception as exc:
                fail(f"HTTP smoke error for {asset}: {exc}")
    finally:
        server.shutdown()
        server.server_close()

    ok(f"Local HTTP smoke test passed ({len(assets)} assets served on 127.0.0.1:{port})")


def main():
    check_manifest_and_icons()
    assets = extract_precache_assets()
    check_sw_precache(assets)
    check_html_and_security()
    check_esm_and_dom_ids()
    check_gas_contract()
    check_http_smoke(assets)

    if errors:
        print(f"\nVerification FAILED with {len(errors)} error(s).")
        sys.exit(1)
    print("\nAll verification checks PASSED.")


if __name__ == "__main__":
    main()
