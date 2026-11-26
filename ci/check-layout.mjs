// 地图页布局回归（依赖微信开发者工具 automator，无工具时 SKIP 不红）：
//  1) marker 视觉 44px 热区（em 反缩放净效果恒定，46c6cd2）
//  2) dot 布局中心 = 标记锚点（margin 居中数学）
//  3) label 与 dot 间隙 ≈7px 视觉（34px 锚点距 − 22px 半宽 − 5px dot 半径）
//  4) home-btn 高 ≥43（44px 触控热区，99984bd）+ inner 不超出外层（flex 居中）
//  5) 首屏淡入挂点齐（3648ec1：map-canvas/home-btn/stats）
//  6) wx:for 渲染完整性：.marker 数量 = visited.length
//  7) LOD opacity 分带：初始/dz 拖缩走 DOM 读回，双击还原走探针目标值
//  8) L2 瓦片挂载/淡入/prune 链路（d879b42 接入 + Leaflet fadeAnimation 对齐）
//  9) trip 页实测：navigateTo 落地 + head 渲染 + p/h1 文字级断言（text 化后可读）+ 块数量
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
// reLaunch 重置页面状态：WXS 手势引擎 st（模块态）与 logic data 跨 automator 连接存活，
// 上一次跑残留的放大态会污染初始断言（实证：残留态下初始 opacity 读 0/1、marker 布局
// 12.7=放大态字号）。reLaunch 实测干净重载（页面重载、st/探针全复位；旧笔记「reLaunch
// 抛 Uncaught」已过时）。trip 页也不必特殊处理——直接 reLaunch 回首页
try {
  await mp.reLaunch("/pages/index/index");
  await sleep(2500);
  const p2 = await mp.currentPage();
  if (p2) page = p2;
} catch (e) { console.log(`  reLaunch skip: ${e.message.slice(0, 60)}`); }
console.log(`page: ${page.path}`);

const d = await page.data();
const s0 = d.initS;
const logic = (await import("file://" + path.join(ROOT, "..", "miniprogram", "pages", "index", "map-logic.js").split("\\").join("/"))).default;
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
// stats 文字级断言（text 插值可读，p 块 text 化同配方）：动态数字必须真渲染进
// 模板串——「到过 N 座城市 · M 个国家」与 data.cityCount/countryCount 逐字相等
{
  const statsEl = await page.$(".stats");
  const statsTxt = statsEl ? await statsEl.text() : "";
  const pd = await page.data();
  const expect = `到过 ${pd.cityCount} 座城市 · ${pd.countryCount} 个国家 · 双击/双指缩放`;
  ok("stats 数字渲染", statsTxt === expect, `"${statsTxt}"`);
}

// 6) wx:for 渲染完整性
const markers = await page.$$(".marker");
ok("marker 数=visited", markers.length === d.visited.length, `${markers.length} vs ${d.visited.length}`);

