// 地图页布局回归（依赖微信开发者工具 automator，无工具时 SKIP 不红）：
// Canvas 2D 矢量地图架构（逻辑层手势状态机 + 每帧 ctx 重绘）下 DOM 断言收窄为
// 骨架/浮层/回中钮——标记/航线视觉全进 canvas，布局级断言退役（视觉参数与手势
// 数学的纯函数覆盖在 ci/test-map.mjs 沙盒）。automator 环境新红利：手势机在逻辑层，
// 合成 touch/evaluate 注入事件可真驱动手势状态机（旧 WXS 渲染层不可达）。
//  1) 页面骨架：.page 容器 + #map canvas 全屏铺底
//  2) canvas 物理分辨率 = 逻辑尺寸 × DPR（onReady node.width 赋值链路）
//  3) 初始视图 = logic.initialView 公式（evaluate 读 this._gesture.view() 真状态）
//  4) 浮层挂点：brand/stats 文案 + home-btn 热区（44px HIG）+ inner 不超外层
//  5) 手势注入真链路：拖拽平移/双击缩放/回中收敛，断言读手势机真视图
//  6) trip 页实测：navigateTo 落地 + head 渲染 + p/h1 文字级断言 + 块数量（原样保留）
// 坐标语义：automator Element 无 boundingClientRect；offset()=页面布局坐标，
// size()=布局宽高。页面实例属性（_areaW/_gesture）经 mp.evaluate 在 AppService
// 上下文直读；合成事件显式带 timeStamp（手势机按事件时间戳判双击/测速）。
// 用法：先起 IDE 自动化（cli.bat auto --project ... --auto-port 9421），
//       再 node ci/check-layout.mjs   （端口可 WXAUTO_PORT 覆盖）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { createRequire } from "node:module";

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
// reLaunch 重置页面状态：页面实例上的手势视图态（_gesture）与 data 跨 automator 连接
// 存活，上一次跑残留的放大/平移态会污染初始断言。reLaunch 实测干净重载（页面重载、
// 状态全复位）。trip 页也不必特殊处理——直接 reLaunch 回首页
try {
  await mp.reLaunch("/pages/index/index");
  await sleep(2500);
  const p2 = await mp.currentPage();
  if (p2) page = p2;
} catch (e) { console.log(`  reLaunch skip: ${e.message.slice(0, 60)}`); }
console.log(`page: ${page.path}`);

// 逻辑真源与数据正本：公式断言直接对 map-logic 纯函数，visited/trips 取 articles.js
const logic = (await import("file://" + path.join(ROOT, "..", "miniprogram", "pages", "index", "map-logic.js").split("\\").join("/"))).default;
const DB = createRequire(import.meta.url)("../miniprogram/data/articles.js");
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
// 1) 页面骨架：.page 容器 + #map canvas 全屏铺底（100vw/100vh 布局=视口）
const pageEl = await page.$(".page");
const cvEl = await page.$("#map");
ok("页面骨架 .page + #map canvas", !!pageEl && !!cvEl);

// 视口/手势状态在页面实例属性（零 setData 架构）：mp.evaluate 在 AppService 上下文
// 跑 getCurrentPages() 直读 this._areaW/_gesture——reLaunch 后 onReady 的 exec 异步
// 未齐时轮询重试，拿不到=FAIL（桥在线但页面初始化没跑完）
let W = null;
for (let i = 0; i < 10 && !W; i++) {
  W = await mp.evaluate(() => {
    const pg = getCurrentPages().find((p) => p.route === "pages/index/index");
    if (!pg || !pg._ctx || !pg._gesture) return null;
    const v = pg._gesture.view();
    return { areaW: pg._areaW, areaH: pg._areaH, dpr: pg._dpr, s0: v.s, tx0: v.tx, ty0: v.ty };
  });
  if (!W) await sleep(500);
}
ok("onReady 链路就绪（ctx+gesture+视图）", !!W);
if (W && cvEl) {
  const cr = await rect(cvEl);
  ok("canvas 全屏铺底",
    Math.abs(cr.w - W.areaW) <= 2 && Math.abs(cr.h - W.areaH) <= 2 && Math.abs(cr.x) <= 1 && Math.abs(cr.y) <= 1,
    `${cr.w.toFixed(0)}×${cr.h.toFixed(0)} vs ${W.areaW}×${W.areaH}`);

  // 2) canvas 物理分辨率 = 逻辑尺寸 × DPR（onReady 手动 node.width 赋值链路，
  //    矢量锐度的根基）：ctx.canvas.width 即物理位图宽（ctx.scale 只改坐标系不改
  //    位图），evaluate 同步直读零异步——CSS 尺寸=全屏铺底已由第 1 项钉死
  const np = await mp.evaluate(() => {
    const pg = getCurrentPages().find((p) => p.route === "pages/index/index");
    if (!pg || !pg._ctx || !pg._ctx.canvas) return null;
    return { bw: pg._ctx.canvas.width, bh: pg._ctx.canvas.height };
  });
  ok("canvas 位图=逻辑尺寸×DPR",
    !!np && Math.abs(np.bw - Math.round(W.areaW * W.dpr)) <= 1 && Math.abs(np.bh - Math.round(W.areaH * W.dpr)) <= 1,
    np ? `${np.bw}×${np.bh} vs round(${W.areaW}×${W.dpr})` : "ctx 就绪探测无回");

  // 3) 初始视图 = initialView 公式（configure 注入与手势机内部状态同源）
  const want0 = logic.initialView(DB.visited, logic.MAP_W, logic.MAP_H, W.areaW, W.areaH);
  ok("初始视图=initialView 公式",
    Math.abs(W.s0 - want0.s0) <= 0.01 && Math.abs(W.tx0 - want0.tx) <= 1 && Math.abs(W.ty0 - want0.ty) <= 1,
    `s=${W.s0.toFixed(3)}/${want0.s0.toFixed(3)} tx=${W.tx0.toFixed(1)} ty=${W.ty0.toFixed(1)}`);
}

