import { ROOT, MP, IDX, fs, path, vm, require, DB, ok } from "./helpers.mjs";
import MD from "../../miniprogram/pages/index/map-data.js";
import WG from "../../miniprogram/wgs2gcj.js";
const isNum = Number.isFinite;
ok(
  "S0 MODE_COLOR contract",
  MD.MODE_COLOR && MD.MODE_COLOR.flight === "#a4452c" && MD.MODE_COLOR.train === "#5b6470" &&
    MD.MODE_COLOR.bus === "#5b6470"
);
ok(
  "S0 TRACK_COLOR contract (8-digit alpha corridor)",
  typeof MD.TRACK_COLOR === "string" && /^#[0-9a-f]{8}$/i.test(MD.TRACK_COLOR) &&
    Math.abs(parseInt(MD.TRACK_COLOR.slice(7), 16) / 255 - 0.75) < 0.02
);
ok(
  "S0 TRACK_STYLE contract (corridor texture layer)",
  MD.TRACK_STYLE && MD.TRACK_STYLE.width === 2 && MD.TRACK_STYLE.dottedLine === false &&
    !("alpha" in MD.TRACK_STYLE)
);
ok(
  "S0 ROUTE_STYLE contract (quiet overlay layer)",
  MD.ROUTE_STYLE && MD.ROUTE_STYLE.width === 2 && MD.ROUTE_STYLE.alpha === "c0"
);
ok(
  "S0 MARKER_STYLE contract (halo dot 24px)",
  MD.MARKER_STYLE && MD.MARKER_STYLE.iconPath === "/assets/marker-dot.png" &&
    MD.MARKER_STYLE.width === 24 && MD.MARKER_STYLE.height === 24 &&
    MD.MARKER_STYLE.anchor && MD.MARKER_STYLE.anchor.x === 0.5 && MD.MARKER_STYLE.anchor.y === 0.5
);
ok(
  "S0 CALLOUT_STYLE contract (cairn label)",
  MD.CALLOUT_STYLE && MD.CALLOUT_STYLE.bgColor === "#fffdf8ff" &&
    parseInt(MD.CALLOUT_STYLE.bgColor.slice(7), 16) === 0xff &&
    MD.CALLOUT_STYLE.borderWidth === 0 &&
    MD.CALLOUT_STYLE.borderRadius === 3 &&
    MD.CALLOUT_STYLE.padding === 3 &&
    MD.CALLOUT_STYLE.fontSize === 10 &&
    MD.CALLOUT_STYLE.display === "ALWAYS"
);
ok(
  "S0 LABEL_STYLE contract (below offset)",
  MD.LABEL_STYLE && MD.LABEL_STYLE.anchorX === 0 && MD.LABEL_STYLE.anchorY === 14 &&
    MD.LABEL_STYLE.bgColor === MD.CALLOUT_STYLE.bgColor &&
    MD.LABEL_STYLE.borderWidth === MD.CALLOUT_STYLE.borderWidth &&
    MD.LABEL_STYLE.borderRadius === MD.CALLOUT_STYLE.borderRadius &&
    MD.LABEL_STYLE.padding === MD.CALLOUT_STYLE.padding &&
    MD.LABEL_STYLE.fontSize === MD.CALLOUT_STYLE.fontSize &&
    MD.LABEL_STYLE.textAlign === MD.CALLOUT_STYLE.textAlign &&
    MD.LABEL_STYLE.color === MD.CALLOUT_STYLE.color
);
ok(
  "S0 labelText contract",
  typeof MD.labelText === "function" && MD.labelHalfWidth === undefined &&
    MD.labelText({ name: "河内", days: 4 }) === "河内" &&
    MD.labelText({ name: "B" }) === "B"
);
ok(
  "S0 sizeForDays tier contract",
  Array.isArray(MD.SIZE_TIERS) && MD.SIZE_TIERS.length === 3 &&
    typeof MD.sizeForDays === "function" &&
    MD.sizeForDays(1) === 24 && MD.sizeForDays(2) === 28 && MD.sizeForDays(3) === 28 &&
    MD.sizeForDays(4) === 32 && MD.sizeForDays(9) === 32 &&
    MD.sizeForDays(0) === 24 && MD.sizeForDays(undefined) === 24
);
{
  const p = path.join(MP, "assets", "marker-dot.png");
  const b = fs.existsSync(p) ? fs.readFileSync(p) : Buffer.alloc(0);
  ok(
    "S0 marker asset PNG magic",
    b.length > 100 && b.slice(0, 8).toString("hex") === "89504e470d0a1a0a" &&
      b.readUInt32BE(16) === 96 && b.readUInt32BE(20) === 96 && b[25] === 6,
    `${b.length}B`
  );
}
{
  const p = path.join(MP, "assets", "transit-dot.png");
  const b = fs.existsSync(p) ? fs.readFileSync(p) : Buffer.alloc(0);
  ok(
    "S0 transit asset PNG magic",
    b.length > 50 && b.slice(0, 8).toString("hex") === "89504e470d0a1a0a" &&
      b.readUInt32BE(16) === 48 && b.readUInt32BE(20) === 48 && b[25] === 6,
    `${b.length}B`
  );
}
ok(
  "S0 TRANSIT_STYLE contract",
  MD.TRANSIT_STYLE && MD.TRANSIT_STYLE.iconPath === "/assets/transit-dot.png" &&
    MD.TRANSIT_STYLE.width === 12 && MD.TRANSIT_STYLE.height === 12 &&
    MD.TRANSIT_STYLE.anchor && MD.TRANSIT_STYLE.anchor.x === 0.5 && MD.TRANSIT_STYLE.anchor.y === 0.5
);
{
  const HK = MD.cityDistanceKm ? MD.cityDistanceKm({ lat: 43.1332, lng: 131.9113 }, { lat: 43.1155, lng: 131.8855 }) : -1;
  const BJS = MD.cityDistanceKm ? MD.cityDistanceKm({ lat: 39.9042, lng: 116.4074 }, { lat: 31.2304, lng: 121.4737 }) : -1;
  ok(
    "S0 cityDistanceKm truth anchors",
    HK > 2.5 && HK < 3.5 && BJS > 1040 && BJS < 1095,
    `海参崴 ${HK.toFixed(1)}km / 京沪 ${BJS.toFixed(0)}km`
  );
}
{
  const TJ = [
    { mode: "flight", from: { name: "A城", lat: 30, lng: 120 }, to: { name: "B城", lat: 35, lng: 125 } },
    { mode: "flight", from: { name: "A城", lat: 30, lng: 120 }, to: { name: "C城", lat: 20, lng: 110 } },
    { mode: "train", from: { name: "D城", lat: 30.2, lng: 120.2 }, to: { name: "E城", lat: 10, lng: 100 } }
  ];
  const TV = [{ name: "V城", lat: 30, lng: 120 }]; // A城 0km、D城 ~29km 同半径剔除
  const tc = MD.transitCities ? MD.transitCities(TJ, TV) : [];
  const tEmpty = MD.transitCities ? MD.transitCities([], []).length : -1;
  const tUndef = MD.transitCities ? MD.transitCities(undefined, undefined).length : -1;
  ok(
    "S0 transitCities filter contract",
    Array.isArray(tc) &&
      tc.length === 3 && tc.map((e) => e.name).join(",") === "B城,C城,E城" &&
      tEmpty === 0 && tUndef === 0,
    tc.map((e) => e.name).join(",")
  );
}
{
  const TM = MD.buildTransitMarkers
    ? MD.buildTransitMarkers(
      [{ mode: "flight", from: { name: "X", lat: 1, lng: 1 }, to: { name: "Y", lat: 2, lng: 2 } }],
      [{ name: "V", lat: 50, lng: 50 }]
    )
    : [];
  ok(
    "S0 buildTransitMarkers id base contract",
    TM.length === 2 && TM[0].id === 1 && TM[1].id === 2 &&
      TM[0].name === "X" && TM[1].name === "Y" &&
      TM.every((m) => m.iconPath === "/assets/transit-dot.png" && m.width === 12 && m.height === 12 &&
        m.anchor.x === 0.5 && m.anchor.y === 0.5 && !m.callout && !m.label)
  );
}
{
  const TLJ = [
    { mode: "flight", flight: "CA001", from: { name: "甲", lat: 1, lng: 1 }, to: { name: "乙", lat: 2, lng: 2 } },
    { mode: "train", from: { name: "丙", lat: 3, lng: 3 }, to: { name: "丁", lat: 4, lng: 4 } }
  ];
  const s0 = MD.journeySegmentAtLine ? MD.journeySegmentAtLine(5, 5, TLJ) : null;   // 首段
  const s1 = MD.journeySegmentAtLine ? MD.journeySegmentAtLine(6, 5, TLJ) : null;   // 次段
  const bg = MD.journeySegmentAtLine ? MD.journeySegmentAtLine(2, 5, TLJ) : null;   // 纹理层下标
  const ov = MD.journeySegmentAtLine ? MD.journeySegmentAtLine(7, 5, TLJ) : null;   // 越界
  ok(
    "S0 journeySegmentAtLine contract",
    s0 && s0.flight === "CA001" && s1 && s1.mode === "train" &&
      bg === null && ov === null &&
      MD.journeySegmentAtLine(5, 5, undefined) === null,
    `bg=${JSON.stringify(bg)} ov=${JSON.stringify(ov)}`
  );
}
ok("S0 wgs2gcj exports", typeof WG.wgs2gcj === "function");
const GBJ = WG.wgs2gcj ? WG.wgs2gcj(39.9042, 116.4074) : [0, 0];
ok(
  "S0 wgs2gcj domestic offset",
  Math.abs(GBJ[0] - 39.905603) < 1e-4 && Math.abs(GBJ[1] - 116.413642) < 1e-4,
  `${GBJ[0].toFixed(6)},${GBJ[1].toFixed(6)}`
);
const GOS = WG.wgs2gcj ? WG.wgs2gcj(34.6937, 135.5023) : [0, 0];
ok("S0 wgs2gcj overseas anchor exempt", GOS[0] === 34.6937 && GOS[1] === 135.5023);
const GMS = WG.wgs2gcj ? WG.wgs2gcj(55.606, 37.288) : [0, 0];
ok("S0 wgs2gcj out-of-bbox passthrough", GMS[0] === 55.606 && GMS[1] === 37.288);

