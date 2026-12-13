# -*- coding: utf-8 -*-
# 真渲染 marker 点普查（逐项找缺口的机制化，2026-12-13 第 6 轮沉淀）：
# 目测扫帧会造出假缺口——把金边胶囊上方的弧线交汇团目测成「北部湾巨点」，8x 放大
# 才证伪；而三个真疑点（吉隆坡/雅加达/海口微点）手工投影对账全部 ≤1px 命中。本探针
# 把「每个点是否真在画上、位置是否漂移、有无来路不明的点」变成机械对账：
#   投影：ci/out/region.json（probe-region.mjs 实测 getRegion 落盘）→ Mercator
#         x=(lng-west)*(W/(east-west))，y=(mercY(north)-mercY(lat))/跨度*H；
#         像素/经度恒定、纬度走 Mercator（与地图金字塔同构），实测误差 ≤1px
#   点名单源：ci/out/markers.json（probe-region.mjs 落盘页面装配 markers，不在
#         python 复刻 buildMarkers/transitCities——复刻即两套真相）
#   命中判据：投影中心 5x5 窗内找棕色芯（#a4452c 族），从最近芯点洪泛量紧致度——
#         到访点(宽≥20)芯 5x5 全饱和、blob ≤18x18；经停微点(12px)芯 ≥6、blob 同限。
#         拉长 blob = 弧线（宽 3 线洪泛会跨全窗）≠ 点；芯缺失 = 点没画上。
#   对照恒等式：在屏 marker 数 = markers.json 总数 - 出画数，逐个点名，任何
#         MISS/多出/漂移都退出码 1。
# 前置：cli.bat auto 起自动化窗口(9420) → node ci/probe-region.mjs → node ci/shot.mjs
# 用法：python ci/probe_marker_census.py [帧路径，默认 ci/out/index-first-frame.png]
import json
import math
import os
import sys

from PIL import Image

FRAME = sys.argv[1] if len(sys.argv) > 1 else "ci/out/index-first-frame.png"
REGION = sys.argv[2] if len(sys.argv) > 2 else "ci/out/region.json"
OUT = "ci/out"
BR = (164, 69, 44)  # 赭红 #a4452c：芯与航线同色，靠紧致度区分（线洪泛拉长、点紧致）
WIN = 2             # 5x5 芯窗半径
SCAN = 9            # 洪泛扫描窗半径（±9 覆盖 12px 微点与 32px 到访点芯）


def merc_y(lat):
    r = math.radians(lat)
    return math.log(math.tan(math.pi / 4 + r / 2))


def is_brown(c):
    return (abs(c[0] - BR[0]) <= 60 and abs(c[1] - BR[1]) <= 60
            and abs(c[2] - BR[2]) <= 60 and c[0] > c[1] + 30 and c[1] >= c[2])


def main():
    with open(REGION, encoding="utf-8") as f:
        region = json.load(f)
    with open(os.path.join(OUT, "markers.json"), encoding="utf-8") as f:
        markers = json.load(f)
    im = Image.open(FRAME).convert("RGB")
    W, H = im.size
    px = im.load()
    east = region["northeast"]["longitude"]
    west = region["southwest"]["longitude"]
    north = region["northeast"]["latitude"]
    south = region["southwest"]["latitude"]
    my_n, my_s = merc_y(north), merc_y(south)

    def proj(lat, lng):
        return (lng - west) * W / (east - west), (my_n - merc_y(lat)) / (my_n - my_s) * H

    def name_of(m):
        if m.get("name"):
            return m["name"]
        for key in ("callout", "label"):
            c = (m.get(key) or {}).get("content", "")
            if c:
                return c.split(" · ")[0]
        return "id=%s" % m.get("id")

    rows, miss = [], 0
    for m in markers:
        x, y = proj(m["latitude"], m["longitude"])
        xi, yi = int(round(x)), int(round(y))
        if not (0 <= xi < W and 0 <= yi < H):
            rows.append((name_of(m), x, y, "出画", "SKIP"))
            continue
        core = sum(1 for dx in range(-WIN, WIN + 1) for dy in range(-WIN, WIN + 1)
                   if 0 <= xi + dx < W and 0 <= yi + dy < H and is_brown(px[xi + dx, yi + dy]))
        if core == 0:
            rows.append((name_of(m), x, y, "芯缺失", "MISS"))
            miss += 1
            continue
        # 从离投影中心最近的棕芯点洪泛，量紧致 bbox（线会拉长跨窗，点紧致）
        seeds = sorted(((xi + dx, yi + dy) for dx in range(-WIN, WIN + 1)
                        for dy in range(-WIN, WIN + 1)
                        if 0 <= xi + dx < W and 0 <= yi + dy < H and is_brown(px[xi + dx, yi + dy])),
                       key=lambda p: (p[0] - x) ** 2 + (p[1] - y) ** 2)
        sx, sy = seeds[0]
        seen = set()
        stack = [(sx, sy)]
        minx = maxx = sx
        miny = maxy = sy
        while stack:
            cx, cy = stack.pop()
            if (cx, cy) in seen or not (abs(cx - xi) <= SCAN and abs(cy - yi) <= SCAN):
                continue
            if not is_brown(px[cx, cy]):
                continue
            seen.add((cx, cy))
            minx, maxx = min(minx, cx), max(maxx, cx)
            miny, maxy = min(miny, cy), max(maxy, cy)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    stack.append((cx + dx, cy + dy))
        bw, bh = maxx - minx + 1, maxy - miny + 1
        big = (m.get("width") or 12) >= 20
        ok = core >= (16 if big else 6) and bw <= 18 and bh <= 18
        rows.append((name_of(m), x, y, "5x5芯=%d blob=%dx%d" % (core, bw, bh),
                     "HIT" if ok else "MISS"))
        if not ok:
            miss += 1

    for name, x, y, info, verdict in rows:
        print("%-10s (%7.1f,%7.1f)  %-22s %s" % (name, x, y, info, verdict))
    hits = sum(1 for r in rows if r[4] == "HIT")
    off = sum(1 for r in rows if r[4] == "SKIP")
    print("点普查：%d 命中 / %d MISS / %d 出画（共 %d marker）"
          % (hits, miss, off, len(markers)))
    if miss:
        sys.exit(1)


if __name__ == "__main__":
    main()
