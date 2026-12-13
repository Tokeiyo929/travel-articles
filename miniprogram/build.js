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

// ---------- 足迹轨迹（trackpoints 全天 GPS 记录，抽稀上地图） ----------

// materials/<slug>/trackpoints_*.json → 地图轨迹；slug 与城市中文名对应，
// trip 按城市名对上 visited（新山无 trackpoints，自然缺席）
const TRACK_CITY = {
  hanoi: "河内",
  osaka: "大阪",
  phnompenh: "金边",
  singapore: "新加坡",
  tokyo: "东京",
  vladivostok: "符拉迪沃斯托克"
};

// Douglas-Peucker 抽稀：度平面近似，epsilon 0.0005°≈55m，去直线冗余保拐角，
// 城市步行轨迹在街道级缩放仍贴合街巷走向
function simplifyTrack(points, eps) {
  if (points.length <= 2) return points.slice();
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = points[a].lng, ay = points[a].lat;
    const dx = points[b].lng - ax, dy = points[b].lat - ay;
    const len2 = dx * dx + dy * dy;
    let maxD2 = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = points[i].lng - ax, py = points[i].lat - ay;
      const t = len2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
      const ex = px - t * dx, ey = py - t * dy;
      const d2 = ex * ex + ey * ey;
      if (d2 > maxD2) { maxD2 = d2; idx = i; }
    }
    if (idx >= 0 && maxD2 > eps * eps) {
      keep[idx] = true;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function buildTracks(visited) {
  const tripOf = new Map(visited.map((c) => [c.name, c.trip || null]));
  const dir = path.join(ROOT, "materials");
  const tracks = [];
  for (const slug of Object.keys(TRACK_CITY)) {
    const sub = path.join(dir, slug);
    if (!fs.existsSync(sub)) continue;
    const files = fs.readdirSync(sub).filter((n) => /^trackpoints_.*\.json$/.test(n)).sort();
    for (const f of files) {
      const d = JSON.parse(fs.readFileSync(path.join(sub, f), "utf8"));
      const raw = (d.raw || []).filter((p) => typeof p.lat === "number" && typeof p.lng === "number");
      if (raw.length < 2) continue;
      const pts = simplifyTrack(raw, 0.0005).map((p) => ({ lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) }));
      tracks.push({ city: TRACK_CITY[slug], date: d.date || "", trip: tripOf.get(TRACK_CITY[slug]) ?? null, points: pts });
    }
  }
  console.log(`[OK] tracks: ${tracks.length} 段 / ${tracks.reduce((s, t) => s + t.points.length, 0)} 点（DP 55m 抽稀）`);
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
    tracks: buildTracks(visited)
  });
}

main();
