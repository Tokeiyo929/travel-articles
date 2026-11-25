// LOD 地图图层构建：把 SVG 源光栅化成三层金字塔（参考 Leaflet 瓦片金字塔 /
// maplibre zoom 分带惯例 —— 不同细节层次只在对应缩放带显示）
//   L0 map-base.png   3600×1800 全图（陆地+海岸线+经纬网）—— 永远显示
//   L1 map-routes.png 2400×1200 全图（航线+圆环，不透明纸底）—— 概览带显示，放大淡出
//   L2 map-detail.png 1080×720  足迹区域裁剪（无经纬网，12x 投影密度）—— 放大带淡入
// 三层均不透明（纸底 rect），免去透明通道；元素端用 oversize+clip 绕开
// 微信按元素尺寸解码图片的退化路径（详见 index.wxss 注释）。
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
const bg = `<rect width="1000" height="500" fill="${PAPER}"/>`;
const viewBox = (v) => `viewBox="${v}"`;

await rasterize(
  `<svg xmlns="http://www.w3.org/2000/svg" width="3600" height="1800" viewBox="0 0 1000 500">${bg}${worldInner}</svg>`,
  "map-base.png"
);
await rasterize(
  `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1200" viewBox="0 0 1000 500">${bg}${routesInner}</svg>`,
  "map-routes.png"
);
await rasterize(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${DETAIL.w * DETAIL.density}" height="${DETAIL.h * DETAIL.density}" ${viewBox(`${DETAIL.x} ${DETAIL.y} ${DETAIL.w} ${DETAIL.h}`)}>${bg}${worldNoGrid}</svg>`,
  "map-detail.png"
);

function inner(file) {
  return fs.readFileSync(path.join(ASSETS, file), "utf8")
    .replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
}
// 去掉经纬网组（第一个 stroke-dasharray 的 <g>，组内只有 <line>，到第一个 </g> 止）
function stripGraticule(s) {
  const start = s.indexOf("<g fill=\"none\" stroke=\"#e2d9c8\"");
  if (start < 0) return s;
  const end = s.indexOf("</g>", start);
  return s.slice(0, start) + s.slice(end + 4);
}

async function rasterize(svg, outName) {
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