// 4a) home-btn 热区 + inner 不超出（flex 居中不变式）
const hbEl = await page.$(".home-btn");
if (hbEl) {
  const hr = await rect(hbEl);
  const ir = await rect(await page.$(".home-btn-inner"));
  ok("home-btn ≥43", hr.h >= 43, `${hr.h.toFixed(1)} × ${hr.w.toFixed(1)}`);
  ok("inner 在热区内", ir.h <= hr.h + 0.5 && ir.h >= 24, `inner ${ir.h.toFixed(1)} ≤ outer ${hr.h.toFixed(1)}`);
} else {
  ok("home-btn ≥43", false, "挂点丢失（桥半死或 wxml 缺 .home-btn）");
  ok("inner 在热区内", false, "");
}

// 4b) 浮层挂点齐：brand（无淡入）+ 首屏淡入（home-btn/stats；canvas 全屏铺底后
//    .map-canvas 挂点随位图方案退役）
const brandEl = await page.$(".brand");
ok("brand 挂点", !!brandEl, brandEl ? "" : "wxml 挂点丢失");
for (const sel of [".home-btn", ".stats"]) {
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

// 5) 手势注入真链路（Canvas 架构新红利：手势状态机在逻辑层，automator 合成事件可真驱动。
//    旧 WXS 渲染层时代合成 touch 进不了手势，动画帧不落 DOM——两者都随 WXS 退役）：
//    事件统一经 mp.evaluate 调页面实例 onMapTouchXxx（wxml 绑定→页面方法→手势机的
//    wxml→逻辑层一跳已由 test-map 第 7 节静态钉住），注入对象显式带 timeStamp——
//    手势机按事件时间戳判双击窗口（DOUBLE_TAP_MS=300）/尾采样测速（FLING.winMs=50），
//    automator 合成事件不带 timeStamp 时 NaN 速度会被 flingStart 吞掉，显式注入消除歧义。
//    断言读 this._gesture.view() 真视图（零 setData 架构下这是唯一真源），
//    期望值用 map-logic 纯函数同式复算
const px = W ? W.areaW / 2 : 200, py = W ? W.areaH * 0.9 : 600; // 屏幕下方远离标记热区
async function gv() {
  return mp.evaluate(() => {
    const pg = getCurrentPages().find((p) => p.route === "pages/index/index");
    return pg && pg._gesture ? pg._gesture.view() : null;
  });
}
// evaluate 闭包不序列化——事件对象在 AppService 内现场构造，参数全部走字面量
async function inj(kind, ts, id, x, y) {
  await mp.evaluate((k, t, i, ax, ay) => {
    const pg = getCurrentPages().find((p) => p.route === "pages/index/index");
    if (!pg || !pg._gesture) return;
    const ev = (ids, xs, ys) => ({ touches: ids.map((v, n) => ({ identifier: v, pageX: xs[n], pageY: ys[n] })), changedTouches: [{ identifier: i, pageX: ax, pageY: ay }], timeStamp: t });
    if (k === "start") pg.onMapTouchStart(ev([i], [ax], [ay]));
    else if (k === "move") pg.onMapTouchMove(ev([i], [ax], [ay]));
    else pg.onMapTouchEnd({ touches: [], changedTouches: [{ identifier: i, pageX: ax, pageY: ay }], timeStamp: t });
  }, kind, ts, id, x, y);
}
// 5a) 单指拖拽平移：下→10 步 move→末点静置两采样（相隔 80ms > FLING.winMs=50，
//     h0/h1 同点同轴 → velocityFrom 归零 → 抬手不触发惯性滑）→抬。
//     期望值 = clamp(初值+Σd, bounds)——rubberClamp 界内段恒等；竖屏 cover 下 ty 界
//     常为 [0,0]（地图高恰好铺满），越界轴靠释放回弹收敛，clamp 复算天然覆盖两种情况
try {
  const v0g = await gv();
  const sxs = px - 90, sys = py, exs = px + 60, eys = py - 110; // Δ=(+150,−110)
  let tsg = 1000;
  await inj("start", tsg, 1, sxs, sys);
  for (let i = 1; i <= 10; i++) {
    tsg += 16;
    await inj("move", tsg, 1, sxs + (exs - sxs) * i / 10, sys + (eys - sys) * i / 10);
  }
  tsg += 80; // 静置采样 1：与上一动点相隔 80ms，速度窗断链
  await inj("move", tsg, 1, exs, eys);
  tsg += 80; // 静置采样 2：h0/h1 落在这两条，dt>winMs → 速度 0
  await inj("move", tsg, 1, exs, eys);
  await inj("end", tsg + 120, 1, exs, eys);
  await sleep(500); // ANIM 收敛余量
  const v1g = await gv();
  const bg = logic.bounds(v0g.s, { mapW: logic.MAP_W, mapH: logic.MAP_H, areaW: W.areaW, areaH: W.areaH });
  const wx = logic.clamp(v0g.tx + (exs - sxs), bg.x[0], bg.x[1]);
  const wy = logic.clamp(v0g.ty + (eys - sys), bg.y[0], bg.y[1]);
  ok("手势:拖拽平移 tx/ty",
    v1g && v0g && Math.abs((v1g.s - v0g.s)) <= 0.001 &&
    Math.abs(v1g.tx - wx) <= 2 && Math.abs(v1g.ty - wy) <= 2,
    `Δt(${(v1g.tx - v0g.tx).toFixed(1)},${(v1g.ty - v0g.ty).toFixed(1)}) vs 期望(${(wx - v0g.tx).toFixed(1)},${(wy - v0g.ty).toFixed(1)})`);
} catch (e) {
  ok("手势:拖拽平移 tx/ty", false, `失败: ${e.message.slice(0, 60)}`);
}
// 5b) 双击缩放：同点两击 <300ms/40px → dblTapTarget 分支真走（tap slop 通过后
//     lastTap 窗口判双击），锚定放大到 min(s0×2, maxS)——期望值 anchorZoom 同式复算
try {
  const vb = await gv();
  const t0 = 5000;
  await inj("start", t0, 1, px, py);
  await inj("end", t0 + 60, 1, px, py);
  await inj("start", t0 + 180, 2, px, py);
  await inj("end", t0 + 240, 2, px, py);
  await sleep(700); // ANIM 300ms 收敛 + 余量
  const va = await gv();
  const ns = logic.dblTapTarget(vb.s, vb.s, logic.SCALE_MAX);
  const z = logic.anchorZoom(vb.tx, vb.ty, ns / vb.s, px, py);
  const b = logic.bounds(ns, { mapW: logic.MAP_W, mapH: logic.MAP_H, areaW: W.areaW, areaH: W.areaH });
  ok("手势:双击缩放锚定",
    va && Math.abs(va.s - ns) <= 0.01 &&
    Math.abs(va.tx - logic.clamp(z.tx, b.x[0], b.x[1])) <= 2 && Math.abs(va.ty - logic.clamp(z.ty, b.y[0], b.y[1])) <= 2,
    `s ${vb.s.toFixed(3)}→${va ? va.s.toFixed(3) : "?"} (期望 ${ns.toFixed(3)})`);
} catch (e) {
  ok("手势:双击缩放锚定", false, `失败: ${e.message.slice(0, 60)}`);
}
// 5c) 回中收敛：onHomeTap 真链路（Element.tap 合成只发生在逻辑层，home-btn 实测
//     可走 tap——旧 WXS 时代哑的结论随架构退役；callMethod 兜底同一页面方法），
//     ANIM 后视图回 configure 注入的初值
try {
  if (W) {
    let homeEl = await page.$(".home-btn");
    if (homeEl) await homeEl.tap();
    else await page.callMethod("onHomeTap");
    let vh = null;
    for (let i = 0; i < 8; i++) {
      await sleep(250);
      vh = await gv();
      if (vh && Math.abs(vh.tx - W.tx0) <= 1 && Math.abs(vh.ty - W.ty0) <= 1 && Math.abs(vh.s - W.s0) <= 0.005) break;
    }
    ok("手势:回中收敛到初值",
      !!vh && Math.abs(vh.tx - W.tx0) <= 1 && Math.abs(vh.ty - W.ty0) <= 1 && Math.abs(vh.s - W.s0) <= 0.005,
      vh ? `(${vh.tx.toFixed(1)},${vh.ty.toFixed(1)},${vh.s.toFixed(3)}) vs (${W.tx0.toFixed(1)},${W.ty0.toFixed(1)},${W.s0.toFixed(3)})` : "无视图");
  }
} catch (e) {
  ok("手势:回中收敛到初值", false, `失败: ${e.message.slice(0, 60)}`);
}
// 6) trip 页渲染实测（navigateTo 实走页面栈）：trip.js String(id) 查 articles 落地、
//    head 区字段渲染、块数量与文字闭合。p 块已 text 组件直插（rich-text 退役）：
//    round-27 时代 text() 读不进 rich-text 内部（24 段恒 0），text 化后正文可读，
//    数量+首段全文双断言；h1 同配方。trip 块放最后，收尾 reLaunch 复位
try {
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
