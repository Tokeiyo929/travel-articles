// 地图页门禁（Canvas 瓦片地形方案，纯 Node 零依赖，不依赖微信开发者工具）：
//   0 加载与 wx 清扫——logic/gesture/draw/map-geo 四模块 Node 直载成功即无顶层 wx 依赖，
//     源码级再扫一遍 wx.* 调用（index.js 有 wx 是页面职责，不在清扫名单）
//   1 map-logic 纯函数单测（bounds/橡皮筋/惯性规划/缓动/锚点/初始视图/瓦片档位）
//   2 map-gesture JS 沙盒手势模拟（注入时钟+帧调度：拖动/点按/双击/惯性/橡皮筋/
//     捏合锚点/双指轻点/双击拖动缩放/回中/动画中断）
//   3 map-draw mock ctx 结构校验（图层顺序：海色→瓦片→经纬网→航线/分带淡出/航线生长）
//   4 map-geo 数据形状校验（航线 7 元组量化整数域）
//   5 build.js 常量与 map-logic 真源一致性（MAP_W/MAP_H/LAT_TOP/LAT_BOTTOM）
//   6 旧管线退役清扫（wxs/瓦片/SVG 资产/旧 ci 脚本零残留）
//   7 页面接线静态断言（wxml catch 绑定/js require 与手势转发）
//   8 单帧驱动器合流（map-frame 假 rAF 沙盒：波纹节流/帧回调合流让位/cancel/stop 续跑）
// 手感调参只动 map-logic.js 顶部常数，门禁断的是行为不是常数（常数变化不需改门禁）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url); // 小程序模块是 CJS（module.exports），.mjs 门禁经 createRequire 直载
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MP = path.join(ROOT, "miniprogram");
const IDX = path.join(MP, "pages", "index");

const logic = require(path.join(IDX, "map-logic.js"));

// 回滚态兼容垫片（红绿验证专用，四文件全新时一个不生效）：单独回滚某个实现文件
// 跑门禁时，旧实现消费的已退役接口在这里降级补齐，让差距以断言红呈现而不是崩溃。
//   - 旧 map-draw.drawStatic 消费 logic.terrainAlpha（瓦片化已删）→ 恒 0=地形全透
//   - 旧 map-draw.drawLand 消费 geo().world（矢量陆地已退役）→ 空数组=不画陆地
//   - 旧 map-logic 无 TILES/tileLevel/tileRows/tileRange（瓦片档位纯函数门禁直调）
//     → 恒 min 档/2 行/全图范围桩，§1/§3/§14 相关断言如期红
//   - 旧 map-logic 无 STREET/wrap 三件套（横向无限流+街道档新增；新 map-draw
//     顶层读 STREET.zMin）→ STREET 常量壳 + 恒无 wrap 桩（wrapPeriod→∞、
//     normalizeX/nearestCopyX 恒等），§1/§2/§3/§14 相关断言如期红；
//     streetYRange/mercYF/mercLat 不打桩——z=2 档不进街道路径，运行时零触达，
//     断言处 typeof 守卫抓红（打互逆桩反而让 mercYF 逆断言假绿）
if (typeof logic.terrainAlpha !== "function") logic.terrainAlpha = function () { return 0; };
if (!logic.TILES) {
  logic.TILES = { min: 2, max: 5, size: 256, latTop: 83, latBottom: -60 };
  logic.tileLevel = function () { return logic.TILES.min; };
  logic.tileRows = function () { return 2; };
  logic.tileRange = function (z) { return { x0: 0, x1: Math.pow(2, z) - 1, y0: 0, y1: logic.tileRows() - 1 }; };
}
if (!logic.STREET) logic.STREET = { zMin: 6, zMax: 16, slabs: [] };
if (typeof logic.wrapPeriod !== "function") logic.wrapPeriod = function () { return Infinity; };
if (typeof logic.normalizeX !== "function") logic.normalizeX = function (x) { return x; };
if (typeof logic.nearestCopyX !== "function") logic.nearestCopyX = function (x) { return x; };

const { createGesture } = require(path.join(IDX, "map-gesture.js"));
const draw = require(path.join(IDX, "map-draw.js"));
const GEO = require(path.join(MP, "data", "map-geo.js"));
const GEO_HAS_WORLD = GEO.world !== undefined; // 垫片改写前抓原值（§4 退役断言用真值）
if (typeof draw.geo === "function" && draw.geo().world === undefined) draw.geo().world = [];

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; console.log(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}
function near(a, b, eps) { return Math.abs(a - b) <= eps; }
function sec(name) { console.log(`\n[${name}]`); }
const readSrc = (p) => fs.readFileSync(p, "utf8");

// ---- 0 加载与 wx 清扫 ------------------------------------------------------
sec("0 加载与 wx 清扫");
{
  ok("四模块 require 成功（无顶层 wx 依赖）",
    !!logic && typeof createGesture === "function" && typeof draw.drawFrame === "function"
      && Array.isArray(GEO.routes));
  for (const f of ["map-logic.js", "map-gesture.js", "map-draw.js", "map-frame.js"].map((n) => path.join(IDX, n))
      .concat([path.join(MP, "data", "map-geo.js")])) {
    // map-draw 侧 wx.createOffscreenCanvas 是标签文本位图（R20）的合法离屏调用：
    // 函数体内延迟触达、顶层零副作用，require 仍不碰 wx；清扫只豁免这一个调用
    const banned = f.endsWith("map-draw.js")
      ? /\bwx\.(?!createOffscreenCanvas\b)[a-zA-Z_$]/
      : /\bwx\.[a-zA-Z_$]/;
    ok(`${path.relative(MP, f)} 源码无 wx.* 调用`, !banned.test(readSrc(f)));
  }
}

// ---- 1 map-logic 纯函数单测 -------------------------------------------------
sec("1 map-logic 纯函数");
{
  ok("clamp 三边界", logic.clamp(5, 0, 3) === 3 && logic.clamp(-1, 0, 3) === 0 && logic.clamp(1, 0, 3) === 1);
  ok("band 三段", logic.band(1, 2, 3) === 0 && logic.band(2.5, 2, 3) === 0.5 && logic.band(4, 2, 3) === 1);
  ok("routesOpacity 淡出带", logic.routesOpacity(1) === 1 && logic.routesOpacity(2.3) === 1
    && logic.routesOpacity(2.55) === 0.5 && logic.routesOpacity(2.8) === 0 && logic.routesOpacity(4) === 0);

  const D = { mapW: logic.MAP_W, mapH: logic.MAP_H, areaW: 375, areaH: 667 };
  const b1 = logic.bounds(1, D);
  ok("bounds s=1 x 无界（横向无限流，拖动惯性永不撞 x 墙）",
    b1.x[0] === -Infinity && b1.x[1] === Infinity, JSON.stringify(b1.x));
  ok("bounds 内容矮于视口 y 居中（正 ty 下移）", b1.y[0] === (667 - 500) / 2 && b1.y[0] === b1.y[1], JSON.stringify(b1.y));
  const b2 = logic.bounds(2, D);
  ok("bounds s=2 x 无界+y 界", b2.x[0] === -Infinity && b2.x[1] === Infinity
    && b2.y[0] === -(logic.MAP_H * 2 - 667) && b2.y[1] === 0);
  ok("wrap 三件套（周期/归一窗 [−P,0)/最近副本）", (() => {
    const P = logic.wrapPeriod(2);                       // 1000·2 = 2000
    return P === logic.MAP_W * 2
      && logic.normalizeX(0, P) === -P && logic.normalizeX(-0.5, P) === -0.5
      && logic.normalizeX(-P - 0.5, P) === -0.5 && logic.normalizeX(P + 0.5, P) === -P + 0.5
      && logic.nearestCopyX(-1950, -100, P) === 50       // 缝线右侧点折回参照所在那份
      && logic.nearestCopyX(50, -1950, P) === -1950;
  })());

  ok("bboxOverlap 相交/分离/邻接（touch 即算）", logic.bboxOverlap([0, 0, 10, 10], [5, 5, 20, 20])
    && !logic.bboxOverlap([0, 0, 10, 10], [11, 11, 20, 20])
    && logic.bboxOverlap([0, 0, 10, 10], [10, 0, 20, 5]));

  ok("rubberOffset 界内为 0、界外阻尼、收敛上限", logic.rubberOffset(0, 375) === 0
    && logic.rubberOffset(100, 375) > 0 && logic.rubberOffset(100, 375) < 100
    && logic.rubberOffset(100000, 375) < 375);
  ok("rubberClamp 界内恒等", logic.rubberClamp(-5, -10, 0, 375) === -5);
  ok("rubberClamp 界外阻尼", logic.rubberClamp(100, 0, 0, 375) > 0 && logic.rubberClamp(100, 0, 0, 375) < 100);

  const az = logic.anchorZoom(-100, -50, 2, 200, 300);
  ok("anchorZoom 锚点地图点不动", near((200 - az.tx) / 2, 300, 1e-9) && near((300 - az.ty) / 2, 350, 1e-9));
  const pa = logic.pinchAnchor(314.84, 224.9, 120, 300, 4);
  ok("pinchAnchor 起手地图点锁定新中心", near((120 - pa.tx) / 4, 314.84, 1e-9) && near((300 - pa.ty) / 4, 224.9, 1e-9));

  const s0v = 1.334;
  ok("dblTapTarget 阶梯放大（每击 ×2）", logic.dblTapTarget(1.334, s0v, 4096) === 2.668 && logic.dblTapTarget(2.668, s0v, 4096) === 5.336);
  ok("dblTapTarget 越阶封顶 maxS 不越阶", logic.dblTapTarget(2048, s0v, 4096) === 4096);
  ok("dblTapTarget 已到 maxS 回 s0", logic.dblTapTarget(4096, s0v, 4096) === s0v);
  ok("dblTapTarget 小上限封顶", logic.dblTapTarget(1.334, 1.334, 1.5) === 1.5);
  ok("tapDragFactor 128px=1 档", Math.abs(logic.tapDragFactor(128) - 2) < 1e-12
    && logic.tapDragFactor(0) === 1 && Math.abs(logic.tapDragFactor(-128) - 0.5) < 1e-12
    && Math.abs(logic.tapDragFactor(64) - Math.SQRT2) < 1e-12);

  ok("velocityFrom 采样窗首尾测速（非尾两样本）", (() => {
    // 中间样本 500 大跳被忽略：首尾 0→60/0→30，dt=50 → 1.2/0.6（尾两样本会算出 -22）
    const v = logic.velocityFrom([{ t: 100, x: 0, y: 0 }, { t: 130, x: 500, y: 500 }, { t: 150, x: 60, y: 30 }]);
    return near(v.vx, 1.2, 1e-12) && near(v.vy, 0.6, 1e-12);
  })());
  ok("velocityFrom 静置超窗剪空/单样本归零", (() => {
    const a = logic.velocityFrom([{ t: 100, x: 60, y: 30 }]);
    const b = logic.velocityFrom([]);
    const c = logic.velocityFrom(null);
    const d = logic.velocityFrom([{ t: 100, x: 0, y: 0 }, { t: 100, x: 60, y: 30 }]);
    return a.vx === 0 && a.vy === 0 && b.vx === 0 && b.vy === 0 && c.vx === 0 && c.vy === 0
      && d.vx === 0 && d.vy === 0;
  })());

  ok("labelFlip 默认边放得下不换", logic.labelFlip(200, "right", 60, 375, 34) === "right"
    && logic.labelFlip(200, "left", 60, 375, 34) === "left");
  ok("labelFlip 右缘放不下且左侧放得下 → 换左", logic.labelFlip(340, "right", 60, 375, 34) === "left");
  ok("labelFlip 左缘放不下且右侧放得下 → 换右", logic.labelFlip(30, "left", 60, 375, 34) === "right");
  ok("labelFlip 双侧都放不下保持原边", logic.labelFlip(30, "right", 400, 375, 34) === "right"
    && logic.labelFlip(340, "left", 400, 375, 34) === "left");
  ok("labelFlip dot 出视口不折腾", logic.labelFlip(-10, "right", 60, 375, 34) === "right"
    && logic.labelFlip(400, "left", 60, 375, 34) === "left");
  ok("labelFlip 无视口宽（W=null）不换", logic.labelFlip(340, "right", 60, null, 34) === "right");
  ok("labelPick 无重叠全保留", JSON.stringify(logic.labelPick([[0, 0, 10, 10], [20, 20, 30, 30]]))
    === "[true,true]");
  ok("labelPick 相交先到先得（优先级序由调用方排好）",
    (() => { const k = logic.labelPick([[0, 0, 10, 10], [5, 5, 15, 15]]); return k[0] === true && k[1] === false; })());
  ok("labelPick 贪心只对已放置者求交（与已弃者相交不连锁弃）",
    (() => {
      const k = logic.labelPick([[0, 0, 10, 10], [5, 5, 15, 15], [11, 11, 20, 20]]);
      return k[0] === true && k[1] === false && k[2] === true;
    })());
  ok("labelPick touch 即算（bboxOverlap 同口径）", logic.labelPick([[0, 0, 10, 10], [10, 0, 20, 5]])[1] === false);
  ok("flingStart 起滑门槛（任一轴 0.13 px/ms）",
    logic.flingStart({ vx: 0.2, vy: 0 }) && logic.flingStart({ vx: 0, vy: 0.13 })
    && !logic.flingStart({ vx: 0.1, vy: 0.05 }) && !logic.flingStart({ vx: 0, vy: 0 }));

  {
    // 闭式模型独立复算：speed=|v|×1000×ease（≤maxV），dur=speed/(decel×ease)，dx=speed×dur/2
    const v = -1.25, speed = Math.abs(v) * 1000 * logic.FLING.ease, dur = speed / (logic.FLING.decel * logic.FLING.ease);
    const plan = logic.flingPlan(v, 0);
    ok("flingPlan 非零速规划", !!plan && plan.dur > 0 && plan.dx < 0 && plan.dy === 0);
    ok("flingPlan 闭式位移+时长", near(plan.dx, -speed * dur / 2, 1e-9) && near(plan.dur, dur * 1000, 1e-9),
      JSON.stringify(plan));
  }
  ok("flingPlan 零速不滑", logic.flingPlan(0, 0) === null);
  {
    // 超速封顶：10 px/ms → ease 后 2000 px/s > maxV，按比例缩到 1400
    const dur = logic.FLING.maxV / (logic.FLING.decel * logic.FLING.ease);
    const plan = logic.flingPlan(10, 0);
    ok("flingPlan 速度封顶后位移", near(plan.dx, logic.FLING.maxV * dur / 2, 1e-9), JSON.stringify(plan));
  }
  ok("flingEase 五次幂 ease-out", logic.flingEase(0) === 0 && logic.flingEase(1) === 1
    && near(logic.flingEase(0.5), 1 - Math.pow(0.5, 5), 1e-12));
  ok("animEase 边界与曲线形状", logic.animEase(0) === 0 && logic.animEase(1) === 1
    && logic.animEase(-1) === 0 && logic.animEase(2) === 1
    && logic.animEase(0.5) > 0.8 && logic.animEase(0.25) > logic.animEase(0.1));

  {
    // 与实现同式独立复算（相同算术路径 → 精确比较安全）
    const s0 = Math.max(375 / logic.MAP_W, 667 / logic.MAP_H);
    const b = logic.bounds(s0, D);
    const tx = logic.clamp(-(0.5 * logic.MAP_W * s0 - 187.5), b.x[0], b.x[1]);
    const ty = logic.clamp(-(0.35 * logic.MAP_H * s0 - 333.5), b.y[0], b.y[1]);
    const iv = logic.initialView([], logic.MAP_W, logic.MAP_H, 375, 667);
    ok("initialView 空足迹默认焦点（cover + 欧亚腹地）", iv.s0 === s0 && iv.tx === tx && iv.ty === ty, JSON.stringify(iv));
    const iv2 = logic.initialView([{ x: 0, y: 0 }, { x: 100, y: 100 }], logic.MAP_W, logic.MAP_H, 375, 667);
    ok("initialView 足迹中心对焦",
      iv2.s0 === s0 && iv2.tx === logic.clamp(-(0.5 * logic.MAP_W * s0 - 187.5), b.x[0], b.x[1]), JSON.stringify(iv2));
    ok("initialView 确定性", JSON.stringify(logic.initialView([{ x: 20, y: 30 }], logic.MAP_W, logic.MAP_H, 375, 667))
      === JSON.stringify(logic.initialView([{ x: 20, y: 30 }], logic.MAP_W, logic.MAP_H, 375, 667)));
  }

  {
    // 瓦片金字塔档位（2026-12 地形瓦片改造 + 街道档）：带状等距圆柱 xyz 网格，
    // z2 4×2 / z3 8×4 / z4 16×7 / z5 32×13 走地形带，z6~16 走街道档（Esri xyz）
    ok("TILES 带状网格参数", !!logic.TILES && logic.TILES.min === 2 && logic.TILES.max === 5
      && logic.TILES.size === 256 && logic.TILES.latTop === 83 && logic.TILES.latBottom === -60);
    ok("STREET 街道档参数", !!logic.STREET && logic.STREET.zMin === 6 && logic.STREET.zMax === 16
      && typeof logic.streetYRange === "function"); // 守卫：回滚垫片 STREET 壳不假绿
    ok("tileRows 带行数（143° 精确均分无碎行）", typeof logic.tileRows === "function"
      && logic.tileRows(2) === 2 && logic.tileRows(3) === 4 && logic.tileRows(4) === 7 && logic.tileRows(5) === 13);
    ok("tileLevel 密度换档（dpr·s·1000/360 需求密度，最小 z 覆盖）", typeof logic.tileLevel === "function"
      && logic.tileLevel(1, 1) === 2 && logic.tileLevel(2, 1) === 3 && logic.tileLevel(3, 1) === 4
      && logic.tileLevel(4.45, 1) === 5 && logic.tileLevel(8.1, 1) === 5
      && logic.tileLevel(8.3, 1) === 6 && logic.tileLevel(48, 1) === 8);
    ok("tileLevel dpr 参与/低档保底", typeof logic.tileLevel === "function"
      && logic.tileLevel(1, 2) === 3 && logic.tileLevel(1, 3) === 4 && logic.tileLevel(0.5, 1) === 2);
    ok("mercYF↔mercLat 互逆（Web Mercator y 归一）", typeof logic.mercYF === "function" && typeof logic.mercLat === "function"
      && near(logic.mercLat(logic.mercYF(83)), 83, 1e-9)
      && near(logic.mercLat(logic.mercYF(0)), 0, 1e-9) && near(logic.mercLat(logic.mercYF(-60)), -60, 1e-9));
    ok("streetYRange null=整带行窗（83N~60S mercator 行号）", typeof logic.streetYRange === "function"
      && (() => { const r = logic.streetYRange(6, null); return r.y0 === Math.floor(64 * logic.mercYF(83))
        && r.y1 === Math.ceil(64 * logic.mercYF(-60)) - 1; })());
    ok("streetYRange 视野→行窗夹带内（平面 y→纬度→行号，北=y0）", typeof logic.streetYRange === "function"
      && (() => {
        const full = logic.streetYRange(8, null);
        const a = logic.streetYRange(8, [0, 0, 1000, 500]);   // 全视野 → 全带行窗
        const b = logic.streetYRange(8, [0, 250, 1000, 252]); // 平面中带（11.5°N）2 单位细条 → 恰跨 1 个行界（2 行）
        const c = logic.streetYRange(8, [0, 0, 1000, 2]);     // 83N 顶缘 0.4% 高 → 4 行（mercator 高纬带变宽）
        return a.y0 === full.y0 && a.y1 === full.y1
          && full.y0 <= b.y0 && b.y1 <= full.y1 && b.y1 === b.y0 + 1
          && c.y0 === full.y0 && c.y1 === c.y0 + 3;
      })());
    ok("tileRange null=全图", typeof logic.tileRange === "function"
      && (() => { const r = logic.tileRange(2, null); return r.x0 === 0 && r.x1 === 3 && r.y0 === 0 && r.y1 === 1; })());
    ok("tileRange x 不夹（wrap 负列/越 MAP_W 列照算）+y 夹带内", typeof logic.tileRange === "function"
      && (() => {
        const a = logic.tileRange(3, [0, 0, 1000, 500]);       // 全视野 → col 0..8（右缘含下一份世界 col0）
        const b = logic.tileRange(2, [-100, -100, 1100, 600]); // x 越界不夹 -1..4，y 夹回带内 0..1
        const c = logic.tileRange(5, [500, 250, 502, 252]);    // 顶格深放大只跨 1×1
        return a.x0 === 0 && a.x1 === 8 && a.y0 === 0 && a.y1 === 3
          && b.x0 === -1 && b.x1 === 4 && b.y0 === 0 && b.y1 === 1
          && c.x0 === 16 && c.x1 === 16 && c.y0 === 6 && c.y1 === 6;
      })());
  }
}

