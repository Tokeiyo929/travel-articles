"""Compile the journal catalog with immutable COS media keys. Python 3.9+."""
import argparse
from datetime import date
import hashlib
import json
from math import acos, atan2, cos, degrees, hypot, radians, sin
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
IMAGE = re.compile(r"!\[([^\]]*)\]\(([^)]+)\)")
VIDEO = re.compile(r"<figure><video\b([^>]*)></video><figcaption>([^<]*)</figcaption></figure>")


def media(path, files):
    relative = Path(path)
    file = (ROOT / relative).resolve()
    if (not path.startswith("images/") or ".." in relative.parts
            or (ROOT / "images") not in file.parents or not file.is_file()
            or file.suffix.lower() not in {".webp", ".jpg", ".jpeg", ".png", ".mp4"}):
        raise ValueError(f"媒体文件路径无效或文件缺失 {path}")
    files.add(path)
    return path


def ratio(path):
    # Read dimensions without decoding or copying the full-size photo.
    with (ROOT / path).open("rb") as stream:
        head = stream.read(30)
    if head[12:16] == b"VP8 ":
        w, h = [int.from_bytes(head[i:i+2], "little") & 0x3fff for i in (26, 28)]
    elif head[12:16] == b"VP8X":
        w, h = [int.from_bytes(head[i:i+3], "little") + 1 for i in (24, 27)]
    else:
        return 1.0
    return w / h if w and h else 1.0


def article(file, files):
    raw = file.read_text(encoding="utf-8-sig")
    header = re.match(r"^---\n(.*?)\n---\n", raw, re.S)
    if not header:
        raise ValueError(f"{file.name} 缺少元数据")
    fields = {}
    for line in header[1].splitlines():
        key, _, value = line.partition(":")
        fields[key.strip().lower()] = value.strip()
    for key in ("title", "date", "location", "cover"):
        if not fields.get(key):
            raise ValueError(f"{file.name} 缺少 {key}")
    date.fromisoformat(fields["date"])
    blocks = []
    photos = []
    for line in raw[header.end():].splitlines():
        line = line.strip()
        if not line:
            continue
        block = {"id": len(blocks), "kind": "paragraph", "text": line}
        if match := IMAGE.fullmatch(line):
            if blocks and blocks[-1]["kind"] == "photos":
                block = blocks.pop()
            else:
                block.update(kind="photos", text="", indices=[])
            block["indices"].append(len(photos))
            photos.append({"path": media(match[2], files), "caption": match[1], "ratio": ratio(match[2])})
        elif match := VIDEO.fullmatch(line):
            attrs = dict(re.findall(r'\b(src|poster)="([^"]+)"', match[1]))
            block.update(kind="video", text=match[2], path=media(attrs["src"], files),
                         poster=media(attrs["poster"], files))
        elif line.startswith("# "):
            block.update(kind="heading", text=line[2:].strip())
        elif line.startswith("- "):
            block.update(kind="item", text=line[2:].replace("**", ""))
        elif line.startswith(("<", "![", "#")):
            raise ValueError(f"{file.name} 未识别的正文格式 {line[:60]}")
        blocks.append(block)
    if not blocks:
        raise ValueError(f"{file.name} 正文为空")
    excerpt = fields.get("excerpt") or next((b["text"][:120] for b in blocks if b["kind"] == "paragraph"), "")
    return dict(id=int(file.stem[4:]), title=fields["title"], date=fields["date"],
                location=fields["location"], cover=media(fields["cover"], files),
                excerpt=excerpt, spots=[s.strip() for s in fields.get("spots", "").split(",") if s.strip()],
                blocks=blocks, photos=photos)


def distance(a, b):
    return hypot((b[1] - a[1]) * 111320 * cos(radians((a[0] + b[0]) / 2)),
                 (b[0] - a[0]) * 110540)


def point(place):
    return [place["lat"], place["lng"]]


def path_for(leg):
    a, b = point(leg["from"]), point(leg["to"])
    if leg["mode"] != "flight":
        return [a, b]

    def unit(lat, lon):
        return (cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat))

    u, v = (unit(*map(radians, p)) for p in (a, b))
    angle = acos(max(-1, min(1, sum(x * y for x, y in zip(u, v)))))
    if abs(sin(angle)) < 1e-7:
        return [a, b]
    arc = [a]
    for i in range(1, 48):
        t = i / 48
        x, y, z = [x * sin((1 - t) * angle) + y * sin(t * angle) for x, y in zip(u, v)]
        arc.append([degrees(atan2(z, hypot(x, y))), degrees(atan2(y, x))])
    return arc + [b]


