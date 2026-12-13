"use strict";

// 山河手帖小程序数据构建：tripN.md + trips-config.json → miniprogram/data/*.js
// 用法：node miniprogram/build.js
// 文章正文打进包内（纯文本，几十 KB），图片/视频走 GitHub Pages 线上地址。

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SITE_BASE = "https://tokeiyo929.github.io/travel-articles/";
const OUT_DIR = path.join(__dirname, "data");

const abs = (p) => (p.startsWith("http") ? p : SITE_BASE + p.replace(/^\//, ""));

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// 正文里唯一内联格式是 **粗体**，转成 rich-text 可渲染的 <strong>
function inlineHtml(text) {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

function parseFrontMatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  const meta = {};
  let body = text;
  if (m) {
    body = text.slice(m[0].length);
    for (const line of m[1].split(/\r?\n/)) {
      const i = line.indexOf(":");
      if (i < 0) continue;
      meta[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
  }
  return { meta, body };
}

// 视频块是流水线生成的单行合法 HTML，属性顺序固定
const VIDEO_RE = /^<figure><video[^>]*poster="([^"]+)"[^>]*src="([^"]+)"[^>]*><\/video><figcaption>([^<]*)<\/figcaption><\/figure>$/;
const IMG_RE = /^!\[([^\]]*)\]\(([^)]+)\)$/;
const LI_RE = /^- \*\*(.+?)\*\*[：:]\s*(.*)$/;

function parseBlocks(body) {
  const blocks = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m;
    if (line.startsWith("# ")) {
      blocks.push({ t: "h1", x: line.slice(2).trim() });
    } else if ((m = line.match(VIDEO_RE))) {
      blocks.push({ t: "video", poster: abs(m[1]), src: abs(m[2]), cap: m[3] });
    } else if ((m = line.match(IMG_RE))) {
      blocks.push({ t: "img", src: abs(m[2]), alt: m[1] });
    } else if ((m = line.match(LI_RE))) {
      blocks.push({ t: "li", lead: m[1], x: m[2] });
    } else if (line.startsWith("- ")) {
      blocks.push({ t: "li", lead: "", x: line.slice(2).trim() });
    } else {
      blocks.push({ t: "p", x: inlineHtml(line) });
    }
  }
  return blocks;
}

function buildTrip(num) {
  const mdPath = path.join(ROOT, `trip${num}.md`);
  const { meta, body } = parseFrontMatter(fs.readFileSync(mdPath, "utf8"));
  const blocks = parseBlocks(body);
  const data = {
    id: num,
    title: meta.title || `手帖 ${num}`,
    date: meta.date || "",
    location: meta.location || "",
    cover: abs(meta.cover || ""),
    spots: (meta.spots || "").split(",").map((s) => s.trim()).filter(Boolean),
    excerpt: meta.excerpt || "",
    blocks
  };
  const counts = {};
  for (const b of blocks) counts[b.t] = (counts[b.t] || 0) + 1;
  console.log(`trip${num}: ${counts.h1 || 0} h1, ${counts.p || 0} p, ${counts.img || 0} img, ${counts.video || 0} video, ${counts.li || 0} li`);
  return data;
}

function writeData(name, value) {
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, `// 由 build.js 生成，勿手改\nmodule.exports = ${JSON.stringify(value, null, 2)};\n`);
  console.log(`[OK] data/${name}`);
}

// ---------- 旅程地图 ----------

// 地图投影：等距圆柱，纬度裁到 83N ~ 60S（标准世界地图裁法，去南极）
const MAP_W = 1000;
const MAP_H = 500;
const LAT_TOP = 83;
const LAT_BOTTOM = -60;
const projX = (lng) => ((lng + 180) / 360) * MAP_W;
const projY = (lat) => ((LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM)) * MAP_H;
// 页面叠层用百分比（与 svg viewBox 同一投影）
const pctX = (lng) => +(((lng + 180) / 360) * 100).toFixed(2);
const pctY = (lat) => +(((LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM)) * 100).toFixed(2);

