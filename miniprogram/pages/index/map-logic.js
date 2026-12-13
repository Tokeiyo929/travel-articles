// 地图纯逻辑模块（逻辑与渲染分离的唯一真源）
// - 页面逻辑层 index.js / map-gesture.js（Canvas 手势状态机）/ map-draw.js（Canvas
//   绘制）直接 require 本文件
// - ci/test-map.mjs 做纯函数单测 + JS 沙盒手势模拟，全程不依赖微信开发者工具
// 手感调参只动 FADES（缩放分带）/ FLING（惯性）/ ANIM（收敛动画）/ TAP2（双指轻点）/
// RUBBER_C（橡皮筋刚度）常数
// （口径：maplibre zoom 分带惯例，Leaflet Map.Drag 闭式惯性滑行（DragHandler._onDragEnd
//  + PosAnimation 五次幂 ease-out），WebKit UIScrollView 指数橡皮筋；
//  双击缩放/松手回弹 JS 帧驱动 + cubic-bezier(0,0,0.25,1)（Leaflet zoom-anim 曲线，
//  maplibre clickZoom 300ms）——transition 彻底退场，中断即从当前渲染值继续；
//  双指轻点缩小 TapZoomOut（TapRecognizer MAX_TOUCH_TIME 500ms/MAX_DIST 30px）；
//  双击按住拖动缩放 TapDragZoomHandler（dy/128 增量→zoom，向下拖=放大，只消费 y 不平移））

var FADES = {
  routesOut: [2.3, 2.8] // 航线+经纬网（概览元素）：s 2.3→2.8 线性淡出
};
// 地形瓦片金字塔（2026-12 用户反馈「就用地形图，不同比例用不同进度的地形图」）：
// 地形即唯一底图（矢量陆地退役），按缩放换档换分辨率不隐身——Leaflet/maplibre
// xyz 瓦片金字塔同款成熟方案，纯 PIL 预切（一次性脚本在仓库外，管线记录于提交
// 信息）。带状等距圆柱档位：z 档世界 256·2^z px 覆盖 360°，行数 tileRows(z)
// 精确均分 83N~60S 带，256×256 瓦片，密度 256·2^z/360 px/°（经向，瓶颈轴）
var TILES = {
  min: 2,      // 最底层：4×4 档（世界概览 2.8px/°）
  max: 5,      // 顶层：源 50m 上限 30px/°≈z5.4，z5 22.8px/° 到顶（深放大容许拉伸软化）
  size: 256,   // 瓦片边长 px
  latTop: 83,  // 与 build.js LAT_TOP/LAT_BOTTOM 同一带（只切 83N~60S 行）
  latBottom: -60
};
// 街道档（z≥6）：Esri World_Street_Map 标准 xyz（y 北→南，z6 1024px/360° 起步），
// 密度公式与地形带同式（256·2^z/360 px/°）——tileLevel 循环只把顶格从 TILES.max
// 换成 STREET.zMax，z5→z6 自然衔接。Web Mercator 与本平面等距圆柱纬向不一致，
// 逐瓦 16 横带重投影（loadTile 落定后一次性画进 256×256 离屏，绘制侧零成本）
var STREET = {
  zMin: 6,     // 街道档起点：tileLevel 到 z6 起走外部源
  zMax: 16,    // 顶格：Esri 最大级 19，16 已是街道级（s=48 dpr=3 → 需求 400px/° → z10 内）
  slabs: 16    // 逐瓦重投影横带数（dest 纬向 16 等分，每带按中心纬度取 src 一行）
};
// 地图平面坐标系（唯一真源）：viewBox 1000×500 的等距圆柱平面。build.js 投影/量化、
// map-draw 绘制、手势 bounds 全用这一组——改地图尺寸只动这里（与 index 无关的
// build.js 侧常量漂移由 ci 门禁兜底）
var MAP_W = 1000;
var MAP_H = 500;
var SCALE_MIN = 1;
// SCALE_MAX 4 → 48 → 4096：48 顶格只到城市级（z10 档），用户真机反馈「放大限制
// 太小，放不大到街道范围」——街道级要摸到 z16 档（Esri 街道瓦片最细），密度公式
// 256·2^z/360 ≥ dpr·s·1000/360 下全采样上界 dpr·s ≤ 256·2^z/1000：z16 即 16777。
// 顶格定 4096：dpr=3 时 s·dpr=12288 < 16777，z16 瓦片（46592px/°）恒比屏幕需求
// （34133px/°）密不发糊；视野宽 375/4096≈0.09 平面单位≈0.033°≈3.7km 街道级。
// 新加坡/新山 18km 分离断言沿用（s=48 已在其内）；q10 量化偏移随矢量陆地退役不再
// 触及绘制（标记位非 q10，航线 s≥2.8 淡出）
var SCALE_MAX = 4096;
var RUBBER_C = 0.55; // WebKit iOS 橡皮筋刚度系数（UIScrollView 同款）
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

