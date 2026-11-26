// 地图纯逻辑模块（逻辑与渲染分离的唯一真源）
// - 页面逻辑层 index.js 直接 require 本文件
// - mapGesture.wxs require 的是 ci/sync-map-logic.mjs 把本文件原样复制出的
//   map-logic.wxs（WXS 只能 require .wxs，不能 require .js）
// - ci/test-map.mjs 做纯函数单测 + WXS 沙盒手势模拟，全程不依赖微信开发者工具
// 铁律：本文件必须保持 WXS 兼容的 ES5 子集（只用 var/function/Math 数学，
//       禁模板串/箭头/let/const/解构/简写对象属性），改完必须跑：
//       node ci/sync-map-logic.mjs && node ci/test-map.mjs
// 手感调参只动 FADES（缩放分带）/ FLING（惯性）/ RUBBER_C（橡皮筋刚度）常数
// （口径：maplibre zoom 分带与 inertia 惯例，Leaflet Map.Drag 衰减滑行，
//  WebKit UIScrollView 指数橡皮筋；交叉淡化带重叠）

var FADES = {
  routesOut: [2.3, 2.8], // 航线+经纬网层（概览元素）：s 2.3→2.8 线性淡出
  detailIn: [2.5, 3.0]   // 细节区域层（放大锐化）：s 2.5→3.0 线性淡入，与上带 2.5-2.8 交叉淡化
};
var SCALE_MIN = 1;
var SCALE_MAX = 4;
var RUBBER_C = 0.55; // WebKit iOS 橡皮筋刚度系数（UIScrollView 同款）
var MARKER_EM = 14;  // 标记 em 基准：font-size = 14/s px，标记屏幕尺寸恒定
var DOUBLE_SLOP = 40; // 双击两击最大间距 px（Flutter GestureDetector doubleTapSlop 惯例，平方比较）
// 松手惯性（Leaflet Map.Drag / maplibre inertia 惯例：速度衰减滑行、撞界即停无回弹）
var FLING = {
  decay: 0.95,  // 每 dt 帧速度保留比
  minV: 0.02,   // 低于此速度(px/ms)惯性终止
  dt: 16,       // 惯性帧间隔 ms（WXS setInterval）
  startV: 0.15  // 松手速度超过此值(px/ms)才起惯性（轻放/慢拖不滑）
};

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

// 线性分带（maplibre zoom 插值惯例）：s<=a → 0，s>=b → 1，中间线性
function band(s, a, b) { var f = (s - a) / (b - a); return f < 0 ? 0 : (f > 1 ? 1 : f); }

function routesOpacity(s) { return 1 - band(s, FADES.routesOut[0], FADES.routesOut[1]); }

function detailOpacity(s) { return band(s, FADES.detailIn[0], FADES.detailIn[1]); }

// 当前 scale 下的合法位移范围；内容短于视口时固定居中
// 居中语义：ty = (areaH - mapH*s)/2 = -maxY/2（内容下移居中，非上移）
function bounds(s, d) {
  var maxX = d.mapW * s - d.areaW;
  var maxY = d.mapH * s - d.areaH;
  return {
    x: maxX > 0 ? [-maxX, 0] : [-maxX / 2, -maxX / 2],
    y: maxY > 0 ? [-maxY, 0] : [-maxY / 2, -maxY / 2]
  };
}

// WebKit iOS 橡皮筋（UIScrollView 同款）：越界 x 的显示偏移 = (1 - 1/(x*c/d + 1)) * d。
// 拖得越远单位增益越小、指数收敛上限 d（线性阻尼会拖 2000px 显示 600px，太夸张）；
// x=0 时连续为 0。d 取视口尺寸（位移轴）/缩放区间宽度（scale 轴）。
function rubberOffset(x, dim) {
  return (1 - 1 / ((x * RUBBER_C / dim) + 1)) * dim;
}

// 越界橡皮筋显示值：界内恒等，界外走 WebKit 指数阻尼（raw 不衰减，松手回 clamp）
function rubberClamp(v, min, max, dim) {
  if (v > max) return max + rubberOffset(v - max, dim);
  if (v < min) return min - rubberOffset(min - v, dim);
  return v;
}

