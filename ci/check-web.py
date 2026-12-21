"""在本机 Chrome 上跑首页、阅读、媒体预览与失败恢复测试。"""
import json
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from run_server import Handler


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


def check(browser, url):
    trips = json.loads((ROOT / "trips-config.json").read_text(encoding="utf-8"))["trips"]
    latest = max(trips, key=lambda t: t["date"])
    page = browser.new_page(reduced_motion="reduce", viewport={"width": 390, "height": 844})
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    for name in [".local/", "ci/profiles/", ".git/config", "materials/", "run_server.py"]:
        assert page.request.get(url + name).status == 404
    assert page.goto(url + "travel-articles/bad/path").status == 404
    page.locator(".back-link").click()
    expect(page.locator(".trip-card")).to_have_count(len(trips))
    page.goto(url)
    expect(page.locator(".trip-card")).to_have_count(len(trips))
    expect(page.locator(".trip-card h2").first).to_have_text(latest["title"])
    page.locator(".site-nav a").first.click()
    expect(page).to_have_url(url + "#trip-list")
    cover = page.locator(".trip-cover").first
    expect(cover).to_be_in_viewport(ratio=0.95)
    cover.scroll_into_view_if_needed()
    rect = cover.bounding_box()
    page.mouse.click(rect["x"] + 60, rect["y"] + 50)
    expect(page).to_have_url(url + latest["link"])

    photos = page.locator(".photo")
    photos.first.focus()
    page.keyboard.press("Enter")
    modal = page.get_by_role("dialog")
    expect(modal).to_be_visible()
    expect(modal.locator("img")).to_have_attribute("src", url + photos.first.locator("img").get_attribute("src"))
    page.keyboard.press("ArrowRight")
    expect(modal.locator("output")).to_contain_text("2 /")
    modal.get_by_role("button", name="上一张").click()
    expect(modal.locator("output")).to_contain_text("1 /")
    modal.evaluate("""dialog => {
        const start = new Touch({identifier: 1, target: dialog, clientX: 270, clientY: 200});
        const end = new Touch({identifier: 1, target: dialog, clientX: 60, clientY: 202});
        dialog.dispatchEvent(new TouchEvent("touchstart", {touches: [start]}));
        dialog.dispatchEvent(new TouchEvent("touchend", {changedTouches: [end]}));
    }""")
    expect(modal.locator("output")).to_contain_text("2 /")
    page.keyboard.press("Escape")
    expect(modal).to_be_hidden()
    expect(photos.first).to_be_focused()
    photos.first.click()
    modal.get_by_role("button", name="关闭").click()
    expect(modal).to_be_hidden()

    for i, trip in enumerate(trips):
        page.set_viewport_size({"width": 320 if i % 2 else 1280, "height": 800})
        page.goto(url + trip["link"])
        expect(page.locator("#markdown-content")).to_be_visible()
        expect(page.locator("h1")).to_have_text(trip["title"])
        md = (ROOT / trip["link"].replace(".html", ".md")).read_text(encoding="utf-8")
        expect(photos).to_have_count(md.count("!["))
        expect(page.locator("video")).to_have_count(md.count("<video"))
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), trip
        assert page.evaluate("[...document.querySelectorAll('video')].every(v => v.preload === 'none' && v.controls)")

    page.route("**/trip1.md", lambda route: route.fulfill(status=503), times=1)
    page.goto(url + "trip1.html")
    expect(page.locator("#error-message")).to_contain_text("503")
    page.locator("#retry-load").click()
    expect(page.locator("#markdown-content")).to_be_visible()
    page.route("**/trip1.md", lambda route: route.fulfill(body=(
        '# 测试\n\n![一张图](images/missing.webp)\n\n<script>window.unsafe = true</script>'
    )), times=1)
    page.reload()
    expect(page.locator(".photo.failed")).to_be_visible()
    assert not page.evaluate("window.unsafe || document.querySelector('#markdown-content script') !== null")
    page.route("**/missing.webp", lambda route: route.fulfill(path=ROOT / latest["cover"]))
    page.locator(".photo.failed").click()
    page.locator(".photo img").evaluate("img => img.decode()")
    expect(page.locator(".photo.failed")).to_have_count(0)
    assert not errors, errors
    page.close()
    print("Chrome 通过，检查了", len(trips), "篇手帖、卡片、灯箱、媒体、重试和内容过滤")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(channel="chrome")
                check(browser, f"http://127.0.0.1:{server.server_port}/")
                browser.close()
        finally:
            server.shutdown()