def build_tracks(days, cities):
    # A GPS point credits only its closest city. Keep WGS-84, split recording gaps.
    anchors = [point(c) for c in cities]
    stays = [set() for _ in cities]
    tracks = []
    segment = []
    for day in sorted(days, key=lambda d: d["date"]):
        for i, p in enumerate(day["points"]):
            if len(p) != 2 or not (-90 <= p[0] <= 90 and -180 <= p[1] <= 180):
                raise ValueError(f"轨迹坐标无效 {day['date']}")
            if anchors:
                meters, nearest = min((distance(p, c), n) for n, c in enumerate(anchors))
                if meters <= 40000:
                    stays[nearest].add(day["date"])
            if segment and distance(segment[-1], p) > (50000 if i else 700):
                if len(segment) > 1:
                    tracks.append(segment)
                segment = []
            segment.append(p)
    if len(segment) > 1:
        tracks.append(segment)
    for city, dates in zip(cities, stays):
        city["days"] = max(1, len(dates))
    return tracks


def compile_journal():
    files = set()
    trips = [article(f, files) for f in ROOT.glob("trip*.md") if re.fullmatch(r"trip\d+", f.stem)]
    trips.sort(key=lambda t: (t["date"], t["id"]), reverse=True)
    ids = {t["id"] for t in trips}
    if not trips or len(ids) != len(trips):
        raise ValueError("手帖编号重复或没有手帖")

    def read(path, key):
        return json.loads((ROOT / path).read_text(encoding="utf-8"))[key]

    cities = read("visited-cities.json", "cities")
    routes = read("journeys.json", "journeys")
    transit = {}
    for city in cities:
        city["labelBelow"] = city.pop("label", None) == "below"
    for i, route in enumerate(routes):
        if route["mode"] not in {"flight", "train", "bus"}:
            raise ValueError(f"交通方式无效 {route['mode']}")
        route.update(id=i, points=path_for(route))
        for place in [route["from"], route["to"]]:
            if all(distance(point(place), point(c)) >= 40000 for c in cities):
                transit[place["name"]] = place
    for entry in cities + routes:
        if entry.get("trip") is not None and entry["trip"] not in ids:
            raise ValueError(f"地图引用了不存在的手帖 {entry['trip']}")
    tracks = build_tracks(read("materials/tracks/tracks_all.json", "days"), cities)
    return dict(trips=trips, cities=cities, routes=routes, transit=list(transit.values()), tracks=tracks), files


def media_key(path):
    digest = hashlib.sha256()
    with (ROOT / path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest() + Path(path).suffix.lower()


def write_catalog(out, journal, files):
    keys = {path: media_key(path) for path in files}
    for trip in journal["trips"]:
        trip["cover"] = keys[trip["cover"]]
        for photo in trip["photos"]:
            photo["path"] = keys[photo["path"]]
        for block in trip["blocks"]:
            if block["kind"] == "video":
                block["path"] = keys[block["path"]]
                block["poster"] = keys[block["poster"]]
    out.mkdir(parents=True, exist_ok=True)
    # An incremental Xcode build can still contain the previous bundle's media.
    if (out / "catalog.json").is_file() and (out / "images").is_dir():
        previous = json.loads((out / "catalog.json").read_text(encoding="utf-8"))
        for trip in previous.get("trips", []):
            old = [trip["cover"], *(photo["path"] for photo in trip["photos"])]
            for block in trip["blocks"]:
                if block["kind"] == "video":
                    old.extend([block["poster"], block["path"]])
            for item in old:
                path = out / item
                if item.startswith("images/") and (out / "images") in path.resolve().parents:
                    path.unlink(missing_ok=True)
    (out / "catalog.json").write_text(json.dumps(journal, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, help="Xcode 资源输出目录 Journal")
    args = parser.parse_args()
    journal, files = compile_journal()
    if args.output:
        out = args.output.resolve()
        if out.name != "Journal" or out in ROOT.parents:
            parser.error("输出目录必须命名为 Journal")
        write_catalog(out, journal, files)
    print(f"{len(journal['trips'])} 篇手帖，{len(files)} 个媒体文件，{len(journal['routes'])} 段行程，{len(journal['tracks'])} 段轨迹")


if __name__ == "__main__":
    main()
