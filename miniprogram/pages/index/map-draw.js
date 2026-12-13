// Canvas 地形地图绘制：地形瓦片金字塔即唯一底图（矢量陆地退役，2026-12 用户
// 反馈「就用地形图，不同比例用不同进度的地形图」），航线/经纬网/标记叠其上。
// 数据源 data/map-geo.js（构建期投影+量化：环扁平整数坐标 /10 = 平面单位，
// viewBox 1000×500）只余航线；视图由 index.js 维护 st={tx,ty,s}，手势帧在逻辑层
// 算完直接重绘，全程零 setData。标记层随引擎画进 canvas（屏幕恒定尺寸），点按
// 命中测试在 index.js 走屏幕坐标（帧路径零 setData）
const GEO = require("../../data/map-geo.js");
const logic = require("./map-logic.js");

// 平面坐标系（map-logic 唯一真源）：visited 百分比、经纬网、量化环都折算到这组单位
const MAP_W = logic.MAP_W;
const MAP_H = logic.MAP_H;

// 真实地图浅色系（OSM 同思路：海蓝打底，白经纬网只在海面上可见——真实地图集
// 样式；赤陶航线是唯一强调色）。陆地由地形瓦片自带，矢量海岸线退役
const OCEAN = "#b0cde0";
const GRID_STROKE = "rgba(255,255,255,0.5)";
const ROUTE_COLOR = { 0: "#a4452c", 1: "#5b6470" }; // 0=flight 1=train
const ROUTE_ENDPOINT_FILL = "#f8f4ec";
const ENDPOINT_R = 4.5; // 端点圆半径（对齐 SVG circle r=4.5）
// 标记屏幕恒定尺寸（对齐旧 CSS em 体系：1em=14px 屏幕值）
const DOT_R = 5;
const DOT_RING = 2;
const HIT_R = 22; // 触控热区半径（旧 .marker 44px 热区同值，iOS HIG 下限）
const NAME_FONT = 14;
const COUNTRY_FONT = 11;
const LABEL_PAD_X = 9;
const LABEL_PAD_Y = 4;
const LABEL_GAP = 12; // dot 边缘到 label 的间隙
const LABEL_RADIUS = 2;
const CULL_PAD = 200; // 标记视锥裁剪外扩：热区 22 + 标签偏移 34 + 长标签框，取 200 一刀切

// dot 波纹（旧 .pulse DOM 动画常数）：周期 2.4s、终态直径倍数 3.6、初态 alpha 0.9、
// border 0.107em≈1.5px——canvas 里按相位画同心环还原
const PULSE_MS = 2400;
const PULSE_SCALE = 3.6;
// 波纹相位量化档数：2400ms/57≈42.1ms 一档，与波纹循环 41ms 重绘间隔同量级——
// 重绘帧间相位自然跨档，量化阶跃不引入额外可见停顿；每档半径/线宽/alpha 全同，
// 为 (标记,档) 级 Path2D 懒缓存提供离散键（PULSE_MS×PULSE_STEPS 整除无浮点边，
// 取模在前保证相位 2400 精确归 0 档，floor 后 step∈[0,56] 全域无需外层取模）
const PULSE_STEPS = 57;

// 地形瓦片金字塔（2026-12 用户反馈「就用地形图，不同比例用不同进度的地形图」）：
// Natural Earth 50m 分层设色+山体晕渲（HYP_50M_SR_W）按带状网格预切 xyz 瓦片，
// GitHub Pages 线上地址（包零体积）；一次性切图脚本在仓库外（管线记录于提交信息），
// 与 map-logic.tileRows 同一网格——瓦片 (x,y) 平面矩形 [x·1000/2^z, y·500/R,
// 1000/2^z, 500/R] 精确铺满切图带，tileLevel(s,dpr) 按屏幕密度选档。模块级 Map
// 瓦片池（key="z/x/y"→{state,img}）只进不退，tilesGen 瓦片落定代数驱动静态缓存
// 换代重绘。失败/未就绪瓦片跳过不占位——海色+经纬网+航线+标记永远有底，地图永不空白
const TILE_HOST = "https://tokeiyo929.github.io/travel-articles/images/terrain/";
// 街道档外源（Esri World_Street_Map xyz）：URL 段序是 z/y/x（Esri 惯例，与
// 地形带 z/x_y 命名不同源不同序）；街道档只在线拉取不占仓库
const STREET_HOST = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/";
const TILE_IDLE = 0;   // 播种待加载
const TILE_LOADING = 1;
const TILE_OK = 2;     // 就绪可画
const TILE_FAILED = 3; // 加载失败，永不重试（离线/404 不崩不循环）
const TILE_POOL_MAX = 320; // 瓦片池上限（全档合计 568 张的 56%）：越限逐出最旧不可见瓦片
let tilePool = new Map();
let tilesGen = 0;

function tileKey(z, x, y) { return z + "/" + x + "/" + y; }

// 街道瓦片重投影（loadTile 落定后一次性，绘制侧零成本）：Web Mercator 行带纬向
// 非线性，本平面等距圆柱纬向线性——两条纬线夹的行带两投影里不是同一条。256 行
// 均分 STREET.slabs 横带，每带取带心纬度对应的 mercator 源行整行拉伸（带心处两
// 投影重合，带内残差减半）；离屏 256×256（atlas 同款 wx.createOffscreenCanvas），
// 能力缺失/建图失败退原图（mercator 直拉，低纬失真小可用）
function reprojectTile(img, z, x, y) {
  try {
    if (typeof wx === "undefined" || typeof wx.createOffscreenCanvas !== "function") return img;
    const n = Math.pow(2, z);
    const latTop = logic.mercLat(y / n);
    const latBot = logic.mercLat((y + 1) / n);
    const c = wx.createOffscreenCanvas({ type: "2d", width: 256, height: 256 });
    const g = c.getContext("2d");
    if (!g) return img;
    const SLABS = logic.STREET.slabs || 16;
    for (let i = 0; i < SLABS; i++) {
      const lat = latTop + ((i + 0.5) / SLABS) * (latBot - latTop);
      const sy = (logic.mercYF(lat) * n - y) * 256;
      g.drawImage(img, 0, sy, 256, 1, 0, (i * 256) / SLABS, 256, 256 / SLABS);
    }
    return c;
  } catch (err) {
    return img;
  }
}

// 播种当前档可见行列：缺条目补 IDLE 占位；越限先逐出（Map 保序=插入序，逐出最旧
// 的非可见条目，OK 瓦片被逐出后重访走 HTTP 缓存重下，代价可接受）
function ensureTiles(canvas, st, o, W, H) {
  const z = logic.tileLevel(st.s, o.dpr);
  const vp = [(-st.tx) / st.s, (-st.ty) / st.s, (W - st.tx) / st.s, (H - st.ty) / st.s];
  const r = logic.tileRange(z, vp);
  const street = z >= logic.STREET.zMin;
  const rows = street ? logic.streetYRange(z, vp) : r;
  const n = Math.pow(2, z);
  const vis = new Set();
  for (let x = r.x0; x <= r.x1; x++) {
    const col = ((x % n) + n) % n; // wrap 列折回资产列号（池 key 与 URL 都用 col）
    for (let y = rows.y0; y <= rows.y1; y++) {
      const k = tileKey(z, col, y);
      vis.add(k);
      if (!tilePool.has(k)) {
        if (tilePool.size >= TILE_POOL_MAX) {
          for (const old of tilePool.keys()) {
            // 换档垫底的邻档瓦片（z−1/z+1，nextUnderlay 的候选）不作逐出候选——
            // 逐出下一个不可见邻档瓦片，下一帧垫底层重新探缺、池重种，底图来回闪
            const oz = +old.slice(0, old.indexOf("/"));
            if (!vis.has(old) && oz !== z - 1 && oz !== z + 1) { tilePool.delete(old); break; }
          }
        }
        tilePool.set(k, { state: TILE_IDLE, img: null });
      }
      loadTile(canvas, z, col, y);
    }
  }
  return { z: z, r: r };
}

