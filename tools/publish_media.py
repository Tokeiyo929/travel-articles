"""Publish only referenced media. Requires requests and the journal publisher credential."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import os
import time
from urllib.parse import urlsplit

import requests

from build_content import ROOT, compile_journal, media_key


TYPES = {".mp4": "video/mp4", ".webp": "image/webp", ".png": "image/png",
         ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}


def check(response, operation):
    if not response.ok or response.is_redirect:
        raise RuntimeError(f"{operation} HTTP {response.status_code}")


def publish(base, token, path, key, verify):
    file = ROOT / path
    for attempt in range(3):
        try:
            response = requests.post(f"{base}/api/journal/media/{key}",
                                     headers={"Authorization": "Bearer " + token},
                                     timeout=30, allow_redirects=False)
            check(response, "签名")
            urls = response.json()
            for field in ("upload", "url"):
                url = urlsplit(urls[field])
                if (url.scheme != "https" or not (url.hostname or "").endswith(".myqcloud.com")
                        or url.path != "/journal/" + key):
                    raise ValueError("无效的 COS 地址")
            with requests.get(urls["url"], headers={"Range": "bytes=0-0"}, stream=True,
                              timeout=30, allow_redirects=False) as head:
                missing = head.status_code == 404
                if not missing:
                    check(head, "检查")
                    size = head.headers.get("Content-Range", "").split("/")[-1] or head.headers.get("Content-Length")
                    if int(size) != file.stat().st_size:
                        raise ValueError("COS 文件大小不匹配")
            if missing:
                with file.open("rb") as data:
                    result = requests.put(urls["upload"], data=data, timeout=180, allow_redirects=False,
                                          headers={"Content-Type": TYPES[file.suffix.lower()]})
                check(result, "上传")
            if missing or verify:
                digest = hashlib.sha256()
                with requests.get(urls["url"], stream=True, timeout=120, allow_redirects=False) as result:
                    check(result, "回读")
                    for chunk in result.iter_content(262144):
                        digest.update(chunk)
                if digest.hexdigest() != key.split(".")[0]:
                    raise ValueError("COS 内容不匹配")
            return missing
        except (requests.RequestException, RuntimeError, ValueError, KeyError, TypeError) as error:
            if attempt == 2:
                # Signed query strings must never appear in logs.
                reason = str(error) if isinstance(error, RuntimeError) else type(error).__name__
                raise RuntimeError(f"{path} 发布失败 ({reason})") from None
            time.sleep(2 ** attempt)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify", action="store_true", help="回读并校验所有已有文件")
    args = parser.parse_args()
    base = os.environ.get("JOURNAL_SERVICE_URL", "").rstrip("/")
    if urlsplit(base).scheme != "https" or not urlsplit(base).hostname:
        parser.error("请配置 JOURNAL_SERVICE_URL")
    token = os.environ.get("JOURNAL_PUBLISH_TOKEN") or (ROOT / ".local/journal-publish.token").read_text().strip()
    _, paths = compile_journal()
    files = {media_key(path): path for path in sorted(paths)}
    uploaded = 0
    with ThreadPoolExecutor(max_workers=5) as pool:
        jobs = [pool.submit(publish, base, token, path, key, args.verify) for key, path in files.items()]
        try:
            for i, job in enumerate(as_completed(jobs), 1):
                uploaded += job.result()
                if i % 20 == 0 or i == len(files):
                    print(f"COS {i}/{len(files)}，新上传 {uploaded}", flush=True)
        except Exception:
            for job in jobs:
                job.cancel()
            raise


if __name__ == "__main__":
    main()
