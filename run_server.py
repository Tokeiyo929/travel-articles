"""山河手帖本地预览，支持站点根目录和 GitHub Pages 项目路径。"""
import http.server
import re
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent
PAGES = re.compile(r"(?:index|404|trip[0-9]+)\.html|trip[0-9]+\.md|(?:base|index|trip)\.css|(?:gallery|trip)\.js|favicon\.svg|sitemap\.xml|robots\.txt|trips-config\.json")


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".md": "text/markdown; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
    }

    def translate_path(self, path):
        name = unquote(urlsplit(path).path).lstrip("/").removeprefix("travel-articles/")
        name = name or "index.html"
        target = (ROOT / name).resolve()
        if PAGES.fullmatch(name) and target.parent == ROOT:
            return str(target)
        if any(target.is_relative_to(ROOT / folder) for folder in ("images", "vendor")) and target.is_file():
            return str(target)
        return str(ROOT / ".missing-page")

    def send_error(self, code, message=None, explain=None):
        if code != 404:
            return super().send_error(code, message, explain)
        body = (ROOT / "404.html").read_bytes()
        self.send_response(404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except ConnectionError:
            pass  # 翻页会取消尚未完成的媒体请求。

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        print(f"山河手帖预览 http://localhost:{port}  (Ctrl+C 停止)")
        server.serve_forever()