// 瓦片档位选择（Leaflet _getZoomForOffsetTileLayer 同式）：屏幕需要的密度 = 设备
// 像素/° = dpr·s·(MAP_W/360)（平面 1000 单位=360°，s·dpr px/单位）；取最小 z 使
// 256·2^z/360 ≥ 需求密度，夹到 [min,max]——换档只换分辨率，地图永不隐身。
// 顶格取 STREET.zMax：z≤5 走地形带档，z≥6 走街道档（Esri xyz 密度同式无缝衔接）
function tileLevel(s, dpr) {
  var need = (dpr || 1) * s * MAP_W / 360;
  var z = TILES.min;
  while (z < STREET.zMax && TILES.size * Math.pow(2, z) / 360 < need) z += 1;
  return z;
}

// 瓦片行数（带状网格）：143° 切图带精确均分成 R 行，R·(143/R)=143 无碎行——
// 行高 143/R °，源 50m 裁片按同一网格切（ci 外一次性 make-tiles.py 同式）。
// z2 4×2 / z3 8×4 / z4 16×7 / z5 32×13（纬向 px/°=256R/143 ≥ 经向，经向是瓶颈）
function tileRows(z) {
  return Math.ceil(143 * Math.pow(2, z) / 360);
}

// 当前视野可见瓦片范围：带状网格按平面矩形直接除瓦片平面尺寸（1000/2^z × 500/R）。
// x 全局不夹（横向无限流 wrap：tx 归一后平面 x 落在 [0,MAP_W) 起、可越过 MAP_W 进
// 下一份世界，资产列号由绘制侧 mod n 折回）；y 仍夹进 [0,R-1]（带外行不存在不放
// 请求）。vp=[minX,minY,maxX,maxY] 平面单位（y 向下，y=0 是 83N）；无 vp 传 null=全图
function tileRange(z, vp) {
  var n = Math.pow(2, z);
  var R = tileRows(z);
  if (!vp) return { x0: 0, x1: n - 1, y0: 0, y1: R - 1 };
  return {
    x0: Math.floor(vp[0] * n / MAP_W),
    x1: Math.floor(vp[2] * n / MAP_W),
    y0: Math.min(R - 1, Math.max(0, Math.floor(vp[1] * R / MAP_H))),
    y1: Math.min(R - 1, Math.max(0, Math.floor(vp[3] * R / MAP_H)))
  };
}

