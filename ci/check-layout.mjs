// 地图页布局回归（依赖微信开发者工具 automator，无工具时 SKIP 不红）：
//  1) marker 视觉 44px 热区（em 反缩放净效果恒定，46c6cd2）
//  2) dot 布局中心 = 标记锚点（margin 居中数学）
//  3) label 与 dot 间隙 ≈7px 视觉（34px 锚点距 − 22px 半宽 − 5px dot 半径）
//  4) home-btn 高 ≥43（44px 触控热区，99984bd）+ inner 不超出外层（flex 居中）
//  5) 首屏淡入挂点齐（3648ec1：map-canvas/home-btn/stats）
//  6) wx:for 渲染完整性：.marker 数量 = visited.length
// 坐标语义：automator Element 无 boundingClientRect；offset()=页面布局坐标
// （含 margin、不含 transform），size()=布局宽高。em 体系布局值=视觉/s0，
// 无 transform 元素布局=视觉。锚点断言用布局坐标 x%·mapW（可与 dot 中心精确相等）。
// 用法：先起 IDE 自动化（cli.bat auto --project ... --auto-port 9421），
//       再 node ci/check-layout.mjs   （端口可 WXAUTO_PORT 覆盖）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.WXAUTO_PORT || "9421";

// 仓库零依赖：automator 从仓库根或本机 .wxauto 的 node_modules 动态解析
async function loadAutomator() {
  const candidates = [
    path.join(ROOT, ".."),
    "D:/GitHub/.wxauto"
  ];
  for (const dir of candidates) {
    const nm = path.join(dir, "node_modules", "miniprogram-automator");
    if (!fs.existsSync(nm)) continue;
    // checkVersion 桩：新 IDE 版本校验会炸（须在 import 前打补丁，故先加载 MiniProgram）
    const MiniProgramNs = await import(`file://${nm.replace(/\\/g, "/")}/out/MiniProgram.js`);
    const MiniProgramCls = MiniProgramNs.default.default || MiniProgramNs.default; // CJS 互操作：exports.default 嵌套
    MiniProgramCls.prototype.checkVersion = async function () {};
    return (await import(`file://${nm.replace(/\\/g, "/")}/out/index.js`)).default;
  }
  return null;
}

const automator = await loadAutomator();
if (!automator) {
  console.log("SKIP 布局回归：未找到 miniprogram-automator（npm i miniprogram-automator 到仓库根或 D:/GitHub/.wxauto）");
  process.exit(0);
}

let mp;
try {
  mp = await automator.connect({ wsEndpoint: `ws://localhost:${PORT}` });
} catch (e) {
  console.log(`SKIP 布局回归：开发者工具未在线（${e.message.slice(0, 60)}）。先跑 cli.bat auto --auto-port ${PORT}`);
  process.exit(0);
}

// IDE 冷启 webview 未就绪竞态：currentPage null 会炸，轮询重试；拿不到=FAIL（工具在线但页面没加载）
let page = null;
for (let i = 0; i < 10 && !page; i++) {
  await sleep(2000);
  try { page = await mp.currentPage(); } catch (e) { console.log(`  retry ${i}: ${e.message.slice(0, 60)}`); }
}
if (!page) {
  console.log("FAIL 布局回归：automator 在线但 currentPage 20s 未就绪（桥半死则 taskkill 后 cli auto 重开）");
  await mp.disconnect();
  process.exit(1);
}
if (page.path.includes("trip")) {
  try { await mp.navigateBack(); await sleep(1800); } catch (e) {}
  page = await mp.currentPage();
}
console.log(`page: ${page.path}`);

const d = await page.data();
const s0 = d.initS;
let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log(`  ✓ ${name}  ${detail || ""}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

// offset()=页面布局坐标（含 margin），size()=布局宽高
async function rect(el) {
  const o = await el.offset();
  const s = await el.size();
  return {
    x: o.left !== undefined ? o.left : o.x,
    y: o.top !== undefined ? o.top : o.y,
    w: s.width !== undefined ? s.width : o.width,
    h: s.height !== undefined ? s.height : o.height
  };
}
// em 体系布局值=44/s0(<30)，无缩放元素=44(≥30)；30 为两候选值的中界
function norm(v) { return v > 30 ? v : v * s0; }

// 1) marker 视觉 44px
const mk = await page.$(".marker");
const mr = await rect(mk);
ok("marker 视觉 44", Math.abs(norm(mr.w) - 44) <= 2.5 && Math.abs(norm(mr.h) - 44) <= 2.5,
  `${mr.w.toFixed(1)}→${norm(mr.w).toFixed(1)} × ${mr.h.toFixed(1)}→${norm(mr.h).toFixed(1)}`);

// 2) dot 布局中心 = 布局锚点（视觉锚点 = 布局×s0+t，同源换算）
const v0 = d.visited[0];
const bx = (v0.x / 100) * d.mapW, by = (v0.y / 100) * d.mapH;
const dr = await rect(await page.$(".dot"));
const dx = dr.x + dr.w / 2, dy = dr.y + dr.h / 2;
ok("dot 中心=锚点", Math.abs(dx - bx) <= 3 && Math.abs(dy - by) <= 3,
  `(${dx.toFixed(1)},${dy.toFixed(1)}) vs (${bx.toFixed(1)},${by.toFixed(1)})`);

// 3) label-dot 间隙 ≈7px 视觉（side 分支换边）
const lr = await rect(await page.$(".label"));
const leftSide = v0.side === "left";
const gap = leftSide ? dr.x - (lr.x + lr.w) : lr.x - (dr.x + dr.w);
ok("label 间隙 7", Math.abs(gap * s0 - 7) <= 2.5,
  `side=${v0.side} ${gap.toFixed(1)}→${(gap * s0).toFixed(1)} (期望 7)`);

// 4) home-btn 热区 + inner 不超出（flex 居中不变式）
const hbEl = await page.$(".home-btn");
const hr = await rect(hbEl);
const ir = await rect(await page.$(".home-btn-inner"));
ok("home-btn ≥43", hr.h >= 43, `${hr.h.toFixed(1)} × ${hr.w.toFixed(1)}`);
ok("inner 在热区内", ir.h <= hr.h + 0.5 && ir.h >= 24, `inner ${ir.h.toFixed(1)} ≤ outer ${hr.h.toFixed(1)}`);

// 5) 首屏淡入挂点齐
for (const sel of [".map-canvas", ".home-btn", ".stats"]) {
  const el = await page.$(`${sel}.fade-in`);
  ok(`fade-in ${sel}`, !!el, el ? "" : "wxml 挂点丢失");
}

// 6) wx:for 渲染完整性
const markers = await page.$$(".marker");
ok("marker 数=visited", markers.length === d.visited.length, `${markers.length} vs ${d.visited.length}`);

console.log(fail === 0 ? `布局回归 ${pass} 通过 / 0 失败` : `布局回归 ${pass} 通过 / ${fail} 失败`);
await mp.disconnect();
process.exit(fail === 0 ? 0 : 1);