function loadGeoData() {
  const cache = path.join(ROOT, "world-countries.cache.json");
  if (!fs.existsSync(cache)) {
    throw new Error(`缺少地理数据缓存 ${cache}：先 npm pack world-atlas@2 解出 countries-110m.json 存到该路径`);
  }
  const data = JSON.parse(fs.readFileSync(cache, "utf8"));
  if (data.type !== "Topology") return data; // 已是 GeoJSON
  // TopoJSON → GeoJSON：arcs 增量还原，负索引表示反向
  const decoded = data.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map((p) => {
      x += p[0];
      y += p[1];
      return [x * data.transform.scale[0] + data.transform.translate[0],
        y * data.transform.scale[1] + data.transform.translate[1]];
    });
  });
  const ringCoords = (arcIdxList) => arcIdxList.flatMap((idx, i) => {
    const line = idx >= 0 ? decoded[idx] : decoded[~idx].slice().reverse();
    return i === 0 ? line : line.slice(1); // 接缝去重
  });
  const toGeom = (g) => {
    if (g.type === "Polygon") {
      return { type: "Polygon", coordinates: g.arcs.map(ringCoords) };
    }
    return { type: "MultiPolygon", coordinates: g.arcs.map((poly) => poly.map(ringCoords)) };
  };
  const geoms = data.objects.countries ? data.objects.countries.geometries : Object.values(data.objects)[0].geometries;
  return {
    type: "FeatureCollection",
    features: geoms.map((g) => ({ id: g.id, properties: g.properties, geometry: toGeom(g) }))
  };
}

function buildVisited() {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "visited-cities.json"), "utf8"));
  const cities = raw.cities.map((c) => {
    if (typeof c.lat !== "number" || typeof c.lng !== "number") throw new Error(`城市缺坐标: ${c.name}`);
    const x = pctX(c.lng);
    return {
      name: c.name,
      country: c.country || "",
      trip: c.trip || null,
      x,
      y: pctY(c.lat),
      side: x > 70 ? "left" : "right" // 靠右缘的城市标签放点左侧
    };
  });
  console.log(`[OK] visited: ${cities.length} 城市 / ${new Set(cities.map((c) => c.country)).size} 国家`);
  return cities;
}

// ---------- 行程（航班/车次） ----------

const MODE_COLOR = { flight: "#a4452c", train: "#5b6470" };
const MODE_LABEL = { flight: "航班", train: "车次" };

function buildJourneys() {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "journeys.json"), "utf8"));
  const journeys = (raw.journeys || []).map((j) => ({
    mode: j.mode === "train" ? "train" : "flight",
    date: j.date || "",
    from: j.from,
    to: j.to,
    no: j.no || "",
    trip: j.trip || null
  }));
  journeys.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  console.log(`[OK] journeys: ${journeys.length} 段（${journeys.filter((j) => j.mode === "flight").length} 飞 / ${journeys.filter((j) => j.mode === "train").length} 车）`);
  return { journeys, modeLabel: MODE_LABEL };
}

// ---------- Canvas 矢量地图数据 ----------

// 量化整数坐标：viewBox 1000×500 投影值 ×10（0.1 单位精度），绘制时 /10。
// Canvas 2D 逐帧重绘要的是数字数组而非 SVG path 文本；0.1 单位在 SCALE_MAX=48
// DPR3 时约 2.8px 顶格偏移，只落在 110m 源数据本就稀疏的顶点上，量化无可见损失
const q10 = (v) => Math.round(v * 10);

// 与 journeyPath 同公式：预投影的航线 Q 控制点（弓向北），运行时 quadraticCurveTo 直进
function qCurve(from, to) {
  const x1 = projX(from.lng);
  const y1 = projY(from.lat);
  const x2 = projX(to.lng);
  const y2 = projY(to.lat);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return null;
  let nx = -dy / dist;
  let ny = dx / dist;
  if (ny > 0) { nx = -nx; ny = -ny; } // 弓向北
  const bow = dist * 0.12;
  return [x1, y1, x1 + dx / 2 + nx * bow, y1 + dy / 2 + ny * bow, x2, y2];
}