// 懒加载单瓦片（Canvas 2D 节点 createImage，与 atlas 离屏画布同宿主能力域）：
// 状态机只进不退；无 createImage（老基础库/门禁裸 canvas）不动——IDLE 瓦片
// 永不绘制，帧绘制流零分支
function loadTile(canvas, z, x, y) {
  const e = tilePool.get(tileKey(z, x, y));
  if (!e || e.state !== TILE_IDLE || !canvas || typeof canvas.createImage !== "function") return;
  e.state = TILE_LOADING;
  try {
    const img = canvas.createImage();
    const street = z >= logic.STREET.zMin;
    img.onload = () => {
      e.img = street ? reprojectTile(img, z, x, y) : img;
      e.state = TILE_OK;
      tilesGen += 1;
    };
    img.onerror = () => { e.state = TILE_FAILED; };
    img.src = (street ? STREET_HOST + z + "/" + y + "/" + x : TILE_HOST + z + "/" + x + "_" + y) + ".jpg";
  } catch (err) {
    e.state = TILE_FAILED;
  }
}

// 门禁专用（线上勿调）：瓦片池是模块级加载态，多段测试间需可控注入
function tilesForTest(pool, gen) {
  tilePool = pool || new Map();
  tilesGen = gen || 0;
}

// 几何解码（首帧一次）：量化整数即用，绘制时 /10；不预转换数组，避免 10k 点
// 复制一份内存——除法在绘制热路径的代价远小于一次性数组拷贝
// visited 百分比→平面单位：x×MAP_W/100（0-100→0-1000 宽）、y×MAP_H/100（build.js pctY 同投影）
function geo() {
  return GEO;
}

// visited 城市百分比 → 平面单位
function cityPlane(m) {
  return [(m.x / 100) * MAP_W, (m.y / 100) * MAP_H];
}

// 平面坐标 → 屏幕坐标（canvas 逻辑像素）：screen = plane * s + t
function planeToScreen(st, x, y) {
  return [(x * st.s + st.tx), (y * st.s + st.ty)];
}

// 屏幕坐标 → 平面单位
function screenToPlane(st, x, y) {
  return [(x - st.tx) / st.s, (y - st.ty) / st.s];
}

// 标记屏幕位（横向无限流）：平面位取「离视野中心最近的世界副本」（nearestCopyX，
// 参照=视野中心平面 x）再投影——缝线两侧标记各取自己那份，永远有一份落在视口内；
// 绘制（markerPaths/drawMarkers）/命中（hitMarker）四路同源同份，点谁开谁。
// 视野中心平面 x 恒落在 (0, 1000] 邻域（tx 归一 [−P,0) 后左缘 ≤1000），副本选取
// 与世界平铺画面一致
function markerScreen(st, m, W) {
  const cp = cityPlane(m);
  const nx = logic.nearestCopyX(cp[0], (W / 2 - st.tx) / st.s, MAP_W);
  return [(nx * st.s + st.tx), (cp[1] * st.s + st.ty)];
}

// 标记命中：屏幕坐标距 dot 中心 ≤ HIT_R（22px 热区同旧 .marker），返回标记或 null。
// 全量扫描取最近者：SCALE_MAX 4→48 后新加坡/新山两点虽可分开，低倍视野下热区仍
// 相互重叠——谁近命中谁，点哪半边开哪篇（旧倒序遍历谁后画谁赢，近端半边点不开）。
// W 参与最近副本选取（markerScreen 同源）：缝线两侧命中各认自己那份，与绘制同份
function hitMarker(st, x, y, markers, W) {
  let best = null;
  let bestD2 = Infinity;
  for (let i = markers.length - 1; i >= 0; i--) {
    const m = markers[i];
    const p = markerScreen(st, m, W);
    const dx = x - p[0];
    const dy = y - p[1];
    const d2 = dx * dx + dy * dy;
    if (d2 <= HIT_R * HIT_R && d2 < bestD2) {
      bestD2 = d2;
      best = m;
    }
  }
  return best;
}

// 航线路径 Path2D 缓存（Leaflet Canvas renderer 路径重放思想：矢量路径一次
// 构建，视图变换只重栅格化不重建）：航线坐标是平面单位（视图无关），drawStatic
// 的 translate/scale 在 paint 时套用——每航线一个平面坐标 Path2D 构建一次，
// 缓存未命中帧（拖动/捏合/动画每帧）的千级 quad 桥调降为 21 次零坐标 stroke。
// 国家面路径随矢量陆地退役移除——地形瓦片即底图，world 数据只余航线消费
// 能力探测（createPath2D/Path2D、fill(path) 收 Path2D、addPath、paint 时套当前
// transform、stroke(path)、stroke(path) 也套 paint 时 transform）失败即永退旧直绘
// ——roundRect 同款不可赌原则；探测画点在本帧 clearRect 之前完成，零污染
const pathSetMemo = new WeakMap(); // 绘制画布 → { routes: [Path2D], grat, eps, mk() } 或 null（探测失败）

// 探针：translate(5,5) 后 fill(合并路径) 须在 (5,5) 着色（证 fill(path)+addPath+
// fill 套 paint 时 transform），identity 下 stroke(lw=2) 须盖住 (2,0)（证
// stroke(path) 收路径对象），translate(8,0) 下 stroke 须盖住 (8,0)（证 stroke
// 也套 paint 时 transform——陆地 stroke(merged)/航线 stroke(rp) 都在
// translate/scale 下跑，缺此采样 stroke 不套变换的实现在 identity 采样下侥幸
// 通过，到真实视图整体错位）。三个采样点互不重叠，探测在 drawFrame 入口、本帧
// 任何绘制之前执行
function probePathCanvas(canvas, ctx) {
  try {
    const mk = typeof canvas.createPath2D === "function"
      ? function () { return canvas.createPath2D(); }
      : (typeof Path2D !== "undefined" ? function () { return new Path2D(); } : null);
    if (!mk) return null;
    const a = mk(), b = mk(), m = mk(), c = mk();
    if (!a || !b || !m || !c || typeof a.moveTo !== "function" || typeof m.addPath !== "function") return null;
    a.rect(0, 0, 1, 1);
    b.rect(2, 0, 1, 1);
    c.rect(0, 0, 1, 1);
    m.addPath(a);
    m.addPath(b);
    ctx.save();
    ctx.fillStyle = "#010203";
    ctx.translate(5, 5);
    ctx.fill(m);
    ctx.restore();
    // stroke 回 identity 跑：restore 已还原环境样式，stroke 的颜色线宽自带重设
    //（首探发生在帧入口，环境样式是画布缺省黑——凑巧对，但不赌）
    ctx.strokeStyle = "#010203";
    ctx.lineWidth = 2;
    ctx.stroke(m);
    ctx.save();
    ctx.translate(8, 0);
    ctx.stroke(c);
    ctx.restore();
    const d1 = ctx.getImageData(5, 5, 1, 1).data;
    const d2 = ctx.getImageData(2, 0, 1, 1).data;
    const d3 = ctx.getImageData(8, 0, 1, 1).data;
    const hit = function (d) { return d[0] <= 8 && d[1] <= 8 && d[2] <= 8; };
    if (!hit(d1) || !hit(d2) || !hit(d3)) return null;
    return { mk: mk };
  } catch (e) {
    return null;
  }
}

