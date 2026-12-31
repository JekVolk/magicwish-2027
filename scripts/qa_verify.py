"""Playwright multi-viewport & preset visual QA for MagicWish 2027."""
from __future__ import annotations

import functools
import http.server
import json
import socketserver
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
WEB_DIR = ROOT / "website"
OUT_DIR = ROOT / "reports" / "qa"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        pass


def start_server(port: int = 8129):
    handler = functools.partial(QuietHandler, directory=str(WEB_DIR))
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", port), handler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd


def wait_ready(page) -> None:
    page.wait_for_selector("body#screenshot-ready", timeout=15000)
    page.wait_for_timeout(250)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    httpd = start_server(8129)
    base = "http://127.0.0.1:8129"
    report: dict = {"captures": [], "console_errors": [], "broken_images": [], "overflows": []}

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()

            # 1. Desktop 1440x900 all 7 scenes
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.on("console", lambda m: report["console_errors"].append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: report["console_errors"].append(str(e)))

            for label, prog in [
                ("d1440_s1_cover", "0.00"),
                ("d1440_s2_light", "0.16"),
                ("d1440_s3_city", "0.28"),
                ("d1440_s4_yard", "0.44"),
                ("d1440_s5_table", "0.59"),
                ("d1440_s6_wish", "0.75"),
                ("d1440_s7_finale", "0.94"),
            ]:
                page.goto(f"{base}/?screenshot=1&p={prog}&role=family&to=Олена&from=Євген", wait_until="domcontentloaded")
                wait_ready(page)
                shot = OUT_DIR / f"{label}.png"
                page.screenshot(path=str(shot), full_page=False)
                overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
                if overflow:
                    report["overflows"].append(label)
                broken = page.evaluate("""() => {
                    return Array.from(document.querySelectorAll('img')).filter(i => {
                        const s = getComputedStyle(i);
                        return s.display !== 'none' && i.getAttribute('src') && !i.naturalWidth;
                    }).map(i => i.getAttribute('src'));
                }""")
                if broken:
                    report["broken_images"].append({"view": label, "files": broken})
                report["captures"].append(shot.name)
            ctx.close()

            # 2. Short laptop 1366x768 key scenes
            ctx = browser.new_context(viewport={"width": 1366, "height": 768})
            page = ctx.new_page()
            for label, query in [
                ("d1366_s1_cover", "p=0.00&role=family&to=Друзі"),
                ("d1366_s4_kids", "p=0.44&role=kids&to=Максим"),
                ("d1366_s5_table", "p=0.59&role=couples&to=Анна&partner=Максим&theme=crimson-hearth"),
                ("d1366_s7_dev", "p=0.94&role=dev&to=Олексій&from=Команда"),
            ]:
                page.goto(f"{base}/?screenshot=1&{query}", wait_until="domcontentloaded")
                wait_ready(page)
                shot = OUT_DIR / f"{label}.png"
                page.screenshot(path=str(shot))
                overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
                if overflow:
                    report["overflows"].append(label)
                report["captures"].append(shot.name)
            ctx.close()

            # 3. Mobile 390x844
            ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
            page = ctx.new_page()
            for label, query in [
                ("m390_s1_cover", "p=0.00&role=family&to=Олена"),
                ("m390_s4_yard", "p=0.44&role=kids&to=Данило"),
                ("m390_s5_table", "p=0.59&role=family"),
                ("m390_s7_gp", "p=0.94&role=grandparents&to=Дідусь"),
            ]:
                page.goto(f"{base}/?screenshot=1&{query}", wait_until="domcontentloaded")
                wait_ready(page)
                shot = OUT_DIR / f"{label}.png"
                page.screenshot(path=str(shot))
                overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
                if overflow:
                    report["overflows"].append(label)
                report["captures"].append(shot.name)
            ctx.close()

            # 4. Open Builder modal check
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{base}/?screenshot=1&p=0.94&role=family", wait_until="domcontentloaded")
            wait_ready(page)
            page.evaluate("""() => {
                const btn = document.querySelector('#hdr-builder-btn');
                if (btn) btn.click();
            }""")
            page.wait_for_timeout(300)
            shot = OUT_DIR / "d1440_builder_modal.png"
            page.screenshot(path=str(shot))
            report["captures"].append(shot.name)
            ctx.close()

            browser.close()
    finally:
        httpd.shutdown()

    rep_path = OUT_DIR / "qa_report.json"
    rep_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
