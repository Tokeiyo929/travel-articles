# Neon track_points 全量拉取 -> 地图足迹压缩版。
# 与 pull_trackpoints.py（按天手动拉、留 raw/stops 供写稿）不同，本脚本一次拉全库，
# 产出 materials/tracks/tracks_all.json：只留地图要用的 {lat,lng}，写稿无关字段全丢。
# 抽稀两级：径向去抖（锚点半径内合并，stationary 抖动一天塌成 1~2 点）→ DP 保拐角。
# 用法: pull_trackpoints_all.py [--radius-m 40] [--dp-deg 0.0005]
# Neon 侧新增数据后重跑即可，产物幂等覆盖。
import argparse
import io
import json
import math
import os
import sys
from datetime import datetime, timedelta, timezone

import psycopg

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

URL = "postgresql://neondb_owner:npg_Z34wlvqCoeUP@ep-dawn-wave-b3liseei-pooler.c-4.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
CST = timezone(timedelta(hours=8))
OUT = "materials/tracks/tracks_all.json"
RAW_CACHE = "materials/tracks/_raw_days_cache.json"  # 调抽稀参数免重拉 SQL


def haversine(a, b):
    lat1, lng1, lat2, lng2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 6371000 * 2 * math.asin(math.sqrt(h))


def radial_decimate(pts, radius_m):
    """锚点式径向抽稀：锚点 radius_m 内的点合并掉，出圈者留下并成为新锚点。
    stationary 抖动（家/工位 GPS 漂移）整簇塌成单点，移动段约每 radius_m 保一点。"""
    if len(pts) <= 2:
        return pts[:]
    keep, anchor = [], pts[0]
    for p in pts:
        if haversine((anchor[0], anchor[1]), (p[0], p[1])) >= radius_m:
            keep.append(p)
            anchor = p
    if keep and keep[-1] is not pts[-1]:
        keep.append(pts[-1])
    return keep


def dp_simplify(pts, eps_deg):
    """Douglas-Peucker 度平面近似，去直线冗余保拐角。"""
    if len(pts) <= 2:
        return pts[:]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    eps2 = eps_deg * eps_deg
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a][1], pts[a][0]
        dx, dy = pts[b][1] - ax, pts[b][0] - ay
        len2 = dx * dx + dy * dy
        max_d2, idx = 0.0, -1
        for i in range(a + 1, b):
            px, py = pts[i][1] - ax, pts[i][0] - ay
            t = max(0.0, min(1.0, (px * dx + py * dy) / len2)) if len2 > 0 else 0.0
            ex, ey = px - t * dx, py - t * dy
            d2 = ex * ex + ey * ey
            if d2 > max_d2:
                max_d2, idx = d2, i
        if idx >= 0 and max_d2 > eps2:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return [p for i, p in enumerate(pts) if keep[i]]


def fetch_days():
    """分块拉取：id 游标续传，每块一条短连接短查询（Neon 池器对 27 万行长流
    会中途 SSL EOF），单块失败重试 3 次。返回 {date: [(lat,lng,ts)]}。"""
    CHUNK, RETRY = 20000, 3
    days, day_date, day_pts = {}, None, []
    raw_total = 0
    last_id = 0
    while True:
        rows = []
        for attempt in range(1, RETRY + 1):
            try:
                with psycopg.connect(URL, connect_timeout=30, keepalives=1, keepalives_idle=20) as conn:
                    cur = conn.cursor()
                    cur.execute(
                        "SELECT id, lat, lng, recorded_at FROM track_points "
                        "WHERE accuracy > 0 AND accuracy < 100 AND id > %s "
                        "ORDER BY id ASC LIMIT %s",
                        (last_id, CHUNK),
                    )
                    rows = cur.fetchall()
                break
            except psycopg.OperationalError as e:
                if attempt == RETRY:
                    raise
                print(f"chunk from id>{last_id} failed ({e}), retry {attempt}/{RETRY}", flush=True)
        if not rows:
            break
        for rid, lat, lng, ts in rows:
            raw_total += 1
            last_id = max(last_id, rid)
            d = ts.astimezone(CST).date().isoformat()
            if d != day_date:
                if day_date:
                    days[day_date] = day_pts
                day_date, day_pts = d, []
            day_pts.append((lat, lng, ts))
        print(f"fetched {raw_total} rows (up to id {last_id})", flush=True)
    if day_date:
        days[day_date] = day_pts
    return days, raw_total

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--radius-m", type=float, default=40.0)
    ap.add_argument("--dp-deg", type=float, default=0.0005)
    ap.add_argument("--refresh", action="store_true", help="忽略 raw 缓存，重拉 Neon")
    args = ap.parse_args()

    if os.path.exists(RAW_CACHE) and not args.refresh:
        doc = json.load(open(RAW_CACHE, encoding="utf-8"))
        days = {
            d: [(p[0], p[1], datetime.fromisoformat(p[2])) for p in pts]
            for d, pts in doc["days"].items()
        }
        raw_total = doc["raw_total"]
        print(f"loaded raw cache: {raw_total} rows / {len(days)} days", flush=True)
    else:
        print("pulling all track_points ...", flush=True)
        days, raw_total = fetch_days()
        os.makedirs(os.path.dirname(RAW_CACHE), exist_ok=True)
        cache = {
            "raw_total": raw_total,
            "days": {d: [[p[0], p[1], p[2].isoformat()] for p in pts] for d, pts in days.items()},
        }
        with open(RAW_CACHE, "w", encoding="utf-8") as f:
            json.dump(cache, f, ensure_ascii=False, separators=(",", ":"))
        print(f"raw cached -> {RAW_CACHE}", flush=True)

    dedup_total = 0
    out_days = []
    kept_raw = 0
    final_total = 0
    for date in sorted(days):
        # 同秒同位去重（与导入规则一致）
        dedup, seen = [], set()
        for lat, lng, ts in days[date]:
            key = (round(lat, 6), round(lng, 6), ts.astimezone(CST).isoformat()[:19])
            if key in seen:
                continue
            seen.add(key)
            dedup.append((lat, lng))
        dedup_total += len(dedup)
        if len(dedup) < 2:
            continue
        kept_raw += len(dedup)
        pts = dp_simplify(radial_decimate(dedup, args.radius_m), args.dp_deg)
        if len(pts) < 2:
            continue
        final_total += len(pts)
        # 扁平 [lat,lng] 对 + 4 位小数（≈11m，远小于抽稀容差）：省键名开销，
        # 地图侧 buildTrackLines 按下标转 {latitude,longitude}
        out_days.append({
            "date": date,
            "points": [[round(p[0], 4), round(p[1], 4)] for p in pts],
        })

    doc = {
        "generated": datetime.now(CST).isoformat(timespec="seconds"),
        "source": "neon track_points (TrackRecorder) full pull",
        "params": {"radius_m": args.radius_m, "dp_deg": args.dp_deg},
        "days": out_days,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    size_kb = os.path.getsize(OUT) // 1024
    print(f"rows(raw)={raw_total} dedup={dedup_total} days_with_motion={len(out_days)}")
    print(f"kept_raw_days_points={kept_raw} final_points={final_total}")
    print(f"{OUT}: {size_kb} KB")


if __name__ == "__main__":
    sys.exit(main())
