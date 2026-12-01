# -*- coding: utf-8 -*-
"""按最终决策表把照片/视频归档到景点文件夹（2024-12-13 大阪批）"""
import os
import shutil
import sys

sys.stdout.reconfigure(encoding="utf-8")

SRC = r"E:\2024-12-13"
ROOT = r"D:\GitHub\travel-articles\日本大阪"

# IMG号 -> 最终景点（GPS 为主 + subagent 内容确认；8651-8655 内容推翻 GPS 判 OCAT）
SPOT_TABLE = {
    "8591": "关西机场", "8592": "关西机场", "8593": "关西机场",
    "8599": "难波街头", "8600": "难波街头",
    "8604": "道顿堀与戎桥", "8605": "道顿堀与戎桥", "8606": "道顿堀与戎桥",
    "8608": "道顿堀与戎桥", "8609": "道顿堀与戎桥", "8610": "道顿堀与戎桥",
    "8612": "御堂筋与心斋桥", "8613": "御堂筋与心斋桥",
    "8614": "御堂筋与心斋桥", "8615": "御堂筋与心斋桥",
    "8616": "大阪城夜景", "8617": "大阪城夜景", "8618": "大阪城夜景",
    "8620": "大阪城夜景", "8621": "大阪城夜景", "8622": "大阪城夜景",
    "8623": "大阪城夜景", "8624": "大阪城夜景", "8625": "大阪城夜景",
    "8626": "大阪城夜景", "8629": "大阪城夜景", "8630": "大阪城夜景",
    "8633": "大阪城夜景", "8634": "大阪城夜景",
    "8635": "环状线列车", "8636": "环状线列车", "8637": "环状线列车",
    "8638": "新世界与通天阁", "8639": "新世界与通天阁", "8640": "新世界与通天阁",
    "8641": "新世界与通天阁", "8642": "新世界与通天阁", "8643": "新世界与通天阁",
    "8644": "新世界与通天阁", "8645": "新世界与通天阁", "8649": "新世界与通天阁",
    "8650": "新世界与通天阁",
    "8651": "难波OCAT", "8652": "难波OCAT", "8654": "难波OCAT", "8655": "难波OCAT",
}

moved = 0
skipped = []
for f in sorted(os.listdir(SRC)):
    base, ext = os.path.splitext(f)
    if not base.startswith("IMG_"):
        skipped.append(f)
        continue
    num = base.split("_")[1]
    spot = SPOT_TABLE.get(num)
    if not spot:
        skipped.append(f)
        continue
    dstdir = os.path.join(ROOT, spot)
    os.makedirs(dstdir, exist_ok=True)
    shutil.move(os.path.join(SRC, f), os.path.join(dstdir, f))
    moved += 1

print(f"moved: {moved}, skipped: {skipped}")
for spot in sorted(os.listdir(ROOT)):
    p = os.path.join(ROOT, spot)
    if os.path.isdir(p):
        print(spot, len(os.listdir(p)))
