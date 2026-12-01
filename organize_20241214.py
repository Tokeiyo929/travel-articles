# -*- coding: utf-8 -*-
"""2024-12-14/15/16 东京·横滨批次归档：GPS POI 匹配 + 内容修正 → 日本东京/<景点>/"""
import json, os, math, shutil, sys

sys.stdout.reconfigure(encoding='utf-8')

ROOT = r'D:\GitHub\travel-articles'
GPS_JSON = os.path.join(ROOT, 'tmp_gps_20241214-16.json')
SRC_DAYS = ['2024-12-14', '2024-12-15', '2024-12-16']
SRC_BASE = r'E:\projects\PhotoExport\photos\2024'
DST_BASE = os.path.join(ROOT, '日本东京')
GO = '--go' in sys.argv
THRESH_KM = 1.5

POIS = [
    ('东京站清晨', 35.6812, 139.7671),
    ('皇居与日比谷', 35.6784, 139.7585),
    ('皇居与日比谷', 35.6721, 139.7526),
    ('皇居与日比谷', 35.6749, 139.7455),
    ('银座', 35.6717, 139.7650),
    ('日本桥', 35.6812, 139.7745),
    ('浅草寺与合羽桥', 35.7142, 139.7964),
    ('浅草寺与合羽桥', 35.7160, 139.7876),
    ('上野公园', 35.7188, 139.7765),
    ('神乐坂', 35.6992, 139.7357),
    ('神田万世桥', 35.6982, 139.7696),
    ('东京塔', 35.6586, 139.7454),
    ('六本木与乃木坂', 35.6647, 139.7402),
    ('六本木与乃木坂', 35.6646, 139.7289),
    ('涩谷', 35.6580, 139.7016),
    ('原宿与表参道', 35.6677, 139.7047),
    ('新宿歌舞伎町', 35.6946, 139.7022),
    ('青旅·新宿二丁目', 35.6990, 139.7335),
    ('九段下与靖国神社', 35.6933, 139.7454),
    ('饭田桥', 35.7017, 139.7433),
    ('池袋与东池袋', 35.7300, 139.7105),
    ('横滨·港未来', 35.4575, 139.6319),
    ('横滨·山下公园', 35.4471, 139.6517),
    ('横滨·赤レンガ与大さん橋', 35.4529, 139.6424),
    ('横滨·赤レンガ与大さん橋', 35.4466, 139.6429),
    ('横滨·中华街', 35.4433, 139.6459),
    ('高轮台·咖啡店', 35.6063, 139.7343),
    ('台场', 35.6297, 139.7754),
    ('京急蒲田', 35.5624, 139.7167),
    ('羽田机场T3', 35.5434, 139.7770),
]

# (起号, 止号, 景点)——内容修正/无POI区段，优先于 POI 匹配
OVERRIDES = [
    (8874, 8886, '新宿歌舞伎町'),      # 原宿→新宿步行过渡帧（1.28km 超阈）
    (8896, 8916, '九段下与靖国神社'),  # 12-15 晨青旅→靖国步行起点，误近神乐坂
    (8984, 8985, '横滨·中华街'),       # 朝阳门「中華街」蓝匾（内容地标推翻GPS漂移）
    (9015, 9034, '横滨·黄昏与夜'),
    (9141, 9147, '红眼航班'),
]

def haversine(lat1, lon1, lat2, lon2):
    R = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))

def img_num(path):
    b = os.path.basename(path)
    return int(b.split('_')[1].split('.')[0])

records = json.load(open(GPS_JSON, encoding='utf-8'))
by_num = {}
for r in records:
    n = img_num(r['file'])
    by_num.setdefault(n, r)  # HEIC 优先已按顺序保证（extract 脚本按对写出）