try {
  const wjs = fs.readFileSync(path.join(MP, "wgs2gcj.js"), "utf8");
  if (wjs.split("(20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3)").length - 1 !== 1) throw new Error("Lat 体特征锚计数漂移");
  if (wjs.split("(150 * Math.sin((x / 12) * Math.PI)").length - 1 !== 1) throw new Error("Lng 体特征锚计数漂移");
  if (wjs.split("for (const a of OVERSEAS_ANCHORS)").length - 1 !== 1) throw new Error("inOA 体特征锚计数漂移");
  const wCut = (head, close) => {
    const h = wjs.indexOf(head);
    const j = wjs.indexOf(close, h);
    if (h < 0 || j < 0) throw new Error("提取锚缺失: " + head);
    return wjs.slice(h, j + close.length);
  };
  const wOA = wCut("const OVERSEAS_ANCHORS = [", "];");
  const wInOA = wCut("function inOverseasAnchor(lat, lng) {", "\n}");
  const wLat = wCut("function transformLat(x, y) {", "\n}");
  const wLng = wCut("function transformLng(x, y) {", "\n}");
  const F = eval("((Math) => { " + wOA + " " + wInOA + " " + wLat + " " + wLng + " return { transformLat, transformLng, inOverseasAnchor }; })")(Math);
  let wBad = "";
  const wEps = 1e-6;
  if (F.transformLat(0, 0) !== -100) wBad += "[T1 Lat 常数漂移 got " + F.transformLat(0, 0) + " want -100]";
  if (F.transformLng(0, 0) !== 300) wBad += "[T2 Lng 常数漂移 got " + F.transformLng(0, 0) + " want 300]";
  if (Math.abs(F.transformLat(1, 2) - 29.98183814204033) > wEps) wBad += "[T3 Lat 三角级数漂移 got " + F.transformLat(1, 2) + "]";
  if (Math.abs(F.transformLng(3, 1) - 438.887282074401) > wEps) wBad += "[T4 Lng 三角级数漂移 got " + F.transformLng(3, 1) + "]";
  if (F.transformLat(1, 2) === F.transformLat(2, 1)) wBad += "[T5 x/y 角色非对称漂移 got " + F.transformLat(1, 2) + "/" + F.transformLat(2, 1) + "]";
  if (F.inOverseasAnchor(35.7262, 139.6503) !== true) wBad += "[T6 东京锚内 5.5km 误判 false]";
  if (F.inOverseasAnchor(36.1762, 139.6503) !== false) wBad += "[T7 东京锚外 55.3km 误判 true]";
  if (F.inOverseasAnchor(39.9042, 116.4074) !== false) wBad += "[T8 北京境内误判 true]";
  if (F.inOverseasAnchor(35.6762, 139.6503 + 0.44) !== true) wBad += "[T8a 经向 cos 缩放边界内 39.8km 误判 false——cos 或 111.32 漂移]";
  if (F.inOverseasAnchor(35.6762, 139.6503 + 0.45) !== false) wBad += "[T8b km 阈值边界外 40.7km 误判 true]";
  if (F.inOverseasAnchor(43.1155, 131.8855 + 0.2) !== true) wBad += "[T9 符拉锚内 18km 误判 false——多锚点遍历面]";
  ok("S0 wgs2gcj internal transforms", wBad === "", wBad);
} catch (e) {
  ok("S0 wgs2gcj internal transforms", false, String(e));
}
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
let vLbl = true;
for (const c of visited) {
  if (c.label != null && c.label !== "below") vLbl = false;
}
ok("S1 visited label below-or-null", vLbl);
const journeys = DB.journeys || [];
ok("S1 journeys >= 20 legs", journeys.length >= 20, String(journeys.length));
let jOK = true;
for (const j of journeys) {
  if (!j.from || !j.to) {
    jOK = false;
    break;
  }
  if (!isNum(j.from.lat) || !isNum(j.from.lng) || !isNum(j.to.lat) || !isNum(j.to.lng)) jOK = false;
  if (j.mode !== "flight" && j.mode !== "train" && j.mode !== "bus") jOK = false;
}
ok("S1 journeys from/to lat/lng + mode", jOK);
ok(
  "S1 journeys has bus leg 大阪→东京",
  (DB.journeys || []).some((j) => j.mode === "bus" && j.from.name === "大阪" && j.to.name === "东京")
);