// ---- 2 map-gesture JS 沙盒手势模拟 ------------------------------------------
sec("2 map-gesture 沙盒手势");
{
  // 注入墙钟 + 一次性帧调度（rAF 语义：登记→下帧执行前清空）。pending 用 Map 装单调
  // id——数组位移会错杀跨代句柄；pump 每代推进 16ms 并只跑上一代已登记的回调
  let T = 1000; // 起非零：timeStamp=0 会被手势层 lastTap 真值判定吞掉双击窗
  const pending = new Map();
  let fid = 0;
  const reqF = (cb) => { pending.set(++fid, cb); return fid; };
  const cancelF = (id) => { pending.delete(id); };
  function pump(gens) {
    for (let g = 0; g < gens; g++) {
      T += 16;
      const cbs = [...pending.values()];
      pending.clear();
      for (const cb of cbs) cb();
    }
  }
  const mkF = (x, y, id) => ({ identifier: id, pageX: x, pageY: y });
  const ev = (ts, touches, changed) => ({ timeStamp: ts, touches, changedTouches: changed || touches });

  function rig() {
    const out = { renders: 0, taps: [], phases: [] };
    const g = createGesture({
      render: () => { out.renders++; },
      onTap: (x, y) => { out.taps.push([x, y]); },
      onPhase: (p) => { out.phases.push(p); },
      now: () => T,
      requestFrame: reqF,
      cancelFrame: cancelF
    });
    out.g = g;
    return out;
  }

  const D = { mapW: logic.MAP_W, mapH: logic.MAP_H, areaW: 375, areaH: 667 };
  const v0 = logic.initialView([], logic.MAP_W, logic.MAP_H, 375, 667);

  // configure 前触摸为 no-op（st.d 为 null），configure 注入即首帧重绘
  {
    const r = rig();
    r.g.touchstart(ev(1, [mkF(100, 300, 0)]));
    r.g.touchmove(ev(2, [mkF(160, 340, 0)]));
    r.g.touchend(ev(3, [mkF(160, 340, 0)], [mkF(160, 340, 0)]));
    ok("configure 前触摸 no-op", r.renders === 0 && r.taps.length === 0
      && JSON.stringify(r.g.view()) === JSON.stringify({ tx: 0, ty: 0, s: 1 }));
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    ok("configure 即首帧 + 初值", r.renders === 1
      && r.g.view().s === v0.s0 && near(r.g.view().tx, v0.tx, 1e-9) && near(r.g.view().ty, v0.ty, 1e-9));
  }

  // 单指拖动跟手（界内恒等）+ 出界橡皮筋显示；松手回弹归位
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(100, 300, 0)]));
    r.g.touchmove(ev(T + 10, [mkF(160, 340, 0)]));
    const v = r.g.view();
    ok("拖动跟手（x 界内恒等）", near(v.tx, v0.tx + 60, 1e-9));
    ok("y 出界橡皮筋阻尼显示", v.ty > 0 && v.ty < 40, JSON.stringify(v));
    r.g.touchend(ev(T + 10, [mkF(160, 340, 0)], [mkF(160, 340, 0)]));
    pump(30); // 回弹收敛（无惯性测速样本 → settle 动画）
    const v2 = r.g.view();
    ok("松手回弹归位", near(v2.tx, v0.tx + 60, 1e-9) && v2.ty === logic.bounds(v0.s0, D).y[0]
      && v2.s === v0.s0, JSON.stringify(v2));
    ok("回弹走了 settle 动画", r.phases.includes("settle"));
  }

  // 点按（tap slop 通过）与拖动抑制点按
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(200, 350, 0)]));
    r.g.touchend(ev(T, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    ok("点按回传屏幕坐标", r.taps.length === 1 && r.taps[0][0] === 200 && r.taps[0][1] === 350);
    r.g.touchstart(ev(T, [mkF(200, 350, 0)]));
    r.g.touchmove(ev(T, [mkF(210, 352, 0)])); // moved = 12 ≥ TAP_MOVE(8)
    r.g.touchend(ev(T, [mkF(210, 352, 0)], [mkF(210, 352, 0)]));
    ok("拖动过 slop 不算点按", r.taps.length === 1);
  }

  // 双击放大（点位锚定）→ 再双击回 s0 → 视野恰好回初值
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    // 第一击：登记双击窗 + 点按照发（双击第一击也点按，同旧行为）
    r.g.touchstart(ev(1000, [mkF(200, 350, 0)]));
    r.g.touchend(ev(1000, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    ok("双击第一击也点按", r.taps.length === 1);
    // 第二击（窗内同点位）：dz 待命→未拖走→dbl 收敛动画
    r.g.touchstart(ev(1100, [mkF(200, 350, 0)]));
    r.g.touchend(ev(1100, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    ok("第二击进 dbl 动画", r.phases.includes("dbl") && r.taps.length === 1);
    const pre = r.g.view();
    pump(30); // ANIM.dur=300ms
    const v = r.g.view();
    ok("双击放大 2 倍", near(v.s, v0.s0 * 2, 1e-9), JSON.stringify(v));
    ok("双击点位锚定不漂移",
      near((200 - v.tx) / v.s, (200 - pre.tx) / pre.s, 1e-9)
      && near((350 - v.ty) / v.s, (350 - pre.ty) / pre.s, 1e-9));
    // 阶梯连点：每击 ×2 封顶 SCALE_MAX——2.668×2^11=5464 ≥ 4096（11 对到顶，×2 阶梯
    // 跨 10 个 z 档），第 11 击 min(5464,4096) 钳在顶格；第 12 击起 s 已=maxS 回 s0
    let t = 1600;
    for (let i = 0; i < 11; i++) {
      r.g.touchstart(ev(t, [mkF(200, 350, 0)]));
      r.g.touchend(ev(t, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
      r.g.touchstart(ev(t + 100, [mkF(200, 350, 0)]));
      r.g.touchend(ev(t + 100, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
      pump(30); // 每击动画落定（下一击从落定 s 起阶梯）
      t += 500;
    }
    ok("阶梯连点封顶 SCALE_MAX", near(r.g.view().s, logic.SCALE_MAX, 1e-9), JSON.stringify(r.g.view()));
    // 顶格再双击 → 一键回 s0（出概览）；锚定后恰好回初始视野
    r.g.touchstart(ev(t, [mkF(200, 350, 0)]));
    r.g.touchend(ev(t, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    r.g.touchstart(ev(t + 100, [mkF(200, 350, 0)]));
    r.g.touchend(ev(t + 100, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    ok("顶格双击进 dbl 动画", r.phases.filter((p) => p === "dbl").length === 13);
    pump(30);
    const v2 = r.g.view();
    ok("顶格双击一键回初始视野（tx 对齐最近世界副本）", near(v2.s, v0.s0, 1e-9) && near(v2.ty, v0.ty, 1e-9)
      && near(logic.nearestCopyX(v2.tx, v0.tx, logic.wrapPeriod(v0.s0)), v0.tx, 1e-9), JSON.stringify(v2));
  }

  // 惯性滑行：闭式规划（flingPlan 为 oracle）末帧吸附 plan.dx；中途帧单调前进
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(100, 400, 0)]));
    r.g.touchmove(ev(T + 10, [mkF(120, 400, 0)]));
    r.g.touchmove(ev(T + 20, [mkF(140, 400, 0)]));
    r.g.touchmove(ev(T + 30, [mkF(160, 400, 0)])); // 窗内首尾 T+10→T+30，vx = 40/20 = 2 px/ms
    r.g.touchend(ev(T + 30, [mkF(160, 400, 0)], [mkF(160, 400, 0)]));
    ok("惯性滑行进 fling", r.phases.includes("fling"));
    const x0 = r.g.view().tx; // 拖动末位置
    const plan = logic.flingPlan(2, 0);
    pump(1);
    ok("首帧已起滑", r.g.view().tx > x0);
    pump(60); // dur ≈ 588ms
    const v = r.g.view();
    ok("惯性闭式落点（界内不撞墙）", near(v.tx, x0 + plan.dx, 1e-6) && v.ty === logic.bounds(v0.s0, D).y[0]
      && v.s === v0.s0, JSON.stringify(v));
  }

  // 采样窗语义（Leaflet _prunePositions）：窗外旧速度被剪掉——停顿 80ms 后的续动从
  // 停顿后样本重新测速起滑；停住松手则 release 剪成单样本 → 零速不甩不动画
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(100, 400, 0)]));
    r.g.touchmove(ev(T + 10, [mkF(160, 400, 0)])); // 甩动样本（将被剪出窗）
    r.g.touchmove(ev(T + 90, [mkF(160, 400, 0)])); // 停顿 80ms
    r.g.touchmove(ev(T + 100, [mkF(175, 400, 0)])); // 续动 15px/10ms = 1.5 px/ms
    r.g.touchend(ev(T + 100, [mkF(175, 400, 0)], [mkF(175, 400, 0)]));
    ok("停顿后续动重新测速起滑", r.phases.includes("fling"));
    const plan = logic.flingPlan(1.5, 0);
    pump(60); // dur ≈ 441ms
    ok("滑行只含停顿后续动分量", near(r.g.view().tx, v0.tx + 75 + plan.dx, 1e-6), JSON.stringify(r.g.view()));
  }
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(100, 400, 0)]));
    r.g.touchmove(ev(T + 10, [mkF(220, 400, 0)])); // 快甩 12 px/ms
    r.g.touchmove(ev(T + 90, [mkF(220, 400, 0)])); // 停顿 80ms
    r.g.touchend(ev(T + 90, [mkF(220, 400, 0)], [mkF(220, 400, 0)]));
    ok("停住松手不甩（剪成单样本，界内回弹也免）", !r.phases.includes("fling") && r.phases.length === 0);
    pump(5);
    ok("停住松手停在拖动位置", near(r.g.view().tx, v0.tx + 120, 1e-9), JSON.stringify(r.g.view()));
  }

  // 横向无限流：x 无界无橡皮筋，拖出视口恒等跟手；松手 settle 无墙可收（tx 保持
  // 跨周期值不动画）；归一收口只在 touchcancel（见下一块）
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(1000, 300, 0)]));
    r.g.touchmove(ev(T + 10, [mkF(200, 300, 0)]));
    r.g.touchmove(ev(T + 70, [mkF(200, 300, 0)])); // 停顿 60ms：release 剪窗后单样本 → 测速归零
    const vd = r.g.view();
    ok("x 拖出视口恒等跟手（无限流无橡皮筋）", vd.tx === v0.tx - 800 && vd.s === v0.s0,
      JSON.stringify(vd));
    r.g.touchend(ev(T + 70, [mkF(200, 300, 0)], [mkF(200, 300, 0)]));
    pump(30);
    ok("settle 无 x 墙（tx 保持跨周期值不回弹）", r.g.view().tx === v0.tx - 800 && r.g.view().s === v0.s0,
      JSON.stringify(r.g.view()));
    ok("settle 已在目标位无相位无动画", r.phases.length === 0, JSON.stringify(r.phases));
  }
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(100, 300, 0)]));
    r.g.touchmove(ev(T + 10, [mkF(600, 300, 0)])); // tx = v0.tx + 500，越过 tx=0 缝线
    r.g.touchcancel(ev(T + 10, [mkF(600, 300, 0)], [mkF(600, 300, 0)]));
    const v = r.g.view();
    ok("touchcancel 归一进本机周期窗 [-P,0)（无动画无相位）",
      v.tx === logic.normalizeX(v0.tx + 500, logic.wrapPeriod(v0.s0)) && v.s === v0.s0
      && r.phases.length === 0, JSON.stringify(v));
    pump(5);
    ok("取消后无残留帧", r.g.view().tx === logic.normalizeX(v0.tx + 500, logic.wrapPeriod(v0.s0)));
  }

  // home()：动画帧驱动回 configure 注入的初值
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(100, 300, 0)]));
    r.g.touchmove(ev(T + 10, [mkF(160, 340, 0)]));
    r.g.touchend(ev(T + 10, [mkF(160, 340, 0)], [mkF(160, 340, 0)]));
    pump(5);
    r.g.home();
    ok("home 触发相位", r.phases.includes("home"));
    pump(30);
    const v = r.g.view();
    ok("home 收敛回初值", near(v.s, v0.s0, 1e-9) && near(v.tx, v0.tx, 1e-9) && near(v.ty, v0.ty, 1e-9),
      JSON.stringify(v));
  }

  // 双指捏合：绝对锚点锁定（起手地图点随手指中点），无边界钳制
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(150, 300, 0), mkF(210, 300, 1)]));
    r.g.touchmove(ev(T + 10, [mkF(130, 300, 0), mkF(230, 300, 1)])); // d0=60 → d1=100
    const v = r.g.view();
    const mx = (180 - v0.tx) / v0.s0, my = (300 - v0.ty) / v0.s0;
    const ns = v0.s0 * (100 / 60);
    ok("捏合比例 = 距离比", near(v.s, ns, 1e-9), JSON.stringify(v));
    ok("捏合绝对锚点锁定（中点地图点不动）",
      near((180 - v.tx) / v.s, mx, 1e-9) && near((300 - v.ty) / v.s, my, 1e-9), JSON.stringify(v));
    r.g.touchend(ev(T + 10, [], [mkF(130, 300, 0), mkF(230, 300, 1)]));
    pump(20);
    ok("捏合松手尺寸保持（raw 界内无回弹）", near(r.g.view().s, ns, 1e-9));
  }
  // 捏合超上限：显示端橡皮筋 > maxS，松手钳回 SCALE_MAX
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(150, 300, 0), mkF(210, 300, 1)]));
    r.g.touchmove(ev(T + 10, [mkF(-92920, 300, 0), mkF(93280, 300, 1)])); // d1=186200 → s 显示 ≈ 4140 越过 maxS=4096
    ok("捏合出界显示橡皮筋", r.g.view().s > logic.SCALE_MAX && r.g.view().s < v0.s0 * (186200 / 60),
      JSON.stringify(r.g.view()));
    r.g.touchend(ev(T + 10, [], [mkF(-92920, 300, 0), mkF(93280, 300, 1)]));
    pump(40);
    ok("捏合松手钳回 maxS", r.g.view().s === logic.SCALE_MAX, JSON.stringify(r.g.view()));
  }

  // 双指轻点（tap2）：一击降半档，相位 end-tap2，x 锚定在双指中点
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(150, 300, 0), mkF(210, 300, 1)]));
    r.g.touchend(ev(T, [], [mkF(150, 300, 0), mkF(210, 300, 1)]));
    ok("双指轻点进 end-tap2", r.phases.includes("end-tap2"), JSON.stringify(r.phases));
    pump(30);
    const s2 = v0.s0 / 2; // clamp 到 SCALE_MIN
    const t2 = Math.max(s2, logic.SCALE_MIN);
    const v = r.g.view();
    ok("双指轻点降半档", v.s === t2, JSON.stringify(v));
    ok("轻点 x 锚定中点", near((180 - v.tx) / v.s, (180 - v0.tx) / v0.s0, 1e-9), JSON.stringify(v));
    ok("y 出界钳到居中线", v.ty === logic.bounds(t2, D).y[0], JSON.stringify(v));
  }

  // 进捏合重置手势累计（Leaflet TouchZoom._onTouchStart 每次进捏合 _moved=false 同式）：
  // moved 只在单指入口清零的话，拖动后的双指轻点带着陈旧累计永判超距——tap2 静默失效
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(100, 400, 0)]));
    r.g.touchmove(ev(T + 10, [mkF(220, 400, 0)])); // moved 累计 120 ≫ TAP2.maxDist(30)
    r.g.touchend(ev(T + 10, [mkF(220, 400, 0)], [mkF(220, 400, 0)]));
    pump(5); // 单样本零速 → settle 早退补帧，与本轮判定无关
    r.g.touchstart(ev(T + 200, [mkF(150, 300, 0), mkF(210, 300, 1)]));
    r.g.touchend(ev(T + 200, [], [mkF(150, 300, 0), mkF(210, 300, 1)]));
    ok("拖动后双指轻点仍进 end-tap2", r.phases.includes("end-tap2"), JSON.stringify(r.phases));
    pump(30);
    ok("拖动后双指轻点照常降半档",
      r.g.view().s === Math.max(v0.s0 / 2, logic.SCALE_MIN), JSON.stringify(r.g.view()));
  }

  // 双指零移动按住松手不跳回（Leaflet Drag._onDown 每次触摸入口重定拖动基准同式）：
  // startAnim/fling 只推进 tx/ty 不回写 raw——双击动画落定后双指按下零移动、按住超
  // TAP2.winMs 再松手，走 ns===s 分支取 raw。raw 不重锚则取到动画前的陈旧基准，
  // 地图飞回双击前位置；重锚后落点恒等（startAnim 早退，零动画零相位）
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(1000, [mkF(200, 350, 0)]));
    r.g.touchend(ev(1000, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    r.g.touchstart(ev(1100, [mkF(200, 350, 0)]));
    r.g.touchend(ev(1100, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    pump(30); // 双击动画落定（tx 已被推进，raw 停在第一击前）
    const mid = r.g.view();
    ok("双击放大已位移", mid.tx !== v0.tx || mid.ty !== v0.ty, JSON.stringify({ v0, mid }));
    r.g.touchstart(ev(T + 600, [mkF(150, 300, 0), mkF(210, 300, 1)]));
    r.g.touchend(ev(T + 1200, [], [mkF(150, 300, 0), mkF(210, 300, 1)])); // 按住 600ms 超窗
    ok("双指按住超窗不进轻点", !r.phases.includes("end-tap2"), JSON.stringify(r.phases));
    pump(10);
    const v = r.g.view();
    ok("双指零移动松手视野不动（不跳回动画前）",
      near(v.tx, mid.tx, 1e-9) && near(v.ty, mid.ty, 1e-9) && near(v.s, mid.s, 1e-9),
      JSON.stringify({ mid, v }));
  }

  // touchcancel 同取 raw：双指按住被系统手势（来电/下拉通知）打断，硬钳收界落点
  // 同样取重锚后的 raw——不重锚则瞬跳回双击动画前的位置（无动画，比松手更刺眼）
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(1000, [mkF(200, 350, 0)]));
    r.g.touchend(ev(1000, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    r.g.touchstart(ev(1100, [mkF(200, 350, 0)]));
    r.g.touchend(ev(1100, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    pump(30);
    const mid = r.g.view();
    r.g.touchstart(ev(T + 600, [mkF(150, 300, 0), mkF(210, 300, 1)]));
    r.g.touchcancel(ev(T + 600, [mkF(150, 300, 0), mkF(210, 300, 1)]));
    const v = r.g.view();
    ok("双指取消不跳回动画前（硬钳取重锚 raw）",
      near(v.tx, mid.tx, 1e-9) && near(v.ty, mid.ty, 1e-9) && near(v.s, mid.s, 1e-9),
      JSON.stringify({ mid, v }));
  }

  // 双击拖动缩放（TapDragZoom）：以视口中心为锚，+128px/档；纯横移不影响缩放且视野逐位不动
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(187.5, 333.5, 0)]));
    r.g.touchend(ev(T, [mkF(187.5, 333.5, 0)], [mkF(187.5, 333.5, 0)]));
    r.g.touchstart(ev(T + 100, [mkF(187.5, 333.5, 0)])); // 窗内同点位 → dz 待命
    const before = r.g.view();
    r.g.touchmove(ev(T + 110, [mkF(207.5, 333.5, 0)])); // dy=0 → 因子 1
    const mid = r.g.view();
    ok("dz 纯横移视野逐位不动", mid.tx === before.tx && mid.ty === before.ty && mid.s === before.s,
      JSON.stringify({ before, mid }));
    r.g.touchmove(ev(T + 120, [mkF(207.5, 461.5, 0)])); // 累计 dy=128 → 1 档
    const after = r.g.view();
    ok("dz 128px 升一档", near(after.s, v0.s0 * 2, 1e-9), JSON.stringify(after));
    ok("dz 视口中心锚定",
      near((187.5 - after.tx) / after.s, (187.5 - before.tx) / before.s, 1e-9)
      && near((333.5 - after.ty) / after.s, (333.5 - before.ty) / before.s, 1e-9));
    r.g.touchend(ev(T + 120, [mkF(207.5, 461.5, 0)], [mkF(207.5, 461.5, 0)]));
    pump(20); // dz 路径不记测速样本 → settle 到原位
    ok("dz 松手尺寸保持", near(r.g.view().s, v0.s0 * 2, 1e-9) && near(r.g.view().tx, after.tx, 1e-6),
      JSON.stringify(r.g.view()));
  }

  // dz 松手收界：橡皮筋停在 maxS 界外（拖出 2.5 档），松手 settle 一并收回 SCALE_MAX
  //——TapDragZoom 松手唯一出口是 settle，旧实现只钳 tx/ty 漏收 scale，卡界外坏锁
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(187.5, 333.5, 0)]));
    r.g.touchend(ev(T, [mkF(187.5, 333.5, 0)], [mkF(187.5, 333.5, 0)]));
    r.g.touchstart(ev(T + 100, [mkF(187.5, 333.5, 0)])); // 窗内同点位 → dz 待命
    r.g.touchmove(ev(T + 120, [mkF(187.5, 1869.5, 0)])); // dy=1536 → k=2^12 → 显示 s≈5464 超上限
    const rubber = r.g.view();
    ok("dz 橡皮筋显示超 maxS", rubber.s > logic.SCALE_MAX, JSON.stringify(rubber));
    r.g.touchend(ev(T + 120, [mkF(187.5, 1869.5, 0)], [mkF(187.5, 1869.5, 0)]));
    pump(20); // 无测速样本 → settle 收界
    const v = r.g.view();
    ok("dz 松手收界回 maxS", v.s === logic.SCALE_MAX, JSON.stringify(v));
    ok("dz 松手收界走 settle 相位", r.phases.includes("settle"));
    const b = logic.bounds(v.s, D);
    ok("dz 松手收界后视野合法",
      v.tx >= b.x[0] && v.tx <= b.x[1] && v.ty >= b.y[0] && v.ty <= b.y[1], JSON.stringify(v));
  }

  // 同洞 touchcancel：dz 橡皮筋中途取消也硬钳收界（无动画，即收语义）
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(187.5, 333.5, 0)]));
    r.g.touchend(ev(T, [mkF(187.5, 333.5, 0)], [mkF(187.5, 333.5, 0)]));
    r.g.touchstart(ev(T + 100, [mkF(187.5, 333.5, 0)]));
    r.g.touchmove(ev(T + 120, [mkF(187.5, 1869.5, 0)]));
    r.g.touchcancel(ev(T + 130, [mkF(187.5, 1869.5, 0)], [mkF(187.5, 1869.5, 0)]));
    const v = r.g.view();
    ok("touchcancel 收界回 maxS", v.s === logic.SCALE_MAX, JSON.stringify(v));
    ok("touchcancel 不走动画", r.phases.length === 0, JSON.stringify(r.phases));
  }
  // 捏合收界重锚（end-pinch）：捏合越过 maxS 橡皮筋显示后双指松手，收 scale 回界绕
  // 捏合中心重锚（maplibre _clampCenterByZoom 同题）——捏合中心下的地图点全程锁定不漂。
  // 场景不触边（mx=500/my=175 平面单位、锚定目标全在 bounds 内），锚定断言精确到 1e-9
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    // 双指起手：中心即视口中心，指距 100；一把撑到 309000 → 显示 s 约 4122 越过 maxS=4096
    r.g.touchstart(ev(T, [mkF(137.5, 333.5, 0), mkF(237.5, 333.5, 0)]));
    r.g.touchmove(ev(T + 16, [mkF(-154312.5, 333.5, 0), mkF(154687.5, 333.5, 0)]));
    const rubber = r.g.view();
    ok("end-pinch 橡皮筋显示超 maxS", rubber.s > logic.SCALE_MAX, JSON.stringify(rubber));
    const planeC = (187.5 - rubber.tx) / rubber.s; // 捏合中心下被锁定的地图点
    r.g.touchend(ev(T + 32, [], [mkF(-154312.5, 333.5, 0), mkF(154687.5, 333.5, 0)]));
    pump(1); // 收界动画首帧：锚定插值（tx/s 同因子线性插值恒保锁）当帧即成立
    const v1 = r.g.view();
    ok("end-pinch 动画首帧捏合中心不漂", near((187.5 - v1.tx) / v1.s, planeC, 1e-9), JSON.stringify(v1));
    pump(30);
    const v = r.g.view();
    ok("end-pinch 收界回 maxS 走相位", v.s === logic.SCALE_MAX && r.phases.includes("end-pinch"), JSON.stringify(v));
    ok("end-pinch 收界后捏合中心不漂", near((187.5 - v.tx) / v.s, planeC, 1e-9), JSON.stringify(v));
    const b = logic.bounds(v.s, D);
    ok("end-pinch 收界后视野合法",
      v.tx >= b.x[0] && v.tx <= b.x[1] && v.ty >= b.y[0] && v.ty <= b.y[1], JSON.stringify(v));
  }

  // 同修 touchcancel：捏合橡皮筋中途取消，硬钳收界（无动画）且绕捏合中心重锚
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(137.5, 333.5, 0), mkF(237.5, 333.5, 0)]));
    r.g.touchmove(ev(T + 16, [mkF(-154312.5, 333.5, 0), mkF(154687.5, 333.5, 0)]));
    const rubber = r.g.view();
    const planeC = (187.5 - rubber.tx) / rubber.s;
    r.g.touchcancel(ev(T + 20, [], [mkF(-154312.5, 333.5, 0), mkF(154687.5, 333.5, 0)]));
    const v = r.g.view();
    ok("cancel 捏合收界回 maxS 不走动画", v.s === logic.SCALE_MAX && r.phases.length === 0, JSON.stringify(v));
    ok("cancel 捏合收界捏合中心不漂", near((187.5 - v.tx) / v.s, planeC, 1e-9), JSON.stringify(v));
  }

  // 界内收尾恒等：捏合未越界松手，end-pinch 目标=当前渲染值（rawX/rawY），逐位不变
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(T, [mkF(137.5, 333.5, 0), mkF(237.5, 333.5, 0)]));
    r.g.touchmove(ev(T + 16, [mkF(87.5, 333.5, 0), mkF(287.5, 333.5, 0)])); // 指距 100→200，s=s0*2
    const before = r.g.view();
    ok("界内捏合放大一档", near(before.s, v0.s0 * 2, 1e-9) && before.s < logic.SCALE_MAX, JSON.stringify(before));
    r.g.touchend(ev(T + 32, [], [mkF(87.5, 333.5, 0), mkF(287.5, 333.5, 0)]));
    pump(30);
    const v = r.g.view();
    ok("界内松手逐位不变",
      v.tx === before.tx && v.ty === before.ty && v.s === before.s && r.phases.length === 0, JSON.stringify(v));
  }

  // 动画中断：dbl 收敛中途起手 → 帧取消冻结；随后 home 从冻结态收敛回初值
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    r.g.touchstart(ev(1000, [mkF(200, 350, 0)]));
    r.g.touchend(ev(1000, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    r.g.touchstart(ev(1100, [mkF(200, 350, 0)]));
    r.g.touchend(ev(1100, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    pump(5); // 80ms / 300ms → 缓动中途
    const mid = r.g.view();
    ok("dbl 中途尺寸在过渡带", mid.s > v0.s0 && mid.s < v0.s0 * 2, JSON.stringify(mid));
    r.g.touchstart(ev(T, [mkF(200, 350, 0)])); // 起手清 timer
    const frozen = r.g.view();
    pump(10);
    ok("中断后视野冻结", JSON.stringify(r.g.view()) === JSON.stringify(frozen));
    r.g.touchend(ev(T, [mkF(200, 350, 0)], [mkF(200, 350, 0)]));
    pump(30);
    r.g.home();
    pump(40);
    const v = r.g.view();
    ok("home 从冻结态回初值", near(v.s, v0.s0, 1e-9) && near(v.tx, v0.tx, 1e-9) && near(v.ty, v0.ty, 1e-9),
      JSON.stringify(v));
  }

  // 事件合帧（maplibre _requestFrame 模式）：touchmove 只标脏，重绘合并到下一帧；
  // 同帧多次事件免重复登记，帧回调恰 render 一次；early-return 补帧兜底
  {
    const r = rig();
    r.g.configure({ ...D, initTx: v0.tx, initTy: v0.ty, initS: v0.s0 });
    const r0 = r.renders; // configure 直绘 1 次
    r.g.touchstart(ev(T, [mkF(200, 350, 0)]));
    ok("touchstart 不重绘", r.renders === r0);
    // 横向拖：ty 界恰为 [0,0]（667 内容同高视口），纵向一动 rawY 就出界走橡皮筋显示，
    // 松手 settle 要动画收回 0 而非早退——早退补帧要求松手停在目标位，只能纯横向
    r.g.touchmove(ev(T + 16, [mkF(220, 350, 0)]));
    r.g.touchmove(ev(T + 32, [mkF(240, 350, 0)]));
    r.g.touchmove(ev(T + 48, [mkF(260, 350, 0)]));
    ok("touchmove 只标脏不直绘（同帧免重复登记）", r.renders === r0);
    pump(1);
    ok("合帧回调恰 render 一次", r.renders === r0 + 1);
    r.g.touchend(ev(T + 200, [mkF(260, 350, 0)], [mkF(260, 350, 0)])); // 停住超窗松手 → 零速
    ok("settle early-return 补帧", r.renders === r0 + 2, JSON.stringify(r.renders));
  }
}

// ---- 3 map-draw mock ctx 结构校验 -------------------------------------------
sec("3 map-draw mock ctx");
{
  // 录制型 mock ctx：方法调用与属性赋值同序记录（属性记作 ":名", 值），
  // measureText 按 7px/字符打宽并计数（stat.mt，量宽缓存断言用），
  // roundRect 走 arcTo 四弧自绘路径
  function mockCtx() {
    const calls = [];
    const props = new Map();
    const stat = { mt: 0 };
    const ctx = new Proxy({}, {
      get(_t, m) {
        if (m === "measureText") return (t) => { stat.mt++; return { width: String(t).length * 7 }; };
        return (...a) => { calls.push([m, ...a]); };
      },
      set(_t, k, v) { props.set(k, v); calls.push([":" + String(k), v]); return true; }
    });
    return { ctx, calls, props, stat };
  }
  const count = (calls, name) => calls.filter((c) => c[0] === name).length;
  const first = (calls, name) => calls.findIndex((c) => c[0] === name);
  const propSeq = (calls, k) => calls.filter((c) => c[0] === ":" + k).map((c) => c[1]);

  // 基础帧序：清屏→海面→save/translate/scale→瓦片→[副本层 save→经纬网→航线→restore]→restore→标记。
  // 瓦片经 tilesForTest 注入 z3 档：基础帧 dpr=1 s=1.334 → tileLevel=3（need=3.706，
  // z3 密度 5.689≥need），视锥 [359.45,0,640.55,500] → tileRange x2..5/y0..3 共 16 张，
  // tw=th=125（8×4 档世界 1000×500 精确均分）
  {
    const pool = new Map();
    for (let x = 2; x <= 5; x++) for (let y = 0; y <= 3; y++)
      pool.set("3/" + x + "/" + y, { state: 2, img: { k: "3/" + x + "/" + y } });
    if (typeof draw.tilesForTest === "function") draw.tilesForTest(pool, 1);
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, { tx: -479.5, ty: 0, s: 1.334 }, []);
    ok("前三笔清屏+海色填充", calls[0][0] === "clearRect" && calls[1][0] === ":fillStyle"
      && calls[1][1] === "#b0cde0" && calls[2][0] === "fillRect");
    ok("save/translate/scale 连续", (() => {
      const i = first(calls, "save");
      return calls[i + 1][0] === "translate" && calls[i + 2][0] === "scale"
        && calls[i + 1][1] === -479.5 && calls[i + 2][1] === 1.334 && calls[i + 2][2] === 1.334;
    })());
    const imgCalls = calls.filter((c) => c[0] === "drawImage");
    ok("视锥内瓦片恰画 16 张（TILE_OK 才画、tileRange 裁剪）",
      imgCalls.length === 16, "n=" + imgCalls.length);
    ok("瓦片 drawImage 10 参逐位（整图源 256×256→平面位 x·125,y·125,125,125）",
      imgCalls.length === 16 && imgCalls.every((c) => {
        const key = c[1] && c[1].k;
        if (!key) return false;
        const p = key.split("/");
        return c[2] === 0 && c[3] === 0 && c[4] === 256 && c[5] === 256
          && c[6] === +p[1] * 125 && c[7] === +p[2] * 125
          && c[8] === 125 && c[9] === 125;
      }));
    const sI = first(calls, "save");
    ok("瓦片在 transform 内、先于网格先于航线（副本重放层多一对 save/restore）",
      first(calls, "drawImage") > sI
      && first(calls, "drawImage") < first(calls, "setLineDash")
      && first(calls, "setLineDash") < first(calls, "quadraticCurveTo")
      && count(calls, "restore") === 4);
    // 空标记列表：末帧即最外层 restore（标记层只可能出现在 restore 之后）
    ok("空标记末帧=最外层 restore", calls[calls.length - 1][0] === "restore");
    ok("标记录色（海面 + 白经纬网）", calls[1][1] === "#b0cde0"
      && propSeq(calls, "strokeStyle").includes("rgba(255,255,255,0.5)"));
    if (typeof draw.tilesForTest === "function") draw.tilesForTest(new Map(), 0); // 复位空池，防污染后续断言块
  }

  // 空池退路：瓦片全未就绪（弱网首帧）时 drawImage 零调用，海面/网格/航线照画不白屏
  {
    if (typeof draw.tilesForTest === "function") draw.tilesForTest(new Map(), 0);
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, { tx: -570, ty: -76, s: 1 }, []);
    ok("空池帧零 drawImage 且静态层照画", count(calls, "drawImage") === 0
      && count(calls, "beginPath") > 0 && count(calls, "quadraticCurveTo") > 0);
  }

  // 分带淡出（FADES.routesOut=[2.3,2.8]）：s=3 概览层全退——无网格虚线、无航线曲线、
  // 无端点圆 arc，transform 只剩外层变换+副本重放两对 save/restore；tileLevel 换档 z4（16×7），
  // 视锥 [159.83,0,284.83,222.33] → tileRange x2..4/y0..3 共 12 张（need=8.33，
  // z4 密度 11.38≥need），地形底图不随航线淡出、换档不隐身
  {
    const pool = new Map();
    for (let x = 2; x <= 4; x++) for (let y = 0; y <= 3; y++)
      pool.set("4/" + x + "/" + y, { state: 2, img: { k: "4/" + x + "/" + y } });
    if (typeof draw.tilesForTest === "function") draw.tilesForTest(pool, 1);
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, { tx: -479.5, ty: 0, s: 3 }, []);
    ok("深放大概览层全退", count(calls, "quadraticCurveTo") === 0 && count(calls, "arc") === 0
      && count(calls, "setLineDash") === 0 && count(calls, "globalAlpha") === 0);
    ok("深放大瓦片仍在（z4 视锥恰 12 张）", count(calls, "drawImage") === 12);
    ok("深放大只剩瓦片层+副本重放 save/restore（外层变换+副本层各一对）",
      count(calls, "save") === 2 && count(calls, "restore") === 2);
    if (typeof draw.tilesForTest === "function") draw.tilesForTest(new Map(), 0);
  }

  // 航线层全显：每段一条 Q 曲线 + 两个端点圆（弧心=端点/10，2.5px 线宽，双色按 r[6] 配齐）。
  // 视口罩住整条航线带（平面 570-945 × 76-743）——航线已有视锥裁剪，视口必须盖住 bbox
  {
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, { tx: -570, ty: -76, s: 1 }, []);
    const nR = GEO.routes.length;
    ok("航线每段一条 Q 曲线", count(calls, "quadraticCurveTo") === nR);
    ok("端点圆每段两个", count(calls, "arc") === nR * 2);
    const wantColors = [...new Set(GEO.routes.map((r) => ["#a4452c", "#5b6470"][r[6]]))];
    const got = propSeq(calls, "strokeStyle");
    ok("航线双色配齐 + 2.5px 线宽", wantColors.every((c) => got.includes(c))
      && propSeq(calls, "lineWidth").includes(2.5), JSON.stringify(wantColors));
    const a0 = calls.find((c) => c[0] === "arc");
    const r0 = GEO.routes[0];
    ok("端点圆弧心=航线首端点/10", near(a0[1], r0[0] / 10, 1e-9) && near(a0[2], r0[1] / 10, 1e-9)
      && a0[3] === 4.5);
  }

  // 航线生长：progress[0]=0.5 → 首段部分曲线+只画起点圆；其余段 p=0 整段跳过
  {
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, { tx: -570, ty: -76, s: 1 }, [], {
      progress: GEO.routes.map((_, i) => (i === 0 ? 0.5 : 0))
    });
    ok("生长态只有首段在画", count(calls, "quadraticCurveTo") === 1 && count(calls, "arc") === 1);
    const a0 = calls.find((c) => c[0] === "arc");
    ok("生长态端点圆=起点圆", near(a0[1], GEO.routes[0][0] / 10, 1e-9)
      && near(a0[2], GEO.routes[0][1] / 10, 1e-9));
  }

  // 标记层：dot 双圈（外环 7 / 内点 5）+ 标签 fillText；屏幕坐标随 st 换算
  {
    const st = { tx: -479.5, ty: 0, s: 1.334 };
    const mk = { name: "大阪", country: "日本", x: 79, y: 41, side: "right", trip: "trip3" };
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, st, [mk]);
    const arcs = calls.filter((c) => c[0] === "arc");
    const sp = draw.planeToScreen(st, (mk.x / 100) * logic.MAP_W, (mk.y / 100) * logic.MAP_H);
    const dots = calls.filter((c) => c[0] === "arc" && (c[3] === 7 || c[3] === 5)); // 航线端点圆 r=4.5，dot 7/5
    ok("dot 双圈弧心=屏幕坐标", dots.length === 2 && dots[0][3] === 7 && dots[1][3] === 5
      && near(dots[0][1], sp[0], 1e-9) && near(dots[0][2], sp[1], 1e-9), JSON.stringify(sp));
    ok("内点品牌红 + 标签文字", propSeq(calls, "fillStyle").includes("#a4452c")
      && calls.some((c) => c[0] === "fillText" && c[1] === "大阪")
      && calls.some((c) => c[0] === "fillText" && c[1] === "日本"));
    ok("右缘标记标签右对齐", propSeq(calls, "textAlign").includes("right"));
    // （dot 屏幕位 574>W 在视口右外：labelFlip 出视口护栏保持原边，不误换左）
  }
  // side=left：标签框在 dot 左侧（textAlign left）
  {
    const st = { tx: -479.5, ty: 0, s: 1.334 };
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, st, [{ name: "河内", country: "", x: 60, y: 47, side: "left", trip: "" }]);
    ok("左缘标记标签左对齐", propSeq(calls, "textAlign").includes("left"));
  }

  // 视锥裁剪（Leaflet 渲染管线思想，外扩 CULL_PAD=200）：屏幕坐标出视口的标记
  // dot 与标签整跳过，视口内的照画
  {
    const st = { tx: -479.5, ty: 0, s: 1.334 };
    const off = { name: "洛杉矶", country: "", x: 5, y: 50, side: "left", trip: "" };
    const on = { name: "河内", country: "", x: 60, y: 47, side: "left", trip: "" };
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, st, [off, on]);
    const sp = draw.planeToScreen(st, (off.x / 100) * logic.MAP_W, (off.y / 100) * logic.MAP_H);
    ok("视口外标记 dot 与标签整跳过", !calls.some((c) => c[0] === "fillText" && c[1] === "洛杉矶")
      && !calls.some((c) => c[0] === "arc" && (c[3] === 7 || c[3] === 5)
        && near(c[1], sp[0], 1e-9) && near(c[2], sp[1], 1e-9)));
    ok("视口内标记照画", calls.some((c) => c[0] === "fillText" && c[1] === "河内"));
  }
  // 贴边换边接进 drawLabel：右缘放不下 → logic.labelFlip 换左侧（框起于左侧、textAlign left）
  {
    const st = { tx: -479.5, ty: 0, s: 1.334 };
    // x=61 → sx=334.24；洛杉矶 boxW=3×7+18=39，右侧 334.24+34+39=407>375 → 换左
    const m = { name: "洛杉矶", country: "", x: 61, y: 50, side: "right", trip: "" };
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, st, [m]);
    const sp = draw.planeToScreen(st, (m.x / 100) * logic.MAP_W, (m.y / 100) * logic.MAP_H);
    const ft = calls.find((c) => c[0] === "fillText" && c[1] === "洛杉矶");
    ok("右缘放不下自动换左侧", propSeq(calls, "textAlign").includes("left")
      && near(ft[2], sp[0] - 34 - 39 + 9, 1e-9), JSON.stringify([sp, ft && ft[2]]));
  }

  // 坐标换算往返 + 命中测试（22px 热区，全量扫描取最近者；hitMarker 带 W 走
  // cityWrap 最近副本——绘制与命中同源同份）
  {
    const st = { tx: -479.5, ty: 0, s: 1.334 };
    const p = draw.planeToScreen(st, 300, 200);
    const rt = draw.screenToPlane(st, p[0], p[1]);
    ok("plane↔screen 往返", near(rt[0], 300, 1e-9) && near(rt[1], 200, 1e-9));
    const hit = { name: "A", x: 50, y: 50, side: "right", trip: "" };
    const hsp = draw.planeToScreen(st, 500, 250);
    ok("命中半径内返回标记", draw.hitMarker(st, hsp[0], hsp[1], [hit], 375) === hit);
    ok("半径外不命中", draw.hitMarker(st, hsp[0] + draw.HIT_R + 1, hsp[1], [hit], 375) === null);
    // 重叠热区取最近者（点哪半边开哪篇）：x=50.5 比 x=51.5 离命中点近 10 平面单位
    //（≈13.3px），两者都在 22px 热区内，两种数组序命中同一个——与数组序无关
    const nM = { name: "N", x: 50.5, y: 50, side: "right", trip: "" };
    const fM = { name: "F", x: 51.5, y: 50, side: "right", trip: "trip9" };
    ok("重叠标记取最近者（与数组序无关）",
      draw.hitMarker(st, hsp[0], hsp[1], [fM, nM], 375) === nM
      && draw.hitMarker(st, hsp[0], hsp[1], [nM, fM], 375) === nM);
  }

  // 标签避让接进 drawMarkers（maplibre collision boxer）：邻近城市标签框相交时
  // 优先级高者占位（选中 > 手帖 > 普通），落败者 dot 照画、标签本帧弃画
  {
    const st = { tx: -479.5, ty: 0, s: 1.334 };
    // 同 x 列两标记（sx 同为 187.5），y 差 13.34 < 框高 22 → 标签框全相交
    const tky = { name: "东京", country: "", x: 50, y: 40, side: "right", trip: "trip1" };
    const ykh = { name: "横滨", country: "", x: 50, y: 42, side: "right", trip: "" };
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, st, [tky, ykh]);
    const spT = draw.planeToScreen(st, 500, 200), spY = draw.planeToScreen(st, 500, 210);
    ok("标签避让：手帖标签占位、普通标签弃画",
      calls.some((c) => c[0] === "fillText" && c[1] === "东京")
      && !calls.some((c) => c[0] === "fillText" && c[1] === "横滨"));
    ok("被挤掉的标记 dot 照画",
      calls.some((c) => c[0] === "arc" && c[3] === 7 && near(c[1], spT[0], 1e-9) && near(c[2], spT[1], 1e-9))
      && calls.some((c) => c[0] === "arc" && c[3] === 7 && near(c[1], spY[0], 1e-9) && near(c[2], spY[1], 1e-9)));
    const { ctx: c2, calls: calls2 } = mockCtx();
    draw.drawFrame(c2, 375, 667, st, [tky, ykh], { selectedName: "横滨" });
    ok("标签避让：选中优先级压过手帖",
      calls2.some((c) => c[0] === "fillText" && c[1] === "横滨")
      && !calls2.some((c) => c[0] === "fillText" && c[1] === "东京"));
  }

  // 航线视锥裁剪（同国家面 bbox 剔除）：控制点入框的航线 bbox 出视口整段跳过，
  // Q 曲线（moveTo+quadraticCurveTo）与端点圆（r=4.5）一并省
  {
    // 视口罩住航线带（平面 570-945 × 76-743）→ 21 段全画（防全裁回归基线）
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, { tx: -570, ty: -76, s: 1 }, []);
    ok("航线全显基线：段数=routes 全量",
      calls.filter((c) => c[0] === "quadraticCurveTo").length === draw.geo().routes.length);
    // 视口挪到航线带外（平面 0-250 × 400-845，routes 最远 y=312）→ 整段跳过
    const { ctx: c2, calls: calls2 } = mockCtx();
    draw.drawFrame(c2, 375, 667, { tx: 0, ty: -600, s: 1.5 }, []);
    ok("航线出视口整段跳过：无 Q 曲线无端点圆",
      !calls2.some((c) => c[0] === "quadraticCurveTo")
      && !calls2.some((c) => c[0] === "arc" && c[3] === 4.5));
  }

  // dot 波纹（旧 CSS .pulse 动画 Canvas 复刻）：opts.time 墙钟按 2.4s 周期取相位并
  // 量化到 57 档（R18）、二次幂缓出（起步快尾部慢），环画在该标记 dot 前且出视口
  // 标记整跳过
  {
    const st = { tx: -479.5, ty: 0, s: 1.334 };
    const mk = { name: "大阪", country: "日本", x: 79, y: 41, side: "right", trip: "trip3" };
    const sp = draw.planeToScreen(st, (mk.x / 100) * logic.MAP_W, (mk.y / 100) * logic.MAP_H);
    // 波纹环识别：arc 后跟 stroke（全文件唯一描边圆；dot/航线端点圆都是 fill）
    const rings = (calls) => calls.filter((c, j) =>
      c[0] === "arc" && calls[j + 1] && calls[j + 1][0] === "stroke");
    const { ctx, calls } = mockCtx();
    draw.drawFrame(ctx, 375, 667, st, [mk]);
    ok("静态帧（无 time）不画波纹环", rings(calls).length === 0);
    // time=600ms：量化 step=floor(600×57/2400)=14 → raw=14/57 → p=1-(43/57)²，
    // k=1+2.6p，r=5k，alpha=0.9(1-p)（R18 相位量化：直绘与重放两路同式取档）
    const { ctx: c2, calls: calls2 } = mockCtx();
    draw.drawFrame(c2, 375, 667, st, [mk], { time: 600 });
    const pQ = 1 - (1 - 14 / 57) * (1 - 14 / 57);
    const k = 1 + 2.6 * pQ;
    const rg = rings(calls2)[0];
    ok("波纹环随相位放大变淡", rg != null && near(rg[3], 5 * k, 1e-9)
      && propSeq(calls2, "lineWidth").some((v) => near(v, 1.5 * k, 1e-9))
      && propSeq(calls2, "globalAlpha").some((v) => near(v, 0.9 * (1 - pQ), 1e-9)));
    const ri = calls2.indexOf(rg);
    const di = calls2.findIndex((c) => c[0] === "arc" && c[3] === 7 && near(c[1], sp[0], 1e-9));
    ok("波纹环画在该标记 dot 前", ri < di
      && near(rg[1], sp[0], 1e-9) && near(rg[2], sp[1], 1e-9));
    // 周期回卷：time=2400ms 与 time=0 同相位（模运算归一）
    const { ctx: c3, calls: calls3 } = mockCtx();
    draw.drawFrame(c3, 375, 667, st, [mk], { time: 2400 });
    const { ctx: c4, calls: calls4 } = mockCtx();
    draw.drawFrame(c4, 375, 667, st, [mk], { time: 0 });
    ok("周期回卷：2400ms 与 0 同相位",
      JSON.stringify(rings(calls3)) === JSON.stringify(rings(calls4)));
    // 量化档内同环：42ms 落 0 档（floor(42×57/2400)=0）环逐位同 0ms，43ms 跨档
    // （step=1，r≈5.452≠5）环即变——档内不重画几何的量化行为被钉死
    const { ctx: c6, calls: calls6 } = mockCtx();
    draw.drawFrame(c6, 375, 667, st, [mk], { time: 42 });
    const { ctx: c7, calls: calls7 } = mockCtx();
    draw.drawFrame(c7, 375, 667, st, [mk], { time: 43 });
    ok("相位量化：42ms 同 0 档环逐位同 0ms，43ms 跨档环变",
      JSON.stringify(rings(calls6)) === JSON.stringify(rings(calls4))
      && JSON.stringify(rings(calls7)) !== JSON.stringify(rings(calls4)));
    // 裁剪在波纹前：出视口标记 dot 与波纹整跳过
    const { ctx: c5, calls: calls5 } = mockCtx();
    draw.drawFrame(c5, 375, 667, st,
      [{ name: "洛杉矶", country: "", x: 5, y: 50, side: "left", trip: "" }], { time: 600 });
    ok("出视口标记无波纹环", rings(calls5).length === 0);
  }

  // 量宽缓存（labelMetrics 三值同源一次测全存）：同标记第二帧起零 measureText，
  // fillText 锚点直接由缓存 nameW/countryW 推出（甲乙为新名，避开上文已缓存标记）
  {
    const st = { tx: -479.5, ty: 0, s: 1.334 };
    const markers = [
      { name: "测城甲", country: "", x: 50, y: 50, side: "left", trip: "" },
      { name: "测城乙", country: "测国", x: 55, y: 45, side: "right", trip: "trip3" }
    ];
    const { ctx, calls, stat } = mockCtx();
    draw.drawFrame(ctx, 375, 667, st, markers);
    ok("首帧每标签恰测一次（无国名 1 次、有国名 2 次）", stat.mt === 3, "mt=" + stat.mt);
    const { ctx: c2, stat: s2 } = mockCtx();
    draw.drawFrame(c2, 375, 667, st, markers);
    ok("第二帧起零测量（全走缓存）", s2.mt === 0, "mt=" + s2.mt);
    // mock 7px/字符：nameW=21、countryW=18（含 +4 间距）、boxW=+2*9
    const sx = draw.planeToScreen(st, 0.55 * logic.MAP_W, 0.45 * logic.MAP_H)[0];
    const nameW = 3 * 7, countryW = 2 * 7 + 4, boxW = nameW + countryW + 18;
    const nameCall = calls.filter((c) => c[0] === "fillText" && c[1] === "测城乙")[0];
    ok("右缘 name 右对齐锚=框内缘让出 countryW",
      nameCall != null && near(nameCall[2], sx + 22 + 12 + boxW - 9 - countryW, 1e-9));
    const countryCall = calls.filter((c) => c[0] === "fillText" && c[1] === "测国")[0];
    ok("国名接 name 锚 +4 间距",
      countryCall != null && near(countryCall[2], nameCall[2] + 4, 1e-9));
  }

  // 静态层离屏缓存（Leaflet Canvas renderer「不变不重画」+ 经典离屏位图思想）：
  // 键命中帧主画布只剩 blit+标记层，键变帧重绘缓存位图；progress 生长帧与无缓存
  // 调用（极老基础库兜底）等价旧直绘路径
  {
    const st = { tx: -570, ty: -76, s: 1 };
    const nOp = (calls, op) => calls.filter((c) => c[0] === op).length;
    // 基准：无缓存直绘的静态层笔画总量（beginPath=陆+网格+航线+端点圆）
    const base = mockCtx();
    draw.drawFrame(base.ctx, 375, 667, st, []);
    const baseOps = nOp(base.calls, "beginPath");
    ok("无 staticCache 等价直绘（静态层照画、零 blit）",
      baseOps > 0 && nOp(base.calls, "drawImage") === 0);
    // 键首帧：缓存位图收全量静态层；主画布只剩 clearRect+drawImage 两笔
    const cacheCtx = mockCtx();
    const cache = { canvas: {}, ctx: cacheCtx.ctx, key: null };
    const main = mockCtx();
    draw.drawFrame(main.ctx, 375, 667, st, [], { staticCache: cache, time: 0 });
    ok("键未命中帧重绘缓存位图（缓存收全量静态层）",
      nOp(cacheCtx.calls, "beginPath") === baseOps,
      "cache=" + nOp(cacheCtx.calls, "beginPath") + " base=" + baseOps);
    ok("键未命中帧主画布只剩 clearRect+drawImage（位图整幅 blit）",
      main.calls.length === 2 && main.calls[0][0] === "clearRect"
      && main.calls[1][0] === "drawImage" && main.calls[1][1] === cache.canvas
      && main.calls[1][2] === 0 && main.calls[1][3] === 0
      && main.calls[1][4] === 375 && main.calls[1][5] === 667);
    // 键命中第二帧：缓存零重绘，主画布仍只剩 blit
    const main2 = mockCtx();
    draw.drawFrame(main2.ctx, 375, 667, st, [], { staticCache: cache, time: 1200 });
    ok("键命中帧缓存零重绘（位图复用）", nOp(cacheCtx.calls, "beginPath") === baseOps);
    ok("键命中帧主画布仍只剩 clearRect+drawImage",
      main2.calls.length === 2 && main2.calls[1][0] === "drawImage");
    // 键变重绘：视图三元组与尺寸各自入键
    draw.drawFrame(main2.ctx, 375, 667, { tx: -571, ty: -76, s: 1 }, [],
      { staticCache: cache, time: 0 });
    ok("视图变化触发重绘缓存位图", nOp(cacheCtx.calls, "beginPath") === baseOps * 2,
      "after tx=" + nOp(cacheCtx.calls, "beginPath"));
    draw.drawFrame(main2.ctx, 391, 667, { tx: -571, ty: -76, s: 1 }, [],
      { staticCache: cache, time: 0 });
    ok("尺寸变化入键触发重绘", nOp(cacheCtx.calls, "beginPath") === baseOps * 3);
    // 瓦片落定代数入键：tilesGen 变化触发换代重绘（首帧落定后静态层重画收新瓦片）
    if (typeof draw.tilesForTest === "function") draw.tilesForTest(new Map(), 5);
    draw.drawFrame(main2.ctx, 375, 667, { tx: -571, ty: -76, s: 1 }, [],
      { staticCache: cache, time: 0 });
    ok("瓦片落定代数变化入键触发重绘", nOp(cacheCtx.calls, "beginPath") === baseOps * 4);
    if (typeof draw.tilesForTest === "function") draw.tilesForTest(new Map(), 0);
    // progress 生长帧绕过缓存：主画布直绘静态层、零 blit，缓存位图不增量
    const prog = mockCtx();
    draw.drawFrame(prog.ctx, 375, 667, st, [], { staticCache: cache, progress: [0.5], time: 0 });
    ok("progress 生长帧绕过缓存直绘（零 blit、缓存不增量）",
      nOp(prog.calls, "drawImage") === 0 && nOp(prog.calls, "beginPath") > 0
      && nOp(cacheCtx.calls, "beginPath") === baseOps * 4);
  }

  // <<A6>>
}

