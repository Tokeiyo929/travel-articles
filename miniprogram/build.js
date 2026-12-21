"use strict";

const fs = require("fs");
const path = require("path");
const { wgs2gcj } = require("./wgs2gcj.js");

const ROOT = path.resolve(__dirname, "..");
const SITE_BASE = "https://tokeiyo929.github.io/travel-articles/";
const OUT_DIR = path.join(__dirname, "data");

const abs = (p) => (p.startsWith("http") ? p : SITE_BASE + p.replace(/^\//, ""));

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
      blocks.push({ t: "p", x: line });
    }
  }
  return blocks;
}

function buildTrip(trip) {
  const text = fs.readFileSync(path.join(ROOT, "trip" + trip.id + ".md"), "utf8");
  const body = text.replace(/^\uFEFF?---\s*\n[\s\S]*?\n---\s*(?:\n|$)/, "");
  return { ...trip, blocks: parseBlocks(body) };
}

function writeData(name, value) {
  const file = path.join(OUT_DIR, name);
  // 跳过内容相同的产物，避免触发开发者工具重新编译。
  const source = `// 由 build.js 生成，勿手改\nmodule.exports = ${JSON.stringify(value)};\n`;
  if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== source) {
    fs.writeFileSync(file, source);
  }
  console.log(`[OK] data/${name}`);
}

function buildVisited(dayList) {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "visited-cities.json"), "utf8"));
  const cities = raw.cities.map((c) => {
    if (typeof c.lat !== "number" || typeof c.lng !== "number") throw new Error(`城市缺坐标: ${c.name}`);
    return {
      name: c.name,
      country: c.country || "",
      trip: c.trip || null,
      lat: c.lat,
      lng: c.lng,
      label: c.label || null
    };
  });
  // 每个点只计入 40 公里内最近的城市，同一城市按日期去重。
  const LIMIT_M = 40 * 1000;
  const anchors = cities.map((c) => [c.lat, c.lng]);
  const credited = cities.map(() => new Set());
  for (const d of dayList) {
    for (const p of d.points) {
      let best = -1, bestD = Infinity;
      for (let i = 0; i < anchors.length; i++) {
        const dd = distM(p, anchors[i]);
        if (dd < bestD) { bestD = dd; best = i; }
      }
      if (best >= 0 && bestD <= LIMIT_M) credited[best].add(d.date);
    }
  }
  cities.forEach((c, i) => { c.days = Math.max(1, credited[i].size); });
  console.log(
    `[OK] visited: ${cities.length} 城市 / ${new Set(cities.map((c) => c.country)).size} 国家 / ` +
      `停留 ${cities.map((c) => `${c.name}${c.days}天`).join(" ")}`
  );
  return cities;
}

function buildJourneys() {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "journeys.json"), "utf8"));
  const journeys = (raw.journeys || []).map((j) => ({
    mode: j.mode === "train" || j.mode === "bus" ? j.mode : "flight",
    date: j.date || "",
    from: j.from,
    to: j.to,
    no: j.no || "",
    trip: j.trip || null
  }));
  journeys.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  console.log(`[OK] journeys: ${journeys.length} 段（${journeys.filter((j) => j.mode === "flight").length} 飞 / ${journeys.filter((j) => j.mode === "train").length} 车 / ${journeys.filter((j) => j.mode === "bus").length} 巴士）`);
  return { journeys };
}

// 合并相邻的同城轨迹，切开跨城跳变，再按米抽稀。
const MERGE_M = 700;

const JUMP_M = 50000;

function distM(a, b) {
  const kx = 111320 * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
  const dx = (b[1] - a[1]) * kx;
  const dy = (b[0] - a[0]) * 110540;
  return Math.sqrt(dx * dx + dy * dy);
}

function splitByJump(points) {
  const segs = [[]];
  for (let i = 0; i < points.length; i++) {
    if (i > 0 && distM(points[i - 1], points[i]) > JUMP_M) segs.push([]);
    segs[segs.length - 1].push(points[i]);
  }
  return segs.filter((s) => s.length >= 2);
}

const SMOOTH_EPS = 600; // 米（distM 同量纲；实测 25366→9845 点）

function dpSimplify(points, eps) {
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    if (e - s < 2) continue;
    const a = points[s];
    const b = points[e];
    const vx = b[1] - a[1];
    const vy = b[0] - a[0];
    const len2 = vx * vx + vy * vy;
    let maxD = -1;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const p = points[i];
      let d;
      if (len2 === 0) {
        d = distM(a, p);
      } else {
        const t = Math.max(0, Math.min(1, ((p[1] - a[1]) * vx + (p[0] - a[0]) * vy) / len2));
        d = distM([a[0] + vy * t, a[1] + vx * t], p);
      }
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > eps) {
      keep[idx] = true;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function readDays() {
  const src = path.join(ROOT, "materials", "tracks", "tracks_all.json");
  if (!fs.existsSync(src)) {
    throw new Error("materials/tracks/tracks_all.json 缺失：先跑 pull_trackpoints_all.py");
  }
  const doc = JSON.parse(fs.readFileSync(src, "utf8"));
  return (doc.days || []).filter((d) => Array.isArray(d.points) && d.points.length >= 2);
}

function buildTracks(days) {
  // 将国内轨迹转换为腾讯地图的 GCJ-02 坐标，国外坐标保持原值。
  const gcjDays = days.map((d) => ({
    date: d.date,
    points: d.points.map((p) => {
      const g = wgs2gcj(p[0], p[1]);
      return [+g[0].toFixed(4), +g[1].toFixed(4)];
    })
  }));
  const merged = [];
  for (const d of gcjDays) {
    const prev = merged[merged.length - 1];
    if (prev && distM(prev.points[prev.points.length - 1], d.points[0]) <= MERGE_M) {
      for (const point of d.points) prev.points.push(point);
    } else {
      merged.push({ date: d.date, points: d.points });
    }
  }
  const tracks = [];
  for (const t of merged) {
    for (const seg of splitByJump(t.points)) {
      tracks.push({ date: t.date, points: dpSimplify(seg, SMOOTH_EPS) });
    }
  }
  console.log(
    `[OK] tracks: ${tracks.length} 段（${days.length} 天合并+断档切段+走廊抽稀）/ ` +
      `${tracks.reduce((s, t) => s + t.points.length, 0)} 点（GCJ02 贴街走廊）`
  );
  return { tracks };
}

function buildData() {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, "trips-config.json"), "utf8"));
  const articles = {};
  const trips = config.trips.map(({ link, ...entry }) => {
    const trip = { ...entry, cover: entry.cover ? abs(entry.cover) : "" };
    articles[trip.id] = buildTrip(trip);
    return { id: trip.id, title: trip.title, cover: trip.cover };
  });
  const days = readDays();
  return {
    "articles.js": { trips, articles },
    "atlas.js": { visited: buildVisited(days), ...buildJourneys(), ...buildTracks(days) }
  };
}

if (require.main === module) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const [name, data] of Object.entries(buildData())) writeData(name, data);
}

module.exports = { buildData, parseBlocks, distM, dpSimplify, splitByJump, buildTracks };