const TRACK_SEGS_MIN = 250;
const TRACK_BUDGET = 12000;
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
const SRC_TRACKS = JSON.parse(
  fs.readFileSync(path.join(ROOT, "materials", "tracks", "tracks_all.json"), "utf8")
);
const gcjSet = new Set();
for (const d of SRC_TRACKS.days || []) {
  for (const p of d.points) {
    const g = WG.wgs2gcj(p[0], p[1]);
    gcjSet.add(g[0].toFixed(4) + "," + g[1].toFixed(4));
  }
}
let linChecked = 0;
let linHit = 0;
let linBad = "";
for (const t of tracks) {
  for (const p of t.points) {
    linChecked++; // 全量对拍（Set 查询毫秒级，抽样反而造计数口径错位）
    if (gcjSet.has(p[0].toFixed(4) + "," + p[1].toFixed(4))) linHit++;
    else if (!linBad) linBad = `${t.date} ${p[0]},${p[1]}`;
  }
}
ok(
  "S1 tracks GCJ lineage from WGS source",
  linChecked > 0 && linHit === linChecked,
  `${linHit}/${linChecked}${linBad ? " miss " + linBad : ""}`
);

const JUMP_M = 50000;
const CHORD_EPS_M = 800;
const CHORD_MIN_MID = 1;
const dm = (a, b) => {
  const kx = 111320 * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
  return Math.hypot((b[1] - a[1]) * kx, (b[0] - a[0]) * 110540);
};
function segDistM(p, a, b) {
  const vx = b[1] - a[1];
  const vy = b[0] - a[0];
  const len2 = vx * vx + vy * vy;
  let t = len2 === 0 ? 0 : ((p[1] - a[1]) * vx + (p[0] - a[0]) * vy) / len2;
  t = Math.max(0, Math.min(1, t));
  return dm([a[0] + vy * t, a[1] + vx * t], p);
}
const daySeq = new Map();
for (const d of SRC_TRACKS.days || []) {
  daySeq.set(d.date, d.points.map((p) => {
    const g = WG.wgs2gcj(p[0], p[1]);
    return g[0].toFixed(4) + "," + g[1].toFixed(4);
  }));
}
const srcOcc = new Map();
for (const [date, arr] of daySeq) {
  arr.forEach((k, i) => {
    if (!srcOcc.has(k)) srcOcc.set(k, []);
    srcOcc.get(k).push([date, i]);
  });
}
let tJump = 0;
let chordBad = "";
for (const t of tracks) {
  for (let i = 1; i < t.points.length; i++) {
    const a = t.points[i - 1];
    const b = t.points[i];
    if (dm(a, b) <= JUMP_M) continue;
    const aKey = a[0].toFixed(4) + "," + a[1].toFixed(4);
    const bKey = b[0].toFixed(4) + "," + b[1].toFixed(4);
    let sup = -1;
    for (const [date, ai] of srcOcc.get(aKey) || []) {
      const arr = daySeq.get(date);
      let bi = -1;
      for (let j = ai + 1; j < arr.length; j++) {
        if (arr[j] === bKey) {
          bi = j;
          break;
        }
      }
      if (bi < 0) continue;
      let nMid = 0;
      let allNear = true;
      for (let j = ai + 1; j < bi; j++) {
        const pj = arr[j].split(",").map(Number);
        if (segDistM(pj, a, b) > CHORD_EPS_M) {
          allNear = false;
          break;
        }
        nMid++;
      }
      if (allNear && nMid >= CHORD_MIN_MID) {
        sup = nMid;
        break;
      }
    }
    if (sup < 0) {
      tJump++;
      if (!chordBad) chordBad = `${t.date} ${a[0]},${a[1]}→${b[0]},${b[1]}`;
    }
  }
}
ok(
  "S1 tracks long-edge chord support (no teleport)",
  tJump === 0,
  `${tJump} unsupported${chordBad ? " e.g. " + chordBad : ""}`
);

