// 地图纯逻辑模块（逻辑与渲染分离的唯一真源）
// - 页面逻辑层 index.js 直接 require 本文件
// - mapGesture.wxs require 的是 ci/sync-map-logic.mjs 把本文件原样复制出的
//   map-logic.wxs（WXS 只能 require .wxs，不能 require .js）
// - ci/test-map.mjs 做纯函数单测 + WXS 沙盒手势模拟，全程不依赖微信开发者工具
// 铁律：本文件必须保持 WXS 兼容的 ES5 子集（只用 var/function/Math 数学，
//       禁模板串/箭头/let/const/解构/简写对象属性），改完必须跑：
//       node ci/sync-map-logic.mjs && node ci/test-map.mjs
// 手感调参只动 FADES（缩放分带）/ FLING（惯性）/ ANIM（收敛动画）/ TAP2（双指轻点）/
// RUBBER_C（橡皮筋刚度）常数
// （口径：maplibre zoom 分带惯例，Leaflet Map.Drag 闭式惯性滑行（DragHandler._onDragEnd
//  + PosAnimation 五次幂 ease-out），WebKit UIScrollView 指数橡皮筋；
//  双击缩放/松手回弹 JS 帧驱动 + cubic-bezier(0,0,0.25,1)（Leaflet zoom-anim 曲线，
//  maplibre clickZoom 300ms）——transition 彻底退场，中断即从当前渲染值继续；
//  双指轻点缩小 TapZoomOut（TapRecognizer MAX_TOUCH_TIME 500ms/MAX_DIST 30px）；
//  双击按住拖动缩放 TapDragZoomHandler（dy/128 增量→zoom，向下拖=放大，只消费 y 不平移））

