import sys, os
from pathlib import Path
sys.stdout.reconfigure(encoding='utf-8')
from PIL import Image, ImageOps
import pillow_heif

pillow_heif.register_heif_opener()

SRC = Path(r"D:\GitHub\travel-articles\日本东京\横滨·赤レンガ与大さん橋")
OUT = Path(r"D:\GitHub\travel-articles\staging_20241214-16\verify3\heic")
OUT.mkdir(parents=True, exist_ok=True)

IDS = ["8959", "8960", "8962", "8963", "8964", "8965",
       "8966", "8968", "8969", "8970", "8972", "8974"]

for sid in IDS:
    src = SRC / f"IMG_{sid}.HEIC"
    dst = OUT / f"IMG_{sid}.jpg"
    try:
        im = Image.open(src)
        im = ImageOps.exif_transpose(im)
        if im.width > 800:
            h = round(im.height * 800 / im.width)
            im = im.resize((800, h), Image.LANCZOS)
        im.convert("RGB").save(dst, "JPEG", quality=88)
        print(f"OK  IMG_{sid}: {dst.name} {im.width}x{im.height}")
    except Exception as e:
        print(f"ERR IMG_{sid}: {e}")
print("done")