// ---- 4 map-geo 数据形状校验（矢量陆地退役：map-geo 只余航线段）--------------
sec("4 map-geo 数据形状");
{
  // routes: [x1,y1,cx,cy,x2,y2,mode] 量化整数（viewBox×10 → 0..10000/0..5000）
  let badRoute = null;
  for (const r of GEO.routes) {
    const okShape = Array.isArray(r) && r.length === 7 && r.every(Number.isInteger)
      && (r[6] === 0 || r[6] === 1)
      && r[0] >= 0 && r[0] <= 10000 && r[1] >= 0 && r[1] <= 5000
      && r[4] >= 0 && r[4] <= 10000 && r[5] >= 0 && r[5] <= 5000;
    if (!okShape) badRoute = JSON.stringify(r);
  }
  ok("航线 7 元组整数域（端点界内、mode 0/1）", GEO.routes.length > 0 && badRoute === null, badRoute);
  ok("矢量陆地退役（map-geo 无 world 字段，地形瓦片是唯一底图）", !GEO_HAS_WORLD);
}

// ---- 5 build.js 常量与 map-logic 真源一致性 ----------------------------------
sec("5 build.js 常量一致");
{
  const src = readSrc(path.join(MP, "build.js"));
  const num = (k) => Number((src.match(new RegExp("const " + k + " = (-?\\d+)")) || [])[1]);
  ok("MAP_W/MAP_H 与真源一致", num("MAP_W") === logic.MAP_W && num("MAP_H") === logic.MAP_H);
  ok("纬度裁切 83N/-60S（经纬网分母 143 同源）",
    num("LAT_TOP") === 83 && num("LAT_BOTTOM") === -60 && num("LAT_TOP") - num("LAT_BOTTOM") === 143);
  ok("build.js 含 map-geo 投影输出", /data.*map-geo/.test(src) && /toString|JSON\.stringify/.test(src));
}

