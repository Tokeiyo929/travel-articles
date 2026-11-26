// 地图页纯 node 自测（不依赖微信开发者工具）：
//  1) ES5 lint：map-logic.js 必须是 WXS 兼容 ES5 子集
//  2) js↔wxs 逐字节一致（忘记跑 sync-map-logic.mjs 会红）
//  3) 纯函数单测：clamp/band/淡化/bounds/橡皮筋/锚点缩放/双击目标/标记字号/初始视图
//  4) mapGesture.wxs 沙盒手势模拟：桩 ins 记录 setStyle/callMethod，全场景断言
//  5) 资产像素校验：L0/L2 不透明 RGB、L1 透明 RGBA 且陆地位置 alpha=0、网格只在 L1
// 用法：node ci/test-map.mjs
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PAGE = path.join(ROOT, "..", "miniprogram", "pages", "index");

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; console.log(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}
function near(a, b, eps = 1e-9) { return Math.abs(a - b) <= eps; }

// ---------- 1) ES5 lint ----------
{
  // 去注释再 lint（头注释里的"禁 const/let"字样会误伤）
  const src = fs.readFileSync(path.join(PAGE, "map-logic.js"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const bad = [
    [/\bconst\b/, "const"], [/\blet\b/, "let"], [/=>/, "箭头函数"], [/`/, "模板串"],
    [/\bclass\b/, "class"], [/\.\.\./, "展开/剩余"], [/for\s*\(\s*(const|let|var)\s+\w+\s+of\b/, "for..of"],
    // 科学计数法字面量：JS 合法但 WXS 编译器炸（Unexpected token，IDE 白屏，6e0ffd3）；
    // 沙盒用 Node 引擎跑测不出，只能 lint 拦。\b 守门避开 x123e4 类标识符
    [/\b\d(?:\.\d+)?[eE][+-]?\d+\b/, "科学计数法（WXS 编译器不支持）"]
  ];
  for (const [re, label] of bad) ok(`ES5 禁 ${label}`, !re.test(src));
}

// ---------- 2) js ↔ wxs 逐字节一致 ----------
{
  const js = fs.readFileSync(path.join(PAGE, "map-logic.js"));
  const wxs = fs.readFileSync(path.join(PAGE, "map-logic.wxs"));
  ok("map-logic.js ↔ map-logic.wxs 逐字节一致", js.equals(wxs),
    "先跑 node ci/sync-map-logic.mjs");
}

// ---------- 3) 纯函数单测 ----------
const logic = (await import("file://" + path.join(PAGE, "map-logic.js").split("\\").join("/"))).default;
{
  const { clamp, band, routesOpacity, detailOpacity, bounds, rubberOffset, rubberClamp, anchorZoom, pinchAnchor, dblTapTarget, markerFont, initialView } = logic;
  ok("clamp 边界", clamp(-1, 0, 10) === 0 && clamp(11, 0, 10) === 10 && clamp(5, 0, 10) === 5);
  ok("band 下限", band(0, 2.3, 2.8) === 0);
  ok("band 上限", band(9, 2.3, 2.8) === 1);
  ok("band 中点", near(band(2.55, 2.3, 2.8), 0.5));
  ok("routesOpacity 概览全显", routesOpacity(1.8) === 1);
  ok("routesOpacity 淡出中点", near(routesOpacity(2.55), 0.5));
  ok("routesOpacity 放大消失", routesOpacity(3.6) === 0);
  ok("detailOpacity 概览隐藏", detailOpacity(1.8) === 0);
  ok("detailOpacity 淡入中点", near(detailOpacity(2.75), 0.5));
  ok("detailOpacity 放大全显", detailOpacity(3.6) === 1);
  ok("交叉带重叠 (2.5-2.8 两层同显)", routesOpacity(2.6) > 0 && detailOpacity(2.6) > 0);

  const d = { mapW: 936, mapH: 468, areaW: 390, areaH: 844 };
  const b = bounds(2, d); // 936*2-390=1482; 468*2-844=92
  ok("bounds 溢出", b.x[0] === -1482 && b.x[1] === 0 && b.y[0] === -92 && b.y[1] === 0);
  const bc = bounds(1.5, d); // 936*1.5-390=1014; 468*1.5-844=-142 → y 居中
  ok("bounds 内容短居中", bc.x[0] === -1014 && bc.y[0] === 71 && bc.y[1] === 71);

  // WebKit UIScrollView 指数橡皮筋：offset=(1-1/(x*c/d+1))*d，连续/收敛/界内恒等
  ok("橡皮筋界内恒等", rubberClamp(-100, -576, 0, 390) === -100);
  ok("橡皮筋越界偏移公式值", near(rubberOffset(600, 390), 178.75, 1e-9), rubberOffset(600, 390));
  ok("橡皮筋 clamp 组合", near(rubberClamp(-600, -576, 0, 390), -576 - rubberOffset(24, 390), 1e-9));
  ok("橡皮筋零点连续", rubberOffset(0, 390) === 0);
  ok("橡皮筋大距收敛 < 视口", rubberOffset(5000, 390) < 390 && rubberOffset(5000, 390) > 330, rubberOffset(5000, 390));

  // 锚点缩放不变式：锚点下地图点不动
  const z = anchorZoom(-649, -100, 2, 150, 400);
  ok("锚点缩放 x 不动", near((150 - z.tx) / 2, (150 - (-649)) / 1));
  ok("锚点缩放 y 不动", near((400 - z.ty) / 2, (400 - (-100)) / 1));
  // 捏合严格跟手不变式：mx*s + tx = cx 恒成立
  const pa = pinchAnchor(443.03, 221.5, 250, 400, 4.4231);
  ok("捏合锁定 x", near(443.03 * 4.4231 + pa.tx, 250));
  ok("捏合锁定 y", near(221.5 * 4.4231 + pa.ty, 400));

  const s0 = 1.8034;
  ok("双击放大 2x", near(dblTapTarget(s0, s0, 4), 3.6068));
  ok("双击回退 (s>s0*1.6)", dblTapTarget(2.9, s0, 4) === s0);
  ok("双击 2.5 仍放大", near(dblTapTarget(2.5, s0, 4), 3.6068));
  ok("双击封顶 maxS (2*s0>maxS)", near(dblTapTarget(1.2, 1.2, 2), 2));

  ok("markerFont(1)", markerFont(1) === "14px");
  ok("markerFont(3.6)", markerFont(3.6) === "3.889px");

  const v0 = initialView([], 936, 468, 390, 844);
  ok("初始视图 cover s0", near(v0.s0, 844 / 468));
  ok("初始视图空足迹对准 (0.5,0.35)", near(v0.tx, -649.0, 1) && near(v0.ty, 0, 1));
  const v1 = initialView([{ x: 50, y: 50 }], 936, 468, 390, 844);
  ok("初始视图足迹中心", near(v1.tx, -(0.5 * 936 * v1.s0 - 195), 1));

  // 双指轻点缩小常数（maplibre TapRecognizer：MAX_TOUCH_TIME 500 / MAX_DIST 30）
  ok("TAP2 常数（TapRecognizer 同值）", logic.TAP2.winMs === 500 && logic.TAP2.maxDist === 30,
    JSON.stringify(logic.TAP2));
}

// ---------- 4) mapGesture.wxs 沙盒手势模拟 ----------
{
  // 桩：记录每个组件的 setStyle 调用与 callMethod 探针
  function makePage() {
    const comps = {};
    const calls = [];
    const getComp = (sel) => comps[sel] || (comps[sel] = { sel, styles: {}, n: 0, setStyle(s) { Object.assign(this.styles, s); this.n++; } });
    return {
      comps, calls,
      ins: {
        selectComponent: (sel) => getComp(sel),
        callMethod: (name, arg) => { calls.push({ name, arg }); }
      }
    };
  }
  // wxs require 的是 .wxs；沙盒里把它重定向到 map-logic.js（内容逐字节一致，等价）。
  // 每个场景取全新模块实例（wxs 的 st 是模块级状态，对应真实每页面一个实例）
  let wxsSrc = fs.readFileSync(path.join(PAGE, "mapGesture.wxs"), "utf8");
  wxsSrc = wxsSrc.replace("require('./map-logic.wxs')", "require(" + JSON.stringify(path.join(PAGE, "map-logic.js").split("\\").join("/")) + ")");
  function freshGesture() {
    const mod = { exports: {} };
    // 定时器/时钟桩：setInterval/clearInterval/getDate 以参数注入（遮蔽 Node 真定时器与
    // WXS 内建），__pump 手动驱动帧；受控时钟每次 getTime +16ms（模拟帧间隔，与
    // wxs 墙钟进度的 frame*dt 旧行为等价）
    const timers = { cb: null, started: 0, cleared: 0, t: 0 };
    let handle = 0;
    new Function("module", "require", "setInterval", "clearInterval", "getDate", wxsSrc)(
      mod, () => logic,
      (cb) => { timers.started++; timers.cb = cb; return ++handle; },
      () => { timers.cleared++; timers.cb = null; },
      () => ({ getTime: () => { timers.t += timers.tick || 16; return timers.t; } })
    );
    const g = mod.exports;
    g.__pump = (n) => { for (let i = 0; i < n && timers.cb; i++) timers.cb(); };
    g.__timers = timers;
    return g;
  }

  const ds = { mapW: 936, mapH: 468, areaW: 390, areaH: 844, initTx: 0, initTy: 0, initS: 1, debug: true };
  const v0 = logic.initialView([], 936, 468, 390, 844);
  ds.initTx = v0.tx; ds.initTy = v0.ty; ds.initS = v0.s0;
  const ev = (touches, changed, ts) => ({
    instance: { getDataset: () => ds },
    touches, changedTouches: changed || touches, timeStamp: ts
  });
  const t = (x, y) => ({ pageX: x, pageY: y });

  // 场景 A：首次触摸初始化
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 200)], null, 1000), p.ins);
    const tf = p.comps[".map-canvas"].styles.transform || "";
    ok("A 初始化 transform", tf.includes(`translate3d(${ds.initTx}px,${ds.initTy}px,0) scale(${ds.initS})`), tf);
    ok("A 标记字号", p.comps[".markers-layer"].styles.fontSize === logic.markerFont(ds.initS));
    ok("A 概览航线全显", p.comps[".routes-img"].styles.opacity === 1);
    ok("A 细节层隐藏", p.comps[".detail-clip"].styles.opacity === 0);
    ok("A 逐帧无过渡", p.comps[".map-canvas"].styles.transition === "none");
  }

  // 场景 B：单指拖动 + 越界橡皮筋 + 松手回弹
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(ev([t(700, 300)], null, 1050), p.ins); // +600 界内
    const b = logic.bounds(ds.initS, ds);
    const raw = ds.initTx + 600;
    const expect = raw <= b.x[1] ? raw : raw; // 本例 -649+600=-49 界内恒等
    let cv = p.comps[".map-canvas"].styles.transform.match(/translate3d\((-?[\d.]+)px/);
    ok("B 界内拖动跟手", cv && near(parseFloat(cv[1]), expect, 1e-6), cv && cv[1]);
    gesture.touchmove(ev([t(1500, 300)], null, 1100), p.ins); // +800 → raw 751 越界
    cv = p.comps[".map-canvas"].styles.transform.match(/translate3d\((-?[\d.]+)px/);
    ok("B 越界 WebKit 橡皮筋", cv && near(parseFloat(cv[1]), logic.rubberOffset(751, ds.areaW), 1e-6), cv && cv[1]);
    // 尾采样隔 500ms 超 50ms 测速窗（Leaflet _prunePositions）：测速作废，拖过头慢慢松手走回弹
    gesture.touchmove(ev([t(1560, 300)], null, 1600), p.ins);
    gesture.touchend(ev([], [t(1560, 300)], 1650), p.ins);
    ok("B 松手挂回弹动画", gesture.__timers.started === 1 && !!gesture.__timers.cb,
      `started=${gesture.__timers.started}`);
    gesture.__pump(20);
    cv = p.comps[".map-canvas"].styles.transform.match(/translate3d\((-?[\d.]+)px/);
    ok("B 回弹动画到位到界", cv && parseFloat(cv[1]) === 0, cv && cv[1]);
    ok("B 全程无过渡（v7 transition 退场）", p.comps[".map-canvas"].styles.transition === "none");
    // 渲染缓存：s 全程未变 → routes/detail/markers 各只写一次（touchstart 初始化），
    // transform 层照旧逐帧
    ok("B 渲染缓存：opacity 全程只写一次", p.comps[".routes-img"].n === 1, p.comps[".routes-img"].n);
    ok("B transform 照旧逐帧", p.comps[".map-canvas"].n >= 4, p.comps[".map-canvas"].n);
  }

  // 场景 C：双指捏合严格跟手 + 超上限阻尼 + 松手 clamp
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 400), t(200, 400)], null, 1000), p.ins);
    gesture.touchmove(ev([t(100, 400), t(400, 400)], null, 1050), p.ins); // 距离 x3，中心 150→250
    const ns = logic.rubberClamp(ds.initS * 3, logic.SCALE_MIN, logic.SCALE_MAX, logic.SCALE_MAX - logic.SCALE_MIN);
    const tf = p.comps[".map-canvas"].styles.transform || "";
    ok("C 超上限阻尼 scale", tf.includes(`scale(${ns})`), tf);
    // 严格跟手不变式：起手中心(150,400)下地图点锁定在新中心(250,400)下
    const m = tf.match(/translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\) scale\(([\d.]+)\)/);
    const s = parseFloat(m[3]), tx = parseFloat(m[1]), ty = parseFloat(m[2]);
    const p0x = (150 - ds.initTx) / ds.initS;
    const p0y = (400 - ds.initTy) / ds.initS;
    ok("C 起手锚点地图点跟随 x", near((250 - tx) / s, p0x, 1e-6), `${(250 - tx) / s} vs ${p0x}`);
    ok("C 起手锚点地图点跟随 y", near((400 - ty) / s, p0y, 1e-6), `${(400 - ty) / s} vs ${p0y}`);
    ok("C 捏合中无过渡", p.comps[".map-canvas"].styles.transition === "none");
    gesture.touchend(ev([], [t(100, 400), t(400, 400)], 1200), p.ins);
    gesture.__pump(20);
    const tf2 = p.comps[".map-canvas"].styles.transform || "";
    ok("C 松手 clamp 到 maxS", tf2.includes("scale(4)"), tf2);
  }

  // 场景 D：捏合中抬一指接管拖动（不收敛）
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 400), t(200, 400)], null, 1000), p.ins);
    gesture.touchmove(ev([t(100, 400), t(400, 400)], null, 1050), p.ins);
    gesture.touchend(ev([t(100, 400)], [t(400, 400)], 1100), p.ins); // 抬一指
    const tf = p.comps[".map-canvas"].styles.transform || "";
    ok("D 抬指不收敛过渡", p.comps[".map-canvas"].styles.transition === "none");
    const m = tf.match(/translate3d\((-?[\d.]+)px/);
    gesture.touchmove(ev([t(160, 400)], null, 1150), p.ins); // 继续拖 +60
    const m2 = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px/);
    ok("D 接管后继续拖动", m2 && near(parseFloat(m2[1]), parseFloat(m[1]) + 60, 1e-6), `${m[1]}→${m2 && m2[1]}`);
  }

  // 场景 E：双击放大/回退 + LOD 不透明度探针
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(150, 300)], null, 1000), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1050), p.ins);   // 第一击
    gesture.touchstart(ev([t(150, 300)], null, 1150), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1200), p.ins);   // 第二击 50ms 后
    gesture.__pump(20);
    const sc = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("E 双击放大 2x", sc && near(parseFloat(sc[1]), ds.initS * 2, 1e-9), sc && sc[1]);
    const probe1 = p.calls.filter((c) => c.name === "onWxsTouch" && c.arg.phase === "end-dbl").pop();
    ok("E 放大带 LOD 探针", probe1 && probe1.arg.ro === 0 && probe1.arg.dO === 1, probe1 && JSON.stringify(probe1.arg));
    // 再双击 → 回初始视野
    gesture.touchstart(ev([t(150, 300)], null, 2000), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 2050), p.ins);
    gesture.touchstart(ev([t(150, 300)], null, 2150), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 2200), p.ins);
    gesture.__pump(20);
    const sc2 = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("E 再双击回退 s0", sc2 && near(parseFloat(sc2[1]), ds.initS, 1e-9), sc2 && sc2[1]);
    // 拖动后单击不触发缩放
    const sBefore = sc2[1];
    gesture.touchstart(ev([t(150, 300)], null, 3000), p.ins);
    gesture.touchmove(ev([t(300, 300)], null, 3050), p.ins); // moved>8
    gesture.touchend(ev([], [t(300, 300)], 3100), p.ins);
    gesture.touchstart(ev([t(150, 300)], null, 3150), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 3200), p.ins);
    gesture.__pump(20);
    const sc3 = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("E 拖动后不误触发双击", sc3 && sc3[1] === sBefore, sc3 && sc3[1]);
  }

  // 场景 E3：拖动 abort 双击残留窗——tap 挂窗后快拖（moved≥8 不进双击块、lastTap 跨
  // 序列存活），300ms 内原位再 tap 曾误触发双击缩放（touchend 拖动路径清窗后修复；
  // Flutter GestureDetector 拖动 cancel tap/doubleTap recognizer 同款语义）
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(150, 300)], null, 1000), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1050), p.ins);   // 第一击挂窗 lastTap=1050
    gesture.touchstart(ev([t(150, 300)], null, 1100), p.ins);
    gesture.touchmove(ev([t(400, 300)], null, 1120), p.ins); // 快拖 moved≥8
    gesture.touchend(ev([], [t(400, 300)], 1130), p.ins);    // 拖动松手：应清窗
    gesture.touchstart(ev([t(150, 300)], null, 1250), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1300), p.ins);    // 1300-1050=250<300 同位
    gesture.__pump(20);
    const sc = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("E3 拖动 abort 双击残留窗", sc && near(parseFloat(sc[1]), ds.initS, 1e-9), sc && sc[1]);
  }

  // 场景 F：touchcancel 独立处置（maplibre cancel→_reset：瞬时落位、不挂动画、清双击窗）
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(ev([t(1500, 300)], null, 1050), p.ins);
    const mid = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px/);
    gesture.touchcancel(ev([], [t(1500, 300)], 1100), p.ins);
    // 无 __pump：cancel 瞬时落位，不挂帧驱动动画
    const cv = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px/);
    ok("F cancel 瞬时落位回界", cv && parseFloat(cv[1]) === 0 && parseFloat(mid[1]) !== 0, `${mid[1]}→${cv[1]}`);
    // onMapSettle：cancel 落位也报（视图拖过但走瞬时 clamp，逻辑层需对齐清单；
    // 瓦片去重在 index.js，WXS 侧每个 settle 路径无条件报）
    const stC = p.calls.filter((c) => c.name === "onMapSettle")[0];
    ok("F cancel 上报落位", stC && stC.arg.tx === 0 && stC.arg.s === ds.initS,
      stC && `tx=${stC.arg.tx} s=${stC.arg.s}`);
    // cancel 清双击窗：第一击挂窗 → cancel → 40ms 内同位第二击不放大
    gesture.touchstart(ev([t(150, 300)], null, 1120), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1140), p.ins);
    gesture.touchcancel(ev([], [t(150, 300)], 1150), p.ins);
    gesture.touchstart(ev([t(150, 300)], null, 1160), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1180), p.ins);
    gesture.__pump(20);
    const sc = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("F cancel 清双击窗", sc && near(parseFloat(sc[1]), ds.initS, 1e-9), sc && sc[1]);
    // cancel 复位状态：随后纯 tap 的标记点按仍回传（moved 已复位，不被残留位移吞掉）
    p.calls.length = 0;
    gesture.touchstart(ev([t(150, 300)], null, 1200), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1220), p.ins);
    gesture.onMarkerTap({ instance: { getDataset: () => ({ trip: "t-f", name: "罗马" }) } }, p.ins);
    const hit = p.calls.filter((c) => c.name === "openCity").pop();
    ok("F cancel 后纯 tap 回传 openCity", hit && hit.arg.trip === "t-f", hit && JSON.stringify(hit.arg));
  }

  // 场景 G：onMapSettle 三挂点（startAnim 目标值/fling 实际终值/tap 零变化仍报——
  // 界内慢放视图动过但 startAnim 早退，漏报会让清单停留在拖前位置）
  {
    const p = makePage();
    const gesture = freshGesture();
    // 纯 tap（零拖动）touchend：零变化早退前仍上报
    gesture.touchstart(ev([t(150, 300)], null, 1000), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1020), p.ins);
    const stTap = p.calls.filter((c) => c.name === "onMapSettle").pop();
    ok("G tap 零变化仍上报", stTap && stTap.arg.tx === ds.initTx && stTap.arg.s === ds.initS,
      stTap && JSON.stringify(stTap.arg));
    // 快拖+惯性：完成帧上报实际终值（与渲染落位逐值相等，撞界截断也如此）
    p.calls.length = 0;
    gesture.touchstart(ev([t(150, 300)], null, 1100), p.ins);
    gesture.touchmove(ev([t(400, 300)], null, 1120), p.ins);
    gesture.touchend(ev([], [t(400, 300)], 1130), p.ins);
    gesture.__pump(300);
    const stF = p.calls.filter((c) => c.name === "onMapSettle").pop();
    const cvF = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px/);
    ok("G fling 终值上报=渲染落位", stF && cvF && stF.arg.tx === parseFloat(cvF[1]),
      stF && `tx=${stF.arg.tx} 渲染=${cvF && cvF[1]}`);
    // 上报值域：s∈[1,4] 且 tx/ty 在 bounds 内（终值合法性）
    ok("G 上报值域合法", stF && stF.arg.s >= 1 && stF.arg.s <= 4
      && stF.arg.tx <= 0 && stF.arg.tx >= -(ds.mapW * stF.arg.s - ds.areaW),
      stF && JSON.stringify(stF.arg));
  }
  // 场景 E2：双击两击位置 slop（Flutter doubleTapSlop 惯例）——远距第二击不算连击
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(150, 300)], null, 1000), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1050), p.ins);
    gesture.touchstart(ev([t(210, 320)], null, 1150), p.ins);
    gesture.touchend(ev([], [t(210, 320)], 1200), p.ins);   // 距第一击 √(60²+20²)≈63px > 40
    gesture.__pump(20);
    const sc1 = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("E2 超slop第二击不放大", sc1 && near(parseFloat(sc1[1]), ds.initS, 1e-9), sc1 && sc1[1]);
    gesture.touchstart(ev([t(210, 320)], null, 1300), p.ins);
    gesture.touchend(ev([], [t(210, 320)], 1350), p.ins);   // 与第二击同位 150ms 内 → 放大
    gesture.__pump(20);
    const sc2 = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("E2 同位连击才放大", sc2 && near(parseFloat(sc2[1]), ds.initS * 2, 1e-9), sc2 && sc2[1]);
  }

  // 惯性纯函数（Leaflet Map.Drag 闭式模型：速度×ease → 时长+总位移 → 五次幂 ease-out）
  {
    const vv = logic.velocityFrom({ t: 100, x: 0, y: 0 }, { t: 150, x: 100, y: -50 });
    ok("P velocityFrom 差分测速", near(vv.vx, 2, 1e-9) && near(vv.vy, -1, 1e-9), JSON.stringify(vv));
    ok("P velocityFrom 单样本/逆序零速", logic.velocityFrom(null, { t: 1, x: 5, y: 5 }).vx === 0
      && logic.velocityFrom({ t: 100, x: 0, y: 0 }, { t: 90, x: 5, y: 5 }).vx === 0);
    // 50ms 采样窗：窗外样本作废（Leaflet _prunePositions），窗上沿 dt=50 有效
    ok("P velocityFrom 50ms 窗外作废/窗上沿有效",
      logic.velocityFrom({ t: 100, x: 0, y: 0 }, { t: 160, x: 300, y: 0 }).vx === 0
      && logic.velocityFrom({ t: 100, x: 0, y: 0 }, { t: 150, x: 500, y: 0 }).vx === 10);
    const pl = logic.flingPlan(2, 0); // 2px/ms=2000px/s → ease 后 400px/s
    ok("P flingPlan 时长 u/decel", near(pl.dur, 2000 / 3400 * 1000, 1e-6), pl.dur);
    ok("P flingPlan 总距 u²·ease/(2·decel)",
      near(pl.dx, 2000 * 2000 * 0.2 / (2 * 3400), 1e-6) && pl.dy === 0, pl.dx);
    const pl2 = logic.flingPlan(2, 2); // 模长 ×√2：dx=dy=400×(√(2)·400/680)/2
    const spd = Math.sqrt(400 * 400 * 2);
    ok("P flingPlan 向量分解", near(pl2.dx, 400 * (spd / 680) / 2, 1e-6) && near(pl2.dy, pl2.dx, 1e-9),
      `${pl2.dx},${pl2.dy}`);
    const pl3 = logic.flingPlan(10, 0); // ease 后 2000px/s 超 inertiaMaxSpeed 1400
    ok("P flingPlan inertiaMaxSpeed 封顶", near(pl3.dx, 1400 / 2 * (1400 / 680), 1e-6), pl3.dx);
    ok("P flingPlan 零速 null", logic.flingPlan(0, 0) === null);
    ok("P flingEase 零点/终点连续", logic.flingEase(0) === 0 && near(logic.flingEase(1), 1, 1e-12));
    ok("P flingEase 五次幂", near(logic.flingEase(0.5), 1 - Math.pow(0.5, 5), 1e-12), logic.flingEase(0.5));
    ok("P flingEase 单调", logic.flingEase(0.3) < logic.flingEase(0.7));
    ok("P flingStart 门槛 0.13", logic.flingStart({ vx: 0.2, vy: 0 }) && !logic.flingStart({ vx: 0.1, vy: 0.1 }));
    // 收敛动画缓动：cubic-bezier(0,0,0.25,1)（leaflet.css zoom-anim 同款）Newton-Raphson 解算
    ok("P animEase 端点连续", logic.animEase(0) === 0 && near(logic.animEase(1), 1, 1e-12));
    ok("P animEase 越界钳制", logic.animEase(-0.5) === 0 && logic.animEase(1.5) === 1);
    // 精确值：x(t)=0.75t²+0.25t³、y(t)=3t²-2t³；p=0.5→t≈0.73205→y≈0.82308、p=0.25→t≈0.53209→y≈0.54807
    ok("P animEase p=0.5 精确值", near(logic.animEase(0.5), 0.82308, 5e-5), logic.animEase(0.5));
    ok("P animEase p=0.25 精确值", near(logic.animEase(0.25), 0.54807, 5e-5), logic.animEase(0.25));
    ok("P animEase 单调快出", logic.animEase(0.25) > 0.25 && logic.animEase(0.7) < logic.animEase(0.9));
  }

  // 场景 G：惯性闭式规划 → 帧驱动五次幂 ease-out 滑行到位（Leaflet Map.Drag 模型）
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(ev([t(110, 300)], null, 1040), p.ins);
    gesture.touchmove(ev([t(140, 300)], null, 1070), p.ins); // 尾速 30px/30ms = 1px/ms
    gesture.touchend(ev([], [t(140, 300)], 1080), p.ins);
    const tm = gesture.__timers;
    ok("G 起滑挂 interval", tm.started === 1 && !!tm.cb, `started=${tm.started}`);
    const tx0 = parseFloat((p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px/)[1]);
    const plan = logic.flingPlan(1, 0); // u=1000 → ease 后 200px/s，dur 294ms，总距 29.4px
    gesture.__pump(1);
    const tf1 = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px/);
    ok("G 惯性首帧 ease-out 前进",
      tf1 && near(parseFloat(tf1[1]), tx0 + plan.dx * logic.flingEase(16 / plan.dur), 1e-6),
      tf1 && tf1[1]);
    gesture.__pump(80);
    const tfEnd = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px/);
    ok("G 滑到闭式总距并终止",
      tm.cb === null && tm.cleared === 1 && near(parseFloat(tfEnd[1]), tx0 + plan.dx, 1e-6),
      `${tfEnd[1]} vs ${tx0 + plan.dx}`);
    ok("G 惯性全程无过渡（v7 transition 退场）",
      p.comps[".map-canvas"].styles.transition === "none");
  }

  // 场景 H：撞界即停（maplibre inertia 无回弹）+ 再抓屏取消
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(ev([t(160, 300)], null, 1040), p.ins);
    gesture.touchmove(ev([t(340, 300)], null, 1070), p.ins); // 180px/30ms = 6px/ms 向右
    gesture.touchend(ev([], [t(340, 300)], 1080), p.ins);    // 闭式总距 1059px 超右界
    gesture.__pump(80);
    const tfEnd = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px/);
    ok("H 撞右界即停 tx=0", gesture.__timers.cb === null && parseFloat(tfEnd[1]) === 0, tfEnd[1]);

    const p2 = makePage();
    const g2 = freshGesture();
    g2.touchstart(ev([t(100, 300)], null, 1000), p2.ins);
    g2.touchmove(ev([t(130, 300)], null, 1040), p2.ins);
    g2.touchmove(ev([t(220, 300)], null, 1070), p2.ins);
    g2.touchend(ev([], [t(220, 300)], 1080), p2.ins);
    const pre = g2.__timers.cleared;
    g2.touchstart(ev([t(220, 300)], null, 1200), p2.ins); // 滑行中再抓屏
    ok("H 再抓取消惯性", pre === 0 && g2.__timers.cleared === 1 && g2.__timers.cb === null,
      `cleared=${g2.__timers.cleared}`);
    const tfHold = p2.comps[".map-canvas"].styles.transform || "";
    g2.__pump(5);
    ok("H 取消后滑行冻结", (p2.comps[".map-canvas"].styles.transform || "") === tfHold);
  }

  // 场景 I：慢拖/轻放不起滑（0.05px/ms 低于门槛，且尾采样隔 200ms 超 50ms 窗——双门槛）
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(ev([t(110, 300)], null, 1200), p.ins); // 10px/200ms = 0.05 px/ms
    gesture.touchend(ev([], [t(110, 300)], 1250), p.ins);
    ok("I 慢拖不起滑", gesture.__timers.started === 0, `started=${gesture.__timers.started}`);
  }

  // 场景 J：捏合不误入双击窗口（Leaflet：原生 dblclick 不跨捏合）
  {
    // a) tap → 无移动双指按下抬起 → tap：双指轻点缩小生效（缩到 minS），起手捏合
    //    清双击窗，第二击 tap 不放大（否则 220ms 内同位会误放大到 2·initS）
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(150, 300)], null, 1000), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1050), p.ins);               // 第一击挂窗
    gesture.touchstart(ev([t(100, 300), t(200, 300)], null, 1150), p.ins);
    gesture.touchend(ev([], [t(100, 300), t(200, 300)], 1200), p.ins);  // 双指原地按下抬起 → 轻点缩小
    gesture.__pump(20);                                                 // initS/2 被 clamp 到 minS
    const sc0 = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("J 双指轻点缩小到 minS", sc0 && near(parseFloat(sc0[1]), logic.SCALE_MIN, 1e-9), sc0 && sc0[1]);
    gesture.touchstart(ev([t(150, 300)], null, 1220), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1270), p.ins);               // 距第一击 220ms
    gesture.__pump(20);
    const sc1 = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("J 捏合起手清双击窗", sc1 && near(parseFloat(sc1[1]), logic.SCALE_MIN, 1e-9), sc1 && sc1[1]);

    // b) tap → 捏合移动 → 抬一指接管 → 原地松手 → tap：捏合位移计入 moved，
    //    松手不被当 tap（否则松手即触发双击回退、后续 tap 又误放大）
    const p2 = makePage();
    const g2 = freshGesture();
    g2.touchstart(ev([t(100, 400)], null, 600), p2.ins);
    g2.touchend(ev([], [t(100, 400)], 650), p2.ins);                    // 挂双击窗
    g2.touchstart(ev([t(100, 400), t(200, 400)], null, 700), p2.ins);
    g2.touchmove(ev([t(100, 400), t(400, 400)], null, 750), p2.ins);    // 捏合移动
    g2.touchend(ev([t(100, 400)], [t(400, 400)], 800), p2.ins);         // 抬一指接管
    g2.touchend(ev([], [t(100, 400)], 850), p2.ins);                    // 原地松手
    g2.touchstart(ev([t(100, 400)], null, 900), p2.ins);
    g2.touchend(ev([], [t(100, 400)], 950), p2.ins);                    // 100ms 内 tap
    g2.__pump(20);
    const sc2 = (p2.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("J 捏合位移计入 moved：松手后 tap 不放大", sc2 && near(parseFloat(sc2[1]), 4, 1e-9), sc2 && sc2[1]);
  }

  // 场景 K：双击收敛动画帧驱动（maplibre clickZoom 300ms + zoom-anim 曲线）+ 中断续跑
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(150, 300)], null, 1000), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1050), p.ins);
    gesture.touchstart(ev([t(150, 300)], null, 1150), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1200), p.ins);   // 双击 → 挂收敛动画
    const tm = gesture.__timers;
    ok("K 双击挂收敛动画", tm.started === 1 && !!tm.cb, `started=${tm.started}`);
    gesture.__pump(1);
    // 首帧精确值：s = s0 + (2s0-s0)·animEase(16/300)（cubic-bezier(0,0,0.25,1) 内插）
    const tf1 = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    const want = ds.initS * (1 + logic.animEase(16 / logic.ANIM.dur));
    ok("K 首帧 zoom-anim 曲线内插", tf1 && near(parseFloat(tf1[1]), want, 1e-6),
      `${tf1 && tf1[1]} vs ${want}`);
    const mid = (p.comps[".map-canvas"].styles.transform || "")
      .match(/translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\) scale\(([\d.]+)\)/);
    const cleared0 = tm.cleared;
    gesture.touchstart(ev([t(150, 300)], null, 1250), p.ins); // 动画中再抓屏
    ok("K 动画中再抓屏取消", cleared0 === 0 && tm.cleared === 1 && tm.cb === null,
      `cleared=${tm.cleared}`);
    gesture.__pump(5);
    const hold = p.comps[".map-canvas"].styles.transform || "";
    ok("K 取消后动画冻结在中间值", hold.includes(mid[1]) && hold.includes(mid[3]), hold);
    // 从冻结值继续双击（未过 1.6·s0 回退线 → 目标仍 2s0，起点=冻结值）
    gesture.touchend(ev([], [t(150, 300)], 1260), p.ins);
    gesture.touchstart(ev([t(150, 300)], null, 1360), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1400), p.ins);
    gesture.__pump(20);
    const sc = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("K 中断后继续双击到位", sc && near(parseFloat(sc[1]), ds.initS * 2, 1e-9), sc && sc[1]);
  }

  // 场景 L：回弹动画中断——回弹中再抓屏从当前渲染值继续（Leaflet PosAnimation.stop 同款）
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(ev([t(700, 300)], null, 1050), p.ins);
    gesture.touchmove(ev([t(1500, 300)], null, 1100), p.ins); // 越界橡皮筋
    gesture.touchmove(ev([t(1560, 300)], null, 1600), p.ins); // 测速窗失效
    gesture.touchend(ev([], [t(1560, 300)], 1650), p.ins);    // 挂回弹动画
    const tm = gesture.__timers;
    ok("L 松手挂回弹动画", tm.started === 1 && !!tm.cb, `started=${tm.started}`);
    gesture.__pump(10);                                       // 走到一半
    const midV = parseFloat((p.comps[".map-canvas"].styles.transform || "")
      .match(/translate3d\((-?[\d.]+)px/)[1]);
    ok("L 回弹走一半仍在途", midV > 0 && tm.cb !== null, midV);
    gesture.touchstart(ev([t(1560, 300)], null, 1750), p.ins); // 回弹中再抓屏
    ok("L 回弹中再抓屏取消", tm.cleared === 1 && tm.cb === null, `cleared=${tm.cleared}`);
    gesture.__pump(20);
    ok("L 回弹动画冻结在中间值",
      near(parseFloat((p.comps[".map-canvas"].styles.transform || "")
        .match(/translate3d\((-?[\d.]+)px/)[1]), midV, 1e-9));
    // 从冻结值继续拖：向左拖回界内直接叠加（不跳回目标/不跳回起点）
    gesture.touchmove(ev([t(1510, 300)], null, 1800), p.ins);
    const after = parseFloat((p.comps[".map-canvas"].styles.transform || "")
      .match(/translate3d\((-?[\d.]+)px/)[1]);
    ok("L 从冻结值继续拖动", near(after, midV - 50, 1e-6), `${midV}→${after}`);
  }

  // 场景 M：双指轻点缩小（maplibre TapZoomOut：两指同点、≤30px 位移、≤500ms、同时抬起 → s/2）
  {
    // a) 双击放大后双指轻点 → 缩回一半；锚定两指中心（与双击同点）恰好回到初始视野
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(150, 300)], null, 1000), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1050), p.ins);
    gesture.touchstart(ev([t(150, 300)], null, 1150), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1200), p.ins);   // 双击放大 → 2·initS
    gesture.__pump(20);
    gesture.touchstart(ev([t(100, 300), t(200, 300)], null, 1300), p.ins);
    gesture.touchend(ev([], [t(100, 300), t(200, 300)], 1350), p.ins); // 双指轻点
    const tm = gesture.__timers;
    ok("M 轻点缩小挂动画", tm.started === 2 && !!tm.cb, `started=${tm.started}`);
    const probe = p.calls.filter((c) => c.name === "onWxsTouch" && c.arg.phase === "end-tap2").pop();
    ok("M probe 上报目标意图 s=initS", probe && near(probe.arg.s, ds.initS, 1e-9), probe && probe.arg.s);
    gesture.__pump(20);
    const tf = (p.comps[".map-canvas"].styles.transform || "")
      .match(/translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\) scale\(([\d.]+)\)/);
    ok("M 轻点缩小回初始视野", tf && near(parseFloat(tf[3]), ds.initS, 1e-9)
      && near(parseFloat(tf[1]), ds.initTx, 1e-6) && near(parseFloat(tf[2]), ds.initTy, 1e-6),
      tf && tf[0]);
    // b) 超时不算轻点：双指按住 600ms（>500）松手 → 走松手回弹路径，无 end-tap2
    const p2 = makePage();
    const g2 = freshGesture();
    g2.touchstart(ev([t(100, 300), t(200, 300)], null, 1000), p2.ins);
    g2.touchend(ev([], [t(100, 300), t(200, 300)], 1600), p2.ins); // 600ms > 500
    ok("M 超时不算轻点", !p2.calls.some((c) => c.arg.phase === "end-tap2"),
      JSON.stringify(p2.calls.map((c) => c.arg.phase)));
    const sc2 = (p2.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("M 超时走回弹 scale 不变", sc2 && near(parseFloat(sc2[1]), ds.initS, 1e-9), sc2 && sc2[1]);
    // c) 超位移不算轻点：双指整体挪 60px（>30）松手 → 无 end-tap2，scale 不变
    const p3 = makePage();
    const g3 = freshGesture();
    g3.touchstart(ev([t(100, 300), t(200, 300)], null, 1000), p3.ins);
    g3.touchmove(ev([t(160, 300), t(260, 300)], null, 1050), p3.ins); // 整体挪 60px（指距不变）
    g3.touchend(ev([], [t(160, 300), t(260, 300)], 1100), p3.ins);
    ok("M 超位移不算轻点", !p3.calls.some((c) => c.arg.phase === "end-tap2"),
      JSON.stringify(p3.calls.map((c) => c.arg.phase)));
    const sc3 = (p3.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("M 超位移走回弹 scale 不变", sc3 && near(parseFloat(sc3[1]), ds.initS, 1e-9), sc3 && sc3[1]);
    // d2) 接管重入刷新窗口（v13）：第一段捏合平移 10px 拖 600ms → 抬一指接管 → 重入捏合
    // 300ms 后全松。pinT 若不刷新（从第一段起手算 1200ms）会误判超窗走回弹；刷新后
    // 300ms < 500 仍判轻点。moved 全程累计 10+10+0（中心位移+指距零变化）< 30 纯净隔离
    const p5 = makePage();
    const g5 = freshGesture();
    g5.touchstart(ev([t(100, 300), t(200, 300)], null, 1000), p5.ins);  // 第一段捏合起手
    g5.touchmove(ev([t(110, 300), t(210, 300)], null, 1050), p5.ins);   // 整体平移 10px <30
    g5.touchend(ev([], [t(110, 300)], 1600), p5.ins);                    // 600ms 后抬一指接管
    g5.touchmove(ev([t(110, 300), t(210, 300)], null, 1900), p5.ins);    // 重入捏合（刷新 pinT）
    g5.touchend(ev([], [t(110, 300), t(210, 300)], 2200), p5.ins);       // 300ms 后全松
    ok("M 接管重入刷新 tap2 窗", p5.calls.some((c) => c.arg.phase === "end-tap2"),
      JSON.stringify(p5.calls.map((c) => c.arg.phase)));
    g5.__pump(20);
    // 对照：不刷新 pinT 的旧实现下 2200-1000=1200ms > 500 会走回弹（无 end-tap2）。
    // 当前 s=initS≈1.8 → s/2≈0.9 < SCALE_MIN=1 被 clamp → 终态=1（场景 a 的 2·initS 起点
    // 才是纯减半路径），本条钉「tap2 动画确实挂上且走 minS clamp 终态」
    const sc5 = (p5.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("M 接管重入轻点 minS clamp", sc5 && near(parseFloat(sc5[1]), logic.SCALE_MIN, 1e-9), sc5 && sc5[1]);
    // d) minS 不变：s=1 再轻点 → 目标=当前，只上报不挂帧（ started 不增）
    const p4 = makePage();
    const g4 = freshGesture();
    g4.touchstart(ev([t(100, 300), t(200, 300)], null, 1000), p4.ins);
    g4.touchend(ev([], [t(100, 300), t(200, 300)], 1050), p4.ins);   // 第一次轻点：initS/2 → clamp 1
    g4.__pump(20);
    const started4 = g4.__timers.started;
    g4.touchstart(ev([t(100, 300), t(200, 300)], null, 1200), p4.ins);
    g4.touchend(ev([], [t(100, 300), t(200, 300)], 1250), p4.ins);   // s=1 再轻点：s/2 被 clamp 无变化
    ok("M minS 轻点无变化只上报不挂帧",
      g4.__timers.started === started4 && g4.__timers.cb === null,
      `started=${g4.__timers.started}`);
    const sc4 = (p4.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("M minS 轻点 scale 保持 1", sc4 && near(parseFloat(sc4[1]), logic.SCALE_MIN, 1e-9), sc4 && sc4[1]);
  }

  // 场景 N：标记点按裁决（tap slop 收编进手势引擎——拖动起手落在标记上不算点按）
  {
    const mk = { instance: { getDataset: () => ({ trip: "t-abc", name: "巴黎" }) } };
    // a) 纯 tap：touchstart+touchend 无移动 → openCity 回传 payload
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(150, 300)], null, 1000), p.ins);
    gesture.touchend(ev([], [t(150, 300)], 1050), p.ins);
    gesture.onMarkerTap(mk, p.ins);
    const hit = p.calls.filter((c) => c.name === "openCity").pop();
    ok("N 纯 tap 回传 openCity", hit && hit.arg.trip === "t-abc" && hit.arg.name === "巴黎",
      hit && JSON.stringify(hit.arg));
    // b) 拖动后 tap 事件吞掉（moved ≥ TAP_MOVE，拖动起手落在标记上不再误开详情）
    const p2 = makePage();
    const g2 = freshGesture();
    g2.touchstart(ev([t(150, 300)], null, 1000), p2.ins);
    g2.touchmove(ev([t(250, 300)], null, 1050), p2.ins);   // moved += 100
    g2.touchend(ev([], [t(250, 300)], 1100), p2.ins);
    g2.onMarkerTap(mk, p2.ins);
    ok("N 拖动后吞掉点按", !p2.calls.some((c) => c.name === "openCity"),
      JSON.stringify(p2.calls.map((c) => c.name)));
    // c) 门槛=TAP_MOVE：slop 内微动（7px）仍回传，常数钉 8
    ok("N TAP_MOVE 常数=8", logic.TAP_MOVE === 8, logic.TAP_MOVE);
    const p3 = makePage();
    const g3 = freshGesture();
    g3.touchstart(ev([t(150, 300)], null, 1000), p3.ins);
    g3.touchmove(ev([t(157, 300)], null, 1050), p3.ins);   // moved = 7 < 8
    g3.touchend(ev([], [t(157, 300)], 1100), p3.ins);
    g3.onMarkerTap(mk, p3.ins);
    ok("N slop 内微动仍回传", p3.calls.some((c) => c.name === "openCity"),
      JSON.stringify(p3.calls.map((c) => c.name)));
  }

  // 场景 O：dataset 桥调用缓存——一次完整手势 getDataset 只在 touchstart 读一次
  // （原实现 start/move/end 各读一次；descriptor 缓存同款开源通病修正）
  {
    let n = 0;
    const evC = (touches, changed, ts) => ({
      instance: { getDataset: () => { n++; return ds; } },
      touches, changedTouches: changed || touches, timeStamp: ts
    });
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(evC([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(evC([t(150, 300)], null, 1050), p.ins);
    gesture.touchmove(evC([t(200, 300)], null, 1100), p.ins);
    gesture.touchend(evC([], [t(200, 300)], 1150), p.ins);
    ok("O dataset 每手势只读一次", n === 1, n);
  }

  // 场景 Q：回到初始视野按钮（Leaflet setView(initial)）+ startAnim/startFling 防御清残余帧
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(ev([t(400, 500)], null, 1050), p.ins);   // 拖离初始视图
    gesture.touchend(ev([], [t(400, 500)], 1100), p.ins);
    const away = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px,(-?[\d.]+)px.*scale\(([\d.]+)\)/);
    // 未触摸过地图（st.d 未建立）按钮不炸：全新沙盒直接点
    freshGesture().onHomeTap({ instance: null }, makePage().ins);
    ok("Q 未触摸点按钮无害", true);
    // 点按钮 → probe 'home' 上报初始视图意图值 → 帧驱动回初始视图（精确断言）
    gesture.onHomeTap({ instance: null }, p.ins);
    const home = p.calls.filter((c) => c.name === "onWxsTouch" && c.arg.phase === "home").pop();
    ok("Q probe 上报 home 意图值", home && near(home.arg.tx, ds.initTx, 1e-9)
      && near(home.arg.ty, ds.initTy, 1e-9) && near(home.arg.s, ds.initS, 1e-9),
      home && JSON.stringify(home.arg));
    gesture.__pump(20);
    const cv = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px,(-?[\d.]+)px.*scale\(([\d.]+)\)/);
    ok("Q 回到初始视图", cv && near(parseFloat(cv[1]), ds.initTx, 1e-6)
      && near(parseFloat(cv[2]), ds.initTy, 1e-6) && near(parseFloat(cv[3]), ds.initS, 1e-6),
      cv && cv[0]);
    ok("Q 确实离开过初始视图", away && !near(parseFloat(away[1]), ds.initTx, 1), away && away[0]);
  }

  // 场景 R：非手势路径挂帧前清残余 timer（onHomeTap 连点两次，动画从当前值续跑不叠帧）
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(ev([t(400, 500)], null, 1050), p.ins);
    gesture.touchend(ev([], [t(400, 500)], 1100), p.ins);
    gesture.onHomeTap({ instance: null }, p.ins);   // 第一次：挂帧
    const started1 = gesture.__timers.started, cleared1 = gesture.__timers.cleared;
    gesture.onHomeTap({ instance: null }, p.ins);   // 第二次：清旧挂新（差值：+1 挂 +1 清）
    ok("R 连点清旧挂新", gesture.__timers.started === started1 + 1 && gesture.__timers.cleared === cleared1 + 1,
      `started=${gesture.__timers.started} cleared=${gesture.__timers.cleared}`);
    gesture.__pump(20);
    const cv = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px,(-?[\d.]+)px.*scale\(([\d.]+)\)/);
    ok("R 终态仍回初始视图", cv && near(parseFloat(cv[3]), ds.initS, 1e-6), cv && cv[3]);
  }

  // 场景 S：probe 探针 debug 开关（v14）——生产默认静默（零桥调用/setData），data-debug 打开
  {
    const noDbg = Object.assign({}, ds, { debug: undefined });
    const p = makePage();
    const gesture = freshGesture();
    const evN = (touches, changed, ts) => ({
      instance: { getDataset: () => noDbg },
      touches, changedTouches: changed || touches, timeStamp: ts
    });
    gesture.touchstart(evN([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(evN([t(150, 300)], null, 1050), p.ins);
    gesture.touchend(evN([], [t(150, 300)], 1100), p.ins);
    gesture.__pump(20);
    ok("S debug 关探针静默", !p.calls.some((c) => c.name === "onWxsTouch"),
      JSON.stringify(p.calls.map((c) => c.name)));
    // 打开后既有断言路径不受影响：touchend 回弹 probe 正常上报
    const p2 = makePage();
    const gesture2 = freshGesture();
    gesture2.touchstart(ev([t(100, 300)], null, 1000), p2.ins);
    gesture2.touchend(ev([], [t(100, 300)], 1050), p2.ins);
    ok("S debug 开探针正常", p2.calls.some((c) => c.name === "onWxsTouch"),
      JSON.stringify(p2.calls.map((c) => c.name)));
  }

  // 场景 T：动画墙钟进度（v15）——掉帧（48ms/帧）只丢帧不拖时长，7 帧内跑完 300ms
  // （旧帧计数实现 p=7*16/300=0.37 未完成）
  {
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 300)], null, 1000), p.ins);
    gesture.touchmove(ev([t(400, 500)], null, 1050), p.ins);   // 拖离初始视图
    gesture.touchend(ev([], [t(400, 500)], 1100), p.ins);
    gesture.onHomeTap({ instance: null }, p.ins);              // 挂 300ms 收敛动画
    gesture.__timers.tick = 48;                                // 模拟低端机 30fps 丢帧
    gesture.__pump(7);
    const cv = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("T 掉帧 48ms 7 帧内跑完动画", cv && near(parseFloat(cv[1]), ds.initS, 1e-6), cv && cv[1]);
    ok("T 动画定时器已收尾", gesture.__timers.cb === null);
  }

  // 场景 U：双击按住拖动缩放（v16）——maplibre TapDragZoomHandler 全分支
  {
    // 主路径：tap 窗内第二击按住向下拖 128px（8 步×16px）→ scale 精确 ×2 绕触点锚
    const p = makePage();
    const gesture = freshGesture();
    gesture.touchstart(ev([t(100, 300)], null, 1000), p.ins);
    gesture.touchend(ev([], [t(100, 300)], 1050), p.ins);      // 第一击挂窗
    gesture.touchstart(ev([t(100, 300)], null, 1100), p.ins);  // 第二击按住（dz 待命）
    let k = 1;
    for (let i = 1; i <= 8; i++) {
      gesture.touchmove(ev([t(100, 300 + 16 * i)], null, 1100 + 16 * i), p.ins);
      k *= logic.tapDragFactor(16);
    }
    let cv = (p.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\) scale\(([\d.]+)\)/);
    const sExp = ds.initS * k;
    ok("U 向下拖 128px 精确 ×2", cv && near(parseFloat(cv[3]), sExp, 1e-6), cv && cv[3]);
    // 锚：绕视口中心缩放（maplibre handler 不带 around，_resolveAround 缺省 centerPoint）——
    // 中心点 (areaW/2, areaH/2) 下地图点缩放前后不动；逐帧 anchorZoom 望远镜收敛=一次总算
    const zc = logic.anchorZoom(ds.initTx, ds.initTy, k, ds.areaW / 2, ds.areaH / 2);
    ok("U 绕视口中心锚缩放",
      near(parseFloat(cv[1]), zc.tx, 1e-6) && near(parseFloat(cv[2]), zc.ty, 1e-6),
      JSON.stringify(cv));
    // 松手：moved≥128 吞双击、dz 不更新测速样本→零速度无惯性、界内直接落位不挂动画
    gesture.touchend(ev([], [t(100, 428)], 1348), p.ins);
    ok("U 松手吞双击", !p.calls.some((c) => c.arg.phase === "end-dbl"),
      JSON.stringify(p.calls.map((c) => c.arg.phase)));
    ok("U 界内落位无动画", gesture.__timers.cb === null && gesture.__timers.started === 0,
      `started=${gesture.__timers.started}`);
    cv = (p.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("U 终态保持 ×2", cv && near(parseFloat(cv[1]), sExp, 1e-6), cv && cv[1]);

    // 向上拖 128px → 缩小越下界走橡皮筋，松手挂回弹动画收敛到 SCALE_MIN
    const p2 = makePage();
    const gesture2 = freshGesture();
    gesture2.touchstart(ev([t(100, 300)], null, 1000), p2.ins);
    gesture2.touchend(ev([], [t(100, 300)], 1050), p2.ins);
    gesture2.touchstart(ev([t(100, 300)], null, 1100), p2.ins);
    k = 1;
    for (let i = 1; i <= 8; i++) {
      gesture2.touchmove(ev([t(100, 300 - 16 * i)], null, 1100 + 16 * i), p2.ins);
      k *= logic.tapDragFactor(16);
    }
    const sRaw = ds.initS / k; // 0.9017 < SCALE_MIN=1 → 橡皮筋显示值
    const sShow = logic.rubberClamp(sRaw, logic.SCALE_MIN, logic.SCALE_MAX, logic.SCALE_MAX - logic.SCALE_MIN);
    cv = (p2.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("U 向上拖越界橡皮筋", cv && near(parseFloat(cv[1]), sShow, 1e-6) && sShow < 1, cv && cv[1]);
    gesture2.touchend(ev([], [t(100, 172)], 1348), p2.ins);
    ok("U 越界松手挂回弹", gesture2.__timers.cb !== null, "无动画");
    gesture2.__pump(20);
    cv = (p2.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("U 回弹收敛到下界", cv && near(parseFloat(cv[1]), 1, 1e-6) && gesture2.__timers.cb === null, cv && cv[1]);

    // 换指（identifier 不同）不缩放（_swipeTouch 校验）
    const p3 = makePage();
    const gesture3 = freshGesture();
    const tt = (x, y, id) => ({ pageX: x, pageY: y, identifier: id });
    gesture3.touchstart(ev([tt(100, 300, 5)], null, 1000), p3.ins);
    gesture3.touchend(ev([], [tt(100, 300, 5)], 1050), p3.ins);
    gesture3.touchstart(ev([tt(100, 300, 5)], null, 1100), p3.ins); // dz 挂 id=5
    gesture3.touchmove(ev([tt(100, 316, 9)], null, 1116), p3.ins);  // 换指 → 不缩放
    cv = (p3.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    ok("U 换指不缩放", cv && near(parseFloat(cv[1]), ds.initS, 1e-6), cv && cv[1]);

    // 超窗第二击（350ms > 300ms 窗）不挂待命 → move 走普通拖动（tx 动、s 不动）
    const p4 = makePage();
    const gesture4 = freshGesture();
    gesture4.touchstart(ev([t(100, 300)], null, 1000), p4.ins);
    gesture4.touchend(ev([], [t(100, 300)], 1050), p4.ins);
    gesture4.touchstart(ev([t(100, 300)], null, 1400), p4.ins);
    gesture4.touchmove(ev([t(116, 316)], null, 1416), p4.ins);
    cv = (p4.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\) scale\(([\d.]+)\)/);
    ok("U 超窗走普通拖动", cv && near(parseFloat(cv[1]), ds.initTx + 16, 1e-6) && near(parseFloat(cv[3]), ds.initS, 1e-6),
      cv && cv.join(" "));

    // 第二击不拖直接松 → 双击照常（dz 待命不吞双击判定）
    const p5 = makePage();
    const gesture5 = freshGesture();
    gesture5.touchstart(ev([t(100, 300)], null, 1000), p5.ins);
    gesture5.touchend(ev([], [t(100, 300)], 1050), p5.ins);
    gesture5.touchstart(ev([t(100, 300)], null, 1100), p5.ins);
    gesture5.touchend(ev([], [t(100, 300)], 1150), p5.ins);
    ok("U 不拖双击照常", p5.calls.some((c) => c.arg.phase === "end-dbl"),
      JSON.stringify(p5.calls.map((c) => c.arg.phase)));

    // dz 待命中加第二指 → 转捏合（待命被清），抬一指后单指走普通拖动不再缩放
    const p6 = makePage();
    const gesture6 = freshGesture();
    gesture6.touchstart(ev([t(100, 300)], null, 1000), p6.ins);
    gesture6.touchend(ev([], [t(100, 300)], 1050), p6.ins);
    gesture6.touchstart(ev([t(100, 300)], null, 1100), p6.ins); // dz 待命
    gesture6.touchmove(ev([t(100, 300), t(160, 300)], null, 1116), p6.ins); // 加指起手（d0=60）
    gesture6.touchmove(ev([t(100, 300), t(220, 300)], null, 1132), p6.ins); // 张开 → ×2
    cv = (p6.comps[".map-canvas"].styles.transform || "").match(/scale\(([\d.]+)\)/);
    const sP = parseFloat(cv && cv[1]);
    ok("U 加指转捏合", cv && near(sP, ds.initS * 2, 1e-6), cv && cv[1]);
    const txP = parseFloat((p6.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px/)[1]);
    gesture6.touchend(ev([t(220, 300)], [t(100, 300)], 1148), p6.ins);      // 抬一指转拖动
    gesture6.touchmove(ev([t(260, 340)], null, 1164), p6.ins);              // 单指 move
    cv = (p6.comps[".map-canvas"].styles.transform || "").match(/translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\) scale\(([\d.]+)\)/);
    ok("U 捏合交接后单指走拖动", cv && near(parseFloat(cv[1]), txP + 40, 1e-6) && near(parseFloat(cv[3]), sP, 1e-6), cv && cv.join(" "));
  }
}

// ---------- 5) 资产像素校验 ----------
function decodePNG(p) {
  const b = fs.readFileSync(p);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error("not png");
  let o = 8, w = 0, h = 0, ct = -1; const id = [];
  while (o < b.length) {
    const L = b.readUInt32BE(o), T = b.toString("ascii", o + 4, o + 8), d = b.subarray(o + 8, o + 8 + L);
    if (T === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (T === "IDAT") id.push(d); else if (T === "IEND") break;
    o += 12 + L;
  }
  const ch = ct === 6 ? 4 : ct === 2 ? 3 : -1;
  const raw = zlib.inflateSync(Buffer.concat(id));
  const st = w * ch;
  const out = Buffer.alloc(h * st);
  let pos = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[pos++]; const line = raw.subarray(pos, pos + st); pos += st; const row = y * st;
    for (let x = 0; x < st; x++) {
      const a = x >= ch ? out[row + x - ch] : 0, bb = y > 0 ? out[row - st + x] : 0, c = x >= ch && y > 0 ? out[row - st + x - ch] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += bb; else if (f === 3) v += (a + bb) >> 1;
      else if (f === 4) { const pp = a + bb - c, pa = Math.abs(pp - a), pb = Math.abs(pp - bb), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? bb : c; }
      out[row + x] = v & 255;
    }
  }
  return { w, h, ch, data: out, ct };
}
{
  const A = path.join(ROOT, "..", "miniprogram", "assets");
  const base = decodePNG(path.join(A, "map-base.png"));
  const routes = decodePNG(path.join(A, "map-routes.png"));
  const detail = decodePNG(path.join(ROOT, "map-detail.png"));
  // 产物新鲜度门：SVG 源比 PNG 产物新 = 忘了重跑 build-map-layers.mjs（改图不重生成是静默失效，像素断言测的是旧图）；
  // map-detail.png 已迁 ci/ 当切片中间产物（不进包），瓦片比它旧 = 忘了重跑 build-map-tiles.mjs
  for (const svg of ["world-map.svg", "routes.svg"]) {
    const svgM = fs.statSync(path.join(A, svg)).mtimeMs;
    for (const png of ["map-base.png", "map-routes.png", "map-detail.png"]) {
      const pngM = fs.statSync(path.join(png === "map-detail.png" ? ROOT : A, png)).mtimeMs;
      ok(`${svg} ≤ ${png}`, svgM <= pngM, svgM > pngM ? "SVG 源已改，需重跑 ci/build-map-layers.mjs" : "");
    }
  }
  ok("L0 尺寸 3600x1800", base.w === 3600 && base.h === 1800);
  ok("L0 不透明 RGB", base.ct === 2);
  ok("L1 尺寸 3840x1920", routes.w === 3840 && routes.h === 1920);
  ok("L1 透明 RGBA", routes.ct === 6);
  ok("L2 尺寸 2160x1440", detail.w === 2160 && detail.h === 1440);
  ok("L2 不透明 RGB", detail.ct === 2);
  // 瓦片产物：6 片存在、720×720 RGB、不比中间产物旧（切片忘跑=挂旧图静默错位）
  const detailM = fs.statSync(path.join(ROOT, "map-detail.png")).mtimeMs;
  for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) {
    const f = path.join(A, `map-tile-${i}-${j}.png`);
    const t = decodePNG(f);
    ok(`瓦片 ${i}-${j} 720x720 新鲜`, t.w === 720 && t.h === 720 && t.ct === 2
      && fs.statSync(f).mtimeMs >= detailM, `${t.w}x${t.h} ct=${t.ct}`);
  }

  const px = (img, x, y) => { const i = (y * img.w + x) * img.ch; return [img.data[i], img.data[i + 1], img.data[i + 2], img.ch === 4 ? img.data[i + 3] : 255]; };
  const near = (p, hex, tol) => Math.abs(p[0] - hex[0]) <= tol && Math.abs(p[1] - hex[1]) <= tol && Math.abs(p[2] - hex[2]) <= tol;
  const LAND = [0xe9, 0xe0, 0xcc];

  // L1 在陆地位置透明（陆地把底图透出来）；容差 3 严格取纯陆地色
  let n = 0, a0 = 0;
  for (let y = 0; y < base.h; y += 32) for (let x = 0; x < base.w; x += 32) {
    const i = (y * base.w + x) * base.ch;
    if (!near([base.data[i], base.data[i + 1], base.data[i + 2]], LAND, 3)) continue;
    n++;
    const x2 = Math.min(routes.w - 1, Math.round(x / base.w * routes.w));
    const y2 = Math.min(routes.h - 1, Math.round(y / base.h * routes.h));
    if (px(routes, x2, y2)[3] === 0) a0++;
  }
  ok("L1 陆地位置 alpha=0 (≥95%)", n > 500 && a0 / n >= 0.95, `${a0}/${n}`);

  // 经纬网只在 L1（与航线同带淡出），L0 无网格（高倍放大无残线）。
  // 全图色扫描不可行：网格 #e2d9c8 与陆地 #e9e0cc 只差 (7,7,4)，抗锯齿边必然串扰。
  // 改按已知网格坐标扫线：world-map.svg 竖线 x=83.33×i (viewBox 1000)，L1 像素 x=200×i、
  // L0 x=300×i。L1 只需 alpha>100（透明底，航线/圆环色与网格差 ≥20）；L0 容差 6 排除
  // 纯陆地（差 7），残余仅陆地边抗锯齿噪声（实测 <60/列），真网格虚线应有数百/列。
  const GRID_R = [0xe2, 0xd9, 0xc8];
  const colHits = (img, x, tol, needA) => {
    let c = 0;
    for (let y = 0; y < img.h; y++) {
      const p = px(img, x, y);
      if (needA && p[3] <= 100) continue;
      if (near(p, GRID_R, tol)) c++;
    }
    return c;
  };
  let g0 = 0, g1 = 0, g1min = Infinity;
  for (let i = 1; i <= 11; i++) {
    const h0 = colHits(base, Math.round(83.3333 * i * (base.w / 1000)), 6, false);
    const h1 = colHits(routes, Math.round(83.3333 * i * (routes.w / 1000)), 8, true);
    g0 += h0; g1 += h1; g1min = Math.min(g1min, h1);
  }
  ok("L0 无经纬网", g0 < 200, `${g0} 命中/11列(应只剩边噪声)`);
  ok("L1 有经纬网", g1 > 1500 && g1min > 50, `${g1} 命中/11列 最少列 ${g1min}`);
}

// 数据校验：articles.js 是 build.js 生成产物（勿手改），改动源头后生成产物若破结构
// 这里拦——visited 坐标坏=标记飞出地图，side 坏=label 换边分支消失，trip 坏=跳转落空
{
  const { createRequire } = await import("node:module");
  const DB = createRequire(import.meta.url)("../miniprogram/data/articles.js");
  const tripIds = new Set((DB.trips || []).map((t) => t.id));
  ok("trips id 唯一", tripIds.size === (DB.trips || []).length, `${tripIds.size}/${(DB.trips || []).length}`);

  let vBad = [];
  for (const v of DB.visited || []) {
    if (!(v.name && v.country)) vBad.push(`${v.name}:name/country`);
    if (!(typeof v.x === "number" && v.x >= 0 && v.x <= 100)) vBad.push(`${v.name}:x=${v.x}`);
    if (!(typeof v.y === "number" && v.y >= 0 && v.y <= 100)) vBad.push(`${v.name}:y=${v.y}`);
    if (v.side !== "left" && v.side !== "right") vBad.push(`${v.name}:side=${v.side}`);
    if (v.trip != null && !tripIds.has(v.trip)) vBad.push(`${v.name}:trip=${v.trip}`);
  }
  ok("visited 结构（坐标/枚举/trip 引用）", (DB.visited || []).length > 0 && vBad.length === 0,
    vBad.length ? vBad.join("; ") : `${DB.visited.length} 点全合法`);

  let jBad = [];
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  for (const j of DB.journeys || []) {
    const tag = `${j.from && j.from.name}→${j.to && j.to.name}`;
    if (!(j.mode && typeof j.mode === "string")) jBad.push(`${tag}:mode`);
    if (!(j.date && dateRe.test(j.date))) jBad.push(`${tag}:date=${j.date}`);
    for (const end of ["from", "to"]) {
      const p = j[end];
      if (!(p && p.name != null)) { jBad.push(`${tag}:${end}.name`); continue; }
      if (!(typeof p.lat === "number" && Math.abs(p.lat) <= 90)) jBad.push(`${tag}:${end}.lat=${p.lat}`);
      if (!(typeof p.lng === "number" && Math.abs(p.lng) <= 180)) jBad.push(`${tag}:${end}.lng=${p.lng}`);
    }
  }
  ok("journeys 结构（mode/date/端点坐标）", (DB.journeys || []).length > 0 && jBad.length === 0,
    jBad.length ? jBad.slice(0, 4).join("; ") : `${DB.journeys.length} 段全合法`);

  // trip 页链路：trip.js onLoad 用 String(options.id) 查 DB.articles——trips.id 键不落
  // articles 则跳转后静默 reLaunch 回首页（无报错无提示）；反向孤立 articles 键=永远
  // 不可达的内容。trips.js 与 articles.js 都是 build.js 生成产物
  const art = DB.articles || {};
  let aBad = [];
  for (const t of DB.trips || []) {
    if (!art[String(t.id)]) aBad.push(`trips.id=${t.id} 无 articles 键`);
    if (!(t.title && t.date && t.location && t.cover)) aBad.push(`trips.id=${t.id}:head 字段缺`);
    if (!Array.isArray(t.spots) || !t.spots.length) aBad.push(`trips.id=${t.id}:spots`);
  }
  for (const k of Object.keys(art)) {
    if (!tripIds.has(Number(k))) aBad.push(`articles[${k}] 无对应 trips.id`);
  }
  ok("trip 链路 trips.id↔articles 键对齐（双向）", aBad.length === 0,
    aBad.length ? aBad.slice(0, 3).join("; ") : `${(DB.trips || []).length} 篇全对齐`);

  // blocks 结构：t 枚举必须闭合在 trip.wxml 分支集（h1/p/img/video/li）内——枚举外的
  // 类型 rich-text/wx:if 全落空，内容静默消失无报错；各类型必需字段与 wxml 引用同步
  // 维护（改 trip.wxml 分支或 build.js 产出类型时两边一起改）。p.x 走 rich-text nodes，
  // 合法输入=非空 string（HTML/纯文本）或非空 array（节点数组），实测 build.js 产纯文本
  const BLOCK_TYPES = { h1: ["x"], img: ["src", "alt"], video: ["src", "poster"], li: ["x"] };
  let bBad = [], bCount = 0;
  for (const [id, art2] of Object.entries(art)) {
    for (let i = 0; i < (art2.blocks || []).length; i++) {
      const b = art2.blocks[i];
      bCount++;
      if (b.t === "p") {
        const okP = (typeof b.x === "string" && b.x.length > 0) || (Array.isArray(b.x) && b.x.length > 0);
        if (!okP) bBad.push(`[${id}]#${i}:t=p x 空`);
        continue;
      }
      const need = BLOCK_TYPES[b.t];
      if (!need) { bBad.push(`[${id}]#${i}:未知类型 t=${b.t}`); continue; }
      for (const f of need) {
        if (b[f] == null || b[f] === "") bBad.push(`[${id}]#${i}:t=${b.t} 缺 ${f}`);
      }
    }
  }
  ok("blocks 类型枚举闭合+必需字段", bCount > 0 && bBad.length === 0,
    bBad.length ? bBad.slice(0, 3).join("; ") : `${bCount} 块全合法`);
}

// 分享入口声明守卫（回流路径）：onShareAppMessage/onShareTimeline 是纯声明式 API，
// automator 桥无法实测（callMethod 对页面失效先例）——源文本断言防回归删除。index
// 无声明=转发卡退化为默认截图+小程序名无品牌语境；trip 朋友圈卡 query 缺 id 时点开
// 冷启动落地 onLoad 兜底 "1" 错游记，故 _tripId 存取与 query 拼接必须成对存在
{
  const idxSrc = fs.readFileSync(path.join(PAGE, "index.js"), "utf8");
  const tripSrc = fs.readFileSync(path.join(PAGE, "..", "trip", "trip.js"), "utf8");
  ok("index 分享声明 onShareAppMessage/onShareTimeline",
    idxSrc.includes("onShareAppMessage") && idxSrc.includes("onShareTimeline"));
  ok("trip 分享声明 onShareAppMessage/onShareTimeline",
    tripSrc.includes("onShareAppMessage") && tripSrc.includes("onShareTimeline"));
  ok("trip 朋友圈卡 _tripId 存取与 query 拼接成对",
    tripSrc.includes('this._tripId = String(options.id') &&
    /query:\s*"id="\s*\+\s*this\._tripId/.test(tripSrc));
}

// 瓦片金字塔预研基座：visibleTiles/tileGrid 纯函数断言（尚无运行时渲染，先钉数学）。
// 核心收益=深放大挂载清单有界（全图位图方案在此退化为 O(全图)）
{
  const g = logic.tileGrid(3600, 1800, 600);
  ok("tileGrid 6x3", g.cols === 6 && g.rows === 3, `${g.cols}x${g.rows}`);
  const g2 = logic.tileGrid(3599.999, 599.999, 600);
  ok("tileGrid 尾差容忍", g2.cols === 6 && g2.rows === 1, `${g2.cols}x${g2.rows}`);
  // 初始视野：瓦片非空、去重、全部钳在网格界内
  const AW = 390, AH = 844;
  const iv = logic.initialView([], 3600, 1800, AW, AH);
  const t0 = logic.visibleTiles(iv.tx, iv.ty, iv.s0, AW, AH, 3600, 1800, 600, logic.TILE_PAD);
  const uniq = new Set(t0.map((t) => t.i + "," + t.j));
  const inb = t0.every((t) => t.i >= 0 && t.i < 6 && t.j >= 0 && t.j < 3);
  ok("初始视野瓦片界内且去重", t0.length > 0 && uniq.size === t0.length && inb,
    `${t0.length} 块 uniq=${uniq.size}`);
  // 视口完全出图 → 空（挂载清单归零路径）
  const out = logic.visibleTiles(-4000, 0, 1, AW, AH, 3600, 1800, 600, 0);
  ok("视口出图返空", Array.isArray(out) && out.length === 0, `${out.length}`);
  // pad 预取单调：pad=0 集合 ⊆ pad=1 集合
  const p0 = logic.visibleTiles(iv.tx, iv.ty, iv.s0, AW, AH, 3600, 1800, 600, 0);
  const p1set = new Set(t0.map((t) => t.i + "," + t.j));
  ok("pad 预取单调", p0.every((t) => p1set.has(t.i + "," + t.j)),
    `${p0.length} ⊆ ${t0.length}`);
  // 深放大挂载上界：s=4 时视口只落 (areaW/(s*tile)+2pad)×(...) 瓦片——
  // 防清单爆炸断言（上限=行列各 +2，实际通常更小）
  const t4 = logic.visibleTiles(iv.tx, iv.ty, 4, AW, AH, 3600, 1800, 600, logic.TILE_PAD);
  const cap = (Math.ceil(AW / (4 * 600)) + 2) * (Math.ceil(AH / (4 * 600)) + 2);
  ok("深放大清单有界", t4.length > 0 && t4.length <= cap, `${t4.length} ≤ ${cap}`);
  // tilesEqual：k 键序列去重（onMapSettle→setData 跳过判定）；同引用恒等、
  // null 非同引用走长度守卫、同 k 异序不算同清单
  ok("tilesEqual 判定", logic.tilesEqual([{ k: "1:0" }, { k: "2:1" }], [{ k: "1:0" }, { k: "2:1" }])
    && !logic.tilesEqual([{ k: "1:0" }], [{ k: "0:1" }])
    && !logic.tilesEqual([{ k: "1:0" }], [{ k: "1:0" }, { k: "2:1" }])
    && logic.tilesEqual(null, null)
    && !logic.tilesEqual([{ k: "1:0" }], null), "k 序列浅比较");
  // regionTiles 确定性：视口压足迹区（tx=-2800→x0=700 入区）两次同参调用 tilesEqual
  const rt1 = logic.regionTiles(-2800, 0, 4, AW, AH, 936, 468);
  ok("regionTiles 确定性+非空", rt1.length > 0
    && logic.tilesEqual(rt1, logic.regionTiles(-2800, 0, 4, AW, AH, 936, 468)),
    rt1.length + " 片");
}

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
