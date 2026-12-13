// Map page gate (native <map> component build). Pure Node, zero deps.
// S0 module load: map-data.js requires cleanly in Node (no top-level wx)
// S1 data contract: articles.js visited = real lat/lng; journeys from/to lat/lng;
//    tracks = DP-simplified GPS trackpoints; old x/y/side and data/map-geo.js retired
// S2 map-data pure functions: markers / gcArc routes / track lines / polylines / fitView
// S3 page wiring static assertions (wxml map attrs / js glue / wxss fullscreen)
// S4 dead-code retirement: canvas engine modules gone, zero residual references
"use strict";
import { createRequire } from "module";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const MP = path.join(ROOT, "miniprogram");
const IDX = path.join(MP, "pages", "index");

const require = createRequire(import.meta.url);
let MD;
try {
  MD = require(path.join(IDX, "map-data.js"));
} catch (e) {
  MD = {};
}

let pass = 0;
let fail = 0;
const fails = [];
function ok(name, cond, detail) {
  if (cond) {
    pass++;
  } else {
    fail++;
    fails.push(`${name}${detail ? " | " + detail : ""}`);
  }
}
const isNum = (v) => typeof v === "number" && isFinite(v);

// ---- S0 module load ----
ok("S0 map-data exports buildMarkers", typeof MD.buildMarkers === "function");
ok("S0 map-data exports buildRoutes", typeof MD.buildRoutes === "function");
ok("S0 map-data exports gcArc", typeof MD.gcArc === "function");
ok("S0 map-data exports buildTrackLines", typeof MD.buildTrackLines === "function");
ok("S0 map-data exports buildPolylines", typeof MD.buildPolylines === "function");
ok("S0 map-data exports fitView", typeof MD.fitView === "function");
ok(
  "S0 MODE_COLOR contract",
  MD.MODE_COLOR && MD.MODE_COLOR.flight === "#a4452c" && MD.MODE_COLOR.train === "#5b6470"
);
ok("S0 TRACK_COLOR contract", typeof MD.TRACK_COLOR === "string" && /^#[0-9a-f]{6}$/i.test(MD.TRACK_COLOR));
ok(
  "S0 TRACK_STYLE contract (texture layer)",
  MD.TRACK_STYLE && MD.TRACK_STYLE.width === 1 && MD.TRACK_STYLE.alpha === 0.45 && MD.TRACK_STYLE.dottedLine === true
);
ok("S0 TRACK_SCALE contract", MD.TRACK_SCALE === 8);
ok("S0 map-data exports shouldShowTracks", typeof MD.shouldShowTracks === "function");

// ---- S1 data contract ----
const DB = require(path.join(MP, "data", "articles.js"));
const visited = DB.visited || [];
ok("S1 visited >= 7 cities", visited.length >= 7, String(visited.length));
let vOK = true;
let vNoXY = true;
for (const c of visited) {
  if (!c.name || !isNum(c.lat) || !isNum(c.lng)) vOK = false;
  if (c.lat < -90 || c.lat > 90 || c.lng < -180 || c.lng > 180) vOK = false;
  if ("x" in c || "y" in c || "side" in c) vNoXY = false;
}
ok("S1 visited real lat/lng", vOK);
ok("S1 visited no plane x/y/side", vNoXY);
const journeys = DB.journeys || [];
ok("S1 journeys >= 20 legs", journeys.length >= 20, String(journeys.length));
let jOK = true;
for (const j of journeys) {
  if (!j.from || !j.to) {
    jOK = false;
    break;
  }
  if (!isNum(j.from.lat) || !isNum(j.from.lng) || !isNum(j.to.lat) || !isNum(j.to.lng)) jOK = false;
  if (j.mode !== "flight" && j.mode !== "train") jOK = false;
}
ok("S1 journeys from/to lat/lng + mode", jOK);
ok("S1 modeLabel keys", !!DB.modeLabel && !!DB.modeLabel.flight && !!DB.modeLabel.train);

// tracks: Neon track_points 全量（pull_trackpoints_all.py 120m 径向去抖 + DP167m 抽稀，
// 相邻同地衔接日在 build 侧合并），{date, points} 纯轨迹、points 扁平 [lat,lng] 对——
// 全时序足迹不按城市归属，city/trip 字段退役
const TRACK_SEGS_MIN = 500;
const TRACK_BUDGET = 30000;
const tracks = DB.tracks || [];
ok("S1 tracks >= segments floor", tracks.length >= TRACK_SEGS_MIN, String(tracks.length));
let tOK = true;
let tTotal = 0;
for (const t of tracks) {
  if (typeof t.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) tOK = false;
  if ("city" in t || "trip" in t) tOK = false;
  if (!Array.isArray(t.points) || t.points.length < 2) tOK = false;
  for (const p of t.points || []) {
    if (!Array.isArray(p) || !isNum(p[0]) || !isNum(p[1])) tOK = false;
    if (Array.isArray(p) && (p[0] < -90 || p[0] > 90 || p[1] < -180 || p[1] > 180)) tOK = false;
  }
  tTotal += (t.points || []).length;
}
ok("S1 tracks date/points, no city/trip", tracks.length > 0 && tOK);
ok("S1 tracks point budget", tTotal <= TRACK_BUDGET && tTotal > 0, `${tTotal} vs ${TRACK_BUDGET}`);

// production wiring through map-data
const prodMarkers = MD.buildMarkers ? MD.buildMarkers(visited) : [];
ok("S1 markers length == visited", prodMarkers.length === visited.length);
ok(
  "S1 marker ids aligned with visited",
  prodMarkers.length > 0 && prodMarkers.every((m, i) => m.id === i && m.latitude === visited[i].lat)
);
const prodRoutes = MD.buildRoutes ? MD.buildRoutes(journeys) : [];
ok("S1 routes length == journeys", prodRoutes.length === journeys.length);

// ---- S2 fixture unit tests ----
const FIX = [
  { name: "A", country: "CA", trip: 1, lat: 35, lng: 100 },
  { name: "B", country: "JP", trip: null, lat: 20, lng: -30 }
];
const FM = MD.buildMarkers ? MD.buildMarkers(FIX) : [];
ok("S2 markers passthrough + id", FM.length === 2 && FM[0].id === 0 && FM[1].id === 1);
ok("S2 marker coords", FM[0] && FM[0].latitude === 35 && FM[1].longitude === -30);
ok(
  "S2 callout ALWAYS + content",
  FM[0] && FM[0].callout && FM[0].callout.display === "ALWAYS" && FM[0].callout.content === "A"
);
const FJ = [
  { mode: "flight", from: { lat: 35, lng: 100 }, to: { lat: 20, lng: -30 } },
  { mode: "train", from: { lat: 1, lng: 2 }, to: { lat: 3, lng: 4 } },
  { mode: "ferry", from: { lat: 0, lng: 0 }, to: { lat: 1, lng: 1 } }
];
const FR = MD.buildRoutes ? MD.buildRoutes(FJ) : [];
ok(
  "S2 route arc endpoints exact",
  FR[0] && Math.abs(FR[0].points[0].latitude - 35) < 1e-9 && Math.abs(FR[0].points[0].longitude - 100) < 1e-9 &&
    Math.abs(FR[0].points[FR[0].points.length - 1].latitude - 20) < 1e-9 &&
    Math.abs(FR[0].points[FR[0].points.length - 1].longitude + 30) < 1e-9
);
// 形态按语义分：flight 大圆弧 49 采样、ferry（未知 mode 同 flight 弧）49 采样、
// train 贴地直连恰 2 点（京沪高铁画成弧线是形态错误）
ok("S2 route flight arc 49 samples", FR[0] && FR[0].points.length === 49);
ok("S2 route ferry (unknown mode) arc 49 samples", FR[2] && FR[2].points.length === 49);
ok(
  "S2 route train direct line 2 pts",
  FR[1] && FR[1].points.length === 2 &&
    Math.abs(FR[1].points[0].latitude - 1) < 1e-9 && Math.abs(FR[1].points[0].longitude - 2) < 1e-9 &&
    Math.abs(FR[1].points[1].latitude - 3) < 1e-9 && Math.abs(FR[1].points[1].longitude - 4) < 1e-9
);
// 北半球西向航班大圆弧向高纬（北）鼓出，高于起讫直线中点（航旅纵横同款弧形）
const ARC = MD.gcArc ? MD.gcArc(34.6937, 135.5023, 43.1155, 131.8855) : [];
const arcMid = ARC[Math.floor(ARC.length / 2)];
ok(
  "S2 gcArc bulges poleward",
  arcMid && arcMid.latitude > (34.6937 + 43.1155) / 2,
  arcMid ? String(arcMid.latitude) : "no arc"
);
ok(
  "S2 gcArc degenerate = 2 pts",
  MD.gcArc && MD.gcArc(1, 2, 1, 2).length === 2 && MD.gcArc(1, 2, 1, 2)[0].latitude === 1
);
ok("S2 route colors by mode", FR[0] && FR[0].color === "#a4452c" && FR[1] && FR[1].color === "#5b6470" && FR[2] && FR[2].color === "#a4452c");
ok("S2 route width/arrow", FR.length === 3 && FR.every((r) => r.width === 3 && r.arrowLine === true));
// 缩放档位：scale≥8 轨迹浮现，低于退场（undefined/非数值同样退场）
ok(
  "S2 shouldShowTracks bands",
  typeof MD.shouldShowTracks === "function" &&
    MD.shouldShowTracks(7) === false && MD.shouldShowTracks(8) === true && MD.shouldShowTracks(12) === true &&
    MD.shouldShowTracks(undefined) === false && MD.shouldShowTracks(NaN) === false
);
// 轨迹线：纹理层（细线半透明虚线）、扁平 [lat,lng] 对按下标转 {latitude,longitude}、不上箭头
const FT = [
  { date: "2024-01-01", points: [[1, 2], [3, 4]] }
];
const FTs = MD.buildTrackLines ? MD.buildTrackLines(FT) : [];
ok(
  "S2 trackLine style",
  FTs.length === 1 && FTs[0].dottedLine === true && FTs[0].arrowLine === false && FTs[0].width === 1 &&
    FTs[0].alpha === 0.45 && FTs[0].color === MD.TRACK_COLOR
);
ok(
  "S2 trackLine coords passthrough",
  FTs[0] && FTs[0].points[0].latitude === 1 && FTs[0].points[0].longitude === 2 && FTs[0].points[1].latitude === 3
);
// 装配序：轨迹垫底在前，航线弧在上
const FP = MD.buildPolylines ? MD.buildPolylines(FJ, FT) : [];
ok(
  "S2 polylines order tracks-under-routes",
  FP.length === 4 && FP[0].dottedLine === true && FP[0].arrowLine === false && FP[3].arrowLine === true
);
// 生产数据装配量数
const prodTracks = MD.buildTrackLines ? MD.buildTrackLines(tracks) : [];
ok("S1 trackLines length == tracks", prodTracks.length === tracks.length);
const prodPolylines = MD.buildPolylines ? MD.buildPolylines(journeys, tracks) : [];
ok("S1 polylines == tracks + journeys", prodPolylines.length === tracks.length + journeys.length);
const FIT = MD.fitView ? MD.fitView(FIX) : null;
ok(
  "S2 fitView center midpoint",
  FIT && Math.abs(FIT.center.latitude - 27.5) < 1e-9 && Math.abs(FIT.center.longitude - 35) < 1e-9
);
ok("S2 fitView includePoints", FIT && Array.isArray(FIT.includePoints) && FIT.includePoints.length === 2);

// ---- S3 page wiring ----
const js = fs.readFileSync(path.join(IDX, "index.js"), "utf8");
const wxml = fs.readFileSync(path.join(IDX, "index.wxml"), "utf8");
const wxss = fs.readFileSync(path.join(IDX, "index.wxss"), "utf8");
ok("S3 js requires map-data", js.includes('require("./map-data.js")'));
ok(
  "S3 js assembles markers/routes/tracks/includePoints",
  js.includes("buildMarkers(visited)") && js.includes("buildRoutes(") && js.includes("buildTrackLines(") &&
    js.includes("DB.tracks") && js.includes("includePoints")
);
ok(
  "S3 js markertap -> trip navigate",
  js.includes("onMarkerTap") && js.includes("markerId") && js.includes("/pages/trip/trip?id=")
);
ok("S3 js no canvas engine", !/map-logic|map-draw|map-gesture|map-frame|createGesture|drawFrame|renderMap/.test(js));
// 回到足迹退役：onHomeTap 零残留；createMapContext 仅限缩放档位 getScale（回到足迹的
// includePoints 复位调用不得回流）
ok("S3 js no home-btn glue", !js.includes("onHomeTap"));
ok(
  "S3 js regionchange wiring",
  js.includes("onRegionChange") && js.includes('e.type !== "end"') && js.includes("getScale") &&
    js.includes("shouldShowTracks") && js.includes("_trackOn") &&
    /wx\.createMapContext\("map", this\)/.test(js)
);
ok("S3 js first frame routes-only", js.includes("routes: this._routes"));
ok("S3 wxml native map", wxml.includes("<map") && wxml.includes('id="map"'));
ok(
  "S3 wxml map attrs",
  wxml.includes("markers=") &&
    wxml.includes("polyline=") &&
    wxml.includes("include-points=") &&
    wxml.includes("bindmarkertap") &&
    wxml.includes("bindregionchange")
);
ok("S3 wxml no canvas/catch", !wxml.includes("<canvas") && !/catch:touch/.test(wxml));
ok("S3 wxml no home-btn", !wxml.includes("home-btn"));
ok("S3 wxss map fullscreen", /\.map\s*\{[^}]*position:\s*absolute/.test(wxss.replace(/\r?\n/g, " ")));
// 渐变褶皱与 home-btn 退役：浮层只留文字，无洗白底、无按钮样式
ok("S3 wxss no fold/home-btn", !wxss.includes("linear-gradient") && !wxss.includes("home-btn"));

// ---- S4 retirement ----
for (const f of ["map-logic.js", "map-draw.js", "map-gesture.js", "map-frame.js"]) {
  ok("S4 retired " + f, !fs.existsSync(path.join(IDX, f)));
}
ok("S4 retired data/map-geo.js", !fs.existsSync(path.join(MP, "data", "map-geo.js")));
// residual reference scan across miniprogram sources
const RESIDUAL = /map-logic|map-draw|map-gesture|map-frame|map-geo|qCurve|pctX/;
const residual = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|wxml|wxss|json)$/.test(e.name)) {
      if (RESIDUAL.test(fs.readFileSync(p, "utf8"))) residual.push(path.relative(MP, p));
    }
  }
}
walk(MP);
ok("S4 zero residual engine references", residual.length === 0, residual.join(","));

// ---- summary ----
console.log(`gate: ${pass} pass / ${fail} fail`);
if (fails.length) {
  console.log("FAIL:");
  for (const f of fails) console.log("  - " + f);
  process.exitCode = 1;
}
