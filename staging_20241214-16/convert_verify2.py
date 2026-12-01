import sys, os
sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

from PIL import Image, ImageOps
import pillow_heif
pillow_heif.register_heif_opener()

out_dir = sys.argv[1]
shibuya_dir = sys.argv[2]
yokohama_dir = sys.argv[3]
os.makedirs(out_dir, exist_ok=True)

groups = {
    "shibuya": (shibuya_dir, ["IMG_8859","IMG_8860","IMG_8861","IMG_8862","IMG_8863","IMG_8864","IMG_8865","IMG_8866","IMG_8867"]),
    "yokohama": (yokohama_dir, ["IMG_8976","IMG_8977","IMG_8978","IMG_8980","IMG_8981","IMG_8983"]),
}

for tag, (src, bases) in groups.items():
    for base in bases:
        path = os.path.join(src, base + ".HEIC")
        if not os.path.exists(path):
            print("MISSING", path)
            continue
        try:
            im = Image.open(path)
            im = ImageOps.exif_transpose(im)
            w, h = im.size
            if w > 800:
                nh = round(h * 800 / w)
                im = im.resize((800, nh), Image.LANCZOS)
            im = im.convert("RGB")
            out = os.path.join(out_dir, base + ".jpg")
            im.save(out, "JPEG", quality=85)
            print("OK", base, f"{w}x{h}", "->", im.size)
        except Exception as e:
            print("ERR", base, repr(e))
print("done")