// 按绘制画布记忆（WeakMap 免页面对象跨页泄漏）：探测一次，全航线+经纬网+
// 全端点圆一次性建 Path2D（moveTo/quadraticCurveTo、arc 序列均与旧直绘逐位
// 同源）。建航线/建网失败同退 null
function pathSet(canvas, ctx) {
  let v = pathSetMemo.get(canvas);
  if (v !== undefined) return v;
  const probe = probePathCanvas(canvas, ctx);
  v = null;
  if (probe) {
    try {
      v = {
        // 航线满段路径：moveTo+quadraticCurveTo 与旧直绘 p=1 分支逐位同源；
        // 部分生长段（p<1）几何随 progress 逐帧变，不入缓存（drawRoutes 旧直绘）
        routes: geo().routes.map(function (r) {
          const p = probe.mk();
          p.moveTo(r[0] / 10, r[1] / 10);
          p.quadraticCurveTo(r[2] / 10, r[3] / 10, r[4] / 10, r[5] / 10);
          return p;
        }),
        // 经纬网路径：gratPath 单源（ctx 直绘同一序列）
        grat: (function () {
          const g = probe.mk();
          gratPath(g);
          return g;
        })(),
        // 端点圆路径：每航线起点/终点各一（arc /10 坐标+ENDPOINT_R，与旧直绘
        // beginPath+arc 逐位同源；生长段起点圆几何不随 progress 变，同可重放）
        eps: geo().routes.map(function (r) {
          const s = probe.mk();
          s.arc(r[0] / 10, r[1] / 10, ENDPOINT_R, 0, Math.PI * 2);
          const e = probe.mk();
          e.arc(r[4] / 10, r[5] / 10, ENDPOINT_R, 0, Math.PI * 2);
          return [s, e];
        }),
        mk: probe.mk
      };
    } catch (e) {
      v = null;
    }
  }
  pathSetMemo.set(canvas, v);
  return v;
}

// 标记层逐元素路径 Path2D（pathSet 同思想落到标记层，逐元素原位重放不跨标记提
// 层——pulse→dot→label 的每标记序与标记间序全保留，位级等价不受 z 序影响）：dot
// 两圆（外环纸色半径 DOT_R+DOT_RING、内芯半径 DOT_R）与标签圆角框（roundRect 同款
// moveTo+4×arcTo+closePath）都是屏幕坐标几何——只随 (st,W,H) 经 planeToScreen 变，
// 不随 selectedName 变（定边 labelFlip 输入只有 sx/side/boxW/W/gap，选中只改描边色
// 与绘制序），故按视图三元组+markers 数组引用建一次，键命中帧（空闲波纹循环）零
// 坐标重放。gain：每帧 2V 个 arc 桥调组 + V×5 个 arcTo 桥调组降为 2V+V 组零坐标
// fill；波纹相位环经 PULSE_STEPS 档量化后按 (标记,档) 懒缓存重放（几何+线宽随档
// 位离散化，跑满一圈后零 arc 桥调，pulsePathOf 同思想），文本 fillText 本就零路径
// 桥调照旧直绘
// arcTo 兼容不可赌（roundRect 同款原则）：基础库对 Path2D.arcTo 实现面未知——缺失
// 或静默无操作时 moveTo+closePath 得零面积路径，fill 什么都不画，故探测必须证明
// fill(path) 的 arcTo 几何真实可达（框内采样着色）与 stroke(path) 真实描线，探测
// 拒绝或构建异常永退旧直绘；探测画点先于本帧 clearRect 落笔零污染
const markerPathsMemo = new WeakMap(); // 绘制画布 → { cap, mk, key, markers, dots: Map(m→[ring,core]), boxes: Map(m→box), pulses: Map(m→Array(PULSE_STEPS)), planKey, plan, ordered }；cap=false=永久直绘；pulses=null=波纹建环失败永退直绘（dot/框重放不牵连）；planKey/plan/ordered=避让计划缓存（drawMarkers 消费，键=视图键+selectedName）

// 标记探针：a=rect 证 fill(path)（translate(5,5) 下采 (5,5)），b=roundRect 同款
// arcTo 圆角框证 arcTo 真实几何——框 (30,30)-(42,38) r=3，identity 下 fill 后框内
// (36,34) 须暗（arcTo 静默无操作则零面积不着色），stroke lw=2 后采 (36,29)：填充
// 上界 y=30 之外、描边带 y∈[29,31] 之内，stroke 不能靠 fill 侥幸过采样。三采样点
// 互不重叠互不借色
function probeMarkerCanvas(canvas, ctx) {
  try {
    const mk = typeof canvas.createPath2D === "function"
      ? function () { return canvas.createPath2D(); }
      : (typeof Path2D !== "undefined" ? function () { return new Path2D(); } : null);
    if (!mk) return null;
    const a = mk(), b = mk();
    if (!a || !b || typeof a.rect !== "function" || typeof a.arcTo !== "function") return null;
    a.rect(0, 0, 1, 1);
    b.moveTo(30, 30);
    b.arcTo(42, 30, 42, 38, 3);
    b.arcTo(42, 38, 30, 38, 3);
    b.arcTo(30, 38, 30, 30, 3);
    b.arcTo(30, 30, 42, 30, 3);
    b.closePath();
    ctx.save();
    ctx.fillStyle = "#010203";
    ctx.translate(5, 5);
    ctx.fill(a);
    ctx.restore();
    ctx.fillStyle = "#010203";
    ctx.fill(b);
    ctx.strokeStyle = "#010203";
    ctx.lineWidth = 2;
    ctx.stroke(b);
    const d1 = ctx.getImageData(5, 5, 1, 1).data;
    const d2 = ctx.getImageData(36, 34, 1, 1).data;
    const d3 = ctx.getImageData(36, 29, 1, 1).data;
    const hit = function (d) { return d[0] <= 8 && d[1] <= 8 && d[2] <= 8; };
    if (!hit(d1) || !hit(d2) || !hit(d3)) return null;
    return { mk: mk };
  } catch (e) {
    return null;
  }
}

// 标记路径集：懒探测（零标记帧不需要该能力不花探测成本），按视图三元组+markers
// 引用记忆。可见标记逐个建 dot 两圆+标签框，坐标与绘制一遍的 planeToScreen/cull/
// labelFlip 逐位同式复算；被避让挤掉的标记框也建（keep 只决定画不画，框几何稳定
// 才可跨帧缓存）。构建中途抛错同退 cap=false 永久直绘（pathSet 建航线失败同语义）
function markerPaths(canvas, ctx, st, W, H, markers) {
  let v = markerPathsMemo.get(canvas);
  if (v === undefined) {
    const probe = probeMarkerCanvas(canvas, ctx);
    v = probe
      ? { cap: true, mk: probe.mk, key: null, markers: null, dots: new Map(), boxes: new Map(), pulses: new Map(), planKey: null, plan: null, ordered: null }
      : { cap: false };
    markerPathsMemo.set(canvas, v);
  }
  if (!v.cap) return null;
  const key = W + "|" + H + "|" + st.tx + "|" + st.ty + "|" + st.s;
  if (v.key === key && v.markers === markers) return v;
  try {
    const gap = HIT_R + LABEL_GAP;
    const boxH = NAME_FONT + LABEL_PAD_Y * 2;
    const dots = new Map(), boxes = new Map();
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const p = markerScreen(st, m, W);
      const sx = p[0], sy = p[1];
      if (sx < -CULL_PAD || sx > W + CULL_PAD || sy < -CULL_PAD || sy > H + CULL_PAD) continue;
      const ring = v.mk(), core = v.mk();
      ring.arc(sx, sy, DOT_R + DOT_RING, 0, Math.PI * 2);
      core.arc(sx, sy, DOT_R, 0, Math.PI * 2);
      dots.set(m, [ring, core]);
      const met = labelMetrics(ctx, m);
      const side = logic.labelFlip(sx, m.side, met.boxW, W, gap);
      const bx = side === "left" ? sx - gap - met.boxW : sx + gap;
      const b = v.mk();
      roundRect(b, bx, sy - boxH / 2, met.boxW, boxH, LABEL_RADIUS);
      boxes.set(m, b);
    }
    v.key = key;
    v.markers = markers;
    v.dots = dots;
    v.boxes = boxes;
    // 波纹环随视图换代作废（环 Path2D 烘焙屏幕坐标，坐标变了必须重懒建）；建环
    // 失败的 null 哨兵跨换代保留——波纹能力退役不因换代复活重试
    if (v.pulses !== null) v.pulses = new Map();
    // 避让计划随换代作废（正确性由 planKey 键含视图三元组保证，这里清引用同 pulses
    // 语义——旧计划 Map 不在 memo 内滞留到下一次计划计算）
    v.planKey = null;
    v.plan = null;
    v.ordered = null;
    return v;
  } catch (e) {
    markerPathsMemo.set(canvas, { cap: false });
    return null;
  }
}

