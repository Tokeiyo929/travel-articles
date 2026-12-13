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

// journeys.json → data/map-geo.js：只余航线段（矢量陆地退役——地形瓦片金字塔即
// 唯一底图，world 国家面数据不再生成）。自定义紧凑序列化（writeData 的 pretty
// JSON 会把每个数字拆一行，体积×20）
function buildMapGeo() {
  const routes = [];
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "journeys.json"), "utf8"));
  for (const j of raw.journeys || []) {
    const c = qCurve(j.from, j.to);
    if (c) routes.push([...c.map(q10), j.mode === "train" ? 1 : 0]);
  }
  console.log(`[OK] map-geo: ${routes.length} 段航线`);
  return { routes };
}

// 紧凑写出：条目级 JSON.stringify——体积与可读性折中。世界底图走线上地形瓦片
// （images/terrain/），map-geo 只承载航线
function writeMapGeo(value) {
  const file = path.join(OUT_DIR, "map-geo.js");
  const ser = (arr) => JSON.stringify(arr);
  const body = `// 由 build.js 生成，勿手改\n// 量化整数坐标（viewBox×10，绘制时 /10）；routes: [x1,y1,cx,cy,x2,y2,mode]（陆地底图=地形瓦片，world 已退役）\nmodule.exports = {\n  routes: [\n${value.routes.map(ser).join(",\n")}\n  ]\n};\n`;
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
  // Canvas 地图引擎的航线数据（陆地底图=线上地形瓦片），与 articles.js 同源同批生成
  writeMapGeo(buildMapGeo());
}

main();
