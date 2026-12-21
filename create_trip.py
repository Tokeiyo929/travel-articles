#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
山河手帖 · 游记生成工具

用法:
    python create_trip.py trip1.md    # 从 Markdown 生成/更新手帖页面与配置
    python create_trip.py --list      # 查看现有手帖
    python create_trip.py --rebuild   # 重建全部手帖页面

Markdown 需要 front-matter:
---
title: 标题
date: 2024-05-16
location: 越南 · 河内
cover: images/hanoi/IMG_1100.jpg
spots: 景点1, 景点2
excerpt: 摘要（留空则自动截取正文首段）
---
"""
import json
import os
import re
from pathlib import Path
import sys
from html import escape

TRIP_FILE_PATTERN = re.compile(r"^trip(\d+)\.md$", re.IGNORECASE)
TRIPS_CONFIG = "trips-config.json"

# GitHub Pages project site 根（线上 200 实锤，仓库无 CNAME 自定义域）：
# og:image / og:url / canonical 是社交卡片爬虫消费的字段，相对路径等于没有
SITE_BASE = "https://tokeiyo929.github.io/travel-articles"

TEMPLATES = Path(__file__).resolve().parent / "templates"
HTML_TEMPLATE = (TEMPLATES / "trip.html").read_text(encoding="utf-8")
INDEX_TEMPLATE = (TEMPLATES / "index.html").read_text(encoding="utf-8")


def configure_stdio():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")


def trip_number(path):
    m = TRIP_FILE_PATTERN.match(os.path.basename(path))
    return int(m.group(1)) if m else None


def parse_front_matter(text):
    m = re.match(r"^\uFEFF?---\s*\n([\s\S]*?)\n---\s*\n", text)
    meta, body = {}, text
    if m:
        meta, body = {}, text[m.end():]
        for line in m.group(1).splitlines():
            if ":" not in line:
                continue
            key, _, value = line.partition(":")
            meta[key.strip().lower()] = value.strip()
    return meta, body


def load_json(path, default):
    if not os.path.exists(path):
        return default
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def save_json(path, data):
    # newline="\n"：Windows 文本模式默认把 \n 翻译成 os.linesep，产出行尾假 diff
    # （CI --rebuild 回推 LF，本机一跑变 CRLF，119 行全换翻烧饼）；与下方 html
    # 写入同款
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def write_sitemap(config):
    """sitemap.xml 爬虫发现面（r32）：loc 集合 = 站根 + 全部 trip 页，lastmod 取
    front-matter date（首页取全站最新一篇——站更新以最新内容为准）。每次 build
    后重生成（config 已同步），CI --rebuild 回推路径包含它。"""
    trips = sorted(config.get("trips", []), key=lambda t: t.get("id", 0))
    dates = [t.get("date", "") for t in trips if t.get("date")]
    lastmod = f"\n    <lastmod>{escape(max(dates))}</lastmod>" if dates else ""
    rows = [f"  <url>\n    <loc>{SITE_BASE}/</loc>{lastmod}\n  </url>"]
    rows += [
        f"  <url>\n    <loc>{SITE_BASE}/{escape(t['link'])}</loc>\n"
        + (f"    <lastmod>{escape(t['date'])}</lastmod>\n" if t.get("date") else "")
        + "  </url>"
        for t in trips
    ]
    body = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(rows) + "\n</urlset>\n"
    )
    with open("sitemap.xml", "w", encoding="utf-8", newline="\n") as f:
        f.write(body)


def first_paragraph(body):
    for block in re.split(r"\n\s*\n", body):
        clean = re.sub(r"!\[[^\]]*\]\([^)]*\)|#.*|\*.*|\n", " ", block).strip()
        if clean:
            return clean
    return ""


def build_trip(md_path):
    with open(md_path, "r", encoding="utf-8") as f:
        text = f.read()
    meta, body = parse_front_matter(text)

    num = trip_number(md_path)
    if num is None:
        raise SystemExit(f"文件名需为 tripN.md: {md_path}")

    title = meta.get("title") or f"手帖 {num}"
    date = meta.get("date", "")
    location = meta.get("location", "未知")
    cover = meta.get("cover", "")
    spots = [s.strip() for s in meta.get("spots", "").split(",") if s.strip()]
    excerpt = meta.get("excerpt") or first_paragraph(body)[:120]

    html_path = f"trip{num}.html"
    # 社交卡片注入（r31）：description/canonical/og 五件套从 front-matter 数据源生成，
    # og:image 绝对化挂 cover（cover 为空则整行省略，其余 meta 照常）
    page_url = f"{SITE_BASE}/{html_path}"
    with open(html_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(HTML_TEMPLATE.format(
            title=escape(title), md=os.path.basename(md_path),
            location=escape(location), date=escape(date),
            description=escape(excerpt), page_url=page_url,
            og_image_line=og_image(cover)))

    return {"id": num, "title": title, "excerpt": excerpt, "date": date,
            "location": location, "cover": cover, "spots": spots, "link": html_path}


def og_image(cover):
    if not cover:
        return ""
    url = cover if cover.startswith("https://") else f"{SITE_BASE}/{cover.lstrip('/')}"
    return f'    <meta property="og:image" content="{escape(url)}">\n'


def render_card(trip, first):
    cover = ""
    location = escape(trip["location"])
    title = escape(trip["title"])
    if trip["cover"]:
        loading = 'fetchpriority="high"' if first else 'loading="lazy"'
        cover = (f'<div class="trip-cover"><img src="{escape(trip["cover"])}" alt="" {loading}>'
                 f'<span class="stamp">{location}</span></div>')
    spots = "".join(f"<span>{escape(spot)}</span>" for spot in trip["spots"])
    return f"""            <article class="trip-card">
                {cover}
                <div class="trip-body">
                    <h2><a href="trip{int(trip['id'])}.html">{title}</a></h2>
                    <div class="trip-meta">{location} · {escape(trip['date'])}</div>
                    <p class="trip-excerpt">{escape(trip['excerpt'])}</p>
                    <div class="spot-tags">{spots}</div>
                    <span class="read-more" aria-hidden="true">展开手帖 →</span>
                </div>
            </article>"""


def write_index(trips):
    ordered = sorted(trips, key=lambda t: t["date"], reverse=True)
    places = {t["location"].split("·")[0].strip() for t in ordered}
    cards = "\n".join(render_card(t, i == 0) for i, t in enumerate(ordered))
    html = INDEX_TEMPLATE.format(
        og_image_line=og_image(ordered[0]["cover"] if ordered else ""),
        count=len(ordered), places=len(places - {"", "未知"}),
        cards=cards or '            <p class="empty-tip">手帖还在路上……</p>')
    Path("index.html").write_text(html, encoding="utf-8", newline="\n")


def build_site(paths, rebuild=False):
    existing = [] if rebuild else load_json(TRIPS_CONFIG, {}).get("trips", [])
    entries = {t["id"]: t for t in existing}
    for md in paths:
        entry = build_trip(md)
        entries[entry["id"]] = entry
        print(f"[OK] {entry['link']} {entry['title']}")
    trips = [entries[k] for k in sorted(entries)]
    config = {"trips": trips}
    save_json(TRIPS_CONFIG, config)
    write_sitemap(config)
    write_index(trips)


def list_trips():
    config = load_json(TRIPS_CONFIG, {"trips": []})
    trips = config.get("trips", [])
    if not trips:
        print("还没有手帖。用 python create_trip.py trip1.md 创建第一篇。")
        return
    for t in sorted(trips, key=lambda x: x.get("id", 0)):
        print(f"  trip{t['id']}.md | {t.get('date')} | {t.get('location')} | {t.get('title')}")


def main():
    configure_stdio()
    args = [a for a in sys.argv[1:] if not a.startswith("-")]

    if "--list" in sys.argv:
        list_trips()
        return
    if "--rebuild" in sys.argv:
        mds = sorted(f for f in os.listdir(".") if trip_number(f))
        build_site(mds, rebuild=True)
        return
    if not args:
        print(__doc__)
        return
    build_site(args)


if __name__ == "__main__":
    main()