// 7) LOD opacity 分带实测（mapGesture.wxs apply 每帧 setStyle 写入值 vs logic 公式）：
//    初始态=「wxml init 值」与「style() 桥读回」双源一致（reLaunch 保证新鲜态）；
//    dz 拖缩态=真走 WXS apply（v16 TapDragZoom：第二击按下挂待命、move 即生效无阈值，
//    dy=120px→s=s0×2^(120/128)≈3.45 落 routes/detail 两带平坦区 0/1 恒值，对钳制/回弹
//    两种实现均不敏感——断言稳；松手 moved>=8 吞双击、dz 路径零惯性）。
//    双击还原走探针断言：automator 环境下 WXS setInterval 定时器驱动的动画帧不落 DOM
//    （round-24/25 实证——end-dbl 探针上报正确目标 s0 但 st.s/opacity 纹丝不动；触摸
//    事件驱动的 setStyle 正常落地。动画渲染只能真机验收，数学已在 test-map 沙盒覆盖）。
//    判定链与目标计算可测：page.setData({debug:true}) 开探针，断言 end-dbl 上报值。
//    automator tap() 进不了 WXS 渲染层（tap 合成只发生在逻辑层，home-btn/marker 实测全哑），
//    home-btn 真实链路留真机。
async function opa(sel) {
  const el = await page.$(sel);
  return parseFloat(await el.style("opacity"));
}
const px = d.areaW / 2, py = d.areaH * 0.9; // 屏幕下方远离标记热区
const tt = (id, x, y) => ({ identifier: id, pageX: x, pageY: y, clientX: x, clientY: y });
const pgeo = await page.$(".page");
// 探针开关：生产 data.debug=false 零桥调用；回归 setData 临时打开（wxml data-debug 动态绑定），
// 下次 touchstart 缓存进 st.debug——探针在 startAnim 入口同步上报目标意图值
try { await page.setData({ debug: true }); } catch (e) {}
async function dzZoom() {
  await pgeo.touchstart({ touches: [tt(1, px, py)], changedTouches: [tt(1, px, py)] });
  await pgeo.touchend({ touches: [], changedTouches: [tt(1, px, py)] });
  await pgeo.touchstart({ touches: [tt(2, px, py)], changedTouches: [tt(2, px, py)] });
  for (let i = 1; i <= 12; i++) {
    await pgeo.touchmove({ touches: [tt(2, px, py + i * 10)], changedTouches: [tt(2, px, py + i * 10)] });
  }
  await pgeo.touchend({ touches: [], changedTouches: [tt(2, px, py + 120)] });
  await sleep(600); // 300ms 收敛动画 + 余量
}
const dzS = s0 * Math.pow(2, 120 / 128);
try {
  const r0 = await opa(".routes-img"), d0 = await opa(".detail-clip");
  ok("LOD 初始 opacity=公式", Math.abs(r0 - logic.routesOpacity(s0)) <= 0.02 && Math.abs(d0 - logic.detailOpacity(s0)) <= 0.02,
    `s=${s0.toFixed(2)} routes ${r0.toFixed(3)} detail ${d0.toFixed(3)}`);
} catch (e) {
  ok("LOD 初始 opacity=公式", false, `style() 桥读取失败: ${e.message.slice(0, 60)}`);
}
await dzZoom();
try {
  const r1 = await opa(".routes-img"), d1 = await opa(".detail-clip");
  ok("LOD dz 拖缩后 opacity=公式", Math.abs(r1 - logic.routesOpacity(dzS)) <= 0.02 && Math.abs(d1 - logic.detailOpacity(dzS)) <= 0.02,
    `s->${dzS.toFixed(3)} routes ${r1.toFixed(3)} detail ${d1.toFixed(3)}`);
} catch (e) {
  ok("LOD dz 拖缩后 opacity=公式", false, `读取失败: ${e.message.slice(0, 60)}`);
}
// 双击还原=裸触双击+探针断言（dz 后 s≈3.45>s0×1.6 → dblTapTarget 回 s0 分支；round-24/25
// 两次实证 end-dbl 目标 s=1.8034=s0、ro/dO 为公式值）。断言读探针上报的目标意图值而非 DOM：
// 动画 setInterval 帧此环境不落地（见块头），DOM 层 opacity 恒 0/1 测不了
try {
  await pgeo.touchstart({ touches: [tt(1, px, py)], changedTouches: [tt(1, px, py)] });
  await pgeo.touchend({ touches: [], changedTouches: [tt(1, px, py)] });
  await pgeo.touchstart({ touches: [tt(2, px, py)], changedTouches: [tt(2, px, py)] });
  await pgeo.touchend({ touches: [], changedTouches: [tt(2, px, py)] });
  await sleep(400); // 探针在 startAnim 入口同步写，无需等动画收敛
  const p = (await page.data()).wxsProbe || {};
  const rT = logic.routesOpacity(p.s || 0), dT = logic.detailOpacity(p.s || 0);
  ok("LOD 双击还原目标=公式（探针）",
    p.phase === "end-dbl" && Math.abs((p.s || 0) - s0) <= 0.01 &&
    Math.abs((p.ro || 0) - rT) <= 0.02 && Math.abs((p.dO || 0) - dT) <= 0.02,
    `phase=${p.phase} s=${(p.s || 0).toFixed(4)} (s0=${s0.toFixed(4)}) ro=${p.ro} dO=${p.dO}`);
} catch (e) {
  ok("LOD 双击还原目标=公式（探针）", false, `失败: ${e.message.slice(0, 60)}`);
}