// ---- 6 旧管线退役清扫 --------------------------------------------------------
sec("6 旧管线清扫");
{
  const gone = [
    "ci/build-map-layers.mjs", "ci/build-map-tiles.mjs", "ci/sync-map-logic.mjs",
    "miniprogram/assets/map-base.png", "miniprogram/assets/map-routes.png",
    "miniprogram/assets/routes.svg", "miniprogram/assets/world-map.svg",
    "miniprogram/pages/index/map-logic.wxs", "miniprogram/pages/index/mapGesture.wxs"
  ];
  const left = gone.filter((p) => fs.existsSync(path.join(ROOT, p)));
  ok("wxs/瓦片/SVG 资产/旧 ci 脚本零残留", left.length === 0, JSON.stringify(left));
  const tiles = fs.existsSync(path.join(MP, "assets"))
    ? fs.readdirSync(path.join(MP, "assets")).filter((n) => /^map-tile-/.test(n))
    : [];
  ok("瓦片切图零残留", tiles.length === 0, JSON.stringify(tiles));
  ok("wxml 无 <wxs> 绑定", !/<wxs/.test(readSrc(path.join(IDX, "index.wxml"))));
}

// <<A7>>

// ---- 7 页面接线静态断言 ------------------------------------------------------
sec("7 页面接线");
{
  const wxml = readSrc(path.join(IDX, "index.wxml")).replace(/<!--[\s\S]*?-->/g, "");
  ok("wxml canvas 2d 全屏铺底", /<canvas\s+type="2d"\s+id="map"/.test(wxml));
  ok("wxml 四向 touch 绑在 .page 容器",
    ["Start", "Move", "End", "Cancel"].every((k) =>
      wxml.includes(`catch:touch${k.toLowerCase()}="onMapTouch${k}"`)));
  ok("wxml 回中按钮 + 纯浮层无数据绑定逻辑", wxml.includes('bind:tap="onHomeTap"')
    && !/wx:if|setData/.test(wxml));

  const js = readSrc(path.join(IDX, "index.js"));
  ok("js require 三模块（logic/draw/gesture）",
    js.includes('require("./map-logic.js")') && js.includes('require("./map-draw.js")')
    && js.includes('require("./map-gesture.js")'));
  ok("js 触摸事件逐向转发手势状态机",
    ["Start", "Move", "End", "Cancel"].every((k) =>
      new RegExp(`onMapTouch${k}\\(e\\)\\s*\\{[^}]*gesture\\.touch${k.toLowerCase()}\\(e\\)`).test(js)));
  ok("js 每帧唯一入口 drawFrame + tap 命中 hitMarker",
    /draw\.drawFrame\(this\._ctx/.test(js) && /draw\.hitMarker\(/.test(js));
  ok("js createGesture 注入 render/onTap", /createGesture\(opts\)/.test(js)
    && /const opts = \{[\s\S]*?render:[\s\S]*?onTap:/.test(js));
  ok("js onReady 经 createSelectorQuery 取 canvas node",
    js.includes('createSelectorQuery()') && js.includes('node.getContext("2d")'));
}

// ---- 8 单帧驱动器合流（map-frame，maplibre frame_manager 同思想）-------------
sec("8 单帧驱动器合流");
{
  const { createFrameLoop, PULSE_STEP } = require(path.join(IDX, "map-frame.js"));
  ok("PULSE_STEP 波纹节流 41ms（~24fps）", PULSE_STEP === 41);

  // 假 rAF：一帧队列 pump() 逐帧以递增时间戳派发；requests 计数供 start 幂等断言
  function fakeRAF() {
    let t = 0, seq = 0, requests = 0;
    const q = [];
    return {
      request(cb) { requests++; const id = ++seq; q.push({ id: id, cb: cb }); return id; },
      cancel(id) { const i = q.findIndex((x) => x.id === id); if (i >= 0) q.splice(i, 1); },
      pump() { t += 16.7; const cur = q.splice(0); for (let i = 0; i < cur.length; i++) cur[i].cb(t); },
      pending: () => q.length,
      requests: () => requests
    };
  }

  // 空闲波纹节流：last 只在真实渲染推进，41ms 边界外不重绘
  {
    const r = fakeRAF();
    let renders = 0;
    const loop = createFrameLoop(r.request, r.cancel, () => renders++);
    loop.start();
    r.pump(); // t≈16.7 < 41
    r.pump(); // t≈33.4 < 41
    ok("首两帧 t<PULSE_STEP 空闲不渲染", renders === 0);
    r.pump(); // t≈50.1 ≥ 41 → 渲染，last=50.1
    ok("41ms 边界到达才渲染", renders === 1);
    r.pump(); r.pump(); // t≈66.8 / 83.5，距 last < 41
    r.pump(); // t≈100.2 距 last 50.1 ≥ 41 → 渲染
    ok("节流节奏 ~24fps（不逐帧重绘）", renders === 2);
    loop.stop();
  }

  // 手势帧合流：帧回调占用的帧波纹让位且 last 不推进——手势一停下一帧即恢复
  {
    const r = fakeRAF();
    let renders = 0;
    const fired = [];
    const loop = createFrameLoop(r.request, r.cancel, () => renders++);
    loop.start();
    loop.schedule(() => fired.push("a")); // 手势 invalidate 连登记三个帧回调
    loop.schedule(() => fired.push("b"));
    loop.schedule(() => fired.push("c"));
    r.pump(); // 同帧积压下一帧一次清空
    ok("同帧三回调依序各执行一次", fired.join("") === "abc");
    loop.schedule(() => {}); r.pump(); // t≈33.4
    loop.schedule(() => {}); r.pump(); // t≈50.1 ≥ 41 但有回调 → 让位
    ok("回调占用的帧波纹让位", renders === 0);
    r.pump(); // t≈66.8 无回调：last 仍 0 → 立即渲染
    ok("手势停后下一帧即恢复波纹（不欠账）", renders === 1);
    loop.stop();
  }

  // cancel：撤未执行的帧回调；已执行的 id 为 no-op 不抛
  {
    const r = fakeRAF();
    const fired = [];
    const loop = createFrameLoop(r.request, r.cancel, () => {});
    loop.start();
    const id1 = loop.schedule(() => fired.push("a"));
    const id2 = loop.schedule(() => fired.push("b"));
    loop.cancel(id1);
    r.pump();
    ok("cancel 撤帧回调不执行", fired.join("") === "b");
    loop.cancel(id1); // 已执行
    r.pump();
    ok("已执行 id cancel 为 no-op", fired.join("") === "b");
    loop.stop();
  }

  // stop 保留挂起帧队列：重新 start 后挂起帧继续跑（onHide→onShow 动画帧续跑，
  // 墙钟进度自会快进）；stop 撤走的是循环 tick 本身
  {
    const r = fakeRAF();
    let fired = 0;
    const loop = createFrameLoop(r.request, r.cancel, () => {});
    loop.start();
    loop.schedule(() => fired++);
    loop.stop();
    ok("stop 撤走循环 tick（rAF 队列清空）", r.pending() === 0);
    loop.start();
    r.pump();
    ok("重启后挂起帧续跑", fired === 1);
    loop.stop();
  }

  // start 幂等：running 中重复 start 不叠 tick（防僵尸帧循环）
  {
    const r = fakeRAF();
    const loop = createFrameLoop(r.request, r.cancel, () => {});
    loop.start();
    loop.start();
    ok("重复 start 不叠 tick", r.requests() === 1);
    loop.stop();
  }

  // 索引接线静态断言：rAF 存在才建 frameLoop 并把手势调度注入同一循环；
  // startPulse/stopPulse 收敛到 frameLoop；renderMap 全帧唯一入口不破
  {
    const js = readSrc(path.join(IDX, "index.js"));
    ok("js require 四模块含 map-frame", js.includes('require("./map-frame.js")'));
    ok("js rAF 存在才建 frameLoop 并注入手势调度",
      /if \(node\.requestAnimationFrame\) \{[\s\S]*?createFrameLoop\(/.test(js)
      && /opts\.requestFrame = \(cb\) => this\._frameLoop\.schedule\(cb\)/.test(js)
      && /opts\.cancelFrame = \(id\) => this\._frameLoop\.cancel\(id\)/.test(js));
    ok("js 波纹循环 startPulse/stopPulse 走 frameLoop",
      /startPulse\(\) \{[\s\S]*?_frameLoop\.start\(\)/.test(js)
      && /stopPulse\(\) \{[\s\S]*?_frameLoop\.stop\(\)/.test(js));
    ok("js renderMap 仍为全帧唯一入口", /draw\.drawFrame\(this\._ctx/.test(js));
    ok("js 静态层离屏缓存接线（onReady 建、renderMap 传入、失败兜底 null）",
      /this\._staticCache = buildStaticCache\(this\._areaW, this\._areaH, this\._dpr\)/.test(js)
      && /staticCache: this\._staticCache/.test(js)
      && /wx\.createOffscreenCanvas\(\{ type: "2d"/.test(js)
      && /cctx\.scale\(dpr, dpr\)/.test(js)
      && /catch \(e\) \{\s*return null;/.test(js));
    // 活动帧省波纹（maplibre move 期间降级渲染思想）：gesture 的 render 回调恒为
    // 活动帧传 true，frameLoop 波纹回调与 setInterval 兜底不传——只有入口分流，
    // time 为 null 时绘制侧跳波纹环已有「静态帧不画波纹环」行为断言覆盖
    ok("js 活动帧分流（gesture render 传 active、波纹循环与兜底不传）",
      /render: \(\) => this\.renderMap\(true\)/.test(js)
      && /createFrameLoop\([\s\S]*?\(\) => this\.renderMap\(\)\s*\)/.test(js)
      && /setInterval\(\(\) => this\.renderMap\(\), 41\)/.test(js));
    ok("js 活动帧 time 置 null 跳波纹（空闲帧墙钟照喂）",
      /time: active \? null : Date\.now\(\)/.test(js));
  }
}

// ---- 10 航线满段+端点圆+经纬网 Path2D 重放 ----------------------------------
sec("10 航线满段+端点圆+经纬网 Path2D 重放");
{
  function mockPath() {
    const ops = [];
    return {
      ops: ops,
      moveTo(x, y) { ops.push(["moveTo", x, y]); },
      lineTo(x, y) { ops.push(["lineTo", x, y]); },
      quadraticCurveTo(qx, qy, ex, ey) { ops.push(["quadraticCurveTo", qx, qy, ex, ey]); },
      closePath() { ops.push(["closePath"]); },
      rect(x, y, w, h) { ops.push(["rect", x, y, w, h]); },
      arc(x, y, r, a0, a1) { ops.push(["arc", x, y, r, a0, a1]); },
      addPath(q) { ops.push(["addPath", q]); }
    };
  }
  function recCtx(px) {
    const calls = [];
    let si = 0;
    const ctx = new Proxy({}, {
      get(_t, m) {
        if (m === "getImageData") {
          return (...a) => {
            calls.push([m, ...a]);
            const data = typeof px === "function" ? px(si++, a) : px;
            return { data: data || [1, 2, 3, 255] };
          };
        }
        return (...a) => { calls.push([m, ...a]); };
      },
      set(_t, k, v) { calls.push([":" + String(k), v]); return true; }
    });
    return { ctx, calls };
  }
  const count = (calls, name) => calls.filter((c) => c[0] === name).length;
  const geo = draw.geo();
  // 航线区域：首个 [7,5] setLineDash（drawRoutes 入口，经纬网是 [3,4]）到其后第一个
  // restore（drawRoutes 自己的收尾；端点圆只有 setLineDash 无 save，区域内无第二个）
  function routeRegion(calls) {
    const from = calls.findIndex((c) => c[0] === "setLineDash" && c[1] && c[1][0] === 7);
    let to = calls.length;
    for (let i = from + 1; i < calls.length; i++) {
      if (calls[i][0] === "restore") { to = i; break; }
    }
    return calls.slice(from + 1, to);
  }
  // 满段重放 stroke：带路径对象且含 quad 的 stroke（rp 路径）——端点 ep stroke
  //（含 arc）与陆地 merged（区外）不入列
  const hasQuad = (c) => c.length === 2 && c[1] && c[1].ops
    && c[1].ops.some((o) => o[0] === "quadraticCurveTo");
  const hasArc = (c) => c.length === 2 && c[1] && c[1].ops
    && c[1].ops.some((o) => o[0] === "arc");
  const routeStrokes = (calls) => routeRegion(calls)
    .filter((c) => c[0] === "stroke" && hasQuad(c));
  // 端点圆重放：区域内带 arc 路径对象的 stroke/fill（ep 重放）
  const epStrokes = (calls) => routeRegion(calls)
    .filter((c) => c[0] === "stroke" && hasArc(c));
  const epFills = (calls) => routeRegion(calls)
    .filter((c) => c[0] === "fill" && hasArc(c));
  // 经纬网区域：首个 [3,4] setLineDash（drawGraticule 入口）到其后下一个
  // setLineDash（drawRoutes 入口 [7,5]）之间
  function gratRegion(calls) {
    const from = calls.findIndex((c) => c[0] === "setLineDash" && c[1] && c[1][0] === 3);
    let to = calls.length;
    for (let i = from + 1; i < calls.length; i++) {
      if (calls[i][0] === "setLineDash") { to = i; break; }
    }
    return calls.slice(from + 1, to);
  }
  // 经纬网重放 stroke：区域内带路径对象的 stroke（grat 重放，唯一带 ops 者）
  const gratStroke = (calls) => gratRegion(calls).find((c) => c[0] === "stroke"
    && c.length === 2 && c[1] && c[1].ops);
  // 路径 op 序（moveTo/lineTo/closePath 调用或路径对象 ops 同构投影）
  const pathOps = (calls) => calls.filter((c) => c[0] === "moveTo" || c[0] === "lineTo"
    || c[0] === "closePath");
  // 旧直绘逐段路径序：区域里每个 quad 及其紧前的 moveTo（每满段恰一对相邻；
  // 生长段无相邻对不受影响——本节基线帧全满段）
  const legacyPairs = (calls) => {
    const reg = routeRegion(calls);
    const out = [];
    for (let i = 1; i < reg.length; i++) {
      if (reg[i][0] === "quadraticCurveTo" && reg[i - 1][0] === "moveTo") {
        out.push([reg[i - 1], reg[i]]);
      }
    }
    return out;
  };
  // 样式序投影：区域里 ":strokeStyle"/":fillStyle" 赋值序列（端点圆转重放后 arc
  // 不再直绘，投影收窄到样式集序——fillStyle 先于 fill、strokeStyle 先于 stroke
  // 的插位不变）
  const styleSeq = (calls) => routeRegion(calls)
    .filter((c) => c[0] === ":strokeStyle" || c[0] === ":fillStyle")
    .map((c) => [c[0], c[1]]);

  const ST = { tx: -479.5, ty: 0, s: 1.334 };  // 网格/航线全显
  const ST3 = { tx: -500, ty: -30, s: 1.334 }; // 与 ST 大叠（跨帧同源断言用）

  // 旧直绘基线（无 canvas 帧）：每可见段恰一对相邻 moveTo+quad
  const baseR = recCtx();
  draw.drawFrame(baseR.ctx, 375, 667, ST, []);
  const pairs = legacyPairs(baseR.calls);
  ok("直绘基线：每可见段恰一对相邻 moveTo+quad",
    pairs.length > 0 && pairs.every((p) => p[0][0] === "moveTo" && p[1][0] === "quadraticCurveTo"));
  const V = pairs.length; // 初始视图可见段数
  const gratLegacy = pathOps(gratRegion(baseR.calls)); // 旧直绘经纬网线序（基线无 canvas）

  // 探测成功 → 满段重放：区域零 quad/arc/lineTo 直绘、stroke(路径对象) 数=可见
  // 段数/端点数、重放几何与旧直绘逐位同源（/10 坐标同序）、样式序不变
  {
    const cv = { createPath2D: () => mockPath() };
    const { ctx, calls } = recCtx();
    draw.drawFrame(ctx, 375, 667, ST, [], { canvas: cv });
    const rs = routeStrokes(calls);
    ok("满段零 quad 直绘（stroke(路径对象) 替代）",
      count(routeRegion(calls), "quadraticCurveTo") === 0 && rs.length === V);
    ok("重放段几何=旧直绘逐位（moveTo+quadraticCurveTo /10 坐标同序）",
      JSON.stringify(rs.map((s) => s[1].ops)) === JSON.stringify(pairs));
    // 端点圆重放：每可见段起/终各一圆（fill+stroke 各一次），零 arc 直绘；
    // 几何=旧 beginPath+arc 逐位（/10 坐标+半径 4.5+全域角，起终序同插位）
    const vpST = [(-ST.tx) / ST.s, (-ST.ty) / ST.s, (375 - ST.tx) / ST.s, (667 - ST.ty) / ST.s];
    const epExpect = geo.routes.map((r, i) => {
      const b = [Math.min(r[0], r[2], r[4]) / 10 - 6, Math.min(r[1], r[3], r[5]) / 10 - 6,
        Math.max(r[0], r[2], r[4]) / 10 + 6, Math.max(r[1], r[3], r[5]) / 10 + 6];
      if (!logic.bboxOverlap(b, vpST)) return null;
      return [[["arc", r[0] / 10, r[1] / 10, 4.5, 0, Math.PI * 2]],
        [["arc", r[4] / 10, r[5] / 10, 4.5, 0, Math.PI * 2]]];
    }).filter(Boolean).flat();
    ok("端点圆零 arc 直绘（ep fill+stroke 零坐标重放，2V 组）",
      count(routeRegion(calls), "arc") === 0
      && epFills(calls).length === 2 * V && epStrokes(calls).length === 2 * V);
    ok("ep 几何=旧 beginPath+arc 逐位（/10 坐标+半径 4.5+全域角，起终序同插位）",
      JSON.stringify(epFills(calls).map((c) => c[1].ops)) === JSON.stringify(epExpect)
      && JSON.stringify(epStrokes(calls).map((c) => c[1].ops)) === JSON.stringify(epExpect));
    ok("经纬网重放：区域零 lineTo 直绘、grat stroke 几何=旧直绘逐位",
      pathOps(gratRegion(calls)).length === 0 && gratStroke(calls)
      && JSON.stringify(gratStroke(calls)[1].ops) === JSON.stringify(gratLegacy));
    ok("样式序不变（strokeStyle/fillStyle 赋值序列同源）",
      JSON.stringify(styleSeq(calls)) === JSON.stringify(styleSeq(baseR.calls)));
  }

  // memo 路径只建一次（探测 4 + 航线段数 + 经纬网 1 + 端点圆 2×航线段数），
  // 第二帧零重探零重建、航线/端点/网路径对象跨帧同源（陆地 merged 随矢量陆地退役，
  // 瓦片底图帧不再有帧级路径构建）
  {
    let made = 0;
    const cv = { createPath2D: () => { made++; return mockPath(); } };
    const { ctx, calls } = recCtx();
    draw.drawFrame(ctx, 375, 667, ST, [], { canvas: cv });
    const n1 = made;
    ok("memo 路径构建一次（探测4 + 航线 + 经纬网 + 端点圆2×航线）",
      made === 4 + geo.routes.length + 1 + 2 * geo.routes.length);
    const len1 = calls.length;
    const rs1 = routeStrokes(calls).map((s) => s[1]);
    const ef1 = epFills(calls).map((c) => c[1]);
    const g1 = gratStroke(calls) && gratStroke(calls)[1];
    draw.drawFrame(ctx, 375, 667, ST3, [], { canvas: cv });
    const rs2 = routeStrokes(calls.slice(len1)).map((s) => s[1]);
    const ef2 = epFills(calls.slice(len1)).map((c) => c[1]);
    ok("第二帧零重探零重建（航线/端点/网路径跨帧同源，帧级 merged 随陆地退役归零）",
      made - n1 === 0 && rs2.length > 0 && rs2.some((p) => rs1.indexOf(p) >= 0)
      && ef2.length > 0 && ef2.some((p) => ef1.indexOf(p) >= 0)
      && g1 && gratStroke(calls.slice(len1))[1] === g1);
  }

  // 生长帧分流：一个可见段 p=0.5 仍直绘（qPartial 部分几何逐位）、其余满段走重放、
  // 生长段端点圆只画起点（arc 2V-1）
  {
    // 可见性复算（与 routeBBoxes 同式）：取首个可见段做半程
    const vp = [(-ST.tx) / ST.s, (-ST.ty) / ST.s, (375 - ST.tx) / ST.s, (667 - ST.ty) / ST.s];
    const vis = geo.routes.map((r) => {
      const b = [Math.min(r[0], r[2], r[4]) / 10 - 6, Math.min(r[1], r[3], r[5]) / 10 - 6,
        Math.max(r[0], r[2], r[4]) / 10 + 6, Math.max(r[1], r[3], r[5]) / 10 + 6];
      return logic.bboxOverlap(b, vp);
    });
    const gi = vis.indexOf(true);
    const prog = geo.routes.map(() => 1);
    prog[gi] = 0.5;
    // qPartial 期望值（与 map-draw 同式逐位算出）
    const r = geo.routes[gi];
    const x1 = r[0] / 10, y1 = r[1] / 10, cx = r[2] / 10, cy = r[3] / 10;
    const x2 = r[4] / 10, y2 = r[5] / 10;
    const t = 0.5, u = 1 - t;
    const qx = x1 + (cx - x1) * t, qy = y1 + (cy - y1) * t;
    const ex = u * u * x1 + 2 * u * t * cx + t * t * x2;
    const ey = u * u * y1 + 2 * u * t * cy + t * t * y2;
    const cv = { createPath2D: () => mockPath() };
    const { ctx, calls } = recCtx();
    draw.drawFrame(ctx, 375, 667, ST, [], { canvas: cv, progress: prog });
    const qs = routeRegion(calls).filter((c) => c[0] === "quadraticCurveTo");
    ok("生长帧：仅生长段直绘 quad，其余满段走重放",
      qs.length === 1 && routeStrokes(calls).length === V - 1);
    ok("生长段 qPartial 几何逐位（de Casteljau 截断坐标同式）",
      JSON.stringify(qs[0].slice(1)) === JSON.stringify([qx, qy, ex, ey]));
    ok("生长段只画起点端点（ep 重放 2V-1 组、零 arc 直绘）",
      epFills(calls).length === 2 * V - 1 && epStrokes(calls).length === 2 * V - 1
      && count(routeRegion(calls), "arc") === 0);
  }

  // 探测拒绝（第三采样=stroke 变换采样不暗）→ 航线/端点/经纬网重放一并永退旧直绘
  {
    const cv = { createPath2D: () => mockPath() };
    const { ctx, calls } = recCtx((i) => (i === 2 ? [255, 255, 255, 255] : [1, 2, 3, 255]));
    draw.drawFrame(ctx, 375, 667, ST, [], { canvas: cv });
    ok("stroke 变换采样拒绝退旧直绘（恰三次采样、区域 quad=可见段数、端点圆 arc=2V、网线序同源）",
      count(calls, "getImageData") === 3
      && count(routeRegion(calls), "quadraticCurveTo") === V
      && count(routeRegion(calls), "arc") === 2 * V
      && JSON.stringify(pathOps(gratRegion(calls))) === JSON.stringify(gratLegacy));
  }

  // 无工厂（无 createPath2D 且无全局 Path2D）→ 零探测直退旧直绘
  {
    const saved = globalThis.Path2D;
    globalThis.Path2D = undefined;
    const { ctx, calls } = recCtx();
    draw.drawFrame(ctx, 375, 667, ST, [], { canvas: {} });
    if (saved === undefined) delete globalThis.Path2D; else globalThis.Path2D = saved;
    ok("无工厂零探测直退旧直绘（区域 quad=可见段数、端点圆 arc=2V、网线序同源）",
      count(calls, "getImageData") === 0
      && count(routeRegion(calls), "quadraticCurveTo") === V
      && count(routeRegion(calls), "arc") === 2 * V
      && JSON.stringify(pathOps(gratRegion(calls))) === JSON.stringify(gratLegacy));
  }
}

// ---- 11 标记层 dot 两圆+标签圆角框逐元素原位重放 ------------------------------
sec("11 标记层 dot 两圆+标签圆角框逐元素原位重放");
{
  // 记录式 Path2D 替身：第 9/10 节同款 + arcTo（标签框 roundRect 四弧构建用）
  function mockPath() {
    const ops = [];
    return {
      ops: ops,
      moveTo(x, y) { ops.push(["moveTo", x, y]); },
      lineTo(x, y) { ops.push(["lineTo", x, y]); },
      quadraticCurveTo(qx, qy, ex, ey) { ops.push(["quadraticCurveTo", qx, qy, ex, ey]); },
      closePath() { ops.push(["closePath"]); },
      rect(x, y, w, h) { ops.push(["rect", x, y, w, h]); },
      arc(x, y, r, a0, a1) { ops.push(["arc", x, y, r, a0, a1]); },
      arcTo(x1, y1, x2, y2, r) { ops.push(["arcTo", x1, y1, x2, y2, r]); },
      addPath(q) { ops.push(["addPath", q]); }
    };
  }
  // 第 9 节 recCtx 同款 + measureText 确定化返 {width:40}（labelMetrics 量宽确定化：
  // nameW=40、countryW=44/0、boxW=102/58，样式+文本投影断言才可比）+ getImageData
  // 按采样序号出像素（标记探针三采样接在静态探针三采样之后，si=4=标记探针第二采样）
  function recCtx(px) {
    const calls = [];
    let si = 0;
    const ctx = new Proxy({}, {
      get(_t, m) {
        if (m === "getImageData") {
          return (...a) => {
            calls.push([m, ...a]);
            const data = typeof px === "function" ? px(si++, a) : px;
            return { data: data || [1, 2, 3, 255] };
          };
        }
        if (m === "measureText") {
          return (...a) => { calls.push([m, ...a]); return { width: 40 }; };
        }
        return (...a) => { calls.push([m, ...a]); };
      },
      set(_t, k, v) { calls.push([":" + String(k), v]); return true; }
    });
    return { ctx, calls };
  }
  const count = (calls, name) => calls.filter((c) => c[0] === name).length;
  const first = (calls, name) => calls.findIndex((c) => c[0] === name);
  // 标记层区域：drawStatic 收尾 restore（全帧最后一个 restore）之后——探测画点在
  // clearRect 之前不入列，静态层在 save/restore 内不入列
  const markerRegion = (calls) => calls.slice(calls.map((c) => c[0]).lastIndexOf("restore") + 1);
  const hasOps = (c) => c.length === 2 && c[1] && c[1].ops;
  const arcOnly = (c) => hasOps(c) && c[1].ops.length === 1 && c[1].ops[0][0] === "arc";
  const boxOps = (c) => hasOps(c) && c[1].ops.some((o) => o[0] === "arcTo");
  const dotFills = (calls) => markerRegion(calls).filter((c) => c[0] === "fill" && arcOnly(c));
  const boxFills = (calls) => markerRegion(calls).filter((c) => c[0] === "fill" && boxOps(c));
  const boxStrokes = (calls) => markerRegion(calls).filter((c) => c[0] === "stroke" && boxOps(c));
  // 波纹环重放识别：stroke(仅 arc 的路径对象)——dot/端点圆是 fill、框是 arcTo，互不污染
  const ringStrokes = (calls) => markerRegion(calls).filter((c) => c[0] === "stroke" && arcOnly(c));
  // 裸索引守卫（回滚态无路径对象时优雅抓红不崩门禁）
  const head = (arr) => (arr.length > 0 ? arr[0][1] : undefined);
  const lastOf = (arr) => (arr.length > 0 ? arr[arr.length - 1][1] : undefined);
  // 样式+文本投影：标记层样式赋值与文本绘制序列（直绘 op 与重放 op 都不入列——
  // 两分支应同源的正是样式集序与 fillText 参数）
  const SEQ = [":fillStyle", ":strokeStyle", ":lineWidth", ":globalAlpha", ":font",
    ":textAlign", ":textBaseline"];
  const markerSeq = (calls) => markerRegion(calls)
    .filter((c) => SEQ.indexOf(c[0]) >= 0 || c[0] === "fillText")
    .map((c) => JSON.stringify(c));

  // 甲右置无国名（boxW=58）、乙右缘翻左（boxW=102 验 labelFlip 换边）、丙 trip 左下
  // 右置、丁视锥外被裁（CULL_PAD=200）——四标记覆盖翻边/避让保活/裁剪三态
  const MK = [
    { name: "甲", x: 50, y: 40 },
    { name: "乙", x: 60, y: 30, country: "乙国" },
    { name: "丙", x: 30, y: 55, trip: true, country: "丙国" },
    { name: "丁", x: 99, y: 50 }
  ];
  const ST = { tx: -479.5, ty: 0, s: 1.334 };
  const ST3 = { tx: -500, ty: -30, s: 1.334 };
  const scr = (st, m) => [(m.x / 100) * 1000 * st.s + st.tx, (m.y / 100) * 500 * st.s + st.ty];
  // 视锥同式复算（CULL_PAD=200）：出视口标记整跳过，不建路径不入避让池
  const vis = (st) => MK.filter((m) => {
    const [sx, sy] = scr(st, m);
    return sx >= -200 && sx <= 575 && sy >= -200 && sy <= 867;
  });
  // 期望几何同式复算：dot 两圆（ring 7=DOT_R+DOT_RING、core 5、全域角）按绘制序
  const dotExpect = (ms, st) => {
    const out = [];
    for (const m of ms) {
      const [sx, sy] = scr(st, m);
      out.push([["arc", sx, sy, 7, 0, Math.PI * 2]], [["arc", sx, sy, 5, 0, Math.PI * 2]]);
    }
    return out;
  };
  // 标签框同式复算：met（measureText 恒 40）→ logic.labelFlip 定边 → roundRect 四弧
  //（moveTo(x+r,y)+四 arcTo+closePath，与 map-draw roundRect 逐位同式）
  const metOf = (m) => {
    const countryW = m.country ? 44 : 0;
    return { nameW: 40, countryW: countryW, boxW: 40 + countryW + 18 };
  };
  const boxExpect = (ms, st) => {
    const gap = 34, boxH = 22, r = 2;
    const out = [];
    for (const m of ms) {
      const [sx, sy] = scr(st, m);
      const met = metOf(m);
      const side = logic.labelFlip(sx, m.side, met.boxW, 375, gap);
      const bx = side === "left" ? sx - gap - met.boxW : sx + gap;
      const x = bx, y = sy - boxH / 2, w = met.boxW, h = boxH;
      out.push([
        ["moveTo", x + r, y],
        ["arcTo", x + w, y, x + w, y + h, r],
        ["arcTo", x + w, y + h, x, y + h, r],
        ["arcTo", x, y + h, x, y, r],
        ["arcTo", x, y, x + w, y, r],
        ["closePath"]
      ]);
    }
    return out;
  };
  // 文本量宽缓存预热：后续帧 labelWCache 全命中，标记层无 measureText/:font 噪声，
  // 基线与重放的样式+文本投影才同态可比
  draw.drawFrame(recCtx().ctx, 375, 667, ST, MK);
  // 旧直绘基线（无 canvas 帧 → mp=null 走旧 beginPath+arc/roundRect 直绘）
  const base0 = recCtx();
  draw.drawFrame(base0.ctx, 375, 667, ST, MK);
  const baseSel = recCtx();
  draw.drawFrame(baseSel.ctx, 375, 667, ST, MK, { selectedName: "甲" });

  // 探测与首帧重放：markerPaths 懒探测三采样接静态三采样之后（合计 6 采样）
  let made = 0;
  const cv = { createPath2D: () => { made++; return mockPath(); } };
  const A = recCtx();
  draw.drawFrame(A.ctx, 375, 667, ST, MK, { canvas: cv });
  ok("标记探测先于本帧清屏且两探针合计恰六采样（静态3+标记3）",
    first(A.calls, "getImageData") >= 0
    && first(A.calls, "getImageData") < first(A.calls, "clearRect")
    && count(A.calls, "getImageData") === 6);
  ok("dot 零 arc/beginPath 直绘、框零 moveTo/arcTo 直绘（fill/stroke(路径) 替代）",
    count(markerRegion(A.calls), "arc") === 0
    && count(markerRegion(A.calls), "beginPath") === 0
    && count(markerRegion(A.calls), "arcTo") === 0
    && count(markerRegion(A.calls), "moveTo") === 0
    && dotFills(A.calls).length === 2 * vis(ST).length
    && boxFills(A.calls).length === vis(ST).length
    && boxStrokes(A.calls).length === vis(ST).length);
  ok("dot 两圆几何=旧直绘逐位（/10 坐标+半径 7/5+全域角，标记原序、视锥外丁被裁）",
    JSON.stringify(dotFills(A.calls).map((c) => c[1].ops)) === JSON.stringify(dotExpect(vis(ST), ST)));
  ok("标签框几何=旧直绘逐位（moveTo+四 arcTo+closePath 圆角同式、乙翻左边）且框 fill/stroke 同源",
    JSON.stringify(boxFills(A.calls).map((c) => c[1].ops)) === JSON.stringify(boxExpect(vis(ST), ST))
    && boxFills(A.calls).every((c, i) => c[1] === boxStrokes(A.calls)[i][1]));
  ok("样式集序+文本=旧直绘逐位（fillStyle 先于 fill、trip 描边色、避让 keep 同）",
    JSON.stringify(markerSeq(A.calls)) === JSON.stringify(markerSeq(base0.calls)));

  // 选中帧：甲压顶最后画（dot+框末位），选中覆写插位不变
  const S = recCtx();
  draw.drawFrame(S.ctx, 375, 667, ST, MK, { canvas: cv, selectedName: "甲" });
  const selOrder = MK.slice().sort((a, b) => (a.name === "甲") - (b.name === "甲"))
    .filter((m) => vis(ST).indexOf(m) >= 0);
  ok("选中帧重放序=旧直绘逐位（甲压顶最后、描边覆写插位不变、dot 次序随排序）",
    JSON.stringify(markerSeq(S.calls)) === JSON.stringify(markerSeq(baseSel.calls))
    && JSON.stringify(dotFills(S.calls).map((c) => c[1].ops)) === JSON.stringify(dotExpect(selOrder, ST))
    && lastOf(boxFills(S.calls)) !== undefined
    && lastOf(boxFills(S.calls)) === lastOf(boxStrokes(S.calls)));
  // memo 命中/失效：键+引用同 → merged+波纹档路径（波纹帧 time 变时按档懒建 V 环，
  // D2 跨周期同档零重建）；markers 引用变或视图键变 → merged + 3V（dot 2V + 框 V）
  // 重建（delta 10，波纹档随换代作废）
  {
    const D = recCtx();
    const m0 = made;
    draw.drawFrame(D.ctx, 375, 667, ST, MK, { canvas: cv, time: 12345 });
    const m1 = made;
    const D2 = recCtx();
    const m1b = made;
    draw.drawFrame(D2.ctx, 375, 667, ST, MK, { canvas: cv, time: 14745 });
    const m1c = made;
    const mk2 = MK.slice();
    const A2 = recCtx();
    draw.drawFrame(A2.ctx, 375, 667, ST, mk2, { canvas: cv });
    const m2 = made;
    const A3 = recCtx();
    draw.drawFrame(A3.ctx, 375, 667, ST, mk2, { canvas: cv });
    const m3 = made;
    const C = recCtx();
    draw.drawFrame(C.ctx, 375, 667, ST3, MK, { canvas: cv });
    const m4 = made;
    // 帧级 merged 标记路径随重放架构退役：波纹帧只按档懒建 V 环、跨周期同档零建、
    // 引用变/视图变重建 3V（dot 2V + 框 V，环在无 time 帧不画不建）
    ok("memo：波纹帧按档懒建 V 环（delta=V）、跨周期 D2 同档零重建、引用变/视图变重建 3V（dot 2V+框 V）",
      m1 - m0 === vis(ST).length && m1c - m1b === 0
      && m2 - m1c === 3 * vis(ST).length && m3 - m2 === 0 && m4 - m3 === 3 * vis(ST).length
      && count(D.calls, "getImageData") === 0 && count(A2.calls, "getImageData") === 0
      && count(A3.calls, "getImageData") === 0 && count(C.calls, "getImageData") === 0);
    ok("键命中帧 dot/框路径跨帧同源（D 与 A 同引用；A2 重建后 A3 同引用）",
      head(dotFills(D.calls)) !== undefined && head(boxFills(D.calls)) !== undefined
      && head(dotFills(D.calls)) === head(dotFills(A.calls))
      && head(boxFills(D.calls)) === head(boxFills(A.calls))
      && head(dotFills(A3.calls)) === head(dotFills(A2.calls))
      && head(boxFills(A3.calls)) === head(boxFills(A2.calls))
      && head(dotFills(A2.calls)) !== head(dotFills(A.calls)));
    // 波纹环按档重放（R18）：量化 step=floor((12345%2400)*57/2400)=8，环 Path2D
    // 每可见标记一环零 arc/beginPath 直绘，几何=量化档同式复算逐位；dot/框重放不受
    // 影响；D2 跨周期同档路径同引用（波纹缓存跨帧续用）
    const stepD = Math.floor(((12345 % 2400) * 57) / 2400);
    const pD = 1 - (1 - stepD / 57) * (1 - stepD / 57);
    const rD = 5 * (1 + 2.6 * pD);
    ok("波纹环按档重放（arc=0、beginPath=0），环几何=量化档复算逐位，dot/框重放不受影响",
      count(markerRegion(D.calls), "arc") === 0
      && count(markerRegion(D.calls), "beginPath") === 0
      && JSON.stringify(ringStrokes(D.calls).map((c) => c[1].ops))
        === JSON.stringify(vis(ST).map((m) => { const [sx, sy] = scr(ST, m); return [["arc", sx, sy, rD, 0, Math.PI * 2]]; }))
      && ringStrokes(D.calls).every((c) => c[1].ops.length === 1)
      && dotFills(D.calls).length === 2 * vis(ST).length
      && boxFills(D.calls).length === vis(ST).length);
    ok("波纹环跨周期同档同源（14745 同 345ms 相位 step=8，D2 复用 D 档路径零重建）",
      ringStrokes(D2.calls).length === vis(ST).length
      && ringStrokes(D2.calls).every((c, i) => c[1] === ringStrokes(D.calls)[i][1]));
  }

  // 零标记帧懒探测：markerPaths 不调用（标记探针零成本），仅静态探针三采样
  {
    const LZ = recCtx();
    draw.drawFrame(LZ.ctx, 375, 667, ST, [], { canvas: { createPath2D: () => mockPath() } });
    ok("零标记帧懒探测（仅静态层三采样，标记探针零成本）",
      count(LZ.calls, "getImageData") === 3);
  }

  // arcTo 采样拒绝（标记探针第二采样白）→ 永退旧直绘，WeakMap 记忆不重探
  {
    const cvR = { createPath2D: () => mockPath() };
    const RJ = recCtx((i) => (i === 4 ? [255, 255, 255, 255] : [1, 2, 3, 255]));
    draw.drawFrame(RJ.ctx, 375, 667, ST, MK, { canvas: cvR });
    const RJ2 = recCtx();
    draw.drawFrame(RJ2.ctx, 375, 667, ST, MK, { canvas: cvR });
    ok("arcTo 采样拒绝退旧直绘（dot arc=2V、框 moveTo/arcTo 直绘，次帧零采样不重探）",
      count(RJ.calls, "getImageData") === 6 && count(RJ2.calls, "getImageData") === 0
      && count(markerRegion(RJ.calls), "arc") === 2 * vis(ST).length
      && count(markerRegion(RJ.calls), "moveTo") === vis(ST).length
      && count(markerRegion(RJ.calls), "arcTo") === 4 * vis(ST).length
      && count(markerRegion(RJ2.calls), "arc") === 2 * vis(ST).length
      && count(markerRegion(RJ2.calls), "arcTo") === 4 * vis(ST).length);
  }

  // 无 arcTo 能力的工厂（探测先于落笔短路）与无工厂（无全局 Path2D）两退路
  {
    const NA = recCtx();
    const cvN = { createPath2D: () => { const p = mockPath(); delete p.arcTo; return p; } };
    draw.drawFrame(NA.ctx, 375, 667, ST, MK, { canvas: cvN });
    const saved = globalThis.Path2D;
    globalThis.Path2D = undefined;
    const NF = recCtx();
    draw.drawFrame(NF.ctx, 375, 667, ST, MK, { canvas: {} });
    if (saved === undefined) delete globalThis.Path2D; else globalThis.Path2D = saved;
    ok("无 arcTo 能力/无工厂两退路：标记探针短路（静态探针 3 采样）/零探测（0 采样），均退旧直绘（arc=2V、arcTo=4V）",
      count(NA.calls, "getImageData") === 3 && count(NF.calls, "getImageData") === 0
      && count(markerRegion(NA.calls), "arc") === 2 * vis(ST).length
      && count(markerRegion(NA.calls), "arcTo") === 4 * vis(ST).length
      && count(markerRegion(NF.calls), "arc") === 2 * vis(ST).length
      && count(markerRegion(NF.calls), "arcTo") === 4 * vis(ST).length);
  }
}
// ---- 12 标签避让计划缓存（labelPick/labelFlip 每视图键一次，波纹空闲帧零重算）----
sec("12 标签避让计划缓存");
{
  // 第 11 节同款替身/记录 ctx/投影工具（各节自持）
  function mockPath() {
    const ops = [];
    return {
      ops: ops,
      moveTo(x, y) { ops.push(["moveTo", x, y]); },
      lineTo(x, y) { ops.push(["lineTo", x, y]); },
      quadraticCurveTo(qx, qy, ex, ey) { ops.push(["quadraticCurveTo", qx, qy, ex, ey]); },
      closePath() { ops.push(["closePath"]); },
      rect(x, y, w, h) { ops.push(["rect", x, y, w, h]); },
      arc(x, y, r, a0, a1) { ops.push(["arc", x, y, r, a0, a1]); },
      arcTo(x1, y1, x2, y2, r) { ops.push(["arcTo", x1, y1, x2, y2, r]); },
      addPath(q) { ops.push(["addPath", q]); }
    };
  }
  function recCtx(px) {
    const calls = [];
    let si = 0;
    const ctx = new Proxy({}, {
      get(_t, m) {
        if (m === "getImageData") {
          return (...a) => {
            calls.push([m, ...a]);
            const data = typeof px === "function" ? px(si++, a) : px;
            return { data: data || [1, 2, 3, 255] };
          };
        }
        if (m === "measureText") {
          return (...a) => { calls.push([m, ...a]); return { width: 40 }; };
        }
        return (...a) => { calls.push([m, ...a]); };
      },
      set(_t, k, v) { calls.push([":" + String(k), v]); return true; }
    });
    return { ctx, calls };
  }
  const markerRegion = (calls) => calls.slice(calls.map((c) => c[0]).lastIndexOf("restore") + 1);
  const hasOps = (c) => c.length === 2 && c[1] && c[1].ops;
  const arcOnly = (c) => hasOps(c) && c[1].ops.length === 1 && c[1].ops[0][0] === "arc";
  const boxOps = (c) => hasOps(c) && c[1].ops.some((o) => o[0] === "arcTo");
  const dotFills = (calls) => markerRegion(calls).filter((c) => c[0] === "fill" && arcOnly(c));
  const boxFills = (calls) => markerRegion(calls).filter((c) => c[0] === "fill" && boxOps(c));
  const fillTexts = (calls) => markerRegion(calls).filter((c) => c[0] === "fillText");
  const SEQ = [":fillStyle", ":strokeStyle", ":lineWidth", ":globalAlpha", ":font",
    ":textAlign", ":textBaseline"];
  const markerSeq = (calls) => markerRegion(calls)
    .filter((c) => SEQ.indexOf(c[0]) >= 0 || c[0] === "fillText")
    .map((c) => JSON.stringify(c));
  // 第 11 节同款夹具/视图；重叠夹具 OMK——子（trip+国名，优先级高先占位）与丑同 y
  // 相邻：dx=(51-50)/100×1000×1.334=13.34px，丑框 [sx+47.34,sx+105.34] 整体落子框
  // [sx+34,sx+136] 内被挤掉（keep=false）——计划缓存必须把「去留」也逐位重放
  const MK = [
    { name: "甲", x: 50, y: 40 },
    { name: "乙", x: 60, y: 30, country: "乙国" },
    { name: "丙", x: 30, y: 55, trip: true, country: "丙国" },
    { name: "丁", x: 99, y: 50 }
  ];
  const ST = { tx: -479.5, ty: 0, s: 1.334 };
  const ST3 = { tx: -500, ty: -30, s: 1.334 };
  const scr = (st, m) => [(m.x / 100) * 1000 * st.s + st.tx, (m.y / 100) * 500 * st.s + st.ty];
  const vis = (st) => MK.filter((m) => {
    const [sx, sy] = scr(st, m);
    return sx >= -200 && sx <= 575 && sy >= -200 && sy <= 867;
  });
  const OMK = [
    { name: "子", x: 50, y: 50, trip: true, country: "子国" },
    { name: "丑", x: 51, y: 50 }
  ];
  // 文本量宽缓存预热（第 11 节同款）：标记层零 measureText 噪声
  draw.drawFrame(recCtx().ctx, 375, 667, ST, MK);
  // labelPick/labelFlip 计数插桩：map-draw 经 logic.* 动态属性查——替换 exports 对象
  // 属性即插桩（require 同实例）；finally 恢复，插桩不外溢到其他节
  const origPick = logic.labelPick, origFlip = logic.labelFlip;
  let pickN = 0, flipN = 0;
  try {
    logic.labelPick = (rects) => { pickN++; return origPick(rects); };
    logic.labelFlip = (sx, side, boxW, W, gap) => { flipN++; return origFlip(sx, side, boxW, W, gap); };
    const cv = { createPath2D: () => mockPath() };
    // 换代帧：框构建 V 次 labelFlip + 计划一遍 V 次 labelFlip + labelPick 1 次
    const A = recCtx();
    draw.drawFrame(A.ctx, 375, 667, ST, MK, { canvas: cv });
    ok("换代帧计划一遍算齐（labelPick=1、labelFlip=2V：框构建与计划各 V 次）",
      pickN === 1 && flipN === 2 * vis(ST).length);
    // 键命中帧（波纹空闲帧同态）：计划零重算
    const pA = pickN, fA = flipN;
    const A2 = recCtx();
    draw.drawFrame(A2.ctx, 375, 667, ST, MK, { canvas: cv });
    ok("键命中帧计划零重算（labelPick/labelFlip 均 0）", pickN === pA && flipN === fA);
    ok("计划重放帧投影逐位=换代帧，dot/框路径跨帧同源",
      JSON.stringify(markerSeq(A2.calls)) === JSON.stringify(markerSeq(A.calls))
      && dotFills(A2.calls).length === 2 * vis(ST).length
      && dotFills(A2.calls)[0][1] === dotFills(A.calls)[0][1]
      && boxFills(A2.calls).length === vis(ST).length
      && boxFills(A2.calls)[0][1] === boxFills(A.calls)[0][1]);
    // 视图变：换代重算（框+计划都重建）
    const pB = pickN, fB = flipN;
    const B = recCtx();
    draw.drawFrame(B.ctx, 375, 667, ST3, MK, { canvas: cv });
    ok("视图变换代重算（labelPick=1、labelFlip=2V）",
      pickN === pB + 1 && flipN === fB + 2 * vis(ST3).length);
    const B2 = recCtx();
    draw.drawFrame(B2.ctx, 375, 667, ST3, MK, { canvas: cv });
    ok("同视图再次命中（labelPick/labelFlip 均 0）",
      pickN === pB + 1 && flipN === fB + 2 * vis(ST3).length);
    // 选中切换：视图同（框不重建）仅计划重算——pk 含 selectedName，dot/框路径仍同引用
    const pC = pickN, fC = flipN;
    const C = recCtx();
    draw.drawFrame(C.ctx, 375, 667, ST3, MK, { canvas: cv, selectedName: "乙" });
    ok("选中切换仅计划重算（labelPick=1、labelFlip=V，dot/框路径仍同引用）",
      pickN === pC + 1 && flipN === fC + vis(ST3).length
      && dotFills(C.calls).length === 2 * vis(ST3).length
      && dotFills(C.calls)[0][1] === dotFills(B.calls)[0][1]
      && boxFills(C.calls).length === vis(ST3).length
      && boxFills(C.calls)[0][1] === boxFills(B.calls)[0][1]);
    const C2 = recCtx();
    draw.drawFrame(C2.ctx, 375, 667, ST3, MK, { canvas: cv, selectedName: "乙" });
    ok("同选中命中（0/0）且投影逐位=重算帧", pickN === pC + 1 && flipN === fC + vis(ST3).length
      && JSON.stringify(markerSeq(C2.calls)) === JSON.stringify(markerSeq(C.calls)));
    // markers 引用变（内容同、数组引用变）：memo 重建清计划 → 重算
    const pD = pickN, fD = flipN;
    const D = recCtx();
    draw.drawFrame(D.ctx, 375, 667, ST3, MK.slice(), { canvas: cv });
    ok("markers 引用变触发 memo 重建（计划随换代作废，labelPick=1）",
      pickN === pD + 1 && flipN === fD + 2 * vis(ST3).length);
    // 重叠夹具：keep=false 去留计划逐位重放（丑被挤 0 文本、子 2 文本，两帧一致）
    const pE = pickN, fE = flipN;
    const E = recCtx();
    draw.drawFrame(E.ctx, 375, 667, ST, OMK, { canvas: cv });
    const E2 = recCtx();
    draw.drawFrame(E2.ctx, 375, 667, ST, OMK, { canvas: cv });
    ok("重叠计划 keep=false 逐位重放（子 2 文本、丑被挤 0 文本，两帧一致）",
      pickN === pE + 1 && flipN === fE + 4
      && fillTexts(E.calls).length === 2 && fillTexts(E2.calls).length === 2
      && fillTexts(E.calls).every((c) => String(c[1]).indexOf("丑") < 0)
      && JSON.stringify(markerSeq(E2.calls)) === JSON.stringify(markerSeq(E.calls)));
    // mp=null（无 canvas 帧）不缓存：逐帧重算，行为逐位不变
    const pF = pickN, fF = flipN;
    const F = recCtx();
    draw.drawFrame(F.ctx, 375, 667, ST, MK);
    const F2 = recCtx();
    draw.drawFrame(F2.ctx, 375, 667, ST, MK);
    ok("mp=null 逐帧重算不缓存（两帧各 labelPick=1/labelFlip=V）且投影=缓存帧逐位",
      pickN === pF + 2 && flipN === fF + 2 * vis(ST).length
      && JSON.stringify(markerSeq(F.calls)) === JSON.stringify(markerSeq(A.calls)));
    // 零标记帧：labelPick([]) 照跑逐帧一次（不特判，与旧行为逐位同）
    const pG = pickN;
    const G = recCtx();
    draw.drawFrame(G.ctx, 375, 667, ST, []);
    draw.drawFrame(recCtx().ctx, 375, 667, ST, []);
    ok("零标记帧 labelPick([]) 照跑逐帧一次（不特判，与旧行为逐位同）",
      pickN === pG + 2 && fillTexts(G.calls).length === 0);
  } finally {
    logic.labelPick = origPick;
    logic.labelFlip = origFlip;
  }
}
// ---- 13 标签文本离屏位图（atlas）--------------------------------------------
sec("13 标签文本离屏位图");
{
  // 常量读自 map-draw.js：HIT_R=22/LABEL_GAP=12→gap=34、boxH=14+2*4=22、
  // LABEL_PAD_X=9、CULL_PAD=200。fakeWx measureText 恒宽 40 → 測一
  // boxW=40+(40+4)+18=102、无国名标记 boxW=58
  const W13 = 390, H13 = 320, GAP13 = 34, BOXH13 = 22;
  const V13 = { tx: 100, ty: 80, s: 0.5 };
  const MK13 = () => [
    { name: "測一", country: "中国", x: 16, y: 20, trip: "trip-a" }, // plane(160,100)→(180,130)
    { name: "測二", x: 55, y: 86 } // plane(550,430)→(375,295)，右侧放不下翻 left
  ];
  const MK13C = () => MK13().concat([{ name: "測三", x: 20, y: 20 }]); // 与測一同 y，框重叠被挤
  const sxA = draw.planeToScreen(V13, 160, 100), sxB = draw.planeToScreen(V13, 550, 430);
  // s13ctx：主画布记录器（与 fakeWx 同款 Proxy 约定：":prop" 属性集、方法名+实参）；
  // measureText 恒 40、getImageData 恒暗（landPaths/markerPaths 探测照常通过，
  // 本节只盯文本位图分支）
  function s13ctx() {
    const ops = [];
    const ctx = new Proxy({}, {
      get(_t, m) {
        if (m === "measureText") return (...a) => { ops.push([m, ...a]); return { width: 40 }; };
        if (m === "getImageData") return (...a) => { ops.push([m, ...a]); return { data: [1, 2, 3, 255] }; };
        return (...a) => { ops.push([m, ...a]); };
      },
      set(_t, k, v) { ops.push([":" + String(k), v]); return true; }
    });
    return { ctx: ctx, ops: ops, cv: {} };
  }
  const cnt = (ops, name) => ops.filter((o) => o[0] === name).length;

  // fakeWx：globalThis.wx 替身。createOffscreenCanvas 记录序号 n（failAt 序号起抛——
  // 探测用 3 个画布，首个烘焙是第 4 个），每个画布带 Proxy ctx 逐 ops 记录（":prop"
  // 为属性集、方法名+实参为调用）；getImageData 按 dark 返回暗/亮像素驱动三证据
  function fakeWx(dark, failAt) {
    const canvases = [];
    let n = 0;
    const api = {
      createOffscreenCanvas(spec) {
        n++;
        if (failAt != null && n >= failAt) throw new Error("offscreen " + n);
        const size = spec || {};
        const calls = [];
        const ctx = new Proxy({}, {
          get(_t, m) {
            if (m === "getImageData") {
              return (...a) => {
                calls.push([m, ...a]);
                return { data: dark ? [1, 2, 3, 255] : [250, 250, 250, 255] };
              };
            }
            if (m === "measureText") {
              return (...a) => { calls.push([m, ...a]); return { width: 40 }; };
            }
            return (...a) => { calls.push([m, ...a]); };
          },
          set(_t, k, v) { calls.push([":" + String(k), v]); return true; }
        });
        const c = { width: size.width, height: size.height, calls, __n: n };
        c.getContext = () => ctx;
        canvases.push(c);
        return c;
      }
    };
    return { api, canvases };
  }
  // install：装 globalThis.wx 返回恢复函数（try/finally 语义由调用方 finally 保证，
  // 替身不外溢其他节）
  function install(fx) {
    const had = typeof globalThis.wx !== "undefined";
    const p = had ? globalThis.wx : undefined;
    globalThis.wx = fx.api;
    return () => { if (had) globalThis.wx = p; else delete globalThis.wx; };
  }

  // base0：无 wx（atlas 探测不可用）→ 文本照旧 fillText 直绘，零 drawImage 零离屏
  const b0 = s13ctx();
  draw.drawFrame(b0.ctx, W13, H13, V13, MK13(), { time: 600, canvas: b0.cv, dpr: 2 });
  ok("13.1 无 wx 直绘退路：fillText×3 零 drawImage 零离屏，量宽照测（冷缓存恰 3）",
    cnt(b0.ops, "fillText") === 3 && cnt(b0.ops, "drawImage") === 0
      && cnt(b0.ops, "measureText") === 3
      && typeof globalThis.wx === "undefined");

  // A 帧（canvas1+dark 替身 dpr=2）：探测三画布+两标记各烘一张=5；主 ctx 零 fillText，
  // 零 measureText（labelWCache 已被 base0 暖——量宽在避让计划里与 atlas 无关，冷缓存
  // 恰 3 的证据在 13.1）；blit 5 参=slot.img+框原点+逻辑尺寸
  const fx1 = fakeWx(true), a1 = s13ctx();
  const undo1 = install(fx1);
  try {
    draw.drawFrame(a1.ctx, W13, H13, V13, MK13(), { time: 600, canvas: a1.cv, dpr: 2 });
    const bx1 = sxA[0] + GAP13, by1 = sxA[1] - BOXH13 / 2; // 測一 side=undefined→right 不翻
    const bx2 = sxB[0] - GAP13 - 58, by2 = sxB[1] - BOXH13 / 2; // 測二 flip→left
    ok("13.2 A 帧：探测3+烘焙2=5 张离屏，主 ctx 零 fillText 零 measureText（量宽暖）",
      fx1.canvases.length === 5 && cnt(a1.ops, "fillText") === 0
        && cnt(a1.ops, "measureText") === 0);
    ok("13.3 A 帧 blit 两笔 5 参逐位（slot.img+框原点+逻辑尺寸 102/22 与 58/22）",
      cnt(a1.ops, "drawImage") === 2
        && JSON.stringify(a1.ops.filter((o) => o[0] === "drawImage"))
          === JSON.stringify([
            ["drawImage", fx1.canvases[3], bx1, by1, 102, BOXH13],
            ["drawImage", fx1.canvases[4], bx2, by2, 58, BOXH13]
          ]));
    // 13.4/13.5 烘焙逐位=drawLabel 文本段换原点（box 内自建坐标系：dpr scale+middle 基线
    // ——烘焙画布按物理分辨率建，ctx 未预缩放，scale(dpr,dpr) 是烘焙序第一笔）
    ok("13.4 測一 slot 烘焙序逐位（右锚 name 让国名位+左对齐国名跟排）",
      JSON.stringify((fx1.canvases[3] || {}).calls) === JSON.stringify([
        ["scale", 2, 2],
        [":fillStyle", "#2c2620"], [":font", "700 14px sans-serif"],
        [":textBaseline", "middle"], [":textAlign", "right"],
        ["fillText", "測一", 102 - 9 - 44, 11.5],
        [":fillStyle", "#6b6257"], [":font", "11px sans-serif"], [":textAlign", "left"],
        ["fillText", "中国", 102 - 9 - 44 + 4, 11.5]
      ]));
    ok("13.5 測二 slot 烘焙序逐位（左锚单行）",
      JSON.stringify((fx1.canvases[4] || {}).calls) === JSON.stringify([
        ["scale", 2, 2],
        [":fillStyle", "#2c2620"], [":font", "700 14px sans-serif"],
        [":textBaseline", "middle"], [":textAlign", "left"],
        ["fillText", "測二", 9, 11.5]
      ]));

    // B 帧：同视图再跑——缓存全命中（labelWCache 暖+slot 命中），零离屏零测量零文本
    const b1 = s13ctx();
    draw.drawFrame(b1.ctx, W13, H13, V13, MK13(), { time: 600, canvas: a1.cv, dpr: 2 });
    ok("13.6 B 帧全命中：离屏 5 不增、零 measureText/fillText，slot.img 跨帧同引用",
      fx1.canvases.length === 5 && cnt(b1.ops, "measureText") === 0
        && cnt(b1.ops, "fillText") === 0
        && JSON.stringify(b1.ops.filter((o) => o[0] === "drawImage"))
          === JSON.stringify([
            ["drawImage", fx1.canvases[3], sxA[0] + GAP13, sxA[1] - 11, 102, BOXH13],
            ["drawImage", fx1.canvases[4], sxB[0] - GAP13 - 58, sxB[1] - 11, 58, BOXH13]
          ]));

    // C 帧：视图换代（tx+10/ty+10）——slot 与视图无关照旧命中，零新烘焙；两侧定边
    // 都不翻（測一 sx=190：190+34+102=326≤390 不翻 right；測二 sx=385≤390 在视口内，
    // 左侧 385-34-58=293≥0 放得下不翻 left）——换 tx=120 会让測二 sx=395 出视口，
    // labelFlip no-flip 规则保默认 right → 换边重烘，违背本断言意图
    const V13C = { tx: 110, ty: 90, s: 0.5 };
    const c1 = s13ctx();
    draw.drawFrame(c1.ctx, W13, H13, V13C, MK13(), { time: 600, canvas: a1.cv, dpr: 2 });
    ok("13.7 C 帧视图换代：slot 零重建（离屏仍 5）、零测量，blit 原点随视图走",
      fx1.canvases.length === 5 && cnt(c1.ops, "measureText") === 0
        && cnt(c1.ops, "fillText") === 0
        && JSON.stringify(c1.ops.filter((o) => o[0] === "drawImage"))
          === JSON.stringify([
            ["drawImage", fx1.canvases[3], 224, 129, 102, BOXH13],
            ["drawImage", fx1.canvases[4], 293, 294, 58, BOXH13]
          ]));

    // D 帧：dpr 变 3——dpr 挂画布代（atlasMemo 键只认 canvas），不重探不重烘，
    // slot 尺寸恒为逻辑像素（102/22）
    const d1 = s13ctx();
    draw.drawFrame(d1.ctx, W13, H13, V13C, MK13(), { time: 600, canvas: a1.cv, dpr: 3 });
    ok("13.8 D 帧 dpr=3：画布代锁 dpr，零新离屏零重烘，blit 尺寸不变",
      fx1.canvases.length === 5
        && JSON.stringify(d1.ops.filter((o) => o[0] === "drawImage"))
          === JSON.stringify([
            ["drawImage", fx1.canvases[3], 224, 129, 102, BOXH13],
            ["drawImage", fx1.canvases[4], 293, 294, 58, BOXH13]
          ]));

    // E 帧：选中切到測一——selected 不入 slot 键（只改描边色与优先级），零重烘；
    // 选中压顶最后画：測二 drawImage 先于測一 drawImage
    const e1 = s13ctx();
    draw.drawFrame(e1.ctx, W13, H13, V13, MK13(), { time: 600, canvas: a1.cv, dpr: 2, selectedName: "測一" });
    const diE = e1.ops.map((o, i) => (o[0] === "drawImage" ? i : -1)).filter((i) => i >= 0);
    ok("13.9 E 帧选中切换：零重烘零测量，选中标记压顶最后 blit",
      fx1.canvases.length === 5 && cnt(e1.ops, "measureText") === 0
        && cnt(e1.ops, "fillText") === 0 && diE.length === 2
        && diE[0] < diE[1]
        && e1.ops[diE[1]][1] === fx1.canvases[3]
        && e1.ops[diE[0]][1] === fx1.canvases[4]);

    // F 帧：加測三（与測一同 y 框重叠、无手帖优先级低）——labelPick 挤掉即
    // 不画不烘（atlasSlot 只在 keep 分支触达）：离屏仍 5、blit 仍 2 笔
    const f1 = s13ctx();
    draw.drawFrame(f1.ctx, W13, H13, V13, MK13C(), { time: 600, canvas: a1.cv, dpr: 2 });
    ok("13.10 F 帧避让挤掉：被挤标记零 blit 零烘焙（离屏仍 5）",
      fx1.canvases.length === 5 && cnt(f1.ops, "drawImage") === 2
        && cnt(f1.ops, "fillText") === 0
        && f1.ops.filter((o) => o[0] === "drawImage").every((o) => o[1] !== undefined
          && fx1.canvases.indexOf(o[1]) >= 3));
  } finally {
    undo1();
  }

  // G：wx 拿掉后再画（同 atlas 曾可用的环境）——可用性按帧探测不缓存，退直绘
  const g1 = s13ctx();
  draw.drawFrame(g1.ctx, W13, H13, V13, MK13(), { time: 600, canvas: {}, dpr: 2 });
  ok("13.11 G 帧无 wx 再验：按帧探测，退直绘 fillText×3 零 drawImage",
    cnt(g1.ops, "fillText") === 3 && cnt(g1.ops, "drawImage") === 0
      && typeof globalThis.wx === "undefined");

  // H：烘焙抛错（探测 3 张后第 4 张建画布抛）——broken 记忆永退直绘不崩；
  // 次帧同画布不再重试（离屏仍 3、照旧直绘）
  const fx3 = fakeWx(true, 4), h1 = s13ctx(), h2 = s13ctx();
  const undo3 = install(fx3);
  try {
    draw.drawFrame(h1.ctx, W13, H13, V13, MK13(), { time: 600, canvas: h1.cv, dpr: 2 });
    draw.drawFrame(h2.ctx, W13, H13, V13, MK13(), { time: 600, canvas: h1.cv, dpr: 2 });
    ok("13.12 H 帧烘焙抛错：broken 永退直绘（两帧各 fillText×3 零 drawImage）",
      fx3.canvases.length === 3 && cnt(h1.ops, "fillText") === 3
        && cnt(h1.ops, "drawImage") === 0 && cnt(h2.ops, "fillText") === 3
        && cnt(h2.ops, "drawImage") === 0);
    ok("13.13 H 帧次帧不重试：离屏不再增",
      fx3.canvases.length === 3);
  } finally {
    undo3();
  }

  // I：探测拒绝（fillText 墨迹扫描亮像素）——三证据一票否决只建 1 张画布即止，
  // 退直绘；次帧同画布不重探（memo 记 null）
  const fx4 = fakeWx(false), i1 = s13ctx(), i2 = s13ctx();
  const undo4 = install(fx4);
  try {
    draw.drawFrame(i1.ctx, W13, H13, V13, MK13(), { time: 600, canvas: i1.cv, dpr: 2 });
    draw.drawFrame(i2.ctx, W13, H13, V13, MK13(), { time: 600, canvas: i1.cv, dpr: 2 });
    ok("13.14 I 帧探测拒绝：墨迹扫描一票否决（离屏 1）、退直绘、次帧不重探",
      fx4.canvases.length === 1 && cnt(i1.ops, "fillText") === 3
        && cnt(i1.ops, "drawImage") === 0 && cnt(i2.ops, "fillText") === 3
        && fx4.canvases.length === 1);
  } finally {
    undo4();
  }

  // J：零标记——markers.length 守卫在探测之前，零标记帧零离屏零成本
  const fx5 = fakeWx(true), j1 = s13ctx();
  const undo5 = install(fx5);
  try {
    draw.drawFrame(j1.ctx, W13, H13, V13, [], { time: 600, canvas: j1.cv, dpr: 2 });
    ok("13.15 J 帧零标记：零探测零离屏零文本",
      fx5.canvases.length === 0 && cnt(j1.ops, "drawImage") === 0
        && cnt(j1.ops, "fillText") === 0);
  } finally {
    undo5();
  }
}

// ---- 14 瓦片金字塔地形（带状网格纯函数/懒加载状态机/缓存键挂落定代数）----------
// 地形即唯一底图：z 档可见行列逐个播种进模块级瓦片池（key="z/x/y"→{state,img}），
// IDLE→LOADING→OK/FAILED 只进不退，tilesGen 计落定代数入静态缓存键。回滚
// map-draw.js 时 tilesForTest 缺席→注入退化为无操作，本节实现专属断言红、退路/
// 缺席断言如期同绿，不崩门禁
sec("14 瓦片金字塔地形");
{
  function mockPath() {
    const ops = [];
    return {
      ops: ops,
      moveTo(x, y) { ops.push(["moveTo", x, y]); },
      lineTo(x, y) { ops.push(["lineTo", x, y]); },
      closePath() { ops.push(["closePath"]); },
      arc(x, y, r, a0, a1) { ops.push(["arc", x, y, r, a0, a1]); },
      quadraticCurveTo(cx, cy, x, y) { ops.push(["quadraticCurveTo", cx, cy, x, y]); },
      rect(x, y, w, h) { ops.push(["rect", x, y, w, h]); },
      addPath(q) { ops.push(["addPath", q]); }
    };
  }
  function recCtx() {
    const calls = [];
    const ctx = new Proxy({}, {
      get(_t, m) {
        if (m === "getImageData") {
          return (...a) => { calls.push([m, ...a]); return { data: [1, 2, 3, 255] }; };
        }
        return (...a) => { calls.push([m, ...a]); };
      },
      set(_t, k, v) { calls.push([":" + String(k), v]); return true; }
    });
    return { ctx, calls };
  }
  const cnt = (calls, name) => calls.filter((c) => c[0] === name).length;
  // 瓦片 blit 唯一指纹：9 参 drawImage（img,0,0,256,256,x·tw,y·th,tw,th）记录总长
  // 10（方法名+9 参）——静态缓存 blit/atlas 标签 blit/缓存位图 blit 都是 5 参（总长 6）
  const tileDraws = (calls) => calls.filter((c) => c[0] === "drawImage" && c.length === 10);
  // createImage 替身：每调一枚假 image（width/height 即瓦片 256×256），onload/
  // onerror 由测试手工触发模拟异步加载结果
  function tileCanvas(withImage) {
    const imgs = [];
    const cv = { createPath2D: () => mockPath() };
    if (withImage) {
      cv.createImage = () => {
        const img = { src: "", width: 256, height: 256, onload: null, onerror: null };
        imgs.push(img);
        return img;
      };
    }
    cv.__imgs = imgs;
    return cv;
  }
  // 回滚态优雅降级：tilesForTest 缺席时注入退化为无操作（断言按实现专属红处理）
  const inj = (pool, gen) => {
    if (typeof draw.tilesForTest === "function") draw.tilesForTest(pool, gen);
  };
  const V14 = { tx: -480, ty: -20, s: 1 }; // 概览 s=1：z=2 档，6 张可见瓦片
  const KEY14 = "375|667|-480|-20|1";
  // z=2（n=4，R=2，tw=th=250）下 V14 视野可见行列：x0=1,x1=3 / y0=0,y1=1
  const VISK = ["2/1/0", "2/2/0", "2/3/0", "2/1/1", "2/2/1", "2/3/1"];

  // 14.1 带状网格纯函数（TILES/STREET 契约/tileLevel 换档/tileRows 行数/tileRange 裁剪）：
  // 换档只换分辨率——tileLevel 取最小 z 使 256·2^z/360 ≥ dpr·s·MAP_W/360，
  // z≤5 走地形带、z≥6 走街道档（Esri），顶格夹 STREET.zMax=16
  ok("14.1 TILES 契约 + tileLevel 换档（2.84px/° 起步、dpr 计入、顶格街道档 z8、zMax 夹 16）",
    logic.TILES.min === 2 && logic.TILES.max === 5 && logic.TILES.size === 256
      && logic.TILES.latTop === 83 && logic.TILES.latBottom === -60
      && logic.STREET.zMin === 6 && logic.STREET.zMax === 16
      && logic.tileLevel(0.5, 1) === 2 && logic.tileLevel(1, 1) === 2
      && logic.tileLevel(2, 1) === 3 && logic.tileLevel(5, 1) === 5
      && logic.tileLevel(8.3, 1) === 6 && logic.tileLevel(48, 1) === 8
      && logic.tileLevel(10000, 1) === 16 && logic.tileLevel(1, 3) === 4);
  ok("14.1b tileRows 带状行数（143°带精确均分）+ tileRange 全图/x 不夹/y 夹界",
    logic.tileRows(2) === 2 && logic.tileRows(3) === 4
      && logic.tileRows(4) === 7 && logic.tileRows(5) === 13
      && JSON.stringify(logic.tileRange(2, null)) === JSON.stringify({ x0: 0, x1: 3, y0: 0, y1: 1 })
      && JSON.stringify(logic.tileRange(4, [0, 0, 250, 250])) === JSON.stringify({ x0: 0, x1: 4, y0: 0, y1: 3 })
      && JSON.stringify(logic.tileRange(4, [-100, 700, 200, 900])) === JSON.stringify({ x0: -2, x1: 3, y0: 6, y1: 6 }));

  // 14.2 无 createImage 画布（老基础库/门禁裸画布）：可见行列照常播种进池但停
  // 在 IDLE，零请求零贴图——海色+经纬网+航线照画，地图永不空白
  const barePool = new Map();
  inj(barePool, 0);
  const bare = tileCanvas(false);
  const bR = recCtx();
  draw.drawFrame(bR.ctx, 375, 667, V14, [], { canvas: bare });
  ok("14.2 无 createImage：播种 6 张 IDLE 瓦片、零请求零贴图、经纬网照画",
    VISK.every((k) => barePool.has(k))
      && VISK.every((k) => barePool.get(k).state === 0 && barePool.get(k).img === null)
      && bare.__imgs.length === 0 && tileDraws(bR.calls).length === 0
      && cnt(bR.calls, "setLineDash") > 0);

  // 14.3 首帧播种懒加载：6 张可见瓦片逐个 createImage、src 命中线上瓦片地址、
  // 状态进 LOADING（本帧不贴）；次帧 LOADING 不重试（状态机只进不退）
  const lcPool = new Map();
  inj(lcPool, 0);
  const lc = tileCanvas(true);
  const lR = recCtx();
  draw.drawFrame(lR.ctx, 375, 667, V14, [], { canvas: lc });
  ok("14.3 首帧懒加载：createImage×6、src=TILE_HOST+z/x_y.jpg、LOADING 帧零贴图",
    lc.__imgs.length === 6 && lc.__imgs[0].src === "https://tokeiyo929.github.io/travel-articles/images/terrain/2/1_0.jpg"
      && lc.__imgs.every((im) => /^https:\/\/tokeiyo929\.github\.io\/travel-articles\/images\/terrain\/2\/[123]_[01]\.jpg$/.test(im.src))
      && VISK.every((k) => lcPool.get(k).state === 1 && lcPool.get(k).img === null)
      && tileDraws(lR.calls).length === 0);
  draw.drawFrame(recCtx().ctx, 375, 667, V14, [], { canvas: lc });
  ok("14.3b LOADING 态不重试（恰 6 枚 image）", lc.__imgs.length === 6);

  // 14.4 缓存键挂落定代数：LOADING 帧键 |0 缓存零瓦片；逐张 onload tilesGen 逐次
  // 换代（|1 → |6），每代键变触发静态层重绘带上恰该批就绪瓦片；落定后同视图键
  // 不变 → 缓存零重绘（blit 都不画）
  const ccPool = new Map();
  inj(ccPool, 0);
  const cc = tileCanvas(true);
  const cacheMain = tileCanvas(false);
  const cacheBit = recCtx();
  const cache = { canvas: cacheMain, ctx: cacheBit.ctx, key: null };
  draw.drawFrame(recCtx().ctx, 375, 667, V14, [], { canvas: cc, staticCache: cache });
  ok("14.4 LOADING 缓存帧：懒加载触发、键=…|s|0、缓存零贴图",
    cc.__imgs.length === 6 && cache.key === KEY14 + "|0"
      && tileDraws(cacheBit.calls).length === 0);
  if (cc.__imgs[0]) cc.__imgs[0].onload(); // 模拟 2/1/0 下载完成 → OK，tilesGen+1（回滚态无 image 跳过不崩门禁）
  draw.drawFrame(recCtx().ctx, 375, 667, V14, [], { canvas: cc, staticCache: cache });
  ok("14.4b 首张落定：键换代 |1、缓存重绘恰 1 张（img 同源引用+整瓦 10 参参数）",
    cache.key === KEY14 + "|1"
      && tileDraws(cacheBit.calls).length === 1
      && tileDraws(cacheBit.calls)[0][1] === cc.__imgs[0]
      && tileDraws(cacheBit.calls)[0][2] === 0 && tileDraws(cacheBit.calls)[0][3] === 0
      && tileDraws(cacheBit.calls)[0][4] === 256 && tileDraws(cacheBit.calls)[0][5] === 256
      && tileDraws(cacheBit.calls)[0][6] === 250 && tileDraws(cacheBit.calls)[0][7] === 0
      && tileDraws(cacheBit.calls)[0][8] === 250 && tileDraws(cacheBit.calls)[0][9] === 250);
  const prevN = tileDraws(cacheBit.calls).length; // 帧二已画 1 张，帧三增量断言
  for (let i = 1; i < 6; i++) { if (cc.__imgs[i]) cc.__imgs[i].onload(); } // 其余 5 张落定 → 代数到 6
  draw.drawFrame(recCtx().ctx, 375, 667, V14, [], { canvas: cc, staticCache: cache });
  const td3 = tileDraws(cacheBit.calls).slice(prevN);
  ok("14.4c 全部落定：键 |6、缓存重绘 6 张就绪瓦片（img 同源引用按播种序）",
    cache.key === KEY14 + "|6" && td3.length === 6
      && td3.every((d, i) => d[1] === cc.__imgs[i]));
  const baseN = cacheBit.calls.length; // 帧四增量：键命中帧 cacheBit 一笔不落
  draw.drawFrame(recCtx().ctx, 375, 667, V14, [], { canvas: cc, staticCache: cache });
  ok("14.4d 键命中帧：缓存零重绘（cacheBit 零新增调用，只剩主画布 blit）",
    cacheBit.calls.length === baseN);

  // 14.5 绘制序+参数逐位（直绘帧）：海色 fillRect < 瓦片 blit < 经纬网 setLineDash
  // （网格航线叠地形上）；每张 (0,0,256,256)→(x·250,y·250,250,250) 与播种行列同源
  const pR = recCtx();
  draw.drawFrame(pR.ctx, 375, 667, V14, [], { canvas: cc });
  const td5 = tileDraws(pR.calls);
  const oceanIdx = pR.calls.findIndex((c) => c[0] === ":fillStyle" && c[1] === "#b0cde0");
  const fillIdx = pR.calls.findIndex((c) => c[0] === "fillRect");
  const gratIdx = pR.calls.findIndex((c) => c[0] === "setLineDash" && c[1] && c[1][0] === 3);
  const XY5 = [[1, 0], [1, 1], [2, 0], [2, 1], [3, 0], [3, 1]]; // 与 14.3 播种序（x 外 y 内）一致
  ok("14.5 绘制序：海色 < 瓦片 < 经纬网（瓦片 6 张全画）",
    td5.length === 6 && oceanIdx >= 0 && fillIdx >= 0 && gratIdx >= 0
      && oceanIdx < fillIdx && fillIdx < pR.calls.indexOf(td5[0])
      && pR.calls.indexOf(td5[5]) < gratIdx);
  ok("14.5b 瓦片参数逐位：src 整图 0,0,256,256 → 平面位 (x·250,y·250,250,250)",
    td5.length === 6 && td5.every((d, i) => d[2] === 0 && d[3] === 0 && d[4] === 256
      && d[5] === 256 && d[6] === XY5[i][0] * 250 && d[7] === XY5[i][1] * 250
      && d[8] === 250 && d[9] === 250));

  // 14.6 失败退路：onerror → FAILED 永不重试（createImage 恰 6 次零新增）、零贴图、
  // 海色+经纬网照画（无地形也不开天窗）
  const fPool = new Map();
  inj(fPool, 0);
  const fc = tileCanvas(true);
  const fR = recCtx();
  draw.drawFrame(fR.ctx, 375, 667, V14, [], { canvas: fc });
  for (let i = 0; i < fc.__imgs.length; i++) fc.__imgs[i].onerror(); // 模拟离线/404 → FAILED（回滚态无 image 跳过不崩门禁）
  draw.drawFrame(recCtx().ctx, 375, 667, V14, [], { canvas: fc });
  ok("14.6 失败退路：FAILED 永不重试、零贴图、经纬网照画",
    fc.__imgs.length === 6
      && VISK.every((k) => fPool.get(k).state === 3)
      && tileDraws(fR.calls).length === 0 && cnt(fR.calls, "setLineDash") > 0);

  // 14.7 池上限逐出（TILE_POOL_MAX=320，Map 插入序=最旧优先）：播种 6 张可见瓦片
  // 时逐出 6 张最旧不可见条目，池恒 320 不涨
  const evPool = new Map();
  for (let i = 0; i < 320; i++) evPool.set("9/" + i + "/0", { state: 0, img: null });
  inj(evPool, 0);
  const evC = tileCanvas(true);
  draw.drawFrame(recCtx().ctx, 375, 667, V14, [], { canvas: evC });
  ok("14.7 池上限：播种 6 张逐出 6 张最旧不可见、池恒 320、可见瓦片全在池",
    evPool.size === 320
      && ["0", "1", "2", "3", "4", "5"].every((i) => !evPool.has("9/" + i + "/0"))
      && evPool.has("9/6/0") && evPool.has("9/319/0")
      && VISK.every((k) => evPool.has(k)) && evC.__imgs.length === 6);

  // 14.8 换档垫底（Leaflet 保持旧层过渡同题）：s=3 → z=4 档，12 张可见瓦片全 LOADING
  // → 父档 z=3（6 张全 OK）垫底先顶上，父档有覆盖不劳子档（z=5 跳过）、当前档零贴图
  const uPool = new Map();
  const U3 = ["3/1/0", "3/1/1", "3/1/2", "3/2/0", "3/2/1", "3/2/2"]; // z=3 窗（x0=1,x1=2 / y0=0,y1=2），绘制序 x 外 y 内
  U3.forEach((k) => uPool.set(k, { state: 2, img: { tag: k } }));
  inj(uPool, 0);
  const uC = tileCanvas(true);
  const uR = recCtx();
  draw.drawFrame(uR.ctx, 375, 667, { tx: -662.5, ty: -333.5, s: 3 }, [], { canvas: uC });
  const td8 = tileDraws(uR.calls);
  ok("14.8 缺位垫底：z=4 全 LOADING → 父档 z=3 六张垫底（img 同源、参数 x·125/y·125、当前档零贴图）",
    uC.__imgs.length === 12 && td8.length === 6
      && td8.every((d, i) => d[1].tag === U3[i])
      && td8[0][6] === 125 && td8[0][7] === 0 && td8[0][8] === 125 && td8[0][9] === 125
      && td8[1][7] === 125 && td8[3][6] === 250);

  // 14.8b 父档出界 → 子档垫底：s=1（z=2）缺位、父档 z=1 < TILES.min 跳过 →
  // 子档 z=3（16 张全 OK）垫底——缩小时子档仍在池且更清晰
  const cPool = new Map();
  const C3 = [];
  for (let x = 3; x <= 6; x++) { for (let y = 0; y <= 3; y++) C3.push("3/" + x + "/" + y); } // z=3 窗 x0=3,x1=6 / y0=0,y1=3（y 夹带内）
  C3.forEach((k) => cPool.set(k, { state: 2, img: { tag: k } }));
  inj(cPool, 0);
  const cC = tileCanvas(true);
  const cR = recCtx();
  draw.drawFrame(cR.ctx, 375, 667, V14, [], { canvas: cC });
  const td8b = tileDraws(cR.calls);
  ok("14.8b 父档出界跳过 → 子档 z=3 十六张垫底（img 同源、当前档零贴图）",
    cC.__imgs.length === 6 && td8b.length === 16
      && td8b.every((d, i) => d[1].tag === C3[i]));

  // 14.8c 全就绪零垫底：当前档 6 张全 OK（池内命中零播种）→ 缺位探测 false，
  // 垫底分支整段不进——池里备好的 z=1 父档瓦片一笔不落
  const rPool = new Map();
  VISK.forEach((k) => rPool.set(k, { state: 2, img: { tag: k } }));
  rPool.set("1/0/0", { state: 2, img: { tag: "1/0/0" } });
  inj(rPool, 0);
  const rC = tileCanvas(true);
  const rR = recCtx();
  draw.drawFrame(rR.ctx, 375, 667, V14, [], { canvas: rC });
  const td8c = tileDraws(rR.calls);
  ok("14.8c 全就绪零垫底：只画当前档 6 张、z=1 备瓦不落、池命中零播种",
    rC.__imgs.length === 0 && td8c.length === 6
      && td8c.every((d) => d[1].tag !== "1/0/0")
      && td8c.map((d) => d[1].tag).sort().join() === VISK.slice().sort().join());

  // 14.9 逐出邻档保护：z−1/z+1 是垫底候选不作逐出对象——池满时插在最前的邻档
  // 瓦片（z=1/z=3）被豁免，逐出落在其后最旧的 z=9 上，池恒 320
  const epPool = new Map();
  epPool.set("1/0/0", { state: 2, img: { tag: "p" } });
  epPool.set("3/0/0", { state: 2, img: { tag: "c" } });
  for (let i = 0; i < 318; i++) epPool.set("9/" + i + "/0", { state: 0, img: null });
  inj(epPool, 0);
  const epC = tileCanvas(true);
  draw.drawFrame(recCtx().ctx, 375, 667, V14, [], { canvas: epC });
  ok("14.9 逐出邻档保护：z=1/z=3 垫底候选豁免、逐出最旧 z=9×6、池恒 320",
    epPool.size === 320 && epPool.has("1/0/0") && epPool.has("3/0/0")
      && ["0", "1", "2", "3", "4", "5"].every((i) => !epPool.has("9/" + i + "/0"))
      && VISK.every((k) => epPool.has(k)) && epC.__imgs.length === 6);
  inj(new Map(), 0); // 段末复位防跨节污染
}

// ---- 总计 -------------------------------------------------------------------
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
