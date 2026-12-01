# -*- coding: utf-8 -*-
"""F: 选定图 HEIC→webp（thumbnail 1400 q80 m6），9141.MOV→mp4+poster"""
import os, subprocess, sys
from PIL import Image
from pillow_heif import register_heif_opener
register_heif_opener()
sys.stdout.reconfigure(encoding='utf-8')

SRC = r'D:\GitHub\travel-articles\日本东京'
DST = r'D:\GitHub\travel-articles\images\tokyo'
os.makedirs(DST, exist_ok=True)

PICKS = {8662: '东京站清晨', 8669: '皇居与日比谷', 8682: '皇居与日比谷', 8697: '日本桥',
         8719: '浅草寺与合羽桥', 8733: '浅草寺与合羽桥', 8741: '浅草寺与合羽桥',
         8777: '上野公园', 8801: '青旅·新宿二丁目', 8807: '神乐坂', 8831: '东京塔',
         8857: '涩谷', 8884: '新宿歌舞伎町', 8908: '九段下与靖国神社', 8921: '池袋与东池袋',
         8937: '横滨·港未来', 8957: '横滨·港未来', 8975: '横滨·赤レンガ与大さん橋',
         8984: '横滨·中华街', 8989: '横滨·中华街', 9034: '横滨·黄昏与夜',
         9066: '高轮台·咖啡店', 9083: '台场', 9094: '台场', 9134: '羽田机场T3'}

for n, spot in sorted(PICKS.items()):
    src = os.path.join(SRC, spot, f'IMG_{n}.HEIC')
    dst = os.path.join(DST, f'IMG_{n}.webp')
    if os.path.exists(dst):
        print(n, 'skip'); continue
    im = Image.open(src)
    im.thumbnail((1400, 1400))
    im.save(dst, 'WEBP', quality=80, method=6)
    print(n, os.path.getsize(dst) // 1024, 'KB')

mov = os.path.join(SRC, '红眼航班', 'IMG_9141.MOV')
subprocess.run(['ffmpeg', '-y', '-i', mov, '-c:v', 'libx264', '-crf', '24',
                '-preset', 'medium', '-movflags', '+faststart', '-an',
                os.path.join(DST, 'IMG_9141.mp4')], check=True,
               capture_output=True)
subprocess.run(['ffmpeg', '-y', '-i', mov, '-ss', '1', '-vframes', '1',
                os.path.join(DST, 'IMG_9141.jpg')], check=True, capture_output=True)
print('video 9141 ok')