const prodMarkers = MD.buildMarkers ? MD.buildMarkers(visited) : [];
ok("S1 markers length == visited", prodMarkers.length === visited.length);
ok(
  "S1 marker ids aligned with visited",
  prodMarkers.length > 0 && prodMarkers.every((m, i) => m.id === i && m.latitude === visited[i].lat)
);
const prodTransit = MD.buildTransitMarkers ? MD.buildTransitMarkers(journeys, visited) : [];
ok(
  "S1 transit markers count & ids",
  prodTransit.length === 21 &&
    prodTransit.every((m, k) => m.id === visited.length + k &&
      m.iconPath === "/assets/transit-dot.png" && m.width === 12 && m.height === 12 &&
      m.anchor.x === 0.5 && m.anchor.y === 0.5 && !m.callout && !m.label && !!m.name),
  String(prodTransit.length)
);
ok(
  "S1 transit names spot check",
  ["莫斯科", "伊斯坦布尔", "迪拜", "雅加达", "上海"].every((n) =>
    prodTransit.some((m) => m.name === n)
  )
);
{
  const eps = MD.TRANSIT_VISIT_RADIUS_KM;
  const covered = typeof MD.cityDistanceKm === "function" && DB.journeys.every((j) =>
    [j.from, j.to].every((e) =>
      visited.some((c) => MD.cityDistanceKm(e, c) < eps) ||
      prodTransit.some((m) => m.latitude === e.lat && m.longitude === e.lng)
    )
  );
  ok("S1 transit endpoint coverage", covered);
}
{
  const nameCoords = new Map();
  const bindName = (name, lat, lng) => {
    if (!name) return;
    if (!nameCoords.has(name)) nameCoords.set(name, new Set());
    nameCoords.get(name).add(`${lat},${lng}`);
  };
  for (const c of visited) bindName(c.name, c.lat, c.lng);
  for (const j of journeys) for (const e of [j.from, j.to]) bindName(e.name, e.lat, e.lng);
  const coordSplit = [];
  for (const [name, coords] of nameCoords) {
    if (coords.size > 1) coordSplit.push(`${name}:${[...coords].join("|")}`);
  }
  ok("S1 same-name city coords single value", coordSplit.length === 0, coordSplit.join(", "));
}
ok(
  "S1 visited days from tracks",
  visited.length > 0 && visited.every((c) => Number.isInteger(c.days) && c.days >= 1 && c.days <= 365) &&
    Math.max(...visited.map((c) => c.days)) >= 4
);
ok(
  "S1 visited days exact per city",
  JSON.stringify(visited.map((c) => c.days)) === JSON.stringify([4, 2, 1, 3, 2, 4, 2]),
  JSON.stringify(visited.map((c) => c.days))
);
ok(
  "S1 markers label dispatch exclusive",
  prodMarkers.length > 0 && prodMarkers.every((m) =>
    (!!m.callout) !== (!!m.label) &&
    (!m.label || (m.label.content && m.label.anchorX === 0 && m.label.anchorY === m.width / 2 + 2 &&
      m.label.bgColor === "#fffdf8ff" && m.label.fontSize === 10)) &&
    (!m.callout || (m.callout.display === "ALWAYS" &&
      m.callout.bgColor === "#fffdf8ff" && m.callout.borderWidth === 0 &&
      m.callout.fontSize === 10 && m.callout.content))
  )
);
ok(
  "S1 markers label text pure city name",
  prodMarkers.length === visited.length && prodMarkers.every((m, i) =>
    (m.callout || m.label).content === visited[i].name
  )
);
const sgIdx = visited.map((c, i) => (c.name === "新加坡" ? i : -1)).filter((i) => i >= 0);
const jbIdx = visited.map((c, i) => (c.name === "新山" ? i : -1)).filter((i) => i >= 0);
ok(
  "S1 Singapore below-label Johor callout",
  sgIdx.length === 1 && jbIdx.length === 1 &&
    prodMarkers[sgIdx[0]].label && !prodMarkers[sgIdx[0]].callout &&
    prodMarkers[jbIdx[0]].callout && !prodMarkers[jbIdx[0]].label
);
const tkIdx = visited.map((c, i) => (c.name === "东京" ? i : -1)).filter((i) => i >= 0);
const osIdx = visited.map((c, i) => (c.name === "大阪" ? i : -1)).filter((i) => i >= 0);
ok(
  "S1 Osaka below-label Tokyo callout",
  tkIdx.length === 1 && osIdx.length === 1 &&
    prodMarkers[osIdx[0]].label && !prodMarkers[osIdx[0]].callout &&
    prodMarkers[tkIdx[0]].callout && !prodMarkers[tkIdx[0]].label
);
ok(
  "S1 Singapore top-tier 32px label anchorY 18 anchorX 0",
  sgIdx.length === 1 && prodMarkers[sgIdx[0]].width === 32 && prodMarkers[sgIdx[0]].height === 32 &&
    prodMarkers[sgIdx[0]].label?.anchorY === 18 && prodMarkers[sgIdx[0]].label?.anchorX === 0 &&
    prodMarkers[sgIdx[0]].label?.content === "新加坡"
);
ok(
  "S1 markers sized by days tiers",
  prodMarkers.length > 0 && prodMarkers.every((m, i) => {
    const tier = visited[i].days >= 4 ? 32 : visited[i].days >= 2 ? 28 : 24;
    return m.iconPath === "/assets/marker-dot.png" && m.width === m.height &&
      [24, 28, 32].includes(m.width) && m.width === tier && m.anchor.x === 0.5;
  })
);
const prodRoutes = MD.buildRoutes ? MD.buildRoutes(journeys) : [];
ok("S1 routes length == journeys", prodRoutes.length === journeys.length);

