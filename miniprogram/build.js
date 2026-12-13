"use strict";

// 山河手帖小程序数据构建：tripN.md + trips-config.json → miniprogram/data/*.js
// 用法：node miniprogram/build.js
// 文章正文打进包内（纯文本，几十 KB），图片/视频走 GitHub Pages 线上地址。

const fs = require("fs");
const path = require("path");
const { wgs2gcj } = require("./wgs2gcj.js");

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
      lng: c.lng,
      // 标签错位语义（"below"=标签放点下方，重叠城市对专用）原样透传，
      // map-data.js buildMarkers 按它分派 callout/label
      label: c.label || null
    };
  });
  // 城市停留天数（cairn "sized by the days you were there" 同款语义）：轨迹日按点
  // 就近落城记天（每点只记 40km 内最近一个城市——新加坡/新山 17.8km 双城同点若
  // 半径内都记会重复计天），城市天数 = 记到日子的集合大小（Set 按日期去重，同天
  // 多点只记一次）。40km 放行大阪经停（关西机场距市区 32km）"一夜"也算到访；
  // WGS84 直接粗算（城市级半径下 GCJ ~500m 偏移无意义，与 buildTracks 的 GCJ
  // 转换互不影响）。缺轨迹文件与 buildTracks 同款直接抛错（数据管道前置要求）
  const src = path.join(ROOT, "materials", "tracks", "tracks_all.json");
  if (!fs.existsSync(src)) {
    throw new Error("materials/tracks/tracks_all.json 缺失：先跑 pull_trackpoints_all.py");
  }
  const doc = JSON.parse(fs.readFileSync(src, "utf8"));
  const dayList = (doc.days || []).filter((d) => Array.isArray(d.points) && d.points.length >= 2);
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

// ---------- 行程（航班/车次） ----------

const MODE_LABEL = { flight: "航班", train: "车次", bus: "巴士" };

function buildJourneys() {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "journeys.json"), "utf8"));
  const journeys = (raw.journeys || []).map((j) => ({
    // 三值归一：bus 夜行巴士是陆路第三枚举（直连形态与 train 同侧），未知 mode 退
    // flight 弧（ferry 等先例）
    mode: j.mode === "train" || j.mode === "bus" ? j.mode : "flight",
    date: j.date || "",
    from: j.from,
    to: j.to,
    no: j.no || "",
    trip: j.trip || null
  }));
  journeys.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  console.log(`[OK] journeys: ${journeys.length} 段（${journeys.filter((j) => j.mode === "flight").length} 飞 / ${journeys.filter((j) => j.mode === "train").length} 车 / ${journeys.filter((j) => j.mode === "bus").length} 巴士）`);
  return { journeys, modeLabel: MODE_LABEL };
}

// ---------- 足迹轨迹（Neon track_points 全量，Python 侧抽稀好的地图专用产物） ----------

// materials/tracks/tracks_all.json ← pull_trackpoints_all.py 全量拉 Neon track_points：
// 读侧精度过滤 + 同秒同位去重 + 径向去抖（40m 锚点合并 stationary 抖动）+ DP 抽稀
// （0.0005°≈55m），只留 {date, points}，points 为扁平 [lat,lng] 对（4 位小数）。
// 全时序足迹不按城市归属——city/trip 字段退役（19 天六城版的时代约束不再成立）。
// 888 天一天一条 polyline 太重，相邻两天端点近于 MERGE_M（同地衔接，如连住家/
// 同城连日）合并成一条；端点远离（换城/跨海）不合并，避免画出跨城假线。
// 700m：同城隔日衔接（酒店→次日晨出发）也连上，段数大减且仍是城内走廊量级
const MERGE_M = 700;

// 段内相邻点距 >JUMP_M = GPS 断档跨城（火车/航班日，实测 287 处 >50km 跳变全是
// 城际移动）：切开后不再画出横跨地图的假直线——城际移动由航线弧/车次线事件层
// 表达，轨迹纹理层只表达连续低速的城内行走。50km 以下不切（DP 直路抽稀点距
// 有限，50km 级必为断档）
const JUMP_M = 50000;

// 平面近似距离（米）：150m 量级够用，无需完整 haversine；输入为扁平 [lat,lng] 对
function distM(a, b) {
  const kx = 111320 * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
  const dx = (b[1] - a[1]) * kx;
  const dy = (b[0] - a[0]) * 110540;
  return Math.sqrt(dx * dx + dy * dy);
}

// 相邻点距 >JUMP_M 处切段；切出的单点段（断档前的孤立端点）无 polyline 意义，丢弃
function splitByJump(points) {
  const segs = [[]];
  for (let i = 0; i < points.length; i++) {
    if (i > 0 && distM(points[i - 1], points[i]) > JUMP_M) segs.push([]);
    segs[segs.length - 1].push(points[i]);
  }
  return segs.filter((s) => s.length >= 2);
}

// 二段抽稀（走廊化）：55m 级纹理在概览视野仍是密集毛毯（虚线尘埃感）——地图层
// 再走一次 DP（600m 概览走廊量级），只保留走廊骨架与拐角，掉街道级抖动，成品是
// Strava/derive 热力图同款平滑走廊而非逐点轨迹。DP 只删点不移点，产出点
// ⊆ 输入点，门禁 GCJ lineage 对拍自动覆盖「简而不偏」；长直段（高铁直线）会产出
// >50km 真弦——真几何非断档，门禁按「同日源中间点全部距弦 ≤800m」验真放行
const SMOOTH_EPS = 600; // 米（distM 同量纲；实测 25366→9845 点）

// 辉光层已撤（2026-12-13 第 8 轮巡查定案）：GLOW_EPS=3000m 低频骨架在城市级视野
// 显形为大幅偏移的折角鬼路（自动化窗口低 alpha 漂白染成纯白，probe-glow-toggle
// 差分实帧滤 width===6 白带全消），且全国视野 135px 签名≈不可见——bloom 从未在
// 任何已验证帧成立，热力叠深语义由走廊 0xc0 自身承担。GLOW_EPS 与 glowTracks
// 发射随之退役，门禁 S0/S1/S3 撤除断言三面守死出口

// 迭代 Douglas-Peucker（栈式，输入扁平 [lat,lng] 对，输出为输入子集）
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
        // 度平面点到线段投影（截断到段内），再换算米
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

function buildTracks() {
  const src = path.join(ROOT, "materials", "tracks", "tracks_all.json");
  if (!fs.existsSync(src)) {
    throw new Error("materials/tracks/tracks_all.json 缺失：先跑 pull_trackpoints_all.py");
  }
  const doc = JSON.parse(fs.readFileSync(src, "utf8"));
  const days = (doc.days || []).filter((d) => Array.isArray(d.points) && d.points.length >= 2);
  // WGS84 → GCJ02：腾讯地图国内瓦片底图坐标系，不转换则国内轨迹整体悬空离街
  // （实测中位偏移 579m）；境外点在 wgs2gcj 内自动原样返回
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
      prev.points = prev.points.concat(d.points);
    } else {
      merged.push({ date: d.date, points: d.points });
    }
  }
  // 城际断档切段：一条合并段可能含多个城内行程（同天跨城火车日），跳变处切开；
  // 切好的段再二段抽稀成走廊（端点保留，产出点 ⊆ 输入）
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
    ...buildTracks(),
  });
}

main();