// 波纹环 Path2D 懒缓存：键=标记引用+量化档 step（环几何只由档位决定——半径/线宽
// 都随 p 离散化）。每标记 57 档各建一次，跑满一圈后波纹环零 arc 桥调；首轮每档
// 建环成本与旧直绘同价（一次 arc），无预建期。烘焙屏幕坐标，随 markerPaths 视图
// 换代整批作废（dots/boxes 同命运）。建环失败置 pulses=null 永退波纹直绘（本 memo
// 代内 dot/框重放不受牵连），与探测拒绝的永退语义同源
function pulsePathOf(mp, m, sx, sy, step, p) {
  if (!mp.pulses) return null;
  try {
    let arr = mp.pulses.get(m);
    if (!arr) {
      arr = new Array(PULSE_STEPS);
      mp.pulses.set(m, arr);
    }
    let path = arr[step];
    if (!path) {
      path = mp.mk();
      path.arc(sx, sy, DOT_R * (1 + (PULSE_SCALE - 1) * p), 0, Math.PI * 2);
      arr[step] = path;
    }
    return path;
  } catch (e) {
    mp.pulses = null;
    return null;
  }
}

// 地形瓦片层：当前档可见行列逐个 blit。瓦片平面矩形 [x·1000/2^z, y·500/R,
// 1000/2^z, 500/R]（切图脚本同一带状网格），10 参 drawImage 源整图→平面位，
// 宿主 dpr 变换下走逻辑单位（与航线层同变换系）。绘制序：海色→瓦片→经纬网→
// 航线（网格航线叠地形上，真实地图集惯例）；未就绪/失败瓦片跳过不占位——缺位
// 露出海色，低档先到先画高档后到覆盖（tilesGen 换代触发静态层重绘）
function drawTiles(ctx, st, o, W, H) {
  const z = logic.tileLevel(st.s, o.dpr);
  const vp = [(-st.tx) / st.s, (-st.ty) / st.s, (W - st.tx) / st.s, (H - st.ty) / st.s];
  // 换档垫底（Leaflet 保持旧层过渡同题）：当前档可见瓦片任一非 OK（加载中/失败）
  // 就用相邻档已就绪瓦片垫底，旧档图先顶上避免露海色，落定后当前档整层覆盖。
  // 纯函数无跨帧态——每帧重探，全就绪帧零垫底开销（只多一遍池 get）
  if (tilesMissing(z, vp)) {
    let under = false;
    // 先父后子：放大时子档（z+1）池中常为空，父档兜住；缩小时子档仍在池中且
    // 更清晰，父档有覆盖就不劳子档（两档都零就绪则垫底层为空，帧流与旧退路同构）
    if (z - 1 >= logic.TILES.min && z - 1 <= logic.STREET.zMax) {
      under = drawTilesLevel(ctx, st, vp, z - 1) > 0;
    }
    if (!under && z + 1 >= logic.TILES.min && z + 1 <= logic.STREET.zMax) {
      drawTilesLevel(ctx, st, vp, z + 1);
    }
  }
  drawTilesLevel(ctx, st, vp, z);
}

// 单档瓦片绘制：drawTiles 原逻辑参数化 z（当前档与邻档垫底共用同一份行列窗/
// 平面矩形/绘制序），返回本档画出的 OK 瓦片数（垫底档选择用 >0 判覆盖）
function drawTilesLevel(ctx, st, vp, z) {
  const r = logic.tileRange(z, vp);
  const street = z >= logic.STREET.zMin;
  const n = Math.pow(2, z);
  const R = logic.tileRows(z);
  const tw = MAP_W / n;
  const th = MAP_H / R;
  // 行列窗：地形档 tileRange（y 夹带内）；街道档 mercator 行网格（streetYRange）。
  // x 一律不夹（wrap 负列/越带列照算），绘制位仍在绝对平面 x·tw；资产列号 col=x mod n
  const rows = street ? logic.streetYRange(z, vp) : r;
  let drew = 0;
  for (let x = r.x0; x <= r.x1; x++) {
    const col = ((x % n) + n) % n;
    for (let y = rows.y0; y <= rows.y1; y++) {
      let py, ph;
      if (street) {
        // 街道档纬向不均匀：mercator 行 [y/n,(y+1)/n] → 纬度 → 平面 y（(83−lat)/143·500），
        // 每行 2 次 mercLat 三角换算（街道档可见行数个位数，代价可忽略）
        const latN = logic.mercLat(y / n);
        py = ((83 - latN) / 143) * MAP_H;
        ph = ((latN - logic.mercLat((y + 1) / n)) / 143) * MAP_H;
      } else {
        py = y * th;
        ph = th;
      }
      const e = tilePool.get(tileKey(z, col, y));
      if (!e || e.state !== TILE_OK || !e.img) continue;
      ctx.drawImage(e.img, 0, 0, 256, 256, x * tw, py, tw, ph);
      drew += 1;
    }
  }
  return drew;
}

// 当前档可见瓦片缺位探测（垫底开关）：行列窗与 drawTilesLevel 同源，池条目非 OK
// （IDLE/LOADING/FAILED）即缺位。视口全出带/窗空时循环零迭代返回 false（无缺无垫）
function tilesMissing(z, vp) {
  const r = logic.tileRange(z, vp);
  const street = z >= logic.STREET.zMin;
  const n = Math.pow(2, z);
  const rows = street ? logic.streetYRange(z, vp) : r;
  for (let x = r.x0; x <= r.x1; x++) {
    const col = ((x % n) + n) % n;
    for (let y = rows.y0; y <= rows.y1; y++) {
      const e = tilePool.get(tileKey(z, col, y));
      if (!e || e.state !== TILE_OK) return true;
    }
  }
  return false;
}

// 经纬网几何（单源）：路径式对象只需 moveTo/lineTo——ctx 与 Path2D 同构，构建与
// 直绘共用此序列（经线每 30°（-150..180），纬线每 30°（60..-60））
function gratPath(p) {
  for (let lng = -150; lng <= 180; lng += 30) {
    const x = ((lng + 180) / 360) * MAP_W;
    p.moveTo(x, 0);
    p.lineTo(x, MAP_H);
  }
  for (let lat = 60; lat >= -60; lat -= 30) {
    const y = ((83 - lat) / 143) * MAP_H;
    p.moveTo(0, y);
    p.lineTo(MAP_W, y);
  }
}

// 经纬网：随航线层同带淡出。grat=经纬网 Path2D（pathSet memo 一次构建，moveTo/
// lineTo 序与旧直绘逐位同源）→ 满段重放 stroke(grat)；缺（探测拒绝/无工厂）走
// 旧 beginPath 直绘（逐位不变）
function drawGraticule(ctx, alpha, grat) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.strokeStyle = GRID_STROKE;
  ctx.lineWidth = 0.8;
  ctx.setLineDash([3, 4]);
  ctx.globalAlpha = 0.8 * alpha;
  if (grat) {
    ctx.stroke(grat); // 满段重放：Path2D 几何=旧直绘（gratPath 单源构建）
  } else {
    ctx.beginPath();
    gratPath(ctx);
    ctx.stroke();
  }
  ctx.restore();
}

// 二次贝塞尔部分曲线：生长动画把 Q 曲线截到 t∈[0,1]——de Casteljau 截断仍是
// 二次曲线，控制点 C' = P0 + t(C-P0)，终点 = B(t)
function qPartial(x1, y1, cx, cy, x2, y2, t) {
  const u = 1 - t;
  return {
    cx: x1 + (cx - x1) * t,
    cy: y1 + (cy - y1) * t,
    x2: u * u * x1 + 2 * u * t * cx + t * t * x2,
    y2: u * u * y1 + 2 * u * t * cy + t * t * y2
  };
}

