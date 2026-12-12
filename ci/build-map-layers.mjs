// LOD 地图图层构建：把 SVG 源光栅化成三层金字塔（参考 Leaflet 瓦片金字塔 /
// maplibre zoom 分带惯例 —— 不同细节层次只在对应缩放带显示）
//   L0 map-base.png   3600×1800 全图（陆地+海岸线，无经纬网）—— 永远显示（s=1 DPR3 需求 2.8 px/单位，
//                     源 3.6 已够；深放大靠 L2 盖足迹区，全图提密度撞 4096 纹理上限，不上瓦片不改）
//   L1 map-routes.png 3840×1920 透明底（经纬网+航线+圆环）—— 概览带显示，2.3→2.8 淡出
//   L2 map-detail.png 2160×1440  足迹区域裁剪（不透明纸底，无经纬网，12x 投影密度）—— 2.5→3.0 淡入
// 分辨率基准（2026-11-26 验算，替代旧 2400/1080 的 IDE 视角尺寸）：需求=mapW×s×DPR/1000 px/单位
// （mapW=2.4×areaW）；s_max=4、DPR=3、areaW=390~430 时 L2 需求 11.2~12.4 px/单位 → 源与 oversize
// 都按 12 配。decode≈元素 CSS×oversize 是独立于源分辨率的第二道瓶颈，两个都要够——只换源
// 不换 oversize 无效（旧 detail 4× oversize 时解码面仅 674px，s=4 DPR3 需求 2022px）。L1 同理按
// oversize 4×（wxss）配源 3840；真机验收后如仍有锐度反馈再上分层预光栅化/瓦片。
// L1 透明底：概览态陆地必须从 L0 透出来（旧版纸底 rect 在淡出前把陆地整个盖住，回归）；
// 经纬网并入 L1 与航线同带淡出，高倍放大不再有底图网格残线（原残线=L0 网格在
// 裁剪带外露出）。透明光栅化走 Edge --default-background-color=00000000（RGBA 截图）。
// 用法：node ci/build-map-layers.mjs（依赖 Edge headless）
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CI_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(CI_DIR, "..");
const ASSETS = path.join(ROOT, "miniprogram", "assets");
const PAPER = "#fffdf8"; // 与 .map-canvas 背景一致
// 足迹区域（viewBox 1000×500 坐标系）：两城 (79.4,43.3)(79.15,50) 外扩
const DETAIL = { x: 700, y: 170, w: 180, h: 120, density: 12 };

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
  `<svg xmlns="http://www.w3.org/2000/svg" width="3840" height="1920" viewBox="0 0 1000 500">${graticule}${routesInner}</svg>`,
  "map-routes.png",
  { transparent: true }
);
// map-detail.png 不再进包（运行时挂的是它的切片 map-tile-*.png）：落 ci/ 当管线
// 中间产物，省 207KB 包体；build-map-tiles 从这里切片，test-map 新鲜度门随迁
await rasterize(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${DETAIL.w * DETAIL.density}" height="${DETAIL.h * DETAIL.density}" ${viewBox(`${DETAIL.x} ${DETAIL.y} ${DETAIL.w} ${DETAIL.h}`)}>${bg}${worldNoGrid}</svg>`,
  "map-detail.png",
  { outDir: CI_DIR }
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
  const out = path.join(opts.outDir || ASSETS, outName);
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