// 8) L2 瓦片挂载/淡入/prune 链路：初始零挂载 → onMapSettle（视口对准足迹区中心，
//    s=3.5 落 L2 带）挂载 → bindload 置 tileOn → .tile-in class（Leaflet
//    fadeAnimation 同构）→ 出区清空（prune 语义核心）。onMapSettle 走 page.callMethod
//    （index 页桥未实证过；trip 页 round-28b 整体失效先例——失效/无效果则退化
//    setData 等价路径：onMapSettle 的 setData 目标=tiles+裁剪后 tileOn，bindload
//    链路本身不受桥影响）。去重/裁剪纯函数语义已在 test-map 覆盖，此处钉 DOM 链路
try {
  await mp.reLaunch("/pages/index/index");
  await sleep(2500);
  const wpage = await mp.currentPage();
  if (wpage) page = wpage;
  const wd = await page.data();
  const tiles0 = await page.$$(".tile-img");
  ok("瓦片初始零挂载", wd.tiles.length === 0 && tiles0.length === 0,
    `${wd.tiles.length} data / ${tiles0.length} DOM`);
  // 视口中心对准足迹区中心（viewBox 700+90=79% x / 170+60=46% y）：逆推 tx/ty
  const fs = 3.5;
  const fx = 0.79 * wd.mapW, fy = 0.46 * wd.mapH;
  const settle = { tx: wd.areaW / 2 - fx * fs, ty: wd.areaH / 2 - fy * fs, s: fs };
  const want = logic.regionTiles(settle.tx, settle.ty, settle.s, wd.areaW, wd.areaH, wd.mapW, wd.mapH);
  let viaCallMethod = false;
  try {
    await page.callMethod("onMapSettle", settle);
    await sleep(300);
    viaCallMethod = (await page.data()).tiles.length === want.length && want.length > 0;
  } catch (e) { /* 桥失效 → 等价路径 */ }
  if (!viaCallMethod) {
    await page.setData({ tiles: want, tileOn: {} });
    await sleep(300);
  }
  const tiles1 = await page.$$(".tile-img");
  ok(`瓦片挂载（${viaCallMethod ? "callMethod" : "setData 等价"}）`,
    tiles1.length === want.length && want.length > 0, `${tiles1.length}/${want.length}`);
  // bindload 链路：image 解码完成后 onTileLoad 置 tileOn → class tile-in 淡入
  await sleep(1200);
  const wd1 = await page.data();
  const loadedCnt = want.filter((t) => wd1.tileOn[t.k]).length;
  const inCls = await page.$$(".tile-img.tile-in");
  ok("瓦片 bindload 置位 tileOn", loadedCnt === want.length, `${loadedCnt}/${want.length}`);
  ok("瓦片 .tile-in 淡入 class", inCls.length === want.length, `${inCls.length}/${want.length}`);
  // 出区（tx 拉到地图右缘外=视口内地图坐标全负）→ regionTiles 返 [] → 节点删净
  const away = { tx: wd.mapW, ty: 0, s: fs };
  const want2 = logic.regionTiles(away.tx, away.ty, away.s, wd.areaW, wd.areaH, wd.mapW, wd.mapH);
  if (viaCallMethod) {
    await page.callMethod("onMapSettle", away);
  } else {
    await page.setData({ tiles: want2, tileOn: {} });
  }
  await sleep(300);
  const tiles2 = await page.$$(".tile-img");
  ok("瓦片出区清空（prune）", want2.length === 0 && tiles2.length === 0,
    `want ${want2.length} / DOM ${tiles2.length}`);
} catch (e) {
  ok("瓦片淡入链路", false, `失败: ${e.message.slice(0, 60)}`);
}

