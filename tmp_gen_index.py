# -*- coding: utf-8 -*-
"""生成 日本东京/素材索引.md：tmp_assign + tmp_desc 合并"""
import json, os, sys
sys.stdout.reconfigure(encoding='utf-8')
ROOT = r'D:\GitHub\travel-articles'
assign = json.load(open(os.path.join(ROOT, 'tmp_assign_20241214-16.json'), encoding='utf-8'))
frames, spot_desc = {}, {}
for part in ('tmp_desc_a', 'tmp_desc_a2', 'tmp_desc_b', 'tmp_desc_b2', 'tmp_desc_c'):
    d = json.load(open(os.path.join(ROOT, part + '.json'), encoding='utf-8'))
    frames.update(d.get('frames', {}))
    spot_desc.update(d.get('spot_desc', {}))

def day_hm(dt):
    if not dt:
        return ('', '--')
    d = dt.replace('T', ' ').split('+')[0].split(' ')
    day = d[0].replace(':', '-')
    return (day, d[1][:5])

by_spot = {}
for n, v in assign.items():
    by_spot.setdefault(v['spot'], []).append((int(n), v))
order = sorted(by_spot, key=lambda s: min(day_hm(v['dt'])[0] + day_hm(v['dt'])[1] for _, v in by_spot[s]))

lines = ['# 日本东京素材索引', '',
         '拍摄：2024-12-14 06:42 ~ 2024-12-16 03:22（东京两日 + 横滨半日 + 红眼航班）｜来源：本机 E:\\projects\\PhotoExport\\photos\\2024｜GPS 690/690｜归类：GPS+内容双核验（联系表 subagent 两波判读）｜素材主体为 iPhone 实况照片（HEIC+MOV 同号成对，索引以静帧为准）', '',
         '行程骨架：夜行巴士清晨抵东京站 → 皇居/日比谷 → 银座 → 日本桥 → 浅草/合羽桥 → 上野 → 青旅(新宿二丁目)放行李+肉桂卷 → 神乐坂 → 万世桥 → 东京塔 → 六本木/乃木坂 → 涩谷 → 原宿/表参道 → 新宿歌舞伎町 → 青旅过夜 ‖ 12-15 靖国神社 → 池袋/都电 → 银座 → 横滨(港未来/赤レンガ/大さん橋/中华街) → 高轮台咖啡 → 台场 → 京急蒲田 → 羽田T3 → 03:12 红眼起飞', '']

for spot in order:
    rows = sorted(by_spot[spot])
    days = sorted({day_hm(v['dt'])[0] for _, v in rows})
    day_str = '、'.join(d[5:] for d in days if d)
    lines.append(f"## {spot}（{len(rows)} 帧｜{day_str}）")
    lines.append('')
    if spot in spot_desc:
        lines.append(f"场景：{spot_desc[spot]}")
        lines.append('')
    for n, v in rows:
        day, hm = day_hm(v['dt'])
        d = frames.get(str(n))
        d = d if d else '同组场景（未单独抽帧，按GPS组归属）'
        has_mov = os.path.exists(os.path.join(ROOT, '日本东京', spot, f'IMG_{n}.MOV'))
        suffix = '（实况MOV同号）' if has_mov else ''
        lines.append(f"- IMG_{n}.HEIC{suffix} — {day[5:]} {hm}｜{d}")
    lines.append('')

out = os.path.join(ROOT, '日本东京', '素材索引.md')
open(out, 'w', encoding='utf-8').write('\n'.join(lines))
print('written', out, len(lines), 'lines,', len(by_spot), 'spots')
