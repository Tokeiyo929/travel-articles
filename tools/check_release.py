"""Validate the public Actions IPA before it leaves the build job."""
import argparse
import hashlib
import json
import plistlib
from zipfile import ZipFile

# Pin the exact public MyFood HTTPS origin, including scheme and no trailing slash.
SERVICE_ORIGIN_SHA256 = "fe9bcd67f6fc89f0e4ba7ca97ea28d64620d43d8ff6daf743b57b3ebc4a46be1"


def check_release(path, build_number):
    root = "Payload/App.app/"
    with ZipFile(path) as ipa:
        names = [name for name in ipa.namelist() if not name.endswith("/")]
        if len(set(names)) != len(names) or ipa.testzip() is not None:
            raise ValueError("IPA 文件重复或损坏")
        info = plistlib.loads(ipa.read(root + "Info.plist"))
        if info.get("CFBundleIdentifier") != "com.tokeiyo929.traveljournal" or info.get("CFBundleVersion") != str(build_number):
            raise ValueError("应用标识或构建号不匹配")
        origin = info.get("TrackServiceURL")
        if (not isinstance(origin, str) or not origin.startswith("https://") or
                hashlib.sha256(origin.encode()).hexdigest() != SERVICE_ORIGIN_SHA256):
            raise ValueError("同步服务缺失或与已确认的公开 HTTPS 地址不一致")
        if "TrackHistoryURL" in info:
            raise ValueError("公开版上传和历史读取必须共用 TrackServiceURL")
        if not ipa.getinfo(root + info["CFBundleExecutable"]).file_size:
            raise ValueError("缺少应用程序")
        catalog = root + "Journal/catalog.json"
        if [name for name in names if name.startswith(root + "Journal/")] != [catalog]:
            raise ValueError("Journal 目录只能包含 catalog.json")
        if "tracks" in json.loads(ipa.read(catalog)):
            raise ValueError("公开索引不能包含定位点")
        if any(not name.startswith(root) or "/.local/" in name or
               name.lower().endswith((".sqlite", ".token", ".ipa", ".mp4", ".webp", ".jpg", ".jpeg"))
               for name in names):
            raise ValueError("IPA 含有意外文件")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("ipa")
    parser.add_argument("build_number")
    args = parser.parse_args()
    check_release(args.ipa, args.build_number)