// Web Mercator 纬度↔y 归一（y∈[0,1] 上北下南，标准 xyz 瓦片行号 = floor(n·yf)）：
// 街道档逐瓦重投影用——等距圆柱平面纬向线性，Web Mercator 纬向非线性，两条纬线
// 夹的行带两投影里不是同一条（高纬越宽），逐带中心纬度对齐
function mercYF(lat) {
  var r = lat * Math.PI / 180;
  return (1 - Math.log(Math.tan(Math.PI / 4 + r / 2)) / Math.PI) / 2;
}
function mercLat(yf) {
  return (2 * Math.atan(Math.exp(Math.PI * (1 - 2 * yf))) - Math.PI / 2) * 180 / Math.PI;
}
// 街道带界（83N~60S 同地形带，yf 单调随纬度递减）：行窗 [floor(n·yf(83)), ceil(n·yf(-60))-1]
var STREET_Y0 = 0, STREET_Y1 = 0;
function initStreetRows() {
  STREET_Y0 = mercYF(TILES.latTop);
  STREET_Y1 = mercYF(TILES.latBottom);
}
initStreetRows();
// 街道档可见行范围：平面 y → 纬度（lat = latTop − y/MAP_H·143）→ mercator 行号，
// 夹进 83N~60S 行窗（带外行不存在不放请求）。行号随纬度递减递增，vp[1]（北）→ y0
function streetYRange(z, vp) {
  var n = Math.pow(2, z);
  if (!vp) return { y0: Math.floor(n * STREET_Y0), y1: Math.ceil(n * STREET_Y1) - 1 };
  var latTop = TILES.latTop - vp[1] / MAP_H * (TILES.latTop - TILES.latBottom);
  var latBot = TILES.latTop - vp[3] / MAP_H * (TILES.latTop - TILES.latBottom);
  var r0 = Math.floor(n * STREET_Y0), r1 = Math.ceil(n * STREET_Y1) - 1;
  return {
    y0: Math.min(r1, Math.max(r0, Math.floor(n * mercYF(latTop)))),
    y1: Math.min(r1, Math.max(r0, Math.floor(n * mercYF(latBot))))
  };
}

