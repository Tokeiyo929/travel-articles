# Neon track_points -> 游记素材。按天（北京时间）拉取真实移动数据，
# 生成 materials/<dir>/trackpoints_<date>.json（管线可读）并打印停留/移动摘要（动笔可读）。
# 用法: pull_trackpoints.py <YYYY-MM-DD> <materials子目录>
# 数据端规则同 MyFood track_clean：精度过滤 (0,100)、同秒同位去重在导入时已完成，这里只做读侧聚合。
import argparse
import io
import json
import math
import sys
from datetime import datetime, timedelta, timezone

import psycopg

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

URL = "postgresql://neondb_owner:npg_Z34wlvqCoeUP@ep-dawn-wave-b3liseei-pooler.c-4.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
CST = timezone(timedelta(hours=8))

STOP_RADIUS_M = 50.0     # 停留簇半径
STOP_MIN_S = 300         # 至少停 5 分钟才算停留
SESSION_GAP_S = 600      # >=10min 无点视为记录会话断开（清洗规则的会话重置）


def haversine(a, b):
    lat1, lng1, lat2, lng2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 6371000 * 2 * math.asin(math.sqrt(h))


def fetch_day(cur, date):
    start = datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=CST)
    end = start + timedelta(days=1)
    cur.execute(
        "SELECT lat, lng, accuracy, altitude, speed, heading, recorded_at "
        "FROM track_points WHERE recorded_at >= %s AND recorded_at < %s "
        "ORDER BY recorded_at ASC, id ASC",
        (start, end),
    )
    rows = cur.fetchall()
    pts = []
    for lat, lng, acc, alt, spd, hdg, ts in rows:
        if not (0 < acc < 100):
            continue
        pts.append({
            "lat": lat, "lng": lng, "acc": acc, "alt": alt, "spd": spd, "hdg": hdg,
            "ts": ts.astimezone(CST).isoformat(),
        })
    # 读侧兜底：同秒同位去重（与导入规则一致）
    dedup, seen = [], set()
    for p in pts:
        key = (round(p["lat"], 6), round(p["lng"], 6), p["ts"][:19])
        if key in seen:
            continue
        seen.add(key)
        dedup.append(p)
    return dedup


def parse_ts(s):
    return datetime.fromisoformat(s)


def find_stops(pts):
    """连续点距离锚点 <50m 且持续 >=5min 记为停留；其余为移动段。"""
    stops, moves = [], []
    i, n = 0, len(pts)
    while i < n:
        anchor = pts[i]
        j = i
        while j + 1 < n:
            nxt = pts[j + 1]
            gap = (parse_ts(nxt["ts"]) - parse_ts(pts[j]["ts"])).total_seconds()
            dist = haversine((anchor["lat"], anchor["lng"]), (nxt["lat"], nxt["lng"]))
            if dist <= STOP_RADIUS_M:
                j += 1
            elif gap >= SESSION_GAP_S and dist <= STOP_RADIUS_M * 3:
                # 会话断开但位置没动：仍是停留（记录端休眠）
                j += 1
            else:
                break
        dur = (parse_ts(pts[j]["ts"]) - parse_ts(anchor["ts"])).total_seconds()
        span = j - i + 1
        if dur >= STOP_MIN_S:
            stops.append({"start": anchor["ts"], "end": pts[j]["ts"],
                          "minutes": round(dur / 60), "points": span,
                          "lat": round(anchor["lat"], 5), "lng": round(anchor["lng"], 5)})
            i = j + 1
        else:
            moves.append((i, j))
            i = j + 1
    return stops, moves


def segment_stats(pts, i, j):
    dist = sum(haversine((pts[k]["lat"], pts[k]["lng"]), (pts[k + 1]["lat"], pts[k + 1]["lng"]))
               for k in range(i, j))
    dur = (parse_ts(pts[j]["ts"]) - parse_ts(pts[i]["ts"])).total_seconds()
    spd = [p["spd"] for p in pts[i:j + 1] if p["spd"] is not None]
    return {"start": pts[i]["ts"], "end": pts[j]["ts"], "minutes": round(dur / 60),
            "distance_m": round(dist), "max_speed_ms": round(max(spd), 1) if spd else None}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("date")
    ap.add_argument("out_dir")
    ap.add_argument("--json-only", action="store_true", help="只写 JSON，不打印摘要")
    args = ap.parse_args()

    with psycopg.connect(URL) as conn:
        cur = conn.cursor()
        pts = fetch_day(cur, args.date)

    stops, moves = find_stops(pts)
    total_dist = sum(haversine((pts[k]["lat"], pts[k]["lng"]), (pts[k + 1]["lat"], pts[k + 1]["lng"]))
                     for k in range(len(pts) - 1)) if len(pts) > 1 else 0

    doc = {
        "date": args.date, "tz": "UTC+8", "source": "neon track_points (TrackRecorder)",
        "points": len(pts),
        "first_point": pts[0]["ts"] if pts else None,
        "last_point": pts[-1]["ts"] if pts else None,
        "total_distance_m": round(total_dist),
        "stops": stops,
        "move_segments": [segment_stats(pts, i, j) for i, j in moves],
        "raw": pts,
    }
    out = f"materials/{args.out_dir}/trackpoints_{args.date}.json"
    with open(out, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    print(f"{out}: {len(pts)} points, {round(total_dist)} m, {len(stops)} stops, {len(moves)} move segments")

    if not args.json_only:
        print("\n== 停留 ==")
        for s in stops:
            print(f"  {s['start'][11:16]}-{s['end'][11:16]}  {s['minutes']:>4}min  ({s['lat']}, {s['lng']})  pts={s['points']}")
        print("== 移动段 ==")
        for m in doc["move_segments"]:
            ms = f" max={m['max_speed_ms']}m/s" if m["max_speed_ms"] is not None else ""
            print(f"  {m['start'][11:16]}-{m['end'][11:16]}  {m['minutes']:>4}min  {m['distance_m']:>5}m{ms}")


if __name__ == "__main__":
    sys.exit(main())