// 航线 bbox 缓存（Leaflet/maplibre 线图层视口剔除同思想）：控制点
// 一并入框——Q 曲线落在三点凸包内，含控制点的框必包全曲线；外扩 6 容 stroke(2.5
// 平面单位)与端点圆(r=4.5)。中深放大视口只盖住航线带一角，框外段整跳过，每省一段
// 免一组 beginPath/quadraticCurveTo/stroke + 两个端点圆
let routeBoxes = null;
function routeBBoxes() {
  if (routeBoxes) return routeBoxes;
  routeBoxes = geo().routes.map((r) => {
    const x1 = r[0] / 10, y1 = r[1] / 10, cx = r[2] / 10, cy = r[3] / 10;
    const x2 = r[4] / 10, y2 = r[5] / 10;
    return [Math.min(x1, cx, x2) - 6, Math.min(y1, cy, y2) - 6,
      Math.max(x1, cx, x2) + 6, Math.max(y1, cy, y2) + 6];
  });
  return routeBoxes;
}

// 航线层：虚线 Q 曲线 + 端点圆。progress 为每段生长进度数组（null=全部画完，
// 概览静态帧走 null 免得数组开销）；<1 的段画部分曲线且端点圆只画起点。
// vp=视口平面范围，框外段整跳过（视锥裁剪）。
// 满段路径重放（矢量层同思想）：rps=每航线平面坐标 Path2D（pathSet memo 一次
// 构建），p=1 段 strokeStyle 后直接 stroke(rp)——子路径几何与旧 beginPath 直绘
// 逐位同源，paint 时套当前变换；部分生长段（0<p<1）几何随 progress 逐帧变，
// qPartial 后仍旧直绘；rps 缺（探测拒绝/无工厂）全量旧直绘。eps=每航线起点/
// 终点端点圆 Path2D 对，端点几何不随 progress 变（生长段起点圆同可重放）——
// 每端点省一组 beginPath+arc 桥调。逐段 stroke 保序：段间叠压顺序（后画盖先画）
// 与端点圆插位不变（同城共端点时后画圆纸底盖前画描边环的层序逐位不动）
function drawRoutes(ctx, alpha, progress, vp, rps, eps) {
  if (alpha <= 0) return;
  const routes = geo().routes;
  const boxes = routeBBoxes();
  ctx.save();
  ctx.setLineDash([7, 5]);
  ctx.lineWidth = 2.5;
  ctx.globalAlpha = alpha;
  for (let i = 0; i < routes.length; i++) {
    if (vp && !logic.bboxOverlap(boxes[i], vp)) continue;
    const r = routes[i];
    const x1 = r[0] / 10, y1 = r[1] / 10, cx = r[2] / 10, cy = r[3] / 10;
    const x2 = r[4] / 10, y2 = r[5] / 10;
    const color = ROUTE_COLOR[r[6]];
    const p = progress ? Math.max(0, Math.min(1, progress[i])) : 1;
    if (p <= 0) continue;
    const rp = rps ? rps[i] : null;
    const ep0 = eps ? eps[i][0] : null;
    const ep1 = eps ? eps[i][1] : null;
    ctx.strokeStyle = color;
    if (p < 1 || !rp) {
      let ex = x2, ey = y2, qx = cx, qy = cy;
      if (p < 1) {
        const part = qPartial(x1, y1, cx, cy, x2, y2, p);
        qx = part.cx; qy = part.cy; ex = part.x2; ey = part.y2;
      }
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(qx, qy, ex, ey);
      ctx.stroke();
    } else {
      ctx.stroke(rp); // 满段重放：Path2D 几何=旧直绘 p=1 分支（构造时逐位同源）
    }
    // 端点圆：r=4.5 纸底 + 色描边（对齐 SVG circle）；生长中的段只画起点圆（终点跳过）
    endpoint(ctx, x1, y1, color, ep0);
    if (p >= 1) endpoint(ctx, x2, y2, color, ep1);
  }
  ctx.restore();
}