// bbox 相交（Leaflet L.Bounds/maplibre aabb 剔除同式）：两矩形 [minX,minY,maxX,maxY]
// 有公共区域即真，touch 即算（相邻国边线 0.7 平面单位不能裁没）——国家面视锥裁剪用
function bboxOverlap(a, b) {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

// 当前 scale 下的合法位移范围：x 横向无限流（世界每 MAP_W 平面单位一份，wrap 后
// 任何 tx 都合法——两侧夹到 ±Infinity 后 clamp/rubber 对 x 恒等，拖动/惯性永不撞
// x 墙）；y 内容短于视口时固定居中（居中语义：ty = (areaH - mapH*s)/2 = -maxY/2，
// 内容下移居中，非上移）
function bounds(s, d) {
  var maxY = d.mapH * s - d.areaH;
  return {
    x: [-Infinity, Infinity],
    y: maxY > 0 ? [-maxY, 0] : [-maxY / 2, -maxY / 2]
  };
}

// ---- 横向无限流 wrap（Google Maps 无限平铺同思想）----
// 世界平铺周期：s 缩放下世界宽 P=MAP_W·s px，tx 平移一整份画面逐位不变
function wrapPeriod(s) { return MAP_W * s; }
// tx 归一到规范窗 [−P,0)：只动数值不动画面（差整周期）；取模恒非负再减一份，
// 让 0 落在窗内（0 视觉上与 −P 同位）。动画落定/系统中断收口用，手势中不归一
//（中途跳变=画面瞬移；手势内漂移有界不失控）
function normalizeX(tx, P) { return ((tx % P) + P) % P - P; }
// x 的最近副本：把平面/屏幕坐标 x 折到参照点 ref 所在世界的那一份（x+P·round((ref−x)/P)）
// ——缝线两侧的标记/命中/标签都消费「离视线中心最近」的副本，缝上点按不再错边
function nearestCopyX(x, ref, P) { return x + P * Math.round((ref - x) / P); }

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

// 松手速度：采样窗内首尾两样本的位移/时间（Leaflet _onDragEnd 同式：direction=
// lastPos-positions[0]，duration=lastTime-positions[0].time）；不足两样本——静置
// 超窗被剪光或仅单样本——视为零速，宁可不滑
function velocityFrom(samples) {
  if (!samples) return { vx: 0, vy: 0 };
  var n = samples.length;
  if (n < 2) return { vx: 0, vy: 0 };
  var dt = samples[n - 1].t - samples[0].t;
  if (dt <= 0) return { vx: 0, vy: 0 };
  return { vx: (samples[n - 1].x - samples[0].x) / dt, vy: (samples[n - 1].y - samples[0].y) / dt };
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

// 双击目标 scale：阶梯放大（每击 ×2 封顶 maxS，Leaflet zoomIn/maplibre clickZoom
// 连点惯例；SCALE_MAX 4→48 后旧「2 倍往返」只能到 2 倍视野，新加坡/新山依旧叠着）。
// 已到 maxS 再双击回初始视野 s0——顶格时用户多半想出来，一键回概览
function dblTapTarget(s, s0, maxS) {
  return s >= maxS ? s0 : Math.min(s * 2, maxS);
}

// 标签贴边自动换边（Leaflet tooltip 自动换向思想）：默认边放不下且对侧放得下才换，
// 双侧都放不下保持原边（宁裁切不跳变）；dot 本身出视口（sx<0 或 sx>W）不折腾。
// gapX=dot 热区半径+间隙（标签框到 dot 的水平偏移），W=视口宽（null/undefined 视为
// 无限，不换向）
function labelFlip(sx, side, boxW, W, gapX) {
  if (W == null || sx < 0 || sx > W) return side;
  if (side === "left") {
    return (sx - gapX - boxW < 0 && sx + gapX + boxW <= W) ? "right" : "left";
  }
  return (sx + gapX + boxW > W && sx - gapX - boxW >= 0) ? "left" : "right";
}

// 标签避让（maplibre collision_index 贪心占位思想）：rects 为屏幕矩形
// [minX,minY,maxX,maxY]，已按优先级有序（选中/手帖标签先到先得）；逐个与已放置
// 矩形求交，相交即本帧弃画（dot 照画，下次视口/缩放变化再争）。返回等长布尔数组。
// 标记量三十级，O(n²) 线扫够用，不必上网格索引；求交复用 bboxOverlap（touch 即算）
function labelPick(rects) {
  var keep = new Array(rects.length);
  for (var i = 0; i < rects.length; i++) {
    keep[i] = true;
    for (var j = 0; j < i && keep[i]; j++) {
      if (keep[j] && bboxOverlap(rects[i], rects[j])) keep[i] = false;
    }
  }
  return keep;
}

// 双击按住拖动缩放的每帧 scale 因子（maplibre TapDragZoomHandler 增量式）：
// dy>0 向下拖 → zoomDelta>0 → 放大；1 档 zoom=scale 2 倍（2^zoom 的 mercator 语义）
function tapDragFactor(dy) {
  return Math.pow(2, dy / TAPDRAG.pxPerZoom);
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
  MAP_W: MAP_W,
  MAP_H: MAP_H,
  SCALE_MIN: SCALE_MIN,
  SCALE_MAX: SCALE_MAX,
  RUBBER_C: RUBBER_C,
  DOUBLE_SLOP: DOUBLE_SLOP,
  TAP_MOVE: TAP_MOVE,
  TAP2: TAP2,
  TAPDRAG: TAPDRAG,
  FLING: FLING,
  ANIM: ANIM,
  TILES: TILES,
  STREET: STREET,
  velocityFrom: velocityFrom,
  flingStart: flingStart,
  flingPlan: flingPlan,
  flingEase: flingEase,
  animEase: animEase,
  clamp: clamp,
  band: band,
  routesOpacity: routesOpacity,
  tileLevel: tileLevel,
  tileRows: tileRows,
  tileRange: tileRange,
  streetYRange: streetYRange,
  mercYF: mercYF,
  mercLat: mercLat,
  bounds: bounds,
  wrapPeriod: wrapPeriod,
  normalizeX: normalizeX,
  nearestCopyX: nearestCopyX,
  bboxOverlap: bboxOverlap,
  rubberOffset: rubberOffset,
  rubberClamp: rubberClamp,
  anchorZoom: anchorZoom,
  pinchAnchor: pinchAnchor,
  dblTapTarget: dblTapTarget,
  tapDragFactor: tapDragFactor,
  labelFlip: labelFlip,
  labelPick: labelPick,
  initialView: initialView
};
