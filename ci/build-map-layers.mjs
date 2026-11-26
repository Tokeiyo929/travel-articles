// LOD 地图图层构建：把 SVG 源光栅化成三层金字塔（参考 Leaflet 瓦片金字塔 /
// maplibre zoom 分带惯例 —— 不同细节层次只在对应缩放带显示）
//   L0 map-base.png   3600×1800 全图（陆地+海岸线，无经纬网）—— 永远显示
//   L1 map-routes.png 2400×1200 透明底（经纬网+航线+圆环）—— 概览带显示，2.3→2.8 淡出
//   L2 map-detail.png 1080×720  足迹区域裁剪（不透明纸底，无经纬网，6x 投影密度）—— 2.5→3.0 淡入
// L1 透明底：概览态陆地必须从 L0 透出来（旧版纸底 rect 在淡出前把陆地整个盖住，回归）；
// 经纬网并入 L1 与航线同带淡出，高倍放大不再有底图网格残线（原残线=L0 网格在
// 裁剪带外露出）。透明光栅化走 Edge --default-background-color=00000000（RGBA 截图）。
// 用法：node ci/build-map-layers.mjs（依赖 Edge headless）
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = path.join(ROOT, "miniprogram", "assets");
const PAPER = "#fffdf8"; // 与 .map-canvas 背景一致
// 足迹区域（viewBox 1000×500 坐标系）：两城 (79.4,43.3)(79.15,50) 外扩
const DETAIL = { x: 700, y: 170, w: 180, h: 120, density: 6 };

const worldInner = inner("world-map.svg");
const routesInner = inner("routes.svg");
const worldNoGrid = stripGraticule(worldInner);
const graticule = extractGraticule(worldInner);
if (!graticule) throw new Error("world-map.svg 中找不到经纬网组");
const bg = `<rect width="1000" height="500" fill="${PAPER}"/>`;
const viewBox = (v) => `viewBox="${v}"`;

await rasterize(
  `<svg xmlns="http://www.w3.org/2000/svg" width="3600" height="1800" viewBox="0 0 1000 500">${bg}${worldNoGrid}</svg>`,
  "map-base.png"
);
await rasterize(
  `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1200" viewBox="0 0 1000 500">${graticule}${routesInner}</svg>`,
  "map-routes.png",
  { transparent: true }
);
await rasterize(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${DETAIL.w * DETAIL.density}" height="${DETAIL.h * DETAIL.density}" ${viewBox(`${DETAIL.x} ${DETAIL.y} ${DETAIL.w} ${DETAIL.h}`)}>${bg}${worldNoGrid}</svg>`,
  "map-detail.png"
);

function inner(file) {
  return fs.readFileSync(path.join(ASSETS, file), "utf8")
    .replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
}
// 经纬网组定位（第一个 stroke-dasharray 的 <g>，组内只有 <line>，到第一个 </g> 止）
function graticuleRange(s) {
  const start = s.indexOf("<g fill=\"none\" stroke=\"#e2d9c8\"");
  if (start < 0) return null;
  const end = s.indexOf("</g>", start) + 4;
  return [start, end];
}
function stripGraticule(s) {
  const r = graticuleRange(s);
  return r ? s.slice(0, r[0]) + s.slice(r[1]) : s;
}
function extractGraticule(s) {
  const r = graticuleRange(s);
  return r ? s.slice(r[0], r[1]) : null;
}

async function rasterize(svg, outName, opts = {}) {
  const tmp = path.join(ASSETS, "_layer-tmp.svg");
  fs.writeFileSync(tmp, svg);
  const m = svg.match(/width="(\d+)" height="(\d+)"/);
  const w = m[1], h = m[2];
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
  ];
  const edge = candidates.find((p) => fs.existsSync(p));
  if (!edge) throw new Error("未找到 Edge");
  const out = path.join(ASSETS, outName);
  const r = spawnSync(edge, [
    "--headless=new", "--disable-gpu",
    // 透明底：RGBA 截图，否则 Edge 垫不透明白底，L1 透明底失效
    ...(opts.transparent ? ["--default-background-color=00000000"] : []),
    `--window-size=${w},${h}`,
    `--screenshot=${out}`,
    "file:///" + tmp.split("\\").join("/")
  ], { timeout: 60000 });
  fs.unlinkSync(tmp);
  if (!fs.existsSync(out)) {
    console.error(r.stderr?.toString() || `光栅化失败 ${outName}`);
    process.exit(1);
  }
  console.log(`[OK] assets/${outName} ${(fs.statSync(out).size / 1024).toFixed(0)}KB (${w}×${h})`);
}
