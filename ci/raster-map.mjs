// 把 world-map.svg + routes.svg 合并成单张高分辨率 PNG（地图锐度专用构建步骤）
// 背景：微信 image 组件对 SVG 的光栅化密度不可控（intrinsic size 实测无效），
// 预光栅化 3000×1500 后位图随 transform 缩放，最高 4 倍缩放仍接近原生密度。
// 用法：node ci/raster-map.mjs  （依赖 Edge headless，Windows 10/11 自带）
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = path.join(ROOT, "miniprogram", "assets");
const RASTER_W = 3000, RASTER_H = 1500; // viewBox 1000×500 的 3 倍

// 1. 合并两张 SVG（同一投影同一 viewBox）：地图层在下、航线层在上
const inner = (file) => fs.readFileSync(path.join(ASSETS, file), "utf8")
  .replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const merged = `<svg xmlns="http://www.w3.org/2000/svg" width="${RASTER_W}" height="${RASTER_H}" viewBox="0 0 1000 500">`
  + inner("world-map.svg") + inner("routes.svg") + "</svg>";
const tmpSvg = path.join(ASSETS, "_merged-tmp.svg");
fs.writeFileSync(tmpSvg, merged);

// 2. Edge headless 光栅化（不透明纸底，免透明通道）
const candidates = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
];
const edge = candidates.find((p) => fs.existsSync(p));
if (!edge) throw new Error("未找到 Edge，请安装或改用 chrome");
const outPng = path.join(ASSETS, "world-map-hd.png");
const r = spawnSync(edge, [
  "--headless=new", "--disable-gpu",
  `--window-size=${RASTER_W},${RASTER_H}`,
  `--screenshot=${outPng}`,
  "file:///" + tmpSvg.split("\\").join("/")
], { timeout: 60000 });
fs.unlinkSync(tmpSvg);
if (!fs.existsSync(outPng)) {
  console.error(r.stderr?.toString() || "光栅化失败");
  process.exit(1);
}
console.log(`[OK] assets/world-map-hd.png ${(fs.statSync(outPng).size / 1024).toFixed(0)}KB (${RASTER_W}×${RASTER_H})`);