// 地理数据 → data/map-geo.js：国家多边形（量化扁平坐标）+ 航线段。
// 环经线（±180）跳变处按穿线纬度裁断补边界点（见 ringToFlat）；南极不画同先例。
// 自定义紧凑序列化（writeData 的 pretty JSON 会把每个数字拆一行，体积×20）
function buildMapGeo() {
  const geo = loadGeoData();
  // 跨 ±180 不是简单断开：断开会让两岸各连一条横贯全图的直线（白令海峡两岸
  // 楚科奇→阿拉斯加、斐济群岛尤甚，真机呈现为巨大畸形块）。按相邻两点连线穿过
  // ±180 的纬度把环裁断，两侧段各自闭合到地图边缘—— Leaflet/maplibre 用的
  // world-atlas 预裁数据同思想，在构建期一次算好
  const ringToFlat = (ring) => {
    const segs = [];
    let cur = [];
    const push = (lng, lat) => cur.push(q10(projX(lng)), q10(projY(lat)));
    for (let i = 0; i < ring.length; i += 1) {
      const [lng, lat] = ring[i];
      if (cur.length && Math.abs(lng - ring[i - 1][0]) > 180) {
        const [plng, plat] = ring[i - 1];
        // 穿线比例：短路径上从 plng 侧顶到 ±180 的经度距离 / 两岸经度总距；
        // |plng|+|lng| 即两岸总距（对侧符号、|差|>180 时恒成立）
        const t = (180 - Math.abs(plng)) / (Math.abs(plng) + Math.abs(lng));
        const latAt = plat + (lat - plat) * t;
        push(plng > 0 ? 180 : -180, latAt); // 本段闭合到对岸的镜像边
        segs.push(cur);
        cur = [];
        push(lng > 0 ? 180 : -180, latAt); // 新段从本侧镜像边起步
      }
      push(lng, lat);
    }
    if (cur.length) segs.push(cur);
    return segs.filter((s) => s.length >= 6); // <3 点的碎段不画（SVG 版同滤）
  };
  const world = [];
  for (const f of geo.features) {
    if (f.id === "ATA" || (f.properties && f.properties.name === "Antarctica")) continue;
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    // flatMap：多段多环国家（俄罗斯 12 面/加拿大 30 面）与跨 ±180 断环的全部段
    // 打平成一国一个环数组——world[c][1] 即可直接遍历绘制（此前 map 留嵌套 + 序列化
    // 再错位，绘制侧只读 c[1]，29 个多段国家只剩第一碎环可见）
    const rings = polys.flat().flatMap(ringToFlat);
    if (rings.length) world.push([f.properties ? f.properties.name : f.id, rings]);
  }
  const routes = [];
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "journeys.json"), "utf8"));
  for (const j of raw.journeys || []) {
    const c = qCurve(j.from, j.to);
    if (c) routes.push([...c.map(q10), j.mode === "train" ? 1 : 0]);
  }
  console.log(`[OK] map-geo: ${world.length} 个国家面，${routes.length} 段航线`);
  return { world, routes };
}

// 紧凑写出：条目级 JSON.stringify——体积与可读性折中。world[c][1] 是完整环数组
// （[[x,y,...],[x,y,...]]，含多段多环国家），整体序列化不再逐环拆顶层元素
function writeMapGeo(value) {
  const file = path.join(OUT_DIR, "map-geo.js");
  const ser = (arr) => JSON.stringify(arr);
  const body = `// 由 build.js 生成，勿手改\n// 量化整数坐标（viewBox×10，绘制时 /10）；world: [国名, [环...] ]，环=[x,y,x,y,...]；routes: [x1,y1,cx,cy,x2,y2,mode]\nmodule.exports = {\n  world: [\n${value.world.map((c) => `    [${JSON.stringify(c[0])},${ser(c[1])}]`).join(",\n")}\n  ],\n  routes: [\n${value.routes.map(ser).join(",\n")}\n  ]\n};\n`;
  fs.writeFileSync(file, body);
  console.log(`[OK] data/map-geo.js（${(fs.statSync(file).size / 1024).toFixed(0)}KB）`);
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, "trips-config.json"), "utf8"));
  const trips = config.trips.map((t) => ({
    id: t.id,
    title: t.title,
    date: t.date,
    location: t.location,
    cover: abs(t.cover),
    spots: t.spots || [],
    excerpt: t.excerpt || ""
  }));
  const articles = {};
  for (const t of trips) articles[t.id] = buildTrip(t.id);
  // 单文件静态 require，页面端不碰动态路径
  writeData("articles.js", {
    trips,
    articles,
    visited: buildVisited(),
    ...buildJourneys()
  });
  // Canvas 地图引擎的矢量数据（国家面+航线），与 articles.js 同源同批生成
  writeMapGeo(buildMapGeo());
}

main();