// 松手速度：最近两个触摸采样 {t,x,y} 的位移/时间（采样间隔≤0 视为无效零速）
function velocityFrom(s0, s1) {
  var dt = s1 && s0 ? s1.t - s0.t : 0;
  if (dt <= 0) return { vx: 0, vy: 0 };
  return { vx: (s1.x - s0.x) / dt, vy: (s1.y - s0.y) / dt };
}

// 起滑门槛（与方向无关，任一轴超速即滑）
function flingStart(v) {
  return Math.abs(v.vx) >= FLING.startV || Math.abs(v.vy) >= FLING.startV;
}

// 惯性速度衰减：每帧乘 decay，低于 minV 归零（终止条件）
function flingNext(v) {
  var nv = v * FLING.decay;
  return nv > FLING.minV || nv < -FLING.minV ? nv : 0;
}

// 锚点缩放：保持锚点(ax,ay)下的地图点不动（双击点锚用增量式）
// 推导：(ax - tx')/(s*k) = (ax - tx)/s  →  tx' = ax - (ax - tx)*k
function anchorZoom(tx, ty, k, ax, ay) {
  return { tx: ax - (ax - tx) * k, ty: ay - (ay - ty) * k };
}

// 捏合严格跟手：起手捏合中心下的地图点 (mx,my) 锁定在当前捏合中心 (cx,cy) 下
// （v4 增量式「锚新中心 + 中心位移」在缩放与中心同动时含 (k-1)×位移 二阶漂移项；
//   绝对式锁定无漂移：mx 恒满足 mx*s + tx = cx）
function pinchAnchor(mx, my, cx, cy, s) {
  return { tx: cx - mx * s, ty: cy - my * s };
}

// 双击目标 scale：相对初始视野 s0 的 2 倍往返（已放大过 1.6*s0 则回 s0），封顶 maxS
function dblTapTarget(s, s0, maxS) {
  return s > s0 * 1.6 ? s0 : Math.min(s0 * 2, maxS);
}

// 标记 em 反缩放字号（千分位取整防每帧抖动）
function markerFont(s) {
  return Math.round(MARKER_EM * 1000 / s) / 1000 + 'px';
}

// 初始视图：cover 缩放铺满 + 对准足迹中心（无足迹退回欧亚大陆腹地）
function initialView(visited, mapW, mapH, areaW, areaH) {
  var fx = 0.5, fy = 0.35;
  var n = visited.length;
  if (n > 0) {
    var sx = 0, sy = 0, i;
    for (i = 0; i < n; i++) { sx += visited[i].x; sy += visited[i].y; }
    fx = sx / n / 100;
    fy = sy / n / 100;
  }
  var s0 = Math.max(areaW / mapW, areaH / mapH);
  var b = bounds(s0, { mapW: mapW, mapH: mapH, areaW: areaW, areaH: areaH });
  var tx = clamp(-(fx * mapW * s0 - areaW / 2), b.x[0], b.x[1]);
  var ty = clamp(-(fy * mapH * s0 - areaH / 2), b.y[0], b.y[1]);
  return { s0: s0, tx: tx, ty: ty };
}

module.exports = {
  FADES: FADES,
  SCALE_MIN: SCALE_MIN,
  SCALE_MAX: SCALE_MAX,
  RUBBER_C: RUBBER_C,
  MARKER_EM: MARKER_EM,
  DOUBLE_SLOP: DOUBLE_SLOP,
  FLING: FLING,
  velocityFrom: velocityFrom,
  flingStart: flingStart,
  flingNext: flingNext,
  clamp: clamp,
  band: band,
  routesOpacity: routesOpacity,
  detailOpacity: detailOpacity,
  bounds: bounds,
  rubberOffset: rubberOffset,
  rubberClamp: rubberClamp,
  anchorZoom: anchorZoom,
  pinchAnchor: pinchAnchor,
  dblTapTarget: dblTapTarget,
  markerFont: markerFont,
  initialView: initialView
};