const FIX = [
  { name: "A", country: "CA", trip: 1, lat: 35, lng: 100, days: 1 },
  { name: "B", country: "JP", trip: null, lat: 20, lng: -30 },
  { name: "C", country: "SG", trip: 2, lat: 1.35, lng: 103.82, label: "below", days: 5 },
  { name: "D", country: "VN", trip: 3, lat: 21, lng: 105.85, days: 3 }
];
const FM = MD.buildMarkers ? MD.buildMarkers(FIX) : [];
ok("S2 markers passthrough + id", FM.length === 4 && FM[0].id === 0 && FM[1].id === 1 && FM[2].id === 2 && FM[3].id === 3);
ok("S2 marker coords", FM[0] && FM[0].latitude === 35 && FM[1].longitude === -30);
ok(
  "S2 marker size tiers by days",
  FM[0] && FM[0].width === 24 && FM[0].height === 24 &&
    FM[1] && FM[1].width === 24 && FM[1].height === 24 &&
    FM[2] && FM[2].width === 32 && FM[2].height === 32 &&
    FM[3] && FM[3].width === 28 && FM[3].height === 28
);
ok(
  "S2 callout ALWAYS + content",
  FM[0] && FM[0].callout && FM[0].callout.display === "ALWAYS" && FM[0].callout.content === "A" &&
    FM[1] && FM[1].callout && FM[1].callout.content === "B"
);
ok(
  "S2 callout cairn label style",
  FM[0] && FM[0].callout &&
    FM[0].callout.bgColor === "#fffdf8ff" &&
    FM[0].callout.borderWidth === 0 &&
    FM[0].callout.fontSize === 10 &&
    FM[1] && FM[1].callout && FM[1].callout.bgColor === "#fffdf8ff"
);
ok(
  "S2 label below dispatch",
  FM[2] && FM[2].label && FM[2].label.content === "C" &&
    FM[2].label.anchorX === 0 && FM[2].label.anchorY === 18 &&
    FM[2].label.bgColor === "#fffdf8ff" && !FM[2].callout
);
const FJ = [
  { mode: "flight", from: { lat: 35, lng: 100 }, to: { lat: 20, lng: -30 } },
  { mode: "train", from: { lat: 1, lng: 2 }, to: { lat: 3, lng: 4 } },
  { mode: "ferry", from: { lat: 0, lng: 0 }, to: { lat: 1, lng: 1 } },
  { mode: "bus", from: { lat: 5, lng: 5 }, to: { lat: 6, lng: 6 } }
];
const FR = MD.buildRoutes ? MD.buildRoutes(FJ) : [];
ok(
  "S2 route arc endpoints exact",
  FR[0] && Math.abs(FR[0].points[0].latitude - 35) < 1e-9 && Math.abs(FR[0].points[0].longitude - 100) < 1e-9 &&
    Math.abs(FR[0].points[FR[0].points.length - 1].latitude - 20) < 1e-9 &&
    Math.abs(FR[0].points[FR[0].points.length - 1].longitude + 30) < 1e-9
);
ok("S2 route flight arc 49 samples", FR[0] && FR[0].points.length === 49);
ok("S2 route ferry (unknown mode) arc 49 samples", FR[2] && FR[2].points.length === 49);
ok(
  "S2 route train direct line 2 pts",
  FR[1] && FR[1].points.length === 2 &&
    Math.abs(FR[1].points[0].latitude - 1) < 1e-9 && Math.abs(FR[1].points[0].longitude - 2) < 1e-9 &&
    Math.abs(FR[1].points[1].latitude - 3) < 1e-9 && Math.abs(FR[1].points[1].longitude - 4) < 1e-9
);
ok(
  "S2 route bus direct line 2 pts",
  FR[3] && FR[3].points.length === 2 &&
    Math.abs(FR[3].points[0].latitude - 5) < 1e-9 && Math.abs(FR[3].points[1].latitude - 6) < 1e-9
);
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
ok("S2 route colors by mode (8-digit alpha c0)", FR[0] && FR[0].color === "#a4452cc0" && FR[1] && FR[1].color === "#5b6470c0" && FR[2] && FR[2].color === "#a4452cc0" && FR[3] && FR[3].color === "#5b6470c0");
ok("S2 route width no arrow", FR.length === 4 && FR.every((r) => r.width === (MD.ROUTE_STYLE && MD.ROUTE_STYLE.width) && !r.arrowLine));
const FT = [
  { date: "2024-01-01", points: [[1, 2], [3, 4]] }
];
const FTs = MD.buildTrackLines ? MD.buildTrackLines(FT) : [];
ok(
  "S2 trackLine style",
  FTs.length === 1 && FTs[0].dottedLine === false && FTs[0].arrowLine === false && FTs[0].width === 2 &&
    FTs[0].color === MD.TRACK_COLOR && !("alpha" in FTs[0])
);
ok(
  "S2 trackLine coords passthrough",
  FTs[0] && FTs[0].points[0].latitude === 1 && FTs[0].points[0].longitude === 2 && FTs[0].points[1].latitude === 3
);
const prodTracks = MD.buildTrackLines ? MD.buildTrackLines(tracks) : [];
ok("S1 trackLines length == tracks", prodTracks.length === tracks.length);
const FITFIX = [
  { name: "A", country: "CA", trip: 1, lat: 35, lng: 100 },
  { name: "B", country: "JP", trip: null, lat: 20, lng: -30 }
];
const FIT = MD.fitView ? MD.fitView(FITFIX) : null;
ok(
  "S2 fitView center midpoint",
  FIT && Math.abs(FIT.center.latitude - 27.5) < 1e-9 && Math.abs(FIT.center.longitude - 35) < 1e-9
);
ok(
  "S2 fitView bbox padding corners",
  FIT && Array.isArray(FIT.includePoints) && FIT.includePoints.length === 6 &&
    MD.FIT_PAD === 0.12 &&
    FIT.includePoints.some((p) => Math.abs(p.latitude - 18.2) < 1e-9 && Math.abs(p.longitude - -45.6) < 1e-9) &&
    FIT.includePoints.some((p) => Math.abs(p.latitude - 36.8) < 1e-9 && Math.abs(p.longitude - 115.6) < 1e-9) &&
    FIT.includePoints.some((p) => p.latitude === 35 && p.longitude === 100)
);
{
  const FIXPOLAR = [{ name: "P", country: "NO", trip: null, lat: 84, lng: 100 }];
  const FITP = MD.fitView ? MD.fitView(FIXPOLAR) : null;
  ok(
    "S2 fitView clamp at ±85/±180",
    FITP && FITP.includePoints.length === 5 &&
      FITP.includePoints.every((p) => p.latitude >= -85 && p.latitude <= 85 && p.longitude >= -180 && p.longitude <= 180)
  );
}
{
  const FITC = [
    { name: "A", country: "CA", trip: 1, lat: 35, lng: 100 },
    { name: "B", country: "JP", trip: null, lat: 20, lng: -30 }
  ];
  const FITA = MD.fitView ? MD.fitView(FITC, MD.buildRoutes([{ from: { lat: 35, lng: 100 }, to: { lat: 20, lng: -30 }, mode: "flight" }])) : null;
  ok(
    "S2 fitView envelope covers flight arc apex",
    FITA && FITA.includePoints.length === 6 &&
      FITA.includePoints.some((p) => Math.abs(p.latitude - 55.65596222197382) < 1e-6 && p.longitude === -45.6) &&
      FITA.includePoints.some((p) => Math.abs(p.latitude - 16.179718333359947) < 1e-6 && p.longitude === -45.6)
  );
  const FITT = MD.fitView ? MD.fitView(FITC, MD.buildRoutes([{ from: { lat: 35, lng: 100 }, to: { lat: 20, lng: -30 }, mode: "train" }])) : null;
  ok(
    "S2 fitView train segment keeps city envelope",
    FITT && Math.abs(FITT.center.latitude - 27.5) < 1e-9 && FITT.includePoints.length === 6
  );
  const FITB = MD.fitView ? MD.fitView(FITC, MD.buildRoutes([{ from: { lat: 35, lng: 100 }, to: { lat: 20, lng: -30 }, mode: "bus" }])) : null;
  ok(
    "S2 fitView bus segment keeps city envelope",
    FITB && Math.abs(FITB.center.latitude - 27.5) < 1e-9 && FITB.includePoints.length === 6
  );
}
{
  const FITW = [
    { name: "S", country: "CN", trip: 1, lat: 31.2, lng: 121.5 },
    { name: "G", country: "CN", trip: 2, lat: 23.1, lng: 113.3 }
  ];
  const FITJ = [{ from: { lat: 31.2, lng: 121.5 }, to: { lat: 51.5, lng: -0.1 }, mode: "flight" }];
  const FITCL = MD.fitView ? MD.fitView(FITW, MD.buildRoutes(FITJ), 390) : null;
  ok(
    "S2 fitView min-zoom clamp falls back to visited envelope",
    FITCL && FITCL.includePoints.length === 6 &&
      Math.abs(FITCL.center.latitude - 27.15) < 1e-9 &&
      Math.abs(FITCL.center.longitude - 117.4) < 1e-9 &&
      FITCL.includePoints.every((p) => p.longitude > 100) && // 伦敦端/弧线西极值不入包络
      FITCL.includePoints.some((p) => Math.abs(p.latitude - 22.128) < 1e-9 && Math.abs(p.longitude - 112.316) < 1e-9) &&
      FITCL.includePoints.some((p) => Math.abs(p.latitude - 32.172) < 1e-9 && Math.abs(p.longitude - 122.484) < 1e-9)
  );
  const FITFI = MD.fitView ? MD.fitView(FITW, MD.buildRoutes(FITJ), 1500) : null;
  ok(
    "S2 fitView wide viewport keeps full-geometry envelope",
    FITFI && FITFI.includePoints.length === 6 &&
      FITFI.includePoints.some((p) => p.longitude < -10) // 伦敦端入包络 = 全量几何路径
  );
  const FITLN = MD.fitView ? MD.fitView(FITW, MD.buildRoutes(FITJ)) : null;
  ok(
    "S2 fitView width-omitted keeps full-geometry envelope",
    FITLN && FITLN.includePoints.some((p) => p.longitude < -10)
  );
}