var FADES = {
  routesOut: [2.3, 2.8], // 航线+经纬网层（概览元素）：s 2.3→2.8 线性淡出
  detailIn: [2.5, 3.0]   // 细节区域层（放大锐化）：s 2.5→3.0 线性淡入，与上带 2.5-2.8 交叉淡化
};
var SCALE_MIN = 1;
var SCALE_MAX = 4;
var RUBBER_C = 0.55; // WebKit iOS 橡皮筋刚度系数（UIScrollView 同款）
var MARKER_EM = 14;  // 标记 em 基准：font-size = 14/s px，标记屏幕尺寸恒定
var DOUBLE_SLOP = 40; // 双击两击最大间距 px（Flutter GestureDetector doubleTapSlop 惯例，平方比较）
var TAP_MOVE = 8;     // tap slop：单指触摸累计位移门槛 px——双击判定与标记点按共用（拖动后不算 tap）
// 双指轻点缩小（maplibre TapZoomOut 同款：两指同点、短暂停留、同时抬起 → 缩小 1 级）
var TAP2 = {
  winMs: 500,  // 最长触摸时长（TapRecognizer MAX_TOUCH_TIME，超窗不算轻点）
  maxDist: 30  // 最大位移 px（TapRecognizer MAX_DIST；这里用捏合中心+指距累计近似按指判定）
};
// 双击按住拖动缩放（maplibre TapDragZoomHandler：tap 窗内第二击按住拖动连续缩放）——
// 每帧增量 dy 映射 zoomDelta=dy/pxPerZoom（拖 128px=1 档 zoom=scale 2 倍，zoomRate=1），
// 屏幕坐标 y 向下为正、zoom 增即放大（mercator_camera_motions 直接 view.zoom+zoomDelta）
// → 向下拖=放大；只消费 y 不平移（handler 返回值仅 zoomDelta，around 缺省 centerPoint
// → handler_manager._resolveAround，绕视口中心缩放，微信图集同款）
var TAPDRAG = {
  pxPerZoom: 128
};
// 瓦片金字塔（预研基座，尚未接入运行时渲染）：三层整图 LOD（L0/L1/L2）的深放大
// 极限与内存占用都卡在「全图一张位图」——真优化是按视口切片按需挂载（78ba201 注）。
// 瓦片边长=地图平面单位（L0 3600×1800 / 600 → 6×3 网格；生成脚本按层源分辨率等比
// 切片）。TILE_PAD 张预取缓冲（Leaflet GridLayer keepBuffer 惯例）
var TILE = 600;
var TILE_PAD = 1;
// L2 细节层瓦片网格（真实接入参数，动态坐标系）：区域占画布比例与 wxss .detail-clip
// 百分比同源（left 70% top 34% w 18% h 24%），cols/rows=切片网格（map-detail.png
// 2160×1440 按 3×2 等切，每片源 720×720）。收益口径（2026-11-26 调研 Leaflet
// GridLayer 后实算）：足迹区在 s=4 视口下横向仅 ~97.5 单位 < 区域宽——区域内必全挂
// 6 片，瓦片化无分辨率收益；真收益=prune 语义的按需卸载：足迹区外深放大时整张
// 2160×1440 常驻解码（~12.4MB RGBA）被卸成 0 片。keepBuffer「延迟卸载防闪烁」由
// wx:key 稳定 + setData DOM 复用等价提供（key 保留的 image 不重载不闪）
var L2TILE = { fx: 0.7, fy: 0.34, fw: 0.18, fh: 0.24, cols: 3, rows: 2 };
// 松手惯性（Leaflet Map.Drag 闭式模型）：松手用尾采样速度一次规划总位移+时长，
// 帧驱动 ease-out 滑行到位（PosAnimation 同款曲线）；撞界即停无回弹
var FLING = {
  ease: 0.2,    // 惯性 easeLinearity（Leaflet 默认）：速度×ease 缩放 + 缓动指数 1/max(ease,0.2)=5
  decel: 3400,  // inertiaDeceleration px/s²（Leaflet 默认）
  maxV: 1400,   // inertiaMaxSpeed px/s，对 ease 后速度封顶（Leaflet 默认）
  winMs: 50,    // 测速采样窗（Leaflet _prunePositions：窗外样本丢弃 → 不滑）
  startV: 0.13, // 起滑门槛 px/ms（≈Leaflet offset.round() 自然截断 u≥130px/s）
  dt: 16        // 惯性帧间隔 ms（WXS setInterval）
};
// 收敛动画（双击缩放/松手回弹）帧驱动常数：时长取 maplibre clickZoom easeTo duration=300ms，
// 曲线 cubic-bezier(0,0,0.25,1)（leaflet.css zoom-anim 同款）；JS 帧驱动替代 CSS transition——
// 再抓屏 touchstart 清定时器即从当前渲染值继续（Leaflet PosAnimation.stop 同款无缝中断）
var ANIM = {
  dur: 300,  // 动画时长 ms
  dt: 16,    // 帧间隔 ms（WXS setInterval）
  ex: 0.25,  // 曲线第二控制点 (ex, ey)——(0.25,1) 即 Leaflet zoom-anim 曲线
  ey: 1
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

// 松手速度：最近两个触摸采样 {t,x,y} 的位移/时间（间隔≤0 或超 50ms 采样窗视为无效零速——
// Leaflet _prunePositions 惯例：窗外样本不可靠，宁可不滑）
function velocityFrom(s0, s1) {
  var dt = s1 && s0 ? s1.t - s0.t : 0;
  if (dt <= 0 || dt > FLING.winMs) return { vx: 0, vy: 0 };
  return { vx: (s1.x - s0.x) / dt, vy: (s1.y - s0.y) / dt };
}

// 起滑门槛（与方向无关，任一轴超速即滑）
function flingStart(v) {
  return Math.abs(v.vx) >= FLING.startV || Math.abs(v.vy) >= FLING.startV;
}

// Leaflet Map.Drag _onDragEnd 闭式规划（v=尾采样速度 px/ms）：
// 速度(px/s)×easeLinearity 得减速向量（speedVector = direction/duration × ease 同式）→
// 时长(秒) = |v|/(decel×ease)，总位移 = 减速向量×时长/2（匀减速积分，与惯性 offset 同式）；
// ease 后速度对 inertiaMaxSpeed 封顶（Leaflet 同款按比例缩向量），零速返回 null 不滑
function flingPlan(vx, vy) {
  var sx = vx * 1000 * FLING.ease;
  var sy = vy * 1000 * FLING.ease;
  var speed = Math.sqrt(sx * sx + sy * sy);
  if (speed > FLING.maxV) {
    sx = sx * FLING.maxV / speed;
    sy = sy * FLING.maxV / speed;
    speed = FLING.maxV;
  }
  if (speed <= 0) return null;
  var dur = speed / (FLING.decel * FLING.ease);
  return { dx: sx * dur / 2, dy: sy * dur / 2, dur: dur * 1000 };
}

// PosAnimation 缓动：1-(1-t)^(1/max(easeLinearity,0.2))——ease=0.2 即五次幂 ease-out
function flingEase(t) {
  return 1 - Math.pow(1 - t, 1 / Math.max(FLING.ease, 0.2));
}

// 三次贝塞尔分量：控制点 (0,0)(a,b)(1,1)，t∈[0,1] → 坐标
function bez(t, a, b) {
  var u = 1 - t;
  return 3 * t * u * u * a + 3 * t * t * u * b + t * t * t;
}

// 收敛动画缓动：cubic-bezier(0,0,0.25,1)（leaflet.css zoom-anim 同款）。
// 用 Newton-Raphson 对 progress 反解曲线参数 t（x 分量单调），再取 y——
// maplibre unitBezierFactory/WebKit UnitBezier 同式，p≤0→0、p≥1→1
function animEase(p) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  var t = p, i, d, dv;
  for (i = 0; i < 8; i++) {
    d = bez(t, 0, ANIM.ex) - p;
    if (d < 0.000001 && d > -0.000001) break;
    dv = 6 * t * (1 - t) * ANIM.ex + 3 * t * t; // x 分量导数（x1=0：3(1-t)²·0 + 6t(1-t)ex + 3t²）
    if (dv < 0.000001) break;
    t -= d / dv;
    if (t > 1) t = 1; if (t < 0) t = 0;
  }
  return bez(t, 0, ANIM.ey);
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

// 双击按住拖动缩放的每帧 scale 因子（maplibre TapDragZoomHandler 增量式）：
// dy>0 向下拖 → zoomDelta>0 → 放大；1 档 zoom=scale 2 倍（2^zoom 的 mercator 语义）
function tapDragFactor(dy) {
  return Math.pow(2, dy / TAPDRAG.pxPerZoom);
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

// 瓦片网格规格：行列数（尾差 0.001 容忍浮点整除）
function tileGrid(mapW, mapH, tile) {
  return { cols: Math.ceil((mapW - 0.001) / tile), rows: Math.ceil((mapH - 0.001) / tile) };
}

// 当前视口覆盖的瓦片行列（Leaflet GridLayer 同款数学，预研基座——手势 END 后逻辑层
// 调用一次 setData 更新挂载清单，不进 WXS 每帧路径）：视口在地图坐标的
// [x0,x1]×[y0,y1]（画布变换逆推 screenX = p*s + tx → p = (x - tx)/s），瓦片 i 覆盖
// [i*tile,(i+1)*tile)，行列号 floor 区间 ±pad 预取，钳到网格界内；视口完全出图返 []
function visibleTiles(tx, ty, s, areaW, areaH, mapW, mapH, tile, pad) {
  var g = tileGrid(mapW, mapH, tile);
  var x0 = -tx / s, x1 = (areaW - tx) / s;
  var y0 = -ty / s, y1 = (areaH - ty) / s;
  var i0 = Math.floor(x0 / tile) - pad, i1 = Math.floor((x1 - 0.001) / tile) + pad;
  var j0 = Math.floor(y0 / tile) - pad, j1 = Math.floor((y1 - 0.001) / tile) + pad;
  i0 = Math.max(0, i0); j0 = Math.max(0, j0);
  i1 = Math.min(g.cols - 1, i1); j1 = Math.min(g.rows - 1, j1);
  var tiles = [], i, j;
  for (j = j0; j <= j1; j++) {
    for (i = i0; i <= i1; i++) tiles.push({ i: i, j: j });
  }
  return tiles;
}

// L2 细节层区域瓦片清单（真实接入版）：视口地图矩形 [x0,x1]×[y0,y1]（画布变换
// 逆推，同 visibleTiles）与 L2 区域矩形求交，空交返 []（足迹区外深放大=0 片挂载）；
// 非空交在区域网格内 floor 行列 ±pad 预取、钳到 [0,cols-1]/[0,rows-1]（Leaflet
// _pxBoundsToTileRange+keepBuffer 边界同构）。tile 尺寸按画布动态（fw·mapW/cols），
// k=i:j 作 wx:key（稳定 key=setData DOM 复用=keepBuffer 等价，见 L2TILE 注）
function regionTiles(tx, ty, s, areaW, areaH, mapW, mapH) {
  // LOD 带联动：s 低于淡入带下沿（detailIn[0]-0.25 预挂缓冲）不挂——初始视野与
  // 区域有窄条交叠，无此判定 s=1 也全挂 6 片（带外白挂 ~12.4MB 解码）
  if (s < FADES.detailIn[0] - 0.25) return [];
  var x0 = -tx / s, x1 = (areaW - tx) / s;
  var y0 = -ty / s, y1 = (areaH - ty) / s;
  var rx0 = L2TILE.fx * mapW, rx1 = (L2TILE.fx + L2TILE.fw) * mapW;
  var ry0 = L2TILE.fy * mapH, ry1 = (L2TILE.fy + L2TILE.fh) * mapH;
  if (x1 <= rx0 || x0 >= rx1 || y1 <= ry0 || y0 >= ry1) return [];
  var tw = (L2TILE.fw * mapW) / L2TILE.cols;
  var th = (L2TILE.fh * mapH) / L2TILE.rows;
  var i0 = Math.floor((Math.max(x0, rx0) - rx0) / tw) - TILE_PAD;
  var i1 = Math.floor((Math.min(x1, rx1) - rx0 - 0.001) / tw) + TILE_PAD;
  var j0 = Math.floor((Math.max(y0, ry0) - ry0) / th) - TILE_PAD;
  var j1 = Math.floor((Math.min(y1, ry1) - ry0 - 0.001) / th) + TILE_PAD;
  i0 = Math.max(0, i0); j0 = Math.max(0, j0);
  i1 = Math.min(L2TILE.cols - 1, i1); j1 = Math.min(L2TILE.rows - 1, j1);
  var tiles = [], i, j;
  for (j = j0; j <= j1; j++) {
    for (i = i0; i <= i1; i++) tiles.push({ i: i, j: j, k: i + ':' + j });
  }
  return tiles;
}

// 瓦片清单去重（onMapSettle→setData 前判定）：k 键序列浅比较——清单不变就不 setData，
// 已挂 image 不重载不闪（wx:key 稳定 + 跳过 setData = keepBuffer「延迟卸载防闪烁」等价）
function tilesEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  var i;
  for (i = 0; i < a.length; i++) {
    if (a[i].k !== b[i].k) return false;
  }
  return true;
}

module.exports = {
  FADES: FADES,
  SCALE_MIN: SCALE_MIN,
  SCALE_MAX: SCALE_MAX,
  RUBBER_C: RUBBER_C,
  MARKER_EM: MARKER_EM,
  DOUBLE_SLOP: DOUBLE_SLOP,
  TAP_MOVE: TAP_MOVE,
  TAP2: TAP2,
  TAPDRAG: TAPDRAG,
  TILE: TILE,
  TILE_PAD: TILE_PAD,
  L2TILE: L2TILE,
  tileGrid: tileGrid,
  visibleTiles: visibleTiles,
  regionTiles: regionTiles,
  tilesEqual: tilesEqual,
  FLING: FLING,
  ANIM: ANIM,
  velocityFrom: velocityFrom,
  flingStart: flingStart,
  flingPlan: flingPlan,
  flingEase: flingEase,
  animEase: animEase,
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
  tapDragFactor: tapDragFactor,
  markerFont: markerFont,
  initialView: initialView
};
