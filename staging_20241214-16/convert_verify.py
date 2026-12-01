import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

from PIL import Image, ImageOps
import pillow_heif

pillow_heif.register_heif_opener()

SRC = [
    r"D:\GitHub\travel-articles\日本东京\神田万世桥\IMG_8811.HEIC",
    r"D:\GitHub\travel-articles\日本东京\浅草寺与合羽桥\IMG_8724.HEIC",
    r"D:\GitHub\travel-articles\日本东京\涩谷\IMG_8857.HEIC",
    r"D:\GitHub\travel-articles\日本东京\涩谷\IMG_8858.HEIC",
    r"D:\GitHub\travel-articles\日本东京\横滨·赤レンガ与大さん橋\IMG_8975.HEIC",
    r"D:\GitHub\travel-articles\日本东京\横滨·赤レンガ与大さん橋\IMG_8979.HEIC",
    r"D:\GitHub\travel-articles\日本东京\台场\IMG_9078.HEIC",
    r"D:\GitHub\travel-articles\日本东京\台场\IMG_9083.HEIC",
]

OUT = r"D:\GitHub\travel-articles\staging_20241214-16\verify"
os.makedirs(OUT, exist_ok=True)

for src in SRC:
    im = Image.open(src)
    im = ImageOps.exif_transpose(im)
    im = im.convert("RGB")
    w, h = im.size
    target_w = 800
    if w > target_w:
        new_h = max(1, round(h * target_w / w))
        im = im.resize((target_w, new_h), Image.LANCZOS)
    name = os.path.splitext(os.path.basename(src))[0] + ".jpg"
    out_path = os.path.join(OUT, name)
    im.save(out_path, "JPEG", quality=85)
    print(f"{name}: original {w}x{h} -> saved {im.size[0]}x{im.size[1]}")

print("done")
