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
  // 紧凑序列化：生成文件勿手改，且 tracks 全量 2.5 万点 pretty-print 每坐标一行，
  // 包体直接翻倍（1.67MB→0.85MB）
  fs.writeFileSync(file, `// 由 build.js 生成，勿手改\nmodule.exports = ${JSON.stringify(value)};\n`);
  console.log(`[OK] data/${name}`);
}

// ---------- 旅程地图（原生 map 组件：标记/航线用真实经纬度） ----------

// 城市直发真实 lat/lng（原生地图消费 WGS84 城市级坐标，不投影不量化）；
// 旧等距圆柱平面投影 x/y/side 随 Canvas 矢量地图一并退役
function buildVisited() {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "visited-cities.json"), "utf8"));
  const cities = raw.cities.map((c) => {
    if (typeof c.lat !== "number" || typeof c.lng !== "number") throw new Error(`城市缺坐标: ${c.name}`);
    return {
      name: c.name,
      country: c.country || "",
      trip: c.trip || null,
      lat: c.lat,
      lng: c.lng
    };
  });
  console.log(`[OK] visited: ${cities.length} 城市 / ${new Set(cities.map((c) => c.country)).size} 国家`);
  return cities;
}

// ---------- 行程（航班/车次） ----------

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

// ---------- 足迹轨迹（Neon track_points 全量，Python 侧抽稀好的地图专用产物） ----------

// materials/tracks/tracks_all.json ← pull_trackpoints_all.py 全量拉 Neon track_points：
// 读侧精度过滤 + 同秒同位去重 + 径向去抖（40m 锚点合并 stationary 抖动）+ DP 抽稀
// （0.0005°≈55m），只留 {date, points}，points 为扁平 [lat,lng] 对（4 位小数）。
// 全时序足迹不按城市归属——city/trip 字段退役（19 天六城版的时代约束不再成立）。
// 888 天一天一条 polyline 太重，相邻两天端点近于 MERGE_M（同地衔接，如连住家/
// 同城连日）合并成一条；端点远离（换城/跨海）不合并，避免画出跨城假线
const MERGE_M = 150;

// 平面近似距离（米）：150m 量级够用，无需完整 haversine；输入为扁平 [lat,lng] 对
function distM(a, b) {
  const kx = 111320 * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
  const dx = (b[1] - a[1]) * kx;
  const dy = (b[0] - a[0]) * 110540;
  return Math.sqrt(dx * dx + dy * dy);
}

function buildTracks() {
  const src = path.join(ROOT, "materials", "tracks", "tracks_all.json");
  if (!fs.existsSync(src)) {
    throw new Error("materials/tracks/tracks_all.json 缺失：先跑 pull_trackpoints_all.py");
  }
  const doc = JSON.parse(fs.readFileSync(src, "utf8"));
  const days = (doc.days || []).filter((d) => Array.isArray(d.points) && d.points.length >= 2);
  const tracks = [];
  for (const d of days) {
    const prev = tracks[tracks.length - 1];
    if (prev && distM(prev.points[prev.points.length - 1], d.points[0]) <= MERGE_M) {
      prev.points = prev.points.concat(d.points);
    } else {
      tracks.push({ date: d.date, points: d.points });
    }
  }
  console.log(`[OK] tracks: ${tracks.length} 段（${days.length} 天合并）/ ${tracks.reduce((s, t) => s + t.points.length, 0)} 点（Neon 全量抽稀）`);
  return tracks;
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
  const visited = buildVisited();
  writeData("articles.js", {
    trips,
    articles,
    visited,
    ...buildJourneys(),
    tracks: buildTracks()
  });
}

main();
