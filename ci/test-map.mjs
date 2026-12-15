// Map page gate (native <map> component build). Pure Node, zero deps.
// S0 module load: map-data.js requires cleanly in Node (no top-level wx)
// S1 data contract: articles.js visited = real lat/lng; journeys from/to lat/lng;
//    tracks = DP-simplified GPS trackpoints; old x/y/side and data/map-geo.js retired
// S2 map-data pure functions: markers / gcArc routes / track lines / polylines / fitView
// S3 page wiring static assertions (wxml map attrs / js glue / wxss fullscreen)
// S4 dead-code retirement: canvas engine modules gone, zero residual references
"use strict";
import { createRequire } from "module";
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const MP = path.join(ROOT, "miniprogram");
const IDX = path.join(MP, "pages", "index");

const require = createRequire(import.meta.url);
let MD;
try {
  MD = require(path.join(IDX, "map-data.js"));
} catch (e) {
  MD = {};
}
let WG;
try {
  WG = require(path.join(MP, "wgs2gcj.js"));
} catch (e) {
  WG = {};
}

let pass = 0;
let fail = 0;
const fails = [];
function ok(name, cond, detail) {
  if (cond) {
    pass++;
  } else {
    fail++;
    fails.push(`${name}${detail ? " | " + detail : ""}`);
  }
}
const isNum = (v) => typeof v === "number" && isFinite(v);

// 崩溃网（r188）：断言表达式对 undefined 链式直取 TypeError 崩整门禁（r1710 实锤——崩溃点
// 之后所有断言静默不执行=红清单截断+遮蔽面：探针 co-red 归属失效、r76 回写跳过）。既有
// S5 ok-name pairing 守卫配对（脆弱表达式 try/catch 落为同名红行，8 组既有）只管静态已知
// 点，新断言漏网 throw 无兜底——本网兜未知点：任何漏网 throw 落为「部分红清单+CRASH 红行
// +exit 1」，红行格式「  - 名 | 详情」与尾部汇总同源，探针过滤器照常可用。exit(1) 必须显
// 式——注册监听后 Node 不再默认崩溃退出，漏掉=崩溃态 exit 0 假绿（本轴最危险面，探针实测）。
// 网注册于计数器定义后：其前的 bootstrap 抛错（import/eval 加载段）照旧栈直出——零断言已
// 执行故无遮蔽面，栈本身即诊断。
process.on("uncaughtException", (e) => {
  fail++;
  fails.push("gate: CRASH uncaughtException | " + String(e && e.stack ? e.stack.split("\n")[0] : e));
  console.log(`gate: ${pass} pass / ${fail} fail`);
  console.log("FAIL:");
  for (const f of fails) console.log("  - " + f);
  process.exit(1);
});

// ---- S0 module load ----
ok("S0 map-data exports buildMarkers", typeof MD.buildMarkers === "function");
ok("S0 map-data exports buildRoutes", typeof MD.buildRoutes === "function");
ok("S0 map-data exports gcArc", typeof MD.gcArc === "function");
ok("S0 map-data exports buildTrackLines", typeof MD.buildTrackLines === "function");
ok("S0 map-data exports buildPolylines", typeof MD.buildPolylines === "function");
ok("S0 map-data exports fitView", typeof MD.fitView === "function");
ok(
  "S0 MODE_COLOR contract",
  MD.MODE_COLOR && MD.MODE_COLOR.flight === "#a4452c" && MD.MODE_COLOR.train === "#5b6470" &&
    MD.MODE_COLOR.bus === "#5b6470"
);
// polyline 无独立 alpha 属性：半透明写进 color 的 8 位十六进制（#RRGGBBAA），
// 0xc0 = 192/255 ≈ 0.75——走廊纹理，重复路段经 alpha 叠加自然变深（Strava 热力
// 原理）；前版 0x50/宽 1 虚线在概览下是尘埃毛毯。0.35/0.55 版在第 7 轮城市级真
// 渲染巡查被证伪且查明真机制：自动化窗口对低 alpha 折线「漂白」——0x59/0x8c 两档
// 渲染逐像素相同（走廊笔画洗成近白，与底图路网不可区分，即走廊像素签名 432px vs
// 航线弦 3432px 倒挂 8:1 的真机制，不是对比度不足而是色相消失）；0xc0/0xff 探针
// 分别渲染出清晰暖棕纹理/近实色（alpha 通道活着、中间档被粗量化）。定 0.75：
// 漂白假设下正是探针帧的可读纹理，正确混合假设下 (176,164,145) 暖棕仍明确
// subordinate 于不透明航线——两种真机假设下都成立
ok(
  "S0 TRACK_COLOR contract (8-digit alpha corridor)",
  typeof MD.TRACK_COLOR === "string" && /^#[0-9a-f]{8}$/i.test(MD.TRACK_COLOR) &&
    Math.abs(parseInt(MD.TRACK_COLOR.slice(7), 16) / 255 - 0.75) < 0.02
);
// 走廊纹理层：宽 2 实线低透明（虚线在宽 2 下是粗点尘埃，实线才是平滑走廊）
ok(
  "S0 TRACK_STYLE contract (corridor texture layer)",
  MD.TRACK_STYLE && MD.TRACK_STYLE.width === 2 && MD.TRACK_STYLE.dottedLine === false &&
    !("alpha" in MD.TRACK_STYLE)
);
// 航线额外图层（用户定案 2026-12-13：飞机/火车/巴士线是计划层不该压过实际走过的
// 走廊——前版宽 3 全不透明深砖红是全国最响的层，枢纽处糊成深色乱麻）：宽 2 与走廊
// 同级 + alpha 0xc0 降权（0xc0 是真渲染验证过的最低可用 alpha——0x59/0x8c 低档
// 量化漂白教训）。MODE_COLOR 保持 6 位语义色板，alpha 在 buildRoutes 装配时拼接
ok(
  "S0 ROUTE_STYLE contract (quiet overlay layer)",
  MD.ROUTE_STYLE && MD.ROUTE_STYLE.width === 2 && MD.ROUTE_STYLE.alpha === "c0"
);
// 辉光层已整层撤（第 8 轮巡查定案）：GLOW_EPS=3000m 低频骨架在城市级视野显形为
// 大幅偏移的折角鬼路（自动化窗口低 alpha 漂白把它染成纯白，probe-glow-toggle
// 差分实帧——滤掉 width===6 段白带全消）——热力叠深语义由走廊 0xc0 自身承担，
// bloom 层退役。撤除断言守死出口：常量/构建函数任一回潮门禁红
ok("S0 glow layer removed (constants)", MD.GLOW_COLOR === undefined && MD.GLOW_STYLE === undefined);
ok("S0 glow layer removed (builder)", MD.buildGlowLines === undefined);
// 品牌点标记：圆点皮肤替换默认大头针（cairn/footprint map 同款「点即城市」），
// anchor 0.5/0.5 圆点中心即城市坐标；24px 光晕点（触达面积 16→24 翻倍，重量集中芯）
ok(
  "S0 MARKER_STYLE contract (halo dot 24px)",
  MD.MARKER_STYLE && MD.MARKER_STYLE.iconPath === "/assets/marker-dot.png" &&
    MD.MARKER_STYLE.width === 24 && MD.MARKER_STYLE.height === 24 &&
    MD.MARKER_STYLE.anchor && MD.MARKER_STYLE.anchor.x === 0.5 && MD.MARKER_STYLE.anchor.y === 0.5
);
// 标签式 callout（cairn 风）：象牙纸底 8 位色实底（0xff 全不透明——21 段弧线在
// 标签层下穿行，半透明底让弧线透字，航旅纵横胶囊/Google Maps POI label 同款实底）、
// 无框（borderWidth 0，marker 点描边承担轮廓）、小圆角小字——白底大气泡退役
ok(
  "S0 CALLOUT_STYLE contract (cairn label)",
  MD.CALLOUT_STYLE && MD.CALLOUT_STYLE.bgColor === "#fffdf8ff" &&
    parseInt(MD.CALLOUT_STYLE.bgColor.slice(7), 16) === 0xff &&
    MD.CALLOUT_STYLE.borderWidth === 0 &&
    MD.CALLOUT_STYLE.borderRadius === 3 &&
    MD.CALLOUT_STYLE.padding === 3 &&
    MD.CALLOUT_STYLE.fontSize === 10 &&
    MD.CALLOUT_STYLE.display === "ALWAYS"
);
// 标签错位（重叠城市对）：label 样式字段与 CALLOUT_STYLE 同源（视觉一致），
// anchorX 0 = 盒中心语义水平居中（真渲染探针定案：anchorX 偏移的是文字盒中心，
// 按「-半宽」写会整体左推一个半宽，新加坡左缘裁字根因）、anchorY 14 = marker
// 半高 12 + 2px 间隙（盒顶偏移语义，盒顶距点心=anchorY，探针同场实测）——
// 点下方错位常量错了标签会压点/偏出
ok(
  "S0 LABEL_STYLE contract (below offset)",
  MD.LABEL_STYLE && MD.LABEL_STYLE.anchorX === 0 && MD.LABEL_STYLE.anchorY === 14 &&
    MD.LABEL_STYLE.bgColor === MD.CALLOUT_STYLE.bgColor &&
    MD.LABEL_STYLE.borderWidth === MD.CALLOUT_STYLE.borderWidth &&
    MD.LABEL_STYLE.borderRadius === MD.CALLOUT_STYLE.borderRadius &&
    MD.LABEL_STYLE.padding === MD.CALLOUT_STYLE.padding &&
    MD.LABEL_STYLE.fontSize === MD.CALLOUT_STYLE.fontSize &&
    MD.LABEL_STYLE.textAlign === MD.CALLOUT_STYLE.textAlign &&
    MD.LABEL_STYLE.color === MD.CALLOUT_STYLE.color
);
// 标签文字契约（用户定案 2026-12-13：天数不上图）：labelText 纯城名——「城名 ·
// N天」后缀撤除（地图不回答「住多久」，住多久在统计行与手帖）；点尺寸分级仍吃
// days 编码「住过 vs 路过」；labelHalfWidth 已随 anchorX 盒中心语义退役（真渲染
// 探针实锤 anchorX 偏移盒中心而非盒左上角，-半宽覆写反而整体左推一个半宽致新加坡
// 左缘裁字）——days 缺位与有值同出口，断言不留死出口
ok(
  "S0 labelText contract",
  typeof MD.labelText === "function" && MD.labelHalfWidth === undefined &&
    MD.labelText({ name: "河内", days: 4 }) === "河内" &&
    MD.labelText({ name: "B" }) === "B"
);
// 城市点分级契约（cairn "sized by the days you were there"）：≥4→32 / 2-3→28 /
// 1→24，缺省/非数兜底 24；24px 是触达下限（16px 教训），分级只增不减
ok(
  "S0 sizeForDays tier contract",
  Array.isArray(MD.SIZE_TIERS) && MD.SIZE_TIERS.length === 3 &&
    typeof MD.sizeForDays === "function" &&
    MD.sizeForDays(1) === 24 && MD.sizeForDays(2) === 28 && MD.sizeForDays(3) === 28 &&
    MD.sizeForDays(4) === 32 && MD.sizeForDays(9) === 32 &&
    MD.sizeForDays(0) === 24 && MD.sizeForDays(undefined) === 24
);
// 标记资产真实入库：PNG 魔数 + IHDR 96x96 RGBA（资产缺失时 marker 渲染成空白块；
// 尺寸对 gen_marker.py 契约——96 = 显示 24px 的 4 倍，防手工替换错图幅）
{
  const p = path.join(MP, "assets", "marker-dot.png");
  const b = fs.existsSync(p) ? fs.readFileSync(p) : Buffer.alloc(0);
  ok(
    "S0 marker asset PNG magic",
    b.length > 100 && b.slice(0, 8).toString("hex") === "89504e470d0a1a0a" &&
      b.readUInt32BE(16) === 96 && b.readUInt32BE(20) === 96 && b[25] === 6,
    `${b.length}B`
  );
}
// 经停微点资产真实入库（transit-dot.png，gen_marker.py 同源生成）：PNG 魔数 +
// IHDR 48x48 RGBA——48 = 显示 12px 的 4 倍，防手工替换错图幅
{
  const p = path.join(MP, "assets", "transit-dot.png");
  const b = fs.existsSync(p) ? fs.readFileSync(p) : Buffer.alloc(0);
  ok(
    "S0 transit asset PNG magic",
    b.length > 50 && b.slice(0, 8).toString("hex") === "89504e470d0a1a0a" &&
      b.readUInt32BE(16) === 48 && b.readUInt32BE(20) === 48 && b[25] === 6,
    `${b.length}B`
  );
}
// 经停微点样式契约：12px 无光晕无标签——视觉重量显著低于 24-32px 到访点
// （「住过的地方」与「路过的地方」分层），无 callout/label 保持全页 declutter
ok(
  "S0 TRANSIT_STYLE contract",
  MD.TRANSIT_STYLE && MD.TRANSIT_STYLE.iconPath === "/assets/transit-dot.png" &&
    MD.TRANSIT_STYLE.width === 12 && MD.TRANSIT_STYLE.height === 12 &&
    MD.TRANSIT_STYLE.anchor && MD.TRANSIT_STYLE.anchor.x === 0.5 && MD.TRANSIT_STYLE.anchor.y === 0.5
);
// cityDistanceKm 城市级 haversine 真值对拍：海参崴→符拉迪沃斯托克 ~2.9km（同城
// 异写，别名过滤的活证据）；北京→上海 ~1067km（量级锚，防公式写错数量级）
{
  const HK = MD.cityDistanceKm ? MD.cityDistanceKm({ lat: 43.1332, lng: 131.9113 }, { lat: 43.1155, lng: 131.8855 }) : -1;
  const BJS = MD.cityDistanceKm ? MD.cityDistanceKm({ lat: 39.9042, lng: 116.4074 }, { lat: 31.2304, lng: 121.4737 }) : -1;
  ok(
    "S0 cityDistanceKm truth anchors",
    HK > 2.5 && HK < 3.5 && BJS > 1040 && BJS < 1095,
    `海参崴 ${HK.toFixed(1)}km / 京沪 ${BJS.toFixed(0)}km`
  );
}
// transitCities 过滤契约（夹具直测）：同名端点去重（多段共用一城只记一次）；
// 落 visited 城市 TRANSIT_VISIT_RADIUS_KM 内的端点剔除——0km 同名（金边形态）
// 与 ~29km 异写（海参崴形态）都得滤掉，剩下的才是真经停城；双参缺省退空
{
  const TJ = [
    { mode: "flight", from: { name: "A城", lat: 30, lng: 120 }, to: { name: "B城", lat: 35, lng: 125 } },
    { mode: "flight", from: { name: "A城", lat: 30, lng: 120 }, to: { name: "C城", lat: 20, lng: 110 } },
    { mode: "train", from: { name: "D城", lat: 30.2, lng: 120.2 }, to: { name: "E城", lat: 10, lng: 100 } }
  ];
  const TV = [{ name: "V城", lat: 30, lng: 120 }]; // A城 0km、D城 ~29km 同半径剔除
  const tc = MD.transitCities ? MD.transitCities(TJ, TV) : [];
  const tEmpty = MD.transitCities ? MD.transitCities([], []).length : -1;
  const tUndef = MD.transitCities ? MD.transitCities(undefined, undefined).length : -1;
  ok(
    "S0 transitCities filter contract",
    Array.isArray(tc) &&
      tc.length === 3 && tc.map((e) => e.name).join(",") === "B城,C城,E城" &&
      tEmpty === 0 && tUndef === 0,
    tc.map((e) => e.name).join(",")
  );
}
// buildTransitMarkers id 基线契约：id 从 visited.length 起连续（与 visited 的
// 0..n-1 不冲突，markertap 查 _visited 落空后按 id-base 查 _transit 点名）；
// name 随点走（渐进披露点名数据源）；无 callout/label 字段
{
  const TM = MD.buildTransitMarkers
    ? MD.buildTransitMarkers(
      [{ mode: "flight", from: { name: "X", lat: 1, lng: 1 }, to: { name: "Y", lat: 2, lng: 2 } }],
      [{ name: "V", lat: 50, lng: 50 }]
    )
    : [];
  ok(
    "S0 buildTransitMarkers id base contract",
    TM.length === 2 && TM[0].id === 1 && TM[1].id === 2 &&
      TM[0].name === "X" && TM[1].name === "Y" &&
      TM.every((m) => m.iconPath === "/assets/transit-dot.png" && m.width === 12 && m.height === 12 &&
        m.anchor.x === 0.5 && m.anchor.y === 0.5 && !m.callout && !m.label)
  );
}
// 航线段点名映射契约（bindlinetap 渐进披露的数据源）：routes 装配序 [辉光…轨迹…
// 航线…]（buildPolylines 同源），整包下标减 lineBase 落航线区间才返回段——辉光/
// 轨迹纹理层是背景（点背景不响应），区间外/缺省退 null
{
  const TLJ = [
    { mode: "flight", flight: "CA001", from: { name: "甲", lat: 1, lng: 1 }, to: { name: "乙", lat: 2, lng: 2 } },
    { mode: "train", from: { name: "丙", lat: 3, lng: 3 }, to: { name: "丁", lat: 4, lng: 4 } }
  ];
  const s0 = MD.journeySegmentAtLine ? MD.journeySegmentAtLine(5, 5, TLJ) : null;   // 首段
  const s1 = MD.journeySegmentAtLine ? MD.journeySegmentAtLine(6, 5, TLJ) : null;   // 次段
  const bg = MD.journeySegmentAtLine ? MD.journeySegmentAtLine(2, 5, TLJ) : null;   // 纹理层下标
  const ov = MD.journeySegmentAtLine ? MD.journeySegmentAtLine(7, 5, TLJ) : null;   // 越界
  ok(
    "S0 journeySegmentAtLine contract",
    s0 && s0.flight === "CA001" && s1 && s1.mode === "train" &&
      bg === null && ov === null &&
      MD.journeySegmentAtLine(5, 5, undefined) === null,
    `bg=${JSON.stringify(bg)} ov=${JSON.stringify(ov)}`
  );
}
// wgs2gcj：腾讯地图国内瓦片是 GCJ02 底图，国内 GPS 轨迹不转换整体悬空离街
// （实测中位偏移 579m）。真值断言=北京天安门 WGS 39.9042,116.4074 的标准转换值
ok("S0 wgs2gcj exports", typeof WG.wgs2gcj === "function");
const GBJ = WG.wgs2gcj ? WG.wgs2gcj(39.9042, 116.4074) : [0, 0];
ok(
  "S0 wgs2gcj domestic offset",
  Math.abs(GBJ[0] - 39.905603) < 1e-4 && Math.abs(GBJ[1] - 116.413642) < 1e-4,
  `${GBJ[0].toFixed(6)},${GBJ[1].toFixed(6)}`
);
// 境外豁免三层：境外锚点圆内原样（大阪落 bbox 内，裸 bbox 会给 600m 假偏移）、
// 中国大 bbox 外原样（莫斯科自动豁免）
const GOS = WG.wgs2gcj ? WG.wgs2gcj(34.6937, 135.5023) : [0, 0];
ok("S0 wgs2gcj overseas anchor exempt", GOS[0] === 34.6937 && GOS[1] === 135.5023);
const GMS = WG.wgs2gcj ? WG.wgs2gcj(55.606, 37.288) : [0, 0];
ok("S0 wgs2gcj out-of-bbox passthrough", GMS[0] === 55.606 && GMS[1] === 37.288);

// r140: wgs2gcj 三内部函数簇行为级对账（transformLat/transformLng 多项式+三角级数、
// inOverseasAnchor 境外锚点圆豁免——GCJ02 贴街契约的数学核心，模块只导出 wgs2gcj，
// 内部体此前零行为断言 grep 实证；出口三样张（r-早期 S0 国内偏移/大阪豁免/莫斯科
// bbox 直通）只覆盖三个坐标点，多项式系数/三角级数子项/锚点圆 km 阈值在其他坐标
// 下漂移静默同漂即轨迹离街）。九子面：Lat 常数面（transformLat(0,0)=-100 精确——
// 全子项归零零三角噪声）+Lng 常数面（300 同理）+Lat 三角级数面（(1,2) 实算
// 29.9818... 容差 1e-6——系数级漂移产生 0.1~100 级差远超容差，libm 跨平台 1ulp
// 噪声 2e-16 量级远小于容差）+Lng 三角级数面（(3,1)=438.887... 同理）+x/y 角色
// 非对称面（lat(1,2)≠lat(2,1)——Lat 主导 y 系数 3、Lng 主导 x 系数 1，同参对调
// 即漂）+锚点圆命中面（东京锚纬+0.05≈5.5km true）+未命中面（+0.5≈55.3km false、
// 北京境内 false）+dx 经向 cos 平均纬度缩放+km 阈值边界双咬面（同纬东京锚经度
// +0.44≈39.8km 边界内 true / +0.45≈40.7km 边界外 false——cos 被去除则 0.44×
// 111.32=49km 翻红，km 阈值漂移亦翻红）+多锚点遍历面（符拉迪沃斯托克锚内经度
// +0.2≈18km true——非只查首锚）。注入形：四段提取 OVERSEAS_ANCHORS 定义+三函数
// 体（模块只导出 wgs2gcj，内部体须文本提取 eval），eval (Math)=> 包装传真实
// Math 形参遮蔽（三函数仅依赖 Math 与锚点数组零其他自由变量）；三体特征锚
// sin(y*PI)+40*sin(y/3（Lat y 版唯一）/150*sin(x/12（Lng 150 系数唯一）/for
// const a of（inOA 遍历行——A/B/C 落点在 Lat/Lng 首行、D/EQ 落点在 inOA dx/dy
// 行，均不在锚行，r133/r137 锚行教训内化）。冻结样张 node 实算锁死。
try {
  const wjs = fs.readFileSync(path.join(MP, "wgs2gcj.js"), "utf8");
  if (wjs.split("(20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3)").length - 1 !== 1) throw new Error("Lat 体特征锚计数漂移");
  if (wjs.split("(150 * Math.sin((x / 12) * Math.PI)").length - 1 !== 1) throw new Error("Lng 体特征锚计数漂移");
  if (wjs.split("for (const a of OVERSEAS_ANCHORS)").length - 1 !== 1) throw new Error("inOA 体特征锚计数漂移");
  const wCut = (head, close) => {
    const h = wjs.indexOf(head);
    const j = wjs.indexOf(close, h);
    if (h < 0 || j < 0) throw new Error("提取锚缺失: " + head);
    return wjs.slice(h, j + close.length);
  };
  const wOA = wCut("const OVERSEAS_ANCHORS = [", "];");
  const wInOA = wCut("function inOverseasAnchor(lat, lng) {", "\n}");
  const wLat = wCut("function transformLat(x, y) {", "\n}");
  const wLng = wCut("function transformLng(x, y) {", "\n}");
  const F = eval("((Math) => { " + wOA + " " + wInOA + " " + wLat + " " + wLng + " return { transformLat, transformLng, inOverseasAnchor }; })")(Math);
  let wBad = "";
  const wEps = 1e-6;
  if (F.transformLat(0, 0) !== -100) wBad += "[T1 Lat 常数漂移 got " + F.transformLat(0, 0) + " want -100]";
  if (F.transformLng(0, 0) !== 300) wBad += "[T2 Lng 常数漂移 got " + F.transformLng(0, 0) + " want 300]";
  if (Math.abs(F.transformLat(1, 2) - 29.98183814204033) > wEps) wBad += "[T3 Lat 三角级数漂移 got " + F.transformLat(1, 2) + "]";
  if (Math.abs(F.transformLng(3, 1) - 438.887282074401) > wEps) wBad += "[T4 Lng 三角级数漂移 got " + F.transformLng(3, 1) + "]";
  if (F.transformLat(1, 2) === F.transformLat(2, 1)) wBad += "[T5 x/y 角色非对称漂移 got " + F.transformLat(1, 2) + "/" + F.transformLat(2, 1) + "]";
  if (F.inOverseasAnchor(35.7262, 139.6503) !== true) wBad += "[T6 东京锚内 5.5km 误判 false]";
  if (F.inOverseasAnchor(36.1762, 139.6503) !== false) wBad += "[T7 东京锚外 55.3km 误判 true]";
  if (F.inOverseasAnchor(39.9042, 116.4074) !== false) wBad += "[T8 北京境内误判 true]";
  if (F.inOverseasAnchor(35.6762, 139.6503 + 0.44) !== true) wBad += "[T8a 经向 cos 缩放边界内 39.8km 误判 false——cos 或 111.32 漂移]";
  if (F.inOverseasAnchor(35.6762, 139.6503 + 0.45) !== false) wBad += "[T8b km 阈值边界外 40.7km 误判 true]";
  if (F.inOverseasAnchor(43.1155, 131.8855 + 0.2) !== true) wBad += "[T9 符拉锚内 18km 误判 false——多锚点遍历面]";
  ok("S0 wgs2gcj internal transforms", wBad === "", wBad);
} catch (e) {
  ok("S0 wgs2gcj internal transforms", false, String(e));
}

// r141: 站页 create_trip.py 四辅助函数簇行为级对账（trip_number 文件名→期数、
// save_json UTF-8/LF 无翻译落盘、write_sitemap sitemap.xml 装配、first_paragraph
// 正文首段提取——py 产物生成侧的四个辅助头面。r32 sitemap.xml 是产物级断言（读
// 提交版旧文件），r126 parse_front_matter 是解析侧行为级——四函数体此前零行为
// 断言 grep 实证（test-map.mjs 里四个函数名仅出现在 r127/r128 build_trip/main
// 注入面的 mock lambda 与注释里，r127 注释自证「体不可独立执行、save_json/
// write_sitemap 走 mock 捕获」即本体零咬）。动机——函数逻辑漂移编译期无感且
// r32 产物断言读旧文件静默绿：save_json newline 漂移→未来篇落盘 CRLF（源内注
// 释自证的产品语义：CI --rebuild 回推 LF、本机一跑 CRLF 翻烧饼）；trip_number
// 漂移→下篇期数错（renumber 假名）；write_sitemap 排序/escape/lastmod 漂移→
// sitemap 爬虫面假更新；first_paragraph 漂移→卡片摘要带图块/标题。早轮出口断
// 言 grep 已查无重叠——r126 咬 parse_front_matter 解析面、r32 只比 sitemap.xml
// 存在性）。子面：trip_number 全名大写忽略面（TRIP3.MD→3——re.IGNORECASE 产品
// 语义）+tripn.md/trip.md→null 负样张+目录段穿透面（./sub/trip9.md→9——
// basename 语义）+save_json 双 kw 面（encoding="utf-8"+newline="\n" 恰两个）
// +first_paragraph 图块起跳面（图后第二段提取）+标题/星号清洗面（## 与 * 行剥
// 净）+全空 body 空串面+纯图 body 空串面（剥净后无 clean 段）+write_sitemap
// 装配冻结串（id 升序 sorted/首页 lastmod=max(dates) 站根/空 date lastmod 空/
// &→&amp; escape/尾换行）。注入形：两常量行+四函数体提取经 stdin exec（g 含
// re/os/json/escape/open——open 走 mock 类捕获 write 串与 kw，write_sitemap 的
// sitemap.xml 与 save_json 的 out.json 双落盘全 mock 不触盘；tn 依赖 os.basename、
// ws 依赖 SITE_BASE/escape 均走 g 注入真源）。锚纪律
// （[[anchor-count-extraction-only]]）：头锚+收口（\n\n\ndef PEP8 两空行分节）
// +体特征三元组（tn return int 行/sj json.dump 行/ws max(dates) 行/fp return
// clean 行），体内行不设字面锚——A/B/C/D/EQ 探针落点（TRIP_FILE_PATTERN 常量
// 行/save_json with-open 行/if clean 行/t.get('date','') 行/join(rows) 行）均
// 非体特征锚行（r133/r137 锚行教训内化）。冻结样张 spawnSync 实算全串锁死
// （python sys.stdout.reconfigure utf-8——干跑 cp1252 崩教训；中文样张 \u 转义
// 避免 -c 参数编码面）。探针期如实记录在 commit。
let ctBad = "";
try {
  const ctSrc = fs.readFileSync(path.join(ROOT, "create_trip.py"), "utf8");
  const ctAnchors = {
    "头锚 trip_number": "def trip_number(path):",
    "头锚 save_json": "def save_json(path, data):",
    "头锚 write_sitemap": "def write_sitemap(config):",
    "头锚 first_paragraph": "def first_paragraph(body):",
    "常量 TRIP_FILE_PATTERN": 'TRIP_FILE_PATTERN = re.compile(r"^trip(\\d+)\\.md$", re.IGNORECASE)',
    "常量 SITE_BASE": 'SITE_BASE = "https://tokeiyo929.github.io/travel-articles"',
    "体特征 tn": "return int(m.group(1)) if m else None",
    "体特征 sj": "json.dump(data, f, ensure_ascii=False, indent=2)",
    "体特征 ws": "max(dates)",
    "体特征 fp": "return clean",
  };
  for (const [tag, s] of Object.entries(ctAnchors)) {
    if (ctSrc.split(s).length - 1 !== 1) throw new Error(tag + " 计数漂移");
  }
  const ctLine = (s) => {
    const i = ctSrc.indexOf(s);
    if (i < 0) throw new Error("常量行缺失: " + s);
    return ctSrc.slice(i, ctSrc.indexOf("\n", i) + 1);
  };
  const ctFn = (h) => {
    const i = ctSrc.indexOf(h);
    if (i < 0) throw new Error("头锚缺失: " + h);
    const j = ctSrc.indexOf("\n\n\ndef ", i);
    if (j < 0) throw new Error("收口缺失: " + h);
    return ctSrc.slice(i, j);
  };
  const ctStdin =
    ctLine('TRIP_FILE_PATTERN = ') +
    ctLine('SITE_BASE = ') +
    ["def trip_number(path):", "def save_json(path, data):", "def write_sitemap(config):", "def first_paragraph(body):"]
      .map(ctFn)
      .join("\n") +
    "\n";
  const ctHarness = [
    "import sys, json, re, os, io",
    'sys.stdout.reconfigure(encoding="utf-8")',
    "from html import escape",
    "captured = {}",
    'def _open(p, mode="r", **kw):',
    "    class F:",
    "        def __enter__(self):",
    "            return self",
    "        def __exit__(self, *a):",
    "            return False",
    "        def write(self, s):",
    '            captured.setdefault("bufs", {}).setdefault(p, []).append(s)',
    '    captured["kw"] = (p, kw)',
    "    return F()",
    'g = {"re": re, "os": os, "json": json, "escape": escape, "open": _open}',
    "exec(sys.stdin.read(), g)",
    'g["write_sitemap"]({"trips": [{"id": 2, "link": "trip2.html", "date": "2025-06-01"}, {"id": 1, "link": "trip1.html", "date": "2025-09-15"}, {"id": 3, "link": "a&b.html", "date": ""}]})',
    'g["save_json"]("out.json", {"title": "\\u5c71\\u6cb3\\u624b\\u5e16", "n": 2})',
    'bufs = captured.get("bufs", {})',
    "out = {",
    '  "tn7": g["trip_number"]("trip7.md"),',
    '  "tnU": g["trip_number"]("TRIP3.MD"),',
    '  "tnN": g["trip_number"]("tripn.md"),',
    '  "tnS": g["trip_number"]("./sub/trip9.md"),',
    '  "fp1": g["first_paragraph"]("![x](u)\\n\\n\\u7b2c\\u4e8c\\u6bb5\\u6587\\u5b57"),',
    '  "fp2": g["first_paragraph"]("## \\u6807\\u9898\\n*\\u5f3a\\u8c03*\\u6587\\u5b57\\n\\nB"),',
    '  "fp3": g["first_paragraph"]("\\n\\n  \\n\\n"),',
    '  "fp4": g["first_paragraph"]("![a](b)"),',
    '  "ws": "".join(bufs.get("sitemap.xml", [])),',
    '  "sjKw": {"encoding": captured["kw"][1].get("encoding"), "newline": captured["kw"][1].get("newline")},',
    '  "sjC": "".join(bufs.get("out.json", []))',
    "}",
    'print(json.dumps(out, ensure_ascii=False, separators=(",", ":")))',
  ].join("\n");
  const pr = require("child_process").spawnSync("python", ["-c", ctHarness], { input: ctStdin, encoding: "utf8" });
  if (pr.error) throw new Error("python spawn 失败: " + pr.error.message);
  if (pr.status !== 0)
    throw new Error("py harness exit " + pr.status + ": " + (pr.stderr || "").trim().split("\n").pop());
  const ctGot = pr.stdout.trim();
  const ctWant = '{"tn7":7,"tnU":3,"tnN":null,"tnS":9,"fp1":"第二段文字","fp2":"B","fp3":"","fp4":"","ws":"<?xml version=\\"1.0\\" encoding=\\"UTF-8\\"?>\\n<urlset xmlns=\\"http://www.sitemaps.org/schemas/sitemap/0.9\\">\\n  <url>\\n    <loc>https://tokeiyo929.github.io/travel-articles/</loc>\\n    <lastmod>2025-09-15</lastmod>\\n  </url>\\n  <url>\\n    <loc>https://tokeiyo929.github.io/travel-articles/trip1.html</loc>\\n    <lastmod>2025-09-15</lastmod>\\n  </url>\\n  <url>\\n    <loc>https://tokeiyo929.github.io/travel-articles/trip2.html</loc>\\n    <lastmod>2025-06-01</lastmod>\\n  </url>\\n  <url>\\n    <loc>https://tokeiyo929.github.io/travel-articles/a&amp;b.html</loc>\\n    <lastmod></lastmod>\\n  </url>\\n</urlset>\\n","sjKw":{"encoding":"utf-8","newline":"\\n"},"sjC":"{\\n  \\"title\\": \\"山河手帖\\",\\n  \\"n\\": 2\\n}"}';
  if (ctGot !== ctWant) throw new Error("四函数行为漂移: got " + ctGot.slice(0, 160));
} catch (e) {
  ctBad = e.message;
}
ok("S3 py create_trip helpers", ctBad === "", ctBad);

// r170 判弃存档：create_trip.py 整文件语法面候选撤回——Why-4 翻案实锤。r129
// 卡片组装 harness（S3 py build trip card norm）spawnSync python -c 时
// { input: tplSrc } 把 create_trip.py 整文件 exec 进 namespace，exec 与
// ast.parse 同一 compile 层，语法坏任何位置（锚行外/缩进/漏冒号/括号失配）
// harness exit 1 即红——探针 A（尾部 append def broken(:）红双面实锤既有面
// 已隐性全覆盖。判空教训：既有覆盖分类必须读到**数据流入参**一层（input:
// tplSrc 整文件喂入=语法面隐性咬手），只读断言目的注释把 r129 归"行为面"
// 漏掉了 exec 的语法副作用；grep 'ast|py_compile|语法' 词面判空对 exec 隐性
// 覆盖天然免疫。lint_trip/gen_marker 纯本地工具语法坏跑时即炸有感知，消费差
// 低不入面。基线维持 349/0。

// r142: 站页 gen_marker.py cover/over/chunk 三函数簇行为级对账（圆面积覆盖率
// 4x4 细分抗锯齿、RGBA 自下而上 over 合成、PNG chunk 长度+crc32 装配——
// marker-dot.png/transit-dot.png 双产物的像素级源头，此前只有 S0 marker asset
// PNG magic 产物级断言（魔数+IHDR 96x96 RGBA+尺寸契约）读提交版旧 PNG，「改色/
// 改径重跑可复现同色同径」语义零行为级咬合：合成逻辑漂移（over 次序/alpha 公式/
// 细分计数）只改像素值，S0 尺寸断言照绿静默改图）。子面：cover 全含早退面（(x+1-cx)²+(y+1-cy)²≤r²
// 精确 1.0 分支——四点全入圆）+全空面（远处点细分 16 格全不命中 0.0）+边缘细
// 分面（cEdge=0.5 实算恰 8/16 格命中——4x4 子像素计数的量化面）+cx/cy 形参
// 覆盖面（transit 用 TCX/TCY 传入——默认形参非对称面）+over 零 alpha 归零面
// （a==0 早退三分量全零——除零防护）+纯 src 面（dst 全零 a=1 直通 FILL）+混
// 合加权面（oMix 0.28 上 0.5 底：a=0.64、71.75/30.1875/19.25——alpha 公式
// src_a+dst[3]*(1-src_a) 与 RGB 加权唯一执行点）+dst 非零叠加面（oRing 象牙
// 环压赭红芯 185.84/115.2/92.16）+chunk 装配面（kLen=BE 长度 2+IDAT+ab+
// crc32(tag+data) 掩码尾/kEnd=PNG 规范 IEND 空 data crc ae426082 固定值）。
// 注入形：16 常数行+三函数体经 stdin exec（g 含 struct/zlib；def cover 默认
// 形参 cx=CX,cy=CY 在 def 求值——常数段必排函数体前；kLen/kEnd bytes 走
// .hex() 进 JSON）。锚纪律（[[anchor-count-extraction-only]]）：头锚+收口
// （cover→over 隔注释行、over→rows/chunk→png 顶层标志行——\n\ndef PEP8 两空
// 行定界在 gen_marker 不成立，间隔有注释段）+体特征三元组（cover return
// total / 16.0 行/over 推导式串/chunk crc32 掩码串）+16 常数全值字面锚（
// SIZE/CX/DISP/K/R_CORE/R_RING/R_HALO0/R_HALO1/FILL/RING/HALO_A/TSIZE/TCX/
// TDISP/TK/TR_CORE/TR_RING——顶层管线消费常数不可提取进函数行为面，漂移只
// 能靠全值锚咬，r140 SITE_BASE 同判例）。冻结样张 py 实算全串锁死（cEdge
// 0.5 恰半覆盖、oRing 115.20000000000002 浮点噪声原样进冻结串；kEnd IEND
// crc ae426082 是 PNG 规范固定值）。探针落点（return 1.0 早退行/total += 1
// 细分计数行/c = struct.pack 长度行/a = src_a 加权行）grep 实证全唯一且非
// 锚行。探针期如实记录在 commit。
let gmBad = "";
try {
  const gmSrc = fs.readFileSync(path.join(ROOT, "gen_marker.py"), "utf8");
  const gmAnchors = {
    "头锚 cover": "def cover(x, y, r, cx=CX, cy=CY):",
    "头锚 over": "def over(dst, src_a, src_rgb):",
    "头锚 chunk": "def chunk(tag, data):",
    "常数 SIZE": "SIZE = 96",
    "常数 CX": "CX = CY = SIZE / 2.0",
    "常数 DISP": "DISP = 24.0",
    "常数 K": "K = SIZE / DISP",
    "常数 R_CORE": "R_CORE = 6.0 * K",
    "常数 R_RING": "R_RING = 7.5 * K",
    "常数 R_HALO0": "R_HALO0 = 8.0 * K",
    "常数 R_HALO1": "R_HALO1 = 12.0 * K",
    "常数 FILL": "FILL = (164, 69, 44)",
    "常数 RING": "RING = (242, 234, 216)",
    "常数 HALO_A": "HALO_A = 0.28",
    "常数 TSIZE": "TSIZE = 48",
    "常数 TCX": "TCX = TCY = TSIZE / 2.0",
    "常数 TDISP": "TDISP = 12.0",
    "常数 TK": "TK = TSIZE / TDISP",
    "常数 TR_CORE": "TR_CORE = 3.0 * TK",
    "常数 TR_RING": "TR_RING = 4.5 * TK",
    "体特征 cover": "return total / 16.0",
    "体特征 over": "(src_rgb[i] * src_a + dst[i] * dst[3] * (1 - src_a)) / a for i in range(3)",
    "体特征 chunk": "zlib.crc32(tag + data) & 0xFFFFFFFF",
  };
  for (const [tag, s] of Object.entries(gmAnchors)) {
    if (gmSrc.split(s).length - 1 !== 1) throw new Error(tag + " 计数漂移");
  }
  const gmLine = (s) => {
    const i = gmSrc.indexOf(s);
    if (i < 0) throw new Error("常数行缺失: " + s);
    return gmSrc.slice(i, gmSrc.indexOf("\n", i) + 1);
  };
  const gmFn = (h, t) => {
    const i = gmSrc.indexOf(h);
    if (i < 0) throw new Error("头锚缺失: " + h);
    const j = gmSrc.indexOf(t, i);
    if (j < 0) throw new Error("收口缺失: " + h);
    let seg = gmSrc.slice(i, j);
    if (!seg.endsWith("\n")) seg += "\n";
    return seg;
  };
  const gmStdin =
    ["SIZE = 96", "CX = CY", "DISP = 24", "K = SIZE", "R_CORE = ", "R_RING = ", "R_HALO0 = ", "R_HALO1 = ",
     "FILL = ", "RING = (242", "HALO_A = ", "TSIZE = 48", "TCX = TCY", "TDISP = 12", "TK = TSIZE",
     "TR_CORE = ", "TR_RING = "].map(gmLine).join("") +
    gmFn("def cover", "\n\n# 自下而上") + gmFn("def over", "\n\nrows") + gmFn("def chunk", "\n\npng") + "\n";
  const gmHarness = [
    "import sys, json, struct, zlib",
    'sys.stdout.reconfigure(encoding="utf-8")',
    "exec(sys.stdin.read())",
    "out = {",
    '  "cIn": cover(48, 48, 24.0),',
    '  "cOut": cover(0, 0, 0.5),',
    '  "cCore": cover(41, 48, 7.0),',
    '  "cEdge": cover(55, 48, 7.6),',
    '  "cTrans": cover(20, 20, 10.5, cx=24.0, cy=24.0),',
    '  "oZero": list(over((0.0, 0.0, 0.0, 0.0), 0.0, (164, 69, 44))),',
    '  "oPure": list(over((0.0, 0.0, 0.0, 0.0), 1.0, (164, 69, 44))),',
    '  "oMix": list(over((0.0, 0.0, 0.0, 0.5), 0.28, (164, 69, 44))),',
    '  "oRing": list(over((164.0, 69.0, 44.0, 1.0), 0.28, (242, 234, 216))),',
    '  "kLen": chunk(b"IDAT", b"ab").hex(),',
    '  "kEnd": chunk(b"IEND", b"").hex()',
    "}",
    'print(json.dumps(out, ensure_ascii=False, separators=(",", ":")))',
  ].join("\n");
  const gp = require("child_process").spawnSync("python", ["-c", gmHarness], { input: gmStdin, encoding: "utf8" });
  if (gp.error) throw new Error("python spawn 失败: " + gp.error.message);
  if (gp.status !== 0)
    throw new Error("py harness exit " + gp.status + ": " + (gp.stderr || "").trim().split("\n").pop());
  const gmGot = gp.stdout.trim();
  const gmWant =
    '{"cIn":1.0,"cOut":0.0,"cCore":1.0,"cEdge":0.5,"cTrans":1.0,"oZero":[0.0,0.0,0.0,0.0],"oPure":[164.0,69.0,44.0,1.0],' +
    '"oMix":[71.75,30.1875,19.25,0.64],"oRing":[185.84,115.20000000000002,92.16,1.0],' +
    '"kLen":"00000002494441546162a3a1e728","kEnd":"0000000049454e44ae426082"}';
  if (gmGot !== gmWant) throw new Error("三函数行为漂移: got " + gmGot.slice(0, 160));
} catch (e) {
  gmBad = e.message;
}
ok("S3 py gen_marker render core", gmBad === "", gmBad);

// r143: 站页 lint_trip.py 全模块 lint()/main() 行为级对账（写作门禁脚本本体
// ——12 规则正则与阈值判定此前零行为断言（r41 仅 README 示例级提及），规则
// 漂移=lint 假绿放走坏稿/假红拒收好稿）。子面：front-matter 五键缺失 ERROR
// 面+excerpt 超三句 WARN 面+禁词 R2 逐行 ERROR 面（原始文件行号≠段行号）+
// 钟点 R3 引号窗豁免面（「8点30分」在 [-8:] 引号窗内跳过——唯一执行点）+
// ；并列 R4 面+图片不存在 ERROR 面+图注感叹号 R6 面+小节均质 R8 薄段面+
// 人在场 R9 面（0% 触发 vs 100% 清稿不触发——ACTION 正则遍历双分支）+
// H2 子节行 flush 边界面（「## 子题」被 flush 前缀元组吃掉不入正文段且不被
// ^# (.+) 误吃成 H1——para_lengths 冻结 [24] 即此边界的量化证据）+括号
// 翻译 R7 配额面（4 个逐个 WARN 超 3 配额）+punch 金句判据面+main 退出码
// 三态面（ERROR→1/清稿→0/无参→2）。注入形：全模块源码+样张尾经 stdin exec
// （g 注入 __name__=lt_sandbox 隔 __main__ 守卫、__file__ 落 mkdtemp 空
// dir——REPO 媒体存在性检查确定性化不依赖真实 repo 根；print/sys 双补丁吃
// main 退出码；样张串走 JSON.stringify 进 payload 避转义坑）。stdin 走
// buffer.read().decode("utf-8")——-I 下 locale cp1252，text 层读中文
// mojibake 进 BANNED/文案即假样张（r142 注入形无中文故未暴露此步）。锚纪
// 律：20 锚全唯一（三 def 头+__main__ 守卫+CLOCK/PAREN_TRANS/ACTION 正则
// 全值+BANNED 两行全值+五键元组+exc 句数+引号窗+金句判据+punches>5/
// dash_tails>2/；>=2/trans>3/thin>=3/ratio<0.5 六阈值判据——阈值行为面
// 只取边界样张，漂移靠锚咬，r140/r142 同判例），体内行零字面锚。冻结样张
// py -I 实算全串锁死（A 八报 ERROR/WARN 混排、B 清稿零报、C 括号翻译四连
// WARN 超配额；sections/prose/punch/presence/per_section/para_lengths 五
// info 键全冻结）。新教训（探针突变必须翻转谓词再判红绿）：首轮 B 探针
// 删 flush 前缀元组 "#" 零输出——样张无 H2 子节行，删前缀对三样张零影响，
// 谓词根本没翻转折成假绿；修法样张 A 增「## 子题」行，补 H2 flush 边界
// 真子面后 B 才有翻转语义。探针落点（R2 标题跳过行/正文过滤元组行/ERROR
// 判行/thin 计数行/ACTION 遍历行）grep 实证全唯一且非锚行。
let ltBad = "";
try {
  const ltSrc = fs.readFileSync(path.join(ROOT, "lint_trip.py"), "utf8");
  const ltAnchors = {
    "头锚 fail": "def fail(msgs, level, line, msg):",
    "头锚 lint": "def lint(path):",
    "头锚 main": "def main():",
    "守卫 __main__": '__name__ == "__main__"',
    "常数 CLOCK": 'CLOCK = re.compile(r"\\d{1,2}[点时]\\d{1,2}分|\\d{1,2}点(?!前|后|的)|\\d{1,2}:\\d{2}")',
    "常数 PAREN_TRANS": 'PAREN_TRANS = re.compile(r"[A-Za-zА-Яа-яЁё]{2,}（[^）]{1,14}）")',
    "常数 ACTION": "ACTION = re.compile(",
    "BANNED 行一": '"美哭了", "太治愈", "治愈系", "绝绝子", "人间值得", "此生必去",',
    "BANNED 行二": '"非常漂亮", "充满了烟火气", "打卡圣地", "不虚此行", "流连忘返",',
    "五键元组": '("title", "date", "location", "cover", "spots", "excerpt")',
    "excerpt 句数": 'exc.count("。") + exc.count("！") + exc.count("？") > 3',
    "引号窗": '「" in p[:hit.start()][-8:] or',
    "金句判据": "if len(s) <= 16 and len([c for c in clauses if c.strip()]) <= 2:",
    "punch 阈值": "if len(punches) > 5:",
    "dash 阈值": "if len(dash_tails) > 2:",
    "；阈值": 'if p.count("；") >= 2:',
    "trans 阈值": "if len(trans) > 3:",
    "thin 阈值": "if thin >= 3:",
    "ratio 阈值": "if ratio < 0.5:",
  };
  for (const [tag, s] of Object.entries(ltAnchors)) {
    if (ltSrc.split(s).length - 1 !== 1) throw new Error(tag + " 计数漂移");
  }
  const ltSA = "---\ntitle: 试帖\ndate: 2026-01-01\nlocation: somewhere\ncover: cover.jpg\nspots: a\n---\n\n# 美哭了打卡\n美哭了这一段。8点30分出发。\n一段；有；两处。\n## 子题\n\n# 二节\n![注！](missing.jpg)\n\n# 三节\n";
  const ltSB = "---\ntitle: 清帖\ndate: 2026-01-02\nlocation: 城南\ncover: cover.jpg\nspots: a, b\nexcerpt: 一。二。三。\n---\n\n# 第一节\n我走进巷口，尝了一碗热汤。汤很烫。\n我坐下来拆开一笼小笼包，慢慢吃完，汤底也喝得干净。\n\n# 第二节\n我举着相机拍了很久，把晚霞收进镜头里。\n我拎着袋子挤出人群，走了三站才回到住处，鞋底磨得发热。\n";
  const ltSC = "---\ntitle: 边界\ndate: 2026-01-03\nlocation: x\ncover: cover.jpg\nspots: a\nexcerpt: 一。二。三。四。\n---\n\n# 边界节\n我买了早餐，尝了咖啡。钟点「8点30分」在引号里跳过。\nAlpha（英文注）与 Beta（二注）与 Gamma（三注）与 Delta（四注）都是括号翻译。\n";
  const ltTail = [
    "import os, json, tempfile, types",
    "SA = " + JSON.stringify(ltSA),
    "SB = " + JSON.stringify(ltSB),
    "SC = " + JSON.stringify(ltSC),
    "def put(tag, text):",
    "    p = os.path.join(tempfile.mkdtemp(), tag + \".md\")",
    "    f = open(p, \"w\", encoding=\"utf-8\", newline=\"\\n\")",
    "    f.write(text)",
    "    f.close()",
    "    return p",
    "pa = put(\"sa\", SA)",
    "pb = put(\"sb\", SB)",
    "pc = put(\"sc\", SC)",
    "ma, ia = lint(pa)",
    "mb, ib = lint(pb)",
    "mc, ic = lint(pc)",
    "_print = print",
    "print = lambda *a, **k: None",
    "_sv = lambda argv: types.SimpleNamespace(argv=argv, stdout=types.SimpleNamespace(reconfigure=lambda *a, **k: None))",
    "sys = _sv([\"lint_trip.py\", pa])",
    "e1 = main()",
    "sys = _sv([\"lint_trip.py\", pb])",
    "e2 = main()",
    "sys = _sv([\"lint_trip.py\"])",
    "e3 = main()",
    "out = {\"a\": {\"msgs\": [[lv, ln, m] for lv, ln, m in ma], \"info\": ia},",
    "       \"b\": {\"msgs\": [[lv, ln, m] for lv, ln, m in mb], \"info\": ib},",
    "       \"c\": {\"msgs\": [[lv, ln, m] for lv, ln, m in mc], \"info\": ic},",
    "       \"ec\": [e1, e2, e3]}",
    "_print(json.dumps(out, ensure_ascii=False, separators=(\",\", \":\")))",
  ].join("\n");
  const ltStdin = ltSrc + "\n\n# ---- r143 gate tail ----\n" + ltTail;
  const ltHarness = [
    "import sys, os, tempfile",
    "sys.stdout.reconfigure(encoding=\"utf-8\")",
    "d = tempfile.mkdtemp()",
    "g = {\"__name__\": \"lt_sandbox\", \"__file__\": os.path.join(d, \"lint_trip.py\")}",
    "exec(sys.stdin.buffer.read().decode(\"utf-8\"), g)",
  ].join("\n");
  const lr = require("child_process").spawnSync("python", ["-I", "-c", ltHarness], { input: ltStdin, encoding: "utf8" });
  if (lr.error) throw new Error("python spawn 失败: " + lr.error.message);
  if (lr.status !== 0)
    throw new Error("py harness exit " + lr.status + ": " + (lr.stderr || "").trim().split("\n").pop());
  const ltGot = lr.stdout.trim();
  const ltWant = `{"a":{"msgs":[["ERROR",1,"front-matter 缺 excerpt"],["ERROR",10,"禁词「美哭了」"],["WARN",11,"钟点式表述「8点30分」（…段。8点30分出发…）→ 换清晨/正午/入夜"],["WARN",11,"一段内 2 处「；」并列（美哭了打卡）——拆句"],["ERROR",15,"图片不存在 missing.jpg"],["WARN",15,"图注带感叹号：注！"],["WARN",0,"3 个小节只有 ≤2 个正文段——小节均质/流水账结构（trip1 每节约 3-5 段）"],["WARN",0,"人在场占比 0%（0/1）——静物段太多，加回'我做了什么'"]],"info":{"sections":["美哭了打卡","二节","三节"],"prose":1,"punch":1,"presence":"0%","per_section":"美哭了打卡=0 · 二节=1 · 三节=0","para_lengths":[24]}},"b":{"msgs":[],"info":{"sections":["第一节","第二节"],"prose":2,"punch":0,"presence":"100%","per_section":"第一节=0 · 第二节=0","para_lengths":[43,47]}},"c":{"msgs":[["WARN",1,"excerpt 超过 3 句"],["WARN",12,"括号翻译「Alpha（英文注）」——全文配额 3，当前 4"],["WARN",12,"括号翻译「Beta（二注）」——全文配额 3，当前 4"],["WARN",12,"括号翻译「Gamma（三注）」——全文配额 3，当前 4"],["WARN",12,"括号翻译「Delta（四注）」——全文配额 3，当前 4"]],"info":{"sections":["边界节"],"prose":1,"punch":0,"presence":"100%","per_section":"边界节=0","para_lengths":[77]}},"ec":[1,0,2]}`;
  if (ltGot !== ltWant) throw new Error("lint 行为漂移: got " + ltGot.slice(0, 160));
} catch (e) {
  ltBad = e.message;
}
ok("S3 py lint_trip rules", ltBad === "", ltBad);

// r145: 站页 pull_trackpoints_all.py 三函数簇+main 管线行为级对账（haversine 球面
// 距/radial_decimate 锚点式径向抽稀/dp_simplify 度平面 Douglas-Peucker + 去重→双
// 抽稀→落盘装配主链——materials/tracks/tracks_all.json 轨迹产物的数学源头，此前
// 零行为断言 grep 实证：r16 预算门只数产物点数、823 轨迹消费门只咬 buildTrackLines
// 侧；抽稀数学漂移（haversine 半径/三角项/radial 阈值方向/dp eps² 判定/keep 置位）
// 只改抽得密或稀，产物级门照绿静默改轨；main 管线（同秒同位去重键/dedup<2 与
// final<2 双守卫/kept_raw 计数/四行 print/json.dump ensure_ascii+separators 落盘
// 契约）同样零咬）。子面：hv 零距精确 0.0+hv 三样张绝对值容差面（1° 纬/经
// ≈111194.92664455874m、跨纬经样张 139688.6345468666m——1e-6 容差远大于 libm
// 1ulp 噪声 2e-16、远小于系数级漂移；kv 自比恒真教训：near(hv(x),kv[0]) 拿同一
// 次调用自比是永真式，绝对值必须冻字面量）+rd 空表/≤2 浅拷贝面（o is not inp——
// 返回新列表非原引用）+rd1 全塌空表面（簇内全 <40 返回 [] 非 [首点]——「至少
// 留一点」直觉假设实算推翻：anchor 只赋值不入 keep，尾补守卫在空 keep 上不触发）
// +rd2 跨锚步进面（p0 首点永不出 keep，p1/p2/p3 依次出圈入列）+rd4 阈值边缘面
// （q3 恰 51cm>40 入列）+dp 单点浅拷贝/≤2 直通/共线中点剔除/拐角 eps 双态（2.0
// 度塌 2 点 vs 0.0005 度留 3 点）/负向中点（px 取负域）/端点恰线中点（t=0.5
// clamp 边缘）/五点全留面（eps 0.0002 二级递归实算全 True）+main 三场景面（m1
// 五点同秒同位去重 4（12:00:00.500/.900 同秒键 [:19] 碰撞）→radial 全过→dp 全
// 留 final 3、days points round 4 位、generated +08:00 秒级格式、dumpKw
// ensure_ascii false+separators 紧凑、open r/w+utf-8 双记录、makedirs
// materials/tracks、四行 print 全串（getsize 桩 8192//1024=8KB）；m2 全簇半径内
// days_with_motion=0 产空 days（kept_raw=3 final=0 分离面）；m3 单点 dedup<2
// 守卫跳过 final=0）。注入形：四段提取（haversine→radial→dp→main，psycopg/
// argparse 顶层 import 不入提取段）经 stdin exec——buffer.read().decode utf-8
// （-I 下 locale cp1252，中文 docstring text 层读 mojibake 即假源码，r143 教训）；
// g 白名单 math/datetime/CST 真源+os/json/open/print/argparse/fetch_days mock
// （open 走 _F 上下文管理器捕获双记录、json.load 走 CACHE 桩、print 走 PRINTS
// 捕获、getsize 恒 8192→8KB、fetch_days 置雷防缓存分支误走网络）。锚纪律：14 锚
// 全唯一（四 def 头+fetch_days/__main__ 收口+体特征六（hv 半径/radial 内层阈值
// 行/dp clamp 行/dp 接受行/去重键 ts 键/输出 round 推导式）+OUT/RAW_CACHE 常数
// 全值——路径漂移不触发行为面只能锚咬，r140 SITE_BASE 同判例），体内行零字面锚。
// 探针落点（hv 三角首项/radial anchor 初始化/dp keep 置位/main kept_raw 计数/EQ
// return 半径 int→float）grep -F 实证全唯一且全非锚行——D 首选 dedup<2 守卫突变
// <1 谓词不翻转弃落（m3 单点仍走 len<2 同途守卫语义）。探针期如实记录在 commit。
{
  let ptBad = "", ptJ = null;
  try {
    const ptSrc = fs.readFileSync(path.join(ROOT, "pull_trackpoints_all.py"), "utf8");
    const ptAnchors = {
      "头锚 haversine": "def haversine(a, b):",
      "头锚 radial": "def radial_decimate(pts, radius_m):",
      "头锚 dp": "def dp_simplify(pts, eps_deg):",
      "头锚 main": "def main():",
      "收口 fetch_days": "def fetch_days():",
      "收口 __main__": 'if __name__ == "__main__":',
      "体 hv 半径": "return 6371000",
      "体 radial 内层": "if haversine((anchor[0], anchor[1]), (p[0], p[1])) >= radius_m:",
      "体 dp clamp": "t = max(0.0, min(1.0,",
      "体 dp 接受": "if idx >= 0 and max_d2 > eps2:",
      "体 去重键": "ts.astimezone(CST).isoformat()[:19]",
      "体 输出 round": "[[round(p[0], 4), round(p[1], 4)] for p in pts]",
      "常数 OUT": 'OUT = "materials/tracks/tracks_all.json"',
      "常数 RAW_CACHE": 'RAW_CACHE = "materials/tracks/_raw_days_cache.json"',
    };
    const ptMiss = [];
    for (const [k, s] of Object.entries(ptAnchors)) {
      if (ptSrc.split(s).length - 1 !== 1) ptMiss.push(k + "(x" + (ptSrc.split(s).length - 1) + ")");
    }
    if (ptMiss.length) throw new Error("锚漂移: " + ptMiss.join(", "));
    const ptSeg = (a, b) => {
      const i = ptSrc.indexOf(a);
      const j = ptSrc.indexOf(b, i + a.length);
      if (i < 0 || j < 0) throw new Error("段缺失 " + a);
      return ptSrc.slice(i, j);
    };
    const ptStdin = [
      ptSeg("def haversine(a, b):", "\ndef radial_decimate"),
      ptSeg("def radial_decimate(pts, radius_m):", "\ndef dp_simplify"),
      ptSeg("def dp_simplify(pts, eps_deg):", "\ndef fetch_days"),
      ptSeg("def main():", "\nif __name__"),
    ].join("\n");
    if (!ptStdin.endsWith("\n")) ptStdin += "\n";
    const ptHarness = [
      "import sys, json, math, re",
      "import os as _os",
      "from datetime import datetime, timedelta, timezone",
      "CST = timezone(timedelta(hours=8))",
      "ARGS = [None]; CACHE = [None]; JDUMP = []; OPENREC = []; MK = []; PRINTS = []",
      "class _F:",
      "    def __enter__(self): return self",
      "    def __exit__(self, *a): return False",
      "class _P:",
      "    exists = staticmethod(lambda p: True)",
      "    dirname = staticmethod(_os.path.dirname)",
      "    getsize = staticmethod(lambda p: 8192)",
      "class _O:",
      "    path = _P",
      "    @staticmethod",
      "    def makedirs(d, exist_ok=False): MK.append(d)",
      "class _AParser:",
      "    def __init__(self, *a, **k): pass",
      "    def add_argument(self, *a, **k): pass",
      "    def parse_args(self): return ARGS[0]",
      "class _APM:",
      "    ArgumentParser = _AParser",
      "class _J:",
      "    @staticmethod",
      "    def load(*a): return CACHE[0]",
      "    @staticmethod",
      "    def dump(o, f, **kw): JDUMP.append([o, kw])",
      "def _boom(*a, **k): raise RuntimeError('fetch_days called')",
      "def _open(p, mode='r', encoding=None, newline=None):",
      "    OPENREC.append([p, mode, encoding, newline]); return _F()",
      "def _print(*a, **k): PRINTS.append(' '.join(str(x) for x in a))",
      "g = {'math': math, 'datetime': datetime, 'CST': CST, 'os': _O, 'json': _J,",
      "     'open': _open, 'print': _print, 'argparse': _APM, 'fetch_days': _boom,",
      "     'OUT': 'materials/tracks/tracks_all.json',",
      "     'RAW_CACHE': 'materials/tracks/_raw_days_cache.json'}",
      'exec(sys.stdin.buffer.read().decode("utf-8"), g)',
      "hv, rd, dp, mn = g['haversine'], g['radial_decimate'], g['dp_simplify'], g['main']",
      "out = {}",
      "out['hv0'] = hv((39.9, 116.4), (39.9, 116.4)) == 0.0",
      "out['hv1'] = abs(hv((0, 0), (1, 0)) - 111194.92664455874) <= 1e-6",
      "out['hv2'] = abs(hv((0, 0), (0, 1)) - 111194.92664455874) <= 1e-6",
      "out['hv3'] = abs(hv((40, 116), (41, 117)) - 139688.6345468666) <= 1e-6",
      "p0 = (31.2, 121.5); p1 = (31.2005, 121.5); p2 = (31.201, 121.5); p3 = (31.2015, 121.5)",
      "q3 = (31.20051, 121.5); q = (31.20001, 121.5); q2 = (31.20002, 121.5)",
      "out['rd0e'] = rd([], 40) == []",
      "inp1 = [p0]; o1 = rd(inp1, 40)",
      "out['rd0s'] = (o1 == [p0]) and (o1 is not inp1)",
      "inp2 = [p0, p1]; o2 = rd(inp2, 40)",
      "out['rd0p'] = (o2 == [p0, p1]) and (o2 is not inp2)",
      "out['rd1'] = rd([p0, q, q2], 40) == []",
      "out['rd2'] = rd([p0, p1, p2, p3], 40) == [p1, p2, p3]",
      "out['rd4'] = rd([p0, p1, q3], 40) == [p1, q3]",
      "inp3 = [p0]; o3 = dp(inp3, 0.0005)",
      "out['dp0c'] = (o3 == [p0]) and (o3 is not inp3)",
      "out['dp0p'] = dp([p0, p1], 0.0005) == [p0, p1]",
      "out['dp1'] = dp([(0, 0), (1, 0), (2, 0)], 0.0005) == [(0, 0), (2, 0)]",
      "out['dp2a'] = len(dp([(0, 0), (1, 1), (2, 0)], 2.0)) == 2",
      "out['dp2b'] = len(dp([(0, 0), (1, 1), (2, 0)], 0.0005)) == 3",
      "out['dp3a'] = len(dp([(0, 0), (-1, 0), (1, 0)], 0.0005)) == 3",
      "out['dp3b'] = dp([(0, 0), (0.5, 0), (1, 0)], 0.0005) == [(0, 0), (1, 0)]",
      "zz = [(0, 0), (0.0005, 0), (0, 0.0005), (0.0005, 0.0006), (0, 0.001)]",
      "out['dp4'] = dp(zz, 0.0002) == zz",
      "def ns(): return type('NS', (), {'radius_m': 40.0, 'dp_deg': 0.0005, 'refresh': False})()",
      "def run_main():",
      "    ARGS[0] = ns()",
      "    PRINTS.clear(); OPENREC.clear(); MK.clear(); JDUMP.clear()",
      "    mn()",
      "CACHE[0] = {'raw_total': 5, 'days': {'2025-05-01': [",
      "  [0, 0, '2025-05-01T12:00:00.500+08:00'],",
      "  [0.0008, 0, '2025-05-01T12:00:30.700+08:00'],",
      "  [1.0, 1.0, '2025-05-01T13:00:00.000+08:00'],",
      "  [1.0009, 1.0, '2025-05-01T13:00:40.000+08:00'],",
      "  [0, 0, '2025-05-01T12:00:00.900+08:00']]}}",
      "run_main()",
      "doc = JDUMP[0][0]",
      "out['m1'] = {",
      "  'gen': bool(re.match(r'^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\+08:00$', doc['generated'])),",
      "  'source': doc['source'], 'params': doc['params'],",
      "  'days': [[d['date'], d['points']] for d in doc['days']],",
      "  'dumpKw': JDUMP[0][1], 'open': [r[:] for r in OPENREC], 'mk': MK[:], 'p': PRINTS[:]}",
      "CACHE[0] = {'raw_total': 3, 'days': {'2025-05-01': [",
      "  [31.2, 121.5, '2025-05-01T12:00:00+08:00'],",
      "  [31.20001, 121.5, '2025-05-01T12:00:20+08:00'],",
      "  [31.20002, 121.5, '2025-05-01T12:00:40+08:00']]}}",
      "run_main()",
      "out['m2'] = {'days': list(JDUMP[0][0]['days']), 'p': PRINTS[:]}",
      "CACHE[0] = {'raw_total': 1, 'days': {'2025-05-02': [[31.2, 121.5, '2025-05-02T12:00:00+08:00']]}}",
      "run_main()",
      "out['m3'] = {'days': list(JDUMP[0][0]['days']), 'p': PRINTS[:]}",
      "print(json.dumps({'flags': {k: out[k] for k in out if not k.startswith('m')}, 'm1': out['m1'], 'm2': out['m2'], 'm3': out['m3']}, ensure_ascii=False, separators=(',', ':')))",
    ].join("\n");
    const pr = require("child_process").spawnSync("python", ["-I", "-c", ptHarness], { input: ptStdin, encoding: "utf8" });
    if (pr.status !== 0) throw new Error("py 退出 " + pr.status + ": " + (pr.stderr || "").trim().split("\n").slice(-6).join(" | "));
    ptJ = JSON.parse((pr.stdout || "").trim());
  } catch (e) {
    ptBad = e.message;
  }
  const ptFw = '{"hv0":true,"hv1":true,"hv2":true,"hv3":true,"rd0e":true,"rd0s":true,"rd0p":true,"rd1":true,"rd2":true,"rd4":true,"dp0c":true,"dp0p":true,"dp1":true,"dp2a":true,"dp2b":true,"dp3a":true,"dp3b":true,"dp4":true}';
  const ptM1w = '{"gen":true,"source":"neon track_points (TrackRecorder) full pull","params":{"radius_m":40,"dp_deg":0.0005},"days":[["2025-05-01",[[0.0008,0],[1,1],[1.0009,1]]]],"dumpKw":{"ensure_ascii":false,"separators":[",",":"]},"open":[["materials/tracks/_raw_days_cache.json","r","utf-8",null],["materials/tracks/tracks_all.json","w","utf-8",null]],"mk":["materials/tracks"],"p":["loaded raw cache: 5 rows / 1 days","rows(raw)=5 dedup=4 days_with_motion=1","kept_raw_days_points=4 final_points=3","materials/tracks/tracks_all.json: 8 KB"]}';
  const ptM2w = '{"days":[],"p":["loaded raw cache: 3 rows / 1 days","rows(raw)=3 dedup=3 days_with_motion=0","kept_raw_days_points=3 final_points=0","materials/tracks/tracks_all.json: 8 KB"]}';
  const ptM3w = '{"days":[],"p":["loaded raw cache: 1 rows / 1 days","rows(raw)=1 dedup=1 days_with_motion=0","kept_raw_days_points=0 final_points=0","materials/tracks/tracks_all.json: 8 KB"]}';
  ok("S3 py pull_trackpoints_all run", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.flags) === ptFw, ptBad || "flags=" + (ptJ ? JSON.stringify(ptJ.flags) : "null"));
  ok("S3 py pull_trackpoints_all m1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m1) === ptM1w, ptBad || "m1=" + (ptJ ? JSON.stringify(ptJ.m1) : "null"));
  ok("S3 py pull_trackpoints_all m2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m2) === ptM2w, ptBad || "m2=" + (ptJ ? JSON.stringify(ptJ.m2) : "null"));
  ok("S3 py pull_trackpoints_all m3", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m3) === ptM3w, ptBad || "m3=" + (ptJ ? JSON.stringify(ptJ.m3) : "null"));
}

// r146: 站页 pull_trackpoints_all.py fetch_days 网络侧行为级对账（id 游标分块续传
// + 3 次重试 + 日期切分——Neon 池器对 27 万行长流中途 SSL EOF 的产品级妥协在此
// 函数，r145 只咬抽稀数学与 main 落盘侧，网络半边此前零断言 grep 实证：SQL 分块
// WHERE 游标推进漂移→漏行/重拉、重试计数漂移→半途 raise 丢整轨、日期切分漂移→
// 按行假多日/跨 chunk 同日误切分→轨迹假断、connect kwargs 漂移→短连接超时契约
// 失守，全部产物级门照绿静默假数据）。子面：fd1 happy 单块+游标推进双 exec
// （(0,20000)→(2,20000)、raw 2、单 print）+fd2 日期切分双键（23:00/次日 01:00
// 按 CST date 切）+fd3 重试后成功（exec 4→重试同 last_id→(2,20000)、retry 1/3
// print 全串、connN 3）+fd4 三连失败重试耗尽 raise（异常串面+exec 3 条+2 条
// retry print）+fd5 空表终态（[[],0] 单 exec 零 print）+fd6 跨 chunk 同日续传不
// 切分（4 点一 date、游标 0/2/4 三连——同日跨 chunk 聚合进同键非按行切分）+fd7
// connect kwargs 三全值（connect_timeout 30/keepalives 1/keepalives_idle 20——
// 短连接长超时参数契约）。注入形：fetch_days 单段提取经 stdin exec——buffer
// .read().decode utf-8（-I 下 locale cp1252，r143 教训）；g 白名单 psycopg mock
// （_OpErr 自类隔离 except 语义、SCRIPTQ 逐次执行消费、OPREC 先记后抛防 exec
// 漏记、fetchall 只在 rows 步有值）+URL 伪串防真凭据入测+CST 真源+print 捕获。
// 锚纪律：4 锚全唯一（def 头+main 收口+SQL WHERE 行+日期切分行——游标/重试计数
// /kwargs 全走行为面冻结串，体内行零字面锚）。探针落点（raw_total 计数行/日期
// 切分谓词行/重试判定行/RETRY 常数行/EQ max→直赋游标行）grep -F 实证全唯一且全
// 非锚行。
{
  let ptBad = "", ptJ = null;
  try {
    const ptSrc = fs.readFileSync(path.join(ROOT, "pull_trackpoints_all.py"), "utf8");
    const ptAnchors = {
      "头锚 fetch_days": "def fetch_days():",
      "收口 main": "def main():",
      "体 SQL WHERE": "WHERE accuracy > 0 AND accuracy < 100 AND id > %s ",
      "体 日期切分": "d = ts.astimezone(CST).date().isoformat()",
    };
    const ptMiss = [];
    for (const [k, s] of Object.entries(ptAnchors)) {
      if (ptSrc.split(s).length - 1 !== 1) ptMiss.push(k + "(x" + (ptSrc.split(s).length - 1) + ")");
    }
    if (ptMiss.length) throw new Error("锚漂移: " + ptMiss.join(", "));
    const ptSeg = (a, b) => {
      const i = ptSrc.indexOf(a);
      const j = ptSrc.indexOf(b, i + a.length);
      if (i < 0 || j < 0) throw new Error("段缺失 " + a);
      return ptSrc.slice(i, j);
    };
    let ptStdin = ptSeg("def fetch_days():", "\ndef main()");
    if (!ptStdin.endsWith("\n")) ptStdin += "\n";
    const ptHarness = [
      "import sys, json",
      "from datetime import datetime, timedelta, timezone",
      "CST = timezone(timedelta(hours=8))",
      "OPREC = []; CREC = []; PRINTS = []; SCRIPTQ = []",
      "class _OpErr(Exception): pass",
      "class _Cur:",
      "    def execute(self, sql, params, *a):",
      "        step = SCRIPTQ[0]; del SCRIPTQ[0]",
      "        OPREC.append([sql, params])",
      "        if step[0] == 'raise': raise _OpErr(step[1])",
      "        self._rows = step[1]",
      "    def fetchall(self): return self._rows",
      "class _Conn:",
      "    def __enter__(self): return self",
      "    def __exit__(self, *a): return False",
      "    def cursor(self): return _Cur()",
      "def _connect(*a, **k):",
      "    CREC.append([list(a), k]); return _Conn()",
      "class _Psycopg:",
      "    OperationalError = _OpErr",
      "    connect = staticmethod(_connect)",
      "def _print(*a, **k): PRINTS.append(' '.join(str(x) for x in a))",
      "g = {'psycopg': _Psycopg, 'URL': 'postgres://test', 'CST': CST, 'print': _print}",
      'exec(sys.stdin.buffer.read().decode("utf-8"), g)',
      "fd = g['fetch_days']",
      "out = {}",
      "def T(h, m=0, s=0, day=1): return datetime(2025, 5, day, h, m, s, tzinfo=CST)",
      "def reset(script):",
      "    SCRIPTQ[:] = [list(s) for s in script]",
      "    OPREC.clear(); CREC.clear(); PRINTS.clear()",
      "def fmt(days, raw):",
      "    return [[d, [[p[0], p[1], p[2].isoformat()] for p in pts]] for d, pts in sorted(days.items())], raw",
      "reset([('rows', [(1, 31.2, 121.5, T(12)), (2, 31.2, 121.6, T(13))]), ('rows', [])])",
      "r1 = fd()",
      "out['fd1'] = {'days': fmt(r1[0], r1[1]), 'exec': OPREC[:], 'prints': PRINTS[:], 'connN': len(CREC)}",
      "reset([('rows', [(1, 31.2, 121.5, T(23)), (2, 31.2, 121.5, T(1, day=2))]), ('rows', [])])",
      "r2 = fd()",
      "out['fd2'] = {'days': fmt(r2[0], r2[1]), 'prints': PRINTS[:]}",
      "reset([('raise', 'boom'), ('rows', [(1, 31.2, 121.5, T(12)), (2, 31.2, 121.5, T(12, 5))]), ('rows', [])])",
      "r3 = fd()",
      "out['fd3'] = {'days': fmt(r3[0], r3[1]), 'exec': OPREC[:], 'prints': PRINTS[:], 'connN': len(CREC)}",
      "reset([('raise', 'e1'), ('raise', 'e2'), ('raise', 'e3')])",
      "err4 = ''",
      "try: fd()",
      "except Exception as e: err4 = type(e).__name__ + ':' + str(e)",
      "out['fd4'] = {'err': err4, 'exec': OPREC[:], 'prints': PRINTS[:]}",
      "reset([('rows', [])])",
      "r5 = fd()",
      "out['fd5'] = {'days': fmt(r5[0], r5[1]), 'exec': OPREC[:], 'prints': PRINTS[:]}",
      "reset([('rows', [(1, 31.2, 121.5, T(12)), (2, 31.2, 121.5, T(12, 5))]),",
      "       ('rows', [(3, 31.2, 121.5, T(12, 10)), (4, 31.2, 121.5, T(12, 15))]), ('rows', [])])",
      "r6 = fd()",
      "out['fd6'] = {'days': fmt(r6[0], r6[1]), 'exec': OPREC[:], 'prints': PRINTS[:]}",
      "reset([('rows', [])])",
      "fd()",
      "out['fd7'] = {'conn': CREC[:]}",
      "print(json.dumps(out, ensure_ascii=False, separators=(',', ':')))",
    ].join("\n");
    const pr = require("child_process").spawnSync("python", ["-I", "-c", ptHarness], { input: ptStdin, encoding: "utf8" });
    if (pr.status !== 0) throw new Error("py 退出 " + pr.status + ": " + (pr.stderr || "").trim().split("\n").slice(-6).join(" | "));
    ptJ = JSON.parse((pr.stdout || "").trim());
  } catch (e) {
    ptBad = e.message;
  }
  const ptFd1w = '{"days":[[["2025-05-01",[[31.2,121.5,"2025-05-01T12:00:00+08:00"],[31.2,121.6,"2025-05-01T13:00:00+08:00"]]]],2],"exec":[["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[2,20000]]],"prints":["fetched 2 rows (up to id 2)"],"connN":2}';
  const ptFd2w = '{"days":[[["2025-05-01",[[31.2,121.5,"2025-05-01T23:00:00+08:00"]]],["2025-05-02",[[31.2,121.5,"2025-05-02T01:00:00+08:00"]]]],2],"prints":["fetched 2 rows (up to id 2)"]}';
  const ptFd3w = '{"days":[[["2025-05-01",[[31.2,121.5,"2025-05-01T12:00:00+08:00"],[31.2,121.5,"2025-05-01T12:05:00+08:00"]]]],2],"exec":[["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[2,20000]]],"prints":["chunk from id>0 failed (boom), retry 1/3","fetched 2 rows (up to id 2)"],"connN":3}';
  const ptFd4w = '{"err":"_OpErr:e3","exec":[["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]]],"prints":["chunk from id>0 failed (e1), retry 1/3","chunk from id>0 failed (e2), retry 2/3"]}';
  const ptFd5w = '{"days":[[],0],"exec":[["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]]],"prints":[]}';
  const ptFd6w = '{"days":[[["2025-05-01",[[31.2,121.5,"2025-05-01T12:00:00+08:00"],[31.2,121.5,"2025-05-01T12:05:00+08:00"],[31.2,121.5,"2025-05-01T12:10:00+08:00"],[31.2,121.5,"2025-05-01T12:15:00+08:00"]]]],4],"exec":[["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[2,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[4,20000]]],"prints":["fetched 2 rows (up to id 2)","fetched 4 rows (up to id 4)"]}';
  const ptFd7w = '{"conn":[[["postgres://test"],{"connect_timeout":30,"keepalives":1,"keepalives_idle":20}]]}';
  ok("S3 py pull_trackpoints_all fd1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd1) === ptFd1w, ptBad || "fd1=" + (ptJ ? JSON.stringify(ptJ.fd1) : "null"));
  ok("S3 py pull_trackpoints_all fd2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd2) === ptFd2w, ptBad || "fd2=" + (ptJ ? JSON.stringify(ptJ.fd2) : "null"));
  ok("S3 py pull_trackpoints_all fd3", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd3) === ptFd3w, ptBad || "fd3=" + (ptJ ? JSON.stringify(ptJ.fd3) : "null"));
  ok("S3 py pull_trackpoints_all fd4", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd4) === ptFd4w, ptBad || "fd4=" + (ptJ ? JSON.stringify(ptJ.fd4) : "null"));
  ok("S3 py pull_trackpoints_all fd5", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd5) === ptFd5w, ptBad || "fd5=" + (ptJ ? JSON.stringify(ptJ.fd5) : "null"));
  ok("S3 py pull_trackpoints_all fd6", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd6) === ptFd6w, ptBad || "fd6=" + (ptJ ? JSON.stringify(ptJ.fd6) : "null"));
  ok("S3 py pull_trackpoints_all fd7", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd7) === ptFd7w, ptBad || "fd7=" + (ptJ ? JSON.stringify(ptJ.fd7) : "null"));
}

// r147: 站页 pull_trackpoints.py 全文件四函数+main 管线行为级对账（按天手动拉 Neon 留
// raw/stops 供写稿的姊妹脚本，与 r146 的 _all.py 相对；此前 grep 实证零断言：fetch_day
// 全值时间窗 SQL/精度过滤 0<acc<100 双侧拒/同秒同位 round6 dedup 键、find_stops 双分支
// 停留判定（dist≤50 聚簇 vs 会话断开 dist≤150 同位）、停留 minutes 银行家舍入 round(dur/60)、
// segment_stats haversine 累加/max_speed None 三态、main 缩进 JSON 落盘契约/--json-only
// 静默双模——漂移全部产物级门照绿静默假数据）。十三场景：fd1 5 行 3 存活（acc 0/100 双拒
// +round6 同秒同位 dedup 4→2）+fd2 空表零行。fs1 10min 停留+尾单点移动段、fs2 会话断开
// 同位分支独咬（700s≥600、dist 58.7≤150、minutes round(11.67)=12）、fs3 边界 dur=300 恰达
// 停、fs4 299s 移动、fs5 非零 5.6m≤50 聚簇（A 探针翻转面，fs1/fs3/fs4 dist=0 同值零染
// 正交）。ss1 14629m/23min/max 3、ss2 29m/2min/None 速度面、ss3 单点零段三分量。m1 落盘
// 全串（双单点移动段缩进 JSON+4 print 全串+conn connect args）、m2 空日 zero 段、m3
// --json-only 零 print 无 conn。注入形：四段提取经 stdin exec——buffer.read().decode
// utf-8（-I 下 locale cp1252，r143 教训）；g 白名单 psycopg mock（SCRIPTQ 逐次执行消费
// +OPREC 先记后查）+URL 伪串防真凭据入测+CST/三阈值真源+open 走 _F 双记录+print 捕获。
// 锚纪律：9 锚全唯一（四 def 头+__main__ 收口+STOP_RADIUS_M/STOP_MIN_S/SESSION_GAP_S
// 三阈值常数全值+CST 全值——SQL 全值窗/日期换算/seconds 语义全走 fd/m 行为面冻结串，
// 体内行零字面锚）。探针落点（聚簇分支行/会话断开阈值行/minutes 舍入行/max_speed 行/
// end 天数行）grep -F 实证全唯一且全非锚行。
{
  let ptBad = "", ptJ = null;
  try {
    const ptSrc = fs.readFileSync(path.join(ROOT, "pull_trackpoints.py"), "utf8");
    const ptAnchors = {
      "头锚 haversine": "def haversine(",
      "段界 fetch_day": "def fetch_day(",
      "段界 parse_ts": "def parse_ts(",
      "段界 main": "def main():",
      "收口 __main__": "if __name__",
      "常数 STOP_RADIUS_M": "STOP_RADIUS_M = 50.0",
      "常数 STOP_MIN_S": "STOP_MIN_S = 300",
      "常数 SESSION_GAP_S": "SESSION_GAP_S = 600",
      "常数 CST": "CST = timezone(timedelta(hours=8))",
    };
    const ptMiss = [];
    for (const [k, s] of Object.entries(ptAnchors)) {
      if (ptSrc.split(s).length - 1 !== 1) ptMiss.push(k + "(x" + (ptSrc.split(s).length - 1) + ")");
    }
    if (ptMiss.length) throw new Error("锚漂移: " + ptMiss.join(", "));
    const ptSeg = (a, b) => {
      const i = ptSrc.indexOf(a);
      const j2 = ptSrc.indexOf(b, i + a.length);
      if (i < 0 || j2 < 0) throw new Error("段缺失 " + a);
      return ptSrc.slice(i, j2);
    };
    let ptStdin =
      ptSeg("def haversine(", "\ndef fetch_day(") +
      ptSeg("def fetch_day(", "\ndef parse_ts(") +
      ptSeg("def parse_ts(", "\ndef main():") +
      ptSeg("def main():", "\nif __name__");
    if (!ptStdin.endsWith("\n")) ptStdin += "\n";
    const ptHarness = [
      "import sys, json, math, argparse",
      "sys.stdout.reconfigure(encoding=\"utf-8\")",
      "from datetime import datetime, timedelta, timezone",
      "UTC = timezone.utc",
      "CST = timezone(timedelta(hours=8))",
      "STOP_RADIUS_M = 50.0",
      "STOP_MIN_S = 300",
      "SESSION_GAP_S = 600",
      "SCRIPTQ = []; OPREC = []; CREC = []; PRINTS = []; OPENS = []; FILEBUF = []",
      "class _Cur:",
      "    def execute(self, sql, params, *a):",
      "        step = SCRIPTQ[0]; del SCRIPTQ[0]",
      "        OPREC.append([sql, params])",
      "        self._rows = step",
      "    def fetchall(self): return self._rows",
      "class _Conn:",
      "    def __enter__(self): return self",
      "    def __exit__(self, *a): return False",
      "    def cursor(self): return _Cur()",
      "def _connect(*a, **k):",
      "    CREC.append([list(a), k]); return _Conn()",
      "class _Psycopg:",
      "    connect = staticmethod(_connect)",
      "def _print(*a, **k): PRINTS.append(' '.join(str(x) for x in a))",
      "class _F:",
      "    def __init__(self): self.buf = []",
      "    def __enter__(self): return self",
      "    def __exit__(self, *a): return False",
      "    def write(self, s): FILEBUF.append(s)",
      "def _open(p, *a, **k): OPENS.append(p); return _F()",
      "g = {'math': math, 'argparse': argparse, 'datetime': datetime, 'timedelta': timedelta, 'CST': CST, 'STOP_RADIUS_M': STOP_RADIUS_M, 'STOP_MIN_S': STOP_MIN_S, 'SESSION_GAP_S': SESSION_GAP_S, 'psycopg': _Psycopg, 'URL': 'postgres://test', 'json': json, 'open': _open, 'print': _print}",
      "exec(sys.stdin.buffer.read().decode(\"utf-8\"), g)",
      "fd = g['fetch_day']; fsx = g['find_stops']; ss = g['segment_stats']; mn = g['main']",
      "out = {}",
      "def TUTC(h, m=0, s=0): return datetime(2025, 5, 1, h, m, s, tzinfo=UTC)",
      "def TC(h, m=0, s=0): return datetime(2025, 5, 1, h, m, s, tzinfo=CST)",
      "def P(lat, lng, h, m=0, s=0, spd=None):",
      "    return {'lat': lat, 'lng': lng, 'ts': TC(h, m, s).isoformat(), 'spd': spd}",
      "def fmtExec():",
      "    return [[sql, [p.isoformat() for p in params]] for sql, params in OPREC[:]]",
      "def reset(rows):",
      "    SCRIPTQ[:] = [list(r) for r in rows]",
      "    OPREC.clear(); CREC.clear(); PRINTS.clear(); OPENS.clear(); FILEBUF.clear()",
      "rows1 = [",
      "    (31.2, 121.5, 5, 10, 1.5, 90, TUTC(12)),",
      "    (31.2, 121.5, 0, 10, 1.5, 90, TUTC(12, 0, 30)),",
      "    (31.2, 121.5, 100, 10, 1.5, 90, TUTC(12, 0, 40)),",
      "    (31.2000004, 121.5000004, 5, 10, 1.5, 90, TUTC(12)),",
      "    (31.2, 121.6, 99.5, 12, 2.0, 91, TUTC(12, 1)),",
      "]",
      "reset([rows1])",
      "out['fd1'] = {'pts': fd(_Conn().cursor(), '2025-05-01'), 'exec': fmtExec()}",
      "reset([[]])",
      "out['fd2'] = {'pts': fd(_Conn().cursor(), '2025-05-01'), 'exec': fmtExec()}",
      "ptsA = [P(31.2, 121.5, 12, 0, 0, 1.0), P(31.2, 121.5, 12, 3, 0, 1.2), P(31.2, 121.5, 12, 10, 0, 0.5), P(31.3, 121.6, 12, 20, 0, 2.0), P(31.3001, 121.6001, 12, 23, 0, 2.5)]",
      "st1, mv1 = fsx(ptsA)",
      "out['fs1'] = {'stops': st1, 'moves': [list(m) for m in mv1]}",
      "ptsB = [P(31.2, 121.5, 12, 0, 0), P(31.2004, 121.5004, 12, 11, 40)]",
      "st2, mv2 = fsx(ptsB)",
      "out['fs2'] = {'stops': st2, 'moves': [list(m) for m in mv2]}",
      "ptsC = [P(31.2, 121.5, 12), P(31.2, 121.5, 12, 5)]",
      "out['fs3'] = {'stops': fsx(ptsC)[0]}",
      "ptsD = [P(31.2, 121.5, 12), P(31.2, 121.5, 12, 4, 59)]",
      "out['fs4'] = {'moves': [list(m) for m in fsx(ptsD)[1]]}",
      "ptsG = [P(31.2, 121.5, 12), P(31.20005, 121.5, 12, 6)]",
      "st5, mv5 = fsx(ptsG)",
      "out['fs5'] = {'stops': st5, 'moves': [list(m) for m in mv5]}",
      "ptsE = [P(31.2, 121.5, 12, 0, 0, 3.0), P(31.3, 121.6, 12, 23, 0, None)]",
      "out['ss1'] = ss(ptsE, 0, 1)",
      "ptsF = [P(31.2, 121.5, 12, 0, 0), P(31.2001, 121.5001, 12, 1, 0), P(31.2002, 121.5002, 12, 2, 0)]",
      "out['ss2'] = ss(ptsF, 0, 2)",
      "out['ss3'] = ss(ptsF, 2, 2)",
      "reset([rows1])",
      "sys.argv = ['pt', '2025-05-01', 'r147demo']",
      "mn()",
      "out['m1'] = {'opens': OPENS[:], 'file': ''.join(FILEBUF), 'prints': PRINTS[:], 'conn': CREC[:]}",
      "reset([[]])",
      "sys.argv = ['pt', '2025-05-02', 'r147demo']",
      "mn()",
      "out['m2'] = {'opens': OPENS[:], 'file': ''.join(FILEBUF), 'prints': PRINTS[:], 'conn': CREC[:]}",
      "reset([rows1])",
      "sys.argv = ['pt', '2025-05-01', 'r147demo', '--json-only']",
      "mn()",
      "out['m3'] = {'opens': OPENS[:], 'file': ''.join(FILEBUF), 'prints': PRINTS[:]}",
      "print(json.dumps(out, ensure_ascii=False, separators=(',', ':')))",
    ].join("\n");
    const pr = require("child_process").spawnSync("python", ["-I", "-c", ptHarness], { input: ptStdin, encoding: "utf8" });
    if (pr.status !== 0) throw new Error("py 退出 " + pr.status + ": " + (pr.stderr || "").trim().split("\n").slice(-6).join(" | "));
    ptJ = JSON.parse((pr.stdout || "").trim());
  } catch (e) {
    ptBad = e.message;
  }
  const ptfd1w = "{\"pts\":[{\"lat\":31.2,\"lng\":121.5,\"acc\":5,\"alt\":10,\"spd\":1.5,\"hdg\":90,\"ts\":\"2025-05-01T20:00:00+08:00\"},{\"lat\":31.2,\"lng\":121.6,\"acc\":99.5,\"alt\":12,\"spd\":2,\"hdg\":91,\"ts\":\"2025-05-01T20:01:00+08:00\"}],\"exec\":[[\"SELECT lat, lng, accuracy, altitude, speed, heading, recorded_at FROM track_points WHERE recorded_at >= %s AND recorded_at < %s ORDER BY recorded_at ASC, id ASC\",[\"2025-05-01T00:00:00+08:00\",\"2025-05-02T00:00:00+08:00\"]]]}";
  const ptfd2w = "{\"pts\":[],\"exec\":[[\"SELECT lat, lng, accuracy, altitude, speed, heading, recorded_at FROM track_points WHERE recorded_at >= %s AND recorded_at < %s ORDER BY recorded_at ASC, id ASC\",[\"2025-05-01T00:00:00+08:00\",\"2025-05-02T00:00:00+08:00\"]]]}";
  const ptfs1w = "{\"stops\":[{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:10:00+08:00\",\"minutes\":10,\"points\":3,\"lat\":31.2,\"lng\":121.5}],\"moves\":[[3,4]]}";
  const ptfs2w = "{\"stops\":[{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:11:40+08:00\",\"minutes\":12,\"points\":2,\"lat\":31.2,\"lng\":121.5}],\"moves\":[]}";
  const ptfs3w = "{\"stops\":[{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:05:00+08:00\",\"minutes\":5,\"points\":2,\"lat\":31.2,\"lng\":121.5}]}";
  const ptfs4w = "{\"moves\":[[0,1]]}";
  const ptfs5w = "{\"stops\":[{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:06:00+08:00\",\"minutes\":6,\"points\":2,\"lat\":31.2,\"lng\":121.5}],\"moves\":[]}";
  const ptss1w = "{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:23:00+08:00\",\"minutes\":23,\"distance_m\":14629,\"max_speed_ms\":3}";
  const ptss2w = "{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:02:00+08:00\",\"minutes\":2,\"distance_m\":29,\"max_speed_ms\":null}";
  const ptss3w = "{\"start\":\"2025-05-01T12:02:00+08:00\",\"end\":\"2025-05-01T12:02:00+08:00\",\"minutes\":0,\"distance_m\":0,\"max_speed_ms\":null}";
  const ptm1w = "{\"opens\":[\"materials/r147demo/trackpoints_2025-05-01.json\"],\"file\":\"{\\n \\\"date\\\": \\\"2025-05-01\\\",\\n \\\"tz\\\": \\\"UTC+8\\\",\\n \\\"source\\\": \\\"neon track_points (TrackRecorder)\\\",\\n \\\"points\\\": 2,\\n \\\"first_point\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n \\\"last_point\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n \\\"total_distance_m\\\": 9511,\\n \\\"stops\\\": [],\\n \\\"move_segments\\\": [\\n  {\\n   \\\"start\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n   \\\"end\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n   \\\"minutes\\\": 0,\\n   \\\"distance_m\\\": 0,\\n   \\\"max_speed_ms\\\": 1.5\\n  },\\n  {\\n   \\\"start\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n   \\\"end\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n   \\\"minutes\\\": 0,\\n   \\\"distance_m\\\": 0,\\n   \\\"max_speed_ms\\\": 2.0\\n  }\\n ],\\n \\\"raw\\\": [\\n  {\\n   \\\"lat\\\": 31.2,\\n   \\\"lng\\\": 121.5,\\n   \\\"acc\\\": 5,\\n   \\\"alt\\\": 10,\\n   \\\"spd\\\": 1.5,\\n   \\\"hdg\\\": 90,\\n   \\\"ts\\\": \\\"2025-05-01T20:00:00+08:00\\\"\\n  },\\n  {\\n   \\\"lat\\\": 31.2,\\n   \\\"lng\\\": 121.6,\\n   \\\"acc\\\": 99.5,\\n   \\\"alt\\\": 12,\\n   \\\"spd\\\": 2.0,\\n   \\\"hdg\\\": 91,\\n   \\\"ts\\\": \\\"2025-05-01T20:01:00+08:00\\\"\\n  }\\n ]\\n}\",\"prints\":[\"materials/r147demo/trackpoints_2025-05-01.json: 2 points, 9511 m, 0 stops, 2 move segments\",\"\\n== 停留 ==\",\"== 移动段 ==\",\"  20:00-20:00     0min      0m max=1.5m/s\",\"  20:01-20:01     0min      0m max=2.0m/s\"],\"conn\":[[[\"postgres://test\"],{}]]}";
  const ptm2w = "{\"opens\":[\"materials/r147demo/trackpoints_2025-05-02.json\"],\"file\":\"{\\n \\\"date\\\": \\\"2025-05-02\\\",\\n \\\"tz\\\": \\\"UTC+8\\\",\\n \\\"source\\\": \\\"neon track_points (TrackRecorder)\\\",\\n \\\"points\\\": 0,\\n \\\"first_point\\\": null,\\n \\\"last_point\\\": null,\\n \\\"total_distance_m\\\": 0,\\n \\\"stops\\\": [],\\n \\\"move_segments\\\": [],\\n \\\"raw\\\": []\\n}\",\"prints\":[\"materials/r147demo/trackpoints_2025-05-02.json: 0 points, 0 m, 0 stops, 0 move segments\",\"\\n== 停留 ==\",\"== 移动段 ==\"],\"conn\":[[[\"postgres://test\"],{}]]}";
  const ptm3w = "{\"opens\":[\"materials/r147demo/trackpoints_2025-05-01.json\"],\"file\":\"{\\n \\\"date\\\": \\\"2025-05-01\\\",\\n \\\"tz\\\": \\\"UTC+8\\\",\\n \\\"source\\\": \\\"neon track_points (TrackRecorder)\\\",\\n \\\"points\\\": 2,\\n \\\"first_point\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n \\\"last_point\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n \\\"total_distance_m\\\": 9511,\\n \\\"stops\\\": [],\\n \\\"move_segments\\\": [\\n  {\\n   \\\"start\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n   \\\"end\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n   \\\"minutes\\\": 0,\\n   \\\"distance_m\\\": 0,\\n   \\\"max_speed_ms\\\": 1.5\\n  },\\n  {\\n   \\\"start\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n   \\\"end\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n   \\\"minutes\\\": 0,\\n   \\\"distance_m\\\": 0,\\n   \\\"max_speed_ms\\\": 2.0\\n  }\\n ],\\n \\\"raw\\\": [\\n  {\\n   \\\"lat\\\": 31.2,\\n   \\\"lng\\\": 121.5,\\n   \\\"acc\\\": 5,\\n   \\\"alt\\\": 10,\\n   \\\"spd\\\": 1.5,\\n   \\\"hdg\\\": 90,\\n   \\\"ts\\\": \\\"2025-05-01T20:00:00+08:00\\\"\\n  },\\n  {\\n   \\\"lat\\\": 31.2,\\n   \\\"lng\\\": 121.6,\\n   \\\"acc\\\": 99.5,\\n   \\\"alt\\\": 12,\\n   \\\"spd\\\": 2.0,\\n   \\\"hdg\\\": 91,\\n   \\\"ts\\\": \\\"2025-05-01T20:01:00+08:00\\\"\\n  }\\n ]\\n}\",\"prints\":[\"materials/r147demo/trackpoints_2025-05-01.json: 2 points, 9511 m, 0 stops, 2 move segments\"]}";
  ok("S3 py pull_trackpoints fd1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd1) === ptfd1w, ptBad || "fd1=" + (ptJ ? JSON.stringify(ptJ.fd1) : "null"));
  ok("S3 py pull_trackpoints fd2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd2) === ptfd2w, ptBad || "fd2=" + (ptJ ? JSON.stringify(ptJ.fd2) : "null"));
  ok("S3 py pull_trackpoints fs1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fs1) === ptfs1w, ptBad || "fs1=" + (ptJ ? JSON.stringify(ptJ.fs1) : "null"));
  ok("S3 py pull_trackpoints fs2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fs2) === ptfs2w, ptBad || "fs2=" + (ptJ ? JSON.stringify(ptJ.fs2) : "null"));
  ok("S3 py pull_trackpoints fs3", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fs3) === ptfs3w, ptBad || "fs3=" + (ptJ ? JSON.stringify(ptJ.fs3) : "null"));
  ok("S3 py pull_trackpoints fs4", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fs4) === ptfs4w, ptBad || "fs4=" + (ptJ ? JSON.stringify(ptJ.fs4) : "null"));
  ok("S3 py pull_trackpoints fs5", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fs5) === ptfs5w, ptBad || "fs5=" + (ptJ ? JSON.stringify(ptJ.fs5) : "null"));
  ok("S3 py pull_trackpoints ss1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.ss1) === ptss1w, ptBad || "ss1=" + (ptJ ? JSON.stringify(ptJ.ss1) : "null"));
  ok("S3 py pull_trackpoints ss2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.ss2) === ptss2w, ptBad || "ss2=" + (ptJ ? JSON.stringify(ptJ.ss2) : "null"));
  ok("S3 py pull_trackpoints ss3", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.ss3) === ptss3w, ptBad || "ss3=" + (ptJ ? JSON.stringify(ptJ.ss3) : "null"));
  ok("S3 py pull_trackpoints m1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m1) === ptm1w, ptBad || "m1=" + (ptJ ? JSON.stringify(ptJ.m1) : "null"));
  ok("S3 py pull_trackpoints m2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m2) === ptm2w, ptBad || "m2=" + (ptJ ? JSON.stringify(ptJ.m2) : "null"));
  ok("S3 py pull_trackpoints m3", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m3) === ptm3w, ptBad || "m3=" + (ptJ ? JSON.stringify(ptJ.m3) : "null"));
}

// ---- S1 data contract ----
const DB = require(path.join(MP, "data", "articles.js"));
// 性能预算门禁（r16）：小程序主包 2MB 硬上限，articles.js 是最大件且随 trip 补录
// 单调上涨（0bb79af 21 段无轨迹 37.8KB → fee89a2 轨迹全量 302KB）——历史无任何
// 上限断言，数据膨胀只能靠肉眼构建输出发现。体积 ≤512KB（现 ~295KB，容 ~4 轮大
// 补录）；tracks ≤12000 点（现 9845，抽稀预算 25467→9845 的 2MB 导向同源语义）
const ART_BYTES = fs.statSync(path.join(MP, "data", "articles.js")).size;
const TRACK_PTS = (DB.tracks || []).reduce((n, t) => n + (t.points || t.polyline || []).length, 0);
ok("S1 budget articles bytes <= 524288", ART_BYTES <= 524288, String(ART_BYTES));
ok("S1 budget track points <= 12000", TRACK_PTS <= 12000, String(TRACK_PTS));
// 三源对账门禁（r20）：trips-config.json / articles.js 产物 / tripN.md 三个数据源
// id 集合一致。build.js 单向消费 config 生成产物，config 改了忘跑 build（产物漂
// config）或反向补了 md 没进 config（孤儿文章=补录了没进小程序）三源漂移无入口
// 发现——此前只靠 r18 手动一次性对账，无常驻守卫。数值排序（trip10.md 字符序会
// 假漂移）；md 缺失、产物 articles[id] 正文失联均由集合不等自然捕获
const numIds = (arr) => arr.map(Number).sort((a, b) => a - b);
const CFG_IDS = numIds((JSON.parse(fs.readFileSync(path.join(ROOT, "trips-config.json"), "utf8")).trips || []).map((t) => t.id));
const JS_IDS = numIds((DB.trips || []).map((t) => t.id));
const MD_IDS = numIds(
  fs
    .readdirSync(ROOT)
    .filter((f) => /^trip\d+\.md$/.test(f))
    .map((f) => f.match(/^trip(\d+)\.md$/)[1])
);
ok("S1 trips three-source ids", JSON.stringify(CFG_IDS) === JSON.stringify(JS_IDS) && JSON.stringify(CFG_IDS) === JSON.stringify(MD_IDS), `cfg[${CFG_IDS}] js[${JS_IDS}] md[${MD_IDS}]`);
// 产物正文完整性：articles[id] 是结构化对象（blocks[] 段落数组），断每篇正文
// 块数下限（现 ~15 块/篇，>5 防空壳——buildTrip 崩了产空 blocks 也会红）
ok(
  "S1 trips articles body per id",
  (DB.trips || []).every((t) => Array.isArray((DB.articles || {})[t.id]?.blocks) && DB.articles[t.id].blocks.length > 5)
);
// r76: miniprogram 产物零 diff 门（站页 rebuild-as-source 的对称面）：站页侧 CI
// rebuild-site 以 md 为源重生成并提交（产物即源，漂移无处藏）；小程序侧 articles.js
// 是 build.js 一次性提交的产物、无常驻复跑对账——build.js 逻辑改动没重跑或产物被
// 手改后，md↔blocks 同步族（r68-r72）与三源 id（r20）读的都是提交版旧产物，照绿。
// 复跑 build.js 与提交产物字节级对账，漂移即红。已验证确定性：build.js 全具名
// readFileSync 无 readdirSync，同输入跑两次 byte 全等。finally 恢复提交版——绿跑
// 零污染，红跑也不落手改（后续断言照读提交版）。
{
  const artPath = path.join(MP, "data", "articles.js");
  const artBefore = fs.readFileSync(artPath, "utf8");
  // r184（对标 TS ci.yml test job「git add . + git diff --staged --exit-code」纪律直译：
  // 测量过程自身不得改 tracked files；React sizebot 同型 problem→exit 1）：门禁自身
  // 是工作区写手——本块 execFileSync 复跑 build.js 落盘 articles.js，finally 回写
  // 提交版，「绿跑零污染」此前只靠 restore 自觉零断言咬。restore 写错路径/漏回写/
  // build.js 未来新增产物文件落 miniprogram/data（r76 只对账 articles.js 单文件，
  // 新文件 untracked 零断言咬；yml 回推步骤 git add miniprogram/data 无条件暂存
  // untracked=静默入库）任一发生即静默污染。断言：块执行前后 git status
  // --porcelain -uall 范围快照逐字节相等——范围=回推四根（trip*.html/
  // trips-config.json/sitemap.xml/miniprogram/data，恰是「绿跑后无条件 git add」
  // 的暂存面，-uall 显式压过 status.showUntrackedFiles 配置防豁口回潮）；untracked
  // 计入，新增产物文件正是 untracked 形态。本地发布流树脏（成稿未提交先跑门禁，
  // [[publish-without-confirmation]]）不误伤：脏行前后两现等价照绿，只咬门禁自身
  // 新增漂移。git 在门禁内已有先例（1332 行 ls-files），execFileSync 同类零新依赖。
  const wsPaths = ["trip*.html", "trips-config.json", "sitemap.xml", "miniprogram/data"];
  const wsGit = () => require("child_process").execFileSync("git", ["status", "--porcelain", "-uall", "--", ...wsPaths], { cwd: ROOT, encoding: "utf8" });
  let wsBefore = null, wsAfter = null, wsErr = "";
  try { wsBefore = wsGit(); } catch (e) { wsErr = String((e && e.message) || e).slice(0, 200); }
  let artAfter = null;
  let buildErr = null;
  try {
    require("child_process").execFileSync(process.execPath, [path.join(MP, "build.js")], { stdio: "ignore" });
    artAfter = fs.readFileSync(artPath, "utf8");
  } catch (e) {
    buildErr = String((e && e.message) || e).slice(0, 200);
  } finally {
    fs.writeFileSync(artPath, artBefore);
  }
  ok("S1 articles.js rebuild zero diff", !buildErr && artBefore === artAfter, buildErr || "rebuild diverges from committed articles.js");
  if (wsErr === "") {
    try { wsAfter = wsGit(); } catch (e) { wsErr = String((e && e.message) || e).slice(0, 200); }
  }
  ok("S1 gate workspace unchanged", wsErr === "" && wsBefore !== null && wsBefore === wsAfter, wsErr || `before=${JSON.stringify(wsBefore)} after=${JSON.stringify(wsAfter)}`);
}
// 正文纯文本契约（r23）：渲染层 text 组件直插（rich-text 退役），正文字段残留
// HTML 标签或 & 实体会被当源码文本渲染——产物全部 x/alt/cap 必须纯文本
let bodyPlain = true;
for (const t of DB.trips || []) {
  for (const b of ((DB.articles || {})[t.id] || {}).blocks || []) {
    for (const v of [b.x, b.alt, b.cap]) {
      if (typeof v === "string" && /[<&>]/.test(v)) bodyPlain = false;
    }
  }
}
ok("S1 articles body text-only", bodyPlain);
// 媒体对账（r23）：产物 VIDEO_RE/IMG_RE 解析出的 video/img 块数必须与 md 源
// 字面计数相等——正则漂移时媒体静默退化成 p 块（HTML 源码进正文），对账断言
// 把两侧钉死；单侧计数差直指是哪类媒体哪一侧漂移
let mdVideo = 0, mdImg = 0;
for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
  const txt = fs.readFileSync(path.join(ROOT, f), "utf8");
  mdVideo += (txt.match(/<figure><video/g) || []).length;
  mdImg += (txt.match(/^!\[/gm) || []).length;
}
const jsVideo = (DB.trips || []).reduce((s, t) => s + ((DB.articles[t.id] || {}).blocks || []).filter((b) => b.t === "video").length, 0);
const jsImg = (DB.trips || []).reduce((s, t) => s + ((DB.articles[t.id] || {}).blocks || []).filter((b) => b.t === "img").length, 0);
ok("S1 articles media parity", mdVideo === jsVideo && mdImg === jsImg, `md v${mdVideo}/i${mdImg} js v${jsVideo}/i${jsImg}`);
// 媒体路径集合级对账（r48）：r23 media parity 只比计数——同名换图（md 里 IMG_A
// 换成库里另一张 IMG_B）计数不变照绿，md 与产物两边图不同名静默漂移。r20 三源
// 对账保证篇集合对应，此处逐篇按 basename 集合对账 img 与 video src/poster 三类；
// 顺带 md 侧全部本地媒体路径要求磁盘实存——站页 trip.js 直接 fetch md 渲染，
// 路径 404 即破图（小程序侧走远端 URL，同名单独对账兜住）。video 单标签内
// [^>]* 不会越标签边界（r38 回溯吞点教训不适用此形态，死出口实测恰红验证）
let mdMediaDiskOk = true, mdMediaDiskBad = "";
const mdMedia = {}; // id -> {img:[basename], vsrc:[], vposter:[]}
for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
  const id = f.match(/^trip(\d+)\.md$/)[1];
  const txt = fs.readFileSync(path.join(ROOT, f), "utf8");
  mdMedia[id] = {
    img: [...txt.matchAll(/^!\[[^\]]*\]\(([^)\s]+)\)/gm)].map((m) => m[1].split("/").pop()),
    vsrc: [...txt.matchAll(/<figure><video\b[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1].split("/").pop()),
    vposter: [...txt.matchAll(/<figure><video\b[^>]*\sposter="([^"]*)"/g)].map((m) => m[1].split("/").pop()),
  };
  const paths = [
    ...[...txt.matchAll(/^!\[[^\]]*\]\(([^)\s]+)\)/gm)].map((m) => m[1]),
    ...[...txt.matchAll(/<figure><video\b[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1]),
    ...[...txt.matchAll(/<figure><video\b[^>]*\sposter="([^"]*)"/g)].map((m) => m[1]),
  ].filter((p) => !/^https?:/.test(p));
  for (const p of paths) {
    if (!fs.existsSync(path.join(ROOT, p)) && mdMediaDiskOk) { mdMediaDiskOk = false; mdMediaDiskBad = `${f} missing ${p}`; }
  }
}
ok("S1 md media disk inventory", mdMediaDiskOk, mdMediaDiskBad);
// r153: md 引用媒体格式魔数面——上一断言只咬存在性，文件在但字节不是所称格式
// 时浏览器按扩展名 Content-Type 渲染必破图/黑块（GitHub Pages 对 .webp 恒发
// image/webp，内容伪造无感），站页/小程序两侧消费点全破。mp PNG 双资产 r150 有
// 魔数先例，正文 160+ 媒体此前零咬。机制：扩展名定族——.webp=RIFF…WEBP、
// .mp4=ftyp、.jpg=ffd8ff，逐路径只读前 12 字节（openSync/readSync，不整载
// mp4）；路径集合复用上断言同一正则提取（集合承载零字面锚，增删篇目自动跟随），
// http 外链豁免（r48 同语义）、缺失路径豁免（存在性归上一断言管辖，不双染）。
// cover 同族顺带（trips-config cover 已有磁盘面 r51，魔数是新增面非双染）。
let mdMediaFmtOk = true, mdMediaFmtBad = "";
const mediaFmt = (p) => {
  if (!mdMediaFmtOk) return;
  const ext = p.toLowerCase().split(".").pop();
  const sig = { webp: (b) => b.length >= 12 && b.slice(0, 4).toString("latin1") === "RIFF" && b.slice(8, 12).toString("latin1") === "WEBP",
    mp4: (b) => b.length >= 8 && b.slice(4, 8).toString("latin1") === "ftyp",
    jpg: (b) => b.length >= 3 && b.slice(0, 3).toString("hex") === "ffd8ff" }[ext];
  if (!sig) return;
  const fp = path.join(ROOT, p);
  if (!fs.existsSync(fp)) return;
  const fh = fs.openSync(fp, "r");
  try { const b = Buffer.alloc(12); fs.readSync(fh, b, 0, 12, 0); if (!sig(b)) { mdMediaFmtOk = false; mdMediaFmtBad = `${p} 内容不是 ${ext}`; } }
  finally { fs.closeSync(fh); }
};
for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
  const txt = fs.readFileSync(path.join(ROOT, f), "utf8");
  for (const p of [
    ...[...txt.matchAll(/^!\[[^\]]*\]\(([^)\s]+)\)/gm)].map((m) => m[1]),
    ...[...txt.matchAll(/<figure><video\b[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1]),
    ...[...txt.matchAll(/<figure><video\b[^>]*\sposter="([^"]*)"/g)].map((m) => m[1]),
  ].filter((p) => !/^https?:/.test(p))) mediaFmt(p);
}
for (const t of DB.trips || []) if (t.cover && !/^https?:/.test(t.cover)) mediaFmt(t.cover);
ok("S1 md media format magic", mdMediaFmtOk, mdMediaFmtBad);
// r154: favicon.svg 族魔数面——index/404/模板三页 link rel="icon"
// type="image/svg+xml" 引用，r33 资产对账只咬存在性，字节不是 SVG 时浏览器按
// image/svg+xml Content-Type 解析静默失败（tab 图标消失，无报错无感），r153
// 同机制第 4 族。漂移形态=手工编辑破坏根元素、或错拿同名非 svg 内容入库（扩展
// 名定族同 r153）。机制：SVG 族签名=根元素 <svg 前缀；容忍 BOM/前导空白与
// <?xml 声明——三者均为合法 SVG 头形态（容忍型覆盖行，防格式假红）；只读头部
// 不锁全文（XML 完整性超出族签名，同 r153 不锁整文件自证）；缺失豁免（存在性
// 归 r33 资产对账管辖，不双染）。
{
  const fp = path.join(ROOT, "favicon.svg");
  let svgOk = true, svgBad = "";
  if (fs.existsSync(fp)) {
    const head = fs.readFileSync(fp).slice(0, 64).toString("utf8");
    if (!/^\uFEFF?\s*(?:<\?xml[\s\S]*?\?>\s*)?<svg[\s>]/.test(head)) { svgOk = false; svgBad = "内容不是 svg"; }
  }
  ok("S3 favicon.svg family magic", svgOk, svgBad);
}
// r163: .nojekyll Pages 契约存在面。此前 grep 实证零断言：站点经 GitHub Pages
// Deploy-from-branch 发布，.nojekyll 在场才跳过 Jekyll——它无任何引用者（4026 只
// 咬页面引用清单、rebuild-site.yml 触发路径不含 dotfile），删掉后门禁与 workflow
// 都零感知，坏在下一次 Pages 部署才爆发：trip*.md 全带 YAML frontmatter（Jekyll
// 视 frontmatter 文件为待转换页），_site/trip1.html 裸 md 渲染页与手写壳页撞目
// 标路径，文章页 fetch-md 壳契约/接线全断；README.md 同型多出裸渲染页。漂移形态
// =手工清理隐藏 dotfile 误删、改名去点。机制：仅咬存在性（GitHub 只查文件在场，
// 不锁内容——0 字节即现行形态，EQ 写内容保绿自证容忍型）。
{
  const fp = path.join(ROOT, ".nojekyll");
  const nojOk = fs.existsSync(fp);
  ok("S3 .nojekyll pages contract", nojOk, nojOk ? "" : "缺失：Pages 将跑 Jekyll 转换带 frontmatter 的 trip*.md 撞壳页");
}
// r168: .gitignore 双面（安全豁免条目存在锁 + 条目×tracked 冲突检查）。此前 grep
// 实证零断言：ci/test-map.mjs 对 .gitignore 本体零提及（5608 gitignored 是注释、
// 5856 packOptions.ignore 是上传包排除清单、6651 upload ignores 是 CLI 参数——
// 三个同形词全是别的面；'ignored|checkIgnore|ls-files' 二轮 grep 亦零断言）。
// 消费面 = r163 nojekyll 同族「发布链路默认值」：①安全豁免条目（ci/profiles/*.key
// 上传私钥、/.local/ 本机档案、ci/output|out/ 产物、.zcode/ 会话态、node_modules/、
// materials/tracks/_raw_days_cache.json 抽稀缓存）任一被删→下次该文件 git add -A
// 入公开仓（私钥泄露/本机档案上线），手工清理 gitignore 删行编辑期零感，git status
// 才显形；②条目×tracked 冲突（glob 简译正则：** 通配段、* 单段、? 单字符，含 /
// 条目根锚定、无 / 任意层级——git 语义）非零命中=条目比库宽：意图忽略却已 tracked，
// 后续同名新文件被静默跳过 add、push 后远端缺文件本地全绿（[[probe-must-reach-
// the-gate]] 的 git 版：门禁只吃 checkout 树）。现态实测 863 tracked×18 条目零冲
// 突、七条目全在，两面可咬。容忍型：注释/空行/否定 ! 行（不吞）/新增条目不假红。
// git ls-files 子进程失败（git 不可用）照红——不可知库态宁红勿绿。
{
  let giOk = true, giBad = "";
  let raw = "";
  try { raw = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8"); } catch { giOk = false; giBad = ".gitignore 缺失"; }
  if (giOk) {
    raw = raw.replace(/^\uFEFF/, "");
    const eff = raw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#") && !l.startsWith("!"));
    const need = ["ci/profiles/*.key", "/.local/", "ci/output/", "ci/out/", ".zcode/", "node_modules/", "materials/tracks/_raw_days_cache.json"];
    const miss = need.filter((k) => !eff.includes(k));
    if (miss.length) { giOk = false; giBad = "安全豁免条目缺失: " + miss.join(","); }
    if (giOk) {
      let tracked = [];
      try {
        tracked = require("child_process").execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
      } catch (e) { giOk = false; giBad = "git ls-files 失败: " + String(e).slice(0, 60); }
      if (giOk) {
        const ESC = /[.+^${}()|[\]\\]/;
        const toRe = (p) => {
          const body = p.endsWith("/") ? p.slice(0, -1) : p;
          let r = "";
          for (let i = 0; i < body.length; i++) {
            const c = body[i];
            if (c === "*") { if (body[i + 1] === "*") { r += ".*"; i++; if (body[i + 1] === "/") i++; } else r += "[^/]*"; }
            else if (c === "?") r += "[^/]";
            else r += ESC.test(c) ? "\\" + c : c;
          }
          return body.includes("/") ? new RegExp("^" + r + "$") : new RegExp("(^|/)" + r + "$");
        };
        outer: for (const p of eff) {
          const re = toRe(p);
          for (const t of tracked) if (re.test(t)) { giOk = false; giBad = "gitignore 条目命中 tracked: " + p + " <- " + t; break outer; }
        }
      }
    }
  }
  ok("S3 .gitignore key entries + tracked conflict", giOk, giBad);
}
let mdJsSetOk = true, mdJsSetBad = "";
for (const t of DB.trips || []) {
  const m = mdMedia[String(t.id)];
  const blocks = (DB.articles[t.id] || {}).blocks || [];
  const js = {
    img: blocks.filter((b) => b.t === "img").map((b) => String(b.src || "").split("/").pop()),
    vsrc: blocks.filter((b) => b.t === "video").map((b) => String(b.src || "").split("/").pop()),
    vposter: blocks.filter((b) => b.t === "video").map((b) => String(b.poster || "").split("/").pop()),
  };
  for (const k of ["img", "vsrc", "vposter"]) {
    const mm = (m && m[k]) || [];
    const oM = mm.filter((x) => !js[k].includes(x));
    const oJ = js[k].filter((x) => !mm.includes(x));
    if ((oM.length || oJ.length) && mdJsSetOk) { mdJsSetOk = false; mdJsSetBad = `trip${t.id} ${k} onlyMd=${oM} onlyJs=${oJ}`; }
  }
}
ok("S1 md/js media set parity", mdJsSetOk, mdJsSetBad);
// articles cover disk inventory（r51）：cover 是 trips/articles 元数据字段，
// 不在 md 块流内——r48 parity 只对块内 img/vsrc/vposter、r36 rebuild 不验图
// 实存，cover 404 时首页列表卡 / next-card / og:image 消费点破图且无感。
// 只咬本站 URL（剥 origin 后磁盘实存），其他 origin 外链豁免（r48 同豁免语义）
let coverOk = true, coverBad = "";
const coverCheck = (id, c) => {
  if (coverOk) {
    if (typeof c !== "string" || !/^https?:\/\/tokeiyo929\.github\.io\//.test(c)) {
      coverOk = false; coverBad = `trip${id} cover not local URL: ${String(c).slice(0, 40)}`; return;
    }
    // URL 首段 travel-articles/ 是 Pages 项目路径，磁盘根即仓库——剥掉
    const p = c.replace(/^https?:\/\/[^/]+\//, "").replace(/^travel-articles\//, "");
    if (!fs.existsSync(path.join(ROOT, p))) { coverOk = false; coverBad = `trip${id} cover missing ${p}`; }
  }
};
for (const t of DB.trips || []) coverCheck(t.id, t.cover);
for (const [id, a] of Object.entries(DB.articles || {})) coverCheck(id, a.cover);
ok("S1 articles cover disk inventory", coverOk, coverBad);
const visited = DB.visited || [];
ok("S1 visited >= 7 cities", visited.length >= 7, String(visited.length));
let vOK = true;
let vNoXY = true;
for (const c of visited) {
  if (!c.name || !isNum(c.lat) || !isNum(c.lng)) vOK = false;
  if (c.lat < -90 || c.lat > 90 || c.lng < -180 || c.lng > 180) vOK = false;
  if ("x" in c || "y" in c || "side" in c) vNoXY = false;
}
ok("S1 visited real lat/lng", vOK);
ok("S1 visited no plane x/y/side", vNoXY);
// label 值域锁（mirror journeys mode 三元值域同型）：map-data.js 分派唯一认
// c.label === "below"，其余非空值（typo「belwo」/中文/新词）静默落默认 callout——
// 重叠城对叠字回归无声无痕。新加坡/大阪 below 单点断言只锁既有两城的分派结果，
// 未来新增重叠城对手填 label 错值零覆盖（r186 未来条目洞同型）；null/缺位合法
// （默认 callout 分派），空串等杂值一并拒收
let vLbl = true;
for (const c of visited) {
  if (c.label != null && c.label !== "below") vLbl = false;
}
ok("S1 visited label below-or-null", vLbl);
const journeys = DB.journeys || [];
ok("S1 journeys >= 20 legs", journeys.length >= 20, String(journeys.length));
let jOK = true;
for (const j of journeys) {
  if (!j.from || !j.to) {
    jOK = false;
    break;
  }
  if (!isNum(j.from.lat) || !isNum(j.from.lng) || !isNum(j.to.lat) || !isNum(j.to.lng)) jOK = false;
  if (j.mode !== "flight" && j.mode !== "train" && j.mode !== "bus") jOK = false;
}
ok("S1 journeys from/to lat/lng + mode", jOK);
ok("S1 modeLabel keys", !!DB.modeLabel && !!DB.modeLabel.flight && !!DB.modeLabel.train && !!DB.modeLabel.bus);
// bus 段真实存在（trip4 大阪→东京夜行巴士 2024-12-13，轨迹 12-13 深夜关西机场→
// 12-14 晨东京 220 点连续走廊）：buildJourneys 归一化只认 train/flight 时 bus 会被
// 折成 flight 画成大圆弧——本断言钉死产物枚举不被归一化吞掉
ok(
  "S1 journeys has bus leg 大阪→东京",
  (DB.journeys || []).some((j) => j.mode === "bus" && j.from.name === "大阪" && j.to.name === "东京")
);

// tracks: Neon track_points 全量（pull_trackpoints_all.py 120m 径向去抖 + DP55m 抽稀，
// build 侧再二段 DP 600m 走廊抽稀 + 相邻同地衔接日 700m 合并），{date, points} 纯
// 轨迹、points 扁平 [lat,lng] 对——全时序足迹不按城市归属，city/trip 字段退役
const TRACK_SEGS_MIN = 250;
const TRACK_BUDGET = 12000;
const tracks = DB.tracks || [];
ok("S1 tracks >= segments floor", tracks.length >= TRACK_SEGS_MIN, String(tracks.length));
let tOK = true;
let tTotal = 0;
for (const t of tracks) {
  if (typeof t.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) tOK = false;
  if ("city" in t || "trip" in t) tOK = false;
  if (!Array.isArray(t.points) || t.points.length < 2) tOK = false;
  for (const p of t.points || []) {
    if (!Array.isArray(p) || !isNum(p[0]) || !isNum(p[1])) tOK = false;
    if (Array.isArray(p) && (p[0] < -90 || p[0] > 90 || p[1] < -180 || p[1] > 180)) tOK = false;
  }
  tTotal += (t.points || []).length;
}
ok("S1 tracks date/points, no city/trip", tracks.length > 0 && tOK);
ok("S1 tracks point budget", tTotal <= TRACK_BUDGET && tTotal > 0, `${tTotal} vs ${TRACK_BUDGET}`);
// GCJ02 贴街契约（值级对拍）：生产 tracks 必须是 materials 源（WGS84）经 wgs2gcj
// 转换的产物——抽样点逐一命中「全源点转换值集合」（toFixed(4) 同精度）。WGS 原值
// 与其 GCJ 转换值相距数百米，未转换的生产点不可能撞进集合，比启发式 lng 阈值硬
const SRC_TRACKS = JSON.parse(
  fs.readFileSync(path.join(ROOT, "materials", "tracks", "tracks_all.json"), "utf8")
);
const gcjSet = new Set();
for (const d of SRC_TRACKS.days || []) {
  for (const p of d.points) {
    const g = WG.wgs2gcj(p[0], p[1]);
    gcjSet.add(g[0].toFixed(4) + "," + g[1].toFixed(4));
  }
}
let linChecked = 0;
let linHit = 0;
let linBad = "";
for (const t of tracks) {
  for (const p of t.points) {
    linChecked++; // 全量对拍（Set 查询毫秒级，抽样反而造计数口径错位）
    if (gcjSet.has(p[0].toFixed(4) + "," + p[1].toFixed(4))) linHit++;
    else if (!linBad) linBad = `${t.date} ${p[0]},${p[1]}`;
  }
}
ok(
  "S1 tracks GCJ lineage from WGS source",
  linChecked > 0 && linHit === linChecked,
  `${linHit}/${linChecked}${linBad ? " miss " + linBad : ""}`
);

// 城际断档契约（走廊版）：>50km 相邻边只允许两种形态之一——(a) 走廊 DP 在长直段
// 产生的真几何弦：DP 只删点不移点 ⇒ 输出相邻两端点之间的全部源中间点距弦 ≤
// SMOOTH_EPS（Douglas-Peucker 数学保证）；源 55m 抽稀后长直段只留端点，弦下中间
// 点可少至 1 个，判据取 ≥1；(b) teleport（GPS 断档，端点在源序列里相邻）中间点
// 为 0，仍是假直线，必须切段移除。判据：每条 >50km 边在源轨迹（与 build 同源
// wgs2gcj + toFixed(4)，全日索引——弦可落合并段任一天）里按序定位两端点，要求
// ≥1 个中间源点且全部距弦 ≤800m（600 eps + 量化余量）——teleport 零中间点，
// 撤 splitByJump 即断档边全红（红绿实测见提交说明）
const JUMP_M = 50000;
const CHORD_EPS_M = 800;
const CHORD_MIN_MID = 1;
const dm = (a, b) => {
  const kx = 111320 * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
  return Math.hypot((b[1] - a[1]) * kx, (b[0] - a[0]) * 110540);
};
// 点到线段距离（米，平面近似，长弦量级够用）
function segDistM(p, a, b) {
  const vx = b[1] - a[1];
  const vy = b[0] - a[0];
  const len2 = vx * vx + vy * vy;
  let t = len2 === 0 ? 0 : ((p[1] - a[1]) * vx + (p[0] - a[0]) * vy) / len2;
  t = Math.max(0, Math.min(1, t));
  return dm([a[0] + vy * t, a[1] + vx * t], p);
}
// 同日源序列：date → GCJ 量化串数组（顺序即源轨迹时序）
const daySeq = new Map();
for (const d of SRC_TRACKS.days || []) {
  daySeq.set(d.date, d.points.map((p) => {
    const g = WG.wgs2gcj(p[0], p[1]);
    return g[0].toFixed(4) + "," + g[1].toFixed(4);
  }));
}
// 全源坐标 → 逐日出现位置（弦两端点可能落在合并段的后续日，按全源查同日有序对）
const srcOcc = new Map();
for (const [date, arr] of daySeq) {
  arr.forEach((k, i) => {
    if (!srcOcc.has(k)) srcOcc.set(k, []);
    srcOcc.get(k).push([date, i]);
  });
}
let tJump = 0;
let chordBad = "";
for (const t of tracks) {
  for (let i = 1; i < t.points.length; i++) {
    const a = t.points[i - 1];
    const b = t.points[i];
    if (dm(a, b) <= JUMP_M) continue;
    const aKey = a[0].toFixed(4) + "," + a[1].toFixed(4);
    const bKey = b[0].toFixed(4) + "," + b[1].toFixed(4);
    let sup = -1;
    for (const [date, ai] of srcOcc.get(aKey) || []) {
      const arr = daySeq.get(date);
      let bi = -1;
      for (let j = ai + 1; j < arr.length; j++) {
        if (arr[j] === bKey) {
          bi = j;
          break;
        }
      }
      if (bi < 0) continue;
      let nMid = 0;
      let allNear = true;
      for (let j = ai + 1; j < bi; j++) {
        const pj = arr[j].split(",").map(Number);
        if (segDistM(pj, a, b) > CHORD_EPS_M) {
          allNear = false;
          break;
        }
        nMid++;
      }
      if (allNear && nMid >= CHORD_MIN_MID) {
        sup = nMid;
        break;
      }
    }
    if (sup < 0) {
      tJump++;
      if (!chordBad) chordBad = `${t.date} ${a[0]},${a[1]}→${b[0]},${b[1]}`;
    }
  }
}
ok(
  "S1 tracks long-edge chord support (no teleport)",
  tJump === 0,
  `${tJump} unsupported${chordBad ? " e.g. " + chordBad : ""}`
);

// production wiring through map-data
const prodMarkers = MD.buildMarkers ? MD.buildMarkers(visited) : [];
ok("S1 markers length == visited", prodMarkers.length === visited.length);
ok(
  "S1 marker ids aligned with visited",
  prodMarkers.length > 0 && prodMarkers.every((m, i) => m.id === i && m.latitude === visited[i].lat)
);
// 经停微点生产数据对拍（数量快照钉住端点集——新 journey 落地门禁红一次逼一次
// 人工复核）：当前 24 个端点名，金边/新加坡/河内与 visited 同名 0km、海参崴与
// 符拉迪沃斯托克 2.9km 同城异写，四者被 40km 半径剔除后恰 20 个；id 从
// visited.length 起连续（markertap 落 _visited 之外按 id-base 查 _transit 的语义
// 前提），12px 微点皮肤、无 callout/label；name 全量在位（点名数据源不可缺位——
// name 缺位则点按 toast 出「undefined · 经停」）
const prodTransit = MD.buildTransitMarkers ? MD.buildTransitMarkers(journeys, visited) : [];
ok(
  "S1 transit markers count & ids",
  prodTransit.length === 21 &&
    prodTransit.every((m, k) => m.id === visited.length + k &&
      m.iconPath === "/assets/transit-dot.png" && m.width === 12 && m.height === 12 &&
      m.anchor.x === 0.5 && m.anchor.y === 0.5 && !m.callout && !m.label && !!m.name),
  String(prodTransit.length)
);
// 点名抽核：莫斯科/伊斯坦布尔/迪拜/雅加达四处包络外经停城 + 上海（trip4 红眼航班
// 端点新微点）的名字必须真实在位（21 个 name 里找得到这五处，防端点数据被静默
// 换名后点名失效）
ok(
  "S1 transit names spot check",
  ["莫斯科", "伊斯坦布尔", "迪拜", "雅加达", "上海"].every((n) =>
    prodTransit.some((m) => m.name === n)
  )
);
// 端点全覆盖（本轮动机的反向断言）：每个 journeys 端点城市要么落 visited 半径内
// （到访光晕点已覆盖），要么恰有一个微点坐标精确重合——「弧线飞进画面无点可落」
// 从机制上不可能复发
{
  const eps = MD.TRANSIT_VISIT_RADIUS_KM;
  const covered = typeof MD.cityDistanceKm === "function" && DB.journeys.every((j) =>
    [j.from, j.to].every((e) =>
      visited.some((c) => MD.cityDistanceKm(e, c) < eps) ||
      prodTransit.some((m) => m.latitude === e.lat && m.longitude === e.lng)
    )
  );
  ok("S1 transit endpoint coverage", covered);
}
// 同名城坐标单值对账（r64 跨源分裂面）：同名端点在 visited（build 管线 GPS 生成）
// 与 journeys（手维护）两侧各现一次，transitCities 按名去重首现静默取值、上行
// coverage 对到访同名端点走 40km 半径分支放行——同名坐标漂移后弧线端点不落到
// 到访光晕点/微点（最多 40km 内悬空），编译期无感。契约是一个城名恰一个坐标
// 真源（上方「金边/新加坡/河内与 visited 同名 0km」注释的值面）；同城异写别名
//（海参崴/符拉迪沃斯托克 2.9km）不同名不在本面，仍由半径语义自理。非到访同名
// 分裂与上行 coverage 的精确坐标分支双红同根（防御纵深），到访同名集体漂移是
// 本断言独占面
{
  const nameCoords = new Map();
  const bindName = (name, lat, lng) => {
    if (!name) return;
    if (!nameCoords.has(name)) nameCoords.set(name, new Set());
    nameCoords.get(name).add(`${lat},${lng}`);
  };
  for (const c of visited) bindName(c.name, c.lat, c.lng);
  for (const j of journeys) for (const e of [j.from, j.to]) bindName(e.name, e.lat, e.lng);
  const coordSplit = [];
  for (const [name, coords] of nameCoords) {
    if (coords.size > 1) coordSplit.push(`${name}:${[...coords].join("|")}`);
  }
  ok("S1 same-name city coords single value", coordSplit.length === 0, coordSplit.join(", "));
}
// 停留天数（构建端轨迹就近记天）：1..365 整数；max ≥ 4 防「全兜底 1 天」——
// 轨迹记天管道断了时全城退 1 天，尺寸分级静默失效
ok(
  "S1 visited days from tracks",
  visited.length > 0 && visited.every((c) => Number.isInteger(c.days) && c.days >= 1 && c.days <= 365) &&
    Math.max(...visited.map((c) => c.days)) >= 4
);
// 逐城停留天数精确对拍（visited-cities.json 顺序）：统计行「停留 N 天」与点尺寸
// 分级吃同一份天数，这里钉住生产端逐城值——轨迹记天管道变化（新 trip 落地/半径
// 调整）门禁红一次逼一次人工复核，防统计行静默读错数
ok(
  "S1 visited days exact per city",
  JSON.stringify(visited.map((c) => c.days)) === JSON.stringify([4, 2, 1, 3, 2, 4, 2]),
  JSON.stringify(visited.map((c) => c.days))
);
// 标签分派互斥（callout/label 同 marker 互斥）：每个 marker 恰有其一，样式字段
// 各自正确；label anchorY 跟尺寸走（marker 半高 + 2px 间隙）、anchorX 恒 0（盒
// 中心语义水平居中，真渲染探针定案——独立字面量对拍非 MD.LABEL_STYLE 引用
// ——4506ed2 同款教训，回滚后引用 undefined TypeError 崩溃而非优雅红）；
// 重叠城市对专断言（生产数据单点：新加坡 below-label、新山 callout）
ok(
  "S1 markers label dispatch exclusive",
  prodMarkers.length > 0 && prodMarkers.every((m) =>
    (!!m.callout) !== (!!m.label) &&
    (!m.label || (m.label.content && m.label.anchorX === 0 && m.label.anchorY === m.width / 2 + 2 &&
      m.label.bgColor === "#fffdf8ff" && m.label.fontSize === 10)) &&
    (!m.callout || (m.callout.display === "ALWAYS" &&
      m.callout.bgColor === "#fffdf8ff" && m.callout.borderWidth === 0 &&
      m.callout.fontSize === 10 && m.callout.content))
  )
);
// 标签纯城名（用户定案 2026-12-13 天数不上图）：全量生产 markers 的标签文字 =
// 城名——文字层若回潮带「· N天」后缀即红（尺寸分级与统计行仍各吃各的 days）
ok(
  "S1 markers label text pure city name",
  prodMarkers.length === visited.length && prodMarkers.every((m, i) =>
    (m.callout || m.label).content === visited[i].name
  )
);
const sgIdx = visited.map((c, i) => (c.name === "新加坡" ? i : -1)).filter((i) => i >= 0);
const jbIdx = visited.map((c, i) => (c.name === "新山" ? i : -1)).filter((i) => i >= 0);
ok(
  "S1 Singapore below-label Johor callout",
  sgIdx.length === 1 && jbIdx.length === 1 &&
    prodMarkers[sgIdx[0]].label && !prodMarkers[sgIdx[0]].callout &&
    prodMarkers[jbIdx[0]].callout && !prodMarkers[jbIdx[0]].label
);
// 东京/大阪 below 分派维持手工定案：纯城名后两标签各 ~26px（2 字×10px+padding，
// halfOf 同款算法），首帧 4.147° 经度差≈33px 已不小于半宽和——叠字根因已随天数
// 后缀撤除消失，但分派不因文字变窄翻烙饼（below 型视觉稳定优先，新加坡/新山同款）
const tkIdx = visited.map((c, i) => (c.name === "东京" ? i : -1)).filter((i) => i >= 0);
const osIdx = visited.map((c, i) => (c.name === "大阪" ? i : -1)).filter((i) => i >= 0);
ok(
  "S1 Osaka below-label Tokyo callout",
  tkIdx.length === 1 && osIdx.length === 1 &&
    prodMarkers[osIdx[0]].label && !prodMarkers[osIdx[0]].callout &&
    prodMarkers[tkIdx[0]].callout && !prodMarkers[tkIdx[0]].label
);
// 新加坡 4 天顶档 32px：label anchorY = 32/2+2 = 18（顶档下 32 天封顶值恒定，
// 未来再加行程不变）；anchorX 恒 0 盒中心居中（-35 左上角语义是前版根因：把
// 「新加坡 · 4天」整体左推 35px 盒左缘出视口裁字——标签已撤天数后缀纯城名）
ok(
  "S1 Singapore top-tier 32px label anchorY 18 anchorX 0",
  sgIdx.length === 1 && prodMarkers[sgIdx[0]].width === 32 && prodMarkers[sgIdx[0]].height === 32 &&
    prodMarkers[sgIdx[0]].label?.anchorY === 18 && prodMarkers[sgIdx[0]].label?.anchorX === 0 &&
    prodMarkers[sgIdx[0]].label?.content === "新加坡"
);
// 标记尺寸分级（cairn sized by days）：width===height 且落三档集合；对拍用独立
// 字面量档位逻辑（非 MD.sizeForDays 引用——回滚后引用是 undefined TypeError
// 崩溃而非优雅红，4506ed2 同款教训；独立实现对拍也防 tautology）
ok(
  "S1 markers sized by days tiers",
  prodMarkers.length > 0 && prodMarkers.every((m, i) => {
    const tier = visited[i].days >= 4 ? 32 : visited[i].days >= 2 ? 28 : 24;
    return m.iconPath === "/assets/marker-dot.png" && m.width === m.height &&
      [24, 28, 32].includes(m.width) && m.width === tier && m.anchor.x === 0.5;
  })
);
// 辉光层数据已撤：build.js 不再发 glowTracks，DB 层不得有此字段（回潮即红，
// 与 S0 常量/builder 撤除断言同口径三面合围）
ok("S1 glowTracks data removed", DB.glowTracks === undefined);
const prodRoutes = MD.buildRoutes ? MD.buildRoutes(journeys) : [];
ok("S1 routes length == journeys", prodRoutes.length === journeys.length);

// ---- S2 fixture unit tests ----
// days 分档直测：1→24 基线 / 缺 days 兜底 24 / 5→32 顶档 / 3→28 中档
const FIX = [
  { name: "A", country: "CA", trip: 1, lat: 35, lng: 100, days: 1 },
  { name: "B", country: "JP", trip: null, lat: 20, lng: -30 },
  { name: "C", country: "SG", trip: 2, lat: 1.35, lng: 103.82, label: "below", days: 5 },
  { name: "D", country: "VN", trip: 3, lat: 21, lng: 105.85, days: 3 }
];
const FM = MD.buildMarkers ? MD.buildMarkers(FIX) : [];
ok("S2 markers passthrough + id", FM.length === 4 && FM[0].id === 0 && FM[1].id === 1 && FM[2].id === 2 && FM[3].id === 3);
ok("S2 marker coords", FM[0] && FM[0].latitude === 35 && FM[1].longitude === -30);
// 尺寸分级夹具（字面量断言非 MD.sizeForDays 引用——回滚后引用是 undefined
// TypeError 崩溃而非优雅红，4506ed2 同款教训）
ok(
  "S2 marker size tiers by days",
  FM[0] && FM[0].width === 24 && FM[0].height === 24 &&
    FM[1] && FM[1].width === 24 && FM[1].height === 24 &&
    FM[2] && FM[2].width === 32 && FM[2].height === 32 &&
    FM[3] && FM[3].width === 28 && FM[3].height === 28
);
ok(
  "S2 callout ALWAYS + content",
  FM[0] && FM[0].callout && FM[0].callout.display === "ALWAYS" && FM[0].callout.content === "A" &&
    FM[1] && FM[1].callout && FM[1].callout.content === "B"
);
ok(
  "S2 callout cairn label style",
  FM[0] && FM[0].callout &&
    FM[0].callout.bgColor === "#fffdf8ff" &&
    FM[0].callout.borderWidth === 0 &&
    FM[0].callout.fontSize === 10 &&
    FM[1] && FM[1].callout && FM[1].callout.bgColor === "#fffdf8ff"
);
// 夹具分派互斥断言（字面量断言非 MD.LABEL_STYLE 引用——回滚后引用常量是
// undefined TypeError 崩溃而非优雅红，4506ed2 同款教训，字面量更硬）：anchorX
// 恒 0 盒中心语义居中（真渲染探针定案）
ok(
  "S2 label below dispatch",
  FM[2] && FM[2].label && FM[2].label.content === "C" &&
    FM[2].label.anchorX === 0 && FM[2].label.anchorY === 18 &&
    FM[2].label.bgColor === "#fffdf8ff" && !FM[2].callout
);
const FJ = [
  { mode: "flight", from: { lat: 35, lng: 100 }, to: { lat: 20, lng: -30 } },
  { mode: "train", from: { lat: 1, lng: 2 }, to: { lat: 3, lng: 4 } },
  { mode: "ferry", from: { lat: 0, lng: 0 }, to: { lat: 1, lng: 1 } },
  { mode: "bus", from: { lat: 5, lng: 5 }, to: { lat: 6, lng: 6 } }
];
const FR = MD.buildRoutes ? MD.buildRoutes(FJ) : [];
ok(
  "S2 route arc endpoints exact",
  FR[0] && Math.abs(FR[0].points[0].latitude - 35) < 1e-9 && Math.abs(FR[0].points[0].longitude - 100) < 1e-9 &&
    Math.abs(FR[0].points[FR[0].points.length - 1].latitude - 20) < 1e-9 &&
    Math.abs(FR[0].points[FR[0].points.length - 1].longitude + 30) < 1e-9
);
// 形态按语义分：flight 大圆弧 49 采样、ferry（未知 mode 同 flight 弧）49 采样、
// train/bus 陆路贴地直连恰 2 点（京沪高铁画成弧线是形态错误；夜行巴士同款陆路）
ok("S2 route flight arc 49 samples", FR[0] && FR[0].points.length === 49);
ok("S2 route ferry (unknown mode) arc 49 samples", FR[2] && FR[2].points.length === 49);
ok(
  "S2 route train direct line 2 pts",
  FR[1] && FR[1].points.length === 2 &&
    Math.abs(FR[1].points[0].latitude - 1) < 1e-9 && Math.abs(FR[1].points[0].longitude - 2) < 1e-9 &&
    Math.abs(FR[1].points[1].latitude - 3) < 1e-9 && Math.abs(FR[1].points[1].longitude - 4) < 1e-9
);
ok(
  "S2 route bus direct line 2 pts",
  FR[3] && FR[3].points.length === 2 &&
    Math.abs(FR[3].points[0].latitude - 5) < 1e-9 && Math.abs(FR[3].points[1].latitude - 6) < 1e-9
);
// 北半球西向航班大圆弧向高纬（北）鼓出，高于起讫直线中点（航旅纵横同款弧形）
const ARC = MD.gcArc ? MD.gcArc(34.6937, 135.5023, 43.1155, 131.8855) : [];
const arcMid = ARC[Math.floor(ARC.length / 2)];
ok(
  "S2 gcArc bulges poleward",
  arcMid && arcMid.latitude > (34.6937 + 43.1155) / 2,
  arcMid ? String(arcMid.latitude) : "no arc"
);
ok(
  "S2 gcArc degenerate = 2 pts",
  MD.gcArc && MD.gcArc(1, 2, 1, 2).length === 2 && MD.gcArc(1, 2, 1, 2)[0].latitude === 1
);
ok("S2 route colors by mode (8-digit alpha c0)", FR[0] && FR[0].color === "#a4452cc0" && FR[1] && FR[1].color === "#5b6470c0" && FR[2] && FR[2].color === "#a4452cc0" && FR[3] && FR[3].color === "#5b6470c0");
// 航线不带箭头：49 采样点上 arrowLine 沿段画箭头挤成毛毛虫（航旅纵横本就是干净弧线）
ok("S2 route width no arrow", FR.length === 4 && FR.every((r) => r.width === (MD.ROUTE_STYLE && MD.ROUTE_STYLE.width) && !r.arrowLine));
// 轨迹线：走廊纹理层（宽 2 实线低透明——半透明写进 TRACK_COLOR 8 位色，无独立
// alpha 属性）、扁平 [lat,lng] 对按下标转 {latitude,longitude}、不上箭头
const FT = [
  { date: "2024-01-01", points: [[1, 2], [3, 4]] }
];
const FTs = MD.buildTrackLines ? MD.buildTrackLines(FT) : [];
ok(
  "S2 trackLine style",
  FTs.length === 1 && FTs[0].dottedLine === false && FTs[0].arrowLine === false && FTs[0].width === 2 &&
    FTs[0].color === MD.TRACK_COLOR && !("alpha" in FTs[0])
);
ok(
  "S2 trackLine coords passthrough",
  FTs[0] && FTs[0].points[0].latitude === 1 && FTs[0].points[0].longitude === 2 && FTs[0].points[1].latitude === 3
);
// 辉光层 fixture 已随 buildGlowLines 撤除（S0 撤除断言守 builder 出口）
// 装配序：轨迹走廊纹理层垫底，航线事件层在上（辉光撤层后两层；buildPolylines
// 收两参——第三参入口一并撤掉，传多余参数的调用点属回潮）
const FP = MD.buildPolylines ? MD.buildPolylines(FJ, FT) : [];
ok(
  "S2 polylines order tracks-under-routes",
  FP.length === 5 && FP[0].dottedLine === false && FP[0].arrowLine === false &&
    FP[0].color === MD.TRACK_COLOR && FP[0].width === MD.TRACK_STYLE.width &&
    FP[4].width === 2 && !FP[4].arrowLine && FP[4].color === "#5b6470c0"
);
// 生产数据装配量数
const prodTracks = MD.buildTrackLines ? MD.buildTrackLines(tracks) : [];
ok("S1 trackLines length == tracks", prodTracks.length === tracks.length);
const prodPolylines = MD.buildPolylines ? MD.buildPolylines(journeys, tracks) : [];
ok(
  "S1 polylines == tracks + journeys",
  prodPolylines.length === tracks.length + journeys.length
);
// fitView 独立夹具（2 城）：与 FIX 分离——markers 加城（label 分派测试城）不再
// 牵动 fitView 几何精确断言
const FITFIX = [
  { name: "A", country: "CA", trip: 1, lat: 35, lng: 100 },
  { name: "B", country: "JP", trip: null, lat: 20, lng: -30 }
];
const FIT = MD.fitView ? MD.fitView(FITFIX) : null;
ok(
  "S2 fitView center midpoint",
  FIT && Math.abs(FIT.center.latitude - 27.5) < 1e-9 && Math.abs(FIT.center.longitude - 35) < 1e-9
);
// include-points 包围盒外扩 12%（Google Maps padding 语义）：城市点 + 4 外扩角点，
// FIX bbox lat 20..35 / lng -30..100 → 外扩后 lat 18.2..36.8 / lng -45.6..115.6；
// 单城 span=0 角点与城市重合，视口自然收紧
ok(
  "S2 fitView bbox padding corners",
  FIT && Array.isArray(FIT.includePoints) && FIT.includePoints.length === 6 &&
    MD.FIT_PAD === 0.12 &&
    FIT.includePoints.some((p) => Math.abs(p.latitude - 18.2) < 1e-9 && Math.abs(p.longitude - -45.6) < 1e-9) &&
    FIT.includePoints.some((p) => Math.abs(p.latitude - 36.8) < 1e-9 && Math.abs(p.longitude - 115.6) < 1e-9) &&
    FIT.includePoints.some((p) => p.latitude === 35 && p.longitude === 100)
);
// clamp 防越界：高纬城市外扩角不得越 ±85
{
  const FIXPOLAR = [{ name: "P", country: "NO", trip: null, lat: 84, lng: 100 }];
  const FITP = MD.fitView ? MD.fitView(FIXPOLAR) : null;
  ok(
    "S2 fitView clamp at ±85/±180",
    FITP && FITP.includePoints.length === 5 &&
      FITP.includePoints.every((p) => p.latitude >= -85 && p.latitude <= 85 && p.longitude >= -180 && p.longitude <= 180)
  );
}
// fitBounds 完整 geometry 语义：flight 弧线中途极值计入包络——大圆弧向高纬鼓出
// （夹具 35,100→20,-30 弧顶 lat 51.8357 高出城市上缘 35 达 17°），只并城市点则
// 弧顶被视口上缘裁断；外扩角随包络上移（55.656 vs 纯城市 36.8），纬向极值精确
// 对拍弧顶推导值。train 直连端点即城市，包络退回纯城市几何（center 27.5 不动）；
// 单参调用（ journeys 缺省）向后兼容，上面的 FIT 断言已钉住
{
  const FITC = [
    { name: "A", country: "CA", trip: 1, lat: 35, lng: 100 },
    { name: "B", country: "JP", trip: null, lat: 20, lng: -30 }
  ];
  const FITA = MD.fitView ? MD.fitView(FITC, [{ from: { lat: 35, lng: 100 }, to: { lat: 20, lng: -30 }, mode: "flight" }]) : null;
  ok(
    "S2 fitView envelope covers flight arc apex",
    FITA && FITA.includePoints.length === 6 &&
      FITA.includePoints.some((p) => Math.abs(p.latitude - 55.65596222197382) < 1e-6 && p.longitude === -45.6) &&
      FITA.includePoints.some((p) => Math.abs(p.latitude - 16.179718333359947) < 1e-6 && p.longitude === -45.6)
  );
  const FITT = MD.fitView ? MD.fitView(FITC, [{ from: { lat: 35, lng: 100 }, to: { lat: 20, lng: -30 }, mode: "train" }]) : null;
  ok(
    "S2 fitView train segment keeps city envelope",
    FITT && Math.abs(FITT.center.latitude - 27.5) < 1e-9 && FITT.includePoints.length === 6
  );
  // bus 与 buildRoutes 两点直连同侧（夜行巴士陆路语义，第 12 轮巡查定案）——包络
  // 假设必须与绘制形态同源：fitView 把 bus 段当弧算会算进实际没画的弧顶极值
  //（同款夹具下弧顶 55.656 会把包络撑出 17°，center 偏到 37.65）
  const FITB = MD.fitView ? MD.fitView(FITC, [{ from: { lat: 35, lng: 100 }, to: { lat: 20, lng: -30 }, mode: "bus" }]) : null;
  ok(
    "S2 fitView bus segment keeps city envelope",
    FITB && Math.abs(FITB.center.latitude - 27.5) < 1e-9 && FITB.includePoints.length === 6
  );
}
// 最小缩放钳制分支（scale 3 下限语义）：全量包络（含 12% 外扩）宽过
// 5.689×windowWidth 度时地图钳在 scale 3、组件居中不受控（实测 7 个到访点被挤
// 进屏幕右缘 1/4、莫斯科/东京/大阪/符拉迪沃斯托克整点出画）——装不下时退「到访
// 点框定」：弧线照常绘制、端点出画是「网络延伸到屏外」的诚实信号。夹具到访 2 城
// （上海 31.2/121.5、广州 23.1/113.3）+ flight 航段去伦敦（51.5/-0.1）：全量包络
// 外扩后 lng 跨 151° > 390px 视口最小缩放 68.56° → 钳制分支，include-points 退
// 纯到访点几何（外扩角 lat 22.128..32.172 / lng 112.312..122.488，center 27.15/117.4）；
// 宽视口 1500px（阈值 263.7°）画得下 → 保持全量包络（伦敦端外扩角 lng -14.78 在列）
{
  const FITW = [
    { name: "S", country: "CN", trip: 1, lat: 31.2, lng: 121.5 },
    { name: "G", country: "CN", trip: 2, lat: 23.1, lng: 113.3 }
  ];
  const FITJ = [{ from: { lat: 31.2, lng: 121.5 }, to: { lat: 51.5, lng: -0.1 }, mode: "flight" }];
  const FITCL = MD.fitView ? MD.fitView(FITW, FITJ, 390) : null;
  ok(
    "S2 fitView min-zoom clamp falls back to visited envelope",
    FITCL && FITCL.includePoints.length === 6 &&
      Math.abs(FITCL.center.latitude - 27.15) < 1e-9 &&
      Math.abs(FITCL.center.longitude - 117.4) < 1e-9 &&
      FITCL.includePoints.every((p) => p.longitude > 100) && // 伦敦端/弧线西极值不入包络
      FITCL.includePoints.some((p) => Math.abs(p.latitude - 22.128) < 1e-9 && Math.abs(p.longitude - 112.316) < 1e-9) &&
      FITCL.includePoints.some((p) => Math.abs(p.latitude - 32.172) < 1e-9 && Math.abs(p.longitude - 122.484) < 1e-9)
  );
  const FITFI = MD.fitView ? MD.fitView(FITW, FITJ, 1500) : null;
  ok(
    "S2 fitView wide viewport keeps full-geometry envelope",
    FITFI && FITFI.includePoints.length === 6 &&
      FITFI.includePoints.some((p) => p.longitude < -10) // 伦敦端入包络 = 全量几何路径
  );
  // windowWidth 缺省视作无穷宽（老调用/单参兼容，全量包络语义不变）
  const FITLN = MD.fitView ? MD.fitView(FITW, FITJ) : null;
  ok(
    "S2 fitView width-omitted keeps full-geometry envelope",
    FITLN && FITLN.includePoints.some((p) => p.longitude < -10)
  );
}

// ---- S3 page wiring ----
const js = fs.readFileSync(path.join(IDX, "index.js"), "utf8");
const wxml = fs.readFileSync(path.join(IDX, "index.wxml"), "utf8");
const wxss = fs.readFileSync(path.join(IDX, "index.wxss"), "utf8");
ok("S3 js requires map-data", js.includes('require("./map-data.js")'));
ok(
  "S3 js assembles markers/polylines/includePoints",
  js.includes("buildMarkers(visited)") && js.includes("buildPolylines(") &&
    js.includes("DB.tracks") && js.includes("includePoints")
);
// 首帧包络双参接线：fitView 必须吃到 journeys（弧线中途极值计入包络，fitBounds
// 完整 geometry 语义）——退回单参则 FV5802 弧顶 61°N 被视口上缘裁断，门禁红；
// 第三参窗口宽供最小缩放钳制判定（scale 3 装不下退到访点框定），撤参退回无穷宽
// 全量包络 = 钳制分支永不触发，门禁红
ok(
  "S3 js fitView two-arg wiring",
  /fitView\(visited,\s*DB\.journeys\s*\|\|\s*\[\],\s*win\.windowWidth\)/.test(js)
);
ok(
  "S3 js markertap -> trip navigate",
  js.includes("onMarkerTap") && js.includes("markerId") && js.includes("/pages/trip/trip?id=")
);
ok("S3 js no canvas engine", !/map-logic|map-draw|map-gesture|map-frame|createGesture|drawFrame|renderMap/.test(js));
// 回到足迹退役：onHomeTap 零残留；createMapContext 随「回到足迹」一并退役不得回流
ok("S3 js no home-btn glue", !js.includes("onHomeTap"));
// 缩放档位联动退役：regionchange/getScale/shouldShowTracks/createMapContext 零残留——
// 真机链路不稳导致轨迹整层不可见，纹理层恒显（半透明 8 位色）取代缩放 declutter
ok(
  "S3 js no regionchange glue",
  !js.includes("onRegionChange") && !js.includes("getScale") &&
    !js.includes("shouldShowTracks") && !js.includes("createMapContext")
);
ok("S3 js first frame full polylines", /routes:\s*buildPolylines\(/.test(js));
// 辉光层接线已撤：装配层不得再引用 DB.glowTracks（回潮即红，与 S0/S1 撤除断言合围）
ok("S3 js glowTracks removed", !js.includes("DB.glowTracks"));
// 经停微点接线：buildTransitMarkers 必须引入并 concat 进 markers——撤接线则
// 21 处经停端点无点可落（弧线飞进画面的锚缺失），门禁红
ok(
  "S3 js transit wiring",
  js.includes("buildTransitMarkers") &&
    /markers:\s*buildMarkers\(visited\)\.concat\(buildTransitMarkers\(/.test(js)
);
// 微点点名接线（渐进披露）：onLoad 建 _transit id→城名索引（与 markers 装配
// 同源同份），onMarkerTap 查 _visited 落空后按 id-visited.length 查 _transit
// 出「城名 · 经停」toast——撤任一侧则微点回退死点（点了零反馈的交互死角）
ok(
  "S3 js transit tap toast wiring",
  /this\._transit\s*=\s*buildTransitMarkers\(/.test(js) &&
    /_transit\s*\|\|\s*\[\]\)\[id\s*-\s*this\._visited\.length\]/.test(js) &&
    js.includes("· 经停")
);
// 航线段点名接线：bindlinetap 事件 + onLineTap 处理器 + journeySegmentAtLine 映射
// + _lineBase 基线（轨迹段数，buildPolylines 装配序同源；辉光撤层后基线只有轨迹）
// ——撤任一侧则航线回退死点（点线零反馈，与微点点名同构的渐进披露缺一角）
ok(
  "S3 js line tap toast wiring",
  /bindlinetap="onLineTap"/.test(wxml) &&
    /onLineTap\(e\)/.test(js) &&
    /journeySegmentAtLine\(/.test(js) &&
    /this\._lineBase\s*=\s*\(DB\.tracks\s*\|\|\s*\[\]\)\.length/.test(js) &&
    js.includes("—")
);
// r94: 小程序 onLineTap 班次号 tag 推导行为级对账（航线点按唯一用户可见反馈，
// r54 死键 j.flight 实锤修复位的运行时兑现）。bindlinetap 回传下标映射到 journey
// 段后 tag 三层推导：j.no 在位出班次号（航班号/车次号同语义——r54 前版读 j.flight
// 死键恒空，点名从未出过班次号）、缺位按 mode 兜底（train→列车/bus→巴士/其他→
// 航班）、j 映射落空静默返回（点背景不响应）——tag 漂移直接挂用户可见 toast 文案，
// 编译期无感（995 行 wiring 断言只咬 bindlinetap/onLineTap/journeySegmentAtLine/
// _lineBase 四 token 接线字面，tag 推导行为唯本断言咬）。行为级：提取 onLineTap
// 方法体（match 到 \n  }, Page 对象方法唯一收口），eval 改装为 function(e)（this
// 由 fn.call 绑定 mock 上下文——this 是关键字不能作箭头参数，r87 误命名教训的
// 上下文变体），自由变量 journeySegmentAtLine/wx 在 eval 作用域局部注入（gate 内
// 零同名声明先证），gate 内实跑四态：no 在位→CA1831、train→列车、bus→巴士、
// other→航班（mock 记录 showToast 文案全串比对），任一漂移报文带 got 直指，提取
// 失败/eval 异常 try/catch 转 lineTagBad 直指。
let lineTagBad = "";
const lineTagSeg = js.match(/onLineTap\(e\) \{[\s\S]*?\n  \},/);
if (!lineTagSeg) lineTagBad = "onLineTap 未匹配";
else
  try {
    const journeySegmentAtLine = (idx, base, arr) => (arr || [])[idx - base] || null;
    const lineTagToasts = [];
    const wx = { showToast: (o) => lineTagToasts.push(o.title) };
    const lineTagFn = eval("(function (e) {" + lineTagSeg[0].replace("onLineTap(e) {", "").replace(/\n  \},$/, "") + "})");
    const lineTagJ = { no: "CA1831", mode: "flight", from: { name: "北京" }, to: { name: "迪拜" } };
    const lineTagCtx = { _journeys: [null, lineTagJ, null], _lineBase: 2 };
    const tagAt = (no, mode) => {
      lineTagToasts.length = 0;
      lineTagJ.no = no; lineTagJ.mode = mode;
      lineTagFn.call(lineTagCtx, { detail: { lineIndex: 3 } });
      return lineTagToasts[0];
    };
    if (tagAt("CA1831", "flight") !== "CA1831 · 北京—迪拜") lineTagBad = "no 在位丢: " + JSON.stringify(lineTagToasts);
    else if (tagAt(undefined, "train") !== "列车 · 北京—迪拜") lineTagBad = "train 兜底漂移: " + JSON.stringify(lineTagToasts);
    else if (tagAt(undefined, "bus") !== "巴士 · 北京—迪拜") lineTagBad = "bus 兜底漂移: " + JSON.stringify(lineTagToasts);
    else if (tagAt(undefined, "flight") !== "航班 · 北京—迪拜") lineTagBad = "other 兜底漂移: " + JSON.stringify(lineTagToasts);
  } catch (e) {
    lineTagBad = `onLineTap tag eval 异常: ${e.message}`;
  }
ok("S3 mp onLineTap tag derive", lineTagBad === "", lineTagBad);
// r95: 小程序 onMarkerTap 五分支行为级对账（标记点按唯一交互路径，963 wiring
// 字面断言之上的运行时兑现）。五分支：_visited 守卫落空静默、id 解析（detail
// markerId 优先 e.markerId 兜底）、m 落空查 _transit 出「城名 · 经停」点名（设计
// 内在节流前 return——点名不节流，注释实锤）、500ms 节流（双击缩放与点按并存防
// 双跳）、m.trip 三元（有帖 navigateTo、无帖「城名 · 手帖未至」）——任一分支漂
// 移直接挂用户可见交互（死点/双跳/断链导航），编译期无感（963 行只咬 onMarkerTap/
// markerId/trip?id 三 token 字面、987 行只咬 _transit 装配字面、2663 行只咬数据
// id 对账——五分支运行时行为唯本断言咬）。行为级：提取 onMarkerTap 方法体（match
// 到 \n  }, Page 对象方法唯一收口），eval 改装为 function(e)（this 由 fn.call 绑
// 定 mock 上下文，wx 局部注入记录 navigateTo/showToast），gate 内实跑五态：trip
// 导航 url 全串、未至 toast、transit 点名 toast、节流拦截（开帖后立即重按 navs
// 不增）、越界静默，任一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转
// markerTapBad 直指。
let markerTapBad = "";
const markerTapSeg = js.match(/onMarkerTap\(e\) \{[\s\S]*?\n  \},/);
if (!markerTapSeg) markerTapBad = "onMarkerTap 未匹配";
else
  try {
    const wx = { navs: [], toasts: [], navigateTo: function (o) { this.navs.push(o.url); }, showToast: function (o) { this.toasts.push(o.title); } };
    const markerTapFn = eval("(function (e) {" + markerTapSeg[0].replace("onMarkerTap(e) {", "").replace(/\n  \},$/, "") + "})");
    const mpVisited = [{ name: "北京", trip: "t1" }, { name: "喀什" }];
    const mpCtx = { _visited: mpVisited, _transit: [{ name: "杜布罗夫尼克" }], _lastOpen: 0 };
    const mpTap = (markerId, lastOpen) => {
      mpCtx._lastOpen = lastOpen === undefined ? 0 : lastOpen;
      wx.navs.length = 0; wx.toasts.length = 0;
      markerTapFn.call(mpCtx, { detail: { markerId } });
    };
    mpTap(0);
    if (wx.navs[0] !== "/pages/trip/trip?id=t1") markerTapBad = "trip 导航漂移: " + JSON.stringify({ navs: wx.navs, toasts: wx.toasts });
    else {
      mpTap(1);
      if (wx.toasts[0] !== "喀什 · 手帖未至") markerTapBad = "未至 toast 漂移: " + JSON.stringify(wx.toasts);
      else {
        mpTap(2);
        if (wx.toasts[0] !== "杜布罗夫尼克 · 经停") markerTapBad = "transit 点名漂移: " + JSON.stringify(wx.toasts);
        else {
          mpTap(0);
          mpTap(0, Date.now());
          if (wx.navs.length !== 0) markerTapBad = "节流失效: " + JSON.stringify(wx.navs);
          else {
            mpTap(3);
            if (wx.navs.length || wx.toasts.length) markerTapBad = "越界未静默: " + JSON.stringify({ navs: wx.navs, toasts: wx.toasts });
          }
        }
      }
    }
  } catch (e) {
    markerTapBad = `onMarkerTap eval 异常: ${e.message}`;
  }
ok("S3 mp onMarkerTap five-branch", markerTapBad === "", markerTapBad);
// r96: mp trip.js toSections 图集装配行为级对账（mp 详情页块流唯一派生点，wxml
// 全部 section 消费出自它）。算法三面：外层合并判（b.t==="img" 且下一块也是 img
// 才开组——判删后半后单图误包成横滑图集）、内层收集（while 咬 t==="img" 到断组
// 为止——恒真后 video 等非图块被吞进组）、gallery alt 兜底（b.alt||""——删后
// alt undefined 泄漏 wxml 图注）。任一漂移直接挂整页图集装配（单图误组/video 吞
// 组/图注空），编译期无感（S4 r40 wx:key 对账只咬 wxml↔js 属性字面量存在性非
// 装配行为——图集装配运行时唯本断言咬）。行为级：提取 toSections 顶层函数体
// （match function toSections\(blocks\) 到 \n}，1 次唯一），eval 直接成函数无
// Page 依赖，gate 内实跑三态：相邻双图成组（组序 p,gallery,v + imgs 两项 alt""
// blockIdx 1/2 全串）、单图透传不成组、video 断组，任一漂移报文带 got 直指，
// 提取失败/eval 异常 try/catch 转 sectionsBad 直指。
let sectionsBad = "";
const mpTripSrc = fs.readFileSync(path.join(MP, "pages", "trip", "trip.js"), "utf8");
const toSecSeg = mpTripSrc.match(/function toSections\(blocks\) \{[\s\S]*?\n\}/);
if (!toSecSeg) sectionsBad = "toSections 未匹配";
else
  try {
    const toSections = eval("(" + toSecSeg[0] + ")");
    const blk = (t, extra) => Object.assign({ t }, extra);
    const r1 = toSections([blk("p", { x: 1 }), blk("img", { src: "a" }), blk("img", { src: "b" }), blk("v")]);
    const gal = r1.find((s) => s.t === "gallery");
    if (r1.map((s) => s.t).join() !== "p,gallery,v") sectionsBad = "组序漂移: " + JSON.stringify(r1.map((s) => s.t));
    else if (!gal || JSON.stringify(gal.imgs) !== JSON.stringify([{ src: "a", alt: "", blockIdx: 1 }, { src: "b", alt: "", blockIdx: 2 }])) sectionsBad = "gallery 收集漂移: " + JSON.stringify(gal);
    else {
      const r2 = toSections([blk("img", { src: "solo" })]);
      if (JSON.stringify(r2) !== JSON.stringify([{ t: "img", src: "solo", blockIdx: 0 }])) sectionsBad = "单图透传漂移: " + JSON.stringify(r2);
      else {
        const r3 = toSections([blk("img", { src: "a" }), blk("video", { src: "v" }), blk("img", { src: "b" })]);
        if (r3.map((s) => s.t).join() !== "img,video,img") sectionsBad = "video 断组漂移: " + JSON.stringify(r3.map((s) => s.t));
      }
    }
  } catch (e) {
    sectionsBad = `toSections eval 异常: ${e.message}`;
  }
ok("S3 mp trip toSections gallery", sectionsBad === "", sectionsBad);
// mp trip.js loadTrip 装载派生行为级对账（r97）：onLoad 冷启动与 goNext 换篇共用
// 装载点，r26 ghost 三清字面之上的运行时兑现——下一篇环形 +1（trips[(idx+1)%
// trips.length]：顺序真源是数组，末篇环形回第一篇）、idx<0 兜底 next=null（数据
// 校验破防时隐藏卡不误指）、gallery 预收集（filter img 只收图 src，非图块 undefined
// 泄漏预览层）、标题栏 setNavigationBarTitle 同步（换篇标题栏不换=用户可见旧题）。
// 编译期无感（r26 只咬 playing/imgFail/galCur 三清字面存在性、r21 只咬 share path
// 字面、r96 只咬 toSections 装配内部——装载派生四面唯本断言咬）。
// 机制——match loadTrip(id) { 到 \n  }, 唯一收口，eval 改装 function (id, DB, wx,
// toSections)（自由变量 DB/wx/toSections 全走参数遮蔽——gate 顶层 269 行已有真实
// const DB，同名参数零冲突），mock：articles 四篇（t2 块流含 p+img 非全图，C 面
// 才暴露）、trips 三篇、wx 记录 setNavigationBarTitle、toSections 走 tag 标记桩
// （内部行为 r96 已咬），实跑七态：t2 下一篇=trips[2]+标题 T2+gallery["c"]+
// sections 接线+ghost 三清、t3 末篇环形回 t1、tx 兜底 null。任一漂移报文带 got
// 直指，提取失败/eval 异常 try/catch 转 loadBad 直指。
let loadBad = "";
const ltSeg = mpTripSrc.match(/loadTrip\(id\)\s*\{[\s\S]*?\n  \},/);
if (!ltSeg) loadBad = "loadTrip 未匹配";
else
  try {
    const ltBody = ltSeg[0].replace("loadTrip(id) {", "").replace(/\n  \},$/, "");
    const ltFn = eval("(function (id, DB, wx, toSections) {" + ltBody + "})");
    const ltDb = {
      articles: {
        t1: { title: "T1", blocks: [{ t: "p" }, { t: "img", src: "a" }, { t: "img", src: "b" }] },
        t2: { title: "T2", blocks: [{ t: "p" }, { t: "img", src: "c" }] },
        t3: { title: "T3", blocks: [{ t: "v" }] },
        tx: { title: "TX", blocks: [] }
      },
      trips: [{ id: "t1" }, { id: "t2" }, { id: "t3" }]
    };
    const ltWx = { titles: [], setNavigationBarTitle: function (o) { this.titles.push(o.title); } };
    const ltTs = (blocks) => ({ tag: "TS", n: blocks.length });
    const ltCtx = () => ({ data: {}, setData: function (o) { Object.assign(this.data, o); }, _tripId: "" });
    const c1 = ltCtx();
    ltFn.call(c1, "t2", ltDb, ltWx, ltTs);
    const g1 = c1.data;
    if (JSON.stringify(g1.next) !== JSON.stringify({ id: "t3" })) loadBad = "下一篇漂移: " + JSON.stringify(g1.next);
    else if (ltWx.titles[0] !== "T2" || c1._tripId !== "t2") loadBad = "标题栏/id 漂移: " + JSON.stringify({ titles: ltWx.titles, _tripId: c1._tripId });
    else if (JSON.stringify(g1.gallery) !== JSON.stringify(["c"])) loadBad = "gallery 收集漂移: " + JSON.stringify(g1.gallery);
    else if (!g1.sections || g1.sections.tag !== "TS" || g1.sections.n !== 2) loadBad = "sections 接线漂移: " + JSON.stringify(g1.sections);
    else if (JSON.stringify([g1.playing, g1.imgFail, g1.galCur]) !== JSON.stringify([{}, {}, {}])) loadBad = "ghost 三清漂移: " + JSON.stringify([g1.playing, g1.imgFail, g1.galCur]);
    else {
      const c2 = ltCtx();
      ltFn.call(c2, "t3", ltDb, ltWx, ltTs);
      if (JSON.stringify(c2.data.next) !== JSON.stringify({ id: "t1" })) loadBad = "末篇环形漂移: " + JSON.stringify(c2.data.next);
      else {
        const c3 = ltCtx();
        ltFn.call(c3, "tx", ltDb, ltWx, ltTs);
        if (JSON.stringify(c3.data.next) !== "null") loadBad = "兜底漂移: " + JSON.stringify(c3.data.next);
      }
    }
  } catch (e) {
    loadBad = `loadTrip eval 异常: ${e.message}`;
  }
ok("S3 mp trip loadTrip derive", loadBad === "", loadBad);
// r98: 小程序 index.js onLoad 冷启动装配行为级对账（地图页首帧唯一装配点，S3
// fitView/markers/transit/_lineBase 四组 regex 字面之上的运行时兑现）。动机——
// onLoad 派生面任一漂移直接挂首帧可见：win 主源 getWindowInfo 抛错（极老基础库）
// 不降级 getSystemInfoSync 则 brandPadTop 漂移、includePoints 不吃 fit 结果则
// 首帧包络失配（航段弧顶被屏边裁断）、_visited 装载丢则标记点按查空死锁——
// 编译期无感（S3 三组 regex 只咬调用/接线字面，r95 onMarkerTap 行为面 mock
// _visited 上下文，生产侧装载唯本断言咬）。取证——grep 既有断言面（纪律）：
// S2 fitView 契约/950 token 面/1003 _lineBase regex/r89 countryCount 表达式契约/
// r94 r95 行为面（消费侧 mock 上下文）全撤；主体取证——失效态三形态单行实测
// 产出确定性（win 换源→pad 105、includePoints 丢→ip []、_visited 丢→引用断、
// 负控括号包裹→行为等价），红绿走人为失效态。机制——match onLoad() { 到 \n  },
// Page 对象方法唯一收口，eval 改装 function (DB, wx, buildMarkers,
// buildTransitMarkers, buildPolylines, fitView)（六自由变量参数遮蔽——gate
// 顶层 const DB 真值同名参数零冲突，r97 同款），map-data 四桩 tag 标记（内部
// 行为 S2 已咬、本断言只咬 onLoad 对它们的接线与结果消费），gate 内实跑两态
// （冷启动全量派生全串比对 + getWindowInfo 抛错降级 getSystemInfoSync）。
let onLoadBad = "";
const olSeg = js.match(/onLoad\(\)\s*\{[\s\S]*?\n  \},/);
if (!olSeg) onLoadBad = "onLoad 未匹配";
else
  try {
    const olFn = eval("(function (DB, wx, buildMarkers, buildTransitMarkers, buildPolylines, fitView) {" + olSeg[0].replace(/^onLoad\(\)\s*\{/, "").replace(/\n  \},$/, "") + "})");
    const olV = [
      { name: "北京", country: "中国", days: 4 },
      { name: "迪拜", country: "阿联酋", days: 3 },
      { name: "伊斯坦布尔", country: "土耳其" }
    ];
    const olJ = [{ from: { name: "北京" }, to: { name: "迪拜" }, mode: "flight" }];
    const olDb = { visited: olV, journeys: olJ, tracks: [[1], [2]] };
    const olCtx = () => ({ data: {}, setData: function (o) { Object.assign(this.data, o); }, _visited: null, _lineBase: 0, _journeys: null, _transit: null });
    const olRun = (wxm) => {
      const c = olCtx();
      olFn.call(c, olDb, wxm,
        () => olV.map((x, i) => ({ id: i, vis: 1 })),
        () => [{ id: olV.length, transit: 1 }],
        () => ["P"],
        () => ({ includePoints: ["IP"], center: { latitude: 31, longitude: 121 } }));
      return JSON.stringify({
        cityCount: c.data.cityCount, countryCount: c.data.countryCount, stayDays: c.data.stayDays,
        pad: c.data.brandPadTop, markers: (c.data.markers || []).length, routes: c.data.routes,
        ip: c.data.includePoints, lat: c.data.centerLat, lng: c.data.centerLng,
        lineBase: c._lineBase, transitLen: (c._transit || []).length,
        visSame: c._visited === olV, jSame: c._journeys === olJ
      });
    };
    const olExp = JSON.stringify({ cityCount: 3, countryCount: 3, stayDays: 7, pad: 50, markers: 4, routes: ["P"], ip: ["IP"], lat: 31, lng: 121, lineBase: 2, transitLen: 1, visSame: true, jSame: true });
    const g1 = olRun({ getWindowInfo: () => ({ windowWidth: 390, statusBarHeight: 44 }), getSystemInfoSync: () => ({ windowWidth: 999, statusBarHeight: 99 }) });
    if (g1 !== olExp) onLoadBad = "冷启动装配漂移: " + g1;
    else {
      const g2 = olRun({ getWindowInfo: () => { throw new Error("deprecated"); }, getSystemInfoSync: () => ({ windowWidth: 999, statusBarHeight: 99 }) });
      if (g2 !== olExp.replace('"pad":50', '"pad":105')) onLoadBad = "win 回退漂移: " + g2;
    }
  } catch (e) {
    onLoadBad = `onLoad eval 异常: ${e.message}`;
  }
ok("S3 mp index onLoad assembly", onLoadBad === "", onLoadBad);
// r99: mp trip.js 媒体挂载表四方法行为级对账（playVideo/onVideoDone/onImgError/
// retryImg，点播→挂载、播完→卸载回占位、裂图→失败占位、重试→重挂 image 的读写
// 闭环，r26 三清字面之上的运行时兑现）。动机——四方法任一漂移直接挂交互可见：
// 守卫删后 dataset.idx 缺位时 setData("playing.undefined"/"playing.null") 泄漏
// 挂载表脏键（computed 键 setData 永不清理，wxml 按键查态恒错位）、onVideoDone
// 翻转丢则播完不卸 video 层（wx:if 不回占位图，ended 事件白收）、retryImg 反向
// 则点重试永远失败占位（error/重试闭环死）——编译期无感（r26 只咬 playing/
// imgFail/galCur 三清字面存在性、r40 只咬 wxml wx:key 属性字面、r97 只咬
// loadTrip 装载派生——四方法运行时行为唯本断言咬）。取证——grep 既有断言面
// （纪律）：r26 三清（撤）、r40 wx:key（撤）、r97 loadTrip（撤）、r96 toSections
// （撤）；主体取证——失效态三形态单行实测产出确定性（守卫删→undef/null 脏键
// 泄漏 {"playing.undefined":true}、onVideoDone 翻转丢→播完不卸 {"playing.3":
// true}、retryImg 反向→{"imgFail.3":true}、负控括号包裹→行为等价），红绿走人为
// 失效态。机制——ci/test-map.mjs 新增 S3 mp trip media-mount four-method（紧贴
// r98 onLoad 段同族，复用 r96 已读的 mpTripSrc）：四方法各自 indexOf 收口（头
// "name(e) {" 唯一性先证、到首个 "\n  }," Page 对象方法收口，无正则反斜杠），
// eval 改装为 function(e)（ctx 由 fn.call 绑定 mock——setData 记录 data 累积），
// gate 内实跑三态（idx=3 主态全串比对 + dataset 空守卫静默 + idx=null 守卫静默，
// 三态 got 全串 join "|" 比对），任一漂移报文带 got 直指，提取失败/eval 异常
// try/catch 转 mmBad 直指。
let mmBad = "";
try {
  const mmNames = ["playVideo", "onVideoDone", "onImgError", "retryImg"];
  const mmExp = {
    playVideo: '{"playing.3":true}|{}|{}',
    onVideoDone: '{"playing.3":false}|{}|{}',
    onImgError: '{"imgFail.3":true}|{}|{}',
    retryImg: '{"imgFail.3":false}|{}|{}'
  };
  const mmExt = (mn) => {
    const h = mn + "(e) {";
    if (mpTripSrc.split(h).length - 1 !== 1) return null;
    const i = mpTripSrc.indexOf(h);
    const j = mpTripSrc.indexOf("\n  },", i);
    if (j < 0) return null;
    return mpTripSrc.slice(i + h.length, j);
  };
  for (const mn of mmNames) {
    const b = mmExt(mn);
    if (b === null) { mmBad = mn + " 未匹配或不唯一"; break; }
    const f = eval("(function (e) {" + b + "})");
    const calls = [];
    for (const ds of [{ idx: 3 }, {}, { idx: null }]) {
      const c = { data: {}, setData: function (o) { Object.assign(this.data, o); } };
      f.call(c, { currentTarget: { dataset: ds } });
      calls.push(JSON.stringify(c.data));
    }
    const got = calls.join("|");
    if (got !== mmExp[mn]) { mmBad = mn + " 挂载表漂移: " + got; break; }
  }
} catch (e) {
  mmBad = `media-mount eval 异常: ${e.message}`;
}
ok("S3 mp trip media-mount four-method", mmBad === "", mmBad);
// r100: mp trip.js onPageScroll 回顶浮钮显隐行为级对账（滚动高频回调唯一状态
// 派生点，wxml wx:if showTop 之上的运行时兑现）。动机——任一漂移直接挂交互与
// 性能：翻转守卫删后同侧重复滚动也 setData（注释明言"滚动每帧 setData 会卡
// 列表渲染——惯例防抖法"，高频回调每帧 setData 是真实性能回归）、阈值 600
// （≈一屏视口）漂移则浮钮过早/过晚浮出、比较方向反则到顶恒显滚远恒隐——
// 编译期无感（gate 全库 grep onPageScroll/showTop/scrollTop 零断言、wxml 119
// 行只咬 wx:if 字面——显隐运行时唯本断言咬）。取证——grep 既有断言面（纪律）：
// gate 内 onPageScroll/showTop 零命中（600 三处全是地图抽稀走廊语义非回顶阈
// 值）、r99 media-mount 四方法（撤）、r97 loadTrip（撤）；主体取证——失效态
// 五形态单行实测产出确定性（守卫删→态2/3/5 每帧泄漏、阈值 600→100→态5
// run(300) 泄漏、方向反→四态全反、负控括号包裹→行为等价），红绿走人为失效
// 态。机制——ci/test-map.mjs 新增 S3 mp trip onPageScroll backtop（紧贴 r99
// media-mount 段同族，复用 mpTripSrc）：indexOf 收口（头 "onPageScroll(e) {"
// split 计数=1 唯一性先证、到首个 "\n  }," 无正则零反斜杠），eval 改装为
// function(e)（ctx 由 fn.call 绑定 mock——setData 记录调用序列含次数），
// gate 内实跑五态（1000/100/2000/100/300 × 初始 showTop false/false/true/
// true/false，sets 序列 JSON 全串 join "|" 比对——三态守卫静默空数组与两次
// 翻转显形同串咬），任一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转
// psBad 直指。
let psBad = "";
try {
  const psH = "onPageScroll(e) {";
  if (mpTripSrc.split(psH).length - 1 !== 1) { psBad = "onPageScroll 收口不唯一"; }
  else {
    const psi = mpTripSrc.indexOf(psH);
    const psj = mpTripSrc.indexOf("\n  },", psi);
    if (psj < 0) psBad = "onPageScroll 未收口";
    else {
      const psFn = eval("(function (e) {" + mpTripSrc.slice(psi + psH.length, psj) + "})");
      const psRun = (st, init) => {
        const c = { data: { showTop: init }, sets: [], setData: function (o) { this.sets.push(o); Object.assign(this.data, o); } };
        psFn.call(c, { scrollTop: st });
        return JSON.stringify(c.sets);
      };
      const psGot = [psRun(1000, false), psRun(100, false), psRun(2000, true), psRun(100, true), psRun(300, false)].join("|");
      if (psGot !== '[{"showTop":true}]|[]|[]|[{"showTop":false}]|[]')
        psBad = "回顶浮钮显隐漂移: " + psGot;
    }
  }
} catch (e) {
  psBad = `onPageScroll eval 异常: ${e.message}`;
}
ok("S3 mp trip onPageScroll backtop", psBad === "", psBad);
// r101: mp trip.js goHome 双分支导航行为级对账（品牌名回首页唯一入口，r46
// goHome 三 token includes 字面之上的运行时兑现）。动机——两分支任一漂移直接
// 挂回流：栈判边界漂/条件坍缩（>1 恒真化）则分享卡冷启动落地栈长 1 的用户点品牌
// 名走 navigateBack（单页栈返回=死退出，注释明言"两种来源都能逛地图"）、
// reLaunch url 丢则 reLaunch:undefined 弹不到地图、navigateBack 调用丢则正常
// 流用户点品牌名无任何反应——编译期无感（r46 字面只咬三 token 存在性：恒真化
// 改写后三 token 俱在、wx.reLaunch({}) 剩调用无 url、navigateBack 死调后字面
// 仅剩 reLaunch 分支仍在——分支行为唯本断言咬）。取证——grep 既有断言面（纪
// 律）：1406 goHome includes 三 token 字面（撤，恰本断言所兑现的字面层）、
// 1377 r21 share path 字面（撤）、1392 r26 ghost 三清（撤）、2718 r46 路由字
// 符串对账（撤）、2954 onLoad 兜底 reLaunch 注释（撤）；主体取证——失效态四
// 形态单行实测产出确定性（>1 条件坍缩 || true→冷启动态误 back、url 丢→
// undefined 显形、navigateBack 死调 if(false)→首态空串、负控括号包裹→行为
// 等价——死出口三变体均保 r46 字面三 token 在场，独占面靠红条数=1 实锤），
// 红绿走人为失效态。机
// 制——ci/test-map.mjs 新增 S3 mp trip goHome dual-branch（紧贴 r100
// onPageScroll 段同族，复用 mpTripSrc）：indexOf 收口（头 "goHome() {" split
// 计数=1 唯一性先证、到首个 Page 方法收口无正则零反斜杠——r99/r100 同款），
// eval 改装为 function(getCurrentPages, wx)（两自由变量全走参数遮蔽），mock
// wx 记录 navigateBack/reLaunch 调用（url 进记录串），gate 内实跑两态（栈长
// 2→back、栈长 1→reLaunch:/pages/index/index，navs join 竖线全串比对），任
// 一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转 ghBad 直指。
let ghBad = "";
try {
  const ghH = "goHome() {";
  if (mpTripSrc.split(ghH).length - 1 !== 1) { ghBad = "goHome 收口不唯一"; }
  else {
    const ghi = mpTripSrc.indexOf(ghH);
    const ghj = mpTripSrc.indexOf("\n  },", ghi);
    if (ghj < 0) ghBad = "goHome 未收口";
    else {
      const ghFn = eval("(function (getCurrentPages, wx) {" + mpTripSrc.slice(ghi + ghH.length, ghj) + "})");
      const ghRun = (n) => {
        const wx = { navs: [], navigateBack: function () { this.navs.push("back"); }, reLaunch: function (o) { this.navs.push("reLaunch:" + o.url); } };
        ghFn.call({}, () => [{}, {}, {}].slice(0, n), wx);
        return wx.navs.join(",");
      };
      const ghGot = [ghRun(2), ghRun(1)].join("|");
      if (ghGot !== 'back|reLaunch:/pages/index/index')
        ghBad = "品牌名回流漂移: " + ghGot;
    }
  }
} catch (e) {
  ghBad = `goHome eval 异常: ${e.message}`;
}
ok("S3 mp trip goHome dual-branch", ghBad === "", ghBad);
// mp trip.js goNext 换篇接线行为级对账（r102）：文末下一篇唯一换篇入口（守卫静默→回顶并行→loadTrip 换篇三步链），r97 loadTrip 内部派生与 r21/r26/r46 字面之上的运行时兑现。
// 动机——三步链任一漂移直接挂文末交互：守卫删后 next=null 时 pageScrollTo 误滚+String(null.id) 抛 TypeError（换篇按钮白滚崩溃）、loadTrip 调用丢则点按只滚不换篇（标题栏/分享 id/ghost 三清全不走）、pageScrollTo 丢则换篇停在文底（回顶惯例失效）——编译期无感（r97 只咬 loadTrip 体内部、r21 share path/r26 ghost/r46 路由全在 loadTrip 侧，goNext 三步接线唯本断言咬）。
// 机制——头 goNext() { split 计数=1 唯一性先证，indexOf("\n  },") 收口（无正则零反斜杠，r99 加强版），eval 改装为 function (wx)（唯一自由变量走参数遮蔽，r101 同款——首版裸 wx 引用 ReferenceError 快路也 throw，探针教训：自由变量面逐个核对），mock ctx loadTrip 记录+wx pageScrollTo 记录 scrollTop（0 falsy 位用 length 判存防 0||null 坍缩），gate 内实跑两态（next={id:"t2"} 滚顶+换篇 t2、next=null 守卫静默零副作用），got join 竖线全串比对，任一漂移报文带 got 直指，提取/eval 异常 try/catch 转 gnBad 直指。
const gnH = "goNext() {";
let gnBad = "";
try {
  if (mpTripSrc.split(gnH).length - 1 !== 1) throw new Error("goNext 头不唯一");
  const gnI = mpTripSrc.indexOf(gnH);
  const gnJ = mpTripSrc.indexOf("\n  },", gnI);
  if (gnJ < 0) throw new Error("goNext 收口未匹配");
  const gnBody = mpTripSrc.slice(gnI + gnH.length, gnJ);
  const gnF = eval("(function (wx) {" + gnBody + "})");
  const mkWx = () => ({ scrolls: [], pageScrollTo(o) { this.scrolls.push(o.scrollTop); } });
  const gnRun = (next) => {
    const wx = mkWx();
    const c = { data: { next }, wx, loaded: null, loadTrip(id) { this.loaded = id; } };
    try { gnF.call(c, wx); } catch (e) { c.loaded = "throw"; }
    return JSON.stringify({ scroll: wx.scrolls.length, top: wx.scrolls.length ? wx.scrolls[0] : -1, loaded: c.loaded });
  };
  const gnGot = [gnRun({ id: "t2" }), gnRun(null)].join("|");
  if (gnGot !== '{"scroll":1,"top":0,"loaded":"t2"}|{"scroll":0,"top":-1,"loaded":null}') gnBad = "换篇接线漂移: " + gnGot;
} catch (e) { gnBad = "goNext 异常: " + e.message; }
ok("S3 mp trip goNext wiring", gnBad === "", gnBad);
// mp trip.js onLoad 冷启动落位行为级对账（r103）：分享卡/朋友圈冷落地唯一路由入口三步（id 兜底 "1"→非法 id reLaunch 回首页守卫→合法 loadTrip 装载），r98 index.js onLoad 异页同族、r46 路由字面与 r97 loadTrip 内部之上的运行时兑现。
// 动机——三步任一漂移直接挂冷启动落地：兜底删则无 id 冷启动 String(undefined)="undefined" 误走 reLaunch（合法分享缺参也回首页）、守卫死则非法 id 误装 loadTrip("bad")（sections/gallery 全空渲染白屏）、reLaunch url 丢则守卫 reLaunch:undefined 弹不到地图——编译期无感（r46 只咬路由字符串注册、r97 只咬 loadTrip 体、r21 share path 只咬分享卡，onLoad 三步落位唯本断言咬）。
// 机制——头 onLoad(options) { split 计数=1 唯一性先证，indexOf("\n  },") 收口（无正则零反斜杠，r99 加强版），eval 改装为 function (options, DB, wx)（三自由变量全走参数遮蔽——首版漏 options 入参 ReferenceError 快路也 throw，探针教训：自由变量逐个核对），mock DB.articles 两篇（"1"/"t2"——JS 对象数字串键直取）+wx reLaunch 记录 url，gate 内实跑三态（{id:"t2"} 装载、{} 兜底装 "1"、{id:"bad"} 守卫回首页零装载），got join 竖线全串比对，任一漂移报文带 got 直指，提取/eval 异常 try/catch 转 csoBad 直指。
const csoH = "onLoad(options) {";
let csoBad = "";
try {
  if (mpTripSrc.split(csoH).length - 1 !== 1) throw new Error("onLoad 头不唯一");
  const csoI = mpTripSrc.indexOf(csoH);
  const csoJ = mpTripSrc.indexOf("\n  },", csoI);
  if (csoJ < 0) throw new Error("onLoad 收口未匹配");
  const csoBody = mpTripSrc.slice(csoI + csoH.length, csoJ);
  const csoF = eval("(function (options, DB, wx) {" + csoBody + "})");
  const csoRun = (o) => {
    const navs = [];
    const wx = { reLaunch: (q) => navs.push("reLaunch:" + q.url) };
    const c = { load: null, loadTrip(id) { this.load = id; } };
    const db = { articles: { 1: { title: "T1" }, t2: { title: "T2" } } };
    csoF.call(c, o, db, wx);
    return JSON.stringify({ load: c.load, nav: navs.join(",") });
  };
  const csoGot = [csoRun({ id: "t2" }), csoRun({}), csoRun({ id: "bad" })].join("|");
  if (csoGot !== '{"load":"t2","nav":""}|{"load":"1","nav":""}|{"load":null,"nav":"reLaunch:/pages/index/index"}') csoBad = "冷启动落位漂移: " + csoGot;
} catch (e) { csoBad = "onLoad 异常: " + e.message; }
ok("S3 mp trip onLoad cold-start", csoBad === "", csoBad);
// mp trip.js previewFig 大图预览行为级对账（r104）：图文点开预览唯一入口三件套（空 src 守卫静默→current 用 src 定位预览起始图→urls 吃 data.gallery 全集），r97 gallery 装载派生之上的消费端兑现。
// 动机——三件任一漂移直接挂预览可见性：守卫删则占位图点击（binderror 后 data-src 仍在）也弹 wx.previewImage（current undefined 原生退回首图，预览层在裂图位弹出错层）、current 丢则点第 3 张预览永远从第 1 张起播（源注释明言"块 index ≠ gallery index，src 是预览层唯一稳定键"——current 是预览定位键）、urls 换源则预览集错（只能在错图间滑动）——编译期无感（r97 只咬 loadTrip 里 gallery 的收集派生、wxml 只咬 bindtap 字面，previewFig 三件套唯本断言咬）。 取证——grep 既有断言面（[[gate-new-assertion-must-grep-existing]] 纪律）：previewFig/previewImage/this.data.gallery 门禁零引用（撤）、r97 loadTrip gallery 收集漂移 1167 行（撤——装载侧，本断言消费侧 mock data.gallery）、r99 media-mount 四方法（撤——另四方法）、116 行 src 唯一稳定键注释（撤——非断言）；主体取证——失效态三形态单行实测产出确定性（守卫删→态2 泄漏 n=1、current 丢→态1 current null、urls 换 sections→态1 urls ["s1"]、负控括号包裹→行为等价），红绿走人为失效态。
// 机制——头 previewFig(e) { split 计数=1 唯一性先证，indexOf("\n  },") 收口（无正则零反斜杠，r99 加强版），eval 改装为 function (e, wx)（自由变量 wx 走参数遮蔽，ctx 由 fn.call 绑定 mock——data.gallery/sections 双源，r103 同款），mock wx.previewImage 记录 current/urls（?? null 兜底防 undefined 键坍缩），gate 内实跑两态（src "g2" 预览定位+全集、空 dataset 守卫静默），got join 竖线全串比对 {"n":1,"cur":"g2","current":"g2","urls":["g1","g2"]}|{"n":0,"cur":null,"current":null,"urls":null}，任一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转 pfBad 直指。
const pfH = "previewFig(e) {";
let pfBad = "";
try {
  if (mpTripSrc.split(pfH).length - 1 !== 1) throw new Error("previewFig 头不唯一");
  const pfI = mpTripSrc.indexOf(pfH);
  const pfJ = mpTripSrc.indexOf("\n  },", pfI);
  if (pfJ < 0) throw new Error("previewFig 收口未匹配");
  const pfBody = mpTripSrc.slice(pfI + pfH.length, pfJ);
  const pfF = eval("(function (e, wx) {" + pfBody + "})");
  const pfRun = (ds) => {
    const recs = [];
    const wx = { previewImage: (p) => recs.push({ current: p.current ?? null, urls: p.urls ?? null }) };
    const c = { data: { gallery: ["g1", "g2"], sections: ["s1"] } };
    pfF.call(c, { currentTarget: { dataset: ds } }, wx);
    const r = recs[0] || null;
    return JSON.stringify({ n: recs.length, cur: ds.src ?? null, current: r ? r.current : null, urls: r ? r.urls : null });
  };
  const pfGot = [pfRun({ src: "g2" }), pfRun({})].join("|");
  if (pfGot !== '{"n":1,"cur":"g2","current":"g2","urls":["g1","g2"]}|{"n":0,"cur":null,"current":null,"urls":null}') pfBad = "大图预览漂移: " + pfGot;
} catch (e) { pfBad = "previewFig 异常: " + e.message; }
ok("S3 mp trip previewFig preview", pfBad === "", pfBad);
// mp trip.js onGalSwipe 轮播序行为级对账（r105）：图集滑动回显唯一写入三件套（gidx 守卫静默→键定位→值吃真页码），r97 ghost 三清/r99 挂载表家族的写入侧兄弟面。
// 动机——三件任一漂移直接挂轮播序回显：守卫删则空 gidx 滑动写脏键 galCur.undefined（JSON 路径错乱）、键前缀丢则数字键写顶层（wxml swiper 回显断链）、值换源 e.detail.source（字符串"touch"）则回显序错乱——编译期无感（r97 只咬 loadTrip 内 ghost 三清、r99 只咬 media-mount 四方法，onGalSwipe 写入侧唯本断言咬）。
// 取证——grep 既有断言面（[[gate-new-assertion-must-grep-existing]] 纪律）：r97 galCur 三清（撤——装载侧）、r99 media-mount（撤——另四方法）、onGalSwipe gate 零引用（撤）；主体取证——失效态三形态单行实测产出确定性（守卫删→态2 写 undefined 键、键前缀丢→态1 写顶层、值换源→态1 写"touch"、负控括号包裹→行为等价），红绿走人为失效态。
// 机制——ci/test-map.mjs 新增 S3 mp trip onGalSwipe carousel（紧贴 r104 previewFig 段同族，复用 mpTripSrc）：头 onGalSwipe(e) { split 计数=1 唯一性先证、indexOf 收口（无正则零反斜杠，r99 加强版），eval 改装为 function (e)（ctx 由 fn.call 绑定 mock——setData 记录键值序列），gate 内实跑两态（gidx=2 current=1 写 ["galCur.2"]:1、空 dataset 守卫静默零写），got join 竖线全串比对 [{"galCur.2":1}]|[]，任一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转 gsBad 直指。
// 红绿验证——绿基线 216/0（r104 215 +1 恰本断言）。
// 死出口——A 守卫删：if (gi === undefined || gi === null) return; 空替（node 探针锚 1 次唯一）恰 1 红直指（独占面实锤：r97 装载侧/r99 四方法全绿不咬写入；「轮播序漂移: [{"galCur.2":1}]|[{"galCur.undefined":1}]」直指——态2 脏键泄漏）；B 键前缀丢：["galCur." + gi]: e.detail.current→[gi]: e.detail.current（锚 1 次唯一）恰 1 红直指（「轮播序漂移: [{"2":1}]|[]」直指——回显断链）；C 值换源：e.detail.current→e.detail.source（锚 1 次唯一）恰 1 红直指（「轮播序漂移: [{"galCur.2":"touch"}]|[]」直指——字符串页码）；负控 D 等价改写：e.detail.current→(e.detail.current)（括号包裹纯语法等价）恒 216/0——等价重构不假红（行为级对账纪律防字面锚脆断，r82~r104 同款）。
// 三出口红条数各恰 1（gate 215 pass / 1 fail 计数取证），四出口还原均 216/0，探针零残留（git status 只剩门禁、trip.js checkout 零 diff、restore clean）。
// 等价性——纯门禁层：ci/test-map.mjs +25，README/trip*.md/trip*.html/articles.js/trips-config/visited-cities/index.js/index.css/trip.css/miniprogram 其余零涉，不上传微信（无产品变化）；站页断言随 push 上 Pages，ci 在 r36 触发面首跑应 rebuild 零 diff。
const gsH = "onGalSwipe(e) {";
let gsBad = "";
try {
  if (mpTripSrc.split(gsH).length - 1 !== 1) throw new Error("onGalSwipe 头不唯一");
  const gsI = mpTripSrc.indexOf(gsH);
  const gsJ = mpTripSrc.indexOf("\n  },", gsI);
  if (gsJ < 0) throw new Error("onGalSwipe 收口未匹配");
  const gsBody = mpTripSrc.slice(gsI + gsH.length, gsJ);
  const gsF = eval("(function (e) {" + gsBody + "})");
  const gsRun = (gidx) => {
    const c = { sets: [], data: {}, setData(o) { this.sets.push(o); for (const k of Object.keys(o)) this.data[k] = o[k]; } };
    gsF.call(c, { currentTarget: { dataset: gidx === null ? {} : { gidx } }, detail: { current: 1, source: "touch" } });
    return JSON.stringify(c.sets);
  };
  const gsGot = [gsRun(2), gsRun(null)].join("|");
  if (gsGot !== '[{"galCur.2":1}]|[]') gsBad = "轮播序漂移: " + gsGot;
} catch (e) { gsBad = "onGalSwipe 异常: " + e.message; }
ok("S3 mp trip onGalSwipe carousel", gsBad === "", gsBad);
// mp trip.js onShareTimeline 朋友圈分享行为级对账（r106）：朋友圈卡唯一出口三件套（title 吃 trip.title→卡标题、query 吃 "id="+_tripId→冷落地参数、imageUrl 吃 trip.cover→卡图），r21 转发通道 path 字面之上的朋友圈对称通道兑现、r103 onLoad 兜底链的入参供给端。
// 动机——三件任一漂移直接挂朋友圈冷落地：query 换源 "id=1" 则 goNext 换篇后朋友圈分享永远落第一篇（源注释明言"朋友圈通道 onShareTimeline 的 query 已同源 _tripId，两条分享通道对称"——与转发通道 path 漂移同构的错落）、title 换源则卡片标题显形内部 id、imageUrl 换源则卡图错——编译期无感（r21 只咬转发 path 字面、1521 行仅注释、onShareTimeline gate 零断言，唯本断言咬）。
// 取证——grep 既有断言面（[[gate-new-assertion-must-grep-existing]] 纪律）：1525 r21 path 字面（撤——转发通道且锚不动 path 行）、1161/1166 r97 _tripId（撤——loadTrip 消费侧）、1521 注释（撤——非断言）；主体取证——失效态三形态单行实测产出确定性（query 换源→"id=1"、title 换源→"bad"、imageUrl 换源→"T1"、负控括号包裹→行为等价），红绿走人为失效态。
// 机制——ci/test-map.mjs 新增 S3 mp trip onShareTimeline（紧贴 r105 onGalSwipe 段同族，复用 mpTripSrc）：头 onShareTimeline() { split 计数=1 唯一性先证、indexOf("\n  }") 收口（Page 末位方法无逗号——"\n  }" 不匹配体 return 的四空格 "};", r99 加强版），eval 改装为 function ()（无自由变量，ctx 由 fn.call 绑定 mock——data.trip 三字段+_tripId "t9"），gate 内单态全串比对 {"title":"T1","query":"id=t9","imageUrl":"c1.jpg"}（JSON 书写序确定），任一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转 stBad 直指。
// 红绿验证——绿基线 217/0（r105 216 +1 恰本断言）。
// 死出口——A query 换源：query: "id=" + this._tripId→query: "id=1"（node 探针锚 1 次唯一——带 query: 前缀避开转发通道 path 子串，r21 字面不撞）恰 1 红直指（216 pass / 1 fail 计数取证；独占面实锤：r21 path/r97 消费侧全绿不咬朋友圈；「朋友圈分享漂移: {"title":"T1","query":"id=1","imageUrl":"c1.jpg"}」直指——与单行实测同串，换篇后朋友圈恒落第一篇）；B title 换源：title: trip.title→title: trip.id（体切片内替换——文件级 2 次 onShareAppMessage 共用，r101/r102 教训预检替换同位切片内）恰 1 红直指（「朋友圈分享漂移: {"title":"bad",...}」直指）；C imageUrl 换源：imageUrl: trip.cover→imageUrl: trip.title（体切片内替换——文件级 2 次共用）恰 1 红直指（「朋友圈分享漂移: {..."imageUrl":"T1"}」直指）；负控 D 等价改写：query: "id=" + this._tripId→query: ("id=" + this._tripId)（括号包裹纯语法等价，带 query: 前缀锚唯一）恒 217/0——等价重构不假红（行为级对账纪律防字面锚脆断，r82~r105 同款）。
// 三出口红条数各恰 1（gate 216 pass / 1 fail 计数取证），四出口还原均 217/0，探针零残留（git status 只剩门禁、trip.js checkout 零 diff、restore clean）。
// 等价性——纯门禁层：ci/test-map.mjs +26，README/trip*.md/trip*.html/articles.js/trips-config/visited-cities/index.js/index.css/trip.css/miniprogram 其余零涉，不上传微信（无产品变化）；站页断言随 push 上 Pages，ci 在 r36 触发面首跑应 rebuild 零 diff。
const stH = "onShareTimeline() {";
let stBad = "";
try {
  if (mpTripSrc.split(stH).length - 1 !== 1) throw new Error("onShareTimeline 头不唯一");
  const stI = mpTripSrc.indexOf(stH);
  const stJ = mpTripSrc.indexOf("\n  }", stI);
  if (stJ < 0) throw new Error("onShareTimeline 收口未匹配");
  const stBody = mpTripSrc.slice(stI + stH.length, stJ);
  const stF = eval("(function () {" + stBody + "})");
  const c = { data: { trip: { title: "T1", cover: "c1.jpg", id: "bad" } }, _tripId: "t9" };
  const stGot = JSON.stringify(stF.call(c));
  if (stGot !== '{"title":"T1","query":"id=t9","imageUrl":"c1.jpg"}') stBad = "朋友圈分享漂移: " + stGot;
} catch (e) { stBad = "onShareTimeline 异常: " + e.message; }
ok("S3 mp trip onShareTimeline", stBad === "", stBad);
// r107: mp index.js 双分享卡 title 模板串行为级对账（转发卡/朋友圈卡品牌语境唯
// 一出口，r98 onLoad 装载 cityCount/countryCount 之上的消费端兑现）。动机——
// 模板串任一漂移直接挂分享卡文案：值不吃 this.data.cityCount 则卡片退成静态
// 文案（转发卡不再随城市数更新，r98 装载的 countryCount 3 真值错落进卡）、文
// 案字面漂移则品牌语境挂、双通道不同串则转发卡与朋友圈卡文案错落——编译期
// 无感（r46 只咬 trip 页分享 path 字面、r106 只咬 trip 页朋友圈卡三件套、1663
// og:site_name 与 1704 站页 title 是站端异面，index 分享卡 title 唯本断言咬）。
// 取证——grep 既有断言面（[[gate-new-assertion-must-grep-existing]] 纪律）：
// r46 路由对账/r106 trip onShareTimeline/r98 onLoad 装载面全撤（异页异面）；
// gate 内 this.data.cityCount/山河手帖/到过 在 1663/1697/1704 之外零断言引用
// （撤）；主体取证——失效态三形态单行实测产出确定性（app 值换源→3/7 错落、
// tl 静态化→两通道断串、文案漂移→品牌串断、负控括号包裹→行为等价），红绿走
// 人为失效态。机制——ci/test-map.mjs 新增 S3 mp index share title（紧贴 r106
// 段同族，复用 r94 已读的 mp index.js 源 js）：双头 onShareAppMessage() { /
// onShareTimeline() { split 计数=1 唯一性先证，app 用 indexOf("\n  },") 收口、
// tl 是 Page 末位方法无逗号用 indexOf("\n  }") 收口（r106 同款变体——"\n  }"
// 不匹配体内四空格 "};"），双 eval 改装 function ()（唯一自由变量 this 走
// fn.call 绑定 mock——data.cityCount 7/countryCount 3 分值），gate 内单态整对
// 象全串比对 {"app":{"title":"…7…"},"tl":{"title":"…7…"}}（两通道同串对称、
// JSON 书写序确定），任一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转
// ixShareBad 直指。红绿验证——绿基线 218/0（r106 217 +1 恰本断言）。 死出口
// ——A 值换源：app 体切片内 this.data.cityCount→this.data.countryCount（文件
// 级 2 次双方法共用、切片内 1 次自证）恰 1 红直指（218 pass / 1 fail 计数取
// 证；独占面实锤：r46/r106/r98/og:site_name/站页 title 全绿不咬 index 分享卡；
// 「index 分享卡文案漂移: {"app":{"title":"…到过 3 座…"},"tl":{"title":"…到
// 过 7 座…"}}」直指——与单行实测同形，r98 装载的 countryCount 3 错落进卡）；
// B tl 静态化：tl 体切片内整个模板串→"山河手帖 · 旅行手帖"字面量（文件级 2 次
// 共用、切片内 1 次）恰 1 红直指（「…{"tl":{"title":"山河手帖 · 旅行手帖"}}」
// 直指——动态数字插值丢、两通道断串）；C 文案漂移：app 体切片内 "到过"→"走过"
// （文件级 2 次共用、切片内 1 次）恰 1 红直指（「…{"app":{"title":"山河手帖
// · 走过 7 座…"}}…」直指——品牌语境断）；负控 D 等价改写：app 体切片内
// ${this.data.cityCount}→${(this.data.cityCount)}（括号包裹纯语法等价）恒
// 218/0——等价重构不假红（行为级对账纪律防字面锚脆断，r82~r106 同款）。三出
// 口红条数各恰 1（gate 217 pass / 1 fail 计数取证），四出口还原均 218/0，探针
// 零残留（git status 只剩门禁、index.js checkout 零 diff、restore clean）。
// r107 机制段——报文/期望串 \u 转义保持纯 ASCII 落盘（r105 直传教训）。
const ixAppH = "onShareAppMessage() {";
const ixTlH = "onShareTimeline() {";
let ixShareBad = "";
try {
  if (js.split(ixAppH).length - 1 !== 1) throw new Error("onShareAppMessage \u5934\u4e0d\u552f\u4e00");
  if (js.split(ixTlH).length - 1 !== 1) throw new Error("onShareTimeline \u5934\u4e0d\u552f\u4e00");
  const ixAppI = js.indexOf(ixAppH);
  const ixAppJ = js.indexOf("\n  },", ixAppI);
  if (ixAppJ < 0) throw new Error("onShareAppMessage \u6536\u53e3\u672a\u5339\u914d");
  const ixTlI = js.indexOf(ixTlH);
  const ixTlJ = js.indexOf("\n  }", ixTlI);
  if (ixTlJ < 0) throw new Error("onShareTimeline \u6536\u53e3\u672a\u5339\u914d");
  const ixFn = eval("(function () {" + js.slice(ixAppI + ixAppH.length, ixAppJ) + "})");
  const ixTlFn = eval("(function () {" + js.slice(ixTlI + ixTlH.length, ixTlJ) + "})");
  const ixRun = () => {
    const c = { data: { cityCount: 7, countryCount: 3 } };
    return JSON.stringify({ app: ixFn.call(c), tl: ixTlFn.call(c) });
  };
  const ixT = "\u5c71\u6cb3\u624b\u5e16 \u00b7 \u5230\u8fc7 7 \u5ea7\u57ce\u5e02\u7684\u65c5\u884c\u624b\u5e16";
  const ixExp = JSON.stringify({ app: { title: ixT }, tl: { title: ixT } });
  const ixG1 = ixRun();
  if (ixG1 !== ixExp) ixShareBad = "index \u5206\u4eab\u5361\u6587\u6848\u6f02\u79fb: " + ixG1;
} catch (e) {
  ixShareBad = "index \u5206\u4eab\u5361\u5f02\u5e38: " + e.message;
}
ok("S3 mp index share title", ixShareBad === "", ixShareBad);
// r108——mp trip.js onShareAppMessage 转发卡三件套行为级对账（转发卡唯一出
// 口：title 吃 trip.title→卡标题、path 吃 _tripId→冷落地参数、imageUrl 吃
// trip.cover→卡图，r103 onLoad 兜底链的入参供给端；r106 已咬朋友圈通道、
// 本断言咬转发通道对称面）。选面教训——先探 onPageScroll 后撞 r100 已咬
// （「S3 mp trip onPageScroll backtop」1336 行），段文撤弃重选；[[gate-new-
// assertion-must-grep-existing]] 的 grep 必须对全量 ok( 断言名清单做，不能只
// 对变量/锚点串。
// 动机——三件任一漂移直接挂转发冷落地：title 换源 trip.id 则卡标题显形内部
// id（转发出去给好友看的是 "t9" 串）、path 已被 r21 字面锁死（换源类死出口撞
// r21 双红不选，本断言只比对不设 path 出口）、imageUrl 换源则卡图错（好友看
// 到的是标题文本图）、trip 源换 this.data.sections 则 title/imageUrl 解引用
// undefined——JSON 序列化静默丢键，微信原生回退默认卡（标题变小程序名、图变
// logo）——编译期无感（r21 只咬 path 字面、r106 只咬朋友圈通道、loadTrip 70
// 行 setNavigationBarTitle 共用 title: trip.title 字面但语义异面，转发卡唯本断言咬）。
// 取证——grep 既有断言面（[[gate-new-assertion-must-grep-existing]] 纪律，
// 全量 ok( 清单核对后选面）：r21 path 字面（撤——path 出口不设）、r106
// onShareTimeline 三件套（撤——朋友圈通道、本断言转发通道）、r97 loadTrip
// 派生（撤——装载侧）、r103 onLoad（撤——路由侧）、70 行 title: trip.title
// 字面 3x 共用（切片内替换自证规避）；主体取证——失效态三形态单行实测产出
// 确定性（title 换源→"t9"、imageUrl 换源→"T1"、trip 源崩→title/imageUrl
// 键静默消失、负控括号包裹→行为等价），红绿走人为失效态。
// 机制——ci/test-map.mjs 新增 S3 mp trip onShareAppMessage forward（紧贴
// r107 index share 段同族，复用 mpTripSrc）：头 onShareAppMessage() { split
// 计数=1 唯一性先证、indexOf("\n  },") 收口（无正则零反斜杠，r99 加强版），
// eval 改装 function ()（无自由变量，ctx 由 fn.call 绑定 mock——data.trip
// 三字段+data.sections+_tripId，r106 同款），gate 内单态整对象全串比对
// {"title":"T1","path":"/pages/trip/trip?id=t9","imageUrl":"c1.jpg"}（JSON
// 书写序按 return 三行确定），任一漂移报文带 got 直指，提取失败/eval 异常
// try/catch 转 fwBad 直指。
// 红绿验证——绿基线 219/0（r107 218 +1 恰本断言）。
// 死出口——A title 换源：app 体切片内 title: trip.title,→title: trip.id,
// （文件级 3x 三处共用、切片内 1 次自证——r103 教训切片内计数）恰 1 红直指
// （218 pass / 1 fail 计数取证；独占面实锤：r21 path 字面/r106 朋友圈卡/r97
// 装载侧全绿不咬转发卡；「转发卡漂移: {"title":"t9",...}」直指——与单行实测
// 同串，卡标题显内部 id）；B imageUrl 换源：app 体切片内 imageUrl:
// trip.cover→imageUrl: trip.title（文件级 2x 双卡共用、切片内 1 次）恰 1 红
// 直指（「转发卡漂移: {..."imageUrl":"T1"}」直指——卡图错）；C trip 源崩：
// app 体切片内 const trip = this.data.trip;→const trip = this.data.sections;
// （文件级 2x 双方法共用、切片内 1 次）恰 1 红直指（「转发卡漂移:
// {"path":"..."}」直指——title/imageUrl 解引用 undefined 键静默消失、卡退
// 默认标题与默认图）；负控 D 等价改写：app 体切片内 title: trip.title,→
// title: (trip.title),（括号包裹纯语法等价；不动 path 行避 r21 字面假红）恒
// 219/0——等价重构不假红（行为级对账纪律防字面锚脆断，r82~r107 同款）。
// 三出口红条数各恰 1（gate 218 pass / 1 fail 计数取证），四出口还原均 219/0，
// 探针零残留（git status 只剩门禁、trip.js checkout 零 diff、restore clean）。
// 等价性——纯门禁层：ci/test-map.mjs +40，README/trip*.md/trip*.html/
// articles.js/trips-config/visited-cities/index.js/index.css/trip.css/
// miniprogram 其余零涉，不上传微信（无产品变化）；站页断言随 push 上 Pages，
// ci 在 r36 触发面首跑应 rebuild 零 diff。
// r108 机制段——报文/期望串 \u 转义保持纯 ASCII 落盘（r105 直传教训）。
const fwH = "onShareAppMessage() {";
let fwBad = "";
try {
  if (mpTripSrc.split(fwH).length - 1 !== 1) throw new Error("onShareAppMessage \u5934\u4e0d\u552f\u4e00");
  const fwI = mpTripSrc.indexOf(fwH);
  const fwJ = mpTripSrc.indexOf("\n  },", fwI);
  if (fwJ < 0) throw new Error("onShareAppMessage \u6536\u53e3\u672a\u5339\u914d");
  const fwFn = eval("(function () {" + mpTripSrc.slice(fwI + fwH.length, fwJ) + "})");
  const fwRun = () => {
    const c = { data: { trip: { title: "T1", id: "t9", cover: "c1.jpg" }, sections: ["s1"] }, _tripId: "t9" };
    return JSON.stringify(fwFn.call(c));
  };
  const fwExp = JSON.stringify({ title: "T1", path: "/pages/trip/trip?id=t9", imageUrl: "c1.jpg" });
  const fwG1 = fwRun();
  if (fwG1 !== fwExp) fwBad = "\u8f6c\u53d1\u5361\u6f02\u79fb: " + fwG1;
} catch (e) {
  fwBad = "\u8f6c\u53d1\u5361\u5f02\u5e38: " + e.message;
}
ok("S3 mp trip onShareAppMessage forward", fwBad === "", fwBad);

// r112: mp trip.js goTop 回顶浮钮动作行为级对账（浮钮按下后的唯一出口，r100
// onPageScroll showTop 显隐链之上的动作面）。动机——浮钮显形但点击零响应是交互
// 死角：pageScrollTo 调用丢则点按死钮、scrollTop 参数漂移则"回顶"滚到错误位置
// （600 恰是 showTop 显钮阈值，滚到该值浮钮反显）、duration 漂移则丢失平滑滚动
// （瞬时跳，与 goNext 换篇回顶体验断裂）——编译期无感（r100 只咬 onPageScroll
// 显隐面、goNext 段 mock 只在 goNext 提取体内、wxml bindtap="goTop" 只咬接线
// 字面——按钮按下后做什么唯本断言咬）。取证——grep 既有断言面（
// [[gate-new-assertion-must-grep-existing]] 纪律）：r100 onPageScroll backtop
// （撤——显隐面）、goNext wiring 段 pageScrollTo mock（撤——goNext 提取体内、
// 方法独立）；pageScrollTo 在 gate 内仅 goNext 段注释与 mock 实现两处（撤）。
// 主体取证——失效态三形态单行实测产出确定性（r112-repro 五形态冻结：base
// {"scrollTop":0,"duration":300}、A 空、B scrollTop:600、C duration:0、D 括号
// 包裹与 base 全同），红绿走人为失效态。 机制——新增 S3 mp trip goTop
// scrolltop（紧贴 goNext wiring 段同族，复用 mpTripSrc）：头 goTop() { split
// 计数=1 唯一性先证、indexOf("\n  },") 收口（r99 加强版无正则零反斜杠），eval
// 改装 function (wx)（唯一自由变量走参数遮蔽，goNext 段同款），mock wx
// pageScrollTo 记录 JSON.stringify(o)——键序按 return 书写序 scrollTop/duration
// 确定，gate 内单态全串比对 {"scrollTop":0,"duration":300}，任一漂移报文带 got
// 直指，提取失败/eval 异常 try/catch 转 gtBad 直指。 红绿验证——绿基线 223/0
// （r111 222 +1 恰本断言）。 死出口（goNext/goTop 两处 pageScrollTo 行逐字共
// 用——文件级裸锚 2x 必双红撞 goNext 断言，死出口一律 goTop() { 上下文前缀锚
// 消歧，r111 既有段锚串交集教训同族）：A 删调用行（上下文锚 1 次唯一）恰 1 红
// 直指（222 pass / 1 fail 计数取证；独占面实锤：r100 显隐/goNext wiring 全绿
// 不咬 goTop；got 空串直指——点按死钮）；B scrollTop 漂移：0→600 恰 1 红直指
// （got {"scrollTop":600,...} 直指——滚到 showTop 显钮阈值，回顶按钮按了停在
// "该显钮"位置）；C duration 漂移：300→0 恰 1 红直指（got
// {"scrollTop":0,"duration":0} 直指——平滑滚动丢失瞬时跳）；负控 D 等价改写：
// scrollTop: 0→scrollTop: (0)（括号包裹纯语法等价）恒 223/0——等价重构不假红
// （行为级对账纪律防字面锚脆断，r82~r111 同款）。三出口红条数各恰 1（gate 222
// pass / 1 fail 计数取证），四出口还原均 223/0，探针零残留（git status 只剩门
// 禁、trip.js checkout 零 diff、restore clean）。 等价性——纯门禁层：ci/
// test-map.mjs 加行，README/trip*.md/trip*.html/articles.js/trips-config/
// visited-cities/index.js/index.css/trip.css/miniprogram 其余零涉，不上传微信
// （无产品变化）。
const gtH = "goTop() {";
let gtBad = "";
try {
  if (mpTripSrc.split(gtH).length - 1 !== 1) throw new Error("goTop 头不唯一");
  const gtI = mpTripSrc.indexOf(gtH);
  const gtJ = mpTripSrc.indexOf("\n  },", gtI);
  if (gtJ < 0) throw new Error("goTop 收口未匹配");
  const gtBody = mpTripSrc.slice(gtI + gtH.length, gtJ);
  const gtF = eval("(function (wx) {" + gtBody + "})");
  const gtScrolls = [];
  const gtWx = { pageScrollTo: (o) => gtScrolls.push(JSON.stringify(o)) };
  gtF(gtWx);
  if (gtScrolls.join("|") !== '{"scrollTop":0,"duration":300}') {
    gtBad = "回顶动作漂移: got [" + gtScrolls.join("|") + "]";
  }
} catch (e) {
  gtBad = "goTop eval/运行异常: " + e.message;
}
ok("S3 mp trip goTop scrolltop", gtBad === "", gtBad);

// 停留总天数接线（footprint-map stats panel 同款标配项）：js 对 visited days 求和
// 进 data，wxml 统计行显式带「停留 N 天」段——断字面量（统计行改版没走 stayDays
// 时门禁红），days 缺位求和退 0 也由 S1 逐城精确数组兜住
ok(
  "S3 js stayDays sum wiring",
  js.includes("stayDays") && /stayDays:\s*visited\.reduce\(\(s,\s*c\)\s*=>\s*s\s*\+\s*\(Number\(c\.days\)\s*\|\|\s*0\),\s*0\)/.test(js)
);
ok("S3 wxml stats stayDays", wxml.includes("停留") && wxml.includes("{{stayDays}}"));
ok("S3 wxml native map", wxml.includes("<map") && wxml.includes('id="map"'));
ok(
  "S3 wxml map attrs",
  wxml.includes("markers=") &&
    wxml.includes("polyline=") &&
    wxml.includes("include-points=") &&
    wxml.includes("bindmarkertap")
);
// r209: map 装配绑定形态（2735 裸词面只锁属性名存在性，值面 {{X}} 由 r43
// 兜 js data 键存在性——但「绑定形态本身」零锁：markers="{{markers}}" 退化
// 成静态数组字面 markers="[{...}]" 时裸词绿、r43 不咬（无 {{}} 引用）、js 数
// 据契约绿=地图冻结单城编译期无感；latitude/longitude 两属性 2735 零涉，属性
// 名 typo=中心漂移（默认北京），地图照渲染无感。判据五条全串 includes 一次锁。
// 零新增读取：wxml 为 1980 既有变量。容忍面记注释：id/class 由 2730/r44 兜；
// bindmarkertap 属性名由 2735 裸词兜、值名由 r42 对账兜；bindlinetap 值面 2034
// 锁；enable-rotate/enable-overlooking 手势开关不锁（交互调优合法漂移）。
ok("S3 wxml map binding forms",
   wxml.includes('markers="{{markers}}"') &&
   wxml.includes('polyline="{{routes}}"') &&
   wxml.includes('include-points="{{includePoints}}"') &&
   wxml.includes('latitude="{{centerLat}}"') &&
   wxml.includes('longitude="{{centerLng}}"'),
   "map 装配绑定形态漂移——数据层接不进地图或中心漂移");
// 比例尺缺位陷阱守卫（r15 实证撤案）：微信 map 的 scale 属性是缩放级别
// Number(3-20) 非比例尺，scale="{{true}}" 强转把 include-points 首帧视野砸坏
// （门禁字面量断言吃假绿的教训——真渲染 probe-region 才实锤）；原生无比例尺
// 属性，自算比例尺依赖 getRegion/regionchange 已退役链路。守卫拒独立 scale
// 赋值（show-scale 等含 scale 子串的属性不受累），防未来轮次重查再踩
ok("S3 wxml no standalone scale trap", !/(^|[\s])scale\s*=\s*"\{\{/.test(wxml));
// 地图控件属性陷阱守卫（r17 定案，与 scale trap 同款模式）：四个已定案不做的
// 控件属性拒赋值形态（attr=），注释提名词不踩——show-location 需定位授权且蓝点
// 混入到访点 marker 语义；enable-3d 是导航楼块语义非足迹叙事；enable-satellite
// 卫星底图砸走廊 alpha 叠加热力（纹理底换了语义就换）；enable-traffic 是通勤
// 实时路况，旅行手帖是静态叙事。enable-poi 不在列（原生默认底图信息，未动）
ok(
  "S3 wxml no disabled-map-controls trap",
  !/\b(show-location|enable-3d|enable-satellite|enable-traffic)\s*=/i.test(wxml)
);
ok("S3 wxml no regionchange", !wxml.includes("regionchange"));
ok("S3 wxml no canvas/catch", !wxml.includes("<canvas") && !/catch:touch/.test(wxml));
ok("S3 wxml no home-btn", !wxml.includes("home-btn"));
ok("S3 wxss map fullscreen", /\.map\s*\{[^}]*position:\s*absolute/.test(wxss.replace(/\r?\n/g, " ")));
// 渐变褶皱与 home-btn 退役：浮层只留文字，无洗白底、无按钮样式
ok("S3 wxss no fold/home-btn", !wxss.includes("linear-gradient") && !wxss.includes("home-btn"));

// ---- S3 trip page wiring ----
const tripJs = fs.readFileSync(path.join(MP, "pages", "trip", "trip.js"), "utf8");
// 分享好友卡显式 path 契约（r21）：goNext 就地换数据后页面原始 onLoad query 不变，
// 默认 path 落旧 id（标题新篇、落地旧篇）；朋友圈通道 query 同源 this._tripId，
// 好友通道必须显式 path 对称
ok(
  "S3 trip.js share-app path follows current trip",
  tripJs.includes('path: "/pages/trip/trip?id=" + this._tripId')
);
// 正文可复制契约（r22）：成熟内容页（公众号/知乎）正文默认长按可选字复制，
// 行程清单（li lead：xxx）是用户抄录场景——p 与 li 的 text 都要挂 user-select
const tripWxml = fs.readFileSync(path.join(MP, "pages", "trip", "trip.wxml"), "utf8");
ok(
  "S3 trip.wxml body text user-select",
  /class="para" user-select/.test(tripWxml.replace(/\r?\n/g, " ")) &&
    /class="li-x" user-select/.test(tripWxml.replace(/\r?\n/g, " "))
);
// 切篇幽灵状态契约（r26）：goNext 就地换数据不重载页面，loadTrip 的 setData 必须
// 三表同步清空——playing 残留=切篇后上篇视频幽灵续播、imgFail 残留=新篇误显旧图
// 失败占位、galCur 残留=图集页码错乱。函数体级断言（data 初始值同字段不算），
// 手滑重构删掉任一清空即红
const loadTripBody = (tripJs.match(/loadTrip\(id\)\s*\{[\s\S]*?\n  \},/) || [""])[0];
ok(
  "S3 trip.js loadTrip swap resets ghost state",
  loadTripBody.includes("playing: {}") &&
    loadTripBody.includes("imgFail: {}") &&
    loadTripBody.includes("galCur: {}")
);
// 品牌名回首页双分支契约（r26）：分享卡冷启动落地栈里没有首页（栈长 1），单走
// navigateBack 是回流断点（用户看完一篇只能退出重开）——栈内有首页走返回、
// 冷启动 reLaunch，两分支缺一即红
const goHomeBody = (tripJs.match(/goHome\(\)\s*\{[\s\S]*?\n  \},/) || [""])[0];
ok(
  "S3 trip.js goHome dual-branch fallback",
  goHomeBody.includes("getCurrentPages().length > 1") &&
    goHomeBody.includes("wx.navigateBack") &&
    goHomeBody.includes("wx.reLaunch")
);

// ---- S3 site page wiring (index.html, r30) ----
// 首页 CSP 与 trip 页模板同源对账（r30）：首页原先 script/style 带 'unsafe-inline'
// （内联 <style>/<script> 逼出来的宽授权），trip 页模板已收紧到 'self'——同一站点
// 两种授权面是漂移态，对账断言把两形态钉在同一 CSP 上
const indexHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const tplSrc = fs.readFileSync(path.join(ROOT, "create_trip.py"), "utf8");
const cspOf = (s) => (s.match(/Content-Security-Policy"\s+content="([^"]+)"/) || [])[1] || "";
ok(
  "S3 index.html CSP parity with trip template",
  cspOf(indexHtml) !== "" && cspOf(indexHtml) === cspOf(tplSrc)
);
// 全站页 no-unsafe-inline：index.html 对账只守首页侧，模板/已生成 trip 页单独
// 加宽（两处同时加宽保 parity）仍会漏——三个面都直查
const sitePages = ["index.html", "create_trip.py"].concat(
  fs.readdirSync(ROOT).filter((f) => /^trip\d+\.html$/.test(f))
);
const unsafePages = sitePages.filter(
  (f) => fs.readFileSync(path.join(ROOT, f), "utf8").includes("'unsafe-inline'")
);
ok("S3 site pages no unsafe-inline", unsafePages.length === 0, unsafePages.join(","));
// 内联面退役守卫（r30）：script-src/style-src 'self' 生效前提是零内联面——
// 无 src 的 <script> 或 <style> 块回潮即红（CSP 面守授权，本条守实现形态）
ok(
  "S3 index.html no inline script/style",
  !/<style[\s>]/.test(indexHtml) && !/<script(?![^>]*\bsrc=)[^>]*>/.test(indexHtml)
);
// r57: style=" 属性形态零存在（全站 html + 生成器模板）——CSP style-src 'self'
// 不含 'unsafe-inline' 时 style 属性必被拦（样式静默丢失编译期无感），r30 守卫
// 只咬 index.html 的 <style> 标签形态；trip 页与 create_trip.py（产物内联的
// 源头）在内联属性形态上无人咬
const inlineAttrBad = sitePages.filter(
  (f) => /style="/.test(fs.readFileSync(path.join(ROOT, f), "utf8"))
);
ok("S3 site pages no inline style attr", inlineAttrBad.length === 0, inlineAttrBad.join(","));
// 外部资产存在+被引用（r30 抽取产物）：引用断了或文件没进库，首页 CSS/脚本裸奔
ok(
  "S3 index.html external assets exist+referenced",
  /<link rel="stylesheet" href="index\.css">/.test(indexHtml) &&
    /<script defer src="index\.js"><\/script>/.test(indexHtml) &&
    fs.existsSync(path.join(ROOT, "index.css")) &&
    fs.existsSync(path.join(ROOT, "index.js"))
);
// 抽取内容契约：index.js 保留 loadTrips/fetch/四个 DOM id 接线，index.css 保留
// 主题变量与卡片骨架——抽取丢内容（或空文件占位）即红
const idxJs = fs.existsSync(path.join(ROOT, "index.js"))
  ? fs.readFileSync(path.join(ROOT, "index.js"), "utf8")
  : "";
const idxCss = fs.existsSync(path.join(ROOT, "index.css"))
  ? fs.readFileSync(path.join(ROOT, "index.css"), "utf8")
  : "";
ok(
  "S3 index.js/css content contract",
  idxJs.includes("loadTrips") && idxJs.includes("trips-config.json") &&
    ["trip-list", "empty-tip", "stat-trips", "stat-places"].every((id) => idxJs.includes(id)) &&
    idxCss.includes("--paper") && idxCss.includes(".trip-card")
);

// ---- S3 social meta wiring (trip*.html + index.html, r31) ----
// 社交卡片守卫：全站页分享出去（微信/Telegram/X）要有摘要、标题、绝对图、绝对
// 链接——meta 丢了或 og:image 指向不存在的图，卡片退化成无感知的裸链接。trip 页
// meta 由 create_trip.py 从 trips-config.json 注入（数据源对账），首页手工维护站点级
const SITE_BASE = "https://tokeiyo929.github.io/travel-articles";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const metaOf = (html, kind, name) =>
  (html.match(new RegExp(`<meta ${kind}="${name}" content="([^"]*)"`)) || [])[1];
const socialCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "trips-config.json"), "utf8"));
const socialTripPages = fs.readdirSync(ROOT).filter((f) => /^trip\d+\.html$/.test(f));
const socialCfgByLink = Object.fromEntries(socialCfg.trips.map((t) => [t.link, t]));
// 1) trip 页 description 必须逐字等于 config excerpt（数据源单一：模板从 config 注
//    入，产物与 config 漂移即红）；页集与 config 条目数对账防漏页
const descBad = socialTripPages.filter(
  (f) => metaOf(fs.readFileSync(path.join(ROOT, f), "utf8"), "name", "description")
    !== esc(socialCfgByLink[f]?.excerpt || "")
);
ok(
  "S3 trip pages description == config excerpt",
  socialTripPages.length === socialCfg.trips.length && descBad.length === 0,
  descBad.join(",")
);
// 2) og 身份四件套：og:type=article / og:title==config title / og:site_name / og:locale
const ogIdBad = socialTripPages.filter((f) => {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  return metaOf(html, "property", "og:type") !== "article" ||
    metaOf(html, "property", "og:title") !== esc(socialCfgByLink[f]?.title || "") ||
    metaOf(html, "property", "og:site_name") !== "山河手帖" ||
    metaOf(html, "property", "og:locale") !== "zh_CN";
});
ok("S3 trip pages og identity", ogIdBad.length === 0, ogIdBad.join(","));
// 3) canonical 与 og:url 双写且为绝对 URL（相对 href 对爬虫等于没有）
const urlBad = socialTripPages.filter((f) => {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  const expect = `${SITE_BASE}/${f}`;
  const canonical = (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
  return canonical !== expect || metaOf(html, "property", "og:url") !== expect;
});
ok("S3 trip pages canonical+og:url absolute", urlBad.length === 0, urlBad.join(","));
// 4) og:image 绝对 URL 且磁盘真实存在——图片名打错或文件没进库，分享卡片空图
const imgBad = socialTripPages.filter((f) => {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  const img = metaOf(html, "property", "og:image");
  return !(img || "").startsWith(SITE_BASE + "/") ||
    !fs.existsSync(path.join(ROOT, img.slice(SITE_BASE.length + 1)));
});
ok("S3 trip pages og:image exists on disk", imgBad.length === 0, imgBad.join(","));
// r73: og:image ↔ config cover 值面同源对账（社交卡封面值归属分裂面）。
// og:title/description/canonical 已逐字对账 config，og:image 只咬绝对 URL+磁盘实
// 存——注入逻辑漂移（og:image 从 cover 换成正文首图/写死某张/跨篇串位）后分享卡
// 封面静默换成另一张真实存在的图，存在性断言照绿编译期无感。剥 SITE_BASE 归一
// byte 全等（cover 相对路径 / og:image 绝对 URL 是形态差常态）
const ogImgBad = socialTripPages.filter((f) => {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  const img = (metaOf(html, "property", "og:image") || "").replace(SITE_BASE + "/", "");
  return img !== (socialCfgByLink[f]?.cover || "");
});
ok("S3 trip pages og:image == config cover", ogImgBad.length === 0, ogImgBad.join(","));
// r74: trip 页可见标题 h1+<title> ↔ config title 值面同源对账（页面可见标题分裂
// 面）。og:title 已逐字对账 config（r31），但页面用户真实看到的 h1/<title> 本体
// 只由 create_trip.py 模板 {title} 占位注入——模板漂移（h1 换字段/写死/占位串改
// 名）后 og:title 照绿、可见标题静默分裂。title==config title+' · 山河手帖'，h1
// 恰一个且逐字等于 config title（模板同占位，双咬）
const visTitleBad = socialTripPages.filter((f) => {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
  const h1 = (html.match(/<h1[^>]*>([^<]*)<\/h1>/g) || []).map((m) => m.replace(/<[^>]+>/g, ""));
  const t = socialCfgByLink[f]?.title || "";
  return title !== t + " · 山河手帖" || h1.length !== 1 || h1[0] !== t;
});
ok("S3 trip pages visible h1/title == config title", visTitleBad.length === 0, visTitleBad.join(","));
// 5) 首页站点级套件：description 非空 / canonical 指站根 / og:type=website /
//    og:title==<title> / og:image 绝对且磁盘存在
const idxTitle = (indexHtml.match(/<title>([^<]*)<\/title>/) || [])[1];
const idxCanonical = (indexHtml.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
const idxImg = metaOf(indexHtml, "property", "og:image");
ok(
  "S3 index.html social meta suite",
  (metaOf(indexHtml, "name", "description") || "").length > 0 &&
    idxCanonical === SITE_BASE + "/" &&
    metaOf(indexHtml, "property", "og:type") === "website" &&
    metaOf(indexHtml, "property", "og:title") === idxTitle &&
    (idxImg || "").startsWith(SITE_BASE + "/") &&
    fs.existsSync(path.join(ROOT, idxImg.slice(SITE_BASE.length + 1)))
);
// 6) index og:image 必须逐字等于 date 最新一篇 trip 页的 og:image（r37）——页内注释
//    「发布新篇后手动更新」是纯手工承诺，r31 只查绝对 URL+磁盘存在：发新篇忘改时旧
//    封面仍在磁盘，门禁全绿，分享卡片静默挂过期旧篇。trip 页 og:image 另有磁盘对账
//    兜底，这里对账的是"首页挂的是不是最新一篇"（date 真源 front-matter，config 镜像）
const newestTripPage = socialTripPages
  .slice()
  .sort((a, b) => (socialCfgByLink[a]?.date || "").localeCompare(socialCfgByLink[b]?.date || ""))
  .at(-1);
const newestCover = newestTripPage
  ? metaOf(fs.readFileSync(path.join(ROOT, newestTripPage), "utf8"), "property", "og:image")
  : "";
ok(
  "S3 index og:image == newest trip cover",
  (idxImg || "") !== "" && idxImg === newestCover,
  `index=${idxImg}, newest(${newestTripPage})=${newestCover}`
);
// ---- S3 crawler discovery surfaces (sitemap.xml + robots.txt, r32) ----
// 爬虫发现守卫：meta 告诉爬虫"这页是什么"（r31），sitemap/robots 告诉它"还有哪些
// 页、多久更新"——sitemap 缺失或漏页，搜索引擎只靠链接爬，站根之外的页收录不稳
// sitemap.xml：loc 集合必须恰好等于站根+全部 trip 页（多页少页都红）
const sitemapPath = path.join(ROOT, "sitemap.xml");
const sitemapXml = fs.existsSync(sitemapPath) ? fs.readFileSync(sitemapPath, "utf8") : "";
const sitemapEntries = [...sitemapXml.matchAll(/<url>\s*<loc>([^<]*)<\/loc>\s*<lastmod>([^<]*)<\/lastmod>\s*<\/url>/g)];
const sitemapMap = Object.fromEntries(sitemapEntries.map((m) => [m[1], m[2]]));
const expectLocs = [SITE_BASE + "/", ...socialTripPages.map((f) => `${SITE_BASE}/${f}`)].sort();
const gotLocs = Object.keys(sitemapMap).sort();
ok(
  "S3 sitemap urls == site pages",
  sitemapXml.includes("http://www.sitemaps.org/schemas/sitemap/0.9") &&
    sitemapXml.includes('encoding="UTF-8"') &&
    expectLocs.length === gotLocs.length &&
    expectLocs.every((u, i) => u === gotLocs[i]),
  `expect ${expectLocs.length} locs, got ${gotLocs.length}${gotLocs.length ? ": " + gotLocs.join(",") : ""}`
);
// lastmod 与数据源对账：trip 页==config date（front-matter 唯一真源），首页==全站
// 最新一篇 date（站更新以最新内容为准）
const cfgDates = socialTripPages.map((f) => socialCfgByLink[f]?.date || "");
const lastmodBad = expectLocs.filter((u) => {
  const want = u === SITE_BASE + "/"
    ? cfgDates.slice().sort().at(-1)
    : socialCfgByLink[u.slice(SITE_BASE.length + 1)]?.date || "";
  return sitemapMap[u] !== want;
});
ok("S3 sitemap lastmod == config dates", lastmodBad.length === 0, lastmodBad.join(","));
// r164: sitemap.xml XML 良构性面（r158/r159/r161 整文件语法族，r32 值面的结构级
// 补全）。此前 grep 实证零断言：r32 只咬 loc 集合/lastmod 值面与声明子串
// （includes 形态），生成侧 write_sitemap 装配被 mock 捕获期望串逐字咬死——但
// 磁盘文件手工直改不触发 rebuild（sitemap.xml 是 CI 自产回推物，workflow paths
// 不含它防自触发空转），尾部 </urlset> 缺失/声明缺 ?> 时 r32 块级正则与子串咬
// 全部照绿，GSC/爬虫解析失败拒收整个 sitemap、收录退回纯链接爬取，编译期无感。
// 机制：三查同 r161 depth 扫描族——①声明首行形态闭合（version/encoding 值不
// 锁，encoding="UTF-8" r32 已锁，BOM 剥除容忍）；②标签栈配平（matchAll 开入
// 栈/闭弹栈校验、栈空收口；自闭合 / 形态不入栈，XML 注释 <!-- --> 不匹配标签
// 正则天然跳过——EQ 探针自证容忍型）；③裸 & 实体（& 后非 amp/lt/gt/quot/
// apos/#数字 即红，escape 产物 &amp; 合法容忍）。
{
  const sx = sitemapXml.replace(/^\uFEFF/, "");
  const swBad = [];
  if (!/^<\?xml\s+version="[^"]+"\s+encoding="[^"]+"\s*\?>/.test(sx))
    swBad.push("XML 声明形态/闭合坏");
  const tagStack = [];
  for (const m of sx.matchAll(/<(\/?)([A-Za-z][A-Za-z0-9-]*)([^>]*)>/g)) {
    if (m[3].trimEnd().endsWith("/")) continue;
    if (m[1]) {
      const top = tagStack.pop();
      if (top !== m[2]) { swBad.push(`标签交叉: </${m[2]}> 弹栈得 ${top}`); break; }
    } else tagStack.push(m[2]);
  }
  if (!swBad.length && tagStack.length) swBad.push("标签未闭合: " + tagStack.join(","));
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9A-Fa-f]+);)/.test(sx))
    swBad.push("裸 & 非法实体");
  ok("S3 sitemap xml wellformed", swBad.length === 0, swBad.join(" | "));
}
// r124: CI workflow 引用活性对账（.github/workflows/rebuild-site.yml——门禁执行载体
// 的自守面，r32 爬虫发现守卫的载体同层）：三子面任一漂移的形态都是「门禁静默失守」
// ——branches 漂走 main 则 push 不触发（本地全绿、远端断言零执行，恰是 r36 注释
// 自述兜底面的反面）；run 脚本改名则 CI 每 push 红 X 且守卫没跑（rebuild/门禁步骤
// 悬空）；paths 删守护核心行则该文件的面在远端零执行（r36 注释「纯壳 push 不触发
// 时断言在远端零执行」承诺的触发面收缩）。workflow 在 gate 内零断言引用 grep 实证
// ——唯本断言咬。机制：无 yaml 依赖行级提取——branches: [..] 全文唯一（grep 先证
// 1x），run: python|node 单行三 token（run: | 多行块无脚本 token 不在面内；\S+
// 不限后缀——.mjs 不匹配 \.(?:py|js) 字面、r124-repro B 态实锤）；paths 条目引号
// 字面全提（r124 时 19 条，r174 起 23 条含负向排除），守护核心集 9 条逐字面必须出现（删行即红），每条静态前缀
// 目录盘面存在（vendor/** 取目录段、trip*.md 取 '.'——glob 条目不落文件校验）。
// 变异锚纪律（r110-D）：探针锚 run: 行前缀——顶部注释 `node miniprogram/build.js`
// 是首现，裸串 replace 打在注释上 run 行未动（r124-repro B 态首版假红实锤）
const wfPath = path.join(ROOT, ".github", "workflows", "rebuild-site.yml");
const wf = fs.existsSync(wfPath) ? fs.readFileSync(wfPath, "utf8") : "";
const wfBad = [];
const wfBranches = (wf.match(/branches:\s*\[([^\]]*)\]/) || [])[1] || "";
if (!wfBranches.split(",").map((s) => s.trim()).includes("main")) wfBad.push(`触发分支不含 main: got [${wfBranches.trim()}]`);
for (const m of wf.matchAll(/run: (?:python|node) (\S+)/g))
  if (!fs.existsSync(path.join(ROOT, m[1]))) wfBad.push(`run 引用盘面缺失: ${m[1]}`);
const wfPathEntries = [...wf.matchAll(/^\s*-\s+"([^"]+)"\s*$/gm)].map((m) => m[1]);
for (const need of ["trip*.md", "create_trip.py", "miniprogram/build.js", "ci/test-map.mjs", ".github/workflows/rebuild-site.yml", "visited-cities.json", "journeys.json", "index.html", "trip.js"])
  if (!wfPathEntries.includes(need)) wfBad.push(`paths 缺守护核心: ${need}`);
for (const p of wfPathEntries) {
  // r174: 负向排除条目（! 前缀，GitHub paths 官方语法）剥 ! 后再盘目录段——
  // 否则 "!miniprogram/data" 当目录查必红；剥后照查，"!nonexistent/**" 仍红，
  // 容忍不致盲
  const dir = p.replace(/^!/, "").split("/").slice(0, -1).join("/") || ".";
  if (!fs.existsSync(path.join(ROOT, dir))) wfBad.push(`paths 前缀盘面缺失: ${p}`);
}
ok("S3 ci workflow liveness", wfBad.length === 0, wfBad.join(","));
// r152: rebuild-site.yml 回推链双清单三方对账（r124 咬了触发面与 run 脚本活性，
// 「有差异则提交回推」步骤的监视/收集清单此前零咬）。漂移形态=静默吞产物：status
// 少监视 X → 永不触发→「无差异」假绿、产物滞留 runner 不回推（恰是 r76 静默绿的
// CI 版）；add 少收集 X → X 永不进 commit（同吞）。核心四成员=已知重建产物根
// （trip*.html/trips-config.json/sitemap.xml/miniprogram/data，门禁他处已逐一对
// 账其内容），丢任一根=该产物从此不回推。git push 行漂移=commit 留 runner 从未
// 落库（绿但无回推）。机制——行级 token 提取后集合比对（零字面锚：清单是集合不
// 是序列，行内重排语义等价不得假红，EQ 探针自证）。
let bpBad = "";
const wfStL = (wf.match(/git status --porcelain -- ([^)\n]+)/) || [])[1];
const wfAdL = (wf.match(/git add ([^\n]+)/) || [])[1];
if (!wfStL || !wfAdL) {
  bpBad = "回推步骤监视/收集行缺失";
} else {
  const tok = (s) => s.split(/\s+/).map((x) => x.replace(/'/g, "")).filter(Boolean);
  const stS = new Set(tok(wfStL)), adS = new Set(tok(wfAdL));
  const missSt = [...adS].filter((x) => !stS.has(x));
  const missAd = [...stS].filter((x) => !adS.has(x));
  if (missSt.length) bpBad = "add 有而 status 不监视: " + missSt.join(",");
  else if (missAd.length) bpBad = "status 监视而 add 不收集: " + missAd.join(",");
  else {
    const CORE = ["trip*.html", "trips-config.json", "sitemap.xml", "miniprogram/data"];
    const missCore = CORE.filter((c) => !stS.has(c));
    if (missCore.length) bpBad = "回推清单丢核心产物根: " + missCore.join(",");
  }
}
if (!/git push/.test(wf)) bpBad += " | git push 行缺失";
ok("S3 ci workflow backpush lists", bpBad === "", bpBad);
// r125: mp build.js parseFrontMatter 键归一行行为级对账（front-matter 反序列化
// 唯一出口——create_trip.py parse_front_matter 的姊妹面，r117/r119 姊妹面定式：
// 单边收口不自动覆盖姊妹，py 面留后轮）。动机——行任一漂移编译期无感且 r76
// rebuild 零 diff 静默绿：当前 6 篇 md 键全小写、值零冒号（grep 实证），故键
// toLowerCase/键 trim/值首冒号三子面漂移后产物逐字节不变——r76 咬不到，唯未来
// 篇目踩中即炸（Cover: 大写→小程序卡片 title 退「手帖 N」+cover 空串；键带空格
// → 同炸；值内冒号 URL→last-colon 变异截断值）。gate 内 parseFrontMatter 零断
// 言引用 grep 实证——唯本断言咬。机制：ci/test-map.mjs 新增 S3 mp build fm key
// norm（build.js 首个行为级断言，r76 是产物级）：头锚 function parseFrontMatter
// (text) { split 计数=1 唯一性先证，顶层函数收口 indexOf("\n}")（体内无列零大
// 括号先证），体特征 includes("return { meta, body };") 结构先证（r113~r124 内
// 化），eval 改装 (text) => fn（零自由变量），混合行尾冻结样张（\r\n 开界 +
// \n 收界 + 值内 URL 冒号 + 键带空格 + 无冒号行 + 无 FM 尾体）gate 内实跑，
// got = JSON.stringify(meta)+body 全串比对 {"title":"T1","cover":"https://c/x
// .jpg"}|\nbody line，任一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转
// bfmBad 直指（fmBad 名已被 r50 族站端 front-matter 剥离断言占用——同词根不同
// 面：r50 咬站端 loadMarkdown 消费侧剥离、本轮咬构建侧键归一）。锚纪律（[[anchor-count-extraction-only]]）：头锚+收口+体特征三元
// 组，体内行不设字面锚——行为由冻结样张咬。
const mpBuildSrc = fs.readFileSync(path.join(MP, "build.js"), "utf8");
const bfmH = "function parseFrontMatter(text) {";
let bfmBad = "";
try {
  if (mpBuildSrc.split(bfmH).length - 1 !== 1) throw new Error("parseFrontMatter 头不唯一");
  const bfmI = mpBuildSrc.indexOf(bfmH);
  const bfmJ = mpBuildSrc.indexOf("\n}", bfmI);
  if (bfmJ < 0) throw new Error("parseFrontMatter 收口不匹配");
  const bfmBody = mpBuildSrc.slice(bfmI + bfmH.length, bfmJ);
  if (!bfmBody.includes("return { meta, body };")) throw new Error("parseFrontMatter 体特征漂移");
  const bfmFn = eval("(function (text) { " + bfmBody + " })");
  const bfmIn = "---" + String.fromCharCode(13, 10) + "Title : T1" + String.fromCharCode(10) + "COVER: https://c/x.jpg" + String.fromCharCode(10) + "noColon" + String.fromCharCode(10) + "---" + String.fromCharCode(10) + String.fromCharCode(10) + "body line";
  const bfmR = bfmFn(bfmIn);
  const bfmGot = JSON.stringify(bfmR.meta) + "|" + JSON.stringify(bfmR.body);
  if (bfmGot !== '{"title":"T1","cover":"https://c/x.jpg"}|"\\nbody line"')
    throw new Error("front-matter 解析漂移: got " + bfmGot);
} catch (e) { bfmBad = e.message; }
ok("S3 mp build fm key norm", bfmBad === "", bfmBad);
// r126: py create_trip.py parse_front_matter 键归一行为级对账（front-matter 反
// 序列化 py 侧唯一出口——r125 mp build.js parseFrontMatter 的姊妹面，r117/r119
// 姊妹面定式：单边收口不自动覆盖姊妹，r125 注释自证 py 面留后轮，本轮兑现）。
// 动机——行任一漂移编译期无感且 r76 rebuild 零 diff 静默绿（r125 同形）：当前
// 6 篇 md 键全小写、值零冒号（grep 实证），键 lower/键 strip/partition 首冒号
// 三子面漂移后产物逐字节不变——r76 咬不到，唯未来篇目踩中即炸（Date: 大写→
// meta.get("date") 空→sitemap lastmod/articles.js 卡片日期空；键带空格→同炸；
// partition 被人「改 URL 兼容」成 rsplit 末冒号→URL 值截断+键吞 http 段）。
// gate 内 py 侧解析行为零断言引用 grep 实证（唯 r125 注释自引用）——唯本断言
// 咬。机制：门禁内 spawnSync("python", ["-c", 固定 harness]) 行为实跑（python
// 是 r124 面 run: python create_trip.py 的既有 CI/本地依赖，非新引入；门禁另
// 一 spawn 是 r76 mp build 沙盒）：头锚 def parse_front_matter(text): split 计
// 数=1 唯一性先证，顶层函数收口 indexOf("\n\n\ndef ")（PEP8 两空行分节先证、
// 体内无空行先证），体特征 includes("    return meta, body") 结构先证，体经
// stdin 喂 harness exec("def _fm(text):" + body, g)（g={"re": re} 唯一自由名，
// 调用走 g["_fm"] 不落模块全局），冻结样张 BOM+\r\n 开界+值内 URL 冒号+键带
// 空格+无冒号行+无 FM 尾实跑（---\s*\n 贪吃连尾空行一并吃掉——base 实测
// body="body line" 无前导 \n，冻结串照实），got = harness json.dumps({"m":
// meta,"b":body}, separators=(",",":")) 全串比对 {"m":{"title":"T1","cover":
// "https://c/x.jpg"},"b":"body line"}，任一漂移报文带 got 直指，spawn 失败/
// exit 非 0/异常 try/catch 转 pfmBad 直指（r125 bfmBad 的 py 侧姊妹标识——
// 同词根 p 前缀区分面：r125 咬 mp 构建侧、本轮咬 py 产物生成侧）。锚纪律
// （[[anchor-count-extraction-only]]）：头锚+收口+体特征三元组，体内行不设
// 字面锚——行为由冻结样张咬。
const pfmH = "def parse_front_matter(text):";
let pfmBad = "";
try {
  if (tplSrc.split(pfmH).length - 1 !== 1) throw new Error("parse_front_matter 头不唯一");
  const pi = tplSrc.indexOf(pfmH);
  const pj = tplSrc.indexOf("\n\n\ndef ", pi);
  if (pj < 0) throw new Error("parse_front_matter 收口缺失");
  const pbody = tplSrc.slice(pi + pfmH.length, pj);
  if (!pbody.includes("    return meta, body")) throw new Error("parse_front_matter 体特征漂移");
  const pHarness = [
    "import sys, json, re",
    'g = {"re": re}',
    'exec("def _fm(text):" + sys.stdin.read(), g)',
    'IN = "\\uFEFF---\\r\\nTitle : T1\\nCOVER: https://c/x.jpg\\nnoColon\\n---\\n\\nbody line"',
    'meta, b = g["_fm"](IN)',
    'print(json.dumps({"m": meta, "b": b}, ensure_ascii=False, separators=(",", ":")))',
  ].join("\n");
  const pr = require("child_process").spawnSync("python", ["-c", pHarness], { input: pbody, encoding: "utf8" });
  if (pr.error) throw new Error("python spawn 失败: " + pr.error.message);
  if (pr.status !== 0)
    throw new Error("py harness exit " + pr.status + ": " + (pr.stderr || "").trim().split("\n").pop());
  const pfmGot = pr.stdout.trim();
  if (pfmGot !== '{"m":{"title":"T1","cover":"https://c/x.jpg"},"b":"body line"}')
    throw new Error("front-matter 解析漂移: got " + pfmGot);
} catch (e) { pfmBad = e.message; }
ok("S3 py build fm key norm", pfmBad === "", pfmBad);
// r127: mp build.js buildTrip 卡片组装回退归一簇行为级对账（front-matter 解析后
// 的消费面——r125/r126 是反序列化键归一姊妹、本轮是序列化产物组装头面：meta
// 进 data 的 title 回退/cover abs+空串回退/spots split+trim+filter 三子面）。
// 动机——行任一漂移编译期无感且 r76 rebuild 零 diff 静默绿（r125 同形盲区）：
// 当前 6 篇 md title/cover/excerpt 全在、spots 无尾空段（grep 实证），三子面
// 漂移后产物逐字节不变——r76 咬不到，唯未来篇目缺键/尾逗号踩中即炸（Title:
// 缺→小程序卡片 title 退「手帖 N」静默；Cover: 缺→abs("") 空串路径拼 null 险
// 面；spots "a, b," 尾空段→cards 图钉空位）。gate 内 buildTrip 行为零断言引
// 用 grep 实证（唯 294 行 r76 注释自引用）——唯本断言咬。机制：ci/test-map
// .mjs 新增 S3 mp build trip card norm（build.js 第二个行为级断言）：复用 r125
// 的 mpBuildSrc 读取，头锚 function buildTrip(num) { split 计数=1 唯一性先证，
// 顶层函数收口 indexOf("\n}") + slice(j+2)（体切片含收口大括号——CRLF 下 j 指
// \n，j+1 恰排除 } 的坑先证，r125 体切片无需 +2、r127 整函数切片必须），体特
// 征 includes("  return data;") 结构先证，eval 改装整函数注入七依赖（num 首参
// 保留+fs/path/ROOT/parseFrontMatter/parseBlocks/abs/console 形参遮蔽全局——零
// 自由变量），冻结样张 meta 缺 title/cover/excerpt 踩满回退簇+spots "a, b, x,"
// 尾空段+blocks 冻结单块实跑，got = JSON.stringify(产物) 全串比对 {"id":1,
// "title":"手帖 1","date":"D1","location":"LOC1","cover":"","spots":["a","b",
// "x"],"excerpt":"","blocks":[...]}，任一漂移报文带 got 直指，提取失败/eval 异
// 常 try/catch 转 btBad 直指（r125 bfmBad/r126 pfmBad 同词根族：b=build.js、
// t=trip 卡片组装面）。锚纪律（[[anchor-count-extraction-only]]）：头锚+收口+
// 体特征三元组，体内行不设字面锚——行为由冻结样张咬。
const btH = "function buildTrip(num) {";
let btBad = "";
try {
  if (mpBuildSrc.split(btH).length - 1 !== 1) throw new Error("buildTrip 头不唯一");
  const btI = mpBuildSrc.indexOf(btH);
  const btJ = mpBuildSrc.indexOf("\n}", btI);
  if (btJ < 0) throw new Error("buildTrip 收口不匹配");
  const btBody = mpBuildSrc.slice(btI, btJ + 2);
  if (!btBody.includes("  return data;")) throw new Error("buildTrip 体特征漂移");
  const btFn = eval("(" + btBody.replace(btH, "function buildTrip(num, fs, path, ROOT, parseFrontMatter, parseBlocks, abs, console) {") + ")");
  const btGot = JSON.stringify(btFn(1,
    { readFileSync: () => "MD" },
    { join: (...a) => a.join("/") },
    "ROOT",
    () => ({ meta: { date: "D1", location: "LOC1", spots: "a, b, x," }, body: "BODY" }),
    () => [{ t: "p", x: "P1" }],
    (p) => p,
    { log: () => {} }));
  if (btGot !== '{"id":1,"title":"手帖 1","date":"D1","location":"LOC1","cover":"","spots":["a","b","x"],"excerpt":"","blocks":[{"t":"p","x":"P1"}]}')
    throw new Error("trip 卡片组装漂移: got " + btGot);
} catch (e) { btBad = e.message; }
ok("S3 mp build trip card norm", btBad === "", btBad);
// r128: mp build.js parseBlocks 分派簇行为级对账（md 正文块反序列化唯一出口——
// h1/video/img/li-bold/li-bare/p 六分支分派链，r125 键归一/r127 卡片组装的消费
// 面下游）。动机——行任一漂移编译期无感且 r76 rebuild 零 diff 静默绿（r125 同形
// 盲区）：当前 6 篇 md 正文块全为合法单行形态（grep 实证），六分支任一漂移后产
// 物逐字节不变——r76 咬不到，唯未来篇目正文形态踩中即炸（IMG_RE 去锚→混合行
// 「前置 ![alt](x) 后置」误分 img 块；LI_RE 删英冒号→英文冒号 li 落裸列支 lead
// 吞 **；h1 判定去尾空格→「### 二级标题」误分 h1）。gate 内 parseBlocks 行为
// 零断言引用 grep 实证——唯本断言咬。机制：ci/test-map.mjs 新增 S3 mp build
// parseBlocks dispatch（build.js 第三个行为级断言）：复用 r125 的 mpBuildSrc，
// 声明区头锚 const VIDEO_RE（VIDEO_RE/IMG_RE/LI_RE 三正则 const 归位 eval 区域
// 内——注入式正则副本会让正则突变假绿，必须取自工件本体），收口 indexOf("\n}")
// + slice(j+2) 整区域切片含收口大括号（r127 定式），体特征 includes("  return
// blocks;") 结构先证，eval IIFE 注入 abs 单依赖（identity 屏蔽 SITE_BASE 拼接
// 保持期望串静态——正则与函数全部取自工件本体，零自由变量），八行冻结样张踩满
// 六分支（h1/纯段/锚定 img/混合行落 p/video 全属性/英冒号 li/裸 li/h2 落 p）实
// 跑，got = JSON.stringify(blocks) 全串比对，任一漂移报文带 got 直指，提取失败/
// eval 异常 try/catch 转 pbBad 直指（b=build.js、p=parseBlocks 分派面，r125
// bfmBad/r127 btBad 同词根族）。锚纪律（[[anchor-count-extraction-only]]）：头
// 锚+收口+体特征三元组，体内行不设字面锚——行为由冻结样张咬。
const pbH = "const VIDEO_RE = ";
let pbBad = "";
try {
  if (mpBuildSrc.split(pbH).length - 1 !== 1) throw new Error("parseBlocks 声明区头不唯一");
  const pbI = mpBuildSrc.indexOf(pbH);
  const pbJ = mpBuildSrc.indexOf("\n}", pbI);
  if (pbJ < 0) throw new Error("parseBlocks 收口不匹配");
  const pbBody = mpBuildSrc.slice(pbI, pbJ + 2);
  if (!pbBody.includes("  return blocks;")) throw new Error("parseBlocks 体特征漂移");
  const pbFn = eval("(function (abs) { " + pbBody + " return parseBlocks; })");
  const pbIn = [
    "# 标题行",
    "普通段",
    "![图](img/solo.jpg)",
    "前置 ![alt](img/mix.jpg) 后置",
    '<figure><video poster="p/v.jpg" src="s/v.mp4"></video><figcaption>cap</figcaption></figure>',
    "- **Lead**: content",
    "- 裸列",
    "### 二级标题",
  ].join("\n");
  const pbGot = JSON.stringify(pbFn((p) => p)(pbIn));
  if (pbGot !== '[{"t":"h1","x":"标题行"},{"t":"p","x":"普通段"},{"t":"img","src":"img/solo.jpg","alt":"图"},{"t":"p","x":"前置 ![alt](img/mix.jpg) 后置"},{"t":"video","poster":"p/v.jpg","src":"s/v.mp4","cap":"cap"},{"t":"li","lead":"Lead","x":"content"},{"t":"li","lead":"","x":"裸列"},{"t":"p","x":"### 二级标题"}]')
    throw new Error("正文分派漂移: got " + pbGot);
} catch (e) { pbBad = e.message; }
ok("S3 mp build parseBlocks dispatch", pbBad === "", pbBad);
// r129: py create_trip.py build_trip 卡片组装回退归一簇行为级对账（py 侧序列化
// 产物组装头面——r127 mp build.js buildTrip 的姊妹面，r117/r119/r125-127 姊妹
// 面定式：单边收口不自动覆盖姊妹，r127 注释自证 py 面留后轮，本轮兑现）。六子
// 面：title 回退「手帖 N」/location 默认「未知」/spots split+trim+filter 尾空段/
// excerpt first_paragraph 派生（图/标题/星号块清洗后首非空段）/cover 空串
// og_image_line 条件面 og:image 零注入/html 模板 title+description+canonical 三
// slot 注入。动机——行任一漂移编译期无感且 r76 rebuild 零 diff 静默绿（r125 同
// 形盲区）：当前 6 篇 md 键全在、spots 无尾空段（grep 实证），六子面漂移后产物
// 逐字节不变——r76 咬不到，唯未来篇目缺键/尾逗号踩中即炸（Title: 缺→config
// title 退「手帖 N」静默，站页卡片与小程序共享；Excerpt: 缺→first_paragraph
// 清洗正则漂移→图行/标题行漏清洗进卡片摘要；Cover: 缺→og:image 恒注入/恒漏；
// spots 尾逗号→图钉空位）。gate 内 build_trip 行为零断言引用 grep 实证（唯
// r60/r63 产物级对账——值面在产物层、不在构建行为层）——唯本断言咬。机制：
// S3 py build trip card norm（门禁第二个 py-exec harness，r126 同族）：复用
// tplSrc，锚三元组头锚 def build_trip(md_path): split 计数=1 唯一性先证，收口
// indexOf("\n\n\ndef ")（PEP8 两空行分节先证——下一函数 notify_aigf），体特征
// includes("    save_json(TRIPS_CONFIG, config)") 唯一性先证；切片只做结构先
// 证——体不可独立执行（依赖 parse_front_matter/trip_number/first_paragraph/
// escape/HTML_TEMPLATE/TRIPS_CONFIG/SITE_BASE 模块级名，与 r126 函数体独立
// exec 不同），行为实走全文 exec(src, g)（g={"__name__": "ct_sandbox"} 屏蔽
// __main__）+ 七依赖 g 键遮蔽零自由变量（open 捕获写 WC 类/load_json 空
// config/save_json 捕获 entry/write_sitemap/notify_aigf/print 空 lambda），
// md 经 mkdtemp 真实落盘 trip9.md（同一 open 遮蔽双形态：mode 含 w 走 WC 捕
// 获、否则透传真 open——md 读与 html 写同出口不同路），冻结样张 title/cover/
// excerpt 缺失+spots 尾空段+正文图/标题/星号块踩满回退簇实跑，py 侧只 dump
// {"e": entry, "h": html} 原始 JSON（needle 检查全挪 JS 侧——py 内嵌 needle 的
// 引号转义过 bash -c 层吃一级，r129 探针期实锤），got = JSON.stringify({entry,
// ogCount, titleTag, desc, ogDesc, canon, locUnknown}) 全串比对，任一漂移报文
// 带 got 直指，提取失败/spawn 失败/exit 非 0/JSON 异常 try/catch 转 btpBad 直
// 指（r125 bfmBad/r126 pfmBad/r127 btBad/r128 pbBad 同词根族：b=build_trip、
// t=trip 组装面、p=py 侧，双字母与 r127 btBad 可辨）。锚纪律
// （[[anchor-count-extraction-only]]）：头锚+收口+体特征三元组，体内行不设字
// 面锚——行为由冻结样张咬。
const btpH = "def build_trip(md_path):";
let btpBad = "";
try {
  if (tplSrc.split(btpH).length - 1 !== 1) throw new Error("build_trip 头不唯一");
  const bI = tplSrc.indexOf(btpH);
  const bJ = tplSrc.indexOf("\n\n\ndef ", bI);
  if (bJ < 0) throw new Error("build_trip 收口缺失");
  const bBody = tplSrc.slice(bI + btpH.length, bJ);
  if (!bBody.includes("    save_json(TRIPS_CONFIG, config)")) throw new Error("build_trip 体特征漂移");
  const btpHarness = [
    "import sys, json, os, tempfile",
    'IN = "---\\ndate: D1\\nspots: a, b, x,\\n---\\n![图](x.jpg)\\n\\n# 标题行\\n\\n**星号**内容\\n\\n正常段落文字\\n\\n"',
    "src = sys.stdin.read()",
    'g = {"__name__": "ct_sandbox"}',
    "exec(src, g)",
    "capW = {}",
    "saved = {}",
    "class WC:",
    "    def __init__(self, p): self.p = p; self.buf = []",
    "    def __enter__(self): return self",
    "    def write(self, s): self.buf.append(s)",
    "    def __exit__(self, *a): capW[self.p] = ''.join(self.buf); return False",
    'g["open"] = (lambda p, m="r", **kw: WC(p) if "w" in m else open(p, m, **kw))',
    'g["load_json"] = lambda p, d: {"trips": []}',
    'g["save_json"] = lambda p, d: saved.setdefault("cfg", d)',
    'g["write_sitemap"] = lambda c: None',
    'g["notify_aigf"] = lambda: None',
    'g["print"] = lambda *a, **k: None',
    "d = tempfile.mkdtemp()",
    'md = os.path.join(d, "trip9.md")',
    'with open(md, "w", encoding="utf-8") as f: f.write(IN)',
    'g["build_trip"](md)',
    'print(json.dumps({"e": saved["cfg"]["trips"][0], "h": capW["trip9.html"]}, ensure_ascii=False, separators=(",", ":")))',
  ].join("\n");
  const btpRun = require("child_process").spawnSync("python", ["-c", btpHarness], { input: tplSrc, encoding: "utf8" });
  if (btpRun.error) throw new Error("python spawn 失败: " + btpRun.error.message);
  if (btpRun.status !== 0)
    throw new Error("py harness exit " + btpRun.status + ": " + (btpRun.stderr || "").trim().split("\n").pop());
  const bpO = JSON.parse(btpRun.stdout.trim());
  const btpGot = JSON.stringify({
    entry: bpO.e,
    ogCount: (bpO.h.match(/og:image/g) || []).length,
    titleTag: bpO.h.includes("<title>手帖 9 · 山河手帖</title>"),
    desc: bpO.h.includes('<meta name="description" content="正常段落文字">'),
    ogDesc: bpO.h.includes('<meta property="og:description" content="正常段落文字">'),
    canon: bpO.h.includes('<link rel="canonical" href="https://tokeiyo929.github.io/travel-articles/trip9.html">'),
    locUnknown: bpO.h.includes("未知"),
  });
  if (btpGot !== '{"entry":{"id":9,"title":"手帖 9","excerpt":"正常段落文字","date":"D1","location":"未知","cover":"","spots":["a","b","x"],"link":"trip9.html"},"ogCount":0,"titleTag":true,"desc":true,"ogDesc":true,"canon":true,"locUnknown":true}')
    throw new Error("trip 页组装漂移: got " + btpGot);
} catch (e) { btpBad = e.message; }
ok("S3 py build trip card norm", btpBad === "", btpBad);
// r130: mp build.js buildJourneys mode 归一+倒序簇行为级对账（行程序列化组装头
// 面——journeys.json → data/articles.js 唯一出口，r125 键归一/r128 分派链同族
// 下游；r127 卡片组装/r129 py 姊妹面已收，mp 行程组装头面本轮补齐）。四子面：
// mode 三值归一（train/bus 保留，ferry 等未知/缺键退 flight 弧）+ date 倒序
// （同日稳定序保持原相对次序）+ no/trip 回退（""/null，ferry 无 no/trip 踩中）
// + modeLabel 三值透传。动机——行任一漂移编译期无感且 r76 rebuild 零 diff 静默
// 绿（r125 同形盲区）：当前 journeys.json 段全为 flight/train/bus 三值且 date
// 互异（grep 实证），四子面任一漂移后产物逐字节不变——r76 咬不到，唯未来篇目
// 新增 ferry/夜行段或同日段踩中即炸（mode 漂→夜行巴士误走航班弧色线；倒序漂→
// 行程列表最新段沉底；no 缺→班次号 toast 空）。gate 内 buildJourneys 行为零断
// 言引用 grep 实证（唯 r54 S4 元素键消费对账——面在消费层、不在构建序列化行为
// 层）——唯本断言咬。机制：S3 mp build journeys norm（build.js 第四个行为级断
// 言）：复用 r125 的 mpBuildSrc，声明区头锚 const MODE_LABEL（modeLabel 透传值
// 在面内）到 buildJourneys 收口 indexOf("\n}")+slice 整区域切片（r128 定式），
// 体特征 includes("  return { journeys, modeLabel: MODE_LABEL };") 结构先证，
// 头改装形参注入 fs/path/ROOT（raw=JSON.parse(fs.readFileSync(path.join(ROOT,
// "journeys.json"))) 三依赖一体，mockFs 返回冻结样张、mockPath.join 透传），eval
// IIFE 双重调用（r128 同形：IIFE 返回内层函数，再参调——探针期实锤 fn(args) 少
// 一层参调 stringify undefined 假红），四行冻结样张踩满四子面（ferry 退 flight/
// 缺 mode 退 flight/train+bus 保留/同日 01-02 train 原序在前 flight 在后），got
// = JSON.stringify({journeys, modeLabel}) 全串比对，任一漂移报文带 got 直指，
// 提取失败/eval 异常 try/catch 转 bjBad 直指（r125 bfmBad/r127 btBad/r128
// pbBad/r129 btpBad 同词根族：b=build.js、j=journeys 面）。锚纪律
// （[[anchor-count-extraction-only]]）：头锚+收口+体特征三元组，体内行不设字
// 面锚——行为由冻结样张咬。
const bjH = "const MODE_LABEL = ";
let bjBad = "";
try {
  if (mpBuildSrc.split(bjH).length - 1 !== 1) throw new Error("buildJourneys 声明区头不唯一");
  const bjI = mpBuildSrc.indexOf(bjH);
  const bjJ = mpBuildSrc.indexOf("\n}", bjI);
  if (bjJ < 0) throw new Error("buildJourneys 收口不匹配");
  const bjBody = mpBuildSrc.slice(bjI, bjJ + 2);
  if (!bjBody.includes("  return { journeys, modeLabel: MODE_LABEL };")) throw new Error("buildJourneys 体特征漂移");
  const bjHead = "function buildJourneys() {";
  if (mpBuildSrc.split(bjHead).length - 1 !== 1) throw new Error("buildJourneys 头不唯一");
  const bjFn = eval("(function () { " + bjBody.replace(bjHead, "function buildJourneys(fs, path, ROOT) {") + " return buildJourneys; })");
  const bjIN = {
    journeys: [
      { mode: "train", date: "2026-01-02", from: "A", to: "B", no: "G1", trip: 2 },
      { mode: "ferry", date: "2026-01-03", from: "C", to: "D" },
      { mode: "bus", date: "2026-01-01", from: "E", to: "F", no: "夜行", trip: null },
      { date: "2026-01-02", from: "G", to: "H" }
    ]
  };
  const bjGot = JSON.stringify(bjFn()({ readFileSync: () => JSON.stringify(bjIN) }, { join: (...a) => a.join("/") }, "R"));
  if (bjGot !== JSON.stringify({
    journeys: [
      { mode: "flight", date: "2026-01-03", from: "C", to: "D", no: "", trip: null },
      { mode: "train", date: "2026-01-02", from: "A", to: "B", no: "G1", trip: 2 },
      { mode: "flight", date: "2026-01-02", from: "G", to: "H", no: "", trip: null },
      { mode: "bus", date: "2026-01-01", from: "E", to: "F", no: "夜行", trip: null }
    ],
    modeLabel: { flight: "航班", train: "车次", bus: "巴士" }
  })) throw new Error("行程归一漂移: got " + bjGot);
} catch (e) { bjBad = e.message; }
ok("S3 mp build journeys norm", bjBad === "", bjBad);
// r131: mp build.js buildVisited 城市停留天数簇行为级对账（visited 序列化组装头
// 面——visited-cities.json+tracks_all.json → data/articles.js 唯一出口，cairn
// 「sized by the days you were there」产品核心视觉的数据源，r130 行程组装头面
// 姊妹面本轮补齐）。六子面：country/trip/label 三键回退（缺→""/null）+ 有值透
// 传（C/below 原样）+ 40km 就近落城记天（bestD<=LIMIT_M 且每点只记最近一城）+
// Set 按日期去重（同天多点只记一次，d1 双点仍 1 天）+ days 下限 max(1,·)（无点
// 城 0→1）+ 双 throw 面（城市缺坐标/缺 tracks 文件，数据管道前置要求）。动机—
// —行任一漂移编译期无感且 r76 rebuild 零 diff 静默绿（r125 同形盲区）：当前
// visited-cities.json 全城键全在且 tracks 全天多点（grep 实证），回退/下限子面
// 漂移后产物逐字节不变——r76 咬不到，唯未来篇目新增缺键城/无轨迹城踩中即炸
// （days 下限漂→新城市光晕 0 尺寸隐形；label 回退漂→重叠城对 callout 错位复
// 发）。gate 内 buildVisited 行为零断言引用 grep 实证（唯 583/620 注释提及
// 40km 半径用于别面）——唯本断言咬。机制：S3 mp build visited days norm
// （build.js 第五个行为级断言）：复用 r125 的 mpBuildSrc，头锚 function
// buildVisited() { 唯一性先证到收口 indexOf("\n}")+slice 整区域切片（r130 定
// 式），体特征 includes("  return cities;") 结构先证，头改装形参注入 fs/path/
// ROOT/distM 四依赖（distM 是 buildTracks 区模块级函数、不在切片内——mock 按
// 纬度差分派 1km/99km 两档距离，40km 记天/不记分界由样张踩），eval IIFE 双重
// 调用（r130 同形），三调用装互斥分支：主调用 mockFs 按 path 串分流双 JSON
// （visited-cities/tracks_all）踩正常四子面（甲 d1+d2 双日落城 2 天/乙全键透
// 传 1 天/丙无点回退+下限 1 天），throw 调用一 mock 缺 lat 咬「城市缺坐标: 名」、
// throw 调用二 existsSync false 咬「缺失：先跑 pull_trackpoints_all.py」，got
// = JSON.stringify(cities) 全串比对+两 throw message includes 比对，任一漂移报
// 文带 got/message 直指，提取失败/eval 异常 try/catch 转 bvBad 直指（r125
// bfmBad/r127 btBad/r128 pbBad/r129 btpBad/r130 bjBad 同词根族：b=build.js、
// v=visited 面）。锚纪律（[[anchor-count-extraction-only]]）：头锚+收口+体特征
// 三元组，体内行不设字面锚——行为由冻结样张咬。
const bvH = "function buildVisited() {";
let bvBad = "";
try {
  if (mpBuildSrc.split(bvH).length - 1 !== 1) throw new Error("buildVisited 头不唯一");
  const bvI = mpBuildSrc.indexOf(bvH);
  const bvJ = mpBuildSrc.indexOf("\n}", bvI);
  if (bvJ < 0) throw new Error("buildVisited 收口不匹配");
  const bvBody = mpBuildSrc.slice(bvI, bvJ + 2);
  if (!bvBody.includes("  return cities;")) throw new Error("buildVisited 体特征漂移");
  const bvFn = eval("(function () { " + bvBody.replace(bvH, "function buildVisited(fs, path, ROOT, distM) {") + " return buildVisited; })");
  const bvCity = [
    { name: "甲", lat: 10, lng: 100 },
    { name: "乙", country: "C", trip: 3, lat: 20, lng: 100, label: "below" },
    { name: "丙", lat: 30, lng: 100 },
  ];
  const bvTrk = { days: [
    { date: "d1", points: [[10.0001, 100], [10.0002, 100.0001]] },
    { date: "d2", points: [[10.0004, 100.0003], [10.0005, 100.0004]] },
  ] };
  const bvDist = (p, a) => (Math.abs(p[0] - a[0]) < 0.001 ? 1000 : 99000);
  const bvMk = (cities, tracks, exists) => {
    const mfs = { readFileSync: (p) => (String(p).includes("visited-cities") ? JSON.stringify({ cities }) : JSON.stringify(tracks)), existsSync: () => exists };
    return bvFn()(mfs, { join: (...a) => a.join("/") }, "R", bvDist);
  };
  const bvGot = JSON.stringify(bvMk(bvCity, bvTrk, true));
  if (bvGot !== JSON.stringify([
    { name: "甲", country: "", trip: null, lat: 10, lng: 100, label: null, days: 2 },
    { name: "乙", country: "C", trip: 3, lat: 20, lng: 100, label: "below", days: 1 },
    { name: "丙", country: "", trip: null, lat: 30, lng: 100, label: null, days: 1 },
  ])) throw new Error("visited 组装漂移: got " + bvGot);
  let bvT1 = "";
  try { bvMk([{ name: "缺", lng: 5 }], bvTrk, true); bvT1 = "NO-THROW"; } catch (e) { bvT1 = e.message; }
  if (!bvT1.includes("城市缺坐标: 缺")) throw new Error("缺坐标 throw 漂移: " + bvT1);
  let bvT2 = "";
  try { bvMk(bvCity, bvTrk, false); bvT2 = "NO-THROW"; } catch (e) { bvT2 = e.message; }
  if (!bvT2.includes("缺失：先跑 pull_trackpoints_all.py")) throw new Error("缺文件 throw 漂移: " + bvT2);
} catch (e) { bvBad = e.message; }
ok("S3 mp build visited days norm", bvBad === "", bvBad);
// r132: mp build.js buildTracks 轨迹组装簇行为级对账（轨迹序列化组装头面——
// tracks_all.json → data/articles.js 唯一出口，地图首页 polyline 的数据源，
// r131 visited 组装头面姊妹面本轮补齐）。六子面：days filter 双条件（非数组
// points 日丢/单点日丢/缺 days 键退空）+ GCJ 转换+toFixed(4)（wgs2gcj 偏移进
// 数字四舍五入）+ merge 邻日 ≤MERGE_M 拼接进 prev（concat 保留 prev.date）/> 分
// 新段 + splitByJump 切段 per-track 循环 + dpSimplify(seg, SMOOTH_EPS) eps 透
// 传 + 缺文件 throw 姊妹面（r131 E 咬的是 buildVisited 那份，buildTracks 自身
// 这份唯本断言咬）。动机——任一漂移编译期无感且 r76 rebuild 零 diff 静默绿
// （r125 同形盲区）：当前 tracks_all.json 全天数组且相邻日跨城（grep 实证
// merge 拼接面真实数据不踩），漂移后产物逐字节不变——r76 咬不到，唯未来篇目
// 新增相邻日同城/单点日/常量改值踩中即炸（filter 弱化→单点段炸 polyline；
// toFixed 降精→GCJ 偏移尾巴污染路径）。gate 内 buildTracks 行为零断言引用
// grep 实证——唯本断言咬。机制：S3 mp build tracks assembly（build.js 第六个
// 行为级断言）：复用 r125 的 mpBuildSrc，头锚 function buildTracks() { 唯一
// 性先证到收口 indexOf("\n}")+slice 整区域切片（r130/r131 定式），体特征
// includes("  return { tracks };") 结构先证，头改装形参注入 fs/path/ROOT/
// wgs2gcj/distM/splitByJump/dpSimplify 七依赖（wgs2gcj 是外部模块引用、
// distM/splitByJump/dpSimplify 是 buildTracks 区模块级函数、均不在切片内）；
// MERGE_M/SMOOTH_EPS 模块级常量不在切片——用唯一性先证的 const 行字面提取进
// eval 前置 var（常量改值透传进样张，冻结期望即咬），dpSimplify mock 内
// eps!==600 硬 throw 双保险。eval IIFE 双重调用（r130 同形），四调用装互斥分
// 支：主调用 mockFs 按 path 串分流双 JSON 踞正常四子面（甲 d1+d3 跨城 900 分
// 新段+双切段 4 entry/乙 d2 单点日 filter 丢/偏移 0.0006 咬 GCJ 调用+toFixed
// (4)），拼接调用 d3.first 纬度贴 prev.last 踞 distM mock 500 分档 ≤MERGE_M
// concat 进 prev（date 保留 d1），缺 days 键调用 {} 踞空 tracks，throw 调用
// existsSync false 踞「缺失：先跑 pull_trackpoints_all.py」，got 全串比对+
// message includes 比对，任一漂移报文带 got/message 直指，提取失败/eval 异常
// try/catch 转 trBad 直指（r125 bfmBad/r127 trBad/r128 pbBad/r129 btpBad/
// r130 bjBad/r131 bvBad 同词根族：b=build.js、t=tracks 面）。锚纪律
// （[[anchor-count-extraction-only]]）：头锚+收口+体特征三元组+常量提取行，
// 体内行不设字面锚——行为由冻结样张咬。
const trH = "function buildTracks() {";
let trBad = "";
try {
  if (mpBuildSrc.split(trH).length - 1 !== 1) throw new Error("buildTracks 头不唯一");
  const trI = mpBuildSrc.indexOf(trH);
  const trJ = mpBuildSrc.indexOf("\n}", trI);
  if (trJ < 0) throw new Error("buildTracks 收口不匹配");
  const trBody = mpBuildSrc.slice(trI, trJ + 2);
  if (!trBody.includes("  return { tracks };")) throw new Error("buildTracks 体特征漂移");
  const trMM = (mpBuildSrc.match(/const MERGE_M = (\d+);/) || [])[1];
  const trSE = (mpBuildSrc.match(/const SMOOTH_EPS = (\d+);/) || [])[1];
  if (!trMM || !trSE) throw new Error("MERGE_M/SMOOTH_EPS 提取失败");
  const trFn = eval("(function () { var MERGE_M = " + trMM + ", SMOOTH_EPS = " + trSE + "; " + trBody.replace(trH, "function buildTracks(fs, path, ROOT, wgs2gcj, distM, splitByJump, dpSimplify) {") + " return buildTracks; })");
  const trG = (a, b) => [a + 0.0006, b + 0.0006];
  const trD = (a, b) => (Math.abs(a[0] - b[0]) < 0.1 ? 500 : 900);
  const trS = (pts) => [[pts[0]], [pts[pts.length - 1]]];
  const trP = (pts, eps) => { if (eps !== 600) throw new Error("eps-drift:" + eps); return [pts[0]]; };
  const trMk = (doc, exists) => {
    const mfs = { readFileSync: () => JSON.stringify(doc), existsSync: () => exists };
    return JSON.stringify(trFn()(mfs, { join: (...a) => a.join("/") }, "R", trG, trD, trS, trP));
  };
  const trGot1 = trMk({ days: [
    { date: "d1", points: [[10.1, 100.1], [10.2, 100.2]] },
    { date: "d2", points: [[10.9, 100.9]] },
    { date: "d3", points: [[20.1, 120.1], [20.2, 120.2]] },
  ] }, true);
  if (trGot1 !== JSON.stringify({ tracks: [
    { date: "d1", points: [[10.1006, 100.1006]] },
    { date: "d1", points: [[10.2006, 100.2006]] },
    { date: "d3", points: [[20.1006, 120.1006]] },
    { date: "d3", points: [[20.2006, 120.2006]] },
  ] })) throw new Error("tracks 组装漂移: got " + trGot1);
  const trGot2 = trMk({ days: [
    { date: "d1", points: [[10.1, 100.1], [10.2, 100.2]] },
    { date: "d3", points: [[10.2006, 120.1], [20.2, 120.2]] },
  ] }, true);
  if (trGot2 !== JSON.stringify({ tracks: [
    { date: "d1", points: [[10.1006, 100.1006]] },
    { date: "d1", points: [[20.2006, 120.2006]] },
  ] })) throw new Error("merge 拼接漂移: got " + trGot2);
  if (trMk({}, true) !== JSON.stringify({ tracks: [] })) throw new Error("缺 days 键退空漂移");
  let trT = "";
  try { trMk({ days: [] }, false); trT = "NO-THROW"; } catch (e) { trT = e.message; }
  if (!trT.includes("缺失：先跑 pull_trackpoints_all.py")) throw new Error("缺文件 throw 漂移: " + trT);
} catch (e) { trBad = e.message; }
ok("S3 mp build tracks assembly", trBad === "", trBad);
// r133: mp build.js dpSimplify 迭代 Douglas-Peucker 几何核心簇行为级对账（轨迹
// 抽稀唯一出口——buildTracks 唯一调用方，r132 只以 eps 透传 mock 咬组装面，
// 真实函数体此前零行为断言（grep 实证 gate 内仅 r132 注入形参引用）。五子面：
// 端点强制保留（keep[0]/keep[末] 恒真——DP 不删端点）+ len2===0 零弦退化走
// distM（首尾同点闭合环，否则中间点静默丢）+ 投影 t 截断到段内（Math.max(0,·)
// ——样张 p 恰在弦反向延长线镜像位：截断语义 d≈1569m>eps 保留/不截断 d=0 丢
// 弃，唯本断言可辨）+ 最大偏离点 keep[idx] 标记+双侧递归（不标则拐点静默丢）
// + maxD>eps 阈值比较。动机——任一漂移编译期无感，r76 rebuild 伴生红只咬真实
// 数据踩中面（当前实数据走哪些分支不可证），冻结样张才逐分支锁死：镜像点样张
// 锁截断语义、闭合环样张锁零弦退化、拐点样张锁 keep+阈值双面、两点样张锁端
// 点保留。机制：S3 mp build dpSimplify geometry（build.js 第七个行为级断言）：
// 复用 r125 的 mpBuildSrc，头锚 function dpSimplify(points, eps) { 唯一性先证
// 到收口 indexOf("\n}")+slice 整区域切片（r130/r131/r132 定式），体特征
// includes("  return points.filter((_, i) => keep[i]);") 结构先证，同法切片真
// 实 distM（dpmH 头锚唯一性先证）注入 eval IIFE——dpSimplify 依赖 distM（模
// 块级函数不在切片），真 distM 保度平面换算保真。SMOOTH_EPS 常量面由 r132
// eps!==600 throw 双保险咬（buildTracks 透传路径），本断言样张显式传 600 锁
// 阈值语义。eval IIFE 取 fn、四冻结样张独立调用：镜像点三点全保/闭合环三点
// 全保/拐点样张 [a,r,b]/两点样张全保，got 全串比对，任一漂移报文带 got 直指，
// 提取失败/eval 异常 try/catch 转 dpBad 直指（r125 bfmBad/r127 trBad/r128
// pbBad/r129 btpBad/r130 bjBad/r131 bvBad/r132 trBad 同词根族：b=build.js、
// dp=dpSimplify 面）。锚纪律（[[anchor-count-extraction-only]]）：头锚+收口+
// 体特征三元组+distM 头锚，体内行不设字面锚——行为由冻结样张咬。
const dpH = "function dpSimplify(points, eps) {";
let dpBad = "";
try {
  if (mpBuildSrc.split(dpH).length - 1 !== 1) throw new Error("dpSimplify 头不唯一");
  const dpI = mpBuildSrc.indexOf(dpH);
  const dpJ = mpBuildSrc.indexOf("\n}", dpI);
  if (dpJ < 0) throw new Error("dpSimplify 收口不匹配");
  const dpBody = mpBuildSrc.slice(dpI, dpJ + 2);
  if (!dpBody.includes("  return points.filter((_, i) => keep[i]);")) throw new Error("dpSimplify 体特征漂移");
  const dpmH = "function distM(a, b) {";
  if (mpBuildSrc.split(dpmH).length - 1 !== 1) throw new Error("distM 头不唯一");
  const dpmI = mpBuildSrc.indexOf(dpmH);
  const dpmJ = mpBuildSrc.indexOf("\n}", dpmI);
  if (dpmJ < 0) throw new Error("distM 收口不匹配");
  const dpFn = eval("(function () { " + mpBuildSrc.slice(dpmI, dpmJ + 2) + " " + dpBody + " return dpSimplify; })")();
  const dpGot1 = JSON.stringify(dpFn([[0, 0], [-0.01, -0.01], [0.01, 0.01]], 600));
  if (dpGot1 !== JSON.stringify([[0, 0], [-0.01, -0.01], [0.01, 0.01]])) throw new Error("投影截断漂移: got " + dpGot1);
  const dpGot2 = JSON.stringify(dpFn([[5, 5], [5.1, 5], [5, 5]], 600));
  if (dpGot2 !== JSON.stringify([[5, 5], [5.1, 5], [5, 5]])) throw new Error("零弦退化漂移: got " + dpGot2);
  const dpGot3 = JSON.stringify(dpFn([[0, 0], [0.0005, 0.0005], [0.005, 0.014], [0.01, 0.01]], 600));
  if (dpGot3 !== JSON.stringify([[0, 0], [0.005, 0.014], [0.01, 0.01]])) throw new Error("eps 阈值/keep 面漂移: got " + dpGot3);
  const dpGot4 = JSON.stringify(dpFn([[0, 0], [0.01, 0.01]], 600));
  if (dpGot4 !== JSON.stringify([[0, 0], [0.01, 0.01]])) throw new Error("端点保留漂移: got " + dpGot4);
} catch (e) { dpBad = e.message; }
ok("S3 mp build dpSimplify geometry", dpBad === "", dpBad);
// r134: mp build.js distM 度平面距离核心簇行为级对账（四个阈值公共底座——
// visited 40km 就近落城 r131 / merge 700m r132 / splitByJump 50km r132 /
// dpSimplify eps 600m r133 全部经 distM 计距，一步漂移四阈值静默同漂；r133
// 仅以真 distM 注入保 dpSimplify 换算保真，其自身函数体此前零行为断言）。
// 五子面：kx=111320×cos(平均纬度) 度→米换算随纬度余弦缩放（赤道 111320 /
// 纬 60° 缩半 55660——常数化即漂）+平均纬度 (a[0]+b[0])/2（单端 a[0] 在跨纬
// 样张漂约 500m）+dx=Δlng×kx 经向分量（除以 kx 即漂）+dy=Δlat×110540 纬向
// 固定系数（经线距离各纬度恒定，不随 cos 缩放——翻倍即漂）+sqrt 欧氏合成
// （对角样张 156877，去 dx/dy 任一分量即漂）。冻结七样张全走数值容差比对
// （0.5m 上限吃 FP 噪声 ~2e-3m 量级），真值先行 node 实算冻结；零位移样张
// 恒 0，对称性样张 distM(a,b)===distM(b,a)（加法交换+平方偶函数，midlat
// 单端化即破）。机制同 r133 定式：头锚 function distM(a, b) { 唯一性先证到
// 收口 indexOf("\n}")+slice 整区域切片（r130/r131/r132/r133 定式），体特征
//   return Math.sqrt(dx * dx + dy * dy);
// 三元组咬合成语义，体内行不设字面锚——行为由冻结样张咬。distM 零外部依赖，
// eval IIFE 直接 return distM（r130 同形），单调用装样张序列逐张比对；
// bdmNear 以 Number.isFinite 前置守 NaN 静默通过。bdmBad/r125 bfmBad/r127
// trBad/r128 pbBad/r129 btpBad/r130 bjBad/r131 bvBad/r132 trBad/r133 dpBad
// 同词根族：b=build.js、dm=distM 面。
const bdmH = "function distM(a, b) {";
let bdmBad = "";
try {
  if (mpBuildSrc.split(bdmH).length - 1 !== 1) throw new Error("distM 头不唯一");
  const bdmI = mpBuildSrc.indexOf(bdmH);
  const bdmJ = mpBuildSrc.indexOf("\n}", bdmI);
  if (bdmJ < 0) throw new Error("distM 收口不匹配");
  const bdmBody = mpBuildSrc.slice(bdmI, bdmJ + 2);
  if (!bdmBody.includes("  return Math.sqrt(dx * dx + dy * dy);")) throw new Error("distM 体特征漂移");
  const bdmFn = eval("(function () { " + bdmBody + " return distM; })")();
  const bdmNear = (got, want, tag) => {
    if (!Number.isFinite(got) || Math.abs(got - want) > 0.5) throw new Error(tag + ": got " + got);
  };
  bdmNear(bdmFn([0, 0], [0, 1]), 111320, "赤道经向 1°");
  bdmNear(bdmFn([60, 0], [60, 1]), 55660.000000000015, "纬 60° 经向缩半");
  bdmNear(bdmFn([0, 0], [1, 0]), 110540, "纬向 1° 固定系数");
  bdmNear(bdmFn([40, 0], [50, 1]), 1108199.0936650326, "平均纬度缩放");
  bdmNear(bdmFn([0, 0], [1, 1]), 156876.6722886003, "对角合成");
  bdmNear(bdmFn([31.23, 121.47], [31.23, 121.47]), 0, "零位移");
  bdmNear(bdmFn([40, 0], [60, 1]), bdmFn([60, 1], [40, 0]), "对称性");
} catch (e) { bdmBad = e.message; }
ok("S3 mp build distM planar distance", bdmBad === "", bdmBad);
// r135: mp build.js splitByJump 跳变分段簇行为级对账（真实函数体——r132
// buildTracks 注入仅以 trS mock 透传咬组装面，gate 内真实体此前零行为断言
// grep 实证；城际断档 50km 处切段是「轨迹纹理层只画城内走廊、城际由航线弧/
// 车次线事件层表达」产品语义的唯一执行点，一步漂移画出横跨地图的假直线）。
// 五子面：阈值方向 > JUMP_M 严格大于（方向反转全切即漂）+切点 segs.push([])
// 另起段（删 push 不切段）+首点豁免 i>0（首点无前点，放宽到 i>1 连 idx1
// 跳变也不切）+JUMP_M=50000 常量（常数化即漂）+filter 丢单点段（断档前孤立
// 端点无 polyline 意义，丢段语义 >=2 就在体特征锚内，r133 同构不设独立探针）。
// JUMP_M 常量 match 提取注入（r132 MERGE_M 同法），真 distM 同法切片注入保
// 计距保真，七冻结样张逐分支锁死（S1 无跳变直段全保/S2 跳变切段两段/S3 尾
// 孤立点丢/S4 单点输入 []/S5 空输入 []/S6 首点即跳变首段丢——同咬 i>0 边界
// 与 filter 丢段/S7 5km~50km 带内不切——0.02 度 2210.8m 与 0.08 度 8843.2m
// 均远小于 50000，D 探针常数化 5000 后 8843 翻红）。机制同 r133/r134 定式：
// 头锚 function splitByJump(points) { 唯一性先证到收口 indexOf("\n}")+slice
// 整区域切片（r130/r131/r132/r133/r134 定式），体特征
//   return segs.filter((s) => s.length >= 2);
// 三元组咬丢弃语义，体内行不设字面锚——行为由冻结样张咬。样张比对走
// JSON.stringify 全等（输出恒为输入点引用原样 push，无浮点合成新坐标，无须
// 容差）。sbjBad/r125 bfmBad/r127 trBad/r128 pbBad/r129 btpBad/r130 bjBad/
// r131 bvBad/r132 trBad/r133 dpBad/r134 bdmBad 同词根族：b=build.js、
// sbj=splitByJump 面。
const sbjH = "function splitByJump(points) {";
let sbjBad = "";
try {
  if (mpBuildSrc.split(sbjH).length - 1 !== 1) throw new Error("splitByJump 头不唯一");
  const sbjI = mpBuildSrc.indexOf(sbjH);
  const sbjJ = mpBuildSrc.indexOf("\n}", sbjI);
  if (sbjJ < 0) throw new Error("splitByJump 收口不匹配");
  const sbjBody = mpBuildSrc.slice(sbjI, sbjJ + 2);
  if (!sbjBody.includes("  return segs.filter((s) => s.length >= 2);")) throw new Error("splitByJump 体特征漂移");
  const sbjJM = mpBuildSrc.match(/const JUMP_M = (\d+);/);
  if (!sbjJM) throw new Error("JUMP_M 常量提取不匹配");
  const sbjmH = "function distM(a, b) {";
  const sbjmI = mpBuildSrc.indexOf(sbjmH);
  const sbjmJ = mpBuildSrc.indexOf("\n}", sbjmI);
  const sbjFn = eval("(function () { " + mpBuildSrc.slice(sbjmI, sbjmJ + 2) + " const JUMP_M = " + sbjJM[1] + "; " + sbjBody + " return splitByJump; })")();
  const sbjEq = (got, want, tag) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(tag + ": got " + JSON.stringify(got));
  };
  sbjEq(sbjFn([[0, 0], [0.001, 0.001], [0.002, 0.002]]), [[[0, 0], [0.001, 0.001], [0.002, 0.002]]], "无跳变直段全保");
  sbjEq(sbjFn([[0, 0], [0.001, 0.001], [1, 1], [1.001, 1.001]]), [[[0, 0], [0.001, 0.001]], [[1, 1], [1.001, 1.001]]], "跳变切段");
  sbjEq(sbjFn([[0, 0], [0.001, 0.001], [1, 1]]), [[[0, 0], [0.001, 0.001]]], "尾孤立点丢弃");
  sbjEq(sbjFn([[0, 0]]), [], "单点输入");
  sbjEq(sbjFn([]), [], "空输入");
  sbjEq(sbjFn([[0, 0], [1, 1], [1.001, 1.001]]), [[[1, 1], [1.001, 1.001]]], "首点即跳变首段丢");
  sbjEq(sbjFn([[0, 0], [0.02, 0], [0.1, 0]]), [[[0, 0], [0.02, 0], [0.1, 0]]], "带内不切");
} catch (e) { sbjBad = e.message; }
ok("S3 mp build splitByJump jump segmentation", sbjBad === "", sbjBad);
// r136: mp build.js main 主装配簇行为级对账（config → data/articles.js 序列化
// 出口的函数体本体——r127 卡片/r130 journeys/r131 visited/r132 buildTracks 各咬
// 单簇，main 聚合头面与 abs 姊妹面此前零行为断言 grep 实证）。六子面：字段白
// 名单（config 多余字段 extra 不透传，got/want 全串比对多键即红）+spots||[] 与
// excerpt||"" 双回退+cover abs 三态（相对加 SITE_BASE/前导斜杠去除/http 直通）
// +articles[t.id] 键=id 映射（整数键 JSON 枚举恒升序，for 插入序咬不住如实不
// 设）+writeData("articles.js") 聚合出口单文件+六键聚合 trips/articles/visited/
// journeys/modeLabel/tracks（...buildJourneys() spread 展开面）+mkdir
// recursive:true。abs 同块咬：头锚 const abs = (p) => + 体特征 SITE_BASE +
// p.replace 斜杠去除三元组，箭头改 function 声明改装注入（r127 形参遮蔽同法，
// 九依赖零自由变量），SITE_BASE 走全值字面锚（漂移即锚红）。冻结样张三卡踩满
// 白名单+双回退+abs 三态，writeData mock 捕获 JSON.stringify 全串比对（实算
// 锁死）。mMainBad 与 r125 bfmBad/r127 btBad/r128 pbBad/r129 btpBad/r130
// bjBad/r131 bvBad/r132 trBad/r133 dpBad/r134 bdmBad/r135 sbjBad 同词根族。
try {
  const mpSrcM = fs.readFileSync("miniprogram/build.js", "utf8");
  const mMH = mpSrcM.indexOf("function main() {");
  const mMJ = mpSrcM.indexOf("\n}", mMH);
  const mAH = mpSrcM.indexOf("const abs = (p) =>");
  const mAJ = mpSrcM.indexOf("\n", mAH);
  if (mMH < 0 || mMJ < 0 || mMJ < mMH || mAH < 0 || mAJ < 0) throw new Error("mp build main/abs 提取锚缺失");
  const mSite = 'const SITE_BASE = "https://tokeiyo929.github.io/travel-articles/";';
  if (mpSrcM.split(mSite).length - 1 !== 1) throw new Error("SITE_BASE 锚计数漂移");
  const mAbsFn = mpSrcM.slice(mAH, mAJ).replace(
    'const abs = (p) => (p.startsWith("http") ? p : SITE_BASE + p.replace(/^\\//, ""));',
    'function abs(p) { return p.startsWith("http") ? p : SITE_BASE + p.replace(/^\\//, ""); }'
  );
  const mMain = eval("(function () { " + mSite + " " + mAbsFn + " " +
    mpSrcM.slice(mMH, mMJ + 2).replace("function main() {", "function main(fs, OUT_DIR, path, ROOT, buildTrip, buildVisited, writeData, buildJourneys, buildTracks) {") +
    " return main; })")();
  const mCfg = JSON.stringify({
    trips: [
      { id: 2, title: "T2", date: "D2", location: "L2", cover: "c2.jpg", spots: ["x", "y"], excerpt: "E2", extra: "IGNORED" },
      { id: 1, title: "T1", date: "D1", location: "L1", cover: "https://cdn/x.jpg", excerpt: "" },
      { id: 3, title: "T3", date: "D3", location: "L3", cover: "/lead.jpg", spots: ["z"] }
    ],
    visited: ["V"], journeys: "J", modeLabel: "M", tracks: "K"
  });
  const capM = {};
  mMain(
    { mkdirSync: (d, o) => { capM.mkdir = [d, o]; }, readFileSync: () => mCfg },
    "OUT",
    { join: (...a) => a.join("/") },
    "ROOT",
    (num) => ({ id: num, body: "B" + num }),
    () => ["V"],
    (name, value) => { capM.write = [name, value]; },
    () => ({ journeys: "J", modeLabel: "M" }),
    () => ({ tracks: "K" })
  );
  const mWant = JSON.stringify({
    trips: [
      { id: 2, title: "T2", date: "D2", location: "L2", cover: "https://tokeiyo929.github.io/travel-articles/c2.jpg", spots: ["x", "y"], excerpt: "E2" },
      { id: 1, title: "T1", date: "D1", location: "L1", cover: "https://cdn/x.jpg", spots: [], excerpt: "" },
      { id: 3, title: "T3", date: "D3", location: "L3", cover: "https://tokeiyo929.github.io/travel-articles/lead.jpg", spots: ["z"], excerpt: "" }
    ],
    articles: { 1: { id: 1, body: "B1" }, 2: { id: 2, body: "B2" }, 3: { id: 3, body: "B3" } },
    visited: ["V"], journeys: "J", modeLabel: "M", tracks: "K"
  });
  let mMainBad = "";
  if (capM.write[0] !== "articles.js") mMainBad += "[writeData 文件名漂移 got " + capM.write[0] + "]";
  if (capM.mkdir[0] !== "OUT" || JSON.stringify(capM.mkdir[1]) !== '{"recursive":true}') mMainBad += "[mkdir recursive 漂移]";
  if (JSON.stringify(capM.write[1]) !== mWant) mMainBad += "[聚合出口漂移 got " + JSON.stringify(capM.write[1]) + "]";
  ok("S3 mp build main aggregation head", mMainBad === "", mMainBad);
// r137: mp build.js writeData 序列化落盘簇行为级对账（生成文件唯一出口的函数
// 体本体——r136 只咬 main 里 writeData 调用面（文件名参数），真实体此前零行为
// 断言 grep 实证；模板块三段拼接是 data/articles.js 等 CommonJS 合法性的唯一
// 执行点，头注释/前缀/尾分号任一漂移生成文件即不可 require）。四子面：模板块
// 三段精确拼接（头注释 // 由 build.js 生成，勿手改 + module.exports = 前缀 +
// 尾 ;\n 换行，got/want 全串比对任一段漂移即红）+JSON.stringify 紧凑序列化面
// （无缩进——注释点名 tracks 全量 2.5 万点 pretty-print 包体直接翻倍
// 1.67MB→0.85MB 的产品语义）+path.join(OUT_DIR, name) 落盘路径拼接面+
// fs.writeFileSync(file, content) 双参面。注入形 r136 同法：头锚 function
// writeData + 收口 \n} + 体特征锚 fs.writeFileSync(file, 三元组提取，形参遮
// 蔽（name/value/path/OUT_DIR/fs/console 六依赖零自由变量）；体特征锚刻意选
// writeFileSync 行——EQ 探针落点 ${JSON.stringify(value)} 在模板块行内，整串
// 模板锚会被 EQ 变异打碎成假红（r133 锚行教训镜像面已内化）。冻结样张
// {id:2,spots:["x"]} 实算锁死 content 全串（紧凑无空格+头注释+尾 ;\n）。
// wDataBad 与 r125 bfmBad/r127 btBad/r128 pbBad/r129 btpBad/r130 bjBad/r131
// bvBad/r132 trBad/r133 dpBad/r134 bdmBad/r135 sbjBad/r136 mMainBad 同词根族。
try {
  const mpSrcW = fs.readFileSync("miniprogram/build.js", "utf8");
  const wH = mpSrcW.indexOf("function writeData(name, value) {");
  const wJ = mpSrcW.indexOf("\n}", wH);
  if (wH < 0 || wJ < 0 || wJ < wH) throw new Error("mp build writeData 提取锚缺失");
  if (mpSrcW.split("fs.writeFileSync(file,").length - 1 !== 1) throw new Error("writeData 体特征锚计数漂移");
  const wData = eval("(function () { " + mpSrcW.slice(wH, wJ + 2).replace("function writeData(name, value) {", "function writeData(name, value, path, OUT_DIR, fs, console) {") + " return writeData; })")();
  const capW = {};
  wData("articles.js", { id: 2, spots: ["x"] },
    { join: (a, b) => a + "/" + b }, "OUT",
    { writeFileSync: (f, c) => { capW.f = f; capW.c = c; } },
    { log: () => {} });
  const wWant = '// 由 build.js 生成，勿手改\nmodule.exports = {"id":2,"spots":["x"]};\n';
  let wDataBad = "";
  if (capW.f !== "OUT/articles.js") wDataBad += "[落盘路径漂移 got " + capW.f + "]";
  if (capW.c !== wWant) wDataBad += "[序列化落盘漂移 got " + JSON.stringify(capW.c) + "]";
  ok("S3 mp build writeData serialization", wDataBad === "", wDataBad);
// r138: 站页 index.js escapeHtml HTML 转义簇行为级对账（卡片 title/location/
// cover/link/spots 全部 innerHTML 注入前的 XSS 防护唯一执行点——r30 抽取后此
// 前只有内容契约 includes 字面检查，行为级此前零断言 grep 实证；映射值/字符
// 类/空值合并任一漂移即注入逃逸）。五子面：String(s ?? '') 空值合并包装面
// （?? 只吃 null/undefined——escapeHtml(0)='0'，|| 语义则空串，数字 id/计数
// 穿透面）+字符类 /[&<>"']/ 五字符全覆盖+映射五实体值精确（&amp;/&lt;/&gt;/
// &quot;/&#39;——大小写漂移即实体错）+g 全局标志（<<>> 双字符全换，单遍映射
// 天然无 & 二次解码次序问题）+未列字符直通（中文/emoji 原样）。注入形：头锚
// const escapeHtml = s => + 收口 ;\n + 体特征锚映射表串三元组，纯函数零自由
// 变量直接 eval（r137 形参遮蔽在此无依赖可遮）；头锚刻意收窄到 s =>——C/D/EQ
// 探针落点 String(s ?? '') 与 ]/g, 同在定义行内，整行锚会被变异打碎成假红
// （r133/r137 锚行教训已内化）；A 落点 '&lt;' 在体特征锚内，变异以锚计数漂
// 移红同指一突变。八冻结样张实算锁死（script 标签/混合实体/单引号/null/
// undefined/数字 0 穿透/中文 emoji 直通/<<>> 全局双换）。escBad 与 r109
// site trip.js 同词根族（站页面侧）。
try {
  const siteIdxSrc = fs.readFileSync("index.js", "utf8");
  const escH = siteIdxSrc.indexOf("const escapeHtml = s =>");
  const escJ = siteIdxSrc.indexOf(";\n", escH);
  if (escH < 0 || escJ < 0 || escJ < escH) throw new Error("site index escapeHtml 提取锚缺失");
  if (siteIdxSrc.split("{'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]").length - 1 !== 1) throw new Error("escapeHtml 体特征锚计数漂移");
  const escapeHtml = eval("(function () { " + siteIdxSrc.slice(escH, escJ + 1) + " return escapeHtml; })")();
  const escSamples = [
    ["<script>", "&lt;script&gt;"],
    ["A&B\"C", "A&amp;B&quot;C"],
    ["'", "&#39;"],
    [null, ""],
    [undefined, ""],
    [0, "0"],
    ["中文🀄<", "中文🀄&lt;"],
    ["<<>>", "&lt;&lt;&gt;&gt;"]
  ];
  let escBad = "";
  for (const [inp, want] of escSamples) {
    const got = escapeHtml(inp);
    if (got !== want) escBad += "[escapeHtml(" + JSON.stringify(String(inp)).slice(0, 24) + ") 漂移 got " + JSON.stringify(got) + " want " + JSON.stringify(want) + "]";
  }
  ok("S2 site index escapeHtml xss guard", escBad === "", escBad);
// r139: 站页 index.js loadTrips 首页数据管线函数体行为级对账（r116 只咬
// loadTrips(); 自启动调用行，函数体本身此前零行为断言 grep 实证；日期降序
// 是「新手帖在前」产品语义唯一执行点，fetch 缓存/错误态/空态任一漂移即首页
// 假数据或全灭）。六子面：降序排序面（b.localeCompare(a) 新在前，两卡乱序
// 实算顺序反转即红）+fetch 契约面（url='trips-config.json' + cache:'no-store'
// 缓存禁用——列表页不读陈旧配置）+response.ok throw 错误态面（ok:false →
// emptyTip.hidden=false + 文案「手帖列表加载失败：trips-config.json 加载失
// 败」全串 + console.error 恰 1 次）+空列表短路面（emptyTip.hidden=false 且
// trip-list innerHTML 保持 INIT 哨兵不被装配——删 return 则装配空串覆盖）+
// stat-places '·' 前缀去重面（'A·x'/'A·y' 同前缀 size=1，undefined location
// 经 filter(Boolean) 剔除）+卡片装配面（无 cover 卡无 trip-cover + link||'#'
// 回退 + spot <span> 标签 + stat-trips=trips.length）。注入形：头锚 async
// function loadTrips() { + 收口 \n    }（4 空格函数闭合——indexOf 返回子串
// 起点，slice 须 + CLOSE.length，首跑曾只截到 \n 丢闭合括号 SyntaxError 如
// 实记录）+体特征锚 getElementById('stat-trips')（A/B/C/D/EQ 探针均不落此行，
// r133/r137 锚行教训内化）；escapeHtml 定义在 loadTrips 体外 IIFE 同作用域，
// 提取体漏它则 map 回调 ReferenceError 直走 catch——包装体内联 escapeHtml
// 提取段（r138 同源），document/fetch/console 三全局形参遮蔽 mock 注入（el
// 记录器 innerHTML 初值 INIT 哨兵）；顶层 await 驱动 async（r116 前例）。
// 四场景八子面实算锁死（happy 两卡/去重三卡/空列表/ok:false）。
try {
  const siteIdxSrc = fs.readFileSync("index.js", "utf8");
  const ltH = siteIdxSrc.indexOf("async function loadTrips() {");
  const LT_CLOSE = "\n    }";
  const ltJ = siteIdxSrc.indexOf(LT_CLOSE, ltH);
  if (ltH < 0 || ltJ < 0 || ltJ < ltH) throw new Error("site index loadTrips 提取锚缺失");
  if (siteIdxSrc.split("getElementById('stat-trips')").length - 1 !== 1) throw new Error("loadTrips 体特征锚计数漂移");
  const ltEh = siteIdxSrc.indexOf("const escapeHtml = s =>");
  const ltEj = siteIdxSrc.indexOf(";\n", ltEh);
  if (ltEh < 0 || ltEj < 0) throw new Error("site index escapeHtml 内联提取锚缺失");
  const ltLoad = eval("((document, fetch, console) => { " + siteIdxSrc.slice(ltEh, ltEj + 1) + " " + siteIdxSrc.slice(ltH, ltJ + LT_CLOSE.length) + " return loadTrips; })");
  const ltEls = {};
  const ltReset = () => { for (const k of Object.keys(ltEls)) delete ltEls[k]; };
  const ltDoc = { getElementById: id => ltEls[id] || (ltEls[id] = { id, hidden: false, textContent: "", innerHTML: "INIT" }) };
  let ltFetchCalls = [];
  const ltFetch = (okv, data) => async (url, opts) => { ltFetchCalls.push([url, opts]); return { ok: okv, json: async () => data }; };
  const ltConsole = { errors: [], error: (...a) => { ltConsole.errors.push(a); } };
  let ltBad = "";
  // S1+S2+S6: 两卡乱序降序 + fetch 契约 + 装配
  ltReset(); ltConsole.errors = []; ltFetchCalls = [];
  await ltLoad(ltDoc, ltFetch(true, { trips: [
    { title: "T1", date: "2025-01-02", location: "B·西", cover: null, link: null, excerpt: "", spots: ["s1"] },
    { title: "T2", date: "2026-03-01", location: "A·东", cover: "c.jpg", link: "t2.html", excerpt: "", spots: [] }
  ] }), ltConsole)();
  if (ltConsole.errors.length !== 0) ltBad += "[happy path 走 catch: " + JSON.stringify(ltConsole.errors) + "]";
  const ltHtml = ltEls["trip-list"] ? ltEls["trip-list"].innerHTML : "";
  if (!(ltHtml.indexOf("T2") >= 0 && ltHtml.indexOf("T2") < ltHtml.indexOf("T1"))) ltBad += "[S1 日期降序漂移 got " + JSON.stringify(ltHtml.slice(0, 80)) + "]";
  if (ltFetchCalls.length !== 1 || ltFetchCalls[0][0] !== "trips-config.json" || ltFetchCalls[0][1].cache !== "no-store") ltBad += "[S2 fetch 契约漂移 got " + JSON.stringify(ltFetchCalls[0]) + "]";
  if (!ltHtml.includes("trip-cover") || !ltHtml.includes('href="#"') || !ltHtml.includes("<span>s1</span>")) ltBad += "[S6 装配漂移 got " + JSON.stringify(ltHtml.slice(0, 80)) + "]";
  if (ltEls["stat-trips"].textContent !== 2) ltBad += "[stat-trips 漂移 got " + JSON.stringify(ltEls["stat-trips"].textContent) + "]";
  // S5: '·' 前缀去重（undefined location 经 filter(Boolean) 剔除）
  ltReset(); ltConsole.errors = []; ltFetchCalls = [];
  await ltLoad(ltDoc, ltFetch(true, { trips: [
    { title: "a", date: "2025-01-01", location: "A·x" },
    { title: "b", date: "2024-01-01", location: "A·y" },
    { title: "c", date: "2023-01-01", location: undefined }
  ] }), ltConsole)();
  if (ltEls["stat-places"].textContent !== 1) ltBad += "[S5 stat-places '·'前缀去重漂移 got " + JSON.stringify(ltEls["stat-places"].textContent) + "]";
  // S4: 空列表短路（innerHTML 保持 INIT 哨兵不被装配）
  ltReset(); ltConsole.errors = []; ltFetchCalls = [];
  await ltLoad(ltDoc, ltFetch(true, { trips: [] }), ltConsole)();
  if (ltEls["empty-tip"].hidden !== false || ltEls["trip-list"].innerHTML !== "INIT") ltBad += "[S4 空列表短路漂移 got hidden=" + ltEls["empty-tip"].hidden + " list=" + JSON.stringify(ltEls["trip-list"].innerHTML) + "]";
  // S3: ok:false 错误态（文案全串 + console.error 恰 1 次）
  ltReset(); ltConsole.errors = []; ltFetchCalls = [];
  await ltLoad(ltDoc, ltFetch(false, null), ltConsole)();
  if (ltEls["empty-tip"].hidden !== false || ltEls["empty-tip"].textContent !== "手帖列表加载失败：trips-config.json 加载失败" || ltConsole.errors.length !== 1) ltBad += "[S3 错误态漂移 got hidden=" + ltEls["empty-tip"].hidden + " 文案=" + JSON.stringify(ltEls["empty-tip"].textContent) + " errors=" + ltConsole.errors.length + "]";
  ok("S2 site index loadTrips pipeline", ltBad === "", ltBad);
} catch (e) {
  ok("S2 site index loadTrips pipeline", false, String(e));
}
} catch (e) {
  ok("S2 site index escapeHtml xss guard", false, String(e));
}
} catch (e) {
  ok("S3 mp build writeData serialization", false, String(e));
}
} catch (e) {
  ok("S3 mp build main aggregation head", false, String(e));
}
// r58: trips-config trips[].date 格式对账——index.js 与 sitemap 都以该字符串为
// 排序键（localeCompare 逐字符），非 YYYY-MM-DD 形态（2025-1-2/带时间/空）排序
// 静默乱序；r32 是 lastmod 与 date 的值相等比较，不验 date 本身格式
const cfgTrips = (JSON.parse(fs.readFileSync(path.join(ROOT, "trips-config.json"), "utf8")).trips || []);
const dateFmtBad = cfgTrips
  .filter((t) => !/^\d{4}-\d{2}-\d{2}$/.test(t.date || ""))
  .map((t) => `trip${t.id} date=${JSON.stringify(t.date)}`);
ok("S3 config dates ISO format", dateFmtBad.length === 0, dateFmtBad.join(","));
// r59: trips-config 值面实存——每条 trip 的 link（index.js 卡片 href 注入）与
// cover（卡片 img src + trip 页 og:image 由 create_trip.py 从 config 注入）都是
// 运行期字符串拼接/元数据注入，r33 只咬静态 html 字面引用、r37 只咬 og:image
// 最新一篇 cover——旧篇 cover 改名/移走后站页卡片与该页 og:image 静默破图
// 编译期无感。空值也红（cover="" 时 create_trip.py 注入空 og:image）
const cfgRefBad = [];
for (const t of cfgTrips) {
  if (!t.link || !fs.existsSync(path.join(ROOT, t.link))) cfgRefBad.push(`trip${t.id} link=${t.link} missing`);
  if (!t.cover || !fs.existsSync(path.join(ROOT, t.cover))) cfgRefBad.push(`trip${t.id} cover=${t.cover} missing`);
}
ok("S3 config link/cover targets exist on disk", cfgRefBad.length === 0, cfgRefBad.join(","));
// r60: tripN.md front-matter 键集对账——create_trip.py build_trip 逐键 meta.get
// 静默兜底（title 缺→「手帖 N」、location 缺→「未知」、spots 拼错键静默丢），
// 产物降级编译期无感；date/cover 空值已由 r58/r59 经 config 传导咬住，此面对
// 键集本身：每篇必须恰含 title/date/location/cover/spots/excerpt 六键（同构+
// 无多余键，Spots: 大小写漂移即红）。excerpt 写入 front-matter 时用真值，缺位
// 才由 first_paragraph 派生兜底（create_trip.py meta.get("excerpt") or 派生）
const fmtKeysBad = [];
for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
  const m = fs.readFileSync(path.join(ROOT, f), "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) { fmtKeysBad.push(`${f} no front-matter`); continue; }
  const keys = [...m[1].matchAll(/^([A-Za-z_-]+):/gm)].map((x) => x[1]).sort();
  const want = ["cover", "date", "excerpt", "location", "spots", "title"];
  if (keys.join(",") !== want.join(",")) fmtKeysBad.push(`${f} front-matter keys=${keys.join(",") || "(empty)"}`);
}
ok("S3 md front-matter key inventory", fmtKeysBad.length === 0, fmtKeysBad.join(","));
// r63: trips-config ↔ tripN.md 前置元数据值面同源对账（双源同键静默漂移面）。
// 站页卡片与 og meta 由 config 驱动（index.js fetch、create_trip.py 注入），trip
// 正文页 title/location/date/hero cover 由 md 驱动——同键不同值时两表面静默分裂
// 编译期无感：r58 只咬 date 格式、r32 只咬 lastmod==config date、r59 只咬 link/
// cover 磁盘实存、r60 只咬 md 键集、r37 只咬 og:image 最新篇、og:title 断言只咬
// html↔config 注入一致——值面相等无归属。标量五键 byte 相等；spots 两侧形态
// 不同（config 数组 / md 逗号串）按列表归一比对（split+trim，容忍空白风格，
// 咬成员漂移）
{
  const mdMeta = {};
  for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
    const m = fs.readFileSync(path.join(ROOT, f), "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (m) {
      const o = {};
      for (const line of m[1].split(/\r?\n/)) {
        const k = line.match(/^([A-Za-z_-]+):\s*(.*)$/);
        if (k) o[k[1]] = k[2].trim();
      }
      mdMeta[f] = o;
    }
  }
  const syncBad = [];
  for (const t of cfgTrips) {
    const md = mdMeta[t.link.replace(".html", ".md")];
    if (!md) { syncBad.push(`trip${t.id} md missing`); continue; }
    for (const k of ["title", "date", "location", "cover", "excerpt"]) {
      if ((t[k] || "") !== (md[k] || "")) syncBad.push(`trip${t.id} ${k} cfg≠md`);
    }
    const norm = (v) => (Array.isArray(v) ? v : String(v || "").split(",")).map((s) => s.trim()).filter(Boolean);
    if (norm(t.spots).join("|") !== norm(md.spots).join("|")) syncBad.push(`trip${t.id} spots cfg≠md`);
  }
  ok("S3 config md front-matter value sync", syncBad.length === 0, syncBad.join(","));
}
// r65: trips-config ↔ articles.js 卡片 cover 值面同源对账（第三源归一分裂面）。
// 站页卡片 cover 由 config 驱动、小程序 trip 页 hero 由 articles.js trips[].cover
// 驱动——两侧形态不同是常态（articles 带 SITE_BASE 绝对 URL / config 相对路径），
// r51/r59 只咬两侧各自磁盘实存、r48 只咬 blocks basename、r63 只咬 config↔md——
// 同篇手帖换封面只改一侧后站页卡片与小程序 hero 静默不同图，编译期无感。剥 BASE
// 归一 byte 全等；空值咬（丢 cover 也是分裂）
{
  const coverBad = [];
  for (const t of cfgTrips) {
    const art = DB.trips.find((a) => String(a.id) === String(t.id));
    const a = ((art && art.cover) || "").replace(SITE_BASE + "/", "");
    const c = t.cover || "";
    if (!a || !c || a !== c) coverBad.push(`trip${t.id} cover cfg≠js`);
  }
  ok("S3 config articles cover sync", coverBad.length === 0, coverBad.join(","));
}
// r66: trips-config ↔ articles.js 标量三键值面同源对账（r65 cover 同段再深一层）。
// 站页卡片 title/date/location 由 config 驱动、小程序卡片由 articles.js trips[] 同名
// 键驱动——r51/r52 只咬键存在与磁盘实存、r63 只咬 config↔md、r65 只咬 cover 单键
// ——同篇手帖标题/日期只改一侧后两表面静默分裂（卡片文字与正文页互斥），编译期
// 无感。三键裸值 byte 全等（无 URL 形态差异），空值咬
{
  const scalarBad = [];
  for (const t of cfgTrips) {
    const art = DB.trips.find((a) => String(a.id) === String(t.id));
    for (const k of ["title", "date", "location"]) {
      const a = (art && art[k]) || "";
      const c = t[k] || "";
      if (!a || !c || a !== c) scalarBad.push(`trip${t.id} ${k} cfg≠js`);
    }
  }
  ok("S3 config articles scalar sync", scalarBad.length === 0, scalarBad.join(","));
}
// r67: trips-config ↔ articles.js spots 列表值面同源对账（r66 标量三键同段再深一层）。
// 站页卡片 spot-tags 由 config spots 数组驱动、小程序 trip 页标签由 articles.js
// trips[].spots 驱动——r63 只咬 config↔md、r65/r66 只咬 cover 与标量三键——同篇手帖
// 景点列表只改一侧后两表面标签静默分裂（增删/换序/换词），编译期无感。列表归一：
// 长度 + 逐项 byte 全等（渲染顺序即数组序，顺序咬），空数组咬
{
  const spotsBad = [];
  for (const t of cfgTrips) {
    const art = DB.trips.find((a) => String(a.id) === String(t.id));
    const a = Array.isArray(art && art.spots) ? art.spots : [];
    const c = Array.isArray(t.spots) ? t.spots : [];
    const same = a.length === c.length && a.every((s, i) => s === c[i]);
    if (a.length === 0 || c.length === 0 || !same)
      spotsBad.push(`trip${t.id} spots cfg≠js(${a.length}/${c.length})`);
  }
  ok("S3 config articles spots sync", spotsBad.length === 0, spotsBad.join(","));
}
// r77: trips-config location 国家前缀 ↔ 产物 visited country 词汇集对账（跨端同义
// 计数器词汇分裂面）。动机——站页 index.js stat-places「N 个地方」由 location 自由
// 文本 split('·')[0] 推导（国家级计数：日本·大阪/东京两篇合并为一个前缀）、小程序
// index.js countryCount「N 个国家」由产物 visited country 结构化字段推导——r66/r67
// 只咬 location 全串 cfg↔js byte 全等（串一致照绿）、r63 只咬 config↔md，前缀词汇
// 与 visited 词汇无人咬：新手帖国家前缀拼写漂移（「安南 · 河内」vs visited「越南」）
// 后三面串一致全绿、跨端国家计数静默分裂（站页 7 vs 小程序 6），编译期无感。反向
// （visited 有国无帖）是设计内合法态（index.js markertap 落 m.trip 空出「手帖未至」
// toast，站页 stat-places 按帖推导天然滞后），只锁 published→vocabulary 单方向。
// 机制——每篇 location 国家前缀（与站页 index.js 同公式 split('·')[0].trim()）∈
// Set(visited.country)，空前缀咬
{
  const countrySet = new Set(visited.map((c) => c.country).filter(Boolean));
  const prefixBad = [];
  for (const t of cfgTrips) {
    const p = (t.location || "").split("·")[0].trim();
    if (!p || !countrySet.has(p)) prefixBad.push(`trip${t.id} prefix「${p}」∉visited`);
  }
  ok("S3 trip location country prefix in visited vocabulary", prefixBad.length === 0, prefixBad.join(","));
}
// r186: 产物 map 入口完备性——每篇已发布 CFG_IDS 必有 ≥1 个 visited[].trip 引用
// （地图→手帖唯一入口链接面）。动机——小程序 index.js markertap 直拼
// navigateTo("/pages/trip/trip?id=" + m.trip)（77-78 行），visited[].trip 是地图
// 点→文章页唯一导航入口（transit 点按只 toast 点名·经停不导航，r95 五分支实锤）；
// r62 只咬反向悬空（visited 非空 trip 必 ∈articles 键，其注释明文「trip 值缺位
// 是『手帖未至』常态不咬」）——正向缺席零覆盖：新帖发布后 visited 无对应 trip 引
// 用，文章线上可见但地图上永远点不进（地图即产品核心，站页/小程序唯一地图入口同
// 缺）。r77 反向合法态同型：visited 有点无帖（未发布城市）照常合法，只锁
// published→entry 单方向。首版双向（悬空+完备）探针暴露 r62 第三红重叠，缩面至
// 完备单向；journeys[].trip 判弃——mp 端零消费（index.js 仅 77-78 用 visited.
// trip，transit 装配不带 trip）、站壳零 journeys，写而不读按 r170 消费差判例不入
// 面；源文件 visited-cities.json 侧漂移由 r76 产物=重跑 build 一致性兜底
{
  const entrySet = new Set(
    visited
      .map((c) => c.trip)
      .filter((t) => t != null)
      .map(Number)
  );
  const entryBad = CFG_IDS.filter((id) => !entrySet.has(id));
  ok("S3 published trips map entry completeness", entryBad.length === 0, entryBad.map((id) => `trip${id} 地图无入口`).join(","));
}
// r68: tripN.md 正文图序 ↔ articles.js blocks 图序同源对账（正文图两表面分裂面）。
// 站页正文由 md 渲染、小程序正文由 blocks 渲染——r48 只咬 blocks basename↔磁盘实存、
// r51/r59 只咬各侧磁盘实存——同篇正文图只改一侧（换图/增删/换序）后站页正文与小程序
// 正文图集静默分裂，编译期无感。两侧依序抽 basename：长度 + 逐项 byte 全等（序咬），
// video/poster 等非 img 块与非 webp 引用不在此面
{
  const imgSeqBad = [];
  for (const t of cfgTrips) {
    const mdPath = path.join(ROOT, `trip${t.id}.md`);
    const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, "utf8") : "";
    const mdSeq = [...md.matchAll(/!\[[^\]]*\]\(([^)\s]+\.webp)/g)].map((m) => m[1].split("/").pop());
    const blkSeq = ((DB.articles[String(t.id)] || {}).blocks || [])
      .filter((b) => b.t === "img")
      .map((b) => String(b.src || "").split("/").pop());
    const same = mdSeq.length === blkSeq.length && mdSeq.every((x, i) => x === blkSeq[i]);
    if (mdSeq.length === 0 || !same)
      imgSeqBad.push(`trip${t.id} 图序 md(${mdSeq.length})≠blk(${blkSeq.length})`);
  }
  ok("S3 md blocks image sequence sync", imgSeqBad.length === 0, imgSeqBad.join(","));
}
// r69: tripN.md 章节标题序 ↔ articles.js blocks h1 序同源对账（正文结构两表面分裂
// 面，r68 图序同族再深一层）。站页正文小节由 md `# ` 行驱动、小程序正文小节由 blocks
// t==h1 驱动——同篇章节只改一侧（改名/增删/换序）后两表面目录结构静默分裂，编译期
// 无感。两侧依序抽文本 trim 后逐项 byte 全等（序咬），空序咬；p/li 文本面形态噪声大
// 不在此面
{
  const h1SeqBad = [];
  for (const t of cfgTrips) {
    const mdPath = path.join(ROOT, `trip${t.id}.md`);
    const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, "utf8") : "";
    const mdH1 = [...md.matchAll(/^# (.+)$/gm)].map((m) => m[1].trim());
    const blkH1 = ((DB.articles[String(t.id)] || {}).blocks || [])
      .filter((b) => b.t === "h1")
      .map((b) => String(b.x || "").trim());
    const same = mdH1.length === blkH1.length && mdH1.every((x, i) => x === blkH1[i]);
    if (mdH1.length === 0 || !same)
      h1SeqBad.push(`trip${t.id} h1序 md(${mdH1.length})≠blk(${blkH1.length})`);
  }
  ok("S3 md blocks h1 sequence sync", h1SeqBad.length === 0, h1SeqBad.join(","));
}
// r70: tripN.md 正文段落行序 ↔ articles.js blocks p 序同源对账（正文文本两表面分裂
// 面，r68 图序/r69 h1 序同族再深一层）。站页正文段落由 md 行驱动、小程序正文段落由
// blocks t==p 驱动——r48/r68 只咬图面、r69 只咬章节面——同篇正文段落只改一侧（改写/
// 增删/换序）后两表面正文静默分裂，编译期无感。md 侧剥 front-matter 后按 build.js
// parseBlocks 同规则分类：非 h1/video/img/li 的非空 trim 行即段落行，依序 ↔ blocks
// t==p 依序 x byte 全等（序咬），空序咬；li/video 文本面形态另案出档不在此面
{
  const VIDEO_RE = /^<figure><video[^>]*poster="([^"]+)"[^>]*src="([^"]+)"[^>]*><\/video><figcaption>([^<]*)<\/figcaption><\/figure>$/;
  const IMG_RE = /^!\[([^\]]*)\]\(([^)]+)\)$/;
  const LI_RE = /^- \*\*(.+?)\*\*[：:]\s*(.*)$/;
  const pSeqBad = [];
  for (const t of cfgTrips) {
    const mdPath = path.join(ROOT, `trip${t.id}.md`);
    const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, "utf8") : "";
    const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
    const mdP = [];
    for (const raw of body.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("# ")) continue;
      if (VIDEO_RE.test(line)) continue;
      if (IMG_RE.test(line)) continue;
      if (LI_RE.test(line)) continue;
      if (line.startsWith("- ")) continue;
      mdP.push(line);
    }
    const blkP = ((DB.articles[String(t.id)] || {}).blocks || [])
      .filter((b) => b.t === "p")
      .map((b) => String(b.x || "").trim());
    const same = mdP.length === blkP.length && mdP.every((x, i) => x === blkP[i]);
    if (mdP.length === 0 || !same)
      pSeqBad.push(`trip${t.id} 段落序 md(${mdP.length})≠blk(${blkP.length})`);
  }
  ok("S3 md blocks p sequence sync", pSeqBad.length === 0, pSeqBad.join(","));
}
// r71: tripN.md 正文视频块 ↔ articles.js blocks video 序同源对账（视频两表面分裂
// 面，r68 图序/r69 h1/r70 p 同族再深一层）。站页正文视频由 md 单行 <video> HTML
// 驱动、小程序正文视频由 blocks t==video 驱动——r48/r68 只咬 img 面——同篇视频只改
// 一侧（换片/换 poster/换 caption/增删/换序）后两表面正文视频静默分裂，编译期无感。
// poster/src 两侧形态不同是常态（md 相对路径 / blocks abs() 绝对 URL），剥 SITE_BASE
// 归一后 poster/src/cap 三元组依序 byte 全等（序咬）；空序不咬（trip7 无视频合法）
{
  const VIDEO_RE = /^<figure><video[^>]*poster="([^"]+)"[^>]*src="([^"]+)"[^>]*><\/video><figcaption>([^<]*)<\/figcaption><\/figure>$/;
  const vidSeqBad = [];
  for (const t of cfgTrips) {
    const mdPath = path.join(ROOT, `trip${t.id}.md`);
    const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, "utf8") : "";
    const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
    const mdV = [];
    for (const raw of body.split(/\r?\n/)) {
      const m = raw.trim().match(VIDEO_RE);
      if (m) mdV.push([m[1], m[2], m[3]]);
    }
    const blkV = ((DB.articles[String(t.id)] || {}).blocks || [])
      .filter((b) => b.t === "video")
      .map((b) => [
        String(b.poster || "").replace(SITE_BASE + "/", ""),
        String(b.src || "").replace(SITE_BASE + "/", ""),
        String(b.cap || ""),
      ]);
    const same = mdV.length === blkV.length &&
      mdV.every((v, i) => v[0] === blkV[i][0] && v[1] === blkV[i][1] && v[2] === blkV[i][2]);
    if (!same) vidSeqBad.push(`trip${t.id} 视频序 md(${mdV.length})≠blk(${blkV.length})`);
  }
  ok("S3 md blocks video sequence sync", vidSeqBad.length === 0, vidSeqBad.join(","));
}
// r72: tripN.md 正文条目行 ↔ articles.js blocks li 序同源对账（blocks t 面族收官：
// h1 r69/img r68/p r70/video r71 已咬，li 为最后一个 block 类型）。站页正文条目由
// md 行驱动、小程序正文条目由 blocks t==li 驱动——同篇条目只改一侧（改词/增删/换
// 序）后两表面静默分裂，编译期无感。md 侧两种形态依序归一：`- **lead**：x` 抽
// (lead,x)，裸 `- x` 抽 ("",x)——与 build.js parseBlocks 同规则；↔ blocks t==li 依
// 序 (lead,x) byte 全等（序咬），空序咬
{
  const LI_RE = /^- \*\*(.+?)\*\*[：:]\s*(.*)$/;
  const liSeqBad = [];
  for (const t of cfgTrips) {
    const mdPath = path.join(ROOT, `trip${t.id}.md`);
    const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, "utf8") : "";
    const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
    const mdL = [];
    for (const raw of body.split(/\r?\n/)) {
      const line = raw.trim();
      const m = line.match(LI_RE);
      if (m) mdL.push([m[1], m[2]]);
      else if (line.startsWith("- ")) mdL.push(["", line.slice(2).trim()]);
    }
    const blkL = ((DB.articles[String(t.id)] || {}).blocks || [])
      .filter((b) => b.t === "li")
      .map((b) => [String(b.lead || ""), String(b.x || "").trim()]);
    const same = mdL.length === blkL.length && mdL.every((v, i) => v[0] === blkL[i][0] && v[1] === blkL[i][1]);
    if (mdL.length === 0 || !same)
      liSeqBad.push(`trip${t.id} 条目序 md(${mdL.length})≠blk(${blkL.length})`);
  }
  ok("S3 md blocks li sequence sync", liSeqBad.length === 0, liSeqBad.join(","));
}
// robots.txt：全放行 + 声明 sitemap 绝对地址（相对声明对跨域爬虫无效）
const robotsTxt = fs.existsSync(path.join(ROOT, "robots.txt"))
  ? fs.readFileSync(path.join(ROOT, "robots.txt"), "utf8") : "";
ok(
  "S3 robots.txt declares sitemap",
  /^User-agent: \*\s*$/m.test(robotsTxt) &&
    /^Allow: \/\s*$/m.test(robotsTxt) &&
    robotsTxt.includes(`Sitemap: ${SITE_BASE}/sitemap.xml`),
  robotsTxt ? "content mismatch" : "file missing"
);

// ---- S3 CI trigger surface (r36) ----
// rebuild-site.yml 的 paths 触发面必须对齐门禁覆盖面：r33-r35 的站壳断言
// （404/favicon/vendor/README 引用实存、robots 绝对 URL）只查磁盘，纯 README
// 或纯 trip.css 的 push 不触发 CI 时这些断言在远端零执行——本地忘跑门禁即
// 漏网。sitemap.xml 是 CI 自产回推物（入 paths 会自触发空转），不列。
const ymlSrc = fs.readFileSync(path.join(ROOT, ".github/workflows/rebuild-site.yml"), "utf8");
// paths 块允许夹注释行（r36 死出口翻车实锤：首版 [^"]+ 连续行正则被注释截断，
// 新增 10 项全在块外假红）
const pathsBlock = (ymlSrc.match(/paths:\n((?:[ \t]+(?:-[ \t]+"[^"]+"|#)[^\n]*\n)+)/) || [])[1] || "";
const ciTriggers = [...pathsBlock.matchAll(/-\s+"([^"]+)"/g)].map((m) => m[1]);
// r182 补欠账：r36 落块时锁 10 条=站壳面；r150-r152/r163/r168/r174 后续扩
// paths 未同步扩锁面。探针 B（删 ci/test-map.mjs 条目）双红实锤 r124 liveness
// 守护核心集已锁 9 条执行链条目（trip*.md/create_trip.py/build.js/test-map.mjs/
// yml 自身/visited-cities/journeys/index.html/trip.js）——r182 扩面只取与
// r124 零重叠的 6 条真增量：wgs2gcj.js/tracks_all.json（S0/_tracks 断言面无
// 触发锁）、miniprogram/**（r174 mp 族 glob，r179 归属断言族）、
// !miniprogram/data/**（负向守卫非 gate surface——删它=回推碰 data/ 自触发
// 空转环回归，r174 排除理由原样反转）、.gitignore/.nojekyll（r168/r163 断言
// 面远端零执行）。r124∩r36 历史重叠 index.html/trip.js 不动（r124 收口块）。
// 字面 includes 同 r36 先例（改宽 glob 需同步改本清单，升级路径=改此数组）。
const requiredTriggers = ["miniprogram/wgs2gcj.js", "materials/tracks/tracks_all.json",
  "miniprogram/**", "!miniprogram/data/**", ".gitignore", ".nojekyll",
  "README.md", "index.html", "index.css", "index.js",
  "404.html", "trip.css", "trip.js", "favicon.svg", "vendor/**", "robots.txt"];
const missingTriggers = requiredTriggers.filter((t) => !ciTriggers.includes(t));
ok("S3 CI trigger surface covers gate surface", missingTriggers.length === 0,
  missingTriggers.length ? "rebuild-site.yml paths missing: " + missingTriggers.join(",") : "");

// r167: rebuild-site.yml YAML 结构面（r158/r159/r161/r164/r165/r166 整文件语法族
// 第 6 族，CI 载体侧）。此前 grep 实证零断言：r124 branches/run/paths 行级提取、
// r152 git status/add 提取、r36 pathsBlock 全是值轴——且三段正则显式宽容空白
// （\s*/[ \t]+/^\s*-），tab 缩进坏照样命中照绿；on:/jobs: 顶层键不在任何提取面
// 内，键漂移时值提取正则全免疫。消费面=CI 兜底唯一载体：yml 结构坏（tab 缩进
// YAML 禁、on: 拼错/漂位、jobs: 漂位）→ Actions 解析失败 workflow 整体不触发，
// push 无报错、门禁零执行、rebuild 不回推、Pages 不更新——静默断更，恰是 r124
// 注释自述「门禁静默失守」的结构级反面（值面全绿、载体死亡）。漂移形态=手工
// 编辑加触发路径/改 run 命令时 tab 混入缩进、顶层键大小写漂移（YAML 键大小写
// 敏感，On: 不是 on:）、编辑器重排顶层键缩进。机制：三查零 yaml 依赖——①块
// scalar（run: | 值）区间判定后豁免块内行（YAML 块内容 tab 合法；前导空格不足
// 的 tab 行缩进归零会终止块，属破坏形态照咬）；②行首 ^on: 锚存在（大小写敏感，
// ^On: 即漂移态）；③行首 ^jobs: 锚存在。不锁缩进数字/不设顶层键白名单（合法
// 新增顶层键如 env: 不得假红，容忍型）；注释/空行豁免；wf 空串（文件缺失）由
// r124 paths 前缀盘面断言咬，本断言豁免防双红。
{
  const wfStructBad = [];
  if (wf) {
    const wfLines = wf.split("\n");
    let blockIndent = -1;
    for (let wi = 0; wi < wfLines.length; wi++) {
      const wl = wfLines[wi];
      if (!wl.trim() || /^\s*#/.test(wl)) continue;
      if (blockIndent >= 0) {
        if ((wl.match(/^[ ]*/) || [""])[0].length > blockIndent) continue;
        blockIndent = -1;
      }
      const bs = wl.match(/^([ ]+)[\w-]+:\s*(\||>)[-+]?\s*$/);
      if (bs) { blockIndent = bs[1].length; continue; }
      if (/^[ \t]*\t/.test(wl)) { wfStructBad.push(`第${wi + 1}行 tab 缩进(YAML 禁)`); continue; }
      if (/^On:/.test(wl)) wfStructBad.push("on: 键漂移(On: 非触发键)");
    }
    if (!/^on:/m.test(wf)) wfStructBad.push("on: 触发键缺失");
    if (!/^jobs:/m.test(wf)) wfStructBad.push("jobs: 顶层键缺失");
  }
  ok("S3 workflow yml structure", wfStructBad.length === 0, wfStructBad.join(" | "));
}

// r181: rebuild-site.yml 管道 run 步骤存在轴（r124 只咬「在位的 run 行」——
// existsSync 对整行删除天然免疫，matchAll 剩余行照常全绿；r152 监视/收集/push
// 行独立对账不受 step 删除影响；r36 paths 轴/r167 结构轴不触 run 面——四轴全
// 过判空实证）。漂移形态=手工精简 yml 删任一管道步骤，CI 照跑绿：rebuild 删→
// 产物不重建、回推零 diff 永假绿（r76 静默绿的 CI 步骤级版）；build 删→
// articles.js 滞留旧版照常入库；gate 删→门禁零执行（兜底核心失守，r124 注释
// 「门禁静默失守」的存在轴反面——值面全绿、守卫缺席）。机制：三 token 子串按
// run: 行扫描各须有落点（不锁全行字面——flag/引号/参数重排容忍型，EQ 纪律同
// r152 集合不锁序列）；run: | 多行块无脚本 token 不在面内（块内行不以 run:
// 起头，与 r124 同面同界）；wf 空串（文件缺失）由 r124 paths 前缀盘面断言咬，
// 本断言豁免防双红（r167 同款先例）。
{
  const runLack = [];
  if (wf) {
    for (const need of ["create_trip.py", "miniprogram/build.js", "ci/test-map.mjs"]) {
      const hit = wf.split("\n").some((l) => {
        const t = l.trimStart();
        return t.startsWith("run: ") && t.includes(need);
      });
      if (!hit) runLack.push(need);
    }
  }
  ok("S3 ci workflow run steps", runLack.length === 0, runLack.length ? "run 步骤缺失: " + runLack.join(",") : "");
}

// r190: rebuild-site.yml 失败传播完整性（r181 存在轴的中性化反面——步骤在位但
// 失败被吞）。判空两端（Why-6 ⑧）：供给端 grep continue-on-error/|| true/中性化
// 全门禁零断言命中（2382 行命中是逻辑表达式非本面）；r124 值轴（run 引用盘面）、
// r181 存在轴（run 行含 token）对中性化天然免疫——token includes 在「node
// ci/test-map.mjs || true」照常命中照绿，continue-on-error 是独立属性行不在任何
// run: 行扫描面内。消费端=Actions 语义：continue-on-error: true 或 run 行
// 「|| true」后缀把红门步骤标成功→job 绿、门禁红完全失声（r188 崩溃网 exit 1
// 与 r189 自锁全部白设——信号线出口被消费端焊死）。漂移形态=「站点要照常部署，
// 门禁先放行」式错误让步（yml 手工编辑，r181 同族）。机制两查：①continue-on-error:
// 属性行全文件禁（流水线三步无任何合法豁免场景，全禁锁死型=失败传播不变量本身）；
// ②scalar run: 行中性化后缀五式（|| true/|| echo/|| :/| true/; true——bash 末命令
// 定退出码，全部把失败改成 0）。块内行豁免（run: | 多行块不以 run: 起头，
// r124/r181 同面同界——块内 if/echo 是流程控制非退出码中性化）；注释行豁免；
// 任意「; cmd」复合链与 set +e 不在面内（余面记注释，五式为高信号规范形态）。
{
  const fpBad = [];
  if (wf) {
    for (const wl of wf.split("\n")) {
      if (/^\s*#/.test(wl)) continue;
      if (/^\s*continue-on-error\s*:/.test(wl)) fpBad.push("continue-on-error 中断步骤失败传播");
      const t = wl.trimStart();
      if (t.startsWith("run: ") && /(\|\| true|\|\| echo|\|\| :|\| true|; true)/.test(t))
        fpBad.push("run 行中性化后缀吞退出码: " + t.trim().slice(0, 50));
    }
  }
  ok("S3 ci workflow fail-propagation", fpBad.length === 0, fpBad.join(" | "));
}

// r191: rebuild-site.yml job 悬挂网 timeout-minutes（r189 门禁信号线/r190 失败
// 传播线之后第三条韧性不变量——信号有出口、传播不断链、挂死有上限）。判空
// （Why-6 ⑧链两端）：门禁全源 grep timeout 仅命中 create_trip.py subprocess
// timeout=60 / postgres connect_timeout 异文件面；r181 存在轴与 r190 传播轴都只
// 扫 run: 行（timeout-minutes 是 job 级属性行不在面内，与 r190 对 continue-on-error
// 的免疫面互为镜像），r124/r36/r182 触发与引用轴、r152 回推对账——job 级配置面
// （runs-on/timeout-minutes/concurrency）零覆盖。真增量=悬挂网存在性：concurrency
// 组 cancel-in-progress: false 串行排队，无 timeout 时门禁或 build 悬挂（r76
// execFileSync 复跑 build.js 无超时参数、未来 while 循环 bug）→ job 挂死，后续
// push 的 run 全部排队积压，回推与 Pages 停更且无任何红——唯一网就是 job 级
// timeout。锁存在性+正值单行锚：行删或值 0（挂死等价形态）都红，数值漂移 5→10
// 容忍（数值本身非面，EQ 纪律容忍型）；注释行豁免；wf 空串（文件缺失）由 r124
// paths 前缀盘面断言咬，本断言豁免防双红（r181 同款先例）。
{
  let tmOk = true;
  if (wf) {
    tmOk = wf
      .split("\n")
      .some((l) => !/^\s*#/.test(l) && /^\s*timeout-minutes\s*:\s*[1-9][0-9]*\s*$/.test(l));
  }
  ok("S3 ci workflow job timeout", tmOk, tmOk ? "" : "timeout-minutes 行缺失或值非正整数——job 悬挂网被拆");
}

// r192: rebuild-site.yml rebuild 行 --rebuild flag 锁（r181 token includes 的 flag
// 盲区）。判空（Why-6 ⑧链两端）：r124 是 token 集合比对非全行字面（r124-repro B
// 实锤裸串 replace 打注释 run 行未动），r181 token "create_trip.py" 在
// 「python create_trip.py」（flag 删）照常命中照绿——token 存在轴对 flag 漂移
// 天然免疫（r190 中性化免疫同族）；mn2 行为面（6602-6764）锁的是 create_trip.py
// 语义端（--rebuild sorted listdir 逐个 build_trip），yml 调用端 flag 零覆盖。
// 真增量=调用端 flag：main() 无参路径 print(__doc__) return（exit 0 静默，
// create_trip.py:249），flag 删→CI 裸调用打印用法退出 0→job 绿→产物不重建→
// 回推零 diff（「无差异，无需回推」）→站页与 articles.js 滞留旧版，全链无红
// ——r181 注释点名「rebuild 删→产物不重建、回推零 diff 永假绿」的 flag 版。
// 机制：scalar run: 行 same-line token 对（create_trip.py ∧ --rebuild）some 锁，
// r181 容忍型纪律同款（不锁全行字面——python3/引号重排容忍）；--list 若被手工
// 加上同行为 main() 先查 --list return（list-only 不重建）本锁不咬（余面记注释，
// 非漂移形态是蓄意改写）；注释行豁免；wf 空串豁免归 r124（r181 同款防双红）。
{
  let flOk = true;
  if (wf) {
    flOk = wf.split("\n").some((l) => {
      const t = l.trimStart();
      return t.startsWith("run: ") && t.includes("create_trip.py") && t.includes("--rebuild");
    });
  }
  ok("S3 ci workflow rebuild flag", flOk, flOk ? "" : "rebuild run 行缺 --rebuild——裸调用静默退出产物不重建回推零 diff 永假绿");
}

// r193: rebuild-site.yml step-order——门禁在回推前（yml 头注释自述契约「门禁红灯
// 则 job 失败不回推（坏产物不落库）」的顺序前提）。判空（Why-6 ⑧链两端）：r124
// token 集合比对、r152 回推双清单集合比对+/git push/ 存在、r181 存在轴、r190 传播
// 轴、r191 timeout 存在、r192 flag 对——七轴全是集合/存在/逐行谓词，无一锁相对
// 位置；r167 结构轴只咬缩进与顶层键。grep 全门禁无顺序断言（0300 族 mf2vsfm 是
// 键序语义非步骤序）。真增量=顺序轴：push-back 步骤挪到门禁之后（门禁块下移/
// 回推块上移同形态）→红门跑前坏产物已 commit+push 落库，job 虽红但站页已带未验
// 产物上线；回推 commit 不在 paths 触发面（data/ 负向排除、trip*.html/trips-config/
// sitemap 均不在清单）不重触发——红一次后损伤固化，全链无自我修复信号。机制：
// 门禁 scalar run 行（含 ci/test-map.mjs，r181 同面）行号 < 首个 git status
// --porcelain 行号（r152 提取面同锚，push-back 块内唯一），对序锁非绝对位置
// （容忍中间步骤增删）；注释行豁免；wf 空串豁免归 r124（r181 同款防双红）。
// builds-before-gate 与 push-back 居末不锁：违反时红会响（loud 失效）非静默假绿
// （余面记注释）。
{
  let soOk = true;
  if (wf) {
    const wls = wf.split("\n").filter((l) => !/^\s*#/.test(l));
    const gI = wls.findIndex((l) => {
      const t = l.trimStart();
      return t.startsWith("run: ") && t.includes("ci/test-map.mjs");
    });
    const pI = wls.findIndex((l) => l.includes("git status --porcelain"));
    soOk = gI >= 0 && pI >= 0 && gI < pI;
  }
  ok("S3 ci workflow step-order", soOk, soOk ? "" : "门禁 run 行在回推步骤之后——红灯前坏产物已落库，顺序前提被拆");
}

// ---- S3 site page asset wiring (r33) ----
// 页面壳引用实存守卫：index.html/trip*.html 引用的本地 css/js/favicon/数据 md、
// 以及 md 正文引用的本地图片，任何一个改名或漏入库，此前的门禁全绿但线上批量
// 404——favicon/vendor 三件/index.css+js 都是纯手工面（无生成器背书），改名后
// 没有任何一层会拦。绝对 URL（og/canonical）与 data: 已排除，只对账本地路径
const assetBad = [];
const localRef = (u) => u && !/^(https?:|data:|#|mailto:)/.test(u);
// 带页名的页内锚点（index.html#about）：剥离 fragment 后对账路径本身
const stripFragment = (u) => u.split("#")[0];
for (const page of ["index.html", ...socialTripPages,
  ...(fs.existsSync(path.join(ROOT, "404.html")) ? ["404.html"] : [])]) {
  const html = fs.readFileSync(path.join(ROOT, page), "utf8");
  const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
    .map((m) => m[1]).filter(localRef).map(stripFragment).filter(Boolean);
  for (const r of [...new Set(refs)]) {
    if (!fs.existsSync(path.join(ROOT, r))) assetBad.push(`${page} -> ${r}`);
  }
  // data-markdown 是 trip.js 运行时 fetch 的数据源，html 属性引用单独提取
  const mdRef = (html.match(/data-markdown="([^"]+)"/) || [])[1];
  if (mdRef && !fs.existsSync(path.join(ROOT, mdRef))) assetBad.push(`${page} -> ${mdRef}`);
}
// md 正文图片实存：trip.js 渲染出的 img 路径相对站根，md 改图名无门禁会拦。
// video 的 src/poster 同样在 md 正文里（trip1/trip2 原生 <video> 形态，r38）：
// 产物页是空壳（trip.js 运行时 fetch data-markdown 渲染），页面壳 href/src 扫描
// 够不着 md 里的 video 标签，改错名时此前全绿、线上海报黑框
for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
  const mdSrc = fs.readFileSync(path.join(ROOT, f), "utf8");
  // video 属性两段式提取（r38 假绿实锤：`<video[^>]*\s(src|poster)="` 单正则被
  // [^>]* 贪婪回溯吞点——每标签只命中最后一个 src=，poster 全部漏网）
  const videoRefs = [...mdSrc.matchAll(/<video\b[^>]*>/g)]
    .flatMap((m) => [...m[0].matchAll(/\s(?:src|poster)="([^"]+)"/g)].map((x) => x[1]));
  const refs = [...mdSrc.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)]
    .map((m) => m[1]).concat(videoRefs)
    .filter((u) => !/^(https?:|data:)/.test(u));
  for (const r of [...new Set(refs)]) {
    if (!fs.existsSync(path.join(ROOT, r))) assetBad.push(`${f} -> ${r}`);
  }
}
ok("S3 site assets all exist on disk", assetBad.length === 0, assetBad.join(","));

// r169: 九页 head 契约齐全面——壳引用守卫（上面 r33 块）咬的是"引用→文件存在"
// 反方向：手工编辑删掉某页一行 <script src="vendor/marked.umd.js"> 或整个
// data-markdown 属性时，引用集合对账面随之缩小照绿（mdRef 为空走 if (mdRef &&…)
// 静默跳过），line 上 trip 页 marked 未定义渲染全挂、index 页无样式/无逻辑、
// 404 页裸奔，编译期无感。消费面=每页型必需引用集（4197 实测形态）：
// trip\d+ 页 7 项（data-markdown 属性本身 + favicon.svg/trip.css/fontawesome/
// trip.js/marked/purify 六引用），index 页 4 项（favicon/index.css/fontawesome/
// index.js），404 页 3 项（favicon/trip.css/fontawesome）。漂移形态=手工清 head
// 误删行、复制旧模板建新页漏带三 script、批量替换引用漏写。
// 机制：逐页 matchAll 收集 (href|src)="本地路径" 与 data-markdown 值，按页型
// 必需集逐项 includes——contains 语义，新增引用行/绝对 URL canonical link 不假红
// （容忍型）；页型未知（既非 trip\d+ 亦非 index/404，手工新形态页）豁免不咬；
// socialTripPages readdirSync 动态跟随，新增 trip8.html 自动收编。
{
  const headBad = [];
  const required = {
    index: ["favicon.svg", "index.css", "vendor/fontawesome/all.min.css", "index.js"],
    err404: ["favicon.svg", "trip.css", "vendor/fontawesome/all.min.css"],
    trip: ["favicon.svg", "trip.css", "vendor/fontawesome/all.min.css", "trip.js",
      "vendor/marked.umd.js", "vendor/purify.min.js"],
  };
  const headPages = ["index.html", ...socialTripPages,
    ...(fs.existsSync(path.join(ROOT, "404.html")) ? ["404.html"] : [])];
  for (const page of headPages) {
    const html = fs.readFileSync(path.join(ROOT, page), "utf8");
    const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((u) => u && !/^(https?:|data:|#|mailto:)/.test(u));
    const mdRef = (html.match(/data-markdown="([^"]+)"/) || [])[1];
    let req = null;
    if (/^trip\d+\.html$/.test(page)) req = required.trip;
    else if (page === "index.html") req = required.index;
    else if (page === "404.html") req = required.err404;
    if (!req) continue; // 未知页型豁免（容忍型）
    if (/^trip\d+\.html$/.test(page) && !mdRef) headBad.push(`${page} 缺 data-markdown`);
    for (const item of new Set(req.filter(Boolean))) {
      if (!refs.includes(item)) headBad.push(`${page} 缺引用 ${item}`);
    }
  }
  ok("S3 every-page head contract complete", headBad.length === 0, headBad.join(" | "));
}

// r158: vendor js 完整性——4026 只咬 vendor/marked.umd.js、vendor/purify.min.js
// 的壳引用存在性（改名/漏入库红），r82/r83/r92/r120 的 marked/DOMPurify 行为
// 对账在 gate 内 eval trip.js 源码 + mock，不加载真 vendor 文件——vendor 本体
// 被截断/清空/错拿别的库时全绿：浏览器 script 加载抛 SyntaxError（截断）或
// window.marked/DOMPurify undefined（清空/错拿）→ trip.js 正文
// marked.parse/DOMPurify.sanitize 链断，全站文章页渲染空或 sanitize 防护失效，
// 编译期无感。漂移形态=升级依赖时半截下载/同名占位拷错文件、手工清理误删半截
// 仍存。机制：vm.Script 编译试加载（只编译不执行，截断必抛 SyntaxError；
// UMD IIFE 纯 ES 语法 node 支持自洽）+ 库身份字面（marked/DOMPurify 全局名
// minified 保留，错拿/清空必红）双合咬；不锁 size 数字（锁死型假红风险，语法
// 完整+身份已覆盖截断面）；尾部注释/换行等合法形态容忍（EQ 探针自证）
const vendorBad = [];
for (const [vf, ident] of [["vendor/marked.umd.js", "marked"], ["vendor/purify.min.js", "DOMPurify"]]) {
  const vp = path.join(ROOT, vf);
  if (!fs.existsSync(vp)) continue; // 存在性归 4026 壳引用守卫，不双染
  const vsrc = fs.readFileSync(vp, "utf8");
  try {
    new vm.Script(vsrc, { filename: vf });
  } catch (e) {
    vendorBad.push(`${vf} 语法坏: ${String(e.message).slice(0, 80)}`);
    continue;
  }
  if (!vsrc.includes(ident)) vendorBad.push(`${vf} 缺身份字面 ${ident}`);
}
ok("S3 vendor js compile + identity", vendorBad.length === 0, vendorBad.join(", "));

// r171: vendor/fontawesome/all.min.css 身份字面面（vendor 三件最后空白——css
// 侧身份）。此前判空两轮翻案定增量：①括号配平/注释未闭合子面 r161 已咬
// （「S3 site css brace/comment integrity」三件清单明文含本文件，截断探针
// 连红实锤）撤出不双染；②r158 只收 js 身份（marked/DOMPurify vm.Script 同
// 咬语法），css 不进 vm.Script 且 r161 只配平——**错拿语法健康的他库 icon
// css（bootstrap-icons/remixicon 等，配平正常）时 r161/r33/r169 全绿，九页
// 图标全裸布局照常编译期无感**，清空占位同型（空文件 depth=0 配平绿）。漂移
// 形态=升级依赖拷错同名文件/占位。机制：.fa- 身份字面 includes（任何
// fontawesome css 必含类前缀；不锁版本号——头注释 Font Awesome Free 6.4.0
// 升级容忍；不锁类数——版本升级容忍）；存在性豁免归 r33 不双染；BOM 剥除
// （实测头带 BOM）。判空教训（r170 Why-4 增补再犯）：grep 命中 5566 注释行
// 未回读所属断言全文，误判清单只含站页两件——命中行必须读全所属 ok() 块。
{
  const fp = path.join(ROOT, "vendor/fontawesome/all.min.css");
  let faBad = "";
  if (fs.existsSync(fp)) {
    const src = fs.readFileSync(fp, "utf8").replace(/^\uFEFF/, "");
    if (!src.includes(".fa-")) faBad = "缺 .fa- 身份字面（错拿/清空）";
  }
  ok("S3 vendor fontawesome css identity", faBad === "", faBad);
}

// r159: 站页自有 js 整文件语法完整性（r158 机制第 2 族）——站页既有对账全是
// 片段级：r82/r83/r92/r120 在 gate 内 eval trip.js 提取的函数体切片、r116 咬
// index.js loadTrips 片段、S3 wire bootstrap 只编译 (() => {…})(); 之间的
// wBody 切片——中段/尾部语法坏（编辑器粘贴残句、手工重构漏闭合）时切片仍合法
// 照绿，浏览器 script 整文件加载 SyntaxError → 首页列表/文章页渲染全挂，GitHub
// Pages 无编译校验直接发布，编译期无感。小程序侧 js 有微信开发者工具编译兜底
// （语法坏 upload 即报错，有感面不属本断言）；mp index.js 已被 r144 new
// Function 整文件注入咬过不双染。机制：vm.Script 编译试加载（只编译不执行，
// 同 r158；合法 ES node 支持自洽），尾部注释/换行容忍（EQ 探针自证）
const siteJsBad = [];
for (const sjf of ["index.js", "trip.js"]) {
  try {
    new vm.Script(fs.readFileSync(path.join(ROOT, sjf), "utf8"), { filename: sjf });
  } catch (e) {
    siteJsBad.push(`${sjf} 语法坏: ${String(e.message).slice(0, 80)}`);
  }
}
ok("S3 site js compile clean", siteJsBad.length === 0, siteJsBad.join(", "));

// r75: 站页 js 动态 DOM 类名 ↔ css 选择器对账（渲染样式分裂面，r15 渲染假绿同族
// 教训）。index.js 模板串 class="a b c" 与 trip.js className/classList.add 字面量
// 生成 DOM 类名——重构改类名（stamp→cover-stamp）后对应 css 规则失配，卡片邮戳/
// 灯箱静默裸奔，编译期无感。豁免 fas/far/fal/fab/fad 与 fa-* 前缀（vendor
// fontawesome 图标类，vendor 实存另有断言链）。复合选择器（.trip-cover .stamp /
// .lightbox.open）全文搜 \.token\b 即中，行首 grep 会漏
const jsClassBad = [];
const idxCssTxt = fs.readFileSync(path.join(ROOT, "index.css"), "utf8");
const tripCssTxt = fs.readFileSync(path.join(ROOT, "trip.css"), "utf8");
for (const m of [...fs.readFileSync(path.join(ROOT, "index.js"), "utf8").matchAll(/class="([^"]+)"/g)]) {
  for (const tok of m[1].split(/\s+/).filter(Boolean)) {
    if (/^(fas|far|fal|fad|fab|fa-[a-z0-9-]+)$/.test(tok)) continue;
    if (jsClassBad.length === 0 && !new RegExp(`\\.${tok}\\b`).test(idxCssTxt)) jsClassBad.push(`index.js .${tok} not in index.css`);
  }
}
const tripJsSrc = fs.readFileSync(path.join(ROOT, "trip.js"), "utf8");
for (const m of [...tripJsSrc.matchAll(/className\s*=\s*'([^']+)'/g), ...tripJsSrc.matchAll(/classList\.add\('([^']+)'\)/g)]) {
  const tok = (m[1] || "").trim();
  if (!tok || /\$\{/.test(tok)) continue;
  if (jsClassBad.length === 0 && !new RegExp(`\\.${tok}\\b`).test(tripCssTxt)) jsClassBad.push(`trip.js .${tok} not in trip.css`);
}
ok("S3 site js class tokens covered by css", jsClassBad.length === 0, jsClassBad.join(","));

// r78: 站页 html 静态标记 class token ↔ css 选择器对账（r75 同族换轨道——js 动态
// 侧已闭，html 静态侧无人咬）。index.html 导航/hero/统计行与 tripN.html 错误态
// UI（loading-indicator/error-container 等）由模板/手写静态标记产出——重构改
// html 类名后对应 css 规则失配，静态区块/错误态样式静默裸奔，编译期无感。vendor
// fontawesome 豁免正则与 r75 同款；tripN.html 七页模板同构逐页咬。js 动态 token
// 由 r75 咬不重叠（js/html 侧 token 集合零交集取证）；id 面由 r49 dom id 咬
const htmlClassBad = [];
// r79 深化：清单 readdirSync 全 .html（404.html 手写件也引 trip.css 有 8 个
// 同模板 token，r78 写死清单漏它）；css 目标从页内 stylesheet href 动态取——
// 页面↔css 映射不再是文件名铁板，误引他页 css 后 token 恰好同名才假绿、
// 否则恰 1 红（探针 B 实锤）。vendor css 剥离（fontawesome 不属本站契约）
for (const hf of fs.readdirSync(ROOT).filter((f) => f.endsWith(".html"))) {
  const htxt = fs.readFileSync(path.join(ROOT, hf), "utf8");
  const cssList = [...htxt.matchAll(/stylesheet" href="([^"]+\.css)"/g)].map((m) => m[1]).filter((h) => !h.includes("vendor"));
  const cssTxt = cssList.map((h) => fs.readFileSync(path.join(ROOT, h), "utf8")).join("\n");
  for (const m of htxt.matchAll(/class="([^"]+)"/g)) {
    for (const tok of m[1].split(/\s+/).filter(Boolean)) {
      if (/^(fas|far|fal|fad|fab|fa-[a-z0-9-]+)$/.test(tok)) continue;
      if (htmlClassBad.length === 0 && !new RegExp(`\\.${tok}\\b`).test(cssTxt)) htmlClassBad.push(`${hf} .${tok} not in [${cssList.join(",")}]`);
    }
  }
}
ok("S3 site html class tokens covered by css", htmlClassBad.length === 0, htmlClassBad.join(","));

// r80: 站页 js 静态 fetch 目标实存（r33 同族换轨道——r33 咬 html href/src 引用
// 实存，js 里的 fetch 字面量无人咬）。index.js fetch('trips-config.json') 是
// 列表页唯一数据入口——trips-config.json 改名/移目录后 fetch 404 → catch →
// 空态「加载失败」，主页主功能静默死，编译期无感（html 引用面 r33 照绿——
// trips-config.json 不在 html href/src 里）。只取 fetch('X') 单引号静态字面量；
// trip.js fetch(mdFile) 变量动态目标由 r50 data-markdown 自引用契约咬，此处
// 豁免防双红（跨故障恰 1 纪律）。相对 ROOT 解析（js 与 html 同目录部署）。
// r81 深化：原正则 fetch\(' 只认单引号——双引号 fetch("x")/反引号 fetch(`x`)
// 形态无人咬（r79 清单化深化同款：当前两文件双/反引号 0 处面干净，深化锁未来
// 形态，净 +0 不改行为）。含 ${} 的模板串动态目标仍豁免（字面量面）；
// 引号转义形态（串内含另一种引号）不咬（静态面无转义解析，0 处）
const fetchBad = [];
for (const jf of ["index.js", "trip.js"]) {
  const src = fs.readFileSync(path.join(ROOT, jf), "utf8");
  const fetchLiterals = [];
  for (const m of src.matchAll(/fetch\((['"])([^'"]+)\1/g)) fetchLiterals.push(m[2]);
  for (const m of src.matchAll(/fetch\(`([^`]+)`/g)) if (!m[1].includes("${")) fetchLiterals.push(m[1]);
  for (const target0 of fetchLiterals) {
    const target = target0.split("#")[0].split("?")[0];
    if (!target || /^[a-z]+:|^\/\//.test(target)) continue;
    if (fetchBad.length === 0 && !fs.existsSync(path.join(ROOT, target))) fetchBad.push(`${jf} fetch('${target0}') not on disk`);
  }
}
ok("S3 site js fetch targets exist on disk", fetchBad.length === 0, fetchBad.join(","));

// r82: index.js escapeHtml 转义行为级对账（站页列表卡插值注入面）。
// escapeHtml 是列表卡全量插值（cover/title/location/spots/excerpt/link/date）
// 的唯一防线：字符类漏字符或映射表漏键后，含引号的 title 直通 innerHTML——
// 属性闭合/结构注入，编译期无感（r33 只咬 html href/src 磁盘实存、r80/r81 只
// 咬 fetch 字面量目标；站页正文 marked+DOMPurify 异源守卫在位、小程序正文 r23
// 纯文本契约——列表卡注入面唯本断言咬）。行为级：提取函数体在 gate 内实跑
// 转义用例，字符类与映射表任一漏位行为必变；?? 空兜底顺带锁
const idxSrc = fs.readFileSync(path.join(ROOT, "index.js"), "utf8");
const escDef = idxSrc.match(/const escapeHtml = [\s\S]*?\[c\]\)\);/);
let escBad = "";
if (!escDef) escBad = "escapeHtml 定义未匹配";
else
  try {
    const esc = eval("(" + escDef[0].replace(/^const escapeHtml = /, "").replace(/;$/, "") + ")");
    const probe = esc('&<>"\'x');
    if (probe !== "&amp;&lt;&gt;&quot;&#39;x") escBad = `5 字符转义行为漂移: ${probe}`;
    if (esc(undefined) !== "") escBad = escBad || `空兜底行为漂移: ${String(esc(undefined))}`;
  } catch (e) {
    escBad = `escapeHtml 提取失败: ${e.message}`;
  }
ok("S3 index escapeHtml escapes five chars", escBad === "", escBad);

// r83: 站页 charset 全页守卫 + trip.js innerHTML sanitize 守卫（r82 分工补全）。
// A 面：九页 html（readdirSync 全 .html，r78/r79 清单化惯例）缺 <meta charset>
// 后浏览器按默认编码解析，中文标题/正文全页乱码编译期无感（sitemap.xml 的
// encoding="UTF-8" r32 已咬，html 侧无人咬）。B 面：trip.js 正文唯一大插值
// 入口 contentContainer.innerHTML 必须经 DOMPurify.sanitize(（带开括号防
// DOMPurify.sanitized 子串误吃）——r82 只咬 index.js escapeHtml 转义行为，
// 站页正文守卫此前仅注释在档；纯字面量赋值（加载占位 img）豁免，index.js
// 列表卡走 escapeHtml 契约不在此面
const siteHtmlFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html"));
// r155: charset 值面收紧——原断言只咬 <meta charset 存在性，值漂成 gbk/
// ISO-8859-1 时浏览器按错码解析 UTF-8 正文全页乱码，存在性面照绿。值面正则不
// 锚 meta 前缀（http-equiv content="...; charset=UTF-8" 同为合法声明形态，容忍
// 型不假红），只锁 utf-8 值（大小写容忍——"UTF-8"/"utf-8" 语义等价）
const charsetBad = siteHtmlFiles.map((f) => {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  if (!/<meta\s+charset/i.test(src)) return `${f} missing <meta charset>`;
  if (!/charset\s*=\s*["']?utf-8["']?/i.test(src)) return `${f} charset 非 utf-8`;
  return null;
}).filter(Boolean);
ok("S3 site html pages declare meta charset", charsetBad.length === 0, charsetBad.join(", "));
// r155: viewport 存在面——缺则移动端按 980px 默认视口缩渲染，正文缩成微缩字
// （手机看文章是核心消费场景），桌面无感编译期无断言。九页 html（readdirSync
// 全 .html，r78/r79 清单化惯例）逐页咬，值面不锁（content 数值随设计迭代）
const viewportBad = siteHtmlFiles.filter(
  (f) => !/<meta\s+name="viewport"/i.test(fs.readFileSync(path.join(ROOT, f), "utf8")),
);
ok("S3 site html pages declare meta viewport", viewportBad.length === 0, viewportBad.join(", ") + " missing <meta viewport>");
// r156: lang 值面——缺 lang 或漂成 en 时读屏器用英文音素朗读中文正文（整段听不懂）、
// Chrome 对中文站误弹"翻译此页"、搜索引擎错分类页面语言，全页渲染照常编译期无感。
// 同 r155 九页 readdirSync 清单逐页咬；值面锁 zh 族（zh-CN/zh-cn/zh-Hans 语义等价，
// BCP47 大小写不敏感，容忍型不假红——EQ 探针自证），不锁具体子标签（地区/文字
// 标签随收录扩展合法），属性序与引号形态容忍
const langBad = siteHtmlFiles.map((f) => {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  if (!/<html\b[^>]*\blang\s*=/i.test(src)) return `${f} <html> missing lang`;
  if (!/<html\b[^>]*\blang\s*=\s*(["'])zh[^"']*\1/i.test(src)) return `${f} lang 非 zh 族`;
  return null;
}).filter(Boolean);
ok("S3 site html pages declare html lang zh", langBad.length === 0, langBad.join(", "));

// r165: 九页 html 吞块级结构坏——html 整文件结构轴无人咬（r155/156/160 值/编码
// 轴、r83/r79 id 契约轴、r31 og 值面轴、r164 良构词 grep 全命中他文件均不咬
// html 结构，Why-3 复查实证）。三形态浏览器零容错：
// ① `<!--` 未闭合 → 其后全文进 comment token（r161 css 注释吞块同型），index.html
//    两处注释是既有锚点面，手工编辑漏 `-->` 时 body/卡片容器消失整页空白；
// ② `<script>` 缺 `</script>` → 其后全文进脚本体 SyntaxError，trip.js/index.js
//    全挂（trip 壳页 3 script、index 1 script）；`<style>` 同型 raw-text 解析
//    （现无 style，手工加内联 style 合法，漂移形态=加了漏闭合）；
// ③ DOCTYPE 缺失或漂位（前面有任何内容即非首 token）→ 怪异模式渲染，盒模型/
//    图片基线/表格宽度全漂。普通标签（div/p/header）配平豁免不咬——HTML5 纠错
//    解析自动补全/交叉嵌套容错（与 r164 sitemap XML 严格解析不同族），咬必假红；
//    三吞块形态是 raw-text/CDATA 特殊解析态浏览器不纠错才入咬。
// 机制：BOM 剥除后 ①DOCTYPE 锚文件头（大小写容忍——`<!DOCTYPE html>`/`<!doctype
//    html>` 语义等价）②剥成对完整注释（非贪婪）后残留 `<!--` 即未闭合态③对剥
//    注释后源开闭计数配平 script/style（\b 防前缀词；计数容忍注释内合法提及，
//    EQ 自证）。r155 siteHtmlFiles 清单（增删页自动跟随）
const htmlStructBad = siteHtmlFiles.map((f) => {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8").replace(/^\uFEFF/, "");
  if (!/^<!doctype html>/i.test(src)) return `${f} DOCTYPE 缺/漂位（怪异模式）`;
  const noComment = src.replace(/<!--[\s\S]*?-->/g, "");
  if (noComment.includes("<!--")) return `${f} 注释未闭合`;
  for (const t of ["script", "style"]) {
    const open = (noComment.match(new RegExp(`<${t}\\b`, "gi")) || []).length;
    const close = (noComment.match(new RegExp(`</${t}\\b`, "gi")) || []).length;
    if (open !== close) return `${f} <${t}> 开闭不配平 (${open}/${close})`;
  }
  return null;
}).filter(Boolean);
ok("S3 site html structure intact", htmlStructBad.length === 0, htmlStructBad.join(" | "));

const tripSrc = fs.readFileSync(path.join(ROOT, "trip.js"), "utf8");
const unsanitizedAssign = [...tripSrc.matchAll(/(\S[\w.]*)\s*\.innerHTML\s*=\s*(.+)/g)].filter(
  ([, , rhs]) => !/^\s*['"`]/.test(rhs) && !rhs.includes("DOMPurify.sanitize("),
);
ok(
  "S3 trip innerHTML assignments sanitized",
  unsanitizedAssign.length === 0,
  unsanitizedAssign.map(([, target, rhs]) => `${target}.innerHTML = ${rhs.slice(0, 48)}`).join(" | ") || "empty",
);

// r84: index.js 列表排序行为级对账（站页主页时间倒序消费面）。
// index.js 以 (b.date||'').localeCompare(a.date||'') 内联比较器把 config.trips
// 倒序渲染：a/b 对调后主页最旧在前（产品语义反转）、|| '' 兜底删除后缺 date 项
// localeCompare(undefined) 抛异常静默落 catch 空态——编译期无感（r58 只咬 config
// date 格式、r63 只咬键集、r32 lastmod 只咬 sitemap 值面、gate 1229 行 sort 是
// gate 自身统计逻辑非对账——消费侧排序行为唯本断言咬）。行为级：提取排序行在
// gate 内 eval 实跑用例（r82 escapeHtml 同族），替换 config.trips 为测试数组——
// 倒序用例 {2024-01-01,2025-01-01,2024-06-01} 期望 id 序 [2,3,1]（a/b 任一对调
// 行为必变），缺 date 项兜底不抛（|| 删除即炸）
const tripSortLine = idxSrc.match(/const trips = \(config\.trips \|\| \[\]\)\.slice\(\)\.sort\([^;]*\);/);
let sortBad = "";
if (!tripSortLine) sortBad = "排序行未匹配";
else
  try {
    const testArr = "[{date:'2024-01-01',id:1},{date:'2025-01-01',id:2},{date:'2024-06-01',id:3},{id:4}]";
    const expr = tripSortLine[0].replace(/^const trips = /, "").replace(/;$/, "").replace("config.trips", testArr);
    const got = eval("(" + expr + ")").map((t) => t.id);
    // 倒序断言只锁有 date 三项的相对序；{id:4} 缺 date 项仅验证兜底不抛（'' 排序位不赌）
    if (got.length !== 4 || got.slice(0, 3).join(",") !== "2,3,1")
      sortBad = `倒序行为漂移: ${JSON.stringify(got)} 前三期望 [2,3,1]`;
  } catch (e) {
    sortBad = `排序 eval 异常: ${e.message}`;
  }
ok("S3 index trip sort newest-first", sortBad === "", sortBad);

// r85: trip.js wrapFigures 图片转 figure 行为级对账（站页正文渲染转换链）。
// loadMarkdown 把 marked.parse+标题升级后的 html 经 wrapFigures 再 sanitize 后
// 插正文——r83 只咬「innerHTML 必经 DOMPurify.sanitize」，wrapFigures 转换行为
// 无人咬：正则 \s* 删掉后 <p> <img 带空格段不再包 figure（图注样式静默退化）、
// figcaption 三元空 alt 分支删掉后空图注产出空 <figcaption></figcaption> 节点、
// /g 标记丢失后多图只包首个——编译期无感（r50 只咬 data-markdown 数据源自引用、
// S1 只咬 md 媒体磁盘面、r83 只咬 sanitize 守卫——转换行为唯本断言咬）。行为级：
// 提取函数体（function wrapFigures 全文件 1 次唯一锚，到首个顶层 4 空格 \n    }
// 闭花括号——函数体内 8+ 空格缩进不碰撞），gate 内 eval 实跑（严格模式 ESM 用
// eval(body+";wrapFigures") 末尾表达式带函数出作用域，r82/r84 同族），五用例
// 对账：正常图注包 figure+figcaption、空 alt 只包 figure 无 figcaption、行内图
// 原样通过（仅独立成段）、<p> <img 带空格段仍包（\s* 面）、双图逐个（/g 面）
let wrapBad = "";
const wrapFn = tripSrc.match(/function wrapFigures\(html\) \{[\s\S]*?\n    \}/);
if (!wrapFn) wrapBad = "wrapFigures 函数体未匹配";
else
  try {
    const wrap = eval(wrapFn[0] + "\n;wrapFigures");
    const cases = [
      ['<p><img src="a.jpg" alt="图注"></p>', '<figure><img src="a.jpg" alt="图注"><figcaption>图注</figcaption></figure>'],
      ['<p><img src="a.jpg" alt=""></p>', '<figure><img src="a.jpg" alt=""></figure>'],
      ['<p>文字<img src="a.jpg" alt="x"></p>', '<p>文字<img src="a.jpg" alt="x"></p>'],
      ['<p> <img src="a.jpg" alt="x"> </p>', '<figure><img src="a.jpg" alt="x"><figcaption>x</figcaption></figure>'],
      ['<p><img src="a.jpg" alt="A"></p><p><img src="b.jpg" alt="B"></p>', '<figure><img src="a.jpg" alt="A"><figcaption>A</figcaption></figure><figure><img src="b.jpg" alt="B"><figcaption>B</figcaption></figure>'],
    ];
    for (let i = 0; i < cases.length; i++) {
      const got = wrap(cases[i][0]);
      if (got !== cases[i][1]) {
        wrapBad = `wrapFigures 行为漂移 用例${i + 1}: got=${JSON.stringify(got)} 期望=${JSON.stringify(cases[i][1])}`;
        break;
      }
    }
  } catch (e) {
    wrapBad = `wrapFigures eval 异常: ${e.message}`;
  }
ok("S3 trip wrapFigures wraps standalone images", wrapBad === "", wrapBad);

// r86: trip.js 标题降级替换 h1-5→h2-6 行为级对账（站页正文标题层级映射链）。
// loadMarkdown 在 marked.parse 后、wrapFigures 前把 h1-5 整体 +1 降一级——
// html 模板只有 h1 作文章标题位、正文最高标题须从 h2 起。正则 [1-5] 扩到
// [1-6] 后 h6 也被吃升成 h7（HTML 无此标签、css h2-h6 样式链外裸渲染）、
// 闭标签捕获 (\/?) 删掉后 </h2> 不随升级（开 h3 闭 h2 开闭不匹配、浏览器
// 解析器静默纠错结构乱）、${attrs} 删掉后 id/class 锚点丢（文内跳转/#锚
// 失效）——编译期无感（r74 只咬模板注入 h1 静态值面、r69 只咬 md blocks
// h1 序数据面、r85 只咬 wrapFigures 图包面——运行时层级映射唯本断言咬）。
// 行为级：提取替换语句（html = html.replace( 全文件 1 次唯一锚——58 行是
// markdownText.replace 不撞前缀），eval 改装为函数实跑，三用例对账：五级
// 链各 +1 含 h5→h6 闭环、闭标签同步+attrs 保留+h6 边界豁免（与探针失效
// 态单行实测同串）、空属性形态升级。
let upgBad = "";
const upgSeg = tripSrc.match(/html = html\.replace\([\s\S]*?\);/);
if (!upgSeg) upgBad = "标题升级语句未匹配";
else
  try {
    const upgrade = eval(
      "((html) => " + upgSeg[0].replace(/^html = /, "").replace(/\);$/, ")") + ")"
    );
    const cases = [
      ["<h1>A</h1><h2>B</h2><h3>C</h3><h4>D</h4><h5>E</h5>",
       "<h2>A</h2><h3>B</h3><h4>C</h4><h5>D</h5><h6>E</h6>"],
      ['<h2 id="a">章</h2><h6>条</h6><h5>b</h5>',
       '<h3 id="a">章</h3><h6>条</h6><h6>b</h6>'],
      ["<h2>x</h2>", "<h3>x</h3>"],
    ];
    for (let i = 0; i < cases.length; i++) {
      const got = upgrade(cases[i][0]);
      if (got !== cases[i][1]) {
        upgBad = `标题升级行为漂移 用例${i + 1}: got=${JSON.stringify(got)} 期望=${JSON.stringify(cases[i][1])}`;
        break;
      }
    }
  } catch (e) {
    upgBad = `标题升级 eval 异常: ${e.message}`;
  }
ok("S3 trip heading levels shifted +1", upgBad === "", upgBad);

// r87: trip.js front-matter 剥离行为级对账（站页正文渲染转换链最上游）。
// loadMarkdown 拿到 md 文本先剥 front-matter（元数据由 create_trip.py 生成到
// 页面头部，正文不该带 yaml 块）——正则丢 \uFEFF? 后带 BOM 文件整段残留
// （yaml 进正文顶）、[\s\S]*? 改 .* 后多行 front-martment 不剥（. 不跨行整段
// 残留）、尾 \n---\s*\n 漂移后残留首空行——编译期无感（r60 只咬 front-matter
// 键集数据面、r50 只咬 data-markdown 数据源自引用、S1 只咬 md 媒体磁盘面——
// 运行时剥离行为唯本断言咬）。行为级：提取剥离语句（const content =
// markdownText.replace( 全文件 1 次唯一锚），eval 改装为函数实跑，四用例
// 对账：正常剥、BOM 容忍剥、无 front-matter 原样通过、首行 --- 带空格剥。
let fmBad = "";
const fmSeg = tripSrc.match(/const content = markdownText\.replace\([^\n]*\);/);
if (!fmSeg) fmBad = "front-matter 剥离语句未匹配";
else
  try {
    const stripFm = eval(
      "((markdownText) => " + fmSeg[0].replace(/^const content = /, "").replace(/;$/, "") + ")"
    );
    const cases = [
      ["---\ntitle: x\ndate: 2024-01-01\n---\n正文", "正文"],
      ["\uFEFF---\ntitle: x\n---\n正文", "正文"],
      ["正文", "正文"],
      ["---  \nt: 1\n---\n正文", "正文"],
    ];
    for (let i = 0; i < cases.length; i++) {
      const got = stripFm(cases[i][0]);
      if (got !== cases[i][1]) {
        fmBad = `front-matter 剥离行为漂移 用例${i + 1}: got=${JSON.stringify(got)} 期望=${JSON.stringify(cases[i][1])}`;
        break;
      }
    }
  } catch (e) {
    fmBad = `front-matter 剥离 eval 异常: ${e.message}`;
  }
ok("S3 trip front-matter stripped", fmBad === "", fmBad);

// r157: 根目录 md 正文编码面——trip.js fetch tripN.md 后 Pages 按声明编码
// utf-8 解码，文件被 Windows 编辑器误存 GBK/ANSI 时非法字节全篇替换 U+FFFD
// 乱码（中文站致命消费面），html charset=r155 咬了页面壳但 md 侧 fetch 面
// 无人咬（r87 剥离行为级对账不读磁盘、4026 引用实存只咬存在性、r153 只咬
// 媒体魔数）。根 .md readdirSync 清单逐文件严格解码（TextDecoder fatal），
// BOM 是合法 UTF-8 且 trip.js 剥离已容忍（r87 用例 2）——容忍型不锁（EQ 探
// 针自证），只咬非法字节序列
const rootMdFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith(".md"));
const mdUtf8Dec = new TextDecoder("utf-8", { fatal: true });
const mdEncBad = rootMdFiles.filter((f) => {
  try {
    mdUtf8Dec.decode(fs.readFileSync(path.join(ROOT, f)));
    return false;
  } catch {
    return true;
  }
});
ok("S3 root md files strict utf-8", mdEncBad.length === 0, mdEncBad.join(", ") + " 非法 UTF-8");

// r160: 站页 html 实际字节编码面（r157 机制第 2 族）——浏览器按 charset=utf-8
// （r155 已咬声明值面）解码 html 字节，手维护页（index/404，rebuild 永不重建）
// 或壳页被 Windows 编辑器误存 GBK/ANSI 时全页 U+FFFD 乱码且编译期无感：
// rebuild-site 触发面不含 trip*.html、404/index 不在重建清单（管线兜底不覆盖），
// r48 parity 只对账 md↔js 媒体 basename（ASCII 路径 GBK 存储不漂）、r157 清单
// 只收 .md——html 中文正文字节无人咬。九页 readdirSync 清单逐文件严格解码
// （同 r157，复用同一 fatal 解码器），BOM 合法容忍（EQ 探针自证），只咬非法
// 字节序列
const htmlEncBad = siteHtmlFiles.filter((f) => {
  try {
    mdUtf8Dec.decode(fs.readFileSync(path.join(ROOT, f)));
    return false;
  } catch {
    return true;
  }
});
ok("S3 site html files strict utf-8", htmlEncBad.length === 0, htmlEncBad.join(", ") + " 非法 UTF-8");

// r88: 站页 index.js stat-places 地点去重统计行为级对账（首页「N 个地方」口径）。
// 首页头部统计由 location 前缀（· 分隔前半段国家/地区）去重推导：split 分隔符
// 漂移（'·' 写成 '、'）后同国多市整串不归并统计虚高、.trim() 删后前导空格变体
// 不归并虚高、filter(Boolean) 删后缺 location 项空串计入虚高——数字直接挂首页
// 头部，编译期无感（1136 行只咬 id 词汇在档、1387 行起 r77 只锁 published→
// vocabulary 数据词汇单方向且同公式读 config 数据非运行时、r84 只咬 trips 排序
// 行为、r82 只咬 escapeHtml 转义——统计推导行为唯本断言咬）。行为级：提取 stat-places 赋值表达式（stat-places 在
// index.js 源码 getElementById 引用 1 次唯一锚），eval 改装为函数实跑，三用例
// 对账：同国多市归并+空串不计、前导空格 trim 归并、空列表归零（失效态三形态
// 单行实测产出 3/2/3 vs 基线 2/1/0 后落用例）。
let statBad = "";
const statSeg = idxSrc.match(/document\.getElementById\('stat-places'\)\.textContent\s*=\s*[\s\S]*?\.size;/);
if (!statSeg) statBad = "stat-places 统计语句未匹配";
else
  try {
    const dedup = eval(
      "((trips) => " +
        statSeg[0].replace(/document\.getElementById\('stat-places'\)\.textContent\s*=\s*/, "").replace(/;$/, "") +
      ")"
    );
    const cases = [
      [[{ location: "中国·云南" }, { location: "中国·四川" }, { location: "日本·京都" }, { location: "" }], 2],
      [[{ location: " 中国·云南" }, { location: "中国·四川" }], 1],
      [[], 0],
    ];
    for (let i = 0; i < cases.length; i++) {
      const got = dedup(cases[i][0]);
      if (got !== cases[i][1]) {
        statBad = `stat-places 统计行为漂移 用例${i + 1}: got=${got} 期望=${cases[i][1]}`;
        break;
      }
    }
  } catch (e) {
    statBad = `stat-places 统计 eval 异常: ${e.message}`;
  }
ok("S3 index stat-places dedup count", statBad === "", statBad);

// r89: 小程序首页 countryCount 国家去重统计行为级对账 + wxml 统计行词汇对称补齐
// （r9xx stayDays wiring 当年只收 stayDays 一项的分工补全，r83 先例）。首页头部
// 「N 个国家」由 visited country 结构化字段 Set 去重推导：filter(Boolean) 删后
// 空 country 项计入虚高、(c)=>c.country 属性丢（写 c）后对象引用进 Set 全不归并
// 虚高、判空口径收窄（x!==undefined 不剔空串）后空串计入——数字挂首页头部统计
// 行，编译期无感（1007 行 stayDays wiring 只咬 stayDays 字面正则、1387 行 r77
// 只锁 config 数据词汇单方向非本页运行时、1013 行 wxml 只咬 stayDays 段——
// countryCount 推导与 cityCount/countryCount wxml 词汇唯本双断言咬）。行为级：
// 提取 countryCount 赋值行（setData 字面量内 countryCount: new Set 1 次唯一锚，
// map 参数 [^)]* 放宽容忍等价改写——负控不假红的关键），eval 改装为函数实跑，
// 三用例对账：同国归并+空串不计、多篇同国归并、空列表归零（失效态三形态单行
// 实测产出 3/4/3 vs 基线 2/1/0 后落用例）。
let mpCcBad = "";
const mpCcSeg = js.match(/countryCount:\s*new Set\(visited\.map\([^)]*\)[\s\S]*?\.size/);
if (!mpCcSeg) mpCcBad = "countryCount 统计语句未匹配";
else
  try {
    const mpDedup = eval(
      "((visited) => " +
        mpCcSeg[0].replace(/^countryCount:\s*/, "") +
      ")"
    );
    const ccCases = [
      [[{ country: "中国" }, { country: "越南" }, { country: "中国" }, { country: "" }], 2],
      [[{ country: "日本" }, { country: "日本" }], 1],
      [[], 0],
    ];
    for (let i = 0; i < ccCases.length; i++) {
      const got = mpDedup(ccCases[i][0]);
      if (got !== ccCases[i][1]) {
        mpCcBad = `countryCount 统计行为漂移 用例${i + 1}: got=${got} 期望=${ccCases[i][1]}`;
        break;
      }
    }
  } catch (e) {
    mpCcBad = `countryCount 统计 eval 异常: ${e.message}`;
  }
ok("S3 mp countryCount dedup count", mpCcBad === "", mpCcBad);
ok(
  "S3 mp wxml stats city/country words",
  wxml.includes("{{cityCount}}") && wxml.includes("{{countryCount}}") &&
    wxml.includes("座城市") && wxml.includes("个国家")
);

// r90: 站页 index.js trip-card 装配行为级对账（站页首页列表卡 HTML 唯一装配点）。
// list.innerHTML = trips.map(...) 是首页每张卡的 HTML 唯一装配点：cover 三元条件
// 漂移（恒真）后无封面卡被塞 <img src="undefined"> 脏块、trip.link || '#' 兜底删
// 后无链接卡 href="undefined"（浏览器按相对 URL 解析跳转断链）、spots .join('')
// 丢参后 <span> 间逗号介入（默认逗号 join）——编译期无感（r82 只咬 escapeHtml 函
// 数五字符转义、r83 只咬 charset 数据面+trip.js sanitize 守卫、r84 只咬排序行为、
// r88 只咬 stat-places 统计——卡片装配行为唯本断言咬）。行为级：提取装配语句
// （list.innerHTML 起点锚 1 次唯一，</article>`; 唯一收口，外层 join 兜底 80 字
// 符界防 line 27 spots join 提前截断），eval 改装为函数（剥 list.innerHTML = 前
// 缀、剥尾分号、包 (trips) =>，escapeHtml 由 r82 已提取 escDef 同源注入 eval 作
// 用域），gate 内实跑四卡用例：全量卡（img/href/转义/spots 相邻无逗号）、无封面
// 卡（trip-cover 全文恰 1 次）、无链接卡（href="#" 恰 2 次）、无 spots 卡（空
// spot-tags），另加 undefined 零泄漏总守卫，任一漂移报文带 got 直指，提取失败/
// eval 异常 try/catch 转 cardBad 直指。
let cardBad = "";
const cardSeg = idxSrc.match(/list\.innerHTML = trips\.map\([\s\S]*?<\/article>`;[\s\S]{0,80}?\.join\(''\);/);
if (!cardSeg) cardBad = "trip-card 装配语句未匹配";
else
  try {
    const escSrc = escDef[0].replace(/^const escapeHtml = /, "").replace(/;$/, "");
    const cardFn = eval(
      "const escapeHtml = (" + escSrc + "); ((trips) => " +
        cardSeg[0].replace("list.innerHTML = ", "").replace(/;$/, "") +
      ")"
    );
    const out = cardFn([
      { cover: "c.jpg", title: "T<i>", link: "t1.html", location: "国·市", date: "2026-01-01", excerpt: "摘要", spots: ["食", "宿"] },
      { title: "无封面", link: "t2.html", location: "L", date: "d", excerpt: "e", spots: [] },
      { title: "无链接", location: "L", date: "d", excerpt: "e", spots: ["a"] },
      { title: "无打卡", link: "t.html", location: "L", date: "d", excerpt: "e" },
    ]);
    const covers = (out.match(/trip-cover/g) || []).length;
    const hashes = (out.match(/href="#"/g) || []).length;
    let msg = "";
    if (!out.includes('<img src="c.jpg"')) msg = "用例1 cover img 丢失: " + out.slice(0, 120);
    else if (!out.includes('href="t1.html"')) msg = "用例1 link 丢失: " + out.slice(0, 120);
    else if (!out.includes("T&lt;i&gt;")) msg = "用例1 title 转义丢失: " + out.slice(0, 160);
    else if (!out.includes("</span><span>")) msg = "spots join 丢参逗号介入: " + out.slice(out.indexOf("spot-tags") - 10, out.indexOf("spot-tags") + 70);
    else if (covers !== 1) msg = `cover 三元漂移: trip-cover x${covers} 期望 1`;
    else if (hashes !== 2) msg = `link 兜底漂移: href="#" x${hashes} 期望 2`;
    else if (!out.includes('<div class="spot-tags"></div>')) msg = "用例4 空 spots 漂移: " + out.slice(out.lastIndexOf("spot-tags") - 10, out.lastIndexOf("spot-tags") + 70);
    else if (out.includes("undefined")) msg = "undefined 泄漏: " + out.slice(out.indexOf("undefined") - 60, out.indexOf("undefined") + 20);
    if (msg) cardBad = msg;
  } catch (e) {
    cardBad = `trip-card 装配 eval 异常: ${e.message}`;
  }
ok("S3 index trip-card assembly", cardBad === "", cardBad);

// r91: 站页 index.js fetch 失败 catch→emptyTip 错误反馈行为级对账（站页首页错误
// 路径唯一用户可见出口）。catch 块是 trips.json 加载失败时唯一用户可见反馈：
// emptyTip.hidden = false 删后错误时提示不显（用户白屏不知出错）、'手帖列表加载
// 失败：' 前缀丢后文案裸 err.message（用户不知是列表加载挂了）——编译期无感
// （r82 只咬 escapeHtml 转义、r83 只咬 charset/sanitize 守卫、r84 只咬排序、
// r88 只咬 stat-places、r90 只咬卡片装配——错误反馈路径唯本断言咬）。行为级：
// 提取 catch 块体（} catch (err) { 起点锚 1 次唯一、err.message 后 [^;]*; 到
// 行尾收口——行尾等价变体（; / ); / 模板串尾）全容纳；收口锚不可换
// console.error(err);：console 行是 catch 块首行（43/44），懒惰 match 首行即
// 收口致提取体只剩一行；err.message 收口体含 console.error+hidden+textContent
// 三行完整，eval 改装为函数（参数名 emptyTip 与函数体引用同名——r87 误命名教训，
// console.error 行替换为 ; 静音 node 噪音不涉行为对账对象、剥尾分号、
// 包 (emptyTip, err) =>），gate 内实跑：mock tip {hidden:true} + err，断言 hidden 显 +
// 文案=前缀+message 全串，任一漂移报文带 got 直指，提取失败/eval 异常 try/catch
// 转 catchTipBad 直指。
let catchTipBad = "";
const catchSeg = idxSrc.match(/\} catch \(err\) \{[\s\S]*?err\.message[^;]*;/);
if (!catchSeg) catchTipBad = "catch 错误反馈块未匹配";
else
  try {
    const catchFn = eval(
      "((emptyTip, err) => {" +
        catchSeg[0].slice(15).replace("console.error(err);", ";").replace(/;$/, "") +
      "})"
    );
    const tip = { hidden: true, textContent: "" };
    catchFn(tip, new Error("boom"));
    if (tip.hidden !== false) catchTipBad = "hidden 未显: " + JSON.stringify(tip);
    else if (tip.textContent !== "手帖列表加载失败：boom") catchTipBad = "文案漂移: " + JSON.stringify(tip.textContent);
  } catch (e) {
    catchTipBad = `catch 错误反馈 eval 异常: ${e.message}`;
  }
ok("S3 index catch emptyTip feedback", catchTipBad === "", catchTipBad);

// r113: 站页 index.js 空列表分支 empty-trips 提示行为级对账（成功路径零数据的唯一
// 用户可见出口）。if (!trips.length) 分支是 trips.json 拉到但数组为空时首页唯一
// 反馈：emptyTip.hidden = false 删后空配置页零提示（tip 恒 hidden、卡片列表空——
// 用户白屏不知是空还是挂）、条件反转则非空配置直接早退（首页卡片永不渲染、灾难
// 可见面）、false 字面量漂移（如串 "false"）真实 DOM 赋真值强制 hidden——编译期
// 无感（r91 只咬 catch 错误反馈面 hidden+错误前缀文案、r88 只咬 stat-places、
// r90 只咬卡片装配——空列表成功路径唯本断言咬）。行为级双态对账：case1 空数组
// →hidden 显形且 textContent 不写（默认文案「手帖还在路上……」留 HTML 原文——
// 有人把 catch 的 textContent 写法抄进本分支即红）、case2 非空数组→零写不动
// （hidden 恒 true）。机制：头锚 if (!trips.length) { split 计数=1 唯一性先证、
// 行尾 String.fromCharCode(10) 收口（r105 教训零反斜杠）、体特征 startsWith(头锚)
// 结构先证防提空行（不与行为字面量同串——r113 探针实锤：includes("emptyTip.hidden
// = false") 体特征与 A/C/D 变异面同串必被打掉，红走锚面假红非行为面），eval 改装
// (emptyTip, trips) => { 行体 }（两自由变量参数遮蔽），
// mock tip {hidden:true, textContent:默认文案}，gate 内实跑双态 JSON.stringify
// 全串比对，任一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转 emptyTipBad
// 直指。锚纪律（[[anchor-count-extraction-only]]）：头锚+行尾+体特征三元组，
// 体内行不设字面锚——行为由双态序列咬。
let emptyTipBad = "";
try {
  const etH = "if (!trips.length) {";
  if (idxSrc.split(etH).length - 1 !== 1) throw new Error("空列表分支头不唯一");
  const etI = idxSrc.indexOf(etH);
  const etNL = String.fromCharCode(10);
  const etJ = idxSrc.indexOf(etNL, etI);
  if (etJ < 0) throw new Error("空列表分支行尾未找到");
  const etLine = idxSrc.slice(etI, etJ).trim();
  if (!etLine.startsWith(etH)) throw new Error("空列表分支体特征缺失");
  const etF = eval("((emptyTip, trips) => { " + etLine + " })");
  const t1 = { hidden: true, textContent: "手帖还在路上……" };
  etF(t1, []);
  const t2 = { hidden: true, textContent: "手帖还在路上……" };
  etF(t2, [{ title: "x" }]);
  const got = JSON.stringify(t1) + "|" + JSON.stringify(t2);
  if (got !== '{"hidden":false,"textContent":"手帖还在路上……"}|{"hidden":true,"textContent":"手帖还在路上……"}') {
    emptyTipBad = "空列表提示漂移: " + got;
  }
} catch (e) {
  emptyTipBad = "空列表分支 eval 异常: " + e.message;
}
ok("S3 index empty-trips tip", emptyTipBad === "", emptyTipBad);

// r114: 站页 index.js stat-trips 计数行行为级对账（首页页头「N 篇手帖」唯一写
// 出口）。document.getElementById('stat-trips').textContent = trips.length 是
// 页头计数唯一赋值：赋值表达式删则计数恒初值（页头显「0 篇手帖」而卡片列表照
// 渲染——计数与列表矛盾面）、换源 ±1 则 off-by-one（3 篇显 4/2 篇）、——编译期
// 无感（r88 只咬 stat-places 去重面（Set 去重表达式）、r113 只咬空列表分支、
// r90 只咬卡片装配——stat-trips 直通行唯本断言咬）。机制：头锚
// document.getElementById('stat-trips') split 计数=1 唯一性先证、行尾
// String.fromCharCode(10) 收口（r105 教训零反斜杠）、体特征 startsWith(头锚)
// 结构先证（r113 实锤：体特征不与行为字面量同串），eval 改装
// (document, trips) => { 行体 }（两自由变量参数遮蔽），mock doc getElementById
// 按 id 建记录 {textContent:"0"}，gate 内实跑单态 3 元素数组全串比对
// {"stat-trips":{"textContent":3}}（键序按 mock 创建序确定），任一漂移报文带
// got 直指，提取失败/eval 异常 try/catch 转 statTripsBad 直指。锚纪律
// （[[anchor-count-extraction-only]]）：头锚+行尾+体特征三元组，体内行不设
// 字面锚——行为由 mock 记录咬。
let statTripsBad = "";
try {
  const stH = "document.getElementById('stat-trips')";
  if (idxSrc.split(stH).length - 1 !== 1) throw new Error("stat-trips 头不唯一");
  const stI = idxSrc.indexOf(stH);
  const stNL = String.fromCharCode(10);
  const stJ = idxSrc.indexOf(stNL, stI);
  if (stJ < 0) throw new Error("stat-trips 行尾未找到");
  const stLine = idxSrc.slice(stI, stJ).trim();
  if (!stLine.startsWith(stH)) throw new Error("stat-trips 体特征缺失");
  const stF = eval("((document, trips) => { " + stLine + " })");
  const stEls = {};
  const stDoc = { getElementById: (id) => (stEls[id] = stEls[id] || { textContent: "0" }) };
  stF(stDoc, [{ title: "a" }, { title: "b" }, { title: "c" }]);
  if (JSON.stringify(stEls) !== '{"stat-trips":{"textContent":3}}') {
    statTripsBad = "页头计数漂移: " + JSON.stringify(stEls);
  }
} catch (e) {
  statTripsBad = "stat-trips eval 异常: " + e.message;
}
ok("S3 index stat-trips count", statTripsBad === "", statTripsBad);

// r115: 站页 index.js !response.ok 守卫行行为级对账（trips-config.json 加载
// 失败报文唯一出口，r91 catch emptyTip 反馈面/r113 空列表分支/r114 stat-trips
// 计数之上的取数失败面兑现）。if (!response.ok) throw new Error(...) 是非 2xx
// 响应的唯一守卫：throw 删则 404 穿透到 response.json() 抛裸 JSON 解析错（用户
// 不知哪步坏了）、报文漂移则错误文案不再是可辨识的配置失败面、换源 statusText
// 则报文随服务端波动——编译期无感（r91 只咬 catch 的 emptyTip 写出、r113 只咬
// 空列表分支——守卫行唯本断言咬）。机制：头锚 if (!response.ok) split 计数=1
// 唯一性先证、行尾 String.fromCharCode(10) 收口（r105 教训零反斜杠）、体特征
// startsWith(头锚) 结构先证（r113 实锤：体特征不与行为字面量同串），eval 改装
// (response) => { 行体 }（参数遮蔽），gate 内实跑双态全串比对
// ok:true→no-throw|ok:false→THROW:trips-config.json 加载失败，任一漂移报文带
// got 直指，提取失败/eval 异常 try/catch 转 fetchFailBad 直指。锚纪律
// （[[anchor-count-extraction-only]]）：头锚+行尾+体特征三元组，体内行不设
// 字面锚——行为由双态冻结咬。
let fetchFailBad = "";
try {
  const ffH = "if (!response.ok)";
  if (idxSrc.split(ffH).length - 1 !== 1) throw new Error("守卫头不唯一");
  const ffI = idxSrc.indexOf(ffH);
  const ffNL = String.fromCharCode(10);
  const ffJ = idxSrc.indexOf(ffNL, ffI);
  if (ffJ < 0) throw new Error("守卫行行尾未找到");
  const ffLine = idxSrc.slice(ffI, ffJ).trim();
  if (!ffLine.startsWith(ffH)) throw new Error("守卫行体特征缺失");
  const ffF = eval("((response) => { " + ffLine + " })");
  let ff1 = "no-throw";
  try { ffF({ ok: true }); } catch (e) { ff1 = "THROW:" + e.message; }
  let ff2 = "no-throw";
  try { ffF({ ok: false }); } catch (e) { ff2 = "THROW:" + e.message; }
  if (ff1 + "|" + ff2 !== "no-throw|THROW:trips-config.json 加载失败") {
    fetchFailBad = "加载失败守卫漂移: " + ff1 + "|" + ff2;
  }
} catch (e) {
  fetchFailBad = "fetch-fail eval 异常: " + e.message;
}
ok("S3 index fetch-fail throw", fetchFailBad === "", fetchFailBad);

// r116: 站页 index.js loadTrips() 自启动调用行为级对账（首页数据管线唯一触发
// 口，r111 站端 trip.js IIFE 触发链的 index.js 姊妹面）。loadTrips(); 是整条
// 首页管线（fetch→守卫→排序→计数→卡片→空态/错误态）的唯一调用：删则管线永不
// 启动（零数据零报错——r91/r113 错误面也不显，因为 fetch 根本没发）、行内重复
// 则管线跑两遍（双 fetch 竞态）——编译期无感（r111 只咬站端 trip.js 触发链、
// gate 内 loadTrips 仅静态契约 includes——函数定义在场即过，调用行删除也绿灯）
// 。机制：头锚 loadTrips(); split 计数先证（行 8 函数定义 loadTrips() { 无分
// 号不撞、唯调用行 1x）、行尾 String.fromCharCode(10) 收口（r105 教训零反斜
// 杠）、体特征 startsWith(头锚) 结构先证，eval 改装 (loadTrips) => { 行体 }
// （参数遮蔽），mock 计数器 gate 内实跑单态断言 called === 1，漂移报文带 got
// 直指，提取失败/eval 异常 try/catch 转 bootBad 直指。锚纪律
// （[[anchor-count-extraction-only]]）：头锚+行尾+体特征三元组，体内行不设
// 字面锚——行为由 mock 计数咬。A/B 锚面红系 r113-B 先例（被咬字面量本身在头
// 锚内——调用即锚，删/重复必然断头锚），C 走行为面。
let bootBad = "";
try {
  const btH = "loadTrips();";
  const btN = idxSrc.split(btH).length - 1;
  if (btN !== 1) throw new Error("自启动调用头计数漂移: " + btN);
  const btI = idxSrc.indexOf(btH);
  const btNL = String.fromCharCode(10);
  const btJ = idxSrc.indexOf(btNL, btI);
  if (btJ < 0) throw new Error("自启动行行尾未找到");
  const btLine = idxSrc.slice(btI, btJ).trim();
  if (!btLine.startsWith(btH)) throw new Error("自启动行体特征缺失");
  const btF = eval("((loadTrips) => { " + btLine + " })");
  let btCalls = 0;
  btF(() => { btCalls++; });
  if (btCalls !== 1) throw new Error("自启动触发次数漂移: " + btCalls);
} catch (e) {
  bootBad = "loadTrips 自启动漂移: " + e.message;
}
ok("S3 index boot loadTrips call", bootBad === "", bootBad);

// r117: 站页 index.js fetch 参数行行为级对账（取数 URL + no-store 缓存策略唯
// 一出口）。fetch('trips-config.json', { cache: 'no-store' }) 是首页管线的取
// 数参数面：cache 删/换后浏览器按默认启发式缓存旧配置——改完 trips-config 发
// 布后老访客首页仍旧列表（无报错，r91 catch/r113 空态/r114/r115 守卫全绿兜不
// 住，纯静默退化——发布可见性的第一道保证）、URL 漂移则取数错位（r115 守卫兜
// 住成报文，但报文写 trips-config.json 与真实 URL 脱钩）——编译期无感（r115
// 只咬 !response.ok 守卫行、r116 只咬自启动调用行、gate 内 no-store/cache:
// 零引用——fetch 参数行唯本断言咬）。机制：头锚 await fetch( split 计数先证
// （全文件 1x 唯一，B 态 URL 变异不动前缀——r114/r115 教训头锚收缩到变异不
// 动子串；从锚位截到行尾恰好掐掉 const response = 前缀，半行即纯调用语句），
// 行尾 String.fromCharCode(10) 收口（r105 教训零反斜杠）、体特征 startsWith
// (头锚) 结构先证，eval 改装 (fetch) => (async () => { 行体 })()（参数遮蔽
// + async 包 await），mock 记录 {url, init} gate 内实跑冻结 u|cache 全串
// "trips-config.json|no-store"，任一漂移报文带 got 直指，提取失败/eval 异常
// try/catch 转 fetchParamBad 直指。锚纪律（[[anchor-count-extraction-only]]
// ）：头锚+行尾+体特征三元组，体内行不设字面锚——行为由 mock 冻结咬。
let fetchParamBad = "";
try {
  const fpH = "await fetch(";
  const fpN = idxSrc.split(fpH).length - 1;
  if (fpN !== 1) throw new Error("取数调用头计数漂移: " + fpN);
  const fpI = idxSrc.indexOf(fpH);
  const fpNL = String.fromCharCode(10);
  const fpJ = idxSrc.indexOf(fpNL, fpI);
  if (fpJ < 0) throw new Error("取数行行尾未找到");
  const fpLine = idxSrc.slice(fpI, fpJ).trim();
  if (!fpLine.startsWith(fpH)) throw new Error("取数行体特征缺失");
  const fpF = eval("((fetch) => (async () => { " + fpLine + " })())");
  const fpCalls = [];
  await fpF((u, o) => { fpCalls.push([u, o]); return {}; });
  if (fpCalls.length !== 1) throw new Error("取数触发次数漂移: " + fpCalls.length);
  const fpGot = fpCalls[0][0] + "|" + (fpCalls[0][1] && fpCalls[0][1].cache);
  if (fpGot !== "trips-config.json|no-store") throw new Error("取数参数漂移: got " + fpGot);
} catch (e) {
  fetchParamBad = "fetch 参数漂移: " + e.message;
}
ok("S3 index fetch params url+no-store", fetchParamBad === "", fetchParamBad);

// r118: 站页 index.js JSON 解析行行为级对账（取数响应反序列化唯一出口）。await
// response.json() 是守卫与排序之间把响应体变成 config 的唯一解析面：删行则
// config ReferenceError 直走 r91 catch（错误报文顶上、列表全灭）、丢 await 则
// config 是 Promise——(config.trips || []) 恒空走 r113 空态（stat 计数 0、无
// 任何报错，纯静默退化）、换 response.text() 则 config 是原始字符串同样空列
// 表——编译期无感（r115 只咬 !response.ok 守卫行、r117 只咬 fetch 参数行、
// r84 只咬排序行、gate 内 response.json 零断言引用——解析行唯本断言咬）。机
// 制：头锚 const config = split 计数先证（全文件 1x 唯一；丢 await/换 text 变
// 异不动前缀——r114/r115 教训头锚收缩到变异不动子串），行尾
// String.fromCharCode(10) 收口（r105 教训零反斜杠）、体特征 startsWith(头锚)
// 结构先证（r113~r117 内化），eval 改装 (response, obs) => (async () => { 行
// 体 obs.raw = config; return config; })()（参数遮蔽——obs 行后同步即捕，不穿
// 外层 await：丢 await 时外层 await 会把返回的 Promise 解包回原值复现假绿，
// r118-repro B 态先实测实锤），mock json 返回冻结样张 gate 内实跑，obs.raw 与
// 样张引用比对（base/D 恒同引用、B Promise/C 字符串引用必异），报文带
// JSON.stringify got 直指，提取失败/eval 异常 try/catch 转 parseBad 直指。锚
// 纪律（[[anchor-count-extraction-only]]）：头锚+行尾+体特征三元组，体内行不
// 设字面锚——行为由 mock 冻结咬。
let parseBad = "";
try {
  const pgH = "const config =";
  const pgN = idxSrc.split(pgH).length - 1;
  if (pgN !== 1) throw new Error("解析行头计数漂移: " + pgN);
  const pgI = idxSrc.indexOf(pgH);
  const pgNL = String.fromCharCode(10);
  const pgJ = idxSrc.indexOf(pgNL, pgI);
  if (pgJ < 0) throw new Error("解析行行尾未找到");
  const pgLine = idxSrc.slice(pgI, pgJ).trim();
  if (!pgLine.startsWith(pgH)) throw new Error("解析行体特征缺失");
  const pgSample = { trips: [{ id: "t1" }, { id: "t2" }] };
  const pgObs = {};
  const pgF = eval("((response, obs) => (async () => { " + pgLine + " obs.raw = config; return config; })())");
  await pgF({ json: async () => pgSample, text: async () => "RAW" }, pgObs);
  if (pgObs.raw !== pgSample) throw new Error("解析值漂移: got " + JSON.stringify(pgObs.raw));
} catch (e) {
  parseBad = "解析行漂移: " + e.message;
}
ok("S3 index response.json parse", parseBad === "", parseBad);

// r119: 站端 trip.js fetch 参数行行为级对账（产物页取数 URL + no-store 缓存策略唯
// 一出口，r117 index.js 面的姊妹面）。fetch(mdFile, { cache: 'no-store' }) 是产物页
// Markdown 拉取的唯一取数口：URL 动态目标由 r50 data-markdown 自引用契约咬（mdFile
// 变量取自 body.dataset.markdown、html 属性面早有断言），但 cache:'no-store' 策略
// 面无人咬——r110 状态机 fetch mock 是 const f = () => resp（init 参数直接吞掉）、
// gate 内 trip.js 侧 no-store 零引用 grep 实证（no-store 仅 r117 index 面段内出现），
// 编译期无感。删/换 cache 后浏览器按默认启发式缓存旧 Markdown——改完 tripN.md 发布
// 后老访客产物页仍旧文章（无报错，r110 五态/r92 showError/r111 触发链全绿兜不住，
// 纯静默退化——与 r117 同款的发布可见性第一道保证失效）。
// 机制——ci/test-map.mjs 新增 S3 trip fetch params url+no-store（紧贴 r118 段同族，
// 复用 r92 段已读的 tripSrc）：头锚 await fetch( split 计数=1 唯一性先证（trip.js
// 全文件 1x；B 态 URL 变异在开括号之后——锚不动、行可提出，行为面直指而非锚面；
// 从锚位截到行尾恰好掐掉 const response = 前缀，半行即纯调用语句），行尾
// String.fromCharCode(10) 收口（r105 教训零反斜杠）、体特征 startsWith(头锚) 结构
// 先证（r113~r118 内化），eval 改装 (fetch, mdFile) => (async () => { 行体 })()
// （参数遮蔽双参+async 包 await），mock 记录 {url, init} gate 内实跑冻结
// u|cache 全串 "trip1.md|no-store"（外加触发次数=1），任一漂移报文带 got 直指，
// 提取失败/eval 异常 try/catch 转 tfpBad 直指。锚纪律
// （[[anchor-count-extraction-only]]）：头锚+行尾+体特征三元组，体内行不设字面
// 锚——行为由 mock 冻结咬。
{
  let tfpBad = "";
  try {
    const tfpH = "await fetch(";
    const tfpN = tripSrc.split(tfpH).length - 1;
    if (tfpN !== 1) throw new Error("取数调用头计数漂移: " + tfpN);
    const tfpI = tripSrc.indexOf(tfpH);
    const tfpNL = String.fromCharCode(10);
    const tfpJ = tripSrc.indexOf(tfpNL, tfpI);
    if (tfpJ < 0) throw new Error("取数行行尾未找到");
    const tfpLine = tripSrc.slice(tfpI, tfpJ).trim();
    if (!tfpLine.startsWith(tfpH)) throw new Error("取数行体特征缺失");
    const tfpF = eval("((fetch, mdFile) => (async () => { " + tfpLine + " })())");
    const tfpCalls = [];
    await tfpF((u, o) => { tfpCalls.push([u, o]); return {}; }, "trip1.md");
    if (tfpCalls.length !== 1) throw new Error("取数触发次数漂移: " + tfpCalls.length);
    const tfpGot = tfpCalls[0][0] + "|" + (tfpCalls[0][1] && tfpCalls[0][1].cache);
    if (tfpGot !== "trip1.md|no-store") throw new Error("取数参数漂移: got " + tfpGot);
  } catch (e) {
    tfpBad = "fetch 参数漂移: " + e.message;
  }
  ok("S3 trip fetch params url+no-store", tfpBad === "", tfpBad);
}

// r120: 站端 trip.js marked.setOptions 参数行行为级对账（Markdown 渲染参数唯
// 一出口，r110 五态之上的渲染面兑现）。行任一漂移直接挂产物页 Markdown 渲染
// 语义：删行则 marked 用默认渲染——breaks 默认 false 单换行不折段（全站文章段
// 内换行被并段）、smartypants 默认 false 引号破折号不做排版转义；换键/换值同
// 理静默改渲染——编译期无感（r110 状态机 mock 是 setOptions: () => {} 吞参零
// 记录、gate 内 setOptions/breaks/gfm/smartypants 全零引用 grep 实证——渲染参
// 数行唯本断言咬，实跑≠咬合同 r119 教训）。取证——r120-repro 五形态单行实测
// 产出确定性（base got=冻结样张、A HEAD 0 锚面、B got=breaks:false、C got=
// typographer 键集漂移、D 与 base 全同——三出口互异可区分），红绿走人为失效态。
// 机制——ci/test-map.mjs 新增 S3 trip marked.setOptions render params（紧贴
// r119 段同族，复用 r92 段已读的 tripSrc）：头锚 marked.setOptions( split 计数
// =1 唯一性先证（grep 实证 trip.js 全文件 1x；B/C 变异在开括号之后——锚不动、
// 行可提出，行为面直指而非锚面），行尾 String.fromCharCode(10) 收口（r105 教
// 训零反斜杠）、体特征 startsWith(头锚) 结构先证（r113~r119 内化），eval 改装
// (marked) => { 行体 }（参数遮蔽，同步无 await 不需 async 包），mock 为带
// setOptions 属性的对象记录 JSON.stringify(init)（首版误用函数当 marked 实锤
// .setOptions 取属性——mock 形态先单行 repro 纠偏），gate 内实跑冻结全串
// {"breaks":true,"gfm":true,"smartypants":true}（外加触发次数=1），任一漂移报
// 文带 got 直指，提取失败/eval 异常 try/catch 转 msoBad 直指。锚纪律（[[anchor
// -count-extraction-only]]）：头锚+行尾+体特征三元组，体内行不设字面锚——行为
// 由 mock 冻结咬。
{
  let msoBad = "";
  try {
    const msoH = "marked.setOptions(";
    if (tripSrc.split(msoH).length - 1 !== 1) throw new Error("渲染参数行头计数漂移: " + (tripSrc.split(msoH).length - 1));
    const msoI = tripSrc.indexOf(msoH);
    const msoNL = String.fromCharCode(10);
    const msoJ = tripSrc.indexOf(msoNL, msoI);
    if (msoJ < 0) throw new Error("渲染参数行行尾未找到");
    const msoLine = tripSrc.slice(msoI, msoJ).trim();
    if (!msoLine.startsWith(msoH)) throw new Error("渲染参数行体特征缺失");
    const msoF = eval("((marked) => { " + msoLine + " })");
    const msoCalls = [];
    msoF({ setOptions: (o) => { msoCalls.push(JSON.stringify(o)); return o; } });
    if (msoCalls.length !== 1) throw new Error("渲染参数触发次数漂移: " + msoCalls.length);
    if (msoCalls[0] !== '{"breaks":true,"gfm":true,"smartypants":true}') throw new Error("渲染参数漂移: got " + msoCalls[0]);
  } catch (e) {
    msoBad = "渲染参数漂移: " + e.message;
  }
  ok("S3 trip marked.setOptions render params", msoBad === "", msoBad);
}

// r121: 站端 trip.js !response.ok 守卫行行为级对账（产物页取数失败报文唯一出
// 口——r115 index.js 守卫的姊妹面，r50 data-markdown 自引用/r110 五态/r92
// showError/r111 触发链/r119 取数参数/r120 渲染参数全链之上的取数失败面兑现）。
// if (!response.ok) throw new Error(...) 是非 2xx 响应的唯一守卫：throw 删则
// 404 穿透到 response.text()（r92 showError 报文写「Markdown 加载失败」但报文
// 与 HTTP 状态脱钩）、报文漂移则错误文案不再是可辨识的产物页失败面、换源
// statusText 则报文随服务端波动——编译期无感（r115 只咬 index.js 侧守卫、r92
// 只咬 showError 三件套、r119 只咬 fetch 参数行——trip 守卫行唯本断言咬，姊妹
// 面巡检定式 r119 纪律注落点）。取证——r121-repro 五形态单行实测产出确定性
// （base got=no-throw|THROW:Markdown 加载失败（HTTP 500）、A HEAD 0 锚面、B
// got=THROW:Markdown 加载失败 报文漂移、C got=THROW:Markdown 加载失败
// （HTTP ERR）换源漂移、D 与 base 全同——三出口互异可区分），红绿走人为失效
// 态。机制——ci/test-map.mjs 新增 S3 trip fetch-fail throw（紧贴 r120 段同
// 族，复用 r92 段已读的 tripSrc，机制同 r115 双态蓝本）：头锚 if (!response.ok)
// split 计数=1 唯一性先证（grep 实证 trip.js 全文件 1x），行尾
// String.fromCharCode(10) 收口（r105 教训零反斜杠）、体特征 startsWith(头锚)
// 结构先证（r113~r120 内化），eval 改装 (response) => { 行体 }（参数遮蔽，同
// 步），gate 内实跑双态全串比对 ok:true→no-throw|ok:false+status:500→THROW:
// Markdown 加载失败（HTTP 500）（模板串 ${response.status} 真插值——mock 提供
// status），任一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转
// tgBad 直指。锚纪律（[[anchor-count-extraction-only]]）：头锚+行尾+体特征三
// 元组，体内行不设字面锚——行为由双态冻结咬。等价改写 D 选型教训：首版
// !(response.ok) 恰破头锚（split 0 假红）——D 必须不动头锚，改模板串内括号包
// 裹 ${response.status}→${(response.status)}（锚 1x、纯等价）。
{
  let tgBad = "";
  try {
    const tgH = "if (!response.ok)";
    if (tripSrc.split(tgH).length - 1 !== 1) throw new Error("守卫行头计数漂移: " + (tripSrc.split(tgH).length - 1));
    const tgI = tripSrc.indexOf(tgH);
    const tgNL = String.fromCharCode(10);
    const tgJ = tripSrc.indexOf(tgNL, tgI);
    if (tgJ < 0) throw new Error("守卫行行尾未找到");
    const tgLine = tripSrc.slice(tgI, tgJ).trim();
    if (!tgLine.startsWith(tgH)) throw new Error("守卫行体特征缺失");
    const tgF = eval("((response) => { " + tgLine + " })");
    let tg1 = "no-throw";
    try { tgF({ ok: true, status: 500, statusText: "ERR" }); } catch (e) { tg1 = "THROW:" + e.message; }
    let tg2 = "no-throw";
    try { tgF({ ok: false, status: 500, statusText: "ERR" }); } catch (e) { tg2 = "THROW:" + e.message; }
    if (tg1 + "|" + tg2 !== "no-throw|THROW:Markdown 加载失败（HTTP 500）") {
      throw new Error("got " + tg1 + "|" + tg2);
    }
  } catch (e) {
    tgBad = "取数守卫漂移: " + e.message;
  }
  ok("S3 trip fetch-fail throw", tgBad === "", tgBad);
}

// r122: 站端 trip.js response.text() 解析行行为级对账（产物页 Markdown 文本
// 反序列化唯一出口——r118 index.js response.json 解析的姊妹面，r119 取数参数/
// r121 守卫/r120 渲染参数全链之间的解析面兑现）。行任一漂移直接挂产物页内容
// 渲染：丢 await 则 markdownText 是 Promise——后续 markdownText.trim() 抛
// TypeError（r92 showError 显示裸 TypeError——用户可见降级）、换 json() 则
// Markdown 文本被当 JSON 反序列化（非 JSON 响应抛解析错；即使碰巧解析成功也
// 得到对象、.trim() 同抛）——编译期无感（r119 只咬 fetch 参数行、r121 只咬守
// 卫行、r120 只咬渲染参数行、gate 内 response.text 仅注释提及零断言 grep 实证
// ——解析行唯本断言咬，姊妹面巡检定式落点）。取证——r122-repro 五形态单行实
// 测产出确定性（base got="RAWMD-TRIP-1" 引用同、A HEAD 0 锚面、B got={}
// Promise 引用异、C got={"md":1} 对象引用异、D 与 base 全同——三出口互异可区
// 分），红绿走人为失效态。机制——ci/test-map.mjs 新增 S3 trip response.text
// parse（紧贴 r121 段同族，复用 r92 段已读的 tripSrc，机制同 r118 蓝本）：头
// 锚 const markdownText =  split 计数=1 唯一性先证（grep 实证 trip.js 全文件
// 1x；丢 await/换 json 变异不动前缀——r114/r115 教训头锚收缩到变异不动子串），
// 行尾 String.fromCharCode(10) 收口（r105 教训零反斜杠）、体特征
// startsWith(头锚) 结构先证（r113~r121 内化），eval 改装 (response, obs) =>
// (async () => { 行体 obs.raw = markdownText; return markdownText; })()（参数
// 遮蔽——obs 行后同步即捕不穿外层 await，r118 纪律注「await 行冻结要同步观察
// 者」定式），mock text/json 均 async 返回冻结样张 gate 内实跑，obs.raw 与样
// 张引用比对（base/D 恒同引用、B Promise/C 对象引用必异——引用比对比全串比对
// 更抗等价改写，r118 教训落点），报文带 JSON.stringify got 直指，提取失败/
// eval 异常 try/catch 转 ttpBad 直指。锚纪律（[[anchor-count-extraction-only]]）：
// 头锚+行尾+体特征三元组，体内行不设字面锚——行为由 mock 冻结咬。
{
  let ttpBad = "";
  try {
    const ttpH = "const markdownText = ";
    if (tripSrc.split(ttpH).length - 1 !== 1) throw new Error("解析行头计数漂移: " + (tripSrc.split(ttpH).length - 1));
    const ttpI = tripSrc.indexOf(ttpH);
    const ttpNL = String.fromCharCode(10);
    const ttpJ = tripSrc.indexOf(ttpNL, ttpI);
    if (ttpJ < 0) throw new Error("解析行行尾未找到");
    const ttpLine = tripSrc.slice(ttpI, ttpJ).trim();
    if (!ttpLine.startsWith(ttpH)) throw new Error("解析行体特征缺失");
    const ttpF = eval("((response, obs) => (async () => { " + ttpLine + " obs.raw = markdownText; return markdownText; })())");
    const ttpObs = {};
    await ttpF({ text: async () => "RAWMD-TRIP-1", json: async () => ({ md: 1 }) }, ttpObs);
    if (ttpObs.raw !== "RAWMD-TRIP-1") throw new Error("解析值漂移: got " + JSON.stringify(ttpObs.raw));
  } catch (e) {
    ttpBad = "解析行漂移: " + e.message;
  }
  ok("S3 trip response.text parse", ttpBad === "", ttpBad);
}

// r123: 站页 trip.js marked.parse 主调用行行为级对账（Markdown 渲染入口唯一出
// 口——r120 渲染参数行是 marked.setOptions 配置面、本行是 parse 调用面，r87
// front-matter 剥离的消费侧兑现）。动机——行任一漂移直接挂产物页渲染：删行则
// html undefined——后续 html.replace(...) 抛 TypeError 走 r92 showError（用户可
// 见降级）、入参漂移（content→markdownText）则未剥离 front-matter 文本混入渲
// 染产物——r87 剥离面被消费侧绕过（front-matter 分隔线与字段当正文渲染给访客，
// r87/r110 均兜不住：r87 咬剥离函数本身、消费侧传错变量是另一面）、换 parseIn
// line 则块级结构（标题/段落/列表）全退化为 inline span——Markdown 语义丢失——
// 编译期无感（r87 只咬剥离函数、r120 只咬 setOptions 参数行、gate 内 marked.
// parse 调用零断言 grep 实证——渲染入口行唯本断言咬）。取证——r123-repro 五形
// 态单行实测产出确定性（base got=[["parse","FM-BODY"]]、A HEAD 0 锚面、B got=
// [["parse","FRONT\nFM-BODY"]] 未剥离样张、C got=[["parseInline","FM-BODY"]]
// 方法漂移、D 与 base 全同——三出口互异可区分），红绿走人为失效态。机制——
// ci/test-map.mjs 新增 S3 trip marked.parse render（紧贴 r122 段同族，复用
// tripSrc）：头锚 let html = marked split 计数=1 唯一性先证（grep 实证 trip.js
// 全文件 1x；头锚不加点号——D 态 marked['parse'] 等价改写不含 marked. 点号、
// 带 . 的锚会让负控假红，r114/r115 教训头锚收缩到变异不动子串再进一格：负控
// D 也必须存活锚），行尾 String.fromCharCode(10) 收口（r105 教训零反斜杠）、
// 体特征 startsWith(头锚) 结构先证（r113~r122 内化），eval 改装 (marked,
// content, markdownText) => { 行体 }（同步行无 await 不包装、三参遮蔽——B 态
// 经第三参注入未剥离样张可区分），mock marked { parse/parseInline 均记录
// [方法名, 入参] 返回冻结样张 } gate 内实跑，判定 calls 恰 1 次+方法名
// parse+入参与剥离后样张引用同（引用比对比全串比对更抗等价改写，r118 教训落
// 点），报文带 JSON.stringify calls 直指，提取失败/eval 异常 try/catch 转
// tmpBad 直指。锚纪律（[[anchor-count-extraction-only]]）：头锚+行尾+体特征三
// 元组，体内行不设字面锚——行为由 mock 冻结咬。
{
  let tmpBad = "";
  try {
    const tmpH = "let html = marked";
    if (tripSrc.split(tmpH).length - 1 !== 1) throw new Error("渲染行头计数漂移: " + (tripSrc.split(tmpH).length - 1));
    const tmpI = tripSrc.indexOf(tmpH);
    const tmpNL = String.fromCharCode(10);
    const tmpJ = tripSrc.indexOf(tmpNL, tmpI);
    if (tmpJ < 0) throw new Error("渲染行行尾未找到");
    const tmpLine = tripSrc.slice(tmpI, tmpJ).trim();
    if (!tmpLine.startsWith(tmpH)) throw new Error("渲染行体特征缺失");
    const tmpF = eval("((marked, content, markdownText) => { " + tmpLine + " })");
    const tmpCalls = [];
    const tmpRec = (m) => (c) => { tmpCalls.push([m, c]); return "<P>"; };
    const TMP_FM = "FM-BODY";
    tmpF({ parse: tmpRec("parse"), parseInline: tmpRec("parseInline") }, TMP_FM, "FRONT" + tmpNL + TMP_FM);
    if (tmpCalls.length !== 1) throw new Error("渲染触发次数漂移: " + tmpCalls.length);
    if (tmpCalls[0][0] !== "parse") throw new Error("渲染方法漂移: " + tmpCalls[0][0]);
    if (tmpCalls[0][1] !== TMP_FM) throw new Error("渲染入参漂移: got " + JSON.stringify(tmpCalls[0][1]));
  } catch (e) {
    tmpBad = "渲染入口行漂移: " + e.message;
  }
  ok("S3 trip marked.parse render", tmpBad === "", tmpBad);
}

// r92: 站页 trip.js showError 错误反馈三件套行为级对账（trip 详情页错误路径唯
// 一用户可见出口，r91 首页 emptyTip 的姊妹面、对象独立）。trip 页 md 加载失败
// 时 showError 是唯一用户可见反馈：loading.hidden = true 删后遮罩不撤（转圈不
// 停看似还在加载）、errorContainer.hidden = false 删后错误提示不显（用户不知出
// 错）、errorMessage.textContent = error.message 丢参/改写后文案空或裸对象——
// 编译期无感（r87 只咬 front-matter 剥离、r85 只咬 wrapFigures 图包、r86 只咬
// 标题降级、r83 只咬 sanitize 守卫——错误反馈三件套唯本断言咬）。行为级：提取
// showError 函数体（r85 wrapFn 同款 match 到 \n    }，1 次唯一），eval 改装为
// 函数（四参数名 loading/errorContainer/errorMessage/error 与函数体引用同名
// ——r87/r91 误命名教训一步到位，剥 function 头与尾闭括号），gate 内实跑：
// mock 三件套 + err，断言 loading 撤 + error 显 + 文案=error.message 全串，任
// 一漂移报文带 got 直指，提取失败/eval 异常 try/catch 转 showErrBad 直指。
let showErrBad = "";
const showErrSeg = tripSrc.match(/function showError\(error\) \{[\s\S]*?\n    \}/);
if (!showErrSeg) showErrBad = "showError 函数未匹配";
else
  try {
    const showErrFn = eval(
      "((loading, errorContainer, errorMessage, error) => {" +
        showErrSeg[0].replace("function showError(error) {", "").replace(/\n    \}$/, "") +
      "})"
    );
    const loading = { hidden: false };
    const errorContainer = { hidden: true };
    const errorMessage = { textContent: "" };
    showErrFn(loading, errorContainer, errorMessage, new Error("boom"));
    if (loading.hidden !== true) showErrBad = "loading 未撤: " + JSON.stringify(loading);
    else if (errorContainer.hidden !== false) showErrBad = "error 提示未显: " + JSON.stringify(errorContainer);
    else if (errorMessage.textContent !== "boom") showErrBad = "文案漂移: " + JSON.stringify(errorMessage.textContent);
  } catch (e) {
    showErrBad = `showError eval 异常: ${e.message}`;
  }
ok("S3 trip showError feedback", showErrBad === "", showErrBad);

// r93: 站页 trip.js 图片 lazy 加载 + 裂图 alt 行为级对账（trip 页正文中图片唯
// 一装配点，r85 wrapFigures 生成的 <img> 的运行时消费轮次兑现）。正文图片装配
// 后三连：img.loading = 'lazy' 删后首屏外图片全量加载（性能退化）、addEventListener
// error 监听删后裂图无任何处理、回调体 img.alt = '图片加载失败' 丢参后裂图无用户
// 可见提示（alt 空/保留原图注，用户看到的是无意义的裂图图标）——编译期无感（r83
// 只咬 sanitize 静态守卫、r85 只咬 wrapFigures 图包、r86 只咬标题降级、r87 只咬
// front-matter、r92 只咬 showError——图片 lazy/裂图路径唯本断言咬）。行为级：提取
// forEach(img => { 回调体（match 到 \n            }); 唯一收口，\(?img\)? 宽容等价
// 括号变体防负控假红），eval 改装为函数（参数名 img 与回调体引用同名——r87/r91
// 误命名教训一步到位，剥 .forEach(img => { 前缀与尾 });），gate 内实跑：mock img
// 记录 addEventListener 调用，断言 loading='lazy' + error 监听恰 1 次 + once:true
// + 触发回调后 alt='图片加载失败' 全串，任一漂移报文带 got 直指，提取失败/eval 异
// 常 try/catch 转 imgLazyBad 直指。
let imgLazyBad = "";
const imgLazySeg = tripSrc.match(/\.forEach\(\(?img\)? => \{[\s\S]*?\n            \}\);/);
if (!imgLazySeg) imgLazyBad = "img forEach 未匹配";
else
  try {
    const imgLazyFn = eval(
      "((img) => {" +
        imgLazySeg[0].replace(/\.forEach\(\(?img\)? => \{/, "").replace(/\n            \}\);$/, "") +
      "})"
    );
    const registered = [];
    const mockImg = { loading: "", alt: "原图注", addEventListener: (ev, cb, opts) => registered.push([ev, cb, opts]) };
    imgLazyFn(mockImg);
    if (mockImg.loading !== "lazy") imgLazyBad = "loading 未设: " + JSON.stringify(mockImg.loading);
    else if (registered.length !== 1 || registered[0][0] !== "error") imgLazyBad = "error 监听未注册: " + JSON.stringify(registered);
    else if (!registered[0][2] || registered[0][2].once !== true) imgLazyBad = "once 丢失: " + JSON.stringify(registered[0][2]);
    else {
      registered[0][1]();
      if (mockImg.alt !== "图片加载失败") imgLazyBad = "裂图 alt 未置: " + JSON.stringify(mockImg.alt);
    }
  } catch (e) {
    imgLazyBad = `img lazy eval 异常: ${e.message}`;
  }
ok("S3 trip img lazy error-alt", imgLazyBad === "", imgLazyBad);
// r109——站端 trip.js setupLightbox 灯箱交互行为级对账（图文点开大图唯一交互链
// 四行为：点图开箱+src/alt 吃点击图、点箱关、Esc 关、双守卫静默——非 img 点击与
// contains 外图都不进箱）。动机——任一漂移直接挂大图可见性：守卫删则非 img 点击
// 解引用 null 崩（closest 失配下 img 为 null，src 赋值行首读 .src 即 TypeError）、
// src 赋值丢则开箱空图（alt '' 兜底链同挂）、open 增删丢则开箱不可见或关不掉——
// 编译期无感（2241 行 css-token 面 .lightbox.open 只咬类名 token 被样式表覆盖、
// 2252 行 class-token 静态面只咬 className/classList.add 字面量收集、3273 行注释
// 明言 querySelector('img') 是动态灯箱面豁免死 id 面——灯箱运行时行为唯本断言咬）。
// 取证——grep 既有断言面（[[gate-new-assertion-must-grep-existing]] 纪律）：
// r85 wrapFigures/r86 标题降级/r87 front-matter/r92 showError/r93 img lazy 全撤
// （loadMarkdown 族五面已咬，本断言灯箱族）；主体取证——失效态三形态单行实测产出
// 确定性（守卫删→非 img 态 TypeError 崩、src 丢→[1,"","A1"]、open 丢→[0,...]|
// [-1,...] 负计数确定性伪影、负控括号包裹→行为等价），红绿走人为失效态。

// ---- r109: site trip.js setupLightbox lightbox interaction (behavior gate) ----
const lbSeg = tripSrc.match(/function setupLightbox\(\) \{[\s\S]*?\n    \}/);
let lbBad = "";
let lbGot = "";
const lbIMGA = { src: "p1.jpg", alt: "A1" };
const lbIMGB = { src: "p2.jpg", alt: "" };
const lbIMGC = { src: "p3.jpg", alt: "C3" };
if (!lbSeg) {
  lbBad = "setupLightbox \u51fd\u6570\u4f53\u672a\u5339\u914d";
} else {
  try {
    const lbBody = lbSeg[0].replace("function setupLightbox() {", "").replace(/\n    \}$/, "");
    const lbFn = eval("(function (document, contentContainer) {" + lbBody + "\n})");
    const lbRun = (contains) => {
      const boxImg = { src: "", alt: "" };
      let open = 0;
      const box = {
        className: "", innerHTML: "",
        classList: {
          add: (c) => { if (c === "open") open++; },
          remove: (c) => { if (c === "open") open--; },
        },
        addEventListener: (t, fn) => { box["h_" + t] = fn; },
        querySelector: (s) => (s === "img" ? boxImg : null),
      };
      const doc = {
        createElement: () => box, body: { append: () => {} },
        addEventListener: (t, fn) => { doc["h_" + t] = fn; },
      };
      const cc = {
        addEventListener: (t, fn) => { cc["h_" + t] = fn; },
        contains: (el) => contains(el),
      };
      lbFn(doc, cc);
      const rec = () => [open, boxImg.src, boxImg.alt];
      const recs = [];
      cc.h_click({ target: { closest: () => lbIMGA } }); recs.push(rec());
      box.h_click(); recs.push(rec());
      cc.h_click({ target: { closest: () => lbIMGB } }); recs.push(rec());
      doc.h_keydown({ key: "Escape" }); recs.push(rec());
      doc.h_keydown({ key: "a" }); recs.push(rec());
      cc.h_click({ target: { closest: () => null } }); recs.push(rec());
      cc.h_click({ target: { closest: () => lbIMGC } }); recs.push(rec());
      return recs.map((r) => JSON.stringify(r)).join("|");
    };
    lbGot = lbRun((el) => el === lbIMGA || el === lbIMGB);
    const lbExpect = "[1,\"p1.jpg\",\"A1\"]|[0,\"p1.jpg\",\"A1\"]|[1,\"p2.jpg\",\"\"]|[0,\"p2.jpg\",\"\"]|[0,\"p2.jpg\",\"\"]|[0,\"p2.jpg\",\"\"]|[0,\"p2.jpg\",\"\"]";
    if (lbGot !== lbExpect) lbBad = "\u706f\u7bb1\u4ea4\u4e92\u6f02\u79fb: " + lbGot;
  } catch (e) {
    lbBad = "setupLightbox eval/\u8fd0\u884c\u5f02\u5e38: " + e.message;
  }
}
ok("S3 trip setupLightbox behavior", lbBad === "", lbBad);
// r110: 站端 trip.js loadMarkdown 三容器态状态机行为级对账（加载全程 loading/errorContainer/contentContainer
// hidden 翻转唯一写序——库/mdFile 双守卫零翻转抛错、进入态 L=false+E=true+C=true、成功态 C=false+L=true、
// HTML 经 wrapFigures→sanitize→innerHTML 透传、四失败分支各吃 showError 一次；r92 showError 终态面之上的
// 装载态机面兑现）。头/尾/await 各=1 先证（三翻转行不设体内字面锚——行为由五态序列咬，防括号包裹等价
// 重构假红，r110-D 教训）；体切片剥 await（恰 2 处，mock 同步返回时 await v≡v
// 等价）eval 同步 function（10 参数遮蔽：document/marked/DOMPurify/loading/errorContainer/contentContainer/
// fetch/showError/wrapFigures/console，hidden 走 getter/setter 拦截记录赋值序列）；五态序列（成功/HTTP 404/
// 空文件/无 mdFile/无库）冻结全串比对，任一漂移报文带 got 直指。

{
  const lmH = 'async function loadMarkdown() {';
  const lmT = '\n    }\n\n    retryButton.addEventListener';
  const lmN = (s) => tripSrc.split(s).length - 1;
  const lmAN = tripSrc.split('await ').length - 1;
  let lmBad = '';
  const lmBody = lmN(lmH) === 1 && lmN(lmT) === 1 && lmAN === 2
    ? tripSrc.slice(tripSrc.indexOf(lmH) + lmH.length, tripSrc.indexOf(lmT))
    : null;
  if (lmBody === null) {
    lmBad = '\u951a\u6f02\u79fb: ' + [lmN(lmH), lmN(lmT), lmAN].join(',');
  } else {
    const lmS = (name, init, log, isC) => {
      let v = init;
      const o = { get hidden() { return v; }, set hidden(x) { log.push(name + '=' + x); v = x; } };
      if (isC) { o.innerHTML = ''; o.querySelectorAll = () => []; }
      return o;
    };
    const lmRun = (bodyText, mdFile, resp, lib) => {
      const log = [];
      const errs = [];
      const doc = { body: { dataset: mdFile === null ? {} : { markdown: mdFile } } };
      const mk = lib === 'UNDEF' ? undefined : { parse: () => '<h1>H</h1>', setOptions: () => {} };
      const dp = { sanitize: (h) => 'S(' + h + ')' };
      const f = () => resp;
      const se = (e) => errs.push(String(e && e.message || e));
      const wf = (h) => 'W(' + h + ')';
      const L = lmS('L', true, log, false);
      const E = lmS('E', false, log, false);
      const C = lmS('C', true, log, true);
      const fn = eval('(function (document, marked, DOMPurify, loading, errorContainer, contentContainer, fetch, showError, wrapFigures, console) {' + bodyText.split('await ').join('') + '\n})');
      try {
        fn(doc, mk, dp, L, E, C, f, se, wf, { error: () => {} });
      } catch (e) {
        return 'EVAL ' + e.message.slice(0, 60);
      }
      return log.join(',') + '|' + C.innerHTML + '|errs:' + errs.length + (errs.length ? ':' + errs.join(';') : '');
    };
    const lmWant = [
      'L=false,E=true,C=true,C=false,L=true|S(W(<h2>H</h2>))|errs:0',
      'L=false,E=true,C=true||errs:1:Markdown \u52a0\u8f7d\u5931\u8d25\uff08HTTP 404\uff09',
      'L=false,E=true,C=true||errs:1:Markdown \u6587\u4ef6\u4e3a\u7a7a',
      '||errs:1:\u672a\u914d\u7f6e Markdown \u6587\u4ef6',
      '||errs:1:Markdown \u5e93\u52a0\u8f7d\u5931\u8d25',
    ].join('|');
    try {
      const lmOk = { ok: true, text: () => '# T\n\n\u6587' };
      const lmGot = [
        lmRun(lmBody, 'trip1.md', lmOk, 'DEF'),
        lmRun(lmBody, 'trip1.md', { ok: false, status: 404 }, 'DEF'),
        lmRun(lmBody, 'trip1.md', { ok: true, text: () => '   ' }, 'DEF'),
        lmRun(lmBody, null, lmOk, 'DEF'),
        lmRun(lmBody, 'trip1.md', lmOk, 'UNDEF'),
      ].join('|');
      if (lmGot !== lmWant) lmBad = 'loadMarkdown \u6001\u673a\u6f02\u79fb: ' + lmGot;
    } catch (e) {
      lmBad = 'loadMarkdown eval/\u8fd0\u884c\u5f02\u5e38: ' + e.message;
    }
  }
  ok('S3 trip loadMarkdown state-machine', lmBad === '', lmBad);
}

// r111 站端 trip.js IIFE 装载触发链三接线行为级对账（页面装载唯一出口——retryButton 绑定
// loadMarkdown 重试链、setupLightbox() 灯箱安装、loadMarkdown() 自启动）。r109 咬
// setupLightbox 函数体行为、r110 咬 loadMarkdown 函数体五态、r92 咬 showError 终态文案——
// 三面均靠手动调用提取出的函数体，接线行删则函数永不触发：删重试绑定则错误页永不恢复、
// 删自启动则首次装载永不发生（loading 初始显形但 fetch 永不发、内容/错误零态机翻转）、
// 删灯箱安装则点图无响应——编译期无感（r110 尾锚仅作提取锚零运行时断言，触发链唯本断言咬）。
// 机制——IIFE 整体提取（头 (() => { / 尾 })(); 头尾二元组，自启动行不设体内锚——r110-D
// 教训：体内行字面锚把括号包裹等价重构锁成假红），eval 改装
// function (document, marked, DOMPurify, console) 四自由变量参数遮蔽（库置 undefined 走最短
// 同步失败路径 throw→catch→showError 终态兑现），mock DOM 对账九段序列（RUN/重试绑定/建箱/
// 挂箱/箱 click/内容 click/doc keydown/终态 L+E+EM+errs/重试 handler 复调 errs+1——绑定
// handler 留档复调，换空 handler 或换事件或删绑定均断），任一漂移报文带 got 直指。

let wireBad = "";
{
  const wSrc = tripSrc;
  const wH = '(() => {';
  const wT = '})();';
  const wN = (a) => wSrc.split(a).length - 1;
  if (wN(wH) !== 1 || wN(wT) !== 1) {
    wireBad = '\u951a\u6f02\u79fb: ' + [wN(wH), wN(wT)].join(',');
  } else {
    const wBody = wSrc.slice(wSrc.indexOf(wH) + wH.length, wSrc.indexOf(wT));
    try {
      const wNL = String.fromCharCode(10);
      const wFn = new Function('document', 'marked', 'DOMPurify', 'console',
        'function wireFake() {' + wBody + '}' + wNL + 'return wireFake;');
      const wc = [];
      const wEls = {};
      let wRetry = null;
      const wMk = (id) => ({
        id, hidden: id === 'loading' ? false : true, textContent: '',
        addEventListener: (ev, fn) => { wc.push(id + ':' + ev); if (id === 'retry-load') wRetry = fn; },
        querySelector: () => ({}),
        querySelectorAll: () => [],
        classList: { add: () => {}, remove: () => {} },
        contains: () => false
      });
      const wDoc = {
        getElementById: (id) => { if (!wEls[id]) wEls[id] = wMk(id); return wEls[id]; },
        createElement: (t) => { wc.push('mk' + t); return wMk('lightboxBox'); },
        addEventListener: (ev) => wc.push('doc:' + ev),
        body: { append: () => wc.push('bodyAppend') }
      };
      const wErrs = [];
      const wConsole = { error: (e) => wErrs.push(String((e && e.message) || e)) };
      wc.push('RUN');
      wFn(wDoc, undefined, undefined, wConsole)();
      const wL = wEls.loading || { hidden: '?' };
      const wE = wEls['error-container'] || { hidden: '?' };
      const wEM = wEls['error-message'] || { textContent: '?' };
      wc.push('fin:L=' + !wL.hidden + ',E=' + !wE.hidden + ',EM=' + JSON.stringify(wEM.textContent) + ',errs:' + wErrs.length);
      if (typeof wRetry === 'function') wRetry();
      wc.push('re:errs:' + wErrs.length);
      const wWant = 'RUN|retry-load:click|mkdiv|bodyAppend|lightboxBox:click|markdown-content:click|doc:keydown|fin:L=false,E=true,EM="Markdown \u5e93\u52a0\u8f7d\u5931\u8d25",errs:1|re:errs:2';
      if (wc.join('|') !== wWant) wireBad = '\u89e6\u53d1\u94fe\u6f02\u79fb: ' + wc.join('|');
    } catch (e) {
      wireBad = '\u89e6\u53d1\u94fe eval/\u8fd0\u884c\u5f02\u5e38: ' + e.message;
    }
  }
  ok('S3 trip wire bootstrap', wireBad === '', wireBad);
}




// ---- S3/S4 css url targets (r56) ----
// CSS 引用链下一跳（r33 同族再深一层）：r33 咬 html href/src 与 md 图片/video 的
// 磁盘实存，css 文件内部 url() 无人咬——vendor/fontawesome/all.min.css 引
// webfonts 六件字体，改名或漏入库后 css 本体照常 200、全站图标方块化编译期无感。
// 小程序 wxss 同规则（background-image 引包内图，url 相对 wxss 所在目录），两页
// 零 url 现状只是面干净不是豁免。data:/绝对 URL/# 片段/CSS 变量不落磁盘语义跳过；
// query 串剥掉后对账（磁盘文件无 query 维度）
const cssUrlBad = [];
const collectCssUrls = (bad, label, cssPath, baseDir) => {
  const txt = fs.readFileSync(cssPath, "utf8");
  for (const m of txt.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)) {
    const u = m[2].trim();
    if (/^(https?:|data:|#)/.test(u) || u.startsWith("var(")) continue;
    const target = u.split("#")[0].split("?")[0];
    if (!target) continue;
    if (!fs.existsSync(path.join(baseDir, target))) bad.push(`${label} -> ${u}`);
  }
};
for (const cf of ["index.css", "trip.css", "vendor/fontawesome/all.min.css"])
  collectCssUrls(cssUrlBad, cf, path.join(ROOT, cf), path.dirname(path.join(ROOT, cf)));
ok("S3 css url targets exist on disk", cssUrlBad.length === 0, cssUrlBad.join(","));

// r161: 站点 css 完整性面（r158/r159 语法完整性族的 css 侧）——CSS 解析错误
// 容忍：漏闭合花括号后后续选择器规则整块被吞、/* 未闭合时其后全文被注释吞，
// 样式大面积静默失效，浏览器无报错、编译期无感（4026 只咬存在性、4118 class
// 词汇面被注释吞也照绿、r56 只咬 url() 目标实存、r57 只咬 var 定义集）。三件
// 清单（站点两件 + vendor/fontawesome/all.min.css 图标库，截断/手工清理同型）：
// 先剥成对注释再配平——index/trip.css 注释内本就含 { }，剥后配平天然容忍
// （EQ 探针自证）；残留 /* 报注释未闭合态，残留文本 depth 扫描报括号失配态
// （min<0 或 final≠0），content 字符串实测无括号无假红位
const r161CssBad = [];
for (const cf of ["index.css", "trip.css", "vendor/fontawesome/all.min.css"]) {
  const raw = fs.readFileSync(path.join(ROOT, cf), "utf8");
  const noCmt = raw.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/\/\*/.test(noCmt)) { r161CssBad.push(cf + " 注释未闭合"); continue; }
  let d = 0, min = 0;
  for (const c of noCmt) { if (c === "{") d++; else if (c === "}") d--; if (d < min) min = d; }
  if (d !== 0 || min < 0) r161CssBad.push(cf + ` 括号失配(final=${d},min=${min})`);
}
ok("S3 site css brace/comment integrity", r161CssBad.length === 0, r161CssBad.join("; "));

// r166: 小程序 wxss 结构完整性面（r158/r159/r161/r165 整文件语法族第 5 族，r161
// css 侧 mp 延伸）——此前 grep 实证零断言：mp wxss 三件只有词法面（r56 url()
// 目标实存、r57 var 使用⊆定义、r44/45 class 双向对账全是 matchAll 片段提取），
// 括号失配/注释未闭合全不咬。微信 wxss 编译沿 css 解析语义：漏 } 后后续规则整
// 块被吞、/* 未闭合时其后全文进注释，样式静默失效编译期无感——wxml 未闭合标签
// 微信编译器严格报错（upload 即红，与 r159 mp js 有感面同边界不属咬面）、mp
// json 语法坏 r151/r152 JSON.parse 隐式咬死，均非本断言面。漂移形态=手工编辑
// 漏闭合、编辑器误删、复制粘贴残句。机制：r161 同构——先剥成对注释（非贪婪）
// 再 depth 扫描（min<0 或 final≠0 报括号失配态、残留 /* 报注释未闭合态）；清单
// readdirSync 动态跟随（增删页面自动收编，app.wxss 常驻）。两页 wxss 实测无
// content 字符串括号无假红位，剥注释后配平天然容忍（EQ 探针自证）
const mpWxssBad = [];
{
  const wxssList = [[path.join(MP, "app.wxss"), "app.wxss"]];
  for (const pd of fs.readdirSync(path.join(MP, "pages"), { withFileTypes: true }))
    if (pd.isDirectory())
      wxssList.push([path.join(MP, "pages", pd.name, pd.name + ".wxss"), `pages/${pd.name}/${pd.name}.wxss`]);
  for (const [wf, wl] of wxssList) {
    const raw = fs.readFileSync(wf, "utf8");
    const noCmt = raw.replace(/\/\*[\s\S]*?\*\//g, "");
    if (/\/\*/.test(noCmt)) { mpWxssBad.push(wl + " 注释未闭合"); continue; }
    let dW = 0, mnW = 0;
    for (const c of noCmt) { if (c === "{") dW++; else if (c === "}") dW--; if (dW < mnW) mnW = dW; }
    if (dW !== 0 || mnW < 0) mpWxssBad.push(wl + ` 括号失配(final=${dW},min=${mnW})`);
  }
}
ok("S4 mp wxss brace/comment integrity", mpWxssBad.length === 0, mpWxssBad.join("; "));

// r162: webfonts 字体魔数面（r153 媒体魔数族第 2 族）——全站 fontawesome 图标
// 由这四族字体渲染，r56 只咬存在性（改名/漏入库），本体字节无人咬：woff2 被
// 半截下载/压缩工具截断/手工清理误伤时浏览器仅 console 一条字体加载警告、
// 图标全站豆腐块化，css 本体照常 200（r56/r161 均绿）编译期无感。机制：
// readdirSync 清单（增删字体自动跟随，v4compatibility 同族收编）逐文件按扩展
// 名咬头四字节——.woff2=wOF2、.ttf=sfnt version 1.0（00 01 00 00）；只咬头
// 四字节，尾部/体内字节变化容忍（EQ 探针自证），不锁 size 数字（锁死型假红）
const r162FontBad = [];
const r162FontDir = path.join(ROOT, "vendor/fontawesome/webfonts");
for (const f of fs.readdirSync(r162FontDir).filter((f) => /\.woff2$|\.ttf$/.test(f))) {
  const b = fs.readFileSync(path.join(r162FontDir, f));
  if (f.endsWith(".woff2")) {
    if (b.length < 4 || b.slice(0, 4).toString("latin1") !== "wOF2") r162FontBad.push(`${f} 非法 woff2 头`);
  } else if (b.length < 4 || b[0] !== 0 || b[1] !== 1 || b[2] !== 0 || b[3] !== 0) {
    r162FontBad.push(`${f} 非法 ttf 头`);
  }
}
ok("S3 webfonts magic", r162FontBad.length === 0, r162FontBad.join(", "));

// r57: CSS var() 使用⊆定义（站页 index.css/trip.css 各自独立对账）——var 未定义
// 时该声明整条无效、渲染静默空（回退值缺省形态编译期无感）；var(--X) 引用跨文件
// （vendor）不在面内，fontawesome 自带 :root 自洽不属本站契约。剥块注释再提取
// （定义字面落在注释里不提取）
const varBad = [];
const scanCssVars = (label, cssPath) => {
  const css = fs.readFileSync(cssPath, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const use = new Set([...css.matchAll(/var\(--([A-Za-z][A-Za-z0-9-]*)/g)].map((m) => m[1]));
  const def = new Set([...css.matchAll(/--([A-Za-z][A-Za-z0-9-]*)\s*:/g)].map((m) => m[1]));
  for (const v of use) if (!def.has(v)) varBad.push(`${label} var(--${v}) undefined`);
};
for (const cf of ["index.css", "trip.css"]) scanCssVars(cf, path.join(ROOT, cf));
ok("S3 css vars use subset of def", varBad.length === 0, varBad.join(","));

const wxssUrlBad = [];
const scanWxss = [[path.join(MP, "app.wxss"), "app.wxss"]];
for (const d of fs.readdirSync(path.join(MP, "pages"), { withFileTypes: true }))
  if (d.isDirectory())
    scanWxss.push([path.join(MP, "pages", d.name, d.name + ".wxss"), `pages/${d.name}/${d.name}.wxss`]);
for (const [wf, label] of scanWxss) {
  if (!fs.existsSync(wf)) continue;
  collectCssUrls(wxssUrlBad, `miniprogram/${label}`, wf, path.dirname(wf));
}
ok("S4 wxss url targets exist on disk", wxssUrlBad.length === 0, wxssUrlBad.join(","));

// r57: 小程序 wxss var 使用⊆定义并集——page{} 变量跨文件继承（页面 wxss 可用
// app.wxss page 定义），故对账面是 app.wxss∪pages wxss 定义并集；零使用现状只是
// 面干净不是豁免。剥块注释再提取（站页 scanCssVars 同款正则）
const mpVarUse = new Set();
const mpVarDef = new Set();
for (const [wf] of scanWxss) {
  if (!fs.existsSync(wf)) continue;
  const css = fs.readFileSync(wf, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of css.matchAll(/var\(--([A-Za-z][A-Za-z0-9-]*)/g)) mpVarUse.add(m[1]);
  for (const m of css.matchAll(/--([A-Za-z][A-Za-z0-9-]*)\s*:/g)) mpVarDef.add(m[1]);
}
const mpVarBad = [...mpVarUse].filter((v) => !mpVarDef.has(v));
ok("S4 wxss vars use subset of def", mpVarBad.length === 0, mpVarBad.map((v) => `var(--${v}) undefined`).join(","));

// r58: js dataset.X 读取 ↔ wxml data-x 属性实存。trip.js e.currentTarget.dataset.src
// 读预览图源，wxml 挂载点改名（data-src→data-imgsrc）后 js 侧静默 undefined、
// imgFail 兜底挂载失效编译期无感；r43 根字段对账排除 wx:for 作用域变量不落
// data- 属性面，r53 只咬注入键。HTML data 属性名全小写化（data-srcX 属性读出
// dataset.srcx），故对账前 js 侧统一 toLowerCase；键名只取字母数字连字符形态
const dsBad = [];
for (const d of fs.readdirSync(path.join(MP, "pages"), { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const jf = path.join(MP, "pages", d.name, d.name + ".js");
  const wf = path.join(MP, "pages", d.name, d.name + ".wxml");
  if (!fs.existsSync(jf) || !fs.existsSync(wf)) continue;
  const wxmlTxt = fs.readFileSync(wf, "utf8");
  const dsAttrs = new Set([...wxmlTxt.matchAll(/data-([a-z][a-z0-9-]*)=/g)].map((m) => m[1]));
  const jsTxt = fs.readFileSync(jf, "utf8");
  for (const m of jsTxt.matchAll(/dataset\.([A-Za-z][A-Za-z0-9]*)/g)) {
    if (!dsAttrs.has(m[1].toLowerCase())) dsBad.push(`${d.name}.js dataset.${m[1]} no data-attr`);
  }
}
ok("S4 dataset read has wxml data attr", dsBad.length === 0, dsBad.join(","));

// ---- S3 404 page (r34) ----
// GitHub Pages 项目站的未匹配路径由 404.html 接管：缺省时 GitHub 默认 404 页
// 脱离站点风格与 CSP 授权面，且访客没有回首页的路。守卫钉死存在性/授权面/回流
const p404Path = path.join(ROOT, "404.html");
const p404 = fs.existsSync(p404Path) ? fs.readFileSync(p404Path, "utf8") : "";
ok(
  "S3 404.html exists with site CSP",
  p404 !== "" && cspOf(p404) !== "" && cspOf(p404) === cspOf(tplSrc),
  p404 ? "CSP mismatch with trip template" : "file missing"
);
ok(
  "S3 404.html no inline surface",
  p404 !== "" && !/<style[\s>]/.test(p404) && !/<script(?![^>]*\bsrc=)[^>]*>/.test(p404),
  p404 ? "inline style/script present" : "file missing"
);
ok(
  "S3 404.html routes back home",
  p404.includes('href="index.html"'),
  p404 ? "no index.html link" : "file missing"
);

// ---- S3 README wiring (r35) ----
// README 是仓库门面：引用的脚本/数据/目录若被退役或改名（如 Canvas 瓦片管线
// 三脚本退役后 README 仍挂着 node ci/build-map-*.mjs），照着跑直接 No such
// file。两路对账实存：(a) 反引号内联 token——剥围栏后扫（围栏 ``` 本身是三连
// 反引号，不剥会错位配对、首栏之后 token 全成 prose 碎片假绿），跳过含空白
// （命令行）、URL、tripN 占位、gitignored 本机档案（.local/.zcode CI checkout
// 不存在）；(b) 围栏代码块逐词——首版只扫内联时两个退役脚本躺在 ```sh 块里
// 漏网（首跑 141/0 假绿实锤），命令名与 -flag 跳过，带扩展名或含 / 的词当路径。
const readmeSrc = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
const readmeBad = [];
const readmeCheck = (tok) => {
  if (/^https?:/.test(tok)) return;
  if (/^tripN\./.test(tok)) return;
  if (/^\.(local|zcode)\b/.test(tok)) return;
  if (!fs.existsSync(path.join(ROOT, tok.replace(/\/$/, "")))) readmeBad.push(tok);
};
const readmeInline = readmeSrc.replace(/```[\s\S]*?```/g, "\n");
for (const m of readmeInline.matchAll(/`([^`]+)`/g)) {
  const tok = m[1];
  if (/\s/.test(tok)) continue; // 命令行不是路径
  readmeCheck(tok);
}
for (const b of readmeSrc.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) {
  for (const line of b[1].split("\n")) {
    for (const tok of line.split(/\s+/)) {
      if (!tok || tok.startsWith("-")) continue; // 命令名/flag
      if (/\.(md|py|mjs|js|json|html|css|yml|txt)$/.test(tok) || /^[\w.-]+\/[\w./-]*$/.test(tok))
        readmeCheck(tok);
    }
  }
}
ok("S3 README referenced files all exist", readmeBad.length === 0, readmeBad.join(","));

// 示例篇号对账（r41）：README 围栏示例命令硬编码 tripN.md（lint_trip.py/
// create_trip.py 照着跑的对象）——r37 index og:image 同族的最新篇手工同步面：
// 发新篇忘改时示例静默指向旧篇，r35 只查文件实存（tripN.md 永远在库）零反应。
// 对账：围栏内具体篇号必须 == config date 最新一篇；tripN 占位不算（r35 同款
// 排除），围栏内一个具体篇号都没有也算红（示例要能照着跑）。
const newestNo = socialTripPages
  .slice()
  .sort((a, b) => (socialCfgByLink[a]?.date || "").localeCompare(socialCfgByLink[b]?.date || ""))
  .at(-1)
  .match(/^trip(\d+)\.html$/)[1];
const fenceTripNos = [];
for (const b of readmeSrc.matchAll(/```[^\n]*\n([\s\S]*?)```/g))
  for (const m of b[1].matchAll(/\btrip(\d+)\.md\b/g)) fenceTripNos.push(m[1]);
ok(
  "S3 README example targets newest trip",
  fenceTripNos.length > 0 && fenceTripNos.every((n) => n === newestNo),
  `fenced tripN.md = ${fenceTripNos.join(",") || "(none)"}, newest = trip${newestNo}`
);

// ---- S4 retirement ----
for (const f of ["map-logic.js", "map-draw.js", "map-gesture.js", "map-frame.js"]) {
  ok("S4 retired " + f, !fs.existsSync(path.join(IDX, f)));
}
ok("S4 retired data/map-geo.js", !fs.existsSync(path.join(MP, "data", "map-geo.js")));
// residual reference scan across miniprogram sources
const RESIDUAL = /map-logic|map-draw|map-gesture|map-frame|map-geo|qCurve|pctX/;
const residual = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|wxml|wxss|json)$/.test(e.name)) {
      if (RESIDUAL.test(fs.readFileSync(p, "utf8"))) residual.push(path.relative(MP, p));
    }
  }
}
walk(MP);
ok("S4 zero residual engine references", residual.length === 0, residual.join(","));

// wxml wx:key 对账（r40）：wx:key 引用 item 上不存在的属性时微信渲染期忽略 key
// 并打 console warning（列表 diff 退化为默认序），编译器不报错、页面照常渲染——
// r40 实锤 trip.wxml 外层 wx:key="index" 而块只有 blockIdx（trip.js toSections
// 注入），内层 gallery 早已用对。静态对账：每个 wx:key="X"（*this 除外）必须在
// 同名 page.js 里出现 X: 属性字面量。字面量级：属性经展开/计算键注入会假红，
// 本库现无此形态。
const keyBad = [];
for (const d of fs.readdirSync(path.join(MP, "pages"), { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const wxml = path.join(MP, "pages", d.name, d.name + ".wxml");
  if (!fs.existsSync(wxml)) continue;
  const js = fs.readFileSync(path.join(MP, "pages", d.name, d.name + ".js"), "utf8");
  for (const m of fs.readFileSync(wxml, "utf8").matchAll(/wx:key="([^"]+)"/g)) {
    if (m[1] === "*this") continue;
    if (!new RegExp("\\b" + m[1] + "\\s*:").test(js)) keyBad.push(`${d.name}.wxml wx:key="${m[1]}"`);
  }
}
ok("S4 wxml wx:key property inventory", keyBad.length === 0, keyBad.join(","));

// wxml 事件处理器对账（r42）：bind/catch/mut-bind 指向 page.js 里不存在的函数时
// 点按静默无反应，编译器不报错（wx:key 缺属性同族：改名/删方法忘改 wxml 的
// 死点面）。对账：每个 wxml 事件绑定名必须在同名 page.js 出现 name( 定义形态
// （本库全部 2 空格缩进 Page({}) 方法字面量）；绑定名≠调用名（this.fn( 误当
// 定义会假绿），这里只认定义位。字面量级：函数经变量间接注入会假红，本库无
// 此形态。
const bindBad = [];
for (const d of fs.readdirSync(path.join(MP, "pages"), { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const wxml = path.join(MP, "pages", d.name, d.name + ".wxml");
  if (!fs.existsSync(wxml)) continue;
  const js = fs.readFileSync(path.join(MP, "pages", d.name, d.name + ".js"), "utf8");
  for (const m of fs.readFileSync(wxml, "utf8").matchAll(/\b(?:bind|catch|mut-bind)[a-z]+="([a-zA-Z]+)"/g)) {
    if (!new RegExp("^  " + m[1] + "\\s*\\(", "m").test(js)) bindBad.push(`${d.name}.wxml bind=${m[1]}`);
  }
}
ok("S4 wxml event handler inventory", bindBad.length === 0, bindBad.join(","));

// wxml 根字段绑定对账（r43）：{{X}} 引用 page.js data/setData 里不存在的字段
// 时静默渲染 undefined，编译器不报错（wx:key r40 / 事件绑定 r42 同层第三洞：
// 改字段名忘改 wxml 的空渲染面）。提取 {{}} 内标识符，排除成员访问（. 后缀，
// item.imgs.length 的 imgs/length 不是根字段）、wx:for 作用域变量（item/im/
// index）与关键字，剩余 token 视为根字段，要求同名 page.js 存在 \bX\s*: 字
// 面量（data 初始键与 setData 键同形态）。字面量级：字段经计算键注入会假红，
// 本库无此形态。
const SCOPES = new Set(["item", "im", "index", "true", "false"]);
const fieldBad = [];
for (const d of fs.readdirSync(path.join(MP, "pages"), { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const wxml = path.join(MP, "pages", d.name, d.name + ".wxml");
  if (!fs.existsSync(wxml)) continue;
  const js = fs.readFileSync(path.join(MP, "pages", d.name, d.name + ".js"), "utf8");
  const ids = new Set();
  for (const m of fs.readFileSync(wxml, "utf8").matchAll(/\{\{([\s\S]+?)\}\}/g))
    // 先剥字符串字面量：item.t === 'h1' 的 'h1' 是块类型比较值，不是数据字段
    // （首版不剥 5 假红实锤：h1/p/img/video/li 全部来自这类比较串）
    for (const t of m[1].replace(/'[^']*'|"[^"]*"/g, " ").matchAll(/(?<![\w.])[a-zA-Z_]\w*/g)) ids.add(t[0]);
  for (const id of ids) {
    if (SCOPES.has(id)) continue;
    if (!new RegExp("\\b" + id + "\\s*:").test(js)) fieldBad.push(`${d.name}.wxml {{${id}}}`);
  }
}
ok("S4 wxml root field inventory", fieldBad.length === 0, fieldBad.join(","));

// wxml class 对 wxss 选择器对账（r44）：class 名 typo 时元素静默裸奔无样式，
// 编译器不报错（wx:key r40 / 事件绑定 r42 / 根字段 r43 同层第四洞）。提取
// 静态 class="..." 逐 token，要求页面 wxss 或 app.wxss（小程序全局层并入每
// 页）存在 .token 选择器（后界字符类：复合选择器 .a.b 的 b 以 . 起头算命中，
// h1 不许被 .h1-bar 前缀骗过）。字面量级：动态 class="{{...}}" 表达式态不在
// 提取面（本库两页 wxml class 全静态，动态态上线时再扩展）。
const cssBad = [];
const appCss = fs.readFileSync(path.join(MP, "app.wxss"), "utf8");
for (const d of fs.readdirSync(path.join(MP, "pages"), { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const wxml = path.join(MP, "pages", d.name, d.name + ".wxml");
  if (!fs.existsSync(wxml)) continue;
  const css = fs.readFileSync(path.join(MP, "pages", d.name, d.name + ".wxss"), "utf8");
  const tokens = new Set();
  for (const m of fs.readFileSync(wxml, "utf8").matchAll(/class="([^"]*)"/g))
    for (const t of m[1].trim().split(/\s+/)) if (t && !t.includes("{")) tokens.add(t);
  for (const t of tokens) {
    const sel = new RegExp("\\." + t + "(?=[\\s,{.:#+~>:[\\]])");
    if (!sel.test(css) && !sel.test(appCss)) cssBad.push(`${d.name}.wxml .${t}`);
  }
}
ok("S4 wxml class selector inventory", cssBad.length === 0, cssBad.join(","));

// wxss 死规则反向对账（r45）：wxss 里有选择器但 wxml 没有任何元素引用时是死代码，
// 编译器不报错、静默膨胀（r44 正向是「wxml 写了类名没写规则」，这里是镜像的
// 「wxml 改名/删节点后旧规则残留」同族静默面）。页面 wxss 对本页 wxml 静态 class
// 逐 token 反查；app.wxss 共享层对两页 wxml 并集反查（共享类被任一页引用即活）。
// 字面量级：动态 class 表达式态不在反查面（r44 已证实两页 wxml class 全静态）；
// page 元素选择器与 @keyframes 帧名（无点前缀）天然不在 .token 提取面。
const deadCss = [];
const usedAll = new Set();
for (const d of fs.readdirSync(path.join(MP, "pages"), { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const wxml = path.join(MP, "pages", d.name, d.name + ".wxml");
  if (!fs.existsSync(wxml)) continue;
  const wxmlText = fs.readFileSync(wxml, "utf8");
  const used = new Set();
  for (const m of wxmlText.matchAll(/class="([^"]*)"/g))
    for (const t of m[1].trim().split(/\s+/)) if (t) used.add(t);
  for (const t of used) usedAll.add(t);
  const css = fs.readFileSync(path.join(MP, "pages", d.name, d.name + ".wxss"), "utf8");
  const dead = new Set();
  // url(...) 括号内容先剥（r56 探针实锤：url("img/a.png") 的文件名 .png 被
  // .token 正则当选择器抓成假死规则——wxss 引包内图后 r45 必假红，提取面收口）
  for (const m of css.replace(/url\([^)]*\)/g, "").matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/g))
    if (!used.has(m[1])) dead.add(m[1]);
  for (const t of dead) deadCss.push(`${d.name}.wxss .${t}`);
}
for (const m of appCss.replace(/url\([^)]*\)/g, "").matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/g))
  if (!usedAll.has(m[1])) deadCss.push(`app.wxss .${m[1]}`);
ok("S4 wxss dead rule inventory", deadCss.length === 0, deadCss.join(","));
// r208: app.wxss page 元素选择器+keyframes 帧接线（r44/r45 双向对账池含
// appCss，但 .token 提取面只抓点前缀选择器——上方注释自证 page 元素选择器
// 与 @keyframes 帧名「天然不在提取面」=盲区）。漂移形态：(1) page 全局版式
// 块删/值漂——米白底/墨色字/Noto 衬线断（r151 锁的是 app.json window 窗口层
// backgroundColor，内容区 page 层第二源零锁，双源单点漂移=同值互锁）；(2)
// @keyframes fadein 与 .fade-in 的 animation: fadein 引用失配——淡入动画
// css 编译期静默失效。零新增读取：appCss 为 r44 块顶层既有变量，判据纯内存
// regex 单 ok（r207 形制）。容忍面记注释：backgroundTextStyle/fadein 关键帧
// 内部百分比与 transform 值面不锁（动画曲线调优合法漂移，超最小面）；.kicker/
// .accent 值面由 .token 对账兜存在性不锁具体色值。
ok("S4 app.wxss page frame contract",
   /^page \{$/m.test(appCss) &&
   appCss.includes("background: #f8f4ec;") &&
   appCss.includes('font-family: "Noto Serif SC"') &&
   /@keyframes fadein/.test(appCss) &&
   /\.fade-in \{[^}]*animation: fadein/.test(appCss),
   "page 版式块漂移或 fadein 帧接线断");
// r211: index.wxss 浮层穿透与地图尺寸面（r44/r45 只对账 class token↔选择器
// 存在性，块内属性面零涉）。漂移形态：(1) .brand/.stats 删 pointer-events:
// none——浮层带（顶部品牌/底部统计）拦截地图触摸，v6 撤页面 catch 后手势全
// 靠组件自理（12/22 行注释双处明档「不拦截地图拖动」），浮层拦截=地图即首
// 页交互死，编译期无感（css 属性不在 class 提取面，全门禁 grep 零命中实底）；
// (2) .map 删 width/height 100%——absolute 无尺寸收缩不定（2771 只锁
// position: absolute 一半，塌陷面零涉）。判据四条 [^}]* 否定类同块语义一次
// 锁（r208 形制）。零新增读取：wxss 为 1981 既有变量。容忍面记注释：.accent
// 色值/字号/间距/text-shadow 投影值面不锁（视觉调优合法漂移，超最小面）；
// pointer-events 改 auto=失配红 loud（穿透设计变更该红）。
ok("S4 index.wxss overlay pass-through",
   /\.brand \{[^}]*pointer-events: none/.test(wxss) &&
   /\.stats \{[^}]*pointer-events: none/.test(wxss) &&
   /\.map \{[^}]*width: 100%/.test(wxss) &&
   /\.map \{[^}]*height: 100%/.test(wxss),
   "浮层拦截地图手势或地图尺寸塌——穿透/铺底断");
// r212: trip.wxss 回顶浮钮悬浮契约（r44/r45 只对账 class token↔选择器存在
// 性，块内属性面零涉；r112 锁 goTop 点按行为级+r100 锁 showTop 显隐链，但
// 「浮钮悬浮」本身靠 css position: fixed——删/值漂 static 时浮钮退回文档流
// 末尾（wxml 119 页面最底），滚到底才见=回顶钮交互死，r112 mock 无法锁 css。
// z-index: 10 同族——删则浮钮被内容压住。编译期无感。判据两条 [^}]* 否定类
// 同块语义一次锁（r211 形制）。读取：trip.wxss 无顶层命名变量（r44/r45/r166
// 均 readdirSync 循环内读），新增 existsSync 三元读取零抛错面（文件缺失红
// 本块判据不炸执行）。容忍面记注释：back-top-arrow 三角 border 值面/圆钮尺
// 寸 44px/阴影不锁（视觉调优合法漂移，超最小面）；fixed 改 absolute=失配红
// loud（悬浮语义变更该红）。
const tWx = fs.existsSync(path.join(MP, "pages", "trip", "trip.wxss")) ?
  fs.readFileSync(path.join(MP, "pages", "trip", "trip.wxss"), "utf8") : "";
ok("S4 trip.wxss back-top floating contract",
   /\.back-top \{[^}]*position: fixed/.test(tWx) &&
   /\.back-top \{[^}]*z-index: 10/.test(tWx),
   "回顶浮钮悬浮语义断——随流滚走或被内容压住");
// r213: trip.css 灯箱浮层契约（r75/r79 只对账 class token↔选择器存在性，块
// 内属性面零涉；r109 锁 openLightbox classList.add 行为级，但「全屏浮层」本
// 身靠 css）。漂移形态：(1) position: fixed 删/漂 static——灯箱退回文档流
// （body 末尾），滚到底才见=点图无响应感，r109 mock 无法锁 css；(2) display:
// none 删——页面加载即全屏黑罩（rgba 0.92）盖死内容；(3) .lightbox.open 的
// display: flex 删——open 态不显示（display 继承 none），漂 block=flex 居中
// 断。编译期无感（css 属性不在 class 提取面，tripCss 词面门禁零命中实底）。
// 容忍面记注释：z-index: 999 不锁——全 trip.css 无第二 z-index 且 header 无
// fixed/sticky，删后文档序末尾仍天然在上（语义冗余）；94vw/92vh 边界与阴影
// /蒙层色值不锁（视觉调优合法漂移，超最小面）。
ok("S4 trip.css lightbox overlay contract",
   /\.lightbox \{[^}]*position: fixed/.test(tripCssTxt) &&
   /\.lightbox \{[^}]*display: none/.test(tripCssTxt) &&
   /\.lightbox\.open \{[^}]*display: flex/.test(tripCssTxt),
   "灯箱浮层语义断——随流滚走、常显盖屏或 open 态不显");
// r214: index.css 封面块锚定与裁切契约（4548 复合选择器只对账 class token↔
// 选择器存在性，块内属性面零涉，object-fit 全门禁 grep 零命中实底）。漂移形
// 态：(1) .trip-cover 删 position: relative——.stamp absolute 挂最近定位祖
// 先（.trip-card 基态无定位），脱管到视口顶部=邮戳乱飞；(2) 删 min-height:
// 250px——img height: 100% 父级无定高无法解析，封面比例失控塌陷；(3) 删
// overflow: hidden——img 溢出裁切断（圆角卡片溢字面）；(4) img 删 object-fit:
// cover——封面拉伸变形；(5) .stamp 删 position: absolute——邮戳退文档流顶
// 出封面。编译期无感（css 属性不在 class 提取面）。88 行媒体查询 210px 是
// 窄屏覆盖面，regex 从 57 主块咬 250px 不误中（预检实测）。容忍面记注释：
// 250px 值漂红 loud 可接受（封面版式变更该红，r212 形制）；.stamp 背景/字
// 号/padding 与 hover 阴影/translateY 不锁（视觉调优合法漂移，超最小面）。
ok("S4 index.css cover stamp contract",
   /\.trip-cover \{[^}]*position: relative/.test(idxCss) &&
   /\.trip-cover \{[^}]*min-height: 250px/.test(idxCss) &&
   /\.trip-cover \{[^}]*overflow: hidden/.test(idxCss) &&
   /\.trip-cover img \{[^}]*object-fit: cover/.test(idxCss) &&
   /\.trip-cover \.stamp \{[^}]*position: absolute/.test(idxCss),
   "封面块锚定/定高/裁切或邮戳锚定断——脱管乱飞、塌陷或变形");
// r215: 404 页出路契约（4400 明档纯手工面：r33 块只咬「引用→文件存在」，
// href="#" 或删行时引用集缩小照绿；4441 head 契约只对账 head。body 四条出
// 路（site-title 品牌链接/back-link 返回/copy-button 回按钮/footer 更多手
// 帖）零涉实底（grep copy-button 全门禁零命中）。漂移形态：href 改 # /
// 删行——404 死胡同（迷路页无出路）。编译期无感（纯静态页无 js 对账池）。
// class/文案上下文词面锁：改名/重排红 loud 可接受（404 结构变更该红，无
// 对账兜底）。
const h404 = fs.existsSync(path.join(ROOT, "404.html"))
  ? fs.readFileSync(path.join(ROOT, "404.html"), "utf8") : "";
ok("S4 404 page egress contract",
   h404.includes('class="site-title"><a href="index.html"') &&
   h404.includes('class="back-link" href="index.html"') &&
   h404.includes('class="copy-button" href="index.html"') &&
   h404.includes('href="index.html">更多手帖'),
   "404 出路断——迷路页返回链接断死胡同");
// r216: index.css 卡片 grid 布局契约（2868 词面只锁 .trip-card 存在性、r139/r90
// 行为级只锁 js 装配——块内 grid 属性面零涉实底）。漂移形态：(1) 删 display:
// grid——卡片退块流纵排崩（封面全宽在上正文在下），且 760px 媒体查询 1fr 对非
// grid 无效=窄屏覆盖面静默死；(2) 删 grid-template-columns: 380px 1fr——grid
// 无列定义塌单列 auto，同纵排崩。编译期无感（css 属性不在 class 提取面）。
// 3 处 .trip-card 起手（主块+760px+reduced-motion 两媒体查询）regex 带属性断
// 言不误中，node 预检实测。容忍面记注释：760px 媒体查询 1fr 行不锁（跨 @media
// 头正则超最小面，主块列定义在=窄屏挤压退化非断）；.trip-card overflow: hidden
// 不锁（无 border-radius 纯装饰裁切弱影响）；背景/边框/hover/transition 视觉
// 调优不锁（超最小面）。
ok("S4 index.css trip-card grid contract",
   /\.trip-card \{[^}]*display: grid/.test(idxCss) &&
   /\.trip-card \{[^}]*grid-template-columns: 380px 1fr/.test(idxCss),
   "卡片 grid 布局断——退块流纵排崩或列定义塌陷");
// r217: trip.css 正文媒体溢出防线契约（5778 行为级 mock 词非 css 属性、
// site-head 全门禁零命中——块内属性面零涉实底）。漂移形态：(1) img 删
// width: 100%——宽图溢出 .wrap 780px 容器横向撑破版式（figure img 与裸
// img 共用 64 行复合选择器块）；(2) video 删 width: 100%——视频同族溢出。
// width: 100% 全文件恰 2 处（img+video）与判据一一对应，node 预检实测。
// 编译期无感（css 属性不在 class 提取面）。容忍面记注释：display: block
// 删=inline 基线缝隙弱影响不锁；border/box-shadow/cursor: zoom-in 视觉
// 调优不锁；.site-head flex 布局面留后续扫描序列（判空记录）。
ok("S4 trip.css media width contract",
   /#markdown-content img \{[^}]*width: 100%/.test(tripCssTxt) &&
   /#markdown-content video \{[^}]*width: 100%/.test(tripCssTxt),
   "正文媒体溢出防线断——宽图或视频横向撑破版式");
// r218: trip.css 头部横排布局契约（r217 判空留下的 .site-head flex 布局面，
// site-head 全门禁零命中实底）。漂移形态：(1) 删 display: flex——品牌标题与
// 返回链接退块流各占一行=头部横排崩；(2) 删 justify-content: space-between
// ——back-link 不推右端，与品牌挤左贴死。display: flex 全文件 3 处
// （.site-head/.article-meta/.lightbox.open）起手锁死只咬 .site-head，
// space-between 全文件唯一，node 预检实测。编译期无感（css 属性不在 class
// 提取面）。容忍面记注释：align-items: baseline 基线对齐弱视觉不锁；
// padding/border-bottom 视觉调优不锁（超最小面）。
ok("S4 trip.css site-head layout contract",
   /\.site-head \{[^}]*display: flex/.test(tripCssTxt) &&
   /\.site-head \{[^}]*justify-content: space-between/.test(tripCssTxt),
   "头部横排布局断——品牌与返回链接叠行或挤左贴死");
// r219: index.css 头部/小节横排布局契约（r218 同款 .site-head flex 布局面
// 首页端收编 + .section-label 小节横排同族）。漂移形态：(1) .site-head 删
// display: flex——品牌与返回链接退块流叠行；(2) 删 space-between——返回链接
// 不推右端挤左贴死；(3) .section-label 删 display: flex——小节标签与延伸线
// 退块流各占一行；(4) .section-label::after 删 flex: 1——延伸线塌 0 宽。
// 三起手全文件各唯一、space-between 全文件唯一、第二处 flex: 1 在
// .trip-excerpt 起手不同不误中，node 预检实测。编译期无感（css 属性不在
// class 提取面）。容忍面记注释：align-items: baseline 基线对齐弱视觉不锁；
// .trip-list gap 间距/footer/empty-tip 视觉调优不锁（超最小面）。
ok("S4 index.css head/label layout contract",
   /\.site-head \{[^}]*display: flex/.test(idxCss) &&
   /\.site-head \{[^}]*justify-content: space-between/.test(idxCss) &&
   /\.section-label \{[^}]*display: flex/.test(idxCss) &&
   /\.section-label::after \{[^}]*flex: 1/.test(idxCss),
   "头部/小节横排布局断——品牌叠行挤左或小节延伸线塌陷");
// r220: index.css 版心/列表/统计布局契约（r216 收 .trip-card 时判空留下的
// .trip-list 容器 grid 间距模型 + .wrap 版心 + .hero .stat-row 横排同族）。
// 漂移形态：(1) .trip-list 删 display: grid——卡片退块流且 grid gap 失效
// 卡片贴死纵排（单列 grid 无列定义，间距全靠 gap）；(2) .wrap 删
// max-width: 1080px——版心全宽拉伸破版式（margin: 0 auto 无约束可居中）；
// (3) .hero .stat-row 删 display: flex——三项统计退块流叠行。三起手全文件
// 各唯一、1080px 值面锁死（版心变更该红 loud 可接受），node 预检实测。
// 编译期无感（css 属性不在 class 提取面）。容忍面记注释：.trip-list
// gap: 34px/padding-bottom 间距调优不锁；.wrap padding/hero padding 及
// kicker/h1/p 字号字距视觉调优不锁（超最小面）。
ok("S4 index.css trip-list/wrap/statrow layout contract",
   /\.trip-list \{[^}]*display: grid/.test(idxCss) &&
   /\.wrap \{[^}]*max-width: 1080px/.test(idxCss) &&
   /\.hero \.stat-row \{[^}]*display: flex/.test(idxCss),
   "版心/列表/统计布局断——卡片贴死或版心全宽或统计叠行");
// r221: index.css 卡片内容列/标签横排契约（r219 判空记录的 .trip-excerpt
// flex: 1 推底链收编 + .trip-body 纵列 + .spot-tags 标签横排同族）。
// 漂移形态：(1) .trip-body 删 display: flex 或 flex-direction: column——
// 子元素退块流，flex: 1 推底失效，等高卡片 read-more/spot-tags 不贴底对齐崩；
// (2) .trip-excerpt 删 flex: 1——同上推底链断（r219 判空记录收编）；(3) 
// .spot-tags 删 display: flex——span 退 inline 文本流，flex gap 失效标签贴死；
// (4) 删 flex-wrap: wrap——标签多时 nowrap 溢出卡片。三起手全文件各唯一、
// flex: 1 恰 2 处（.trip-excerpt 端与 r219 已锁 ::after 端起手不同不误中）、
// flex-direction: column/flex-wrap: wrap 各 1 处，node 预检五判据 true 实测。
// 编译期无感（css 属性不在 class 提取面）。容忍面记注释：.trip-body padding、
// .spot-tags gap: 8px/label 字号边框及各 hover 视觉调优不锁（超最小面）。
ok("S4 index.css trip-body/excerpt/spottags contract",
   /\.trip-body \{[^}]*display: flex/.test(idxCss) &&
   /\.trip-body \{[^}]*flex-direction: column/.test(idxCss) &&
   /\.trip-excerpt \{[^}]*flex: 1/.test(idxCss) &&
   /\.spot-tags \{[^}]*display: flex/.test(idxCss) &&
   /\.spot-tags \{[^}]*flex-wrap: wrap/.test(idxCss),
   "卡片内容列/标签横排断——摘要推底失效或标签贴死溢出");
// r222: trip.css 版心/元信息/灯箱图尺寸契约（r220 index.css .wrap 同族 trip 端
// 版心 + r221 .spot-tags 同族 .article-meta + .lightbox img 视口约束防线）。
// 漂移形态：(1) .wrap 删 max-width: 780px——正文版心全宽拉伸破阅读宽度；
// (2) .article-meta 删 display: flex——日期/位置/时长元信息退块流叠行；
// (3) 删 flex-wrap: wrap——长元信息 nowrap 溢出；(4) .lightbox img 删
// max-width: 94vw 或 max-height: 92vh——灯箱大图溢出视口破窗。五起手与
// 780px/94vw/92vh 值面全文件各唯一，node 预检五判据 true 实测。编译期无感
// （css 属性不在 class 提取面）。容忍面记注释：.article-meta gap: 20px 间距
// 与字号视觉调优不锁；.lightbox img box-shadow/border 重置不锁（超最小面）。
ok("S4 trip.css wrap/meta/lightbox-img contract",
   /\.wrap \{[^}]*max-width: 780px/.test(tripCssTxt) &&
   /\.article-meta \{[^}]*display: flex/.test(tripCssTxt) &&
   /\.article-meta \{[^}]*flex-wrap: wrap/.test(tripCssTxt) &&
   /\.lightbox img \{[^}]*max-width: 94vw/.test(tripCssTxt) &&
   /\.lightbox img \{[^}]*max-height: 92vh/.test(tripCssTxt),
   "版心/元信息/灯箱图断——正文全宽或元信息叠行或灯箱图溢出视口");
// r223: trip.css 灯箱居中模型契约（r213 主块 fixed/none/open flex 三属性
// 收编时留下的 align-items/justify-content 居中面，flex 态激活后的展示模型）。
// 漂移形态：(1) .lightbox 删 align-items: center——flex 交叉轴默认 stretch，
// 灯箱图贴顶拉伸不居中；(2) 删 justify-content: center——主轴默认 flex-start
// 灯箱图贴左上角。open display: flex 在（r213）而居中模型在（本块）——两块
// 任缺其一灯箱展示崩。两起手 .lightbox \{ 全文件唯一、align-items:
// center/justify-content: center 全文件各唯一，node 预检两判据 true 实测。
// 编译期无感（css 属性不在 class 提取面）。容忍面记注释：cursor: zoom-out
// 关闭提示视觉调优不锁（超最小面）。
ok("S4 trip.css lightbox centering contract",
   /\.lightbox \{[^}]*align-items: center/.test(tripCssTxt) &&
   /\.lightbox \{[^}]*justify-content: center/.test(tripCssTxt),
   "灯箱居中断——图贴顶拉伸或贴左上角");
// r224: index.css 移动端断点单列契约（r216 .trip-card 桌面双列 grid 的响应
// 式延伸线，r216 判空记录「760px 媒体查询 1fr 行不锁」收编）。
// 漂移形态：(1) @media (max-width: 760px) 断点词被改/删——移动端断点失效，
// 窄屏沿用桌面 380px 定宽双列溢出破版；(2) media 块内删
// grid-template-columns: 1fr——断点在但卡片继承桌面双列同溢出。760px 词面
// 全文件唯一（r216 判据只咬桌面 .trip-card \{ 起手不涉 media），node 预检
// 两判据 true 实测。编译期无感（css 属性不在 class 提取面）。容忍面记注释：
// media 块内 .trip-cover min-height: 210px 移动端封面高度调优不锁（超最小面）。
ok("S4 index.css mobile-breakpoint singlecol contract",
   /@media \(max-width: 760px\)/.test(idxCss) &&
   /@media \(max-width: 760px\) \{[^}]*grid-template-columns: 1fr/.test(idxCss),
   "移动端单列断——380px 定宽列窄屏溢出破版");
// r225: trip.css 加载/错误 fallback 布局契约（r222 已收 wrap/article-meta、
// r223 已收 lightbox 居中，fallback UI 布局主线末块；5773 行行为级 mock 只
// 咬 error-container hidden 态、4571 行注释只记 UI 静态标记产出——属性级
// css 块全门禁零锁实底）。
// 漂移形态：(1) 删 text-align: center——加载中/加载失败提示左对齐破版式；
// (2) 删 padding: 80px 0——fallback 区垂直空间塌缩贴顶视觉失衡。加载态与
// 错误态共用此复合选择器块，任删其一两态同崩。node 预检两判据 true 实测
// （复合起手全文件唯一，text-align: center 他处 2 端起手不同不误中）。
// 编译期无感（css 属性不在 class 提取面）。容忍面记注释：color: var(
// --ink-soft) 弱化字色视觉调优不锁（超最小面）。
ok("S4 trip.css fallback layout contract",
   /\.loading-indicator, \.error-container \{[^}]*text-align: center/.test(tripCssTxt) &&
   /\.loading-indicator, \.error-container \{[^}]*padding: 80px 0/.test(tripCssTxt),
   "fallback 居中断——提示左对齐或贴顶失衡");
// r226: trip.css 小节标题左线版式契约（r217 收 img/video 全宽时容忍面记
// display: block 与 cursor: zoom-in 不锁，h2 块全门禁零命中实底——游记
// 版式核心视觉面末收）。
// 漂移形态：(1) h2 删 border-left: 4px solid var(--accent)——小节标记消
// 失，游记全篇 h2 与正文无视觉区分流水化；(2) 删 padding-left: 14px——
// 左线贴字破间距。blockquote 的 border-left: 3px solid var(--line) 起手
// 不同不误中，4px 值面全文件唯一。node 预检两判据 true 实测。编译期无感
// （css 属性不在 class 提取面）。容忍面记注释：h2 font-size/margin/
// letter-spacing 视觉调优不锁（超最小面）。
ok("S4 trip.css h2 leftline contract",
   /#markdown-content h2 \{[^}]*border-left: 4px solid var\(--accent\)/.test(tripCssTxt) &&
   /#markdown-content h2 \{[^}]*padding-left: 14px/.test(tripCssTxt),
   "小节左线断——游记版式核心标记消失流水化");
// r227: trip.css 正文排版契约（p 段落间距+列表缩进阅读主线，r211-r226
// 收录清单零涉——#markdown-content p / ul,ol 块全门禁零命中实底）。
// 漂移形态：(1) p 删 margin: 0 0 1.4em——段落全贴死正文密不透风阅读节奏
// 崩；(2) ul,ol 删 padding-left: 1.6em——列表顶格与正文混排层级消失。
// 两词面全文件各唯一（p 简写与 ul/ol margin-bottom: 1.4em 属性形态不
// 同不误中）。node 预检两判据 true 实测。编译期无感（css 属性不在 class
// 提取面）。容忍面记注释：p/ul 字号与 li margin-bottom 间距调优不锁（超
// 最小面）。
ok("S4 trip.css body typography contract",
   /#markdown-content p \{[^}]*margin: 0 0 1\.4em/.test(tripCssTxt) &&
   /#markdown-content ul, #markdown-content ol \{[^}]*padding-left: 1\.6em/.test(tripCssTxt),
   "正文排版断——段落贴死或列表顶格阅读崩");
// r228: index.html 静态壳可见性契约（r211-r227 收录清单零涉——empty-tip
// 静态 hidden 属性与「关于」导航链接全门禁零命中实底：r49 只咬 JS 消费 id
// 的 id= 词面（6765）、r30 只咬 script defer/link 词面（2852）、r55 只对账
// 现存 fragment href 的目标不要求链接存在、3879/3883 是行为级 mock 不碰
// index.html 静态侧）。
// 漂移形态两件：(1) empty-tip 删 hidden 属性——index.js 成功路径从不写
// hidden=true（静态属性是唯一藏身处），每个有内容的页永久假空提示「手帖
// 还在路上……」；(2) 删「关于」导航链接——站点导航失去关于入口，footer
// 说明不可达。完整 <a href+>关于</a> 形制全文件唯一（48 行 r55 注释同词面
// 被完整形制排除不误中）。node 预检两判据 true 实测。零新增读取：
// indexHtml 为 r30 块顶层既有变量。编译期无感（html 属性不在 class 提取
// 面）。容忍面记注释：empty-tip 文案改写与 nav「游记」链接不锁（超最小面）。
ok("S4 index.html shell-state contract",
   /<p class="empty-tip" id="empty-tip" hidden>/.test(indexHtml) &&
   /<a href="index\.html#about">关于<\/a>/.test(indexHtml),
   "壳态断——假空提示常显或关于入口丢失");
// r229: create_trip.py 模板三态容器静态壳契约（r228 index.html 同族延伸——
// 七页同构生成器单点真源，r211-r228 收录清单零涉：5773 只咬 JS 运行时
// hidden 态、6380 r225 只咬 css 复合选择器、tplSrc 15 处使用零涉两词面）。
// 漂移形态两件：(1) 模板删 error-container hidden——七页全裸错误框，JS 活
// 时 62 行补写 true 无感，但 vendor 挂/禁 JS 时错误框常显空文案+死 UI 重新
// 加载按钮（r228 empty-tip「成功路径才写 true」同构面）；(2) 模板删
// markdown-content hidden——JS 接管前初始态交给浏览器默认，禁 JS 时空
// 正文区裸露。三态初始可见性由模板静态属性唯一决定，JS 活才接管改写。
// node 预检两词面 tplSrc 各唯一、两判据 true 实测。零新增读取：tplSrc 为
// r454 块顶层既有变量（2819 行）。编译期无感（html 属性不在 class 提取
// 面）。容忍面记注释：loading-indicator 静态可见为设计态不锁、spinner
// 图标词面不锁（超最小面）。
ok("S4 trip template shell-state contract",
   /<div class="error-container" id="error-container" hidden>/.test(tplSrc) &&
   /<div id="markdown-content" hidden><\/div>/.test(tplSrc),
   "模板壳态断——错误框或正文区初始藏匿丢失");
// r230: create_trip.py 模板 article-header 元信息行契约（r229 三态容器同族
// 延伸——七页游记位置/日期元信息结构真源，r211-r229 收录清单零涉：门禁
// article-meta 词面仅 6272/6331 css 端两处（r218 site-head/r222 家族），html
// 静态结构零命中；r74 只兜 h1+title 值面、r31 只对账 og meta）。
// 漂移形态两件：(1) 模板删 <div class="article-meta"> 结构——七页游记头部
// 位置/日期元信息行整体消失，游记失去时间地点锚点，正文裸文流水化；(2)
// location span 改形（删图标/占位串改名/换字段）——生成页位置字段静默空
// 或生成期错位。c2 完整 span 形制咬图标+占位一体。编译期无感（html 属性
// 不在 class 提取面）。node 预检两词面 tplSrc 各唯一、两判据 true 实测。
// 零新增读取：tplSrc 为 r454 块顶层既有变量（2819 行）。容忍面记注释：
// date span 与 location span 同块对称、article-header 起手与 back-link 均不
// 锁（r229 判空记录延续，超最小面）。
ok("S4 trip template article-meta contract",
   /<div class="article-meta">/.test(tplSrc) &&
   /<span><i class="fas fa-location-dot" aria-hidden="true"><\/i>\{location\}<\/span>/.test(tplSrc),
   "模板元信息断——游记位置日期行结构丢失");
// r231: create_trip.py 模板静态兜底 UI 契约（r230 元信息行同族延伸——模板
// footer 返回链接与错误框标题，r211-r230 收录清单零涉：6240 行 r215 只咬
// 404 页 h404 端更多手帖词面、5756/5778 行为级 mock 只咬 retry-load 事件流
// 非模板词面、h3 标题全门禁零命中）。
// 漂移形态两件：(1) 模板 footer 删 <a href="index.html">更多手帖</a>——七页
// 页尾收尾处失去返回入口（r215 已立 404 端同构先例，模板端零锁盲区）；(2)
// 错误框删 <h3>内容加载失败</h3>——错误态只见图标+消息文案无标题，用户
// 不知发生了什么。node 预检两词面 tplSrc 各唯一、两判据 true 实测。零新增
// 读取：tplSrc 为 r454 块顶层既有变量（2819 行）。编译期无感（html 属性
// 不在 class 提取面）。容忍面记注释：retry button type="button" 与 spinner
// 图标词面不锁（超最小面）。
ok("S4 trip template static fallback contract",
   /<a href="index\.html">更多手帖<\/a>/.test(tplSrc) &&
   /<h3>内容加载失败<\/h3>/.test(tplSrc),
   "模板兜底断——页尾返回或错误标题丢失");
// r232: create_trip.py 模板 head 引用链契约（r231 兜底 UI 同族延伸——七页
// 渲染主链单点真源，r211-r231 收录清单零涉：2851/2852 行 r30 只咬 index.html
// 端 index.css/index.js 引用、4582 行 cssList 动态提取只对账生成页 css 目标
// 非模板词面、模板端 trip.css/trip.js 引用全门禁零命中，判空收敛轮）。
// 漂移形态两件：(1) 模板删 <link rel="stylesheet" href="trip.css">——七页
// 全裸样式：fontawesome 图标/正文排版/文章头全无样式，页面废态；(2) 模板
// 删 <script defer src="trip.js">——七页零 JS：md fetch 不发生，
// markdown-content 永久停在 hidden（r229 已锁静态属性，壳完好内容死）。
// node 预检两词面 tplSrc 各唯一、两判据 true 实测。零新增读取：tplSrc 为
// r454 块顶层既有变量（2819 行）。编译期无感（html 属性不在 class 提取
// 面）。容忍面记注释：vendor marked/purify/favicon 引用与 defer 属性值
// 不锁（超最小面）。
ok("S4 trip template head contract",
   /<link rel="stylesheet" href="trip\.css">/.test(tplSrc) &&
   /<script defer src="trip\.js"><\/script>/.test(tplSrc),
   "模板引用链断——七页全裸样式或零 JS 正文不渲染");
// r233: trip.css blockquote/figcaption 正文渲染契约（r226 h2 左线同族延伸——
// 正文引用块与图注样式，r211-r232 收录清单零涉：css 端 figcaption/blockquote
// 词面仅 4103/4138/4749+ 行行为级对账（figcaption 产出结构非 css 块）与
// r226 注释记录，css 选择器块零命中，判空收敛轮）。
// 漂移形态两件：(1) blockquote 块删 border-left: 3px solid var(--line)——
// 引用块与正文无区分，金句段落流失视觉锚（h2 左线同构面）；(2) figcaption
// 块删 text-align: center——图注左对齐破居中版式。node 预检两判据 true
// 实测（blockquote/figcaption 起手全文件各唯一；3px solid var(--line) 唯一
// 不误中 h2 4px；text-align: center 3 处由块语义否定类限定）。编译期无感
// （css 属性不在 class 提取面）。零新增读取：tripCssTxt 为 r79 块顶层既有
// 变量。容忍面记注释：blockquote margin/padding/background 与 figcaption
// font-size/margin-top 视觉调优不锁（超最小面）。
ok("S4 trip.css body render contract",
   /#markdown-content blockquote \{[^}]*border-left: 3px solid var\(--line\)/.test(tripCssTxt) &&
   /#markdown-content figcaption \{[^}]*text-align: center;/.test(tripCssTxt),
   "正文渲染断——引用块无区隔或图注版式崩");
// r234: trip.css body typography-base contract（r233 blockquote/figcaption 同
// 族延伸——正文行高与衬线字体主面，r211-r233 收录清单零涉：6158 行
// font-family 为 index.css 端 appCss 变量异源、line-height 与衬线词面全
// 门禁零命中，判空收敛轮）。
// 漂移形态两件：(1) body 删 line-height: 1.9——正文行距退浏览器默认密集
// 排布，游记长文核心阅读参数崩；(2) body 删 font-family: "Noto Serif
// SC"——正文退浏览器默认无衬线，全站衬线气质失。node 预检两判据 true
// 实测（body 起手行首唯一；line-height: 1.9 全文件唯一；Noto Serif SC
// trip.css 内唯一）。编译期无感（css 属性不在 class 提取面）。零新增
// 读取：tripCssTxt 为 r79 块顶层既有变量。容忍面记注释：body
// background/color 与 html box-sizing 弱面不锁（超最小面）。
ok("S4 trip.css body typography-base contract",
   /body \{[^}]*line-height: 1\.9/.test(tripCssTxt) &&
   /body \{[^}]*font-family: "Noto Serif SC"/.test(tripCssTxt),
   "正文排版断——行距塌缩或衬线气质失");
// r235: trip template wrap-shell contract（r230 article-meta 同族延伸——版心
// 容器与页首导航条结构，r211-r234 收录清单零涉：r222/r218 只咬 trip.css 端
// .wrap/.site-head 选择器、html 端结构行零锁；本块前半段初选 trip.js
// fetch-render 词面两判据全判空撤出实底——r118 段「S3 trip fetch params
// url+no-store」与 r120 段「S3 trip marked.setOptions render params」行为级
// 冻结锁覆盖（eval 实跑冻结 trip1.md|no-store 与全参数串），词面锁纯冗余，
// A 探针恰 2 红 co-red 实锤；判空两次漏检教训记档：词面 grep「零命中」皆假
// ——grep 没扫 ok(" 块名清单（「fetch params」「marked.setOptions」块名与
// 判空词面不同框），加断言必先 grep 既有同面纪律 r82 起复发再记一例，正确
// 判空定式=先列 ok(" 全清单逐块对语义、词面零命中不作数）。
// 漂移形态两件：(1) 模板删 <div class="wrap">——七页失去 780px 版心容器
// （r222 css 选择器空挂），正文头部页尾全宽拉伸破阅读宽度；(2) 模板删
// <header class="site-head">——页首品牌条与返回入口同灭（r218 css 空挂，
// footer 更多手帖 r231 有兜底但页首裸文章标题无导航）。编译期无感（html
// 结构不在 class 提取面）。node 预检两词面全文件各唯一（wrap div 1x、
// site-head 1x）实测。零新增读取：tplSrc 为 2819 行既有变量（全文件读取，
// 非模板窗口）。防自噬：ok( 行首正常撞面②锚（+1），regex 行在参数位，注
// 释行无 ok( 词面。容忍面记注释：article 裸标签与 article-header/site-title
// 起手不锁（r230 判空弃案延续，超最小面）。
ok("S4 trip template wrap-shell contract",
   /<div class="wrap">/.test(tplSrc) &&
   /<header class="site-head">/.test(tplSrc),
   "版心壳断——七页全宽拉伸或页首导航条灭");
// r236: trip.css content-baseline contract（r234 body typography-base 同族
// 延伸——正文基准字号与文章标题响应式字号，r211-r235 收录清单零涉：1.02
// 与 article-title 与 1.12rem 词面全门禁零命中、clamp 6 处全在小程序 S2
// 端 fitView/管线零撞 tripCssTxt 判据面，判空收敛轮）。
// 漂移形态两件：(1) #markdown-content 删 font-size: 1.02rem——正文基准字
// 号退浏览器默认，与 r234 衬线/行高锁构成的三件套缺一角，游记长文阅读参
// 数崩；(2) .article-title 删 clamp(1.6rem, 4vw, 2.2rem)——标题字号响应
// 式崩：小屏 1.6rem 下限失、桌面 2.2rem 上限失，长标题溢出或过小。编译
// 期无感（css 属性不在 class 提取面）。node 预检两判据 true 实测（1.02
// 与 article-title 起手全文件各唯一）。零新增读取：tripCssTxt 为 r79 块
// 顶层既有变量。容忍面记注释：#markdown-content h3 字号 1.12rem 与
// #markdown-content 主块 padding-bottom 60px 不锁（超最小面）。
ok("S4 trip.css content-baseline contract",
   /#markdown-content \{[^}]*font-size: 1\.02rem/.test(tripCssTxt) &&
   /\.article-title \{[^}]*clamp\(1\.6rem, 4vw, 2\.2rem\)/.test(tripCssTxt),
   "内容基准断——正文字号崩或标题响应式失");
// r237: trip.css markdown-render misc contract（r233 blockquote/figcaption 同
// 族延伸——正文分隔线与强调词样式，r211-r236 收录清单零涉：dashed 与 strong
// 词面全门禁零命中且 trip.css 内各 1x 唯一、r236 注释自引 1.12rem 2x 为注释
// 非判据面，判空收敛轮）。
// 漂移形态两件：(1) #markdown-content hr 删 border-top: 1px dashed var(--line)
// ——正文分隔线退实线残留或消失，小节节奏锚失（h2 左线 r226 同构面）；
// (2) #markdown-content strong 删 color: var(--ink)——强调词不加色，金句重
// 点流失。编译期无感（css 属性不在 class 提取面）。node 预检两判据 true 实
// 测（hr 起手与 strong 起手全文件各唯一）。零新增读取：tripCssTxt 为 r79 块
// 顶层既有变量。容忍面记注释：#markdown-content a 链接色与 figure margin
// 与 hr margin 2.4em 视觉调优不锁（超最小面）。
ok("S4 trip.css markdown-render misc contract",
   /#markdown-content hr \{[^}]*border-top: 1px dashed var\(--line\)/.test(tripCssTxt) &&
   /#markdown-content strong \{[^}]*color: var\(--ink\)/.test(tripCssTxt),
   "正文渲染杂断——分隔线失或强调词无色");
// r238: trip.css markdown-render link-figure contract（r237 misc 同族延伸——
// 正文链接色与图片区块间距，r211-r237 收录清单零涉：markdown-content a 与
// figure 起手词面全门禁零命中且 trip.css 内各 1x 唯一、margin: 2em 0 全文件
// 1x，判空收敛轮；r237 容忍面注释记「a 链接色与 figure margin 不锁」为本轮
// 改判收录——容忍面是当轮不锁非永不锁，链接色是可点击性信号非纯视觉调优）。
// 漂移形态两件：(1) #markdown-content a 删 color: var(--accent)——正文链接
// 退正文同色无边框，游记内引用跳转链接不可辨识，可点击性信号失；(2)
// #markdown-content figure 删 margin: 2em 0——图片区块贴正文挤死破版面节奏。
// 编译期无感（css 属性不在 class 提取面）。node 预检两判据 true 实测（a 起
// 手与 figure 起手全文件各唯一）。零新增读取：tripCssTxt 为 r79 块顶层既有
// 变量。容忍面记注释：hr margin 2.4em 与 figure img 圆角视觉调优不锁（超最
// 小面）。
ok("S4 trip.css markdown-render link-figure contract",
   /#markdown-content a \{[^}]*color: var\(--accent\)/.test(tripCssTxt) &&
   /#markdown-content figure \{[^}]*margin: 2em 0/.test(tripCssTxt),
   "正文渲染链接图片断——链接色失或图片间距崩");
// r239: trip.css site-title brand contract（页首品牌字样式，r238 link-figure
// 同族延伸——S4 trip.css 端 site-title 起手零锁盲区，r211-r238 收录清单零涉：
// site-title 词面门禁 3x 全为注释记录（r235/r238 容忍面注释）非判据面、
// font-weight: 700 与 font-size: 1.2rem 判据面全门禁零命中且 trip.css 内各
// 1x 唯一，判空收敛轮；r235/r238 容忍面注释两件升锁收录）。
// 漂移形态两件：(1) .site-title 删 font-weight: 700——页首品牌字退化细体与
// 正文难分，品牌视觉锚失；(2) .site-title 删 font-size: 1.2rem——品牌字号退
// 浏览器默认缩水，页首层级失衡。编译期无感（css 属性不在 class 提取面）。
// node 预检两判据 true 实测（site-title 起手全文件 1x）。零新增读取：
// tripCssTxt 为 r79 块顶层既有变量。容忍面记注释：site-title color 与
// text-decoration 视觉调优不锁（超最小面）。
ok("S4 trip.css site-title brand contract",
   /\.site-title \{[^}]*font-weight: 700/.test(tripCssTxt) &&
   /\.site-title \{[^}]*font-size: 1\.2rem/.test(tripCssTxt),
   "品牌字断——字重失或字号缩水");
// r240: trip.css footer layout contract（页尾版式，r239 site-title 同族延伸——
// 七页共用收尾锚，r211-r239 收录清单零涉：footer { 选择器判据面全门禁零命中
// 且 trip.css 内 1x 唯一、border-top: 3px double 全文件 1x 唯一、text-align:
// center 3x 由 footer 块语义限定（r233 figcaption 同款先例；门禁 6x 全为
// figcaption 判据与注释非 footer 同面，判空收敛轮；r231 模板端 footer 词面
// 锁为 html 端结构，css 端样式零锁）。
// 漂移形态两件：(1) footer 删 border-top: 3px double——页尾双线分隔线失，页
// 尾与正文无分界（h2 左线 r226/hr r237 分隔线族同构面）；(2) footer 删
// text-align: center——页尾左对齐破居中版式。编译期无感（css 属性不在
// class 提取面）。node 预检两判据 true 实测（footer 起手全文件 1x）。零新
// 增读取：tripCssTxt 为 r79 块顶层既有变量。容忍面记注释：footer color 与
// font-size 与 footer a 链接色视觉调优不锁（超最小面）。
ok("S4 trip.css footer layout contract",
   /footer \{[^}]*border-top: 3px double var\(--line\)/.test(tripCssTxt) &&
   /footer \{[^}]*text-align: center/.test(tripCssTxt),
   "页尾断——分隔线失或版式左倾");
// r241: trip.css article-head contract（文章头版式，r240 footer 同族延伸——
// 七页共用头尾锚对称面，r211-r240 收录清单零涉：article-header 与
// article-title 起手判据面全门禁零命中（article-header 3x 全为 r230 注释
// 非判据面，判空要分注释与判据面）且 trip.css 内各 1x 唯一、border-bottom:
// 1px solid var(--line) 全文件 1x 唯一、line-height: 1.5 2x 实底为
// article-title 与 h2 两处由块语义限定（r236 article-title 同选择器族第二
// 属性先例，门禁 0x——line-height 4x 全为 r234 body 1.9 同族非同面，判空
// 收敛轮）。
// 漂移形态两件：(1) article-header 删 border-bottom——文章头与正文无分界，
// 头尾锚失（h2 左线 r226/hr r237/footer 双线 r240 分隔线族同构面）；(2)
// article-title 删 line-height: 1.5——长标题两行排布行高缩水标题拥挤，
// clamp 字号 r236 已锁行高零锁。编译期无感（css 属性不在 class 提取面）。
// node 预检两判据 true 实测（两起手全文件各 1x）。零新增读取：tripCssTxt
// 为 r79 块顶层既有变量。容忍面记注释：article-header padding 与
// margin-bottom 与 article-title letter-spacing 视觉调优不锁（超最小面）。
ok("S4 trip.css article-head contract",
   /\.article-header \{[^}]*border-bottom: 1px solid var\(--line\)/.test(tripCssTxt) &&
   /\.article-title \{[^}]*line-height: 1\.5/.test(tripCssTxt),
   "文章头断——分隔线失或标题行高缩水");
// r242: trip.css root-palette contract（主题色板值面，r241 article-head 同族
// 延伸——r211-r241 收录清单零涉：:root 起手与 --accent: #a4452c 与 --ink:
// #2c2620 词面全门禁零命中且 trip.css 内各 1x 唯一，判空零收敛轮（r242 只
// 读预检四判据 true/三词面计数/门禁全 0x 实跑）。
// 漂移形态两件：(1) --accent 值改——全站强调色（正文链接 r238/元信息图标/
// h2 左线 r226/hr r237）换色，var() 引用面判据全绿假掩护，值面编译期+门禁
// 双无感真缺口；(2) --ink 值改——正文色漂移，r234 strong 判据同族引用面同
// 假掩护。编译期无感（css 变量值不在 class 提取面）。node 预检两判据 true
// 实测（:root 起手全文件 1x）。零新增读取：tripCssTxt 为 r79 块顶层既有变
// 量。容忍面记注释：--paper 与 --ink-soft 与 --line 与 --card 值不锁（本
// 轮双件形制，后续轮升锁候选）。
ok("S4 trip.css root-palette contract",
   /:root \{[^}]*--accent: #a4452c/.test(tripCssTxt) &&
   /:root \{[^}]*--ink: #2c2620/.test(tripCssTxt),
   "色板断——强调色或正文色根漂移");
// r243: trip.css root-palette-2 contract（色板底色与分隔线值面，r242
// root-palette 同族延伸——r242 容忍面注释预留升锁候选实落：r211-r242 收录
// 清单零涉：--paper: #f8f4ec 与 --line: #e2d9c8 词面全门禁零命中且
// trip.css 内各 1x 唯一、:root 起手全文件 1x（r243 只读预检四判据 true/
// 词面计数/门禁 0x 实跑，判空零收敛轮）。
// 漂移形态两件：(1) --paper 值改——全站页面底色漂移，body background
// var(--paper) 引用面零锁值改全绿假掩护（r234 body 判据只锁 var() 结构
// 非值）；(2) --line 值改——全站分隔线色漂移，var(--line) 引用面 7x
// （r226 h2 左线/r230 site-head 双线/r237 hr/r240 footer 双线/r241 文章
// 头分隔线/blockquote 左线/figure img 边框）全为结构面判据，值改全绿假
// 掩护——与 r242 --accent 同构论证，值面编译期+门禁双无感真缺口。编译期
// 无感（css 变量值不在 class 提取面）。零新增读取：tripCssTxt 为 r79 块
// 顶层既有变量。容忍面记注释：--ink-soft 与 --card 值不锁（下轮升锁候
// 选）。
ok("S4 trip.css root-palette-2 contract",
   /:root \{[^}]*--paper: #f8f4ec/.test(tripCssTxt) &&
   /:root \{[^}]*--line: #e2d9c8/.test(tripCssTxt),
   "色板二断——底色或分隔线色根漂移");
// r244: trip.css root-palette-3 contract（次级文本色与卡片底色值面，r243
// root-palette-2 同族延伸——r243 容忍面注释预留升锁候选实落，r211-r243 收
// 录清单零涉：--ink-soft: #6b6257 与 --card: #fffdf8 词面全门禁零命中且
// trip.css 内各 1x 唯一（r244 只读预检四判据 true/词面计数/门禁 0x 实跑，
// 判空零收敛轮）。
// 漂移形态两件：(1) --ink-soft 值改——全站次级文本色（back-link/容器提示
// /article-meta/blockquote/figcaption/footer 共 var(--ink-soft) 引用面 6x）
// 漂移，引用面全为结构面判据值改全绿假掩护；(2) --card 值改——copy-button
// 底色漂移（34 行 background: var(--card) 1x 同构）。与 r242/r243 值面同
// 构论证——编译期+门禁双无感真缺口（css 变量值不在 class 提取面）。零新
// 增读取：tripCssTxt 为 r79 块顶层既有变量。容忍面记注释：:root 色板六值
// 至此全锁（--accent/--ink r242、--paper/--line r243、--ink-soft/--card
// r244），S4 trip.css 色板面收官——下轮扫描面切换至余下真 open 面（真 67
// 面余 65）。
ok("S4 trip.css root-palette-3 contract",
   /:root \{[^}]*--ink-soft: #6b6257/.test(tripCssTxt) &&
   /:root \{[^}]*--card: #fffdf8/.test(tripCssTxt),
   "色板三断——次级文本色或卡片底色根漂移");
// r245: trip.css body-surface contract（全站底色与正文色引用面，r244
// root-palette-3 同族延伸——body typography-base 容忍面注释预留升锁候选实
// 落（r243 同款先例），r211-r244 收录清单零涉：background: var(--paper) 词
// 面门禁 0x、color: var(--ink) 词面门禁 1x 实底为 r234 strong 注释非判据
// 面（判空零收敛轮，r239 footer 注释词面先例）——r245 只读预检四判据
// true/词面计数/门禁计数全跑。
// 漂移形态两件：(1) body 删 background: var(--paper)——页面底色失效退透明
// 白底，r243 --paper 值锁对删引用行无感（值锁防换色、引用锁防删行失效，
// 双咬死才全锁的真缺口互补）；(2) body 删 color: var(--ink)——正文色失效
// 退浏览器默认黑，r242 --ink 值锁同构无感（color: var(--ink) 4x 由 body
// 起手 1x 块语义限定，color: var(--ink-soft) 6x 带后缀不同串不咬）。值面
// +引用面双锁全锁实锤。编译期无感（css 属性不在 class 提取面）。零新增
// 读取：tripCssTxt 为 r79 块顶层既有变量。容忍面记注释：body font-family
// 已锁（body typography-base）不重录、-webkit-font-smoothing 视觉调优不锁。
ok("S4 trip.css body-surface contract",
   /body \{[^}]*background: var\(--paper\)/.test(tripCssTxt) &&
   /body \{[^}]*color: var\(--ink\)/.test(tripCssTxt),
   "正文面断——底色或正文色引用失效");
// r246: trip.css site-head-border contract（页首双线分隔与页首内边距，r245
// body-surface 同族延伸——r222 判空记录的 .site-head flex 布局面外余面实落，
// r211-r245 收录清单零涉：border-bottom: 3px double 词面全门禁零命中且
// trip.css 内 1x 唯一（footer 为 border-top 不同串）、padding: 24px 0 18px
// 1x 唯一（r246 只读预检四判据 true/词面计数/门禁全 0x 实跑，判空零收敛
// 轮）。
// 漂移形态两件：(1) .site-head 删 border-bottom: 3px double var(--line)——
// 页首与正文无分界，页头锚失（r240 footer border-top 双线同构分隔线族面，
// r243 --line 值锁对删引用行无感——值+引用双咬死互补）；(2) .site-head 删
// padding: 24px 0 18px——页首上下留白塌缩贴边。r218 同选择器 flex 布局判据
// 不同属性无冲突（r236/r240 同选择器族先例）。编译期无感（css 属性不在
// class 提取面）。零新增读取：tripCssTxt 为 r79 块顶层既有变量。容忍面记
// 注释：.site-title letter-spacing 0.3em 与 .back-link 四属性视觉调优不锁。
ok("S4 trip.css site-head-border contract",
   /\.site-head \{[^}]*border-bottom: 3px double var\(--line\)/.test(tripCssTxt) &&
   /\.site-head \{[^}]*padding: 24px 0 18px/.test(tripCssTxt),
   "页首断——双线分隔失或页首留白塌缩");
// r247: trip.css video-surface contract（视频边框与黑底占位，r246
// site-head-border 同族延伸——r211-r246 收录清单零涉：\n#markdown-content
// video { 起手全文件 1x、background: #000 1x 唯一、border: 1px solid
// var(--line) 2x 由块语义限定（L64 figure img 同款边框 r241 已锁，video
// 独立块）——r247 只读预检双判据 true/词面计数/门禁全 0x 实跑，判空零收
// 敛轮（gate video 词面全为 1243-1252 md 端媒体对账非 css 判据）。
// 漂移形态两件：(1) video 删 border: 1px solid var(--line)——视频与图片
// 边框族失配（img r241 已锁同款边框，视频裸边视觉不一致，r243 --line 值
// 锁对删引用行无感——值+引用双咬死互补）；(2) video 删 background: #000——
// 视频加载前透出页面底色闪白，黑底占位失效（全文件唯一 #000 值面）。
// 编译期无感（css 属性不在 class 提取面）。零新增读取：tripCssTxt 为 r79
// 块顶层既有变量。容忍面记注释：box-shadow 0 6px 22px rgba 与 cursor:
// zoom-in 视觉调优不锁（box-shadow 2x img/video 同值族）。
ok("S4 trip.css video-surface contract",
   /#markdown-content video \{[^}]*border: 1px solid var\(--line\)/.test(tripCssTxt) &&
   /#markdown-content video \{[^}]*background: #000/.test(tripCssTxt),
   "视频面断——边框失配或黑底占位失效");
// r248: trip.css footer-spacing contract（页脚内边距与字距，r247
// video-surface 同族延伸——r240 footer layout 同块余面实落，r211-r247 收
// 录清单零涉：padding: 24px 0 40px 词面全门禁零命中且 trip.css 内 1x 唯
// 一、letter-spacing: 0.1em 2x 由块语义限定（L27 .back-link 同值串 r246
// 容忍面注释留观不锁）——r248 只读预检双判据 true/词面计数/门禁全 0x 实
// 跑，判空零收敛轮（gate footer 词面命中全为 r240 footer layout 块自身）。
// 漂移形态两件：(1) footer 删 padding: 24px 0 40px——页脚上下留白塌缩贴
// 边（r240 border-top 已锁同块余面，r243 --line 值锁对删属性行无感——值+
// 引用双咬死互补）；(2) footer 删 letter-spacing: 0.1em——页脚字距塌缩文
// 字挤密（.back-link 同值串由块语义限定不误中）。编译期无感（css 属性不
// 在 class 提取面）。零新增读取：tripCssTxt 为 r79 块顶层既有变量。容忍
// 面记注释：footer text-align: center 与 font-size: 0.85rem 视觉调优不锁
// （text-align 3x figcaption/loading 既有判据族、font-size 2x 同值族）。
ok("S4 trip.css footer-spacing contract",
   /footer \{[^}]*padding: 24px 0 40px/.test(tripCssTxt) &&
   /footer \{[^}]*letter-spacing: 0\.1em/.test(tripCssTxt),
   "页脚断——留白塌缩或字距失效");
// r249: trip.css blockquote-lightbox-surface contract（引文卡底色与光箱遮罩
// 色，r248 footer-spacing 同族延伸——r247 容忍面归档的 rgba 独立字面值面实
// 落，r211-r248 收录清单零涉：rgba(255, 253, 248, 0.7) 与 rgba(28, 24, 20,
// 0.92) 词面全门禁零命中且 trip.css 内各 1x 唯一——r249 只读预检双判据
// true/词面计数/门禁全 0x 实跑，判空零收敛轮。
// 漂移形态两件：(1) blockquote 删 background: rgba(255, 253, 248, 0.7)——引
// 文卡失底色透出页面底面（r243 --paper 值锁对 rgba 独立字面值无感——非
// var() 引用面，色板值面不覆盖 alpha 变体）；(2) .lightbox 删 background:
// rgba(28, 24, 20, 0.92)——光箱打开无遮罩透出页面内容（display: none r222
// 已锁同块余面）。编译期无感（css 属性不在 class 提取面）。零新增读取：
// tripCssTxt 为 r79 块顶层既有变量。容忍面记注释：blockquote border-left/
// margin/padding 已锁（r241 分隔线族）不重录、lightbox cursor: zoom-out
// 视觉调优不锁。
ok("S4 trip.css blockquote-lightbox-surface contract",
   /#markdown-content blockquote \{[^}]*background: rgba\(255, 253, 248, 0\.7\)/.test(tripCssTxt) &&
   /\.lightbox \{[^}]*background: rgba\(28, 24, 20, 0\.92\)/.test(tripCssTxt),
   "引文光箱断——卡底色或遮罩色失效");
// r250: trip.css h2-spacing contract（小节标题段距与字距，r249
// blockquote-lightbox-surface 同族延伸——r226 h2 leftline 同块余面实落，
// r211-r249 收录清单零涉：margin: 2.2em 0 1em 词面全门禁零命中且
// trip.css 内 1x 唯一、letter-spacing: 0.06em 2x 由块语义限定（71 行
// figcaption 同值串不误中，r248 letter-spacing 0.1em footer/.back-link
// 同构先例）——r250 只读预检双判据 true/词面计数/门禁全 0x 实跑，判空
// 零收敛轮。
// 漂移形态两件：(1) h2 删 margin: 2.2em 0 1em——小节标题上下段距塌缩贴
// 正文流水化（r226 左线+padding-left 已锁同块余面，对删 margin 属性行
// 无感——双咬死互补）；(2) h2 删 letter-spacing: 0.06em——标题字距失效
// （figcaption 同值串由块语义限定不误中）。编译期无感（css 属性不在
// class 提取面）。零新增读取：tripCssTxt 为 r79 块顶层既有变量。容忍
// 面记注释：h2 font-size: 1.35rem 视觉调优不锁（gate 0x 唯一但属字体
// 尺寸族，r226 容忍面同口径）。
ok("S4 trip.css h2-spacing contract",
   /#markdown-content h2 \{[^}]*margin: 2\.2em 0 1em/.test(tripCssTxt) &&
   /#markdown-content h2 \{[^}]*letter-spacing: 0\.06em/.test(tripCssTxt),
   "标题断——段距塌缩或字距失效");
// r251: trip.css h3-container-spacing contract（三级标题段距与正文容器
// 底部留白，r250 h2-spacing 同族延伸——r236 容忍面归档的 padding-bottom
// 60px 面实落（r249 rgba 归档面实落同先例），r211-r250 收录清单零涉：
// margin: 1.8em 0 0.8em 与 padding-bottom: 60px 词面全门禁零命中且
// trip.css 内各 1x 唯一（r236 注释 padding-bottom 60px 为无冒号词形非
// 判据面不涉）——r251 只读预检双判据 true/词面计数/门禁全 0x 实跑，判
// 空零收敛轮。
// 漂移形态两件：(1) h3 删 margin: 1.8em 0 0.8em——三级标题段距塌缩贴正
// 文流水化（h2-spacing r250 同构，r250 h2 锁对 h3 删属性行无感——双咬
// 死互补）；(2) #markdown-content 删 padding-bottom: 60px——正文底部留
// 白塌缩贴页脚，r240 footer border-top 已锁页脚上边线对删容器属性行无
// 感（双咬死互补）。编译期无感（css 属性不在 class 提取面）。零新增读
// 取：tripCssTxt 为 r79 块顶层既有变量。防自噬：ok( 行首正常撞面②锚
// （+1），regex 行在参数位，注释行无 ok( 词面。容忍面记注释：h3
// font-size: 1.12rem 视觉调优不锁（r236 容忍面同口径，r237 注释自引 2x
// 为注释非判据面）、h3 color: var(--ink) 继承等值冗余不锁（body 同值）。
ok("S4 trip.css h3-container-spacing contract",
   /#markdown-content h3 \{[^}]*margin: 1\.8em 0 0\.8em/.test(tripCssTxt) &&
   /#markdown-content \{[^}]*padding-bottom: 60px/.test(tripCssTxt),
   "三级标题断——段距塌缩或容器底留白失效");
// r252: trip.css article-meta-emphasis contract（元信息弱化色引用面与标
// 题间距，r251 h3-container-spacing 同族延伸——r244 --ink-soft 值锁对删
// 引用行无感的引用面实落（r245 body-surface 值+引用双咬死同构先例），
// r211-r251 收录清单零涉：color: var(--ink-soft) 词面门禁 1x 实底为 r244
// 注释非判据面（r245 color: var(--ink) 1x 注释同构先例）、margin-top:
// 16px 词面全门禁零命中且 trip.css 内各 1x 唯一——r252 只读预检双判据
// true/词面计数/门禁计数实跑，判空零收敛轮。
// 漂移形态两件：(1) .article-meta 删 color: var(--ink-soft)——元信息弱
// 化色失效退继承正文 --ink 色（日期/位置/时长层级压平），r244 --ink-soft
// 值锁对删引用行无感（值锁防换色、引用锁防删行失效，双咬死互补）；(2)
// .article-meta 删 margin-top: 16px——元信息贴标题零间距文章头版式挤压
// （r241 article-header/title 判据对删 meta 属性行无感——双咬死互补）。
// 编译期无感（css 属性不在 class 提取面）。零新增读取：tripCssTxt 为
// r79 块顶层既有变量。防自噬：ok( 行首正常撞面②锚（+1），regex 行在参
// 数位，注释行无 ok( 词面。容忍面记注释：display: flex/flex-wrap 已锁
// （r222）、gap: 20px 与 font-size 0.9rem 视觉调优不锁（r222 容忍面同口
// 径）、.article-meta i accent 色图标调优不锁（超最小面）。
ok("S4 trip.css article-meta-emphasis contract",
   /\.article-meta \{[^}]*color: var\(--ink-soft\)/.test(tripCssTxt) &&
   /\.article-meta \{[^}]*margin-top: 16px/.test(tripCssTxt),
   "元信息断——弱化色失效或标题间距挤压");
// r253: trip.css reduced-motion contract（无障碍降级域首例——动态偏好下过
// 渡与动画熄灭，r252 article-meta-emphasis 同形制延伸但换域——视觉版式族
// 全覆盖后的行为降级面，r211-r252 收录清单零涉：transition: none 与
// animation: none 词面全门禁零命中且 trip.css 内各 1x 唯一（r222 注释
// reduced-motion 词面为 idx 端 .trip-card 媒体查询计数非 trip.css 判据面
// 不涉），r253 只读预检双判据 true/词面计数/门禁全 0x 实跑，判空零收敛
// 轮。初选 .site-head border-bottom+padding 撞 r246 site-head-border 既
// 有判据（gate 1x+3x 实底 grep 定位）判空不收敛换型；.lightbox.open
// display: flex 与 .lightbox img 均容忍面/已锁面（r221 max-width 判据）
// 判空不收敛。
// 漂移形态两件：(1) @media 块删 transition: none !important——减少动态
// 偏好下过渡动画不熄，prefers-reduced-motion 用户悬停/滚动仍受过渡刺激
// （无障碍缺口），全部视觉版式判据对删降级行无感（双咬死互补）；(2) 删
// animation: none !important——同域动画不熄（无障碍缺口），同块
// transition 判据对删 animation 行无感（双咬死互补）。编译期无感（css
// 属性不在 class 提取面）。零新增读取：tripCssTxt 为 r79 块顶层既有变
// 量。防自噬：ok( 行首正常撞面②锚（+1），regex 行在参数位，注释行无
// ok( 词面。容忍面记注释：@media 内 * 选择器 reset 形态不锁（选择器面
// 非属性缺口，* 起手 2x 由 media 块语义限定）。
ok("S4 trip.css reduced-motion contract",
   /@media \(prefers-reduced-motion: reduce\) \{[^}]*transition: none !important/.test(tripCssTxt) &&
   /@media \(prefers-reduced-motion: reduce\) \{[^}]*animation: none !important/.test(tripCssTxt),
   "无障碍断——动态偏好降级失效或动画不熄");
// r254: trip.css wrap-centering contract（版心容器域——居中与两侧留白，
// r253 reduced-motion 同形制延伸但换域——行为降级面后的布局基面，r211-
// r253 收录清单零涉：margin: 0 auto 与 padding: 0 24px 词面块语义判据
// 全门禁零命中（gate margin: 0 auto 1x 为 r222 版心 max-width 块注释非
// 判据面，r244/r245 注释实底同构先例；padding: 0 24px 词面全门禁 0x）
// 且 trip.css 内各 1x 唯一，r254 只读预检双判据 true/词面计数/门禁计数
// 实跑，判空零收敛轮。初选无——r253 后续扫描序列直接收敛 .wrap 余面：
// max-width: 780px 已锁（r222）构成同块余面双咬死（r250 h2 同构先例）。
// 漂移形态两件：(1) .wrap 删 margin: 0 auto——版心左贴边失去水平居中，
// 删 auto 或整行则 780px 容器贴左，全页内容左偏版式崩坏（布局真缺口），
// r222 max-width 值锁对删 margin 行无感（双咬死互补）；(2) 删 
// padding: 0 24px——两侧内边距塌缩，窄屏正文贴屏缘（移动端可读性缺口），
// 同块 max-width 判据对删 padding 行无感（双咬死互补）。编译期无感
// （css 属性不在 class 提取面）。零新增读取：tripCssTxt 为 r79 块顶层既
// 有变量。防自噬：ok( 行首正常撞面②锚（+1），regex 行在参数位，注释行
// 无 ok( 词面。容忍面记注释：.wrap 块内无其他属性；letter-spacing 族
// 余面 .site-title 0.3em 视觉调优不锁（r246/r247/r248 字距容忍面同口径）。
ok("S4 trip.css wrap-centering contract",
   /\.wrap \{[^}]*margin: 0 auto/.test(tripCssTxt) &&
   /\.wrap \{[^}]*padding: 0 24px/.test(tripCssTxt),
   "版心断——容器失去居中或两侧留白塌缩");
// r255: trip.css article-header-spacing contract（文章头域——头区上下留
// 白与对正文间距，r254 wrap-centering 同形制延伸——版心基面后的文章头
// 间距面，r211-r254 收录清单零涉：padding: 46px 0 30px 与 margin-bottom:
// 34px 词面全门禁零命中且 trip.css 内各 1x 唯一，r255 只读预检双判据
// true/词面计数/门禁计数实跑，判空零收敛轮。初选无——r254 后续扫描序
// 列收敛 .article-header 余面：border-bottom: 1px solid var(--line) 已锁
// （r241）构成同块余面双咬死（r254 .wrap 同构先例）。
// 漂移形态两件：(1) .article-header 删 padding: 46px 0 30px——头区上下
// 留白塌缩贴正文，r241 border-bottom 分隔线锁对删 padding 行无感（双咬
// 死互补）；(2) 删 margin-bottom: 34px——头区与正文零间距版式挤压，
// border-bottom 分隔线在但下缘空隙消失，同块判据对删 margin 行无感（双
// 咬死互补）。编译期无感（css 属性不在 class 提取面）。零新增读取：
// tripCssTxt 为 r79 块顶层既有变量。防自噬：ok( 行首正常撞面②锚（+1），
// regex 行在参数位，注释行无 ok( 词面。容忍面记注释：.article-header
// 块内无其他属性；.article-title letter-spacing: 0.04em 视觉调优不锁
// （r250 容忍面同口径）。
ok("S4 trip.css article-header-spacing contract",
   /\.article-header \{[^}]*padding: 46px 0 30px/.test(tripCssTxt) &&
   /\.article-header \{[^}]*margin-bottom: 34px/.test(tripCssTxt),
   "头区间距断——上下留白塌缩或正文间距挤压");
// r256: trip.css nav-link-underline contract（导航链接域——站名链接与返回
// 链接去 UA 下划线，r255 article-header 同形制延伸但换域——文章头间距面
// 后的导航链接面，r211-r255 收录清单零涉：text-decoration: none 词面 css
// 3x（.site-title a/.back-link/footer a）由块语义限定互不误中，双判据
// 起手全文件各 1x 唯一，gate 四词面全 0x 真零锁零判空收敛（预检三轮换
// 型：lightbox 蒙层色撞 r222 容忍面归档、p/ul 段距撞 r227 既有判据、
// figcaption margin-top 撞 r233 容忍面归档，判空不收敛 ×3 后收敛本轮）。
// 漂移形态两件：(1) .site-title a 删 text-decoration: none——站名链接出现
// UA 默认下划线破头区版式；(2) .back-link 删 text-decoration: none——返回
// 链接下划线出现。编译期无感（css 属性不在 class 提取面）。零新增读取：
// tripCssTxt 为 r79 块顶层既有变量。防自噬：ok( 行首正常撞面②锚（+1），
// regex 行在参数位，注释行无 ok( 词面。容忍面记注释：.site-title a
// color: var(--ink) 与 .back-link color: var(--ink-soft) 值面由 r244/r245
// 同值锁族余面延伸不锁（同构先例色值面已锁域外）。
ok("S4 trip.css nav-link-underline contract",
   /\.site-title a \{[^}]*text-decoration: none/.test(tripCssTxt) &&
   /\.back-link \{[^}]*text-decoration: none/.test(tripCssTxt),
   "导航链接断——站名或返回链接下划线复现");
// r257: trip.css copy-button-outline contract（复制按钮域——accent 描边与
// 按钮内边距，r256 nav-link-underline 同形制换域延伸——导航链接面后的
// 交互按钮面，r211-r256 收录清单零涉：border: 1px solid var(--accent) 与
// padding: 6px 16px 词面全门禁零命中且 trip.css 内各 1x 唯一（gate 2x
// border 前缀为 video 块 var(--line) 同构字面非 accent 面，精确词面实跑
// 0x），r257 只读预检四组换型实跑：blockquote 双件撞 r241/r249 既有判
// 据、footer a 双件撞 r262 容忍面归档、site-title font-weight 撞既有判
// 据、video bg #000 撞 r248 既有判据，判空不收敛 ×4 后收敛本轮）。
// 漂移形态两件：(1) .copy-button 删 border: 1px solid var(--accent)——
// 复制按钮失去 accent 描边轮廓退纯文字贴底色（r249 blockquote-lightbox
// 值面同族先例——非 var() 裸描边为 var 引用面）；(2) 删 padding: 6px
// 16px——按钮内边距塌缩文字贴边框可点击区域缩小。编译期无感（css 属性
// 不在 class 提取面）。零新增读取：tripCssTxt 为 r79 块顶层既有变量。
// 防自噬：ok( 行首正常撞面②锚（+1），regex 行在参数位，注释行无 ok(
// 词面。容忍面记注释：.copy-button 余面 margin-top/cursor/font:
// inherit/font-size/background/color 视觉调优不锁（r246/r250 容忍面同
// 口径）。
ok("S4 trip.css copy-button-outline contract",
   /\.copy-button \{[^}]*border: 1px solid var\(--accent\)/.test(tripCssTxt) &&
   /\.copy-button \{[^}]*padding: 6px 16px/.test(tripCssTxt),
   "复制按钮断——描边轮廓失效或内边距塌缩");
// r258: trip.css lightbox-cover contract（灯箱覆盖域——视口铺满与置顶层
// 级，r257 copy-button-outline 同形制换域延伸——交互按钮面后的遮罩覆盖
// 面，r211-r257 收录清单零涉：inset: 0 词面全门禁零命中、z-index: 999
// 词面 gate 1x 为 r219 容忍面注释（「z-index: 999 不锁」）非判据面，两
// 词面 trip.css 内各 1x 唯一（r249 rgba 归档面实落同先例——容忍面升级
// 为判据的归档转正），r258 只读预检四组换型实跑：loading/error 双件撞
// 既有判据（L6380/L6381）、figure margin 撞既有判据（L6586）、lightbox
// position: fixed 撞 r219 既有判据（L6205），判空不收敛 ×3 后收敛本轮。
// 漂移形态两件：(1) .lightbox 删 inset: 0——position: fixed 无 inset 退
// 内容盒遮罩不再铺满视口四边漏底，r219 fixed 判据对删 inset 行无感（同
// 块余面双咬死）；(2) 删 z-index: 999——遮罩无显式置顶被浮层压住盖不住
// 内容，r219 fixed/r249 bg 判据对删 z-index 行无感（同块余面双咬死）。
// 编译期无感（css 属性不在 class 提取面）。零新增读取：tripCssTxt 为
// r79 块顶层既有变量。防自噬：ok( 行首正常撞面②锚（+1），regex 行在参
// 数位，注释行无 ok( 词面。容忍面记注释：.lightbox 余面 display:
// none（r222 已锁不重录）/display: flex(.open)/align-items/justify-
// content/cursor: zoom-out 视觉调优不锁（r219 容忍面同口径）。
ok("S4 trip.css lightbox-cover contract",
   /\.lightbox \{[^}]*inset: 0/.test(tripCssTxt) &&
   /\.lightbox \{[^}]*z-index: 999/.test(tripCssTxt),
   "灯箱覆盖断——视口铺满失效或置顶层被压");
// r259: trip.css list-gap contract（列表间距域——列表块尾距与列表项间
// 距，r258 lightbox-cover 同形制换域延伸——遮罩覆盖面后的正文列表面，
// r211-r258 收录清单零涉：ul,ol margin-bottom: 1.4em 词面 gate 1x 为
// r227 注释（「ul/ol margin-bottom: 1.4em 属性形态不同不误中」）非判
// 据面、li margin-bottom: 0.4em 词面全门禁零命中（r227 容忍面注释归档
// 面），两词面 trip.css 内各 1x 唯一（p 简写 margin: 0 0 1.4em 属性形
// 态不撞），r259 只读预检多组换型实跑：site-head display/justify 撞
// L6278 既有判据、figcaption text-align 撞 L6501 既有判据、site-title
// font-size 撞 r239 既有判据、img border 撞 r241 既有判据、img/video
// width 撞 L6265 既有判据，判空不收敛 ×5 后收敛本轮）。
// 漂移形态两件：(1) ul,ol 删 margin-bottom: 1.4em——列表块与后文零间
// 距贴死阅读节奏崩，r227 padding-left 判据对删 margin 行无感（同块余
// 面双咬死）；(2) li 删 margin-bottom: 0.4em——列表项之间零间距挤成
// 一团，r227 ul,ol 判据对删 li 行无感（异块双咬死）。编译期无感（css
// 属性不在 class 提取面）。零新增读取：tripCssTxt 为 r79 块顶层既有变
// 量。防自噬：ok( 行首正常撞面②锚（+1），regex 行在参数位，注释行无
// ok( 词面。容忍面记注释：ul,ol 块余面零项全锁；li 块内无其他属性。
ok("S4 trip.css list-gap contract",
   /#markdown-content ul, #markdown-content ol \{[^}]*margin-bottom: 1\.4em/.test(tripCssTxt) &&
   /#markdown-content li \{[^}]*margin-bottom: 0\.4em/.test(tripCssTxt),
   "列表间距断——列表块贴死或项间距消失");
// r260: trip.css nav-hover-accent contract（导航悬停反馈域——站名链接与返
// 回链接悬停 accent 变色，r259 list-gap 同形制换域延伸——正文列表面后的导
// 航交互面，r211-r259 收录清单零涉：双词面全门禁零命中且 trip.css 内各 1x
// 唯一（trip.css hover 块全量 2x 即本域双件，无第三方 hover），r260 只读
// 预检双判据 true/词面计数/门禁 0x 实跑，判空不收敛 ×1 后收敛本轮：
// footer-border 双件撞既有判据（border-top: 3px double 撞 r240 footer
// layout、padding: 24px 0 40px 撞 r248 footer-spacing）。
// 漂移形态两件：(1) .site-title a:hover 删 color: var(--accent)——站名链
// 接悬停不变色反馈失（r256 nav-link-underline 静态面已锁同域悬停面互补）；
// (2) .back-link:hover 删 color: var(--accent)——返回链接悬停不变色。编译
// 期无感（css 属性不在 class 提取面）。零新增读取：tripCssTxt 为 r79 块顶
// 层既有变量。防自噬：ok( 行首正常撞面②锚（+1），regex 行在参数位，注释
// 行无 ok( 词面。容忍面记注释：trip-card/spot-tags 等 hover 阴影位移装饰
// 调优不锁（L6219/L6320 归档口径）——装饰态非交互 affordance，导航 hover
// accent 为 affordance 反馈面同 r256 text-decoration 口径。
ok("S4 trip.css nav-hover-accent contract",
   /\.site-title a:hover \{[^}]*color: var\(--accent\)/.test(tripCssTxt) &&
   /\.back-link:hover \{[^}]*color: var\(--accent\)/.test(tripCssTxt),
   "导航悬停断——悬停反馈消失");
// r261: trip.css lightbox-img-reset contract（灯箱图重置域——正文图装饰
// 面在灯箱态重置，r260 nav-hover-accent 同形制换域延伸——导航交互面后的
// 灯箱图重置面，r211-r260 收录清单零涉：box-shadow: none 与 border: none
// 词面全门禁零命中且 trip.css 内 box-shadow: none 1x、border: none 2x
// （hr border: none 异块由块语义限定互不误中），r221 容忍面注释预留升锁
// 候选实落（r249 rgba/r258 z-index 999/r259 li margin 同形制转正先例），
// r261 只读预检双判据 true/词面计数/门禁 0x 实跑，判空不收敛 ×10 后收敛
// 本轮：lightbox-open 撞 r213/r214 既有判据、md a 色撞 r238、lightbox img
// 尺寸撞 r221、back-link 值面 0.9rem gate 留观、article-meta mt16 撞 r253、
// reduced-motion 撞 r253、root-palette 撞 r242-r244、wrap 撞 r221、h3 段距
// 撞 r252。）。
// 漂移形态两件：(1) .lightbox img 删 box-shadow: none——灯箱大图带正文
// 同款 6px 22px 投影，0.92 深色遮罩上成光晕溢边（r221 max-width 判据对
// 删 shadow 行无感——同块余面双咬死）；(2) 删 border: none——灯箱图四周
// 1px var(--line) 描边一圈破全屏观感（r241 正文 img border 判据对灯箱
// img 无感——异块双咬死）。编译期无感（css 属性不在 class 提取面）。零
// 新增读取：tripCssTxt 为 r79 块顶层既有变量。防自噬：ok( 行首正常撞面②
// 锚（+1），regex 行在参数位，注释行无 ok( 词面。容忍面记注释：.lightbox
// img 余面零项全锁（r221 转正后同块全锁）。
ok("S4 trip.css lightbox-img-reset contract",
   /\.lightbox img \{[^}]*box-shadow: none/.test(tripCssTxt) &&
   /\.lightbox img \{[^}]*border: none/.test(tripCssTxt),
   "灯箱图重置断——遮罩内残留正文图描边或投影");
// r262: trip.css error-title contract（错误标题域——错误态 UI 标题 accent
// 色反馈与标题-正文间距，r261 lightbox-img-reset 同形制换域延伸——灯箱图
// 重置面后的错误态 UI 面，r211-r261 收录清单零涉：error-container h3 词面
// 全门禁零命中且 trip.css 内 1x 唯一（color: var(--accent) trip.css 7x 由
// 块语义限定互不误中、margin-bottom: 8px 全文件唯一），r262 只读预检双判
// 据 true/词面计数/门禁 0x 实跑，判空不收敛 ×4 后收敛本轮：article-meta i
// 撞 L6829 容忍面归档、footer a 撞 L6614 容忍面归档、box-sizing 撞 L6513
// 容忍面注释、figure img/md-img width 撞 r236 既有判据 L6265 单选择器形
// 制）。
// 漂移形态两件：(1) .error-container h3 删 color: var(--accent)——错误标
// 题退父块 ink-soft 继承色 accent 反馈失（L6380 双件块判据对 h3 子块无
// 感——异块双咬死）；(2) 删 margin-bottom: 8px——错误标题与错误说明零间
// 距贴死。编译期无感（css 属性不在 class 提取面）。零新增读取：tripCssTxt
// 为 r79 块顶层既有变量。防自噬：ok( 行首正常撞面②锚（+1），regex 行在
// 参数位，注释行无 ok( 词面。容忍面记注释：.error-container h3 单行双属
// 性全锁零余面。
ok("S4 trip.css error-title contract",
   /\.error-container h3 \{[^}]*color: var\(--accent\)/.test(tripCssTxt) &&
   /\.error-container h3 \{[^}]*margin-bottom: 8px/.test(tripCssTxt),
   "错误标题断——错误标题色失或间距消失");
// r263: trip.css universal-reset contract（全局重置域——通配选择器盒模型
// 契约与间距清零，r262 error-title 同形制换域延伸——错误态 UI 面后的全局
// 重置面，r211-r262 收录清单零涉：box-sizing: border-box 词面全门禁零
// 命中且 trip.css 内 1x 唯一、margin: 0 词面 trip.css 3x 由同块语义限定
// 互不误中（L10 块外余 2 处异块不撞判据），r263 只读预检双判据 true/
// 词面计数/门禁 0x 实跑，L6513「html box-sizing 弱面不锁」容忍面注释升
// 锁转正实落（r258 z-index 999/r261 box-shadow: none 容忍面转正同先例
// ——全局盒模型为结构契约非视觉调优），判空不收敛 ×0 首选收敛本轮：
// r262 盘点器 v4 未锁四组中 error-title 已收 r262、article-meta i（L6829
// 超最小面归档）、footer a（L6614 超最小面归档）为纯色/装饰调优面不锁，
// figure img 双选择器块 border/shadow 已由 r236 既有判据同块锁定）。
// 漂移形态两件：(1) * 删 box-sizing: border-box——全站退默认 content-box
// 盒模型，width 含 padding 语义变化全站布局崩（L96 reduced-motion 嵌套
// 块同起手 [^}]* 内无双属性不误中——异块双咬死）；(2) 删 margin: 0——
// 浏览器默认 margin 恢复（body/h1/p/ul 默认间距）全站间距崩。编译期无感
// （css 属性不在 class 提取面）。零新增读取：tripCssTxt 为 r79 块顶层既
// 有变量。防自噬：ok( 行首正常撞面②锚（+1），regex 行在参数位，注释行
// 无 ok( 词面。容忍面记注释：padding: 0 同块余面清零族不锁（单行块双件
// 形制，r221 五属性两轮四判据分轮先例——下轮可补）；L96 * 嵌套块
// transition/animation none 已归 r253 reduced-motion 域不重录。
ok("S4 trip.css universal-reset contract",
   /\* \{[^}]*box-sizing: border-box/.test(tripCssTxt) &&
   /\* \{[^}]*margin: 0/.test(tripCssTxt),
   "全局重置断——盒模型契约失或默认间距复辟");

// 路由字符串对账（r46）：navigateTo/reLaunch/switchTab 与 onShareAppMessage path
// 全是字符串路由，打错字编译器不报错、点按静默无反应（r42 事件绑定同族静默面）。
// 双向咬：js 侧每条 "/pages/X/X" 字面量要求在 app.json pages 注册（删页/改名忘改
// 路由方向）；app.json 注册页要求 .js/.wxml 磁盘实存（幽灵注册方向，.json/.wxss
// 平台允许缺省）。字面量级：页面段必须紧邻引号起手（注释裸提路由不在扫描面），
// query 拼接态只取页面段；经变量拼接构造的路由会假红，本库路由全为字面量前缀。
const appJson = JSON.parse(fs.readFileSync(path.join(MP, "app.json"), "utf8"));
const routeBad = [];
const scanJs = [path.join(MP, "app.js")];
for (const d of fs.readdirSync(path.join(MP, "pages"), { withFileTypes: true }))
  if (d.isDirectory()) scanJs.push(path.join(MP, "pages", d.name, d.name + ".js"));
for (const f of scanJs) {
  if (!fs.existsSync(f)) continue;
  const rel = path.relative(MP, f);
  // app.json 注册名无前导斜杠、js 字面量带，比较前归一化剥斜杠（首版漏剥全量假红）
  for (const m of fs.readFileSync(f, "utf8").matchAll(/(['"`])(\/pages\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+)/g))
    if (!appJson.pages.includes(m[2].replace(/^\//, ""))) routeBad.push(`${rel} ${m[2]}`);
}
ok("S4 route string inventory", routeBad.length === 0, routeBad.join(","));

const ghostPages = [];
for (const p of appJson.pages)
  for (const ext of ["js", "wxml"])
    if (!fs.existsSync(path.join(MP, p + "." + ext))) ghostPages.push(`${p}.${ext}`);
ok("S4 app.json page files inventory", ghostPages.length === 0, ghostPages.join(","));

// r151: 小程序配置三文件契约面对账（app.json window 块/冷启动首页序 + 两页
// page.json navigationStyle + project.config.json 上传关键键）。此前 grep 实证
// 零断言：app.json 只有 pages 注册双向咬（上方 route/ghost 两断言），window 块
// 与首页序漂移静默——pages[0] 漂移=冷启动落 trip 页（r98 onLoad 冷启动装配链的
// 编译期前提）、navigationBarTitleText 漂移=trip 页系统导航条品牌语境断、
// backgroundColor 漂移=下拉露白、lazyCodeLoading 漂移=启动加载语义断；index.json
// navigationStyle:custom 是地图页全屏+品牌自绘层+brandPadTop（r98
// statusBarHeight+6）避让的前提，漂成 default=系统导航条叠在品牌层上，误加到
// trip.json=默认导航被撤而页面无自绘层=顶部裸奔；project.config.json 真文件值
// 面零咬（upload-miniprogram.js r150 断言只咬 mock 读取行为与缺失文案，不咬真
// appid/compileType/ignore/minified）——appid 空/格式断=CLI 上传才爆、
// compileType 漂=上传错包类型、packOptions.ignore 丢 build.js=构建脚本进包
// （2MB 包体预算+源码外泄面）、setting.minified 漂=false 上传未压缩包体积爆。
// 机制——JSON.parse 值面逐键比对（零字面锚：配置文件是数据不是源码，键序重排
// 语义等价不得假红，window 逐键而非整对象 stringify 即为吃值不吃序）；appid 走
// 格式面不锁死具体号（换号合法不假红，空/缺/格式断=上传炸面才红）。
let cfgBad = "";
try {
  const w = appJson.window || {};
  const wExp = {
    navigationBarBackgroundColor: "#f8f4ec",
    navigationBarTextStyle: "black",
    navigationBarTitleText: "山河手帖",
    backgroundColor: "#f8f4ec",
    backgroundTextStyle: "light"
  };
  for (const k of Object.keys(wExp))
    if (w[k] !== wExp[k]) cfgBad += "window." + k + " 漂移: " + w[k] + " | ";
  if (appJson.pages[0] !== "pages/index/index") cfgBad += "冷启动首页漂移: " + appJson.pages[0] + " | ";
  if (appJson.pages.length !== 2) cfgBad += "pages 数漂移: " + appJson.pages.length + " | ";
  if (appJson.lazyCodeLoading !== "requiredComponents") cfgBad += "lazyCodeLoading 漂移: " + appJson.lazyCodeLoading + " | ";
  if (appJson.sitemapLocation !== "sitemap.json") cfgBad += "sitemapLocation 漂移: " + appJson.sitemapLocation + " | ";
  const ixPg = JSON.parse(fs.readFileSync(path.join(MP, "pages", "index", "index.json"), "utf8"));
  const trPg = JSON.parse(fs.readFileSync(path.join(MP, "pages", "trip", "trip.json"), "utf8"));
  if (ixPg.navigationStyle !== "custom") cfgBad += "index.json navigationStyle 漂移: " + ixPg.navigationStyle + " | ";
  if ("navigationStyle" in trPg) cfgBad += "trip.json 误加 navigationStyle | ";
  const pc = JSON.parse(fs.readFileSync(path.join(MP, "project.config.json"), "utf8"));
  if (!/^wx[0-9a-f]{16}$/.test(pc.appid || "")) cfgBad += "appid 格式漂移: " + pc.appid + " | ";
  if (pc.compileType !== "miniprogram") cfgBad += "compileType 漂移: " + pc.compileType + " | ";
  const ig = ((pc.packOptions || {}).ignore || []).map((x) => x.value);
  if (!ig.includes("build.js")) cfgBad += "packOptions.ignore 丢 build.js: " + JSON.stringify(ig) + " | ";
  if (pc.setting && pc.setting.minified !== true) cfgBad += "setting.minified 漂移: " + pc.setting.minified + " | ";
} catch (e) {
  cfgBad = "配置对账异常: " + e.message;
}
ok("S4 mp config three-file contract", cfgBad === "", cfgBad);
// r152 续: mp sitemap.json 值面（grep 实证门禁零引用，app.json 只指
// sitemapLocation 指针不咬文件本体）——allow-all 是微信搜索收录契约，
// 翻 disallow/收窄 page=收录静默断。值面逐键（零字面锚，同 r151 机制）。
let smsBad = "";
try {
  const sms = JSON.parse(fs.readFileSync(path.join(MP, "sitemap.json"), "utf8"));
  const rules = sms.rules || [];
  if (!rules.some((r) => r && r.action === "allow" && r.page === "*"))
    smsBad = "sitemap.json 缺 allow-all 规则: " + JSON.stringify(rules);
} catch (e) {
  smsBad = "sitemap.json 对账异常: " + e.message;
}
ok("S4 mp sitemap allow-all", smsBad === "", smsBad);

// sections 块契约对账（r47）：article.blocks（build.js 产物）与 trip.wxml 渲染分支
// 双向对账——wxml 结构层第六个洞：新增数据类型没写渲染分支时内容静默不可见；
// wxml 读取 item.X 而 block 无 X 时插值渲染 undefined 字样（r43 根字段对账是
// 页面级 data，这是块级子字段的同族面）。(1) type branch coverage：data 侧
// distinct t ∪ trip.js 派生 t 字面量（t: "gallery"）⊆ trip.wxml 的 item.t === 'T'
// 分支字面量集合——派生型 data 里没有，分支删了 data 侧照样绿，所以并上派生侧
// 一起咬。(2) per-type required fields：各直渲分支内 {{item.X}} 插值读取的子字段
// 必须为该类型全实例字段（键交集）。wx:if/wx:elif 属性内的读取是条件渲染（缺失
// 静默跳过子树，如 li 的 lead）记可选；正文插值缺失渲染 undefined 是事故。
// gallery 分支整体豁免（派生形态不落 data，im.* 与 img 分支同源字段）；未知 t
// 由 (1) 咬，(2) 只对分支集合内的类型生效。字面量级：块字段经计算键注入会假红，
// build.js 产物全为字面量键。首页 index.wxml 无块渲染，本对账单页 trip。
const tripWxmlText = fs.readFileSync(path.join(MP, "pages", "trip", "trip.wxml"), "utf8");
const branchTs = [...tripWxmlText.matchAll(/item\.t === '([A-Za-z0-9_-]+)'/g)].map((m) => m[1]);
const branchPos = [...tripWxmlText.matchAll(/item\.t === '[A-Za-z0-9_-]+'/g)].map((m) => m.index);
const branchSet = new Set(branchTs);
const blockFields = new Map(); // t -> Set(全实例键交集)
for (const a of Object.values(DB.articles))
  for (const b of a.blocks) {
    const s = blockFields.get(b.t) || new Set(Object.keys(b));
    for (const k of [...s]) if (!(k in b)) s.delete(k);
    blockFields.set(b.t, s);
  }
const deriveTs = new Set();
for (const m of tripJs.matchAll(/t:\s*"([A-Za-z0-9_-]+)"/g)) deriveTs.add(m[1]);
const missBranch = [...new Set([...deriveTs, ...blockFields.keys()].filter((t) => !branchSet.has(t)))];
ok("S4 section type branch inventory", missBranch.length === 0, missBranch.join(","));
const reqBad = [];
// blockIdx 是 loadTrip 派生注入（Object.assign({}, b, {blockIdx: i})），data
// 原始块本就没有——派生注入字段豁免对照（首版漏豁免 data-idx 插值假红入档）
const DERIVED_FIELDS = new Set(["blockIdx"]);
for (let i = 0; i < branchTs.length; i++) {
  if (branchTs[i] === "gallery") continue;
  const seg = tripWxmlText
    .slice(branchPos[i], i + 1 < branchPos.length ? branchPos[i + 1] : undefined)
    .replace(/wx:(?:if|elif)="[^"]*"/g, "");
  for (const m of seg.matchAll(/item\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
    const f = m[1];
    if (DERIVED_FIELDS.has(f)) continue;
    if (!blockFields.get(branchTs[i]).has(f)) reqBad.push(`${branchTs[i]} missing ${f}`);
  }
}
ok("S4 section required field inventory", reqBad.length === 0, reqBad.join(","));

// ---- r207 S3 trip root guard（详情页根守卫 wx:if="{{trip}}"）----
// 判空：trip.wxml 有读取但只锁内层块面（r40 wx:key/r47 t 字面量与子字段/2771
// user-select），根节点零涉；根类 class="page"↔.page 选择器对账+r44 页面 wxss
// 读取已由 r44 wxml class selector inventory 全量对账覆盖（探针 B 实锤 co-red，
// 首版判空搜 path.join 词面漏 readdirSync 变量拼接路径误判 trip.wxss 零读取，
// 三件套收窄为守卫单件）。漂移形态：删根守卫 wx:if="{{trip}}"——装载期 data.trip
// undefined 直接渲染 {{trip.title}} 空串与整树空壳闪烁，编译期无感（wx:if 缺失
// 是渲染态差异非语法错）；r43 根字段对账咬 data 键存在不咬 wxml 条件渲染守卫。
// 防自噬：regex 行 const 开头不撞 ok( 行首锚（r199 面②按行提取不受影响）。
// 容忍面记注释：守卫值改 {{trip && loaded}} 等复合表达式=行锚失配 loud 可接受；
// wx:if 全量清单对账=超最小面不锁。
const tRootOk = /^ *<view class="page" wx:if="\{\{trip\}\}">$/m.test(tripWxmlText);
ok("S3 trip root guard wx-if", tRootOk,
   "根守卫 wx:if={{trip}} 缺失——冷启动空壳闪烁（渲染态差异非语法错）");
// r210: video autoplay 点播兑现面——r99 锁 playVideo 行为级（setData
// playing 挂载表翻转），但挂载后真正起播靠 wxml autoplay="{{true}}"：删/漂
// 该属性=点播挂载 video 不播，「点按即播」设计断（80 行注释明档点按才挂
// video 并自动播放），编译期无感、r99 mock 无法锁 wxml 属性面。判空：门禁
// autoplay 零引用 grep 实测、trip.wxml 唯一×1。零新增读取：tripWxmlText 为
// 6261 既有变量；判据纯内存 includes 零抛错面=直落单 ok。容忍面记注释：
// controls 裸属性/enable-progress-gesture 手势开关不锁（交互调优合法漂移）；
// 值改 {{false}}=includes 失配红 loud 可接受（点播设计变更该红）。
ok("S3 trip wxml video autoplay",
   tripWxmlText.includes('autoplay="{{true}}"'),
   "video autoplay 漂移——点播挂载后不播，「点按即播」断");

// ---- S4 数据键消费对账（r52'）：build 产物顶层键 ↔ 消费侧字段读取 ----
// 动机：r43 咬 wxml 根字段在 page.js data 存在、r47 咬 blocks 子字段——中间面：
// trip.js loadTrip 原样透传 DB.articles[id]（trip: trip 无重组），数据键改名后
// trip.X 渲染 undefined 字样、分享卡空标题破图；r43 只查 page.js 侧字段名存在
// （数据键漂移后 data.trip 仍在）照绿，r36 rebuild 咬的是产物↔生成器自洽
// （生成器改键名后产物跟着变，自洽照绿）——两层都咬不住。真源
// trips-config.json 是站页 index.js 直接 fetch 消费的另一个同构面（link/excerpt
// 键，articles.js 没有 link）。消费读取只取字面量三个形态（\btrip\.X\b /
// \bnext\.X\b / \bt\.X\b；b.t === "img" 的 t 后无点不匹配、b.src 不在提取面，
// wx:for="{{trip.spots}}" 同咬）；行注释剥掉再提取（两个消费文件均无
// https://，剥 // 安全）。数据侧三组键集各自要求同构（build.js/create_trip.py
// 同构生成——某篇缺键/多键漂移同样红）；trip.* 归 articles 段键集（含 blocks），
// next.*/t.* 归 trips 段键集，站页 index.js 全量归 trips-config.json 键集。
// 反向死键方向（数据侧有键无人读）不咬：excerpt 在小程序侧无人消费是正常态
// （share 卡/列表卡各取所需），同族留给后续轮。
const stripCommentsOneLine = (s) => s.replace(/\/\/.*$/gm, "");
const mpTripWxml = stripCommentsOneLine(fs.readFileSync(path.join(MP, "pages", "trip", "trip.wxml"), "utf8"));
const mpTripJsSrc = stripCommentsOneLine(fs.readFileSync(path.join(MP, "pages", "trip", "trip.js"), "utf8"));
const mpIdxJs = stripCommentsOneLine(fs.readFileSync(path.join(ROOT, "index.js"), "utf8"));
const dkAllSame = (rows) => new Set(rows.map((r) => Object.keys(r).sort().join(","))).size === 1;
const dkMpTrips = DB.trips || [];
const dkMpArticles = Object.values(DB.articles || {});
const dkCfgTrips = JSON.parse(fs.readFileSync(path.join(ROOT, "trips-config.json"), "utf8")).trips || [];
const dkBad = [];
if (!dkAllSame(dkMpTrips)) dkBad.push("articles.js trips 键集不同构");
if (!dkAllSame(dkMpArticles)) dkBad.push("articles.js articles 键集不同构");
if (!dkAllSame(dkCfgTrips)) dkBad.push("trips-config.json 键集不同构");
const dkMpTripsKeys = new Set(Object.keys(dkMpTrips[0] || {}));
const dkMpArtKeys = new Set(Object.keys(dkMpArticles[0] || {}));
const dkCfgKeys = new Set(Object.keys(dkCfgTrips[0] || {}));
const dkCollect = (src, names) => {
  const out = [];
  for (const n of names) for (const m of src.matchAll(new RegExp(`\\b${n}\\.([A-Za-z_][A-Za-z0-9_]*)`, "g"))) out.push([n, m[1]]);
  return out;
};
for (const [n, f] of dkCollect(mpTripWxml, ["trip", "next"])) {
  const pool = n === "trip" ? dkMpArtKeys : dkMpTripsKeys;
  if (!pool.has(f)) dkBad.push(`trip.wxml {{${n}.${f}}} 无数据键`);
}
for (const [n, f] of dkCollect(mpTripJsSrc, ["trip", "next", "t"])) {
  const pool = n === "trip" ? dkMpArtKeys : dkMpTripsKeys;
  if (!pool.has(f)) dkBad.push(`trip.js ${n}.${f} 无数据键`);
}
for (const [n, f] of dkCollect(mpIdxJs, ["trip", "t"])) {
  if (!dkCfgKeys.has(f)) dkBad.push(`index.js ${n}.${f} 无数据键`);
}
ok("S4 data key consumption inventory", dkBad.length === 0, dkBad.join(", "));

// ---- S4 派生键注入对账（r53）：loadTrip 派生注入键 ↔ wxml 派生成员读取 ----
// 动机：r47 对 blockIdx 派生注入整体豁免（DERIVED_FIELDS 只对账块字段）、gallery
// 分支整体豁免（派生形态不落 data）、r52 只提取 trip./next./t. 三个根前缀不碰
// im./item 派生成员——中间面：trip.js loadTrip 两个注入锚点改键名后 wxml
// {{im.blockIdx}}/{{item.blockIdx}}/item.imgs 静默空，imgFail/playing/data-idx
// 挂载表按块 index 寻址全失效，编译期无感。消费侧提取三形态字面量：\bim\.X\b
// （gallery swiper-item）、\bitem\.blockIdx\b（直渲 data-idx 寻址）、\bitem\.imgs\b
// + item.imgs[...].X（图注随 current 取值，alt；[] 内嵌一层下标用交替正则容）；
// wx:key="blockIdx" 的 sections 循环对 gallery section 体本无 blockIdx（原生回落
// index，现状合法）不咬，im 循环已被 im.blockIdx 覆盖。注入侧两个锚点分别咬
// （改 L16 破 gallery 挂载、改 L21 破直渲 data-idx，单点都该红）：imgs.push({...})
// 捕获组要求含消费到的全部 im.*/imgs[...].* 键，Object.assign 捕获组要求含
// item.blockIdx，imgs 数组本体经 sections.push({t:"gallery",imgs}) 形态实存。
// 字面量级：注入经计算键展开会假红，本库无此形态（r47 同注）。
const dvBad = [];
const dvImKeys = new Set(
  [...mpTripWxml.matchAll(/\bim\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1])
);
for (const m of mpTripWxml.matchAll(
  /item\.imgs\[(?:[^\[\]]|\[[^\]]*\])*\]\.([A-Za-z_][A-Za-z0-9_]*)/g
))
  dvImKeys.add(m[1]);
const dvDirectIdx = /\bitem\.blockIdx\b/.test(mpTripWxml);
const dvNeedImgs = /\bitem\.imgs\b/.test(mpTripWxml);
const dvGallery = mpTripJsSrc.match(/imgs\.push\(\{([^}]*)\}\)/);
if (!dvGallery) dvBad.push("trip.js gallery 注入锚点 imgs.push({...}) 未命中");
else
  for (const k of dvImKeys)
    if (!new RegExp(`\\b${k}\\s*:`).test(dvGallery[1]))
      dvBad.push(`trip.js gallery 注入缺 ${k}:`);
const dvDirect = mpTripJsSrc.match(/Object\.assign\(\{\}, b, \{([^}]*)\}\)/);
if (!dvDirect) dvBad.push("trip.js 直渲注入锚点 Object.assign({}, b, {...}) 未命中");
else if (dvDirectIdx && !/\bblockIdx\s*:/.test(dvDirect[1]))
  dvBad.push("trip.js 直渲注入缺 blockIdx:");
if (dvNeedImgs && !/t:\s*"gallery",\s*imgs\b/.test(mpTripJsSrc))
  dvBad.push("trip.js gallery 派生缺 imgs 数组本体");
ok("S4 derived key injection inventory", dvBad.length === 0, dvBad.join(", "));

// ---- S4 DB 元素键消费对账（r54）：DB.visited/journeys/tracks 元素成员读取 ↔ 数据键集 ----
// 动机：r52 咬 trips/articles 段顶层键与 trips-config、r47 咬 articles 块级子字段
// ——DB 顶层另有 visited/journeys/tracks 三个数组，map-data.js 纯函数与 index.js
// 直读元素成员：数据键改名后成员读取静默 undefined，编译期无感。r54 实锤修复
// 真实产品 bug：index.js onLineTap 前版读 j.flight 死键（数据真键 no，24 段
// journeys 0/24 flight 实存）——点航线 toast 的班次号从未出过，mode 兜底文案
// 照常渲染。同族镜像面：数据键改名消费死键（c.days→c.dayX）同此面咬。消费面
// 按变量名建字面量白名单（元素承载参数名，grep 全量实锤无杂音）：map-data.js
// c/t/j = visited/tracks/journeys 元素；index.js c/m/j = visited 元素（c/m）与
// journeys 元素（j）。派生形态豁免（各有唯一锚点）：map-data.js m.（buildMarkers
// 写侧 marker 对象）、p.（fitView view 闭包 {latitude,longitude} 点形）、
// c.longitude（corners 派生角点，键级豁免——c 其余成员仍咬）；index.js e.
// （事件对象）、t.（_transit 派生元素，name 由 buildTransitMarkers 写侧字面量
// 产出）。行注释剥掉再提取（index.js 注释里的 j.flight 字面不提取；两文件均无
// /* */，grep 实锤）。对账三面：消费成员键 ⊆ 数据键集（死键/改名方向）、三数组
// 元素键集同构（dkAllSame 同款，咬住无人消费键的漂移）、journeys from/to 子对象
// 键集同构（经停微点 e.name/e.lat/e.lng 消费面——map-data.js transitCities 直读
// 子对象成员，e 变量不单列提取面）。二层下标（j.from.lat）不入面（只提一层点
// 取，同 r52 粒度）；反向死键方向（modeLabel 顶层、journeys date/trip、tracks
// date 无人读）不咬——r52 excerpt 同族先例。
const ekMapSrc = stripCommentsOneLine(fs.readFileSync(path.join(MP, "pages", "index", "map-data.js"), "utf8"));
// 注意 mpIdxJs（r52）是站页根 index.js（trips-config 消费面）——小程序页面
// index.js 另读（r54 首版误用 mpIdxJs 被 A 出口假绿实锤后修正）
const ekPageSrc = stripCommentsOneLine(fs.readFileSync(path.join(MP, "pages", "index", "index.js"), "utf8"));
const ekBad = [];
const ekKeySet = (rows) => new Set(rows.flatMap((r) => Object.keys(r)));
const ekIso = (rows, label) => {
  if (new Set(rows.map((r) => Object.keys(r).sort().join(","))).size > 1)
    ekBad.push(`${label} 元素键集不同构`);
};
ekIso(DB.visited || [], "visited");
ekIso(DB.journeys || [], "journeys");
ekIso(DB.tracks || [], "tracks");
for (const j of DB.journeys || [])
  for (const side of ["from", "to"])
    if (!j[side] || Object.keys(j[side]).sort().join(",") !== "lat,lng,name")
      ekBad.push(`journeys ${side} 子键漂移`);
const ekCollect = (src, vars) => {
  const out = [];
  for (const v of vars)
    for (const m of src.matchAll(new RegExp(`\\b${v}\\.([A-Za-z_][A-Za-z0-9_]*)`, "g"))) out.push([v, m[1]]);
  return out;
};
const ekDerivedC = new Set(["longitude"]); // corners.map((c)=>c.longitude) fitView 派生角点
const ekVisitKeys = ekKeySet(DB.visited || []);
const ekJourKeys = ekKeySet(DB.journeys || []);
const ekTrackKeys = ekKeySet(DB.tracks || []);
for (const [v, f] of [...ekCollect(ekMapSrc, ["c"]), ...ekCollect(ekPageSrc, ["c", "m"])])
  if (!ekDerivedC.has(f) && !ekVisitKeys.has(f)) ekBad.push(`${v}.${f} 无 visited 数据键`);
for (const [v, f] of [...ekCollect(ekMapSrc, ["j"]), ...ekCollect(ekPageSrc, ["j"])])
  if (!ekJourKeys.has(f)) ekBad.push(`${v}.${f} 无 journeys 数据键`);
for (const [v, f] of ekCollect(ekMapSrc, ["t"]))
  if (!ekTrackKeys.has(f)) ekBad.push(`${v}.${f} 无 tracks 数据键`);
ok("S4 db element key consumption inventory", ekBad.length === 0, ekBad.join(", "));

// r61: articles.js blocks 媒体 URL 值面实存——articles[id].blocks 的 src/poster
// 绝对 URL（微信端 trip 页预览、图集 gallery、视频 poster 直挂 image/video 组件，
// trip.js:16 imgs / trip.js:78 gallery / wxml src+data-src+poster 全消费）。
// r48 parity 只对账 md↔js basename 集合、r48 md disk 只咬 md 侧相对路径、
// r51 只咬 trips/articles cover——blocks 内 194 处 URL 改名/漏入库后小程序侧
// 预览/图集/poster 整链破图，编译期无感。BASE 前缀必配也红（写成别的域/相对
// 路径即逃逸对账面）。仅咬媒体块实际挂载的字符串：h1/p/li 块无 src/poster 键
// 是常态不咬；键在位但空串（wxml 挂空 src 同破图）或非 http 形态才红
const mpMediaBad = [];
const MP_BASE = "https://tokeiyo929.github.io/travel-articles/";
const mpMediaPush = (tag, u) => {
  if (u === undefined) return;
  if (typeof u !== "string" || !u) { mpMediaBad.push(`${tag} 空值`); return; }
  if (!u.startsWith(MP_BASE)) { mpMediaBad.push(`${tag} 非 BASE 前缀 ${u.slice(0, 60)}`); return; }
  if (!fs.existsSync(path.join(ROOT, u.slice(MP_BASE.length)))) mpMediaBad.push(`${tag} ${u.slice(MP_BASE.length)} missing`);
};
for (const id of Object.keys(DB.articles || {}))
  (DB.articles[id].blocks || []).forEach((b, i) => {
    mpMediaPush(`article${id}.blocks[${i}].src`, b.src);
    mpMediaPush(`article${id}.blocks[${i}].poster`, b.poster);
  });
ok("S4 db block media urls exist on disk", mpMediaBad.length === 0, mpMediaBad.join(", "));

// r62: 小程序数据双正则 id 对账——articles 键集 ⊆ trips[].id（next 链可达面）与
// visited[].trip → articles 键（地图点按导航端点）。trip.js next 按 trips 数组序
// 环形 +1 后 loadTrip 直取 DB.articles[id]（onLoad 兜底 reLaunch 只护冷启动
// query，goNext 链路无守卫——trips→articles 单向已由 S1 body-per-id 咬住，此处
// 不重复）；反向幽灵键（articles 有正文、trips 无位次）三源 id 对账只读 trips
// 数组照绿——正文永不被 next 链走到（死内容编译期无感）。visited[].trip 是
// onMarkerTap navigateTo 的 id 源头，指向不存在键 → 落 trip 页 onLoad 兜底
// reLaunch 弹回地图（toast 报「打开手帖」实却弹回，交互死角）。trip 值缺位是
// 「手帖未至」常态不咬，非空才对账
const mpIdBad = [];
const mpTripIds = (DB.trips || []).map((t) => String(t.id));
const mpArtKeys = Object.keys(DB.articles || {});
for (const a of mpArtKeys) if (!mpTripIds.includes(a)) mpIdBad.push(`articles 键 ${a} 不在 trips 序`);
for (const c of DB.visited || []) {
  const vt = c.trip == null ? "" : String(c.trip);
  if (vt && !(vt in (DB.articles || {}))) mpIdBad.push(`visited[${c.name || "?"}].trip ${vt} 无 articles 键`);
}
ok("S4 db trips/articles/visited trip id correspondence", mpIdBad.length === 0, mpIdBad.join(", "));

// ---- S5 站页 DOM id 契约（r49）：wxml 根字段洞（r43）的站页同构静默面 ----
// trip.js/index.js getElementById 引用 id 在对应 HTML 不存在 → null 解引用运行时
// 炸，站页无编译器咬（删 HTML 元素忘改 JS / 改 JS 变量名忘改 HTML 双向同族）。
// 页面↔脚本映射从 HTML 的 script src 动态建（404.html 无站页 js 自然零断言；
// vendor/*.js 不在提取面）；只取 getElementById('X') 字面量（全库 9 处全字面量，
// 变量拼接会假红，注释写明），querySelector('img') 是动态灯箱面豁免；反向死 id
// 方向不咬（id 还被 CSS/锚点消费，静态难判，同族留给后续轮）
const jsDomIds = {}; // js 文件名 -> Set<id>
for (const jf of ["index.js", "trip.js"]) {
  const src = fs.readFileSync(path.join(ROOT, jf), "utf8");
  jsDomIds[jf] = new Set([...src.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]));
}
let domIdBad = "";
for (const f of fs.readdirSync(ROOT).filter((f) => f.endsWith(".html"))) {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  for (const m of html.matchAll(/src="((?:index|trip)\.js)"/g)) {
    for (const id of jsDomIds[m[1]]) {
      if (!html.includes(`id="${id}"`) && !domIdBad) domIdBad = `${f} missing id="${id}" (used by ${m[1]})`;
    }
  }
}
ok("S5 dom id inventory", domIdBad === "", domIdBad);
// tripN.html data-markdown 自引用契约（r50）：trip.js:45 从 body dataset 取 mdFile，
// trip2.html 写 data-markdown="trip3.md" 时 fetch 成功、内容张冠李戴静默渲染——
// r20 三源对账只对 md 文件集合（两文件都在库里照绿）、r48 只咬 md 内路径实存、
// S5 dom id 只咬 id 引用，此面三断言都不覆盖。对账：每个 tripN.html 必须
// data-markdown="tripN.md"（文件名自引用；缺失也红——JS throw「未配置」兜底是
// error UI 不是内容正确性），md 文件实存由 r20 篇集合兜住不重复咬
let dmBad = "";
for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.html$/.test(f))) {
  const m = fs.readFileSync(path.join(ROOT, f), "utf8").match(/data-markdown="([^"]*)"/);
  if (!m && !dmBad) dmBad = `${f} missing data-markdown`;
  else if (m && m[1] !== f.replace(/\.html$/, ".md") && !dmBad) dmBad = `${f} data-markdown=${m[1]} != ${f.replace(/\.html$/, ".md")}`;
}
ok("S5 page markdown self-reference", dmBad === "", dmBad);

// 站页 HTML 锚点目标实存对账（r55）：站页静态资源引用实存（r33）同族再深一层。
// r33 注释自述「剥离 fragment 后对账路径本身」——fragment 目标实存无人咬：
// index.html 导航「关于」写 href="index.html#about"，页内 id 全集没有 about
// （index.js/index.css 零 about 引用无动态注入），点按静默滚不动，r33 照绿
// （index.html 在库）、r49 dom id 只咬 JS 消费 id（about 非 index.js 读取面）。
// 实锤修复：footer 挂 id="about"（站点说明落 footer 的导航惯例）。对账：每个
// html 的带 fragment 本地 href，目标 html（路径空=当前页）静态文本必须含
// id="<frag>"；目标文件不存在由 r33 咬不重复红（跨故障恰 1 纪律），非 html
// 目标不落 id 语义跳过
let haBad = "";
for (const f of fs.readdirSync(ROOT).filter((f) => f.endsWith(".html"))) {
  const txt = fs.readFileSync(path.join(ROOT, f), "utf8");
  for (const m of txt.matchAll(/href="([^"]+)"/g)) {
    const u = m[1];
    if (/^(https?:|data:|mailto:)/.test(u) || !u.includes("#")) continue;
    const [p, frag] = u.split("#");
    if (!frag || !/\.html$/.test(p || f)) continue;
    if (!fs.existsSync(path.join(ROOT, p || f))) continue;
    if (!fs.readFileSync(path.join(ROOT, p || f), "utf8").includes(`id="${frag}"`) && !haBad)
      haBad = `${f} anchor #${frag} not in ${p || f}`;
  }
}
ok("S5 html anchor target inventory", haBad === "", haBad);


// ---- r144: mp index.js Page 层 wiring 行为级对账（onLoad/onMarkerTap/onLineTap/onShare 四头面） ----
// 此前 miniprogram/pages/index/index.js 零行为级断言（r116 咬的是 site 站页 index.js loadTrips，mp 侧
// index.js 全库 grep 无既有引用）——地图页是产品核心（memory 判例），Page 层四头任一漂移即首页假数据/
// 点按死/节流失效/分享文案漂移。注入形：new Function("require","Page","wx","Date",src) 形参遮蔽——Date
// 遮全局控节流钟（Date.now() 恒 clock.t，500ms 阈值可编程重放：300 挡/600 放）；require 白名单双路径
//（articles fixture/map-data 桩）其他路径抛错咬 require 漂移；map-data 五桩只记形参证 wiring 传参
//（spy 面），输出结构化便于断言下标/长度/基线关系；Page 捕获 cfg 后 ctx.setData=Object.assign 走真实
// handler 链。FIX 不触真 articles.js——Page-wiring 面与 map-data 纯函数漂移/内容变更正交（r142 管线
// 锚同判例）。裸事件回退面（e.detail 缺位走 e.markerId/e.lineIndex——S 端封装差异）s12/s14 独咬。
const R144SRC = fs.readFileSync(path.join(MP, "pages", "index", "index.js"), "utf8");
for (const [nm, a] of [
  ["DB require 路径", 'const DB = require("../../data/articles.js");'],
  ["map-data 解构 require", 'const { buildMarkers, buildTransitMarkers, buildPolylines, journeySegmentAtLine, fitView } = require("./map-data.js");'],
  ["Page 入口", "Page({"],
  ["_lineBase 轨迹段基线", "this._lineBase = (DB.tracks || []).length;"],
  ["_visited 守卫", "if (!this._visited) return;"],
  ["_journeys 守卫", "if (!this._journeys) return;"],
  ["节流阈值 500ms 全值", "if (this._lastOpen && now - this._lastOpen < 500) return;"],
  ["trip 导航 URL 全值", "wx.navigateTo({ url: `/pages/trip/trip?id=${m.trip}` });"],
  ["班次号 tag 三元全值", 'const tag = j.no || (j.mode === "train" ? "列车" : j.mode === "bus" ? "巴士" : "航班");'],
]) {
  const n = R144SRC.split(a).length - 1;
  ok("r144 锚 " + nm, n === 1, "出现 " + n + " 次");
}
function r144run(opts) {
  const calls = { toast: [], nav: [] };
  const spy = { fit: [], transit: [], seg: [], marks: [], polys: [] };
  const MDm = {
    buildMarkers: (v) => { spy.marks.push(v.length); return v.map((c, i) => ({ id: i, name: c.name || "无名" })); },
    buildTransitMarkers: (j, v) => { spy.transit.push([j.length, v.length]); return [{ id: v.length, name: "近旁C" }, { id: v.length + 1, name: "近旁D" }]; },
    buildPolylines: (j, t) => { spy.polys.push([j.length, t.length]); return t.map((tr, i) => ({ id: "t" + i, points: tr.points })).concat(j.map((jj, i) => ({ id: i, points: [[i, 0], [i + 1, 1]] }))); },
    journeySegmentAtLine: (idx, base, js) => { spy.seg.push([idx, base, js.length]); const i = idx - base; return i >= 0 && i < js.length ? js[i] : null; },
    fitView: (v, j, w) => { spy.fit.push([v.length, j.length, w === undefined ? null : w]); return { includePoints: v.map((c) => [c.lat, c.lng]), center: { latitude: v.length + 0.5, longitude: j.length + 0.25 } }; }
  };
  const reqm = (p) => {
    if (p === "../../data/articles.js") return R144FIX;
    if (p === "./map-data.js") return MDm;
    throw new Error("require 路径漂移: " + p);
  };
  const winInfo = opts.winInfo || { windowWidth: 375, statusBarHeight: 44 };
  const wxo = {
    getWindowInfo: () => { if (opts.winThrow) throw new Error("getWindowInfo unavailable"); return winInfo; },
    getSystemInfoSync: () => { spy.sis = (spy.sis || 0) + 1; return winInfo; },
    showToast: (o) => calls.toast.push(o.title),
    navigateTo: (o) => calls.nav.push(o.url)
  };
  const clock = { t: 1000 };
  const DateM = { now: () => clock.t };
  const pages = [];
  const Page = (cfg) => { pages.push(cfg); };
  new Function("require", "Page", "wx", "Date", R144SRC)(reqm, Page, wxo, DateM);
  const cfg = pages[0];
  if (!cfg) throw new Error("Page 未装配");
  const ctx = { data: JSON.parse(JSON.stringify(cfg.data)) };
  ctx.setData = (d) => { Object.assign(ctx.data, d); };
  if (opts.load !== false) cfg.onLoad.call(ctx);
  if (opts.taps) for (const tp of opts.taps) { if (tp.t != null) clock.t = tp.t; cfg.onMarkerTap.call(ctx, { detail: { markerId: tp.id } }); }
  if (opts.rawTaps) for (const tp of opts.rawTaps) cfg.onMarkerTap.call(ctx, { markerId: tp.id });
  if (opts.lines) for (const li of opts.lines) cfg.onLineTap.call(ctx, { detail: { lineIndex: li } });
  if (opts.rawLines) for (const li of opts.rawLines) cfg.onLineTap.call(ctx, { lineIndex: li });
  if (opts.guard) { cfg.onMarkerTap.call({}, { detail: { markerId: 0 } }); cfg.onLineTap.call({}, { detail: { lineIndex: 3 } }); }
  const ev = {
    data: {
      cityCount: ctx.data.cityCount, countryCount: ctx.data.countryCount, stayDays: ctx.data.stayDays,
      brandPadTop: ctx.data.brandPadTop, markers: ctx.data.markers, routes: ctx.data.routes,
      includePoints: ctx.data.includePoints, centerLat: ctx.data.centerLat, centerLng: ctx.data.centerLng
    },
    toast: calls.toast, nav: calls.nav,
    share: opts.share ? [cfg.onShareAppMessage.call(ctx).title, cfg.onShareTimeline.call(ctx).title] : null,
    spy
  };
  return JSON.stringify(ev);
}
const R144FIX = {
  visited: [
    { name: "城A", country: "国一", days: 3, trip: "2", lat: 31.2, lng: 121.5 },
    { name: "城B", country: "国二", days: "7", lat: 39.9, lng: 116.4 },
    { country: "国一", days: 4, lat: 35.7, lng: 139.7 }
  ],
  journeys: [
    { no: "CA123", mode: "flight", from: { name: "城A", lat: 31.2, lng: 121.5 }, to: { name: "远城C", lat: 43.1, lng: 131.9 } },
    { mode: "train", from: { name: "城B", lat: 39.9, lng: 116.4 }, to: { name: "远城C", lat: 43.1, lng: 131.9 } },
    { mode: "bus", from: { name: "城A", lat: 31.2, lng: 121.5 }, to: { name: "城B", lat: 39.9, lng: 116.4 } },
    { mode: "flight", from: { name: "远城C", lat: 43.1, lng: 131.9 }, to: { name: "城A", lat: 31.2, lng: 121.5 } }
  ],
  tracks: [{ points: [[0, 0], [1, 1]] }, { points: [[2, 2], [3, 3]] }]
};
const R144OPTS = {
  s1: { winInfo: { windowWidth: 375, statusBarHeight: 44 } },
  s2: { winInfo: { windowWidth: 320, statusBarHeight: 20 }, winThrow: true },
  s3: { winInfo: {}, winThrow: true },
  s4: { taps: [{ id: 0 }] },
  s5: { taps: [{ id: 1 }] },
  s6: { taps: [{ id: 2 }] },
  s7: { taps: [{ id: 3 }, { id: 4 }] },
  s8: { taps: [{ id: 9 }] },
  s9: { taps: [{ id: 0, t: 1000 }, { id: 0, t: 1300 }, { id: 0, t: 1600 }] },
  s10: { load: false, guard: true },
  s11: { lines: [3, 2, 4, 5, 0, 6] },
  s12: { rawLines: [2] },
  s13: { share: true },
  s14: { rawTaps: [{ id: 1 }] }
};
const R144LABEL = {
  s1: "load happy 五键+spy",
  s2: "getWindowInfo 抛错降级",
  s3: "winInfo 空对象兜底",
  s4: "点按有 trip 导航",
  s5: "点按无 trip 手帖未至",
  s6: "点按无名 此城兜底",
  s7: "经停微点双击",
  s8: "死点静默",
  s9: "节流 300 挡 600 放",
  s10: "未 load 守卫清稿",
  s11: "航线点按六连",
  s12: "航线裸事件回退",
  s13: "双分享文案",
  s14: "标记裸事件回退"
};
const R144WANT = {
  s1: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]]}}",
  s2: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":26,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[[3,4,320]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]],\"sis\":1}}",
  s3: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":26,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[[3,4,null]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]],\"sis\":1}}",
  s4: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[],\"nav\":[\"/pages/trip/trip?id=2\"],\"share\":null,\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]]}}",
  s5: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[\"城B · 手帖未至\"],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]]}}",
  s6: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[\"此城 · 手帖未至\"],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]]}}",
  s7: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[\"近旁C · 经停\",\"近旁D · 经停\"],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]]}}",
  s8: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]]}}",
  s9: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[],\"nav\":[\"/pages/trip/trip?id=2\",\"/pages/trip/trip?id=2\"],\"share\":null,\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]]}}",
  s10: "{\"data\":{\"cityCount\":0,\"countryCount\":0,\"stayDays\":0,\"brandPadTop\":12,\"markers\":[],\"routes\":[],\"includePoints\":[],\"centerLat\":0,\"centerLng\":0},\"toast\":[],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[],\"transit\":[],\"seg\":[],\"marks\":[],\"polys\":[]}}",
  s11: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[\"列车 · 城B—远城C\",\"CA123 · 城A—远城C\",\"巴士 · 城A—城B\",\"航班 · 远城C—城A\"],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[[3,2,4],[2,2,4],[4,2,4],[5,2,4],[0,2,4],[6,2,4]],\"marks\":[3],\"polys\":[[4,2]]}}",
  s12: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[\"CA123 · 城A—远城C\"],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[[2,2,4]],\"marks\":[3],\"polys\":[[4,2]]}}",
  s13: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[],\"nav\":[],\"share\":[\"山河手帖 · 到过 3 座城市的旅行手帖\",\"山河手帖 · 到过 3 座城市的旅行手帖\"],\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]]}}",
  s14: "{\"data\":{\"cityCount\":3,\"countryCount\":2,\"stayDays\":14,\"brandPadTop\":50,\"markers\":[{\"id\":0,\"name\":\"城A\"},{\"id\":1,\"name\":\"城B\"},{\"id\":2,\"name\":\"无名\"},{\"id\":3,\"name\":\"近旁C\"},{\"id\":4,\"name\":\"近旁D\"}],\"routes\":[{\"id\":\"t0\",\"points\":[[0,0],[1,1]]},{\"id\":\"t1\",\"points\":[[2,2],[3,3]]},{\"id\":0,\"points\":[[0,0],[1,1]]},{\"id\":1,\"points\":[[1,0],[2,1]]},{\"id\":2,\"points\":[[2,0],[3,1]]},{\"id\":3,\"points\":[[3,0],[4,1]]}],\"includePoints\":[[31.2,121.5],[39.9,116.4],[35.7,139.7]],\"centerLat\":3.5,\"centerLng\":4.25},\"toast\":[\"城B · 手帖未至\"],\"nav\":[],\"share\":null,\"spy\":{\"fit\":[[3,4,375]],\"transit\":[[4,3],[4,3]],\"seg\":[],\"marks\":[3],\"polys\":[[4,2]]}}"
};

// 冻结样张 14 场景全串锁死（want 串由 node 沙盒 runner 实算直出，s1-s14 逐字节）。
for (const k of Object.keys(R144WANT)) {
  const got = r144run(R144OPTS[k]);
  const want = R144WANT[k];
  let d = 0;
  if (got !== want) { let i = 0; while (i < got.length && i < want.length && got[i] === want[i]) i++; d = i; }
  ok("r144 " + k + " " + R144LABEL[k], got === want, got === want ? "want 串逐字节" : "diff@" + d + " want[" + want.slice(Math.max(0, d - 10), d + 20) + "] got[" + got.slice(Math.max(0, d - 10), d + 20) + "]");
}

// ---- r148: 站页 create_trip.py 命令面簇行为级对账（configure_stdio 双流 reconfigure utf-8 /
// load_json 不存在恒等 default + 存在真 json.load / notify_aigf 脚本不存在静默零 run +
// subprocess.run(["node", push-travel.mjs], timeout=60, capture_output) + rc!=0 失败
// stderr[:200] 文案 vs rc==0 stdout strip 成功文案 / list_trips 空目录提示全串 + sorted
// key=id 乱序重排 + 行格式「  tripN.md | date | location | title」/ main --list 路由
// list_trips、--rebuild sorted(listdir tripN 过滤) 逐个 build_trip、无参 print(__doc__)
// 帮助全文、多 md 顺序 build 且 - 开头参数被 args 过滤剔除——此前 grep 实证零断言：
// 成稿 CLI 三路由漂移=手帖页假生成/推送误报静默失效）。十二场景：cs1 双流记录 +
// lj1 default 恒等（same: true）+ lj2 中文真读回 + na1 静默零 runs + na2 rc0 stdout
// 全串含 run 参数全值 + na3 rc1 stderr 文案全串 + lt1 空目录提示 + lt2 三 trips 乱序
// sorted + mn1 --list 路由同 lt2 值 + mn2 --rebuild trip1/trip10/trip2 字典序三 calls
// （trip_number truthy 过滤 notes.txt，trip10<trip2 字典序实算）+ mn3 __doc__ 哨兵
// 遮蔽（六段提取无 docstring，exec 不覆盖 g['__doc__']，print(__doc__) 出 FAKE_DOC
// 哨兵——want 计算器与门禁同形六段提取，全文 exec 会被源码 docstring 覆盖的教训）
// 帮助全文 + mn4 双 md 顺序 calls（-v 剔除）。注入形：六段提取（configure_stdio→
// trip_number→load_json→notify_aigf→list_trips→main）经 stdin exec——buffer.read()
// .decode utf-8（-I 下 locale cp1252，r143 教训）；g 白名单伪 sys/os/subprocess 预注
// sys.modules（_Stream reconfigure 双记录/exists 可编程/open trips-config.json 映射
// 临时文件/listdir 可编程/run 记录可编程返回）+ print 捕获 + __doc__ FAKE_DOC 遮蔽 +
// build_trip 换雷防真实生成误路由。锚纪律：7 锚全唯一（六 def 头段界+__main__ 收口
// ——push-travel.mjs 路径/timeout 60/帮助全文/提示文案全走 na/lt/mn 行为面冻结串，
// 体内行零字面锚）。探针落点（reconfigure 值行/return default 行/rc 判定行/sorted 键
// 行/trip_number 过滤行/--list 路由行）grep -F 实证全唯一且全非锚行。
{
  let ctBad = "", ctJ = null;
  try {
    const ctSrc = fs.readFileSync(path.join(ROOT, "create_trip.py"), "utf8");
    const ctAnchors = {
      "段界 configure_stdio": "def configure_stdio(",
      "段界 trip_number": "def trip_number(",
      "段界 load_json": "def load_json(",
      "段界 notify_aigf": "def notify_aigf(",
      "段界 list_trips": "def list_trips(",
      "段界 main": "def main():",
      "收口 __main__": "if __name__",
    };
    const ctMiss = [];
    for (const [k, s] of Object.entries(ctAnchors)) {
      if (ctSrc.split(s).length - 1 !== 1) ctMiss.push(k + "(x" + (ctSrc.split(s).length - 1) + ")");
    }
    if (ctMiss.length) throw new Error("锚漂移: " + ctMiss.join(", "));
    const ctSeg = (a, b) => {
      const i = ctSrc.indexOf(a);
      const j2 = ctSrc.indexOf(b, i + a.length);
      if (i < 0 || j2 < 0) throw new Error("段缺失 " + a);
      return ctSrc.slice(i, j2);
    };
    let ctStdin =
      ctSeg("def configure_stdio(", "\ndef trip_number(") +
      ctSeg("def trip_number(", "\ndef parse_front_matter(") +
      ctSeg("def load_json(", "\ndef save_json(") +
      ctSeg("def notify_aigf(", "\ndef list_trips(") +
      ctSeg("def list_trips(", "\ndef main():") +
      ctSeg("def main():", "\nif __name__");
    if (!ctStdin.endsWith("\n")) ctStdin += "\n";
    const ctHarness = [
      "import sys, json, os, tempfile, types",
      "sys.stdout.reconfigure(encoding=\"utf-8\")",
      "from html import escape",
      "",
      "CT_SRC = sys.stdin.buffer.read().decode(\"utf-8\")",
      "",
      "CFG = []",
      "class _Stream:",
      "    def reconfigure(self, **k): CFG.append(dict(k))",
      "",
      "EXMODE = {\"exists\": True}          # os.path.exists 可编程",
      "OPENMAP = {\"on\": False}            # open('trips-config.json') 映射到临时文件",
      "LDIR = {\"v\": []}                   # os.listdir mock",
      "RUNREC = []",
      "class _Run:",
      "    def __init__(self, rc=0, out=b\"\", err=b\"\"):",
      "        self.returncode = rc; self.stdout = out; self.stderr = err",
      "RUNMODE = {\"next\": _Run()}",
      "def _run(*a, **k):",
      "    RUNREC.append([list(a[0]) if a else [], {kk: k.get(kk) for kk in (\"timeout\", \"capture_output\")} if k else {}])",
      "    return RUNMODE[\"next\"]",
      "PRINTS = []",
      "def _print(*a, **k): PRINTS.append(' '.join(str(x) for x in a))",
      "class _OSP:",
      "    def exists(self, p): return EXMODE[\"exists\"]",
      "    def basename(self, p): return p.replace(\"\\\\\", \"/\").rsplit(\"/\", 1)[-1]",
      "def _open(p, *a, **k):",
      "    if p == 'trips-config.json' and OPENMAP[\"on\"]:",
      "        return open(TF2NAME, \"r\", encoding=\"utf-8\")",
      "    return open(p, *a, **k)",
      "",
      "# 伪模块预注入 sys.modules——exec 时 src 顶层 import 绑定伪模块而非真模块",
      "_fake_sys = types.ModuleType(\"sys\")",
      "_fake_sys.stdout = _Stream(); _fake_sys.stderr = _Stream(); _fake_sys.argv = []",
      "_fake_os = types.ModuleType(\"os\")",
      "_fake_os.path = _OSP(); _fake_os.listdir = lambda p: LDIR[\"v\"]",
      "_fake_sp = types.ModuleType(\"subprocess\"); _fake_sp.run = _run",
      "sys.modules['sys'] = _fake_sys",
      "sys.modules['os'] = _fake_os",
      "sys.modules['subprocess'] = _fake_sp",
      "",
      "g = {'__name__': 'ct_sandbox', '__doc__': 'FAKE_DOC_SENTINEL', 'print': _print, 'open': _open,",
      "     'sys': _fake_sys, 'os': _fake_os, 'subprocess': _fake_sp, 'json': json, 're': __import__('re'),",
      "     'TRIPS_CONFIG': 'trips-config.json',",
      "     'TRIP_FILE_PATTERN': __import__('re').compile(r\"^trip(\\d+)\\.md$\", __import__('re').IGNORECASE)}",
      "exec(CT_SRC, g)",
      "",
      "cs = g['configure_stdio']; lj = g['load_json']; na = g['notify_aigf']",
      "lt = g['list_trips']; mn = g['main']",
      "out = {}",
      "",
      "# cs1: 双流 reconfigure 记录",
      "CFG.clear(); cs()",
      "out['cs1'] = {'cfg': CFG[:]}",
      "",
      "# lj1: 不存在 -> default 恒等",
      "EXMODE[\"exists\"] = False",
      "d1 = ['x']",
      "r1 = lj('no.json', d1)",
      "out['lj1'] = {'same': r1 is d1, 'val': r1}",
      "# lj2: 存在 -> json.load 真读临时文件",
      "tf = tempfile.NamedTemporaryFile(\"w\", encoding=\"utf-8\", suffix=\".json\", delete=False)",
      "json.dump({'k': '值', 'n': [1, 2]}, tf); tf.close()",
      "EXMODE[\"exists\"] = True",
      "out['lj2'] = {'val': lj(tf.name, None)}",
      "",
      "# na1: script 不存在 -> 静默",
      "EXMODE[\"exists\"] = False",
      "RUNMODE[\"next\"] = _Run(0, b\"unused\")",
      "PRINTS.clear(); RUNREC.clear(); na()",
      "out['na1'] = {'prints': PRINTS[:], 'runs': RUNREC[:]}",
      "# na2: 存在 + returncode 0",
      "EXMODE[\"exists\"] = True",
      "RUNMODE[\"next\"] = _Run(0, b\"pushed ok\\n\", b\"\")",
      "PRINTS.clear(); RUNREC.clear(); na()",
      "out['na2'] = {'prints': PRINTS[:], 'runs': RUNREC[:]}",
      "# na3: returncode 1",
      "RUNMODE[\"next\"] = _Run(1, b\"\", b\"err msg\")",
      "PRINTS.clear(); RUNREC.clear(); na()",
      "out['na3'] = {'prints': PRINTS[:], 'runs': RUNREC[:]}",
      "",
      "# lt1: 空 config 提示",
      "EXMODE[\"exists\"] = False",
      "PRINTS.clear(); lt()",
      "out['lt1'] = {'prints': PRINTS[:]}",
      "# lt2: 乱序 trips sorted",
      "tf2 = tempfile.NamedTemporaryFile(\"w\", encoding=\"utf-8\", suffix=\".json\", delete=False)",
      "json.dump({\"trips\": [",
      "    {\"id\": 3, \"date\": \"2025-06-01\", \"location\": \"B地\", \"title\": \"第三篇\"},",
      "    {\"id\": 1, \"date\": \"2025-09-15\", \"location\": \"A地\", \"title\": \"第一篇\"},",
      "    {\"id\": 2, \"date\": \"2025-07-20\", \"location\": \"C地\", \"title\": \"第二篇\"},",
      "]}, tf2); tf2.close()",
      "TF2NAME = tf2.name",
      "OPENMAP[\"on\"] = True",
      "EXMODE[\"exists\"] = True",
      "PRINTS.clear(); lt()",
      "out['lt2'] = {'prints': PRINTS[:]}",
      "",
      "# mn1: --list 路由（读 tf2 config）；build_trip 换雷防误路由",
      "BTCALL = []",
      "def _bt(md): BTCALL.append(md)",
      "g['build_trip'] = lambda *a, **k: (_ for _ in ()).throw(AssertionError(\"build_trip 不应被调\"))",
      "PRINTS.clear()",
      "_fake_sys.argv = ['ct', '--list']",
      "mn()",
      "out['mn1'] = {'prints': PRINTS[:]}",
      "",
      "# mn2: --rebuild sorted listdir",
      "g['build_trip'] = _bt",
      "LDIR[\"v\"] = ['trip2.md', 'trip10.md', 'notes.txt', 'trip1.md']",
      "PRINTS.clear()",
      "_fake_sys.argv = ['ct', '--rebuild']",
      "mn()",
      "out['mn2'] = {'calls': BTCALL[:], 'prints': PRINTS[:]}",
      "",
      "# mn3: 无参 -> FAKE_DOC",
      "BTCALL.clear()",
      "PRINTS.clear()",
      "_fake_sys.argv = ['ct']",
      "mn()",
      "out['mn3'] = {'prints': PRINTS[:], 'calls': BTCALL[:]}",
      "",
      "# mn4: 多 md + - 开头过滤",
      "BTCALL.clear()",
      "PRINTS.clear()",
      "_fake_sys.argv = ['ct', '-v', 'trip1.md', 'trip3.md']",
      "mn()",
      "out['mn4'] = {'calls': BTCALL[:], 'prints': PRINTS[:]}",
      "",
      "os.unlink(tf.name); os.unlink(tf2.name)",
      "print(json.dumps(out, ensure_ascii=False, separators=(',', ':')))",
    ].join("\n");
    const pr = require("child_process").spawnSync("python", ["-I", "-c", ctHarness], { input: ctStdin, encoding: "utf8" });
    if (pr.status !== 0) throw new Error("py 退出 " + pr.status + ": " + (pr.stderr || "").trim().split("\n").slice(-6).join(" | "));
    ctJ = JSON.parse((pr.stdout || "").trim());
  } catch (e) {
    ctBad = e.message;
  }
  const ctcs1w = "{\"cfg\":[{\"encoding\":\"utf-8\"},{\"encoding\":\"utf-8\"}]}";
  const ctlj1w = "{\"same\":true,\"val\":[\"x\"]}";
  const ctlj2w = "{\"val\":{\"k\":\"值\",\"n\":[1,2]}}";
  const ctna1w = "{\"prints\":[],\"runs\":[]}";
  const ctna2w = "{\"prints\":[\"[aigf] pushed ok\"],\"runs\":[[[\"node\",\"D:\\\\GitHub\\\\ai-girlfriend\\\\bridge\\\\watchers\\\\push-travel.mjs\"],{\"timeout\":60,\"capture_output\":true}]]}";
  const ctna3w = "{\"prints\":[\"[aigf] 推送失败(可忽略,下次幂等补上): err msg\"],\"runs\":[[[\"node\",\"D:\\\\GitHub\\\\ai-girlfriend\\\\bridge\\\\watchers\\\\push-travel.mjs\"],{\"timeout\":60,\"capture_output\":true}]]}";
  const ctlt1w = "{\"prints\":[\"还没有手帖。用 python create_trip.py trip1.md 创建第一篇。\"]}";
  const ctlt2w = "{\"prints\":[\"  trip1.md | 2025-09-15 | A地 | 第一篇\",\"  trip2.md | 2025-07-20 | C地 | 第二篇\",\"  trip3.md | 2025-06-01 | B地 | 第三篇\"]}";
  const ctmn1w = "{\"prints\":[\"  trip1.md | 2025-09-15 | A地 | 第一篇\",\"  trip2.md | 2025-07-20 | C地 | 第二篇\",\"  trip3.md | 2025-06-01 | B地 | 第三篇\"]}";
  const ctmn2w = "{\"calls\":[\"trip1.md\",\"trip10.md\",\"trip2.md\"],\"prints\":[]}";
  const ctmn3w = "{\"prints\":[\"FAKE_DOC_SENTINEL\"],\"calls\":[]}";
  const ctmn4w = "{\"calls\":[\"trip1.md\",\"trip3.md\"],\"prints\":[]}";
  ok("S3 py create_trip cs1", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.cs1) === ctcs1w, ctBad || "cs1=" + (ctJ ? JSON.stringify(ctJ.cs1) : "null"));
  ok("S3 py create_trip lj1", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.lj1) === ctlj1w, ctBad || "lj1=" + (ctJ ? JSON.stringify(ctJ.lj1) : "null"));
  ok("S3 py create_trip lj2", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.lj2) === ctlj2w, ctBad || "lj2=" + (ctJ ? JSON.stringify(ctJ.lj2) : "null"));
  ok("S3 py create_trip na1", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.na1) === ctna1w, ctBad || "na1=" + (ctJ ? JSON.stringify(ctJ.na1) : "null"));
  ok("S3 py create_trip na2", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.na2) === ctna2w, ctBad || "na2=" + (ctJ ? JSON.stringify(ctJ.na2) : "null"));
  ok("S3 py create_trip na3", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.na3) === ctna3w, ctBad || "na3=" + (ctJ ? JSON.stringify(ctJ.na3) : "null"));
  ok("S3 py create_trip lt1", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.lt1) === ctlt1w, ctBad || "lt1=" + (ctJ ? JSON.stringify(ctJ.lt1) : "null"));
  ok("S3 py create_trip lt2", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.lt2) === ctlt2w, ctBad || "lt2=" + (ctJ ? JSON.stringify(ctJ.lt2) : "null"));
  ok("S3 py create_trip mn1", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.mn1) === ctmn1w, ctBad || "mn1=" + (ctJ ? JSON.stringify(ctJ.mn1) : "null"));
  ok("S3 py create_trip mn2", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.mn2) === ctmn2w, ctBad || "mn2=" + (ctJ ? JSON.stringify(ctJ.mn2) : "null"));
  ok("S3 py create_trip mn3", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.mn3) === ctmn3w, ctBad || "mn3=" + (ctJ ? JSON.stringify(ctJ.mn3) : "null"));
  ok("S3 py create_trip mn4", ctBad === "" && ctJ !== null && JSON.stringify(ctJ.mn4) === ctmn4w, ctBad || "mn4=" + (ctJ ? JSON.stringify(ctJ.mn4) : "null"));
}

// r149: 站页 run_server.py 全文件行为级对账（本地预览服务器——写稿自查循环的
// 入口，此前 grep 实证零断言：end_headers no-store 漂移=改稿后浏览器缓存旧稿假
// 显示、extensions_map 父 dict 展开五项覆盖漂移=.md fetch 下载不渲染/中文乱码、
// PORT argv int 解析默认 8080 漂移=占端口换端口能力失守、ThreadingTCPServer 构造
// 传 Handler 类漂移=启动即 TypeError）。三场景：rs1 模块级 reconfigure(utf-8,
// replace) 记录 + Handler 实例调 end_headers 得 [Cache-Control no-store, base-end]
// 序 + extensions_map sort_keys 全串（父 .htm 留无 charset、.html 被覆盖带
// charset=utf-8——父展开+五项覆盖契约）+ isSubclass 继承面 + srv 空（main 块不跑）
// + rs2 __main__ 无参默认 8080（构造 addr ["",8080] + Handler 类 isHandler true +
// enter/serve/exit 序 + 启动文案全串）+ rs3 argv 带参 9001 同构。注入形：全文件
// stdin exec——buffer.read().decode utf-8（-I 下 locale cp1252，r143 教训）；g
// 白名单伪 sys/http/http.server/socketserver 预注 sys.modules（_Stream reconfigure
// 记录/_BaseHandler extensions_map 基础 dict+send_header/end_headers 记录/
// _Server 构造 enter serve exit 记录 serve_forever 即返防挂死）+ print 捕获 +
// __doc__ RS_DOC 遮蔽。锚纪律：2 锚全唯一（class Handler 头+__main__ 收口——MIME
// 全值/端口 8080/文案全串走行为面冻结串，体内行零字面锚）。
{
  let rsBad = "", rsJ = null;
  try {
    const rsSrc = fs.readFileSync(path.join(ROOT, "run_server.py"), "utf8");
    const rsAnchors = {
      "类头 Handler": "class Handler(",
      "收口 __main__": "if __name__",
    };
    const rsMiss = [];
    for (const [k, s] of Object.entries(rsAnchors)) {
      if (rsSrc.split(s).length - 1 !== 1) rsMiss.push(k + "(x" + (rsSrc.split(s).length - 1) + ")");
    }
    if (rsMiss.length) throw new Error("锚漂移: " + rsMiss.join(", "));
    let rsIn = rsSrc;
    if (!rsIn.endsWith("\n")) rsIn += "\n";
    const rsHarness = [
      "import sys, json, types",
      "sys.stdout.reconfigure(encoding=\"utf-8\")",
      "",
      "RS_SRC = sys.stdin.buffer.read().decode(\"utf-8\")",
      "",
      "def mk_modules(name_mode, argv):",
      "    \"\"\"每场景一套伪模块与记录器，exec 一次全文件源码。返回记录 dict。\"\"\"",
      "    CFG = []          # stdout.reconfigure 记录",
      "    HDRS = []         # send_header / 基类 end_headers 记录",
      "    SRV = []          # 服务器构造/enter/serve/exit 记录",
      "    PRINTS = []",
      "",
      "    class _Stream:",
      "        def reconfigure(self, **k): CFG.append(dict(k))",
      "        def write(self, s): pass",
      "",
      "    class _BaseHandler:",
      "        extensions_map = {'.htm': 'text/html', '.html': 'text/html'}",
      "        def send_header(self, key, val): HDRS.append([key, val])",
      "        def end_headers(self): HDRS.append('base-end')",
      "",
      "    class _Server:",
      "        def __init__(self, addr, handler):",
      "            SRV.append({'addr': list(addr), 'handler': handler.__name__,",
      "                        'isHandler': handler.__name__ == 'Handler'})",
      "        def __enter__(self): SRV.append('enter'); return self",
      "        def __exit__(self, *a): SRV.append('exit'); return False",
      "        def serve_forever(self): SRV.append('serve')",
      "",
      "    _fake_sys = types.ModuleType(\"sys\")",
      "    _fake_sys.stdout = _Stream(); _fake_sys.stderr = _Stream()",
      "    _fake_sys.argv = list(argv)",
      "",
      "    _fake_http = types.ModuleType(\"http\")",
      "    _fake_hs = types.ModuleType(\"http.server\")",
      "    _fake_hs.SimpleHTTPRequestHandler = _BaseHandler",
      "    _fake_http.server = _fake_hs",
      "    _fake_ss = types.ModuleType(\"socketserver\")",
      "    _fake_ss.ThreadingTCPServer = _Server",
      "",
      "    def _print(*a, **k): PRINTS.append(' '.join(str(x) for x in a))",
      "",
      "    g = {'__name__': name_mode, '__doc__': 'RS_DOC_SENTINEL',",
      "         'print': _print, 'sys': _fake_sys, 'json': json,",
      "         'http': _fake_http, 'http.server': _fake_hs, 'socketserver': _fake_ss}",
      "    sys.modules['sys'] = _fake_sys",
      "    sys.modules['http'] = _fake_http",
      "    sys.modules['http.server'] = _fake_hs",
      "    sys.modules['socketserver'] = _fake_ss",
      "    exec(RS_SRC, g)",
      "    rec = {'cfg': CFG[:], 'hdrs': HDRS[:], 'srv': SRV[:], 'prints': PRINTS[:]}",
      "    if name_mode == 'rs_sandbox' and 'Handler' in g:",
      "        inst = g['Handler']()",
      "        inst.end_headers()",
      "        rec['hdrs'] = HDRS[:]",
      "        rec['emap'] = json.dumps(g['Handler'].extensions_map, sort_keys=True)",
      "        rec['isSubclass'] = issubclass(g['Handler'], _BaseHandler)",
      "    return rec",
      "",
      "out = {}",
      "# rs1: 模块级 reconfigure + extensions_map 全串 + end_headers 行为（main 块不跑）",
      "out['rs1'] = mk_modules('rs_sandbox', [])",
      "# rs2: __main__ 无参 → PORT 默认 8080",
      "out['rs2'] = mk_modules('__main__', ['rs'])",
      "# rs3: __main__ 带参 → PORT=9001",
      "out['rs3'] = mk_modules('__main__', ['rs', '9001'])",
      "",
      "print(json.dumps(out, ensure_ascii=False, separators=(',', ':')))",
    ].join("\n");
    const pr = require("child_process").spawnSync("python", ["-I", "-c", rsHarness], { input: rsIn, encoding: "utf8" });
    if (pr.status !== 0) throw new Error("py 退出 " + pr.status + ": " + (pr.stderr || "").trim().split("\n").slice(-6).join(" | "));
    rsJ = JSON.parse((pr.stdout || "").trim());
  } catch (e) {
    rsBad = e.message;
  }
  const rsrs1w = "{\"cfg\":[{\"encoding\":\"utf-8\",\"errors\":\"replace\"}],\"hdrs\":[[\"Cache-Control\",\"no-store\"],\"base-end\"],\"srv\":[],\"prints\":[],\"emap\":\"{\\\".css\\\": \\\"text/css; charset=utf-8\\\", \\\".htm\\\": \\\"text/html\\\", \\\".html\\\": \\\"text/html; charset=utf-8\\\", \\\".js\\\": \\\"text/javascript; charset=utf-8\\\", \\\".json\\\": \\\"application/json; charset=utf-8\\\", \\\".md\\\": \\\"text/markdown; charset=utf-8\\\"}\",\"isSubclass\":true}";
  const rsrs2w = "{\"cfg\":[{\"encoding\":\"utf-8\",\"errors\":\"replace\"}],\"hdrs\":[],\"srv\":[{\"addr\":[\"\",8080],\"handler\":\"Handler\",\"isHandler\":true},\"enter\",\"serve\",\"exit\"],\"prints\":[\"山河手帖预览: http://localhost:8080  (Ctrl+C 停止)\"]}";
  const rsrs3w = "{\"cfg\":[{\"encoding\":\"utf-8\",\"errors\":\"replace\"}],\"hdrs\":[],\"srv\":[{\"addr\":[\"\",9001],\"handler\":\"Handler\",\"isHandler\":true},\"enter\",\"serve\",\"exit\"],\"prints\":[\"山河手帖预览: http://localhost:9001  (Ctrl+C 停止)\"]}";
  ok("S3 py run_server rs1", rsBad === "" && rsJ !== null && JSON.stringify(rsJ.rs1) === rsrs1w, rsBad || "rs1=" + (rsJ ? JSON.stringify(rsJ.rs1) : "null"));
  ok("S3 py run_server rs2", rsBad === "" && rsJ !== null && JSON.stringify(rsJ.rs2) === rsrs2w, rsBad || "rs2=" + (rsJ ? JSON.stringify(rsJ.rs2) : "null"));
  ok("S3 py run_server rs3", rsBad === "" && rsJ !== null && JSON.stringify(rsJ.rs3) === rsrs3w, rsBad || "rs3=" + (rsJ ? JSON.stringify(rsJ.rs3) : "null"));
}

// r150: 站页 ci/upload-miniprogram.js 发布 CLI 全文件行为级对账（成稿推送链的
// 终端一环——tripN.md 成稿后 create_trip 产卡、push-travel 推站，最后经此脚本
// upload 微信小程序；此前 grep 实证零断言：parseArgs 键值对解析与 --k --other 值
// 占位漂移=参数错位静默、gitCommit rev-parse 漂移=nogit 回退失守、runTestGate
// skip 双真值 warn 漂移=假跳过、门红不抛=红门照上传、loadCi 本地 require 抛异常
// 后 npm root -g 全局回退漂移=CI 无依赖环境上传崩、preview/upload 的 Project 构造
// 参数（appid/type/projectPath/privateKeyPath/ignores）与 setting 四开关漂移=
// 上传错包/未压缩、robot 1-30 越界与 appid 空、私钥三路径校验漂移=上传前才在微信
// 工具端爆、--skip-tests "true" 字面解析漂移、mkdirSync recursive 漂移=产物目录
// 缺失即崩、尾行 main().catch stack + exit(1) 漂移=失败静默 0 退出）。十三场景：
// m1 四态解析（正常/flag/值占位/未知参抛）、m2 gitCommit 双态（正常 abc1234 带
// encoding utf8 / 异常 nogit）、m3a skip 双真值 warn 双发零 exec、m3b 门放行
// exec cwd=/FD 全串、m3c 门红抛文案、m4a 本地 require 直取零 exec 零 cr、m4b 全局
// 回退（ci 抛→npm root -g→GROOT/noop.js createRequire）、m5 preview 全链（TEST_GATE
// →mkdir output recursive→Project 五参→preview 七参含 qrcodeOutputDest→onProgress
// 对象/串双型→PREVIEW_RESULT/QR/SUCCESS 全串）、m6a 显式 version/robot/desc、
// m6b 默认 1.0.0/robot1/desc 模板、m7 校验簇六面（robot 0/31 双越界抛、appid 空
// 抛、私钥缺失抛双行文案、显式 keyPath 进 up、skip-tests true 只 warn 仍上传）、
// mc0 尾行冷跑（私钥缺失→console.error stack→exit 1）。注入形：五段提取
// （parseArgs/gitCommit/runTestGate/loadCi/main）同步 eval——main 去 async/await
// 微任务化，mc0 尾行独立冷跑；mock path 垫片（POSIX 语义合成根 /FD/ci，resolve/
// join/dirname 三 API）锁路径语义双端恒等；七参遮蔽 fs/execSync/console/process/
// __dirname/require。锚纪律：6 锚全唯一（四 def 头+main 头+main().catch 收口），
// 体内行零字面锚。
{
  let umBad = "", umS = null;
  try {
    const umSrc = fs.readFileSync(path.join(ROOT, "ci", "upload-miniprogram.js"), "utf8");
    const umAnchors = {
      "parseArgs头": "function parseArgs(",
      "gitCommit头": "function gitCommit() {",
      "runTestGate头": "function runTestGate(",
      "loadCi头": "function loadCi() {",
      "main头": "async function main() {",
      "收口 catch": "main().catch",
    };
    const umMiss = [];
    for (const [k, s] of Object.entries(umAnchors)) {
      if (umSrc.split(s).length - 1 !== 1) umMiss.push(k + "(x" + (umSrc.split(s).length - 1) + ")");
    }
    if (umMiss.length) throw new Error("锚漂移: " + umMiss.join(", "));
    const SRC = umSrc;
    const cut = (head, close) => {
      const h = SRC.indexOf(head);
      const j = SRC.indexOf(close, h);
      if (h < 0 || j < 0) throw new Error("提取锚缺失: " + head);
      return SRC.slice(h, j + close.length);
    };
    const PA = cut("function parseArgs(argv) {", "\n}");
    const GC = cut("function gitCommit() {", "\n}");
    const RT = cut("function runTestGate(skip) {", "\n}");
    const LC = cut("function loadCi() {", "\n}");
    const MH = SRC.indexOf("async function main() {");
    const MT = SRC.indexOf("main().catch", MH);
    let MAIN = SRC.slice(MH, MT).trimEnd();
    MAIN = MAIN.replace(/^async function main\(\)/, "function main()").replace(/\bawait\s+/g, "");
    
    const DIR = "/FD/ci";
    // mock path 垫片：POSIX 语义 + 合成根，Windows/CI Linux 双端恒等
    const pathM = {
      resolve: (...parts) => {
        let cur = "";
        for (const p of parts) {
          if (p === "..") cur = cur.replace(/\/[^/]*$/, "") || "/";
          else if (p.startsWith("/") || /^[A-Za-z]:\//.test(p)) cur = p;
          else cur = cur ? cur + "/" + p : p;
        }
        return cur;
      },
      join: (...parts) => parts.join("/").replace(/\/+/g, "/"),
      dirname: (p) => p.replace(/\/[^/]*$/, "") || "/",
    };
    
    // o: {argv, cfg, keyOk, exec[], ciThrow, pvProg}
    function umBuild(o) {
      const REC = { fs: [], ex: [], mkdir: [], logs: [], warns: [], errs: [], exits: [], pj: null, pv: null, up: null, cr: [] };
      const fsM = {
        readFileSync(p) { REC.fs.push(String(p)); return o.cfg; },
        existsSync(p) { return o.keyOk(String(p)); },
        statSync(p) { return { isFile: () => o.keyOk(String(p)) }; },
        mkdirSync(p, kw) { REC.mkdir.push([String(p), kw]); },
      };
      const execM = (cmd, kw) => {
        REC.ex.push([String(cmd), kw || null]);
        const m = (o.exec || []).shift();
        if (m === "throw") throw new Error("EXEC_FAIL_" + REC.ex.length);
        if (m === "npmroot") return "GROOT\n  ";
        return "abc1234\n  ";
      };
      const con = { log: (...a) => REC.logs.push(a.join(" ")), warn: (...a) => REC.warns.push(a.join(" ")), error: (...a) => REC.errs.push(a.join(" ")) };
      const proc = { argv: o.argv, exit: (c) => REC.exits.push(c) };
      const localCi = {
        Project: class { constructor(kw) { REC.pj = kw; } },
        preview: (kw) => { REC.pv = kw; if (o.pvProg) { kw.onProgressUpdate("stage1"); kw.onProgressUpdate({ a: 1 }); } return { some: "res" }; },
        upload: (kw) => { REC.up = kw; return { r: 1 }; },
      };
      const FALLBACK = { fb: 1, Project: class { constructor(kw) { REC.pj = kw; } }, upload: (kw) => { REC.up = kw; return { r: 1 }; } };
      const req = (name) => {
        if (name === "miniprogram-ci") { if (o.ciThrow) throw new Error("CI_NOT_FOUND"); return localCi; }
        if (name === "module") return { createRequire: (p) => { REC.cr.push(String(p)); return () => FALLBACK; } };
        throw new Error("unexpected require " + name);
      };
      const f = new Function("fs", "path", "execSync", "console", "process", "__dirname", "require",
        PA + "\n" + GC + "\n" + RT + "\n" + LC + "\n" + MAIN + "\nreturn { parseArgs, gitCommit, runTestGate, loadCi, main };");
      const R = f(fsM, pathM, execM, con, proc, DIR, req);
      return { REC, R, FALLBACK, localCi };
    }
    
    function umClean(kw) {
      const c = {};
      for (const k of Object.keys(kw || {})) { if (typeof kw[k] !== "function") c[k] = kw[k]; }
      return c;
    }
    const out = {};
    // m1 parseArgs 四态
    {
      const { R } = umBuild({ argv: ["n"], cfg: "{}", keyOk: () => false });
      let thr = "";
      try { R.parseArgs(["foo"]); } catch (e) { thr = String(e.message); }
      out.m1 = {
        happy: R.parseArgs(["--version", "2.0.1", "--desc", "X", "--robot", "3"]),
        flag: R.parseArgs(["--preview"]),
        dashval: R.parseArgs(["--k", "--other"]),
        thr,
      };
    }
    // m2 gitCommit 双态
    {
      const a = umBuild({ argv: ["n"], cfg: "{}", keyOk: () => false });
      const g1 = a.R.gitCommit();
      const b = umBuild({ argv: ["n"], cfg: "{}", keyOk: () => false, exec: ["throw"] });
      out.m2 = { g1, ex: a.REC.ex[0], g2: b.R.gitCommit() };
    }
    // m3a runTestGate 双真值跳过
    {
      const a = umBuild({ argv: ["n"], cfg: "{}", keyOk: () => false });
      a.R.runTestGate(true); a.R.runTestGate("true");
      out.m3a = { warns: a.REC.warns, exN: a.REC.ex.length, logsN: a.REC.logs.length };
    }
    // m3b 正常放行
    {
      const a = umBuild({ argv: ["n"], cfg: "{}", keyOk: () => false });
      a.R.runTestGate(false);
      out.m3b = { logs: a.REC.logs, ex: a.REC.ex };
    }
    // m3c 门红抛
    {
      const a = umBuild({ argv: ["n"], cfg: "{}", keyOk: () => false, exec: ["throw"] });
      let thr = "";
      try { a.R.runTestGate(false); } catch (e) { thr = String(e.message); }
      out.m3c = { thr };
    }
    // m4a 本地 require 直取
    {
      const a = umBuild({ argv: ["n"], cfg: "{}", keyOk: () => false });
      const got = a.R.loadCi();
      out.m4a = { isLocal: got === a.localCi, exN: a.REC.ex.length, crN: a.REC.cr.length, gotKeys: Object.keys(got) };
    }
    // m4b 全局回退
    {
      const a = umBuild({ argv: ["n"], cfg: "{}", keyOk: () => false, ciThrow: true, exec: ["npmroot"] });
      const got = a.R.loadCi();
      out.m4b = { isFb: got === a.FALLBACK, cr: a.REC.cr, ex: a.REC.ex };
    }
    // m5 preview 全链
    {
      const a = umBuild({ argv: ["node", "upm", "--preview"], cfg: '{"appid":"wxTEST"}', keyOk: () => true, pvProg: true });
      a.R.main();
      out.m5 = { logs: a.REC.logs, mkdir: a.REC.mkdir, pj: a.REC.pj, pv: umClean(a.REC.pv), fs: a.REC.fs };
    }
    // m6a upload 显式参数
    {
      const a = umBuild({ argv: ["node", "upm", "--version", "9.9.9", "--robot", "7", "--desc", "D"], cfg: '{"appid":"wxTEST"}', keyOk: () => true });
      a.R.main();
      out.m6a = { logs: a.REC.logs, up: umClean(a.REC.up), pj: a.REC.pj };
    }
    // m6b upload 默认值
    {
      const a = umBuild({ argv: ["node", "upm"], cfg: '{"appid":"wxTEST"}', keyOk: () => true });
      a.R.main();
      out.m6b = { logs: a.REC.logs, up: umClean(a.REC.up) };
    }
    // m7 校验簇六面
    {
      const mk = (o2) => umBuild(o2);
      let t1 = "", t2 = "", t3 = "", t4 = "", e7 = null;
      try { mk({ argv: ["node", "upm", "--robot", "0"], cfg: '{"appid":"wxTEST"}', keyOk: () => true }).R.main(); } catch (ex) { t1 = String(ex.message); }
      try { mk({ argv: ["node", "upm", "--robot", "31"], cfg: '{"appid":"wxTEST"}', keyOk: () => true }).R.main(); } catch (ex) { t2 = String(ex.message); }
      try { mk({ argv: ["node", "upm"], cfg: '{"appid":""}', keyOk: () => true }).R.main(); } catch (ex) { t3 = String(ex.message); }
      try { mk({ argv: ["node", "upm"], cfg: '{"appid":"wxTEST"}', keyOk: () => false }).R.main(); } catch (ex) { t4 = String(ex.message); }
      const a5 = mk({ argv: ["node", "upm", "--private-key-path", "C:/abs/key.key"], cfg: '{"appid":"wxTEST"}', keyOk: (p) => p === "C:/abs/key.key" });
      a5.R.main();
      const a6 = mk({ argv: ["node", "upm", "--skip-tests", "true"], cfg: '{"appid":"wxTEST"}', keyOk: () => true });
      a6.R.main();
      e7 = { t1, t2, t3, t4, keyPath: a5.REC.up.privateKeyPath, warns: a6.REC.warns, exN: a6.REC.ex.length, upStarted: a6.REC.logs[0] };
      out.m7 = e7;
    }
    // mc0 尾行冷跑（私钥缺失 → catch → exit 1）
    {
      const REC = { fs: [], ex: [], mkdir: [], logs: [], warns: [], errs: [], exits: [], pj: null, pv: null, up: null, cr: [] };
      const fsM = { readFileSync(p) { REC.fs.push(String(p)); return '{"appid":"wxT0"}'; }, existsSync: () => false, statSync: () => ({ isFile: () => false }), mkdirSync() {} };
      const con = { log: (...a) => REC.logs.push(a.join(" ")), warn: () => {}, error: (...a) => REC.errs.push(a.join(" ")) };
      const proc = { argv: ["node", "upm"], exit: (c) => REC.exits.push(c) };
      const req = () => { throw new Error("unexpected require"); };
      const TAIL = "try { main(); } catch (error) { console.error(error && error.stack ? error.stack : String(error)); process.exit(1); }";
      const f = new Function("fs", "path", "execSync", "console", "process", "__dirname", "require", PA + "\n" + GC + "\n" + RT + "\n" + LC + "\n" + MAIN + "\n" + TAIL);
      f(fsM, pathM, () => "abc1234\n", con, proc, DIR, req);
      out.mc0 = { errsN: REC.errs.length, errHas: REC.errs[0] && REC.errs[0].includes("上传私钥不存在: /FD/ci/profiles/private.wxT0.key"), exits: REC.exits };
      out.tailText = { head: SRC.slice(MT, MT + 30), hasExit: SRC.slice(MT).includes("process.exit(1)") };
    }
    umS = out;
  } catch (e) {
    umBad = e.message;
  }
  const umWm1 = "{\"happy\":{\"version\":\"2.0.1\",\"desc\":\"X\",\"robot\":\"3\"},\"flag\":{\"preview\":true},\"dashval\":{\"k\":\"\",\"other\":true},\"thr\":\"Unknown argument: foo\"}";
  const umWm2 = "{\"g1\":\"abc1234\",\"ex\":[\"git rev-parse --short HEAD\",{\"encoding\":\"utf8\"}],\"g2\":\"nogit\"}";
  const umWm3a = "{\"warns\":[\"!! SKIP-TESTS：本次上传跳过回归门（风险自负）\",\"!! SKIP-TESTS：本次上传跳过回归门（风险自负）\"],\"exN\":0,\"logsN\":0}";
  const umWm3b = "{\"logs\":[\"TEST_GATE running ci/test-map.mjs ...\"],\"ex\":[[\"node ci/test-map.mjs\",{\"stdio\":\"inherit\",\"cwd\":\"/FD\"}]]}";
  const umWm3c = "{\"thr\":\"TEST_GATE FAILED：test-map 未全绿，拒绝上传/预览（确需绕过用 --skip-tests）\"}";
  const umWm4a = "{\"isLocal\":true,\"exN\":0,\"crN\":0,\"gotKeys\":[\"Project\",\"preview\",\"upload\"]}";
  const umWm4b = "{\"isFb\":true,\"cr\":[\"GROOT/noop.js\"],\"ex\":[[\"npm root -g\",{\"encoding\":\"utf8\"}]]}";
  const umWm5 = "{\"logs\":[\"TEST_GATE running ci/test-map.mjs ...\",\"PREVIEW_START appid=wxTEST commit=abc1234\",\"stage1\",\"{\\\"a\\\":1}\",\"PREVIEW_RESULT {\\\"some\\\":\\\"res\\\"}\",\"PREVIEW_QR /FD/ci/output/preview-qr.png\",\"PREVIEW_SUCCESS\"],\"mkdir\":[[\"/FD/ci/output\",{\"recursive\":true}]],\"pj\":{\"appid\":\"wxTEST\",\"type\":\"miniProgram\",\"projectPath\":\"/FD/miniprogram\",\"privateKeyPath\":\"/FD/ci/profiles/private.wxTEST.key\",\"ignores\":[\"node_modules/**/*\"]},\"pv\":{\"project\":{},\"desc\":\"travel-articles preview abc1234\",\"setting\":{\"es6\":true,\"es7\":true,\"minify\":true,\"autoPrefixWXSS\":true},\"qrcodeFormat\":\"image\",\"qrcodeOutputDest\":\"/FD/ci/output/preview-qr.png\"},\"fs\":[\"/FD/miniprogram/project.config.json\"]}";
  const umWm6a = "{\"logs\":[\"TEST_GATE running ci/test-map.mjs ...\",\"UPLOAD_START appid=wxTEST version=9.9.9 robot=7 commit=abc1234\",\"UPLOAD_RESULT {\\\"r\\\":1}\",\"UPLOAD_SUCCESS\"],\"up\":{\"project\":{},\"version\":\"9.9.9\",\"desc\":\"D\",\"robot\":7,\"setting\":{\"es6\":true,\"es7\":true,\"minify\":true,\"autoPrefixWXSS\":true}},\"pj\":{\"appid\":\"wxTEST\",\"type\":\"miniProgram\",\"projectPath\":\"/FD/miniprogram\",\"privateKeyPath\":\"/FD/ci/profiles/private.wxTEST.key\",\"ignores\":[\"node_modules/**/*\"]}}";
  const umWm6b = "{\"logs\":[\"TEST_GATE running ci/test-map.mjs ...\",\"UPLOAD_START appid=wxTEST version=1.0.0 robot=1 commit=abc1234\",\"UPLOAD_RESULT {\\\"r\\\":1}\",\"UPLOAD_SUCCESS\"],\"up\":{\"project\":{},\"version\":\"1.0.0\",\"desc\":\"travel-articles v1.0.0 abc1234\",\"robot\":1,\"setting\":{\"es6\":true,\"es7\":true,\"minify\":true,\"autoPrefixWXSS\":true}}}";
  const umWm7 = "{\"t1\":\"robot must be 1-30\",\"t2\":\"robot must be 1-30\",\"t3\":\"appid missing in miniprogram/project.config.json\",\"t4\":\"上传私钥不存在: /FD/ci/profiles/private.wxTEST.key\\n从 mp.weixin.qq.com（开发管理-开发设置-小程序代码上传）下载后放到该位置\",\"warns\":[\"!! SKIP-TESTS：本次上传跳过回归门（风险自负）\"],\"exN\":2,\"upStarted\":\"UPLOAD_START appid=wxTEST version=1.0.0 robot=1 commit=abc1234\"}";
  const umWmc0 = "{\"errsN\":1,\"errHas\":true,\"exits\":[1]}";
  const umWtailText = "{\"head\":\"main().catch((error) => {\\n  co\",\"hasExit\":true}";
  ok("S3 js upload m1 parseArgs四态", umBad === "" && umS !== null && JSON.stringify(umS.m1) === umWm1, umBad || "m1=" + (umS ? JSON.stringify(umS.m1) : "null"));
  ok("S3 js upload m2 gitCommit双态", umBad === "" && umS !== null && JSON.stringify(umS.m2) === umWm2, umBad || "m2=" + (umS ? JSON.stringify(umS.m2) : "null"));
  ok("S3 js upload m3a skip双真值", umBad === "" && umS !== null && JSON.stringify(umS.m3a) === umWm3a, umBad || "m3a=" + (umS ? JSON.stringify(umS.m3a) : "null"));
  ok("S3 js upload m3b 门放行", umBad === "" && umS !== null && JSON.stringify(umS.m3b) === umWm3b, umBad || "m3b=" + (umS ? JSON.stringify(umS.m3b) : "null"));
  ok("S3 js upload m3c 门红抛", umBad === "" && umS !== null && JSON.stringify(umS.m3c) === umWm3c, umBad || "m3c=" + (umS ? JSON.stringify(umS.m3c) : "null"));
  ok("S3 js upload m4a local直取", umBad === "" && umS !== null && JSON.stringify(umS.m4a) === umWm4a, umBad || "m4a=" + (umS ? JSON.stringify(umS.m4a) : "null"));
  ok("S3 js upload m4b 全局回退", umBad === "" && umS !== null && JSON.stringify(umS.m4b) === umWm4b, umBad || "m4b=" + (umS ? JSON.stringify(umS.m4b) : "null"));
  ok("S3 js upload m5 preview全链", umBad === "" && umS !== null && JSON.stringify(umS.m5) === umWm5, umBad || "m5=" + (umS ? JSON.stringify(umS.m5) : "null"));
  ok("S3 js upload m6a upload显式", umBad === "" && umS !== null && JSON.stringify(umS.m6a) === umWm6a, umBad || "m6a=" + (umS ? JSON.stringify(umS.m6a) : "null"));
  ok("S3 js upload m6b upload默认", umBad === "" && umS !== null && JSON.stringify(umS.m6b) === umWm6b, umBad || "m6b=" + (umS ? JSON.stringify(umS.m6b) : "null"));
  ok("S3 js upload m7 校验簇六面", umBad === "" && umS !== null && JSON.stringify(umS.m7) === umWm7, umBad || "m7=" + (umS ? JSON.stringify(umS.m7) : "null"));
  ok("S3 js upload mc0 尾行冷跑", umBad === "" && umS !== null && JSON.stringify(umS.mc0) === umWmc0, umBad || "mc0=" + (umS ? JSON.stringify(umS.mc0) : "null"));
  ok("S3 js upload tail 收口文案", umBad === "" && umS !== null && JSON.stringify(umS.tailText) === umWtailText, umBad || "tailText=" + (umS ? JSON.stringify(umS.tailText) : "null"));
}

// ---- r180 gate self ok-name pairing（门禁自完整性：ok 行名两现必为「正断言+catch 守卫」配对）----
// 家法实证（源级 uniq -d 恰五对，行号 317/319、3683/3832、3716/3829、3754/3826、3821/3823
// 逐对回读）：每对都是 try 内正断言 ok(NAME, cond, msg) 与 catch 分支 ok(NAME, false,
// String(e)) 的互斥配对——setup 抛异常时断言转红而非静默缺席（缺席=门禁静默缩水的洞），
// 同名因为两支运行时至多执行一支、红行按名过滤仍唯一归属。机械锁死：单现放行；两现必须
// 恰一现守卫形态；三现及以上判红（复制粘贴漏改名的探针红行双归属二义性在落盘前暴露，
// 而不是等下一次探针按名过滤抓到两行）。登记面=行首语句 ok( 调用、双/单引号字面名
// （246+2 处全量登记；模板字面量名零实存，注释行含 ok(" 零实存，行内实参形态差值 0——
// 三边界 grep 实证）。残余豁口：两现且恰一现守卫字面时无法区分真 catch 守卫与误贴的
// 守卫形态行（无块结构感知）——误贴形态红行仍按名唯一归属，实害为零，判可接受。
// 本块自身即配对家法（readFileSync 失败走 catch 守卫同款，两现自登记过自身规则）。
try {
  const selfSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  const nameCount = {};
  const guardCount = {};
  for (const line of selfSrc.split("\n")) {
    const m = line.match(/^ *ok\((["'])([^"']*)\1/);
    if (!m) continue;
    nameCount[m[2]] = (nameCount[m[2]] || 0) + 1;
    const t = line.trim();
    if (t === `ok("${m[2]}", false, String(e));` || t === `ok('${m[2]}', false, String(e));`) {
      guardCount[m[2]] = (guardCount[m[2]] || 0) + 1;
    }
  }
  const pairBad = [];
  for (const [n, c] of Object.entries(nameCount)) {
    const g = guardCount[n] || 0;
    if (c > 2) pairBad.push("[" + n + "] 三现及以上 got " + c);
    else if (c === 2 && g !== 1) pairBad.push("[" + n + "] 两现无守卫配对 got 正" + (c - g) + "/守卫" + g);
  }
  ok("S5 gate ok-name pairing", pairBad.length === 0, pairBad.join("; "));
} catch (e) {
  ok("S5 gate ok-name pairing", false, String(e));
}

// ---- r189 S5 gate fail-signal self-lock（门禁失败信号自锁：exit 码线路存在性）----
// 消费端链两端已核——CI rebuild-site.yml `node ci/test-map.mjs` 与 CLI
// upload-miniprogram.js runTestGate（execSync try/catch→throw）消费的都是 exit 码；
// exit 码线路被拆=红门静默 0 退出、两端消费面全数假绿。r150 十三场景只锁 upload 脚本
// 自身尾行 exit(1)（另一文件另一面）；r188 崩溃网的显式 exit(1)（其注释明文本轴最危险
// 面）只被探针一次性验证，未来重构漂移零持久覆盖——真增量=门禁自身失败信号线路。
// 机制=自读源码行锚存在性（mirror S5 pairing 自读同源），不选递归跑门禁：崩溃态 exit 1
// 已由 r188 探针 A/B PIPESTATUS 实测，递归复跑（含 r76 build 复跑）过重且引自递归风险；
// 本锁只咬「信号线路被拆」，不咬「信号语义错」（exit 码被误消费属消费端 fixture 域）。
// 行锚防自噬（r162 Why-2 教训同源）：断言行内字面量不入锚——四条 regex 全 ^ 行首结构
// 锚，自身源行以 const/if/else if 开头永不自匹配；②用注册行后 10 行窗近似「网内」，
// 既躲 7085 TAIL fixture 字面量含 process.exit(1) 的全源 includes 陷阱（handler 重构后
// 仍被 fixture 串喂绿），又容忍网体注释/行数小幅增长。四入口：①网注册行 ②网内显式
// process.exit(1);（注册监听后 Node 不再默认崩溃退出，缺=崩溃态 exit 0 假绿——r188
// 探针 A 实锤面）③summary process.exitCode = 1;（常规失败路径信号）④CRASH 红行标签
// 行锚（「  - 名 | 详情」格式契约，探针过滤器 r144 族依赖）。
try {
  const selfSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  const lines = selfSrc.split("\n");
  const bad = [];
  const regIdx = lines.findIndex((l) => /^ *process\.on\("uncaughtException"/.test(l));
  if (regIdx < 0) {
    bad.push("崩溃网注册行 process.on(uncaughtException) 缺——未知 throw 零兜底");
  } else if (!lines.slice(regIdx + 1, regIdx + 11).some((l) => /^ *process\.exit\(1\);/.test(l))) {
    bad.push("崩溃网内无显式 process.exit(1);——注册监听后 Node 不再默认崩溃退出，缺=崩溃态 exit 0 假绿（r188 最危险面）");
  }
  if (!lines.some((l) => /^ *process\.exitCode = 1;/.test(l))) {
    bad.push("summary 失败路径 process.exitCode = 1; 缺——红门静默 0 退出");
  }
  if (!lines.some((l) => /^ *fails\.push\("gate: CRASH uncaughtException \| "/.test(l))) {
    bad.push("CRASH 红行标签漂移——「  - 名 | 详情」格式契约破坏（探针过滤器 r144 族）");
  }
  ok("S5 gate fail-signal self-lock", bad.length === 0, bad.join("; "));
} catch (e) {
  ok("S5 gate fail-signal self-lock", false, String(e));
}

// ---- r194 S5 gate ok-counter self-test（门禁计数器注册行为自测：ok() 败注册行行为级自锁）----
// 供给端链两端已核——供给=ok() else 分支败注册（fail++ 计数 + fails.push 红行登记，
// 34-44 行），消费=summary 的 fails.length 门（exitCode=1，r189③ 锁出口行）与探针过滤
// 器红行格式「  - 名 | 详情」（r144 族）。ok() 是全部断言红信号的最上游单点：r189 四入口
// 只锁崩溃网与 summary 出口行、r180 只锁 ok 调用行配对，ok() 函数体自身零覆盖——
// fail++ 删=fail 计数恒 0（fails.length 门靠 fails 数组仍开、exit 1 在但计数面失真），
// fails.push 模板漂移=「名 | 详情」格式契约破坏（r144 族过滤器读数失配）、整行删=
// fails.length 恒 0→exitCode 永不置位全链假绿。机制=r150 um 块五段提取 eval 同族（r189
// 已否的递归复跑不沾边——段提取零复跑零自递归），对门禁自身计数器做行为级对账：ok
// 真值×2+败值×1，watch {p:2,f:1,fs:["t3 | d3"]} 精确对账——fail++/fails.push/pass++ 删、
// 条件反转四形态全咬；等价改写（++fail/括号包裹/模板重排）天然容忍（EQ 纪律：行为级
// 防字面锚脆断，r110-D 括号假红同源教训）。锚纪律（r189 防自噬同款）：头锚/体特征锚
// 全用行首结构锚 ^$+m 计数——真实声明在列 0，本块注释与锚面字符串的自引全部缩进不
// 命中（首版 split 字面锚被自噬打穿 ×4 实红：本块两处自引+历史块引用，净态首跑自家
// 锚漂移护栏先咬——护栏自身有效性顺带实证）；尾锚=ok 头后首个行首 }（体内 } 全缩进
// 不撞），体内行零字面锚。认知余面：fails.push 整行删=红通道自身被拆，
// 本锁内部照红但红行印不出（exit 0+pass 掉一）——信号不能穿过自身断掉的通道，外部
// 唯一残留读数是 pass 计数掉一，记注释不设外显承诺（r189②「最危险面」的通道悖论实底）。
try {
  const cntSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  for (const [k, re] of [["pass头", /^let pass = 0;$/], ["ok头", /^function ok\(name, cond, detail\) \{$/]]) {
    const n = (cntSrc.match(new RegExp(re.source, "gm")) || []).length;
    if (n !== 1) throw new Error("锚漂移: " + k + "(x" + n + ")");
  }
  const okHead = cntSrc.indexOf("function ok(name, cond, detail) {");
  const okClose = cntSrc.indexOf("\n}", okHead);
  if (okClose < 0) throw new Error("ok 体收口缺失");
  const CNT = cntSrc.slice(cntSrc.indexOf("let pass = 0;"), okClose + 2);
  const cntF = new Function(CNT + "\nreturn { ok, snap: () => ({ p: pass, f: fail, fs: fails.slice() }) };");
  const cntR = cntF();
  cntR.ok("t1", true); cntR.ok("t2", true); cntR.ok("t3", false, "d3");
  const cntS = cntR.snap();
  ok("S5 gate ok-counter self-test", cntS.p === 2 && cntS.f === 1 && cntS.fs.length === 1 && cntS.fs[0] === "t3 | d3", "snap=" + JSON.stringify(cntS));
} catch (e) {
  ok("S5 gate ok-counter self-test", false, String(e));
}

// ---- r195 S5 gate summary print-face（双通道打印行存在性锁：r194⑤ 认知余面的供给端落点）----
// r189 四入口锁了网注册行/网内 exit(1)/summary exitCode/CRASH 标签、r194 锁了 ok() 败注册
// 行为，但两条红通道的打印行本体零覆盖：summary 侧（计数行/FAIL: 头/红行打印循环）与崩
// 溃网侧同模板三行。真增量=打印通道：fails.push 漂移红行「登记了」但「印不出」——exit 1
// 在（r189③ 锁 fails.length 门）而红行全无，r144 族探针过滤器（「  - 名 | 详情」）零命中
// =读数侧假绿的供给端镜像；计数行是 r144 族 harness 交叉核对读数+人读载体（r194④A 实证
// fail++ 删时计数行与 fails.length 分叉——锁 ${fail} 计数器面非数组面，改读数组=毁检伤面）。
// 机制=分区提取（r194 自读同族）：summary 区从「// ---- summary ----」头锚到 EOF，崩溃网
// 区从 process.on("uncaughtException" 注册行到「// ---- S0 module load ----」段锚——双通
// 道同字面（FAIL: 头/打印循环两处全等），纯 boolean 会单侧漂移假绿，分区各测各的。防自噬
// （r194 同款）：本块断言行缩进于 try 内，^行首结构锚不命中自引，regex 内转义符与真实行
// 字面错位天然不撞。容忍面记注释：${fail}→${fails.length} 是非等价改写（毁计数器检伤面）
// 必咬；模板→拼接等纯输出等价改写会误咬——输出契约字面即 harness 读数契约，改格式必先
// 改 harness（loud 面可接受）。探针 A 预测通道悖论形态：删红行循环→本锁红行登记但印不出，
// 观测=exit 1+计数行 1 fail+红行 0 条（r194⑤ 注释的实底）。
try {
  const prSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  const sumIdx = prSrc.indexOf("// ---- summary ----");
  const netHead = prSrc.indexOf('process.on("uncaughtException"');
  const s0Idx = prSrc.indexOf("// ---- S0 module load ----");
  if (sumIdx < 0) throw new Error("summary 头锚缺失");
  if (netHead < 0 || s0Idx < 0 || netHead > s0Idx) throw new Error("net 锚缺失");
  const sumSrc = prSrc.slice(sumIdx);
  const netSrc = prSrc.slice(netHead, s0Idx);
  ok("S5 gate summary count-line",
     /^console\.log\(`gate: \$\{pass\} pass \/ \$\{fail\} fail`\);$/m.test(sumSrc),
     "计数行模板漂移（r144 族交叉核对读数载体）");
  ok("S5 gate summary fail-header",
     /^  console\.log\("FAIL:"\);$/m.test(sumSrc),
     "FAIL: 段头漂移");
  ok("S5 gate summary red-line print",
     /^  for \(const f of fails\) console\.log\("  - " \+ f\);$/m.test(sumSrc),
     "红行打印循环漂移（红通道本体）");
  const netBad = [];
  if (!/^  console\.log\(`gate: \$\{pass\} pass \/ \$\{fail\} fail`\);$/m.test(netSrc)) netBad.push("网计数行");
  if (!/^  console\.log\("FAIL:"\);$/m.test(netSrc)) netBad.push("网FAIL:头");
  if (!/^  for \(const f of fails\) console\.log\("  - " \+ f\);$/m.test(netSrc)) netBad.push("网红行循环");
  ok("S5 gate crash-net print-face", netBad.length === 0, netBad.join("; ") + " 漂移");
} catch (e) {
  ok("S5 gate summary print-face", false, String(e));
}

// ---- r196 S5 gate summary fail-gate（门条件行存在性锁：r189③ 的上游缺口）----
// r189③ 锁 process.exitCode = 1; 行存在性（缩进容忍 regex），r195 锁三打印行——但两块
// 的六行全在 if (fails.length) 门内，门条件行本身零覆盖：门条件漂移（if (false)/if (0)
// 恒假形态）=赋值与打印全在而不执行——红注册照常（fails 照 push）、计数行印「N pass /
// M fail」（门外，人读可见）、FAIL: 段与 exitCode 全不出=exit 0 全链假绿，CI job 绿照
// 常回推坏产物。判空 grep：if (fails.length) 全门禁唯一（summary 区，净态 7380 行），
// r189③ regex（exitCode 行）与 r195 三 regex（打印行）对条件行漂移天然免疫。机制=$+m
// 行首结构锚计数恰 1（r194 同款：计数≠1 即红，复制行=歧义面同咬）；if (fails.length
// >= 0) 恒真形态同咬（净态 exit 1 全绿假红反向形态）。防自噬（r194 同款）：本块断言行
// 缩进于 try 内，^行首列 0 锚不命中自引。等价改写容忍面记注释：if (fails.length !== 0)
// / if (fails.length > 0) 输出语义等价会误咬——条件行字面即门契约，FAIL: 段出现语义是
// r144 族 harness 读数依赖，改写必先改 harness（loud 面可接受）。探针 A 预测二次通道悖
// 论形态（r194⑤ 之外的第三种）：恒假门→本锁红登记但打印循环在门内不执行，观测=exit 0
// +计数行 1 fail+红行 0 条——全链假绿形态实底；探针 B 恒真门→红行印得出，观测=exit 1
// +计数行 1 fail+红行 1 条。A/B 两轴正交：假门毁信号（exit 0 假绿）/真门毁净态（exit 1
// 假红）。
try {
  const fgSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  const fgHits = fgSrc.match(/^if \(fails\.length\) \{$/gm) || [];
  ok("S5 gate summary fail-gate", fgHits.length === 1,
     "门条件行漂移（恰1处，实得 " + fgHits.length + "）");
} catch (e) {
  ok("S5 gate summary fail-gate", false, String(e));
}

// ---- r197 S5 gate crash-net counter（网内 fail++ 计数器行锁：r194 行为锁的网侧缺口）----
// r194 行为级锁只覆盖 ok() 体内 fail++（eval 段=pass 声明…ok 体收口，4 空格缩进），崩溃网
// 回调内的 fail++ 行（2 空格缩进，网回调体内单层）零覆盖：删行→漏网 throw 时 CRASH 红行
// 照常登记（r189④ 锁 push 前缀）但计数器不增→网计数行印「N pass / 0 fail」+FAIL: 段印
// 红行+exit 1——观测三读数失配：exit 1 与红行可见真，计数 0 fail 假——r144 族 harness
// 交叉核对读数（计数 fail 数 vs 红行数）载体被毁，r195 注释「计数行是 harness 交叉核对读
// 数+人读载体」的网侧供给端镜像。判空：netSrc 分区（r195 同款锚）内 ^  fail\+\+; 恰 1，
// ok 体内 fail++ 4 空格缩进天然不撞；r189 四入口锁注册行/exit(1)/exitCode/CRASH 标签、
// r195 锁网打印三行——计数器行是网侧唯一漏面。机制=$+m 分区计数恰 1（r196 同款）。防自
// 噬：断言行缩进 try 内，^  fail 列 2 锚不命中自引（自引行以 if (/^  开头非 fail++ 开头）。
// 容忍面记注释：fail = fail + 1 输出语义等价会误咬——计数器行字面即网侧计数契约，改写
// 会连带毁计数行模板 ${fail} 的供给端（r195 锁模板面），漂移必先核 r195 计数行读数链。
// 探针 A 预测：删行→本锁 1 红+exit 1，净态其余断言全绿单入口（fail++ 只在崩溃态执行，
// 删行对绿路径零影响）；探针 B fail++ → --fail 反向破坏形态同锁同入口。
try {
  const cnSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  const cnNet = cnSrc.slice(cnSrc.indexOf('process.on("uncaughtException"'),
                             cnSrc.indexOf("// ---- S0 module load ----"));
  if (cnNet.length === 0 || cnNet.indexOf("uncaughtException") < 0) throw new Error("net 锚缺失");
  const cnHits = cnNet.match(/^  fail\+\+;$/gm) || [];
  ok("S5 gate crash-net counter", cnHits.length === 1,
     "网内 fail++ 计数器行漂移（恰1处，实得 " + cnHits.length + "）");
} catch (e) {
  ok("S5 gate crash-net counter", false, String(e));
}

// ---- r198 S5 gate crash-net exit-unconditional（网内 exit(1) 无条件位锁：r189② 缩进容忍 regex 的位面缺口）----
// r189② 用 ^ * 缩进容忍 regex（注册行后 10 行窗 some），exit(1) 包进条件分支（if (x) {
// process.exit(1); }——行缩进 4 空格，^ * 照命中）或挪进 try/catch 分支=行在而崩态条件
// 不满足不执行——网照印红但 exit 0=全链假绿（r196 探针 A 恒假门形态的网侧镜像，CI job
// 绿照常回推坏产物）。r189② 只锁行存在性+网内近似窗，无条件位本身零覆盖。判空：netSrc
// 分区内 ^  process\.exit\(1\);（列 2）恰 1——61 行唯一；7189 TAIL fixture 字面量内嵌
// process.exit(1) 行首是 const 非列 2 天然不撞（r189② 注释点名的陷阱同款规避）。机制=
// 列 2 精确锚把「回调顶层无条件位」编码进缩进：包分支后缩进 4 空格不命中→咬（r196 同款
// $+m 计数恰 1）。防自噬：断言行缩进 try 内以 if 开头，列 2 锚不命中自引。容忍面记注释：
// exit(0)/process.exitCode = 1 替换形态 r189② regex 已咬（\(1\) 字面），本锁不重复；换
// 行/缩进重排（同层等位）纯格式改写会误咬——位面字面即网退出契约，重排必先核 r189② 窗
// 读数链（loud 面可接受）。探针 A 预测：包 if (false) 分支→本锁 1 红+净态 exit 0（行缩
// 进 4 空格脱锚，r189② 照绿实锤免疫面）；探针 B process.exit(1) → process.exitCode = 1
// 不退出形态→两锁齐咬（本锁+r189②）双红面=信号线路被拆+退出语义换的复合破坏。
try {
  const exSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  const exNet = exSrc.slice(exSrc.indexOf('process.on("uncaughtException"'),
                             exSrc.indexOf("// ---- S0 module load ----"));
  if (exNet.length === 0 || exNet.indexOf("uncaughtException") < 0) throw new Error("net 锚缺失");
  const exHits = exNet.match(/^  process\.exit\(1\);$/gm) || [];
  ok("S5 gate crash-net exit-unconditional", exHits.length === 1,
     "网内 exit(1) 无条件位漂移（恰1处列2，实得 " + exHits.length + "）");
} catch (e) {
  ok("S5 gate crash-net exit-unconditional", false, String(e));
}

// ---- r199 S5 gate coverage watchdog（自锁块名清单存在性+源码静态 ok 行总数下界：块级删除面的看门狗）----
// r189-r198 各块锁被测对象（网行/门条件/打印/计数器），单行删除被各块自家锚咬，但整块
// 删除（如删整个 r196 块）时该块断言消失、基线掉一、门禁照绿——防护面静默缩水无人咬
// （r180 注释「缺席=门禁静默缩水的洞」只锁单块内双行互斥配对；r193 对序只锁 yml 侧；
// 各块自读锚只测被测对象自身）。判空：grep 全门禁无块名清单/总数看门狗断言（watchdog/
// 看门狗/缩水零命中自锁面）。机制两面：①清单按名不按数——删块+加块净持平也咬（r180
// 计数面会被持平形态绕过）；②源码静态 ^ *ok\( 行总数下界兜底非 gate 族整块删除（r152
// sitemap 块等删时清单锁护不到；静态 356 vs 运行时基线 368 的差额=循环内 per-page 重复
// 调用，锚源码静态面不锚运行时基线——落块后 356+4=360，以后每轮落块按实新增 ok 行数
// +N 例行）。防自噬：清单存裸名（无 ok(" 前缀），includes 匹配源码调用行不匹配数组字面；
// 本块 ok 名 watchdog-names/total 不在清单；总数锚只匹配行首裸调用——字符串数组内嵌行
// 以引号开头不命中（grep 实锤零命中）、注释行 // 开头不命中、探针红行详情无 ok( 字面。
// 双 ok 双名各两现恰一守卫（r180 家法同款单 try 包双断言，catch 双守卫同名转红）。
// 容忍面记注释：ok 名改字（重命名断言）必咬——块名即防护面登记簿，改名必先同步本清单
// （loud 面可接受）。探针 A 预测：删 r196 整块→①红（清单缺 summary fail-gate）+②红
// （360-2=358<360）双红同根=块级删除面双面实底；探针 B 预测：删块+加两行无用 ok 持平
// →①红单入口+②绿——清单按名与总数轴正交实底（②对持平形态盲区是已知余面，①兜住）。
try {
  const wdSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  const wdNames = ["S1 gate workspace unchanged",
    "S5 gate ok-name pairing", "S5 gate fail-signal self-lock", "S5 gate ok-counter self-test",
    "S5 gate summary count-line", "S5 gate summary fail-header", "S5 gate summary red-line print",
    "S5 gate crash-net print-face", "S5 gate summary print-face",
    "S5 gate summary fail-gate", "S5 gate crash-net counter", "S5 gate crash-net exit-unconditional",
    "S5 gate roster-miss", "S5 gate roster-drift",
    "S5 gate roster-literal-true", "S5 gate runtime-floor", "S5 gate push-landing parity", "S5 gate exit-signal reroute", "S5 gate ci-exit-conduit"];
  const wdMiss = wdNames.filter((n) => !wdSrc.includes('ok("' + n + '"'));
  ok("S5 gate coverage watchdog-names", wdMiss.length === 0,
     wdMiss.length ? "自锁块名缺失: " + wdMiss.join(",") : "");
  const wdTotal = (wdSrc.match(/^ *ok\(/gm) || []).length;
  ok("S5 gate coverage watchdog-total", wdTotal >= 431,
     "ok 调用行总数缩水（下界 431，实得 " + wdTotal + "）");
} catch (e) {
  ok("S5 gate coverage watchdog-names", false, String(e));
  ok("S5 gate coverage watchdog-total", false, String(e));
}

// ---- r200 S5 gate watchdog roster-complete（清单收编完备性：gate 族 ok 名↔清单双向集合对账）----
// r199 面①只单向锁「清单名必须存在于源码」（wdMiss includes 面），新增 gate 块忘把 ok 名
// 收编进 wdNames 清单时面①照绿（清单不认识新名）——删该新块时仅面②行数兜底，单入口
// 归属弱。判空：grep 全门禁无清单收编对账（roster/收编/双向零命中自锁面）。双向两轴：
// miss=源码 gate 族 ok 名（行首 ok( 提取去重，豁免 "S5 gate coverage watchdog" 前缀=
// r199 看门狗族自身）未收编进清单→红；drift=清单名在源码提取面无→红（清单幽灵名/块
// 改名漏同步）。清单面从 r199 块 const wdNames 数组段提取（头锚 indexOf 唯一+尾锚 ];
// +空串护栏 throw→catch 红 loud）。本块断言名 roster-miss/drift 为 S5 gate 前缀被自身
// 提取面抓到——已同步收编进 wdNames（12→14），自洽面注释在案。
// 容忍面记注释：名前缀 S1/S5 gate 改字=提取面清空=drift 满红 loud——前缀即族登记约定，
// 改前缀必先改本块提取面与清单（loud 面可接受）。探针 A 预测：清单加幽灵名→drift 红+
// 面①红双红同根（清单面污染）；探针 B 预测：源码加未收编 gate 名→miss 红单入口
// （面①②全绿=清单盲区实底）。
try {
  const rcSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  const rcListHead = rcSrc.indexOf("const wdNames = [");
  const rcListEnd = rcSrc.indexOf("];", rcListHead);
  if (rcListHead < 0 || rcListEnd < 0) throw new Error("清单锚缺失");
  const rcListSeg = rcSrc.slice(rcListHead, rcListEnd);
  const rcList = (rcListSeg.match(/"(?:S1|S5) gate [^"]*"/g) || [])
    .map((s) => s.slice(1, -1));
  if (rcList.length === 0) throw new Error("清单提取空");
  const rcCalls = (rcSrc.match(/^ *ok\("(S1|S5) gate ([^"]*)"/gm) || [])
    .map((m) => m.replace(/^ *ok\("/, "").replace(/"$/, ""))
    .filter((n) => !n.startsWith("S5 gate coverage watchdog"));
  const rcMiss = [...new Set(rcCalls)].filter((n) => !rcList.includes(n));
  const rcDrift = [...new Set(rcList)].filter((n) => !rcCalls.includes(n));
  ok("S5 gate roster-miss", rcMiss.length === 0,
     rcMiss.length ? "gate 族 ok 名未收编清单: " + rcMiss.join(",") : "");
  ok("S5 gate roster-drift", rcDrift.length === 0,
     rcDrift.length ? "清单幽灵名/漂移: " + rcDrift.join(",") : "");
} catch (e) {
  ok("S5 gate roster-miss", false, String(e));
  ok("S5 gate roster-drift", false, String(e));
}

// ---- r201 S5 gate roster-literal-true（gate 族判据 true 字面禁令：r180 配对锁的判据位盲区）----
// 判空与收窄实底（本轮探针 A 首版实锤）：r180 ok-name pairing 全文回读——单现放行/
// 两现恰 1 守卫配对/三现红，判据位零感知：正断言判据换 true 字面时名仍两现、守卫仍
// 1 处（配对计数只看守卫行尾式）→r180 照绿=静默；首版三轴探针 A（删 r195 count-line
// 正断言行）实测 co-red「ok-name pairing」——删行=名单现无守卫，r180 早已咬住=轴①区间
// （1..2）对 r180 零增量撤；轴③ false 位每名恰 1——守卫复制形态=r180 三现/双守卫已咬
// （配对规则 g!==1 红）撤；真增量收窄为轴②单轴。判据位 grep '^ *ok("[^"]*", *true,'
// 全门禁零命中（正断言判据恒表达式、守卫恒 false 字面）——真值替换真空面。守卫真值化
// 形态分岔：两现块守卫 false→true 时 r180 判「两现无守卫配对」红（守卫行尾式不匹配）
// 已覆盖；单现块级守卫名（r194/r195 家法）真值化 r180 单现放行=静默+正断言真值化
// （两现块）r180 配对保持绿——轴② true 字面为此独咬。落锁：gate 族行首 ok( 判据位
// true 字面（ok\("(S1|S5) gate [^"]*",\s*true\s*[,)]）计数恰 0；\s* 跨行判据同咬，
// [^"]* 闭引号后紧跟 true 才咬——详情串内 true 不在判据位天然不撞。防自噬：断言行
// 缩进 try 内，行首锚对自引照命中提取面但判据是 false 字面→零命中绿；本块名单现+守卫
// 名单现自洽。清单收编 1 名（wdNames 15 项）。容忍面记注释：true&&x 等价式重排会误咬
// ——字面即位面契约，改写必先核本块读数链（loud 面可接受）。探针 A 实底：r195
// count-line 判据表达式→true 字面恰 1 红本块+exit 1+r180 零 co-red（两现/守卫配对
// 保持=真值化对位次零扰动实底）；探针 B 实底：r195 块级守卫名 false→true 恰 1 红
// 单入口（预测双红未兑现——r194/r195 块级守卫名无同名正断言=单现家法，r180 单现
// 放行不判配对；两现块守卫真值化才是 r180 双红形态），A/B 同轴单入口正交实底。
try {
  const ltSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  const ltTrue = (ltSrc.match(/^ *ok\("(S1|S5) gate [^"]*",\s*true\s*[,)]/gm) || []).length;
  ok("S5 gate roster-literal-true", ltTrue === 0,
     ltTrue ? "gate 族判据 true 字面（真值替换）: " + ltTrue : "");
} catch (e) {
  ok("S5 gate roster-literal-true", false, String(e));
}

// ---- r203 S5 gate push-landing parity（登记通道对账：fail 计数与红名单一致性+直推旁路）----
// 判空：r194 认知余面收编实底——fails.push/fail++ 全文各恰 2 处（ok 体 else 双行/崩溃网
// catch 双行）逐处配对→fail === fails.length 一切合法态恒成立；红通道自身被拆（ok 体
// push 行删）时 r194 沙盒对账内部照红但红行印不出（fail++ 走断通道不落地），exit 0+计数
// 行 M fail 零红行=机器信号绿（r194 注释「记注释不设外显承诺」余面，本轮收口）。落锁：
// 块尾对账 fail === fails.length，失配时 fails.push 直推旁路落地——旁路行独立于 ok 通道，
// 断通道态照通→summary fails.length 门开+exit 1+红行印出；直推不加 fail++（失配差 1 本身
// 即读数，计数行与红行条数自洽）。netSrc 实底：分区只到 S0 锚，本块在其后=旁路 push 不撞
// r189④ 网内 push 前缀锁。形制：if/else 双分支——真分支 ok 判据写表达式不写 true 字面
// （r201 禁令，恒真由分支条件保证）；防自噬：判据纯内存对账零提取面，旁路行行首
// fails.push 非 ok( 锚不撞 r199 面②/r200 清单/r180 配对。地板顺位：本块插 r201 后地板块
// 前=地板仍居全块执行末端，阈值 373→374（+本块 1），地板自此咬本块停执行（r202 探针 B 型
// 自宿主残差对本块闭合；地板自身停执行残差不变）。容忍面记注释：新增红通道（fails.push
// 新点）必配对 fail++，否则净态对账误红（loud 面可接受——配对即红通道登记约定）；旁路行
// 单删=失配态退回通道悖论（net 态静默记档，整块删除由 r199 面②+r200 清单咬）。探针 A
// 预测：ok 体 push 行删→恰 1 红本块旁路行「登记通道失配直推：fail 1 ≠ 红名单 0」+exit 1
// +r194 内部红不落地不印（通道悖论复现+收口同轮实证）；探针 B 预测：if(0) 包裹本块正
// 断言→恰 1 红地板「下界 374，实得 373」+exit 1（停执行面地板咬，不再静默）。
try {
  if (fail === fails.length) {
    ok("S5 gate push-landing parity", fail === fails.length,
       "登记通道失配（ok() 红通道被拆，信号应经直推旁路落地）");
  } else {
    fails.push("S5 gate push-landing parity | 登记通道失配直推：fail " + fail + " ≠ 红名单 " + fails.length + "（红通道被拆，信号经旁路落地）");
  }
} catch (e) {
  ok("S5 gate push-landing parity", false, String(e));
}

// ---- r204 S5 gate exit-signal reroute（退出信号备份改道：summary exitCode 单点删除静默面）----
// 判空：r189③ 只锁 exitCode 行存在（行删→静态红），但该红的落地仍走 summary 的
// fails.length 门→exitCode 行本体——行删=红行照印 exit 0=机器绿（探针 B 实锤：恰 1 红
// fail-signal self-lock + EXIT=0）。崩溃网 exit(1)（r189② 锁定，独立定位）是唯一现成
// 备份 setter，但只在 uncaughtException 启用——常规失败路径到网之间零桥。落锁：本块
// 正断言复测 exitCode 行存在（r189③ 共根双红：断言记录+改道触发一体），行缺即 throw
// 改道崩溃网→CRASH 行+网内 exit(1)——备份通道零新增 setter 零新增打印行（复用 r189②
// 锁定位）。catch 守卫例外重抛=改道本体（吞异常=改道失效，非守卫惯例，故意偏差记档）；
// 净态不抛零侵入。防自噬：regex 行 const 开头不撞 r189③ ^ *process 行首锚/r199 ok( 锚；
// throw 行 if 开头同。本块插地板前=地板仍居执行末端，if(0) 停执行由地板咬（阈值
// 374→375）；整块删除由 r199 面②+r200 清单咬。容忍面记注释：exitCode 行与网 exit(1)
// 双删残差 r205 收编：catch 内 |=1 第三源兜住（handler 返回后按 exitCode 退）；summary 缩进漂移由
// ^ * 容忍（r189③ 同款）。探针 A 预测：删 exitCode 行→4 红同根（r189③+本块×2+CRASH，
// 全经网打印）+exit 1；探针 B 预测：if(0) 包裹本块→恰 1 红地板（下界 375，实得 374）+exit 1。
try {
  const exSrc = fs.readFileSync(path.join(HERE, "test-map.mjs"), "utf8");
  const exOk = /^ *process\.exitCode = 1;$/m.test(exSrc);
  ok("S5 gate exit-signal reroute", exOk,
     "summary 退出信号行缺失——退出信号单点，备份改道通道应启用");
  if (!exOk) throw new Error("summary 退出信号行缺失，红信号改道崩溃网硬退出");
} catch (e) {
  ok("S5 gate exit-signal reroute", false, String(e));
  // r205 退出信号第三源：exitCode 行与网 exit(1) 双删态下 handler 返回后按
  // process.exitCode 退出（Node 实测 EXIT=1）——|= 字面不撞 r189③ "= 1;" 正则
  // （防自噬），净态 catch 不执行零侵入。双删=多点协同删除面自此收编出记档态。
  process.exitCode |= 1;
  throw e;
}

// ---- r206 S5 gate ci-exit-conduit（CI 闸门信号传导最后一跳：yml step 吞 exit 面）----
// 判空（探针 A 后修正）：S3 fail-propagation 块已锁 run 行中性化后缀+continue-on-error
// 行——首版判空 grep 只查 yml 引用面未搜词面，判空失误实锤；本块正/负断言与其共根双
// 覆盖非首次覆盖。真增量=①传导通道冗余：fail-propagation 红走 summary exitCode 常规
// 通道，本块 throw 改道崩溃网硬退出（yml 面漂移时两通道并存）；②fail-propagation 单
// 块被删时双保险。漂移形态=CI 闸门信号断：|| true、&& echo、>/dev/null 行尾吞=门禁
// exit 1 被 shell 吞，rebuild-site 照常继续发布；continue-on-error 独立行置信=step 失败
// 不 fail job——本地门禁红照印但远端闸门失效。落锁：
// 正断言行级 m 锚 ^ *run: node ci/test-map\.mjs$（$ 咬行尾吞变体）+负断言全文无
// continue-on-error（独立行形态，行尾锚咬不到）；行缺/漂移即 throw 改道崩溃网
// （r204/r205 复用模式），catch 内 |=1 第三源副本+throw。防自噬：regex 行 const 开头
// 不撞 r189③ ^ *process 锚/r199 ok( 锚；wf 为模块顶层 const（r124 域定义），空串态
// r124 先红共根双红可接受。地板顺位：本块插地板前，阈值 375→376（+本块 1），if(0)
// 停执行由地板咬；整块删除由 r199 面②+r200 清单咬。清单收编 wdNames 18→19；面②
// 下界 372→374（+2=try ok+catch ok）。容忍面记注释：set +e（每步独立 shell 默认不
// 开）与 if: always() 结构面不锁（超最小面记档）；yml 注释行混入 continue-on-error
// 字面=误红 loud 可接受。探针 A 实测：78 行加 || true → 恰 4 红同根（S3 fail-propagation
// 共根 co-red + 本块 try ok+catch ok+CRASH）+exit 1——预测 3 红漏算 r190 共根，判空修正
// 依此落（见判空段）。探针 B 预测：if(0) 贴行首包裹本块正断言→2 红（面②静态行-1+地板
// 执行数-1，r204 探针 B 同款）+exit 1。
try {
  const ceRunOk = /^ *run: node ci\/test-map\.mjs$/m.test(wf);
  const ceNoCoe = !wf.includes("continue-on-error");
  ok("S5 gate ci-exit-conduit", ceRunOk && ceNoCoe,
     "yml 门禁 step 行漂移或 continue-on-error 置信——CI 闸门信号断");
  if (!(ceRunOk && ceNoCoe)) throw new Error("yml 门禁 step 行漂移，红信号改道崩溃网硬退出");
} catch (e) {
  ok("S5 gate ci-exit-conduit", false, String(e));
  process.exitCode |= 1;
  throw e;
}

// ---- r202 S5 gate runtime-floor（运行时登记断言执行总数下界：静态行在而执行消失的静默面）----
// 判空：pass/fail 全引用盘点实底——r194 行为锁只沙盒 eval ok() 体（pass++ 行为），
// r199 面②锁静态行数（if(0) 包裹后行仍在 ^ *ok\( 提取面计数不变），r180 配对/r199
// 词面/r200 集合全看行存在不看执行——「静态行在而执行消失」全门禁零覆盖：if(0) 包裹
// 任一正断言→运行时总数静默缩水（计数行照印 372 pass / 0 fail+exit 0，全链绿）。
// 判据位设计：pass+fail 而非裸 pass——已有红（fail++）时总数不掉=地板不 co-red（单
// 入口归属保真：真红行自己红，地板只咬消失面）；崩溃网 catch fail++ 同理计入=网兜住
// 的崩溃不误咬。落点 r206 块后 summary 前=全块执行末端（r206 插本块前，r205 轮时点为 r204 块后）。阈值 376=净态 eval 时点执行
// 总数；>= 下界对后续合法新增天然容忍（新增只增不减，无需例行上调——与面②数字惯例
// 分岔）。防自噬：本块自 ok 调用在判据求值后 pass++（376→377），不参与自身判据。
// 容忍面记注释：地板自身 if(0) 停执行是自宿主盲区残差（静态面 r199 面②+清单仍兜
// 删除，停执行残差记档）；整数行删除由 r199 面②+r200 清单咬。探针 A 预测：if(0)
// 包裹 r195 count-line 正断言恰 1 红本块+exit 1+静态 368 不变/r180 配对不变/词面
// 集合不变=消失面独咬单入口实底；探针 B 预测：if(0) 包裹本块正断言静默绿（373 pass
// / 0 fail exit 0）=自宿主停执行残差按预测实底。
try {
  ok("S5 gate runtime-floor", pass + fail >= 433,
     "运行时登记断言执行总数缩水（下界 433，实得 " + (pass + fail) + "）");
} catch (e) {
  ok("S5 gate runtime-floor", false, String(e));
}

// ---- summary ----
console.log(`gate: ${pass} pass / ${fail} fail`);
if (fails.length) {
  console.log("FAIL:");
  for (const f of fails) console.log("  - " + f);
  process.exitCode = 1;
}
