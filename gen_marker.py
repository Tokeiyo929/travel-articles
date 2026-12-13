#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成地图页品牌点标记 marker-dot.png（零依赖，仅 stdlib）。

默认大头针是原生皮肤，与暖灰走廊/深色瓦片的地图集气质不搭；换成品牌赭红圆点
+ 象牙描边（cairn/footprint map 同款「点即城市」语法）。手工生成后入库，
改色/改径重跑本脚本即可。
"""
import struct, zlib, os

# 成品 64x64（marker width 16px 的 4 倍，高分屏锐利），8x 超采样抗锯齿
SIZE = 64
SS = 8
N = SIZE * SS
CX = CY = N / 2.0
R_DOT = 11.0 * SS    # 品牌圆点半径
R_RING = 14.0 * SS   # 象牙描边外沿

FILL = (164, 69, 44)    # #a4452c 品牌赭红（与航线 flight 色同源）
RING = (242, 234, 216)  # #f2ead8 象牙（纸色系，深色瓦片上描边可读）

def cover(x, y, r):
    """圆的面积覆盖率（0..1）：按 1x 细分抗锯齿，边缘平滑不锯齿"""
    if (x + 1 - CX) ** 2 + (y + 1 - CY) ** 2 <= r * r:
        return 1.0
    total = 0
    for i in range(4):
        for j in range(4):
            px = x + (i + 0.5) / 4
            py = y + (j + 0.5) / 4
            if (px - CX) ** 2 + (py - CY) ** 2 <= r * r:
                total += 1
    return total / 16.0

rows = []
for y in range(N):
    row = bytearray()
    for x in range(N):
        ring = cover(x, y, R_RING)
        dot = cover(x, y, R_DOT)
        body = dot * 1.0
        r, g, b, a = 0, 0, 0, 0
        if ring > 0:
            # ring 先铺满圆盘，dot 在其上覆盖成「象牙环 + 赭红芯」
            rr = RING[0] + (FILL[0] - RING[0]) * dot
            rg = RING[1] + (FILL[1] - RING[1]) * dot
            rb = RING[2] + (FILL[2] - RING[2]) * dot
            a = ring
            r, g, b = int(rr + 0.5), int(rg + 0.5), int(rb + 0.5)
        row += struct.pack("BBBB", r, g, b, int(a * 255 + 0.5))
    rows.append(bytes(row))

raw = b"".join(b"\x00" + r for r in rows)

def chunk(tag, data):
    c = struct.pack(">I", len(data)) + tag + data
    return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(raw, 9))
       + chunk(b"IEND", b""))

out = os.path.join(os.path.dirname(__file__), "miniprogram", "assets", "marker-dot.png")
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, "wb") as f:
    f.write(png)
print(f"[OK] {out} ({len(png)} bytes, {SIZE}x{SIZE} RGBA)")