// 9) trip 页渲染实测（navigateTo 实走页面栈）：trip.js String(id) 查 articles 落地、
//    head 区字段渲染、块数量与文字闭合。p 块已 text 组件直插（rich-text 退役）：
//    round-27 时代 text() 读不进 rich-text 内部（24 段恒 0），text 化后正文可读，
//    数量+首段全文双断言；h1 同配方。trip 块放最后，收尾 reLaunch 复位
try {
  const { createRequire } = await import("node:module");
  const DB = createRequire(import.meta.url)("../miniprogram/data/articles.js");
  await mp.navigateTo("/pages/trip/trip?id=" + DB.trips[0].id);
  await sleep(1500);
  const tp = await mp.currentPage();
  ok("trip 页落地", tp && tp.path === "pages/trip/trip", tp && tp.path);
  const tripData = await tp.data();
  ok("trip 数据挂上", !!tripData.trip && String(tripData.trip.title).length > 0,
    tripData.trip ? tripData.trip.title : "trip=null（reLaunch 静默退出路径）");
  const titleEl = await tp.$(".head-title");
  const titleTxt = titleEl ? await titleEl.text() : "";
  ok("trip head 标题渲染", titleTxt === tripData.trip.title, `"${titleTxt}"`);
  const paras = await tp.$$(".para");
  const pBlocks = (tripData.trip.blocks || []).filter((b) => b.t === "p");
  ok("trip p 块数量", paras.length === pBlocks.length, `${paras.length}/${pBlocks.length}`);
  // 正文文字级断言（text 化 2026-11-26 后 text() 可读，.h1-x 先例同配方；rich-text
  // 时代 24 段恒 0 读不进）：wx:for 顺序渲染保证 blocks 过滤序=DOM 序，比首段全文
  const pFirst = paras[0] ? await paras[0].text() : "";
  ok("trip 正文首段文字渲染", pFirst === pBlocks[0].x, `"${pFirst.slice(0, 24)}"`);
  // li 清单与图注同配方补文字级覆盖：li-x 是 text 插值（保底可读）；fig-cap 是
  // view 直插——text() 对 view 内文本读取此前未实证，断言红了即撤回存在性
  const liBlocks = (tripData.trip.blocks || []).filter((b) => b.t === "li");
  if (liBlocks.length) {
    const liFirst = await tp.$(".li-x");
    const liTxt = liFirst ? await liFirst.text() : "";
    const expectLi = (liBlocks[0].lead ? liBlocks[0].lead + "：" : "") + liBlocks[0].x;
    ok("trip li 首条文字渲染", liTxt === expectLi, `"${liTxt.slice(0, 24)}"`);
  }
  const figCapEl = await tp.$(".fig-cap");
  const capTxt = figCapEl ? await figCapEl.text() : "";
  const firstFigBlock = (tripData.trip.blocks || []).find((b) => b.t === "img" || b.t === "video");
  ok("trip 首条图注文字渲染",
    capTxt === ((firstFigBlock.t === "img" ? firstFigBlock.alt : firstFigBlock.cap) || ""),
    `"${capTxt.slice(0, 24)}"`);
  const h1s = await tp.$$(".h1-x");
  const h1Blocks = (tripData.trip.blocks || []).filter((b) => b.t === "h1");
  ok("trip h1 小节标题渲染",
    h1s.length === h1Blocks.length && h1Blocks.length > 0 && (await h1s[0].text()) === h1Blocks[0].x,
    `${h1s.length}/${h1Blocks.length} 首个 "${h1Blocks[0] ? h1Blocks[0].x : ""}"`);
  const figs = await tp.$$(".fig");
  // fig DOM 数=媒体块数−入组图数+组数（相邻 img 合并 gallery section，video 不入组）
  const mediaBlocks = (tripData.trip.blocks || []).filter((b) => b.t === "img" || b.t === "video").length;
  const gals = (tripData.sections || []).filter((s) => s.t === "gallery");
  const galImgs = gals.reduce((n, s) => n + s.imgs.length, 0);
  ok("trip fig 数量(块-入组+组)", figs.length === mediaBlocks - galImgs + gals.length,
    `${figs.length}/${mediaBlocks - galImgs + gals.length}`);
  // 点按播放链路（callMethod 走逻辑层真链路）：video 是原生组件，金边篇同屏 5 个视频
  // 全量挂载=5 个媒体上下文——占位图零挂载起手 → 点按挂 1 个 → 播完/出错卸载回占位
  const vCount = (tripData.trip.blocks || []).filter((b) => b.t === "video").length;
  const covers0 = await tp.$$(".fig-video-cover");
  ok("trip 视频零挂载起手", vCount > 0 && covers0.length === vCount,
    `${covers0.length} cover / ${vCount} video 块`);
  try {
    // 真链路：Element.tap() 实走 bindtap→playVideo→dataset.idx→setData→wx:if。
    // callMethod 桥在本环境对 trip 页整体失效（连老方法 onShareAppMessage 都报
    // not a function，round-28b 实锤），卸载断言改走 page.setData({playing:{}})——
    // 与 onVideoDone 的 setData 目标等价、wx:if 链路同款；bindended 真播放结束留真机
    await covers0[0].tap();
    let vids1 = [], covers1 = [];
    for (let i = 0; i < 6; i++) {
      await sleep(250);
      vids1 = await tp.$$(".fig-video");
      covers1 = await tp.$$(".fig-video-cover");
      if (vids1.length + covers1.length !== vCount) break; // 状态翻转中
    }
    // 容忍 binderror 快速失败路径（远端 mp4 不可达时 error→onVideoDone 回占位，
    // 同样证明事件→卸载链路通）：vids+covers 恒守恒
    ok("trip 点按挂载 video（事件链路）",
      vids1.length === 1 && covers1.length === vCount - 1,
      `${vids1.length} video / ${covers1.length} cover`);
    await tp.setData({ playing: {} });
    await sleep(400);
    const vids2 = await tp.$$(".fig-video");
    const covers2 = await tp.$$(".fig-video-cover");
    ok("trip 卸载回占位", vids2.length === 0 && covers2.length === vCount,
      `${vids2.length} video / ${covers2.length} cover`);
    // 图集预览挂点（wx.previewImage 微信官方标配，previewFig+gallery）：tap 真链路
    // 留真机——previewImage 原生全屏浮层 automator 无法关闭，弹出会挡后续断言；
    // CI 钉数据与挂点：gallery=img 块按序 src（onLoad 预收集）、fig-img 挂 tap
    const imgCount = (tripData.trip.blocks || []).filter((b) => b.t === "img").length;
    const gallery = tripData.gallery || [];
    const figImgs = await tp.$$(".fig-img");
    ok("trip 图集 gallery=img 块按序",
      gallery.length === imgCount && imgCount > 0 && gallery.every((u, i) => (tripData.trip.blocks.filter((b) => b.t === "img")[i] || {}).src === u),
      `${gallery.length}/${imgCount} 首个 ${gallery[0] ? gallery[0].slice(-24) : "无"}`);
    ok("trip fig-img 预览挂点", figImgs.length === imgCount, `${figImgs.length}/${imgCount}`);
    // 横滑图集（微信图集交互惯例）：相邻 img 运行时合并 gallery section（数据
    // 正本不动）。滑动真链路留真机（swiper 原生组件手势，合成 touch 不进原生
    // 组件——round-24/25 结论），CI 钉派生数据+swiper/徽标挂载+计数初值 1/N
    ok("trip 图集分组数据",
      gals.every((s) => s.imgs.length >= 2 && s.imgs.every((im) => im.src && im.blockIdx !== undefined)),
      `${gals.length} 组 ${galImgs} 图`);
    const swipers = await tp.$$(".fig-swiper");
    const counts = await tp.$$(".fig-count");
    const c0 = counts[0] ? await counts[0].text() : "";
    ok("trip swiper+计数徽标挂载",
      swipers.length === gals.length && counts.length === gals.length,
      `${swipers.length} swiper / ${counts.length} count / ${gals.length} 组`);
    ok("trip 图集计数初值", gals.length === 0 || c0 === `1/${gals[0].imgs.length}`, `"${c0}"`);
    // 状态→渲染翻面（galCur key=section 序，wxml galCur[index]）：setData 等价路径
    // 钉徽标+图注随 current 切换——onGalSwipe 只在真人滑动时写，合成手势不进
    // swiper 原生组件（round-24/25 结论），滑动真链路留真机，同 playing/imgFail
    // 哲学；末尾复位防污染后续断言。key 用 sections.findIndex 不是 gals 序号
    if (gals.length > 0) {
      let galFig = null;
      for (const f of await tp.$$(".fig")) {
        if (await f.$(".fig-swiper")) { galFig = f; break; }
      }
      const galSec0 = tripData.sections.findIndex((s) => s.t === "gallery");
      await tp.setData({ galCur: { [galSec0]: 1 } });
      let cnt1 = "", cap1 = "";
      for (let i = 0; i < 6; i++) {
        await sleep(250);
        cnt1 = await (await galFig.$(".fig-count")).text();
        cap1 = await (await galFig.$(".fig-cap")).text();
        if (cnt1 === "2/2") break; // 翻面即出循环
      }
      ok("trip 图集翻面（galCur→徽标+图注）",
        cnt1 === "2/2" && cap1 === gals[0].imgs[1].alt,
        `"${cnt1}" "${cap1.slice(0, 12)}"`);
      await tp.setData({ galCur: {} });
    }
    // 图失败重试链路（图源 GitHub Pages 国内不稳）：binderror→imgFail 走 setData
    // 等价路径（真实网络错误 IDE 无法稳定注入，与 playing 卸载同哲学）；tap 重试走
    // 真事件 Element.tap→bindtap→retryImg→重挂 image。钉双条件 imgFail["0"]===false
    // 且 .fig-img 回归——单看 DOM 分不出「retryImg 没跑」（原值 true+占位原样）与
    // 「重试后 binderror 复发」，data+DOM 双翻面才算链路通；tap 后 retryImg 写
    // imgFail[idx]=false 即天然干净态，无需清理步骤。注入键=首个 img 块的真实
    // block index（imgFail 按块 index 寻址，块 0 常是文字块，钉 0 必空翻）
    const imgIdx = tripData.trip.blocks.findIndex((b) => b.t === "img");
    await tp.setData({ imgFail: { [imgIdx]: true } });
    let fails1 = [], imgs1 = [];
    for (let i = 0; i < 6; i++) {
      await sleep(250);
      fails1 = await tp.$$(".fig-fail");
      imgs1 = await tp.$$(".fig-img");
      if (fails1.length === 1) break; // 翻面即出循环（fails+imgs 是恒等式不作判据）
    }
    ok("trip 图失败占位（数据链路）",
      fails1.length === 1 && imgs1.length === imgCount - 1 && imgCount > 0,
      `${fails1.length} fail / ${imgs1.length} img / ${imgCount}`);
    if (fails1.length === 1) {
      await fails1[0].tap(); // 真事件：bindtap→retryImg→dataset.idx→setData→重挂
      let imgs2 = [], failVal = null;
      for (let i = 0; i < 6; i++) {
        await sleep(250);
        imgs2 = await tp.$$(".fig-img");
        failVal = (await tp.data()).imgFail[imgIdx];
        if (imgs2.length === imgCount && failVal === false) break;
      }
      ok("trip 图点按重试（事件链路）",
        imgs2.length === imgCount && failVal === false,
        `imgFail=${JSON.stringify(failVal)} img=${imgs2.length}/${imgCount}`);
    }
  } catch (e) {
    ok("trip 点按播放链路", false, `失败: ${e.message.slice(0, 60)}`);
  }
  // 文末「下一篇」卡（goNext 就地换篇，内容型小程序标配）：tap 真事件走
  // bindtap→goNext→loadTrip（bindtap 非 callMethod 桥，video 块同款真链路）——
  // 本篇由 trips[0] 进入，next 环形序=trips[1]；断言 data 与 head 标题双翻面
  try {
    const nextEl = await tp.$(".next-card");
    const expectNext = DB.trips[1 % DB.trips.length];
    ok("trip 下一篇卡渲染", !!nextEl && !!tripData.next && String(tripData.next.id) === String(expectNext.id),
      tripData.next ? `data.next.id=${tripData.next.id}` : "next=null");
    if (nextEl) {
      await nextEl.tap();
      await sleep(900);
      const tp2 = await mp.currentPage();
      const head2 = await (await tp2.$(".head-title")).text();
      const d2 = await tp2.data();
      ok("trip goNext 就地换篇（事件链路）",
        d2.trip.title === expectNext.title && head2 === expectNext.title, `"${head2}"`);
    }
  } catch (e) {
    ok("trip 下一篇链路", false, `失败: ${e.message.slice(0, 60)}`);
  }
  // 回顶浮钮（公众号文章页/TDesign BackTop 惯例，滚过一屏浮出+点按回顶）：
  // automator Page 无 scrollTo（实测原型清单 data/setData/callMethod/scrollTop/
  // windowProperty/send），滚动注入走 mp.evaluate(wx.pageScrollTo)——真滚动真
  // 触发 onPageScroll（round-28b 失效的是 callMethod 桥不是滚动链路），scrollTop()
  // 读回验收。duration:0 瞬移的 onPageScroll/setData 落地慢一拍（实测 3s 才稳），
  // 断言一律轮询不死等；index 页地图全屏无滚动空间，evaluate 滚动只对 trip 页有效
  try {
    await mp.evaluate(() => wx.pageScrollTo({ scrollTop: 0, duration: 0 }));
    await sleep(600);
    const bt0 = await tp.$(".back-top");
    ok("trip 回顶钮零起手", !bt0, bt0 ? "顶部仍见浮钮" : "");
    await mp.evaluate(() => wx.pageScrollTo({ scrollTop: 900, duration: 0 }));
    let bt1 = null;
    for (let i = 0; i < 8; i++) {
      await sleep(300);
      bt1 = await tp.$(".back-top");
      if (bt1) break;
    }
    ok("trip 滚过一屏浮出（onPageScroll 链路）", !!bt1, bt1 ? "" : "900px 未浮出");
    if (bt1) {
      await bt1.tap();
      let st = 999;
      for (let i = 0; i < 8; i++) {
        await sleep(300);
        st = await tp.scrollTop();
        if (st < 50) break;
      }
      ok("trip 点按回顶（scrollTop 读回）", st < 50, `scrollTop=${st}`);
    }
    await mp.evaluate(() => wx.pageScrollTo({ scrollTop: 0, duration: 0 }));
    await sleep(600);
  } catch (e) {
    ok("trip 回顶链路", false, `失败: ${e.message.slice(0, 60)}`);
  }
  // 品牌名回首页（分享卡冷启动落 trip 页栈里没有首页，回流断点修复）：goHome 分流
  // getCurrentPages().length——本断言 navigateTo 进入（栈有 index）走 navigateBack，
  // 断言页栈回 index；冷启动 reLaunch 分支留真机（automator 无法构造栈长 1 的落地态
  // 且 reLaunch 会清断言上下文）。放块末，回首页后由收尾 reLaunch 复位
  try {
    const kickerEl = await tp.$(".kicker");
    if (kickerEl) {
      await kickerEl.tap();
      await sleep(800);
      const hp = await mp.currentPage();
      ok("trip 品牌名回首页（事件链路）", hp && hp.path === "pages/index/index", hp && hp.path);
    }
  } catch (e) {
    ok("trip 品牌名回首页", false, `失败: ${e.message.slice(0, 60)}`);
  }
} catch (e) {
  ok("trip 页实测", false, `navigateTo/渲染失败: ${e.message.slice(0, 60)}`);
}
try { await mp.reLaunch("/pages/index/index"); } catch (e) {}

console.log(fail === 0 ? `布局回归 ${pass} 通过 / 0 失败` : `布局回归 ${pass} 通过 / ${fail} 失败`);
await mp.disconnect();
process.exit(fail === 0 ? 0 : 1);
