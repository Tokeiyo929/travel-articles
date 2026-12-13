#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成地图页品牌点标记 marker-dot.png（零依赖，仅 stdlib）。

默认大头针是原生皮肤，与暖灰走廊/深色瓦片的地图集气质不搭；换成品牌赭红圆点
+ 象牙描边（cairn/footprint map 同款「点即城市」语法）。v2 光晕点（Strava/
Google my-location dot 同款）：窄芯 + 柔和赭红光晕外圈——「点标记开手帖」是
地图页唯一导航入口，16px 触达框（实显圆点直径仅 ~7px）真机点不准；光晕把
视觉面积翻倍且重量仍集中在芯（光晕呼应辉光层 bloom 语义）。手工生成后入库，
改色/改径重跑本脚本即可。
"""
import struct, zlib, os

# 成品 96x96（marker 显示 24px 的 4 倍，高分屏锐利）。坐标一律以成品像素计，
# 抗锯齿由 cover 的 4x4 子像素细分承担（v1 曾按 SIZE*SS 超采样画布逐点生成
# 却把 N 尺寸数据塞进 SIZE 的 IHDR——图幅与数据不符的坏图，本版修正）
SIZE = 96
CX = CY = SIZE / 2.0
DISP = 24.0                      # marker 显示像素（map-data.js MARKER_STYLE）
K = SIZE / DISP                  # 显示像素 → 成品像素

R_CORE = 6.0 * K                 # 赭红芯半径（显示 6px）
R_RING = 7.5 * K                 # 象牙描边外沿（描边厚 1.5px）
R_HALO0 = 8.0 * K                # 光晕内沿（峰值 alpha）
R_HALO1 = 12.0 * K               # 光晕外沿衰减到 0（画布边缘留 0 边距无截断）

FILL = (164, 69, 44)             # #a4452c 品牌赭红（与航线 flight 色同源）
RING = (242, 234, 216)           # #f2ead8 象牙（纸色系，深色瓦片上描边可读）
HALO_A = 0.28                    # 光晕峰值 alpha（辉光层 8% 量级之上、肉眼可辨）

def cover(x, y, r, cx=CX, cy=CY):
    """圆的面积覆盖率（0..1）：像素内 4x4 细分抗锯齿，边缘平滑不锯齿"""
    if (x + 1 - cx) ** 2 + (y + 1 - cy) ** 2 <= r * r:
        return 1.0
    total = 0
    for i in range(4):
        for j in range(4):
            px = x + (i + 0.5) / 4
            py = y + (j + 0.5) / 4
            if (px - cx) ** 2 + (py - cy) ** 2 <= r * r:
                total += 1
    return total / 16.0

# 自下而上三图层 over 合成：赭红光晕（柔边线性衰减）→ 象牙环盘 → 赭红芯
def over(dst, src_a, src_rgb):
    a = src_a + dst[3] * (1 - src_a)
    if a == 0:
        return (0.0, 0.0, 0.0, 0.0)
    return tuple(
        (src_rgb[i] * src_a + dst[i] * dst[3] * (1 - src_a)) / a for i in range(3)
    ) + (a,)

rows = []
for y in range(SIZE):
    row = bytearray()
    for x in range(SIZE):
        d = ((x + 0.5 - CX) ** 2 + (y + 0.5 - CY) ** 2) ** 0.5
        halo = 0.0
        if d < R_HALO1:
            halo = HALO_A if d <= R_HALO0 else HALO_A * (R_HALO1 - d) / (R_HALO1 - R_HALO0)
        dot = cover(x, y, R_CORE)
        ring = cover(x, y, R_RING)
        px = over(over(over((0.0, 0.0, 0.0, 0.0), halo, FILL), ring, RING), dot, FILL)
        row += struct.pack("BBBB",
                           int(px[0] + 0.5), int(px[1] + 0.5),
                           int(px[2] + 0.5), int(px[3] * 255 + 0.5))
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

# —— 经停端点微点 transit-dot.png（航旅纵横航线端点同款）——
# visited 光晕点的 12px 缩影（同芯/环比，去光晕）：首帧包络框住全量 journeys 后，
# 非到访经停城市（莫斯科/伊斯坦布尔/迪拜/雅加达…20 处）的弧线飞进画面却无点可落
# ——端点微点补全航线网语义；去光晕 + 缩半让视觉重量显著低于 24-32px 的到访点
# （「住过的地方」与「路过的地方」分层）。手工生成后入库，改色/改径重跑本脚本即可
TSIZE = 48                        # 显示 12px 的 4 倍
TCX = TCY = TSIZE / 2.0
TDISP = 12.0
TK = TSIZE / TDISP
TR_CORE = 3.0 * TK                # 赭红芯半径（显示 3px）
TR_RING = 4.5 * TK                # 象牙描边外沿（描边厚 1.5px，与主点同比）

rows = []
for y in range(TSIZE):
    row = bytearray()
    for x in range(TSIZE):
        ring = cover(x, y, TR_RING, TCX, TCY)
        dot = cover(x, y, TR_CORE, TCX, TCY)
        px = over(over((0.0, 0.0, 0.0, 0.0), ring, RING), dot, FILL)
        row += struct.pack("BBBB",
                           int(px[0] + 0.5), int(px[1] + 0.5),
                           int(px[2] + 0.5), int(px[3] * 255 + 0.5))
    rows.append(bytes(row))

raw = b"".join(b"\x00" + r for r in rows)
png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", TSIZE, TSIZE, 8, 6, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(raw, 9))
       + chunk(b"IEND", b""))

out = os.path.join(os.path.dirname(__file__), "miniprogram", "assets", "transit-dot.png")
with open(out, "wb") as f:
    f.write(png)
print(f"[OK] {out} ({len(png)} bytes, {TSIZE}x{TSIZE} RGBA)")