// 端点圆：ep=端点圆 Path2D（pathSet memo 一次构建，arc /10 坐标与旧直绘逐位
// 同源）→ fill(ep)/stroke(ep) 零坐标重放；缺走旧 beginPath+arc 直绘。样式集序
// 不变（fillStyle 先于 fill、strokeStyle 先于 stroke），同画布端点间叠压序不变
function endpoint(ctx, x, y, color, ep) {
  ctx.setLineDash([]);
  if (ep) {
    ctx.fillStyle = ROUTE_ENDPOINT_FILL;
    ctx.fill(ep); // 满段重放：Path2D 几何=旧直绘 arc（构造时逐位同源）
  } else {
    ctx.beginPath();
    ctx.arc(x, y, ENDPOINT_R, 0, Math.PI * 2);
    ctx.fillStyle = ROUTE_ENDPOINT_FILL;
    ctx.fill();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  if (ep) {
    ctx.stroke(ep);
  } else {
    ctx.stroke();
  }
  ctx.setLineDash([7, 5]); // 恢复航线虚线（后续段还要画）
}

// 标记层（屏幕恒定，restore 后以屏幕坐标画）：dot 5px + 纸色描边环 + 标签框。
// pulse=墙钟时间（index.js 波纹循环喂），每标记 dot 前画一圈 .pulse 同款波纹环；
// linked（有手帖）标签走品牌红边，选中标记最后画压顶。视口外标记直接跳过
//（Leaflet 渲染管线同思想，外扩 CULL_PAD 容标签框外溢）。
// 标签避让（maplibre collision_index）：绘制前先按优先级序（选中 > 手帖 > 普通，
// 同类保原序）贪心占位，与已放置标签框相交的本帧弃画（dot 照画）——低倍缩放下
// 邻近城市标签不再叠字
// 标签文本量宽缓存（map-draw 同族：文本静态，一次测全存）——boxW/nameW/countryW
// 三值同源一次测得。旧 drawLabel 每帧每个可见标签重测 measureText 1–3 次（24–60fps
// 下是持续的文本排版查询），缓存升维后同标记第二帧起零测量
const labelWCache = new Map(); // key = name|country → { boxW, nameW, countryW }

function labelMetrics(ctx, m) {
  const key = m.name + "|" + (m.country || "");
  let v = labelWCache.get(key);
  if (v === undefined) {
    ctx.font = "700 " + NAME_FONT + "px sans-serif";
    const nameW = ctx.measureText(m.name).width;
    let countryW = 0;
    if (m.country) {
      ctx.font = COUNTRY_FONT + "px sans-serif";
      countryW = ctx.measureText(m.country).width + 4; // 0.286em≈4px 间距
    }
    v = { boxW: nameW + countryW + LABEL_PAD_X * 2, nameW: nameW, countryW: countryW };
    labelWCache.set(key, v);
  }
  return v;
}

// 标签文本离屏位图（maplibre glyph atlas 思想落到标签文本层）：drawLabel 每帧每可见
// 标签 1–2 次 fillText（字体设置+排版+字形光栅化桥调），文本内容只随 name/country/
// side 变——按 (name|country|side) 烘焙一张透明底文本位图（内容即框内文本原位），
// 绘制帧一次 drawImage blit 替换 fillText 组。框 fill 环与描边不走位图（bp Path2D
// 重放已零坐标，描边色随 trip/选中变不入键），blit 在框 fill+stroke 之后——绘制序
// 同旧（框→文本）。选中态只换描边色文本不变，slot 键不含 selected——切换选中零重
// 烘焙；每标记至多两个 slot（左右定边各一），烘焙成本首帧各付一次，其后每帧零。
// 位图按 dpr 分辨率烘焙（slot 内部 scale(dpr) 后按逻辑像素画字），blit 用 5 参
// drawImage 指定逻辑目标尺寸——主 ctx 的 dpr 缩放把位图落回逻辑框，字形按设备
// 分辨率光栅化不糊（fillText 直绘同锐度）；dpr 缺省/非法回 1。烘焙画布走全局
// wx.createOffscreenCanvas({type:"2d"})（基础库 2.16.1+），建图失败/能力不足永退
// 直绘。能力探测全离屏双画布三证（零落主画布，无 clearRect 依赖）：fillRect 后
// getImageData 自证离屏位图可读 → 干净画布 fillText 扫描有墨证离屏字形渲染可用 →
// 实心源画布经 translate+scale drawImage 到目标画布采样暗，证 drawImage 收 canvas
// 源且套 paint 时 transform。任一证失败或烘焙中途抛错 → 退 null 直绘（broken 记忆
// 不再重试，本代已烘焙 slot 继续用——与探测拒绝永退语义同源）
const atlasMemo = new WeakMap(); // 主画布 → { cap, dpr, atlas: Map(slotKey→slot), broken } 或 null（永退直绘）；slotKey = name|country|side

// 文本位图探针：三张一次性离屏小画布互证，主画布零落笔
function probeAtlasCanvas() {
  try {
    if (typeof wx === "undefined" || typeof wx.createOffscreenCanvas !== "function") return null;
    // 证一：离屏 fillText 出墨（干净画布上字形像素才可作数）
    const ink = wx.createOffscreenCanvas({ type: "2d", width: 4, height: 4 });
    if (!ink || !ink.getContext) return null;
    const ictx = ink.getContext("2d");
    if (!ictx || typeof ictx.fillText !== "function") return null;
    ictx.fillStyle = "#010203";
    ictx.font = "8px sans-serif";
    ictx.textBaseline = "top";
    ictx.fillText("汉", 0, 0);
    let inked = false;
    for (let x = 0; x < 4 && !inked; x++)
      for (let y = 0; y < 4 && !inked; y++) {
        const q = ictx.getImageData(x, y, 1, 1).data;
        if (q[0] <= 8 && q[1] <= 8 && q[2] <= 8) inked = true;
      }
    if (!inked) return null;
    // 证二：离屏位图可读（实心 fillRect 后取样回读）
    const src = wx.createOffscreenCanvas({ type: "2d", width: 4, height: 4 });
    if (!src || !src.getContext) return null;
    const sctx = src.getContext("2d");
    if (!sctx) return null;
    sctx.fillStyle = "#010203";
    sctx.fillRect(0, 0, 4, 4); // 实心底——drawImage 采样不受平滑插值边缘影响
    const d = sctx.getImageData(1, 1, 1, 1).data;
    if (!(d[0] <= 8 && d[1] <= 8 && d[2] <= 8)) return null;
    // 证三：drawImage 收 canvas 源且套 paint 时 transform（translate+scale 后画源，
    // 源 (1,1) 像素放大 2× 平移落 (4,2)-(6,4)，两采样互不重叠）
    const dst = wx.createOffscreenCanvas({ type: "2d", width: 12, height: 12 });
    if (!dst || !dst.getContext) return null;
    const dctx = dst.getContext("2d");
    if (!dctx) return null;
    dctx.save();
    dctx.translate(2, 0);
    dctx.scale(2, 2);
    dctx.drawImage(src, 0, 0);
    dctx.restore();
    const hit = function (x, y) {
      const q = dctx.getImageData(x, y, 1, 1).data;
      return q[0] <= 8 && q[1] <= 8 && q[2] <= 8;
    };
    if (!hit(4, 3) || !hit(5, 3)) return null;
    return true;
  } catch (e) {
    return null;
  }
}

// 按主画布记忆：探测一次 + 建 atlas Map + 记 dpr（画布换代自动换 memo，与
// markerPaths/pathSet 同源）。探测失败退 null 永退直绘
function atlasInfo(canvas, dpr) {
  let v = atlasMemo.get(canvas);
  if (v === undefined) {
    const ok = probeAtlasCanvas();
    const dd = typeof dpr === "number" && isFinite(dpr) && dpr >= 1 ? dpr : 1;
    v = ok ? { cap: true, dpr: dd, atlas: new Map(), broken: false } : null;
    atlasMemo.set(canvas, v);
  }
  return v;
}

// 文本位图烘焙：透明底 (ceil(boxW·dpr)×ceil(boxH·dpr))，内部 scale(dpr) 后按逻辑
// 像素逐位复刻 drawLabel 文本段（同字体/同 fillStyle/同锚点——坐标减去框原点
// (bx,by)，y 用 boxH/2+0.5 即 sy+0.5−(sy−boxH/2) 的代换）。返回 { img, dw, dh }，
// dw/dh=blit 的逻辑目标尺寸（boxW/boxH 原值，位图尾缘哑元透明不进字形）。失败
// 返回 null 交调用方记 broken
function bakeLabelSlot(dpr, met, side, m) {
  const boxW = met.boxW, nameW = met.nameW, countryW = met.countryW;
  const boxH = NAME_FONT + LABEL_PAD_Y * 2;
  const c = wx.createOffscreenCanvas({ type: "2d", width: Math.ceil(boxW * dpr), height: Math.ceil(boxH * dpr) });
  const c2 = c.getContext("2d");
  if (!c2) return null;
  c2.scale(dpr, dpr);
  c2.fillStyle = "#2c2620";
  c2.font = "700 " + NAME_FONT + "px sans-serif";
  c2.textBaseline = "middle";
  const ty = boxH / 2 + 0.5;
  if (side === "left") {
    c2.textAlign = "left";
    c2.fillText(m.name, LABEL_PAD_X, ty);
    if (m.country) {
      c2.fillStyle = "#6b6257";
      c2.font = COUNTRY_FONT + "px sans-serif";
      c2.fillText(m.country, LABEL_PAD_X + nameW + 4, ty);
    }
  } else {
    c2.textAlign = "right";
    c2.fillText(m.name, boxW - LABEL_PAD_X - countryW, ty);
    if (m.country) {
      c2.fillStyle = "#6b6257";
      c2.font = COUNTRY_FONT + "px sans-serif";
      c2.textAlign = "left";
      c2.fillText(m.country, boxW - LABEL_PAD_X - countryW + 4, ty);
    }
  }
  return { img: c, dw: boxW, dh: boxH };
}

// slot 取用：键命中直取；未命中且未 broken 才烘焙并回填。烘焙抛错/建图失败
// broken=true 永退直绘（本代已烘焙 slot 不清——键命中帧照常 blit，与探测拒绝
// 永退语义同源）。met 由调用方（避让计划）透传，不重测字
function atlasSlot(atlas, m, side, met) {
  const key = (m.name || "") + "|" + (m.country || "") + "|" + side;
  if (atlas.atlas.has(key)) return atlas.atlas.get(key);
  if (atlas.broken) return null;
  let slot = null;
  try {
    slot = bakeLabelSlot(atlas.dpr, met, side, m);
  } catch (e) {
    slot = null;
  }
  if (!slot) {
    atlas.broken = true;
    return null;
  }
  atlas.atlas.set(key, slot);
  return slot;
}

// dot 波纹环（旧 .pulse 的 canvas 还原）：p 为缓出后相位 0-1，半径 DOT_R 到
// DOT_R*PULSE_SCALE 屏幕恒定。旧 CSS transform: scale 连 border 一起放大，描边宽
// 1.5*k 同比变粗；alpha 0.9 到 0。环画在 dot 前（旧 DOM pulse 节点在 dot 之前），
// 画完复位 alpha，标记层其余绘制保持不透明
function drawPulse(ctx, sx, sy, p, rp) {
  const k = 1 + (PULSE_SCALE - 1) * p;
  ctx.globalAlpha = 0.9 * (1 - p);
  ctx.strokeStyle = "#a4452c";
  ctx.lineWidth = 1.5 * k;
  // 路径重放分支（rp=按量化档缓存的环 Path2D）：样式集序同源（globalAlpha/
  // strokeStyle/lineWidth 先于 stroke，画完复位 alpha），stroke 时 CTM 由画布套用；
  // 无路径集走旧 beginPath+arc 直绘
  if (rp) {
    ctx.stroke(rp);
  } else {
    ctx.beginPath();
    ctx.arc(sx, sy, DOT_R * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawMarkers(ctx, st, markers, selectedName, W, H, pulse, mp, atlas) {
  const gap = HIT_R + LABEL_GAP;
  const boxH = NAME_FONT + LABEL_PAD_Y * 2;
  // 避让计划缓存：计划一遍（优先级排序+占位+labelPick 定去留）与绘制序 ordered 都是
  // (st,W,H,markers,selectedName) 的纯函数——波纹空闲帧（markerPaths 键命中）逐帧
  // 重算纯属浪费，缓存挂 mp（markers 引用守卫在其键检查内已做），键=视图键+
  // selectedName（优先级影响 keep 与绘制序，选中切换必须失效重算）。mp=null（零
  // 标记/探测拒绝/构建失败）不缓存逐帧重算，行为逐位不变
  const pk = mp
    ? W + "|" + H + "|" + st.tx + "|" + st.ty + "|" + st.s + "|" + (selectedName || "")
    : null;
  let plan, ordered;
  if (mp && mp.planKey === pk) {
    plan = mp.plan;
    ordered = mp.ordered;
  } else {
    // 占位一遍：优先级序贪心（labelPick 只对已放置者求交，先到先得）。plan 记录
    // 每标记的框宽/定边/去留，绘制一遍照旧按「选中最后画压顶」的原序取用
    const prio = markers
      .map((m, i) => ({ m: m, i: i, k: (m.name === selectedName ? 2 : 0) + (m.trip ? 1 : 0) }))
      .sort((a, b) => b.k - a.k || a.i - b.i); // ES2019 sort 稳定
    const rects = [], rectAt = [];
    plan = new Map();
    for (let p = 0; p < prio.length; p++) {
      const m = prio[p].m;
      const scr = markerScreen(st, m, W);
      const sx = scr[0], sy = scr[1];
      if (sx < -CULL_PAD || sx > W + CULL_PAD || sy < -CULL_PAD || sy > H + CULL_PAD) {
        rectAt.push(-1); // 视口外不入避让池（未绘制，不该占空间）
        continue;
      }
      const met = labelMetrics(ctx, m);
      const side = logic.labelFlip(sx, m.side, met.boxW, W, gap);
      const lx = side === "left" ? sx - gap - met.boxW : sx + gap;
      rectAt.push(rects.length);
      rects.push([lx, sy - boxH / 2, lx + met.boxW, sy + boxH / 2]);
      plan.set(m, { met: met, side: side, keep: true });
    }
    const keep = logic.labelPick(rects);
    for (let r = 0, p = 0; p < prio.length; p++) {
      const ri = rectAt[p];
      if (ri < 0) continue;
      if (!keep[r++]) plan.get(prio[p].m).keep = false;
    }
    ordered = selectedName
      ? markers.slice().sort((a, b) => (a.name === selectedName) - (b.name === selectedName))
      : markers;
    if (mp) {
      mp.planKey = pk;
      mp.plan = plan;
      mp.ordered = ordered;
    }
  }
  // 绘制一遍：原序（选中标记排最后压顶），dot 恒画，被挤掉的标签本帧跳过
  for (let i = 0; i < ordered.length; i++) {
    const m = ordered[i];
    const p = markerScreen(st, m, W);
    const sx = p[0], sy = p[1];
    if (sx < -CULL_PAD || sx > W + CULL_PAD || sy < -CULL_PAD || sy > H + CULL_PAD) continue;
    // dot 波纹：墙钟时间按 2.4s 周期取相位并量化到 PULSE_STEPS 档（floor((相位×档数)
    // /周期)，取模在前保证 2400 精确归 0 档；档宽 42.1ms 与重绘间隔 41ms 同量级，
    // 重绘帧间相位自然跨档无可见停顿），二次幂缓出近似 CSS ease-out。出视口标记整
    // 跳过，波纹环半径远小于 CULL_PAD，无需另算。直绘与重放两路同式取档——退路
    // 逐位共享同一量化相位
    if (pulse != null) {
      const step = Math.floor(((pulse % PULSE_MS) * PULSE_STEPS) / PULSE_MS);
      const raw = step / PULSE_STEPS;
      const pq = 1 - (1 - raw) * (1 - raw);
      drawPulse(ctx, sx, sy, pq, mp ? pulsePathOf(mp, m, sx, sy, step, pq) : null);
    }
    // dot：外环纸色 2px（旧 box-shadow spread）+ 内 5px 品牌红。路径重放分支：两圆
    // 各自独立 fill(路径)（不可并成单路径——外环先画内芯盖其上的叠压序即旧直绘序），
    // 样式集序同源（fillStyle 先于 fill）；无路径集走旧 beginPath+arc
    if (mp && mp.dots.get(m)) {
      const dp = mp.dots.get(m);
      ctx.fillStyle = ROUTE_ENDPOINT_FILL;
      ctx.fill(dp[0]);
      ctx.fillStyle = "#a4452c";
      ctx.fill(dp[1]);
    } else {
      ctx.beginPath();
      ctx.arc(sx, sy, DOT_R + DOT_RING, 0, Math.PI * 2);
      ctx.fillStyle = ROUTE_ENDPOINT_FILL;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sy, DOT_R, 0, Math.PI * 2);
      ctx.fillStyle = "#a4452c";
      ctx.fill();
    }
    const pl = plan.get(m);
    if (pl && pl.keep) {
      // 文本位图 slot 按 (name|country|side) 取用/烘焙（atlas=null 走直绘文本）
      const slot = atlas ? atlasSlot(atlas, m, pl.side, pl.met) : null;
      drawLabel(ctx, m, sx, sy, m.name === selectedName, pl.met, pl.side,
        mp ? mp.boxes.get(m) : null, slot);
    }
  }
}

function drawLabel(ctx, m, sx, sy, selected, met, side, bp, slot) {
  const boxW = met.boxW, nameW = met.nameW, countryW = met.countryW;
  const boxH = NAME_FONT + LABEL_PAD_Y * 2;
  // dot 热区半径 22px + 12px 间隙（旧 2.429em 定位同值）
  const bx = side === "left" ? sx - HIT_R - LABEL_GAP - boxW : sx + HIT_R + LABEL_GAP;
  const by = sy - boxH / 2;
  // 圆角框路径重放（bp=markerPaths 预建的同位 roundRect Path2D）：样式集序同源
  // （fillStyle 先于 fill、lineWidth/strokeStyle 先于 stroke、选中覆写插位不变）；
  // 无路径集走旧 beginPath+roundRect 直绘。文本不受影响照旧直绘
  if (bp) {
    ctx.fillStyle = "rgba(255, 253, 248, 0.94)";
    ctx.fill(bp);
    ctx.lineWidth = 1;
    ctx.strokeStyle = m.trip ? "#a4452c" : "#e2d9c8";
    if (selected) ctx.strokeStyle = "#a4452c";
    ctx.stroke(bp);
  } else {
    ctx.beginPath();
    roundRect(ctx, bx, by, boxW, boxH, LABEL_RADIUS);
    ctx.fillStyle = "rgba(255, 253, 248, 0.94)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = m.trip ? "#a4452c" : "#e2d9c8";
    if (selected) ctx.strokeStyle = "#a4452c";
    ctx.stroke();
  }
  // 文本位图重放（slot=atlasSlot 按 (name|country|side) 烘焙的透明底文本位图）：
  // 一次 drawImage 替换字体设置+排版+1–2 次 fillText，5 参指定逻辑目标尺寸（主
  // ctx 的 dpr 缩放把位图落回逻辑框，字形按设备分辨率烘焙同锐度）；无 slot（探测
  // 拒绝/烘焙失败）走旧 fillText 直绘。blit 在框 fill+stroke 之后——绘制序同旧
  if (slot) {
    ctx.drawImage(slot.img, bx, by, slot.dw, slot.dh);
    return;
  }
  ctx.fillStyle = "#2c2620";
  ctx.font = "700 " + NAME_FONT + "px sans-serif";
  ctx.textBaseline = "middle";
  if (side === "left") {
    ctx.textAlign = "left";
    ctx.fillText(m.name, bx + LABEL_PAD_X, sy + 0.5);
    if (m.country) {
      ctx.fillStyle = "#6b6257";
      ctx.font = COUNTRY_FONT + "px sans-serif";
      ctx.fillText(m.country, bx + LABEL_PAD_X + nameW + 4, sy + 0.5);
    }
  } else {
    ctx.textAlign = "right";
    // 右对齐锚让出国名位（boxW 预留 nameW+countryW+2*pad，name 不让位会压住国名）
    ctx.fillText(m.name, bx + boxW - LABEL_PAD_X - countryW, sy + 0.5);
    if (m.country) {
      ctx.fillStyle = "#6b6257";
      ctx.font = COUNTRY_FONT + "px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(m.country, bx + boxW - LABEL_PAD_X - countryW + 4, sy + 0.5);
    }
  }
}

// 兼容层：canvas 2d 标准有 ctx.roundRect，但基础库实现面不可赌，自绘四弧
function roundRect(ctx, x, y, w, h, r) {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 静态层绘制体（海面+地形瓦片+经纬网+航线）：只随视图 st 变化的背景层，离屏缓存的
// 绘制体。前两笔约定（clearRect→海色 fillRect）供门禁按序断言。ps=航线+经纬网+
// 端点圆路径集（drawFrame 入口探测好传入，null=旧直绘）
function drawStatic(ctx, W, H, st, o, ps) {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = OCEAN;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(st.tx, st.ty);
  ctx.scale(st.s, st.s);
  const ro = logic.routesOpacity(st.s); // 网格+航线概览带淡出（旧 L1 同款）
  // 视口平面范围（screenToPlane 取对角两点）：航线 bbox 裁剪共用
  const vp = [(-st.tx) / st.s, (-st.ty) / st.s, (W - st.tx) / st.s, (H - st.ty) / st.s];
  drawTiles(ctx, st, o, W, H); // 地形即底图：瓦片层紧邻海色之后（缺位露海色；瓦片
  // 自身按绝对平面 x 平铺天然跨缝，无需重放）
  // 副本重放层（横向无限流）：视口跨缝时（viewport 右缘 > MAP_W）逐份平移重放
  // 经纬网+航线——tx 归一 [−P,0) 后视口左缘 ∈ (0,1000]，至多跨出一份右副本，
  // k 循环至多两圈。每份自己一对 save/restore（Path2D 重放在 translate 内照常），
  // 航线 bbox 裁剪用该份自己的视窗 vpk（航线原生坐标 [0,1000] 不带 k）
  const k0 = Math.floor(vp[0] / MAP_W);
  const k1 = Math.floor(vp[2] / MAP_W);
  for (let k = k0; k <= k1; k++) {
    ctx.save();
    ctx.translate(k * MAP_W, 0);
    drawGraticule(ctx, ro, ps && ps.grat);
    drawRoutes(ctx, ro, o.progress || null,
      [vp[0] - k * MAP_W, vp[1], vp[2] - k * MAP_W, vp[3]],
      ps && ps.routes, ps && ps.eps);
    ctx.restore();
  }
  ctx.restore();
}

// 全帧重绘唯一入口：index.js 手势/动画帧调这一个。markers=visited（x/y 0-100
// 百分比），progress=航线生长进度数组（null=静态全显），selectedName=城市卡选中。
// 静态层离屏缓存（Leaflet Canvas renderer「不变不重画」+ 经典离屏位图思想）：
// opts.staticCache={canvas,ctx,key}（index.js 建，dpr 与主 canvas 同倍率）——键命中
// 直接 drawImage blit，键变才重绘缓存位图；波纹常驻循环下空闲帧从全量重画
//（瓦片重贴+航线重描）降为一次 blit + 标记层。生长动画帧（progress 非空）绕过
// 缓存直绘：逐帧键变等价直绘还省一次 blit。无缓存对象（极老基础库兜底）等价旧路径。
// 航线+经纬网+端点圆路径 Path2D（Leaflet 路径重放）：opts.canvas=绘制画布
// （index.js 传主 canvas 节点），键未命中/直绘帧走路径重放（21 条满段航线降为 21
// 次零坐标 stroke、经纬网 17 线与 2V 个端点圆降为零坐标 stroke/fill/stroke 重放），
// 探测失败退旧直绘；探测画点在本帧任何绘制之前落笔，随后被本帧 clearRect 覆盖零
// 污染。缓存命中帧静态层不重绘不重探（首帧必键未命中，探测点必被清）。标记层 dot
// 两圆+标签框逐元素原位重放（markerPaths）：宿主=主画布、懒探测（有标记才探），
// 键命中帧零坐标 fill 重放，波纹环照旧直绘；标签文本走离屏位图（atlasInfo/
// atlasSlot，探测全离屏零落主画布）一次 drawImage 重放，探测/烘焙失败退旧 fillText
// 直绘。瓦片层：ensureTiles 每帧播种当前档可见行列（缺的进池异步加载），tilesGen
// 计瓦片落定代数入缓存键——加载完成那一刻键变，下一帧静态层重绘一次带上新瓦片
function drawFrame(ctx, W, H, st, markers, opts) {
  const o = opts || {};
  const c = o.staticCache;
  const useCache = c && c.ctx && c.canvas && o.progress == null;
  // 航线路径集在绘制前取好：绘制画布=缓存位图（useCache）或主 canvas（直绘/生长帧），
  // 探测（一次性，WeakMap 按画布记忆）即画在对应 ctx 上
  const ps = o.canvas
    ? pathSet(useCache ? c.canvas : o.canvas, useCache ? c.ctx : ctx)
    : null;
  // 标记层路径集：宿主=主画布（标记永远画在主画布，缓存模式也是 blit 后叠标记），
  // 探测画点先于本帧 clearRect 落笔零污染（缓存帧 blit 同覆盖）；懒探测——零标记
  // 帧不需要该能力不花探测成本。键未命中重建（构建零落笔）只在探测点之后
  const mp = o.canvas && markers.length
    ? markerPaths(o.canvas, ctx, st, W, H, markers)
    : null;
  // 标签文本位图（atlas）：同懒探测——零标记帧不花探测成本（探测全离屏零落主
  // 画布），宿主=主画布记忆与 markerPaths 同源。dpr 由 index.js 传入（位图按设备
  // 分辨率烘焙保字形锐度），缺省回 1
  const atlas = o.canvas && markers.length ? atlasInfo(o.canvas, o.dpr) : null;
  // 瓦片懒加载播种（每帧，池内命中零成本）：就绪是异步事件，tilesGen 计落定代数
  // 入缓存键——任一瓦片加载完成那一刻键变，下一帧静态层重绘一次带上它；失败态
  // 不动代数零重绘
  if (o.canvas) ensureTiles(o.canvas, st, o, W, H);
  if (useCache) {
    // 键=尺寸+视图三元组+瓦片落定代数（瓦片就绪逐张换代重绘）；selectedName/time 只影响标记层不入键
    const key = W + "|" + H + "|" + st.tx + "|" + st.ty + "|" + st.s + "|" + tilesGen;
    if (c.key !== key) {
      drawStatic(c.ctx, W, H, st, o, ps);
      c.key = key;
    }
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(c.canvas, 0, 0, W, H);
  } else {
    drawStatic(ctx, W, H, st, o, ps);
  }
  drawMarkers(ctx, st, markers, o.selectedName || null, W, H,
    o.time != null ? o.time : null, mp, atlas); // time 墙钟（null=纯静态帧不画波纹环）
}

module.exports = {
  drawFrame,
  drawTiles,
  planeToScreen,
  screenToPlane,
  hitMarker,
  HIT_R,
  geo,
  tilesForTest
};
