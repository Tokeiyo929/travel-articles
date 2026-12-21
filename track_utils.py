"""按天导出和全量轨迹构建共用的地理计算与连接配置。"""
import math
import os
from datetime import timedelta, timezone

CST = timezone(timedelta(hours=8))


def database_url():
    url = os.environ.get("TRAVEL_DATABASE_URL", "").strip()
    if not url:
        raise SystemExit("拉取轨迹前请设置 TRAVEL_DATABASE_URL")
    return url


def haversine(a, b):
    lat1, lng1, lat2, lng2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 6371000 * 2 * math.asin(math.sqrt(h))