assign = {}   # n -> (spot, km, dt)
pending = []
for n in sorted(by_num):
    r = by_num[n]
    lat, lon, dt = r.get('lat'), r.get('lon'), r.get('dt')
    spot, km = None, None
    for s, e, name in OVERRIDES:
        if s <= n <= e:
            spot, km = name, 0.0
            break
    if spot is None and lat is not None:
        best = None
        for name, plat, plon in POIS:
            d = haversine(lat, lon, plat, plon)
            if best is None or d < best[1]:
                best = (name, d)
        if best[1] <= THRESH_KM:
            spot, km = best[0], best[1]
    if spot is None:
        pending.append((n, dt, lat, lon))
    else:
        assign[n] = (spot, km, dt)

def fmt_dt(dt):
    if not dt:
        return '--'
    d = dt.replace('T', ' ').split('+')[0]
    # 2024-12-14 07:00:41 或 2024:12:14 07:00:11 → 12-14 07:00
    parts = d.split(' ')
    day = parts[0].replace(':', '-').split('-')[1] + '-' + parts[0].replace(':', '-').split('-')[2]
    hm = parts[1][:5]
    return f'{day} {hm}'

print('== 归属表（按时间）==')
by_spot = {}
for n, (spot, km, dt) in assign.items():
    by_spot.setdefault(spot, []).append((dt or '?', n, km))
order = sorted(by_spot, key=lambda s: min(fmt_dt(x[0]) for x in by_spot[s]))
for spot in order:
    rows = by_spot[spot]
    rows.sort(key=lambda x: (fmt_dt(x[0]), x[1]))
    nums = ' '.join(str(n) for _, n, _ in rows)
    print(f'{spot}: {len(rows)} 帧  {fmt_dt(rows[0][0])} ~ {fmt_dt(rows[-1][0])}  最远 {max(x[2] for x in rows):.2f}km')
    print(f'   {nums}')
    if max(x[2] for x in rows) > 1.2:
        for dt2, n, km in rows:
            if km > 1.2:
                print(f'   ⚠ {n} {fmt_dt(dt2)} {km:.2f}km')

with open(os.path.join(ROOT, 'tmp_assign_20241214-16.json'), 'w', encoding='utf-8') as fp:
    json.dump({str(n): {'spot': v[0], 'km': round(v[1], 3), 'dt': v[2]} for n, v in assign.items()},
              fp, ensure_ascii=False, indent=1)
print('\n归属明细已写 tmp_assign_20241214-16.json')

print('\n== 待定（无GPS或超阈）==')
for n, dt, lat, lon in pending:
    print(f'{n} {dt} {lat},{lon}')

print('\n== 源目录文件数核对 ==')
total_src = 0
for day in SRC_DAYS:
    d = os.path.join(SRC_BASE, day)
    files = os.listdir(d)
    total_src += len(files)
    # 检查是否有不在 GPS 记录里的文件
    known = {os.path.basename(r['file']) for r in records}
    missing = [f for f in files if f not in known]
    print(f'{day}: {len(files)} 个文件, GPS未覆盖: {missing}')
print(f'源合计 {total_src}, GPS 记录 {len(records)}, 已归属帧 {len(assign)}, 待定 {len(pending)}')

if GO:
    moved = 0
    for day in SRC_DAYS:
        d = os.path.join(SRC_BASE, day)
        for f in sorted(os.listdir(d)):
            n = img_num(f)
            rec = by_num.get(n)
            if rec is None:
                # 无记录文件按最近已知帧归属（MOV 缺记录极少数）
                nums = sorted(assign)
                near = min(nums, key=lambda x: abs(x - n))
                spot = assign[near][0]
                print(f'[无记录] {f} → 按近邻 {near} 归 {spot}')
            else:
                spot, km, dt = assign.get(n, (None, None, None))
                if spot is None:
                    near = min(assign, key=lambda x: abs(x - n))
                    spot = assign[near][0]
                    print(f'[待定回落] {f} → 近邻 {near} 归 {spot}')
            dst_dir = os.path.join(DST_BASE, spot)
            os.makedirs(dst_dir, exist_ok=True)
            shutil.move(os.path.join(d, f), os.path.join(dst_dir, f))
            moved += 1
    print(f'\n已移动 {moved} 个文件 → {DST_BASE}')
