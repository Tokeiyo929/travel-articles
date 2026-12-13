// Map page gate (native <map> component build). Pure Node, zero deps.
// S0 module load: map-data.js requires cleanly in Node (no top-level wx)
// S1 data contract: articles.js visited = real lat/lng; journeys from/to lat/lng;
//    old plane-projection x/y/side and data/map-geo.js retired
// S2 map-data pure functions: markers / routes / fitView (fixture + production)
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
ok("S0 map-data exports fitView", typeof MD.fitView === "function");
ok(
  "S0 MODE_COLOR contract",
  MD.MODE_COLOR && MD.MODE_COLOR.flight === "#a4452c" && MD.MODE_COLOR.train === "#5b6470"
);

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
ok("S2 route points order", FR[0] && FR[0].points[0].latitude === 35 && FR[0].points[1].longitude === -30);
ok("S2 route colors by mode", FR[0] && FR[0].color === "#a4452c" && FR[1] && FR[1].color === "#5b6470" && FR[2] && FR[2].color === "#a4452c");
ok("S2 route width/arrow", FR.length === 3 && FR.every((r) => r.width === 2 && r.arrowLine === true));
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
  "S3 js assembles markers/routes/includePoints",
  js.includes("buildMarkers(visited)") && js.includes("buildRoutes(") && js.includes("includePoints")
);
ok(
  "S3 js markertap -> trip navigate",
  js.includes("onMarkerTap") && js.includes("markerId") && js.includes("/pages/trip/trip?id=")
);
ok("S3 js map context", js.includes('createMapContext("map")'));
ok("S3 js no canvas engine", !/map-logic|map-draw|map-gesture|map-frame|createGesture|drawFrame|renderMap/.test(js));
ok("S3 wxml native map", wxml.includes("<map") && wxml.includes('id="map"'));
ok(
  "S3 wxml map attrs",
  wxml.includes("markers=") &&
    wxml.includes("polyline=") &&
    wxml.includes("include-points=") &&
    wxml.includes("bindmarkertap")
);
ok("S3 wxml no canvas/catch", !wxml.includes("<canvas") && !/catch:touch/.test(wxml));
ok("S3 wxss map fullscreen", /\.map\s*\{[^}]*position:\s*absolute/.test(wxss.replace(/\r?\n/g, " ")));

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
