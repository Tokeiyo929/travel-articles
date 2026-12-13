"use strict";

// 原生 map 组件数据装配（纯函数，零 wx 依赖，ci/test-map.mjs §2 直测）：
// articles.js 的 visited（城市真实 lat/lng）与 journeys（起讫 lat/lng 航段）→
// <map> 的 markers/polyline/include-points 三件套。交通方式配色是品牌真源，
// 页面与门禁同源引用。

// flight 赭红与品牌强调色同源；train 石灰与旧 Canvas 航线配色同源
const MODE_COLOR = { flight: "#a4452c", train: "#5b6470" };
// 足迹轨迹：暖灰实线走廊，垫在航线下面（航线是「计划」，轨迹是「实际走过」）。
// 分层语法（Strava/derive 热力图同款）：轨迹是纹理层——低透明宽线走廊，重复走过
// 的路段经 alpha 叠加自然变深，概览视野读成「生活强度」而非逐点轨迹；航线是
// 事件层——粗线高饱和。宽 1 虚线（前版）在低缩放下是尘埃毛毯，实线宽 2 + 低透明
// 才是走廊。polyline 没有独立 alpha 属性，半透明写进 color 的 8 位十六进制：
// 0x59 = 89/255 ≈ 0.35。轨迹恒显（缩放档位联动已退役——regionchange+getScale
// 真机链路不稳导致轨迹整层不可见，纹理层样式本身就是去乱手段）
const TRACK_COLOR = "#9c8a7259";
const TRACK_STYLE = { width: 2, dottedLine: false };

// 辉光层（Strava 热力图 bloom 同款）：走廊之下更宽更透明的低频骨架（build.js
// GLOW_EPS=3000 第三次 DP 抽稀的城市级骨架），重复路段 alpha 叠加成柔光晕染，
// 生活强度在宽 6 + 8% 透明下读成「光从哪来」；仍写 8 位色（polyline 无独立 alpha）
const GLOW_COLOR = "#9c8a7212";
const GLOW_STYLE = { width: 6, dottedLine: false };

// 城市标记皮肤：品牌赭红光晕点（Strava/Google my-location dot 同款：窄芯 +
// 柔和赭红光晕外圈，光晕呼应辉光层 bloom 语义），替换默认大头针与 v1 素芯圆点
// ——「点标记开手帖」是地图页唯一导航入口，16px 触达框（实显圆点直径仅 ~7px）
// 真机点不准；24px 光晕点把视觉面积翻倍且重量仍集中在芯。assets 由 gen_marker.py
// 生成（96x96 = 显示 24px 的 4 倍），anchor 0.5/0.5 圆点中心即城市坐标
const MARKER_STYLE = {
  iconPath: "/assets/marker-dot.png",
  width: 24,
  height: 24,
  anchor: { x: 0.5, y: 0.5 }
};

// 城市点分级（cairn "sized by the days you were there" 同款）：停留越久点越大，
// 全国视野一眼读出「住过的地方」vs「路过的地方」。构建端 buildVisited 从轨迹
// 就近记天产出 days，这里按档取尺寸：≥4 天→32 / 2-3 天→28 / 1 天→24——24px
// 是触达下限（16px 教训换来的基线），分级只增不减，最短停留保持当前触达基线。
// 资产 96x96 在 32px 显示时仍有 3 倍密度（高分屏锐利），同源皮肤缩放不换图
const SIZE_TIERS = [
  [4, 32],
  [2, 28],
  [1, 24]
];
function sizeForDays(days) {
  const d = Number(days) || 1;
  for (const [min, size] of SIZE_TIERS) {
    if (d >= min) return size;
  }
  return 24;
}

// 城市标签（callout declutter，cairn/footprint map 同款标签而非气泡）：默认白底
// 大气泡（不透明白块+灰边框+圆角 6）是整页视觉重量最大的元素——辉光 7%、走廊
// 35% alpha 下 7 个白气泡盖过全部地图层。标签化：无框（marker 点的象牙描边已
// 承担轮廓语义）、半透明象牙纸底（0xd9=217/255≈85%，可读性与轻量平衡）、小字
// 小圆角薄 padding，视觉重量退成点旁注释
const CALLOUT_STYLE = {
  display: "ALWAYS",
  color: "#2c2620",
  bgColor: "#fffdf8d9",
  borderWidth: 0,
  borderRadius: 3,
  padding: 3,
  fontSize: 10,
  textAlign: "center"
};

// 重叠城市对标签错位（cairn「点全显、标签分层」语义 + Google Maps 双地名错位
// 惯例）：新加坡/新山相距 17.8km（新柔长堤都会区），首帧全国视野两标记相距
// ~1px 完全重叠，两个 callout 恒显必然叠字。南城（新加坡）标签挪点下方——label
// 组件 anchorX/anchorY 像素偏移（原点=marker 位置，文字盒左上角对齐）：anchorY
// = marker 半高 + 2px 间隙（按实际尺寸覆写），anchorX = -文字半宽（labelHalfWidth
// 按内容算，天数后缀让文字长度随城市变化）；北城（新山）保持 callout 点上方
// （callout 由组件自动水平居中，不走 anchorX）。一上一下垂直错开，读成「一个都会
// 区两个名字」，双导航入口保留（重叠点点击歧义靠缩放解决，与所有地图产品同款
// 行为）。label 与 callout 同 marker 互斥（callout 优先），分派互不干扰；样式
// 字段与 CALLOUT_STYLE 同源，标签视觉一致
const LABEL_STYLE = {
  color: "#2c2620",
  bgColor: "#fffdf8d9",
  borderWidth: 0,
  borderRadius: 3,
  padding: 3,
  fontSize: 10,
  textAlign: "center",
  anchorX: -18,
  anchorY: 14
};

// 标签文字（cairn label dates 同款：点旁文字可读「住多久」）：城市名 + 停留天数
// 后缀——尺寸分级只在点大小里编码「住过 vs 路过」，文字出口让语义直接可读；
// days 缺位（夹具）退纯城名
function labelText(c) {
  return c && c.days ? `${c.name} · ${c.days}天` : (c && c.name) || "";
}

// 文字半宽估算（px，fontSize 10）：CJK 每字 10、ASCII/半角 6，加左右 padding 后
// 取半——label 的 anchorX 是文字盒左上角相对标记点的偏移，水平居中需 -半宽
// （「新加坡」3 字 = (3×10+6)/2 = 18，与 LABEL_STYLE 基线值一致；天数后缀让
// 宽度跟着内容走）。callout 由组件自动居中，不用这里
function labelHalfWidth(text) {
  let w = 0;
  for (const ch of String(text || "")) {
    w += ch.codePointAt(0) >= 0x2e80 ? 10 : 6;
  }
  return Math.round((w + LABEL_STYLE.padding * 2) / 2);
}

// 大圆弧（航旅纵横同款航线形态）：两端转 3D 单位向量 slerp 均匀采样，
// 中途点自然向高纬鼓出（如大阪→符拉迪沃斯托克弧线偏北），极区/对跖不特殊化
const ARC_SAMPLES = 48;
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
function gcArc(lat1, lng1, lat2, lng2) {
  const a1 = lat1 * D2R, b1 = lng1 * D2R, a2 = lat2 * D2R, b2 = lng2 * D2R;
  const v1 = [Math.cos(a1) * Math.cos(b1), Math.cos(a1) * Math.sin(b1), Math.sin(a1)];
  const v2 = [Math.cos(a2) * Math.cos(b2), Math.cos(a2) * Math.sin(b2), Math.sin(a2)];
  const dot = Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
  const omega = Math.acos(dot);
  // 重合点退两点直线；近对跖 slerp 数值病态，同样退直线（当前航线不存在）
  if (!isFinite(omega) || omega < 1e-9 || omega > Math.PI - 1e-4) {
    return [
      { latitude: lat1, longitude: lng1 },
      { latitude: lat2, longitude: lng2 }
    ];
  }
  const so = Math.sin(omega);
  const pts = [];
  for (let i = 0; i <= ARC_SAMPLES; i++) {
    const t = i / ARC_SAMPLES;
    const c1 = Math.sin((1 - t) * omega) / so;
    const c2 = Math.sin(t * omega) / so;
    const x = c1 * v1[0] + c2 * v2[0];
    const y = c1 * v1[1] + c2 * v2[1];
    const z = c1 * v1[2] + c2 * v2[2];
    pts.push({
      latitude: Math.atan2(z, Math.hypot(x, y)) * R2D,
      longitude: Math.atan2(y, x) * R2D
    });
  }
  return pts;
}

// 城市标记：id = visited 下标（markertap 回传查城市，页面用 _visited[id] 对上）。
// 尺寸按停留天数分级（sizeForDays）；标签文字带天数后缀（labelText，cairn label
// dates 同款）；标签分派：默认 callout 恒显点上方（CALLOUT_STYLE），label ===
// "below" 的重叠城市走 label 放点下方（LABEL_STYLE），互斥分派两标签不错位也不
// 叠字。label 的 anchorY 跟尺寸走（半高 + 2px 间隙：24px 点=14、32px 点=18）、
// anchorX 跟文字宽走（-labelHalfWidth 水平居中），LABEL_STYLE 里是 24px/3 字基线
// 值，这里按实际尺寸与内容覆写
function buildMarkers(visited) {
  return (visited || []).map((c, i) => {
    const size = sizeForDays(c.days);
    const m = {
      id: i,
      latitude: c.lat,
      longitude: c.lng,
      ...MARKER_STYLE,
      width: size,
      height: size
    };
    const text = labelText(c);
    if (c.label === "below") {
      m.label = { content: text, ...LABEL_STYLE, anchorY: size / 2 + 2, anchorX: -labelHalfWidth(text) };
    } else {
      m.callout = { content: text, ...CALLOUT_STYLE };
    }
    return m;
  });
}

// 经停端点微点（航旅纵横航线端点同款）：首帧包络框住全量 journeys 后，非到访
// 经停城市（莫斯科/伊斯坦布尔/迪拜/雅加达…20 处）的弧线飞进画面却无点可落——
// 端点微点补全航线网语义。12px 无光晕无标签（transit-dot.png，gen_marker.py 同
// 源生成），视觉重量显著低于 24-32px 的到访点：地图只回答「航线从哪来到哪去」，
// 经停城不开手帖（markerId 落在 visited 之外，markertap 查 _visited 落空静默
// 返回）。同城异写（海参崴/符拉迪沃斯托克 2.9km）与坐标重合端点按城市级半径
// 过滤——与 build.js buildVisited 的 40km 记天半径同语义，一个「城市级半径」
// 贯穿两端，别名城市不会与到访点叠出双点
const TRANSIT_STYLE = {
  iconPath: "/assets/transit-dot.png",
  width: 12,
  height: 12,
  anchor: { x: 0.5, y: 0.5 }
};
const TRANSIT_VISIT_RADIUS_KM = 40;
const EARTH_R_KM = 6371;

// 城市级 haversine 粗算（公里）：城市级半径下 GCJ 偏移无意义，WGS84 直接算
// （build.js buildVisited 记天同款口径）；asin 入参 clamp 防 float 溢出
function cityDistanceKm(a, b) {
  const dLa = (b.lat - a.lat) * D2R, dLo = (b.lng - a.lng) * D2R;
  const h = Math.sin(dLa / 2) ** 2
    + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLo / 2) ** 2;
  return 2 * EARTH_R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

// journeys 端点城市去重（同名端点多段共用只记一次），剔除落在任一 visited 城市
// TRANSIT_VISIT_RADIUS_KM 内的端点——剩下的才是真经停城
function transitCities(journeys, visited) {
  const seen = new Map();
  for (const j of journeys || []) {
    for (const e of [j.from, j.to]) {
      if (e && e.name && !seen.has(e.name)) seen.set(e.name, e);
    }
  }
  const vs = visited || [];
  return [...seen.values()].filter((e) =>
    !vs.some((c) => cityDistanceKm(e, c) < TRANSIT_VISIT_RADIUS_KM)
  );
}

// 经停微点标记：id = visited.length 起的连续整数（与 visited 的 0..n-1 不冲突，
// markertap 对 transit id 查 _visited 落空后按 id-base 查 _transit 点按出城名）；
// 无 callout/label——微点默认只是航线端点锚，不加文字保持全页 declutter 语义
//（城名渐进披露：点按才见名字，与 Google Maps POI 小点同款交互）
function buildTransitMarkers(journeys, visited) {
  const base = (visited || []).length;
  return transitCities(journeys, visited).map((e, k) => ({
    id: base + k,
    latitude: e.lat,
    longitude: e.lng,
    name: e.name,
    ...TRANSIT_STYLE
  }));
}

// 航线段点名（渐进披露闭环：点城出城名→点线出段名，与微点点名同构）：routes
// 装配序是 [辉光…轨迹…航线…]（buildPolylines），bindlinetap 回传的是整包数组
// 下标，落在航线区间的下标才是可点名的段——辉光/轨迹是纹理背景（点背景不响应，
// 与底图惯例一致），只有「计划层」的每根线都能问出「这是哪一段」
function journeySegmentAtLine(lineIndex, lineBase, journeys) {
  const i = (lineIndex || 0) - (lineBase || 0);
  if (i < 0 || i >= (journeys || []).length) return null;
  return journeys[i];
}

// 航段折线：一段一条 polyline。形态按语义分——flight 大圆弧采样（航旅纵横同款，
// 中途向高纬鼓出）；train 贴地走，两点直连实线（京沪高铁画成弧线是形态错误）。
// 不带 arrowLine：弧线 49 采样点上沿段画箭头会挤成毛毛虫，航旅纵横本就是干净弧线
function buildRoutes(journeys) {
  return (journeys || []).map((j) => ({
    points: j.mode === "train"
      ? [
          { latitude: j.from.lat, longitude: j.from.lng },
          { latitude: j.to.lat, longitude: j.to.lng }
        ]
      : gcArc(j.from.lat, j.from.lng, j.to.lat, j.to.lng),
    color: MODE_COLOR[j.mode] || MODE_COLOR.flight,
    width: 3
  }));
}

// 足迹轨迹：trackpoints GPS 走廊（build.js 两级 DP 抽稀，扁平 [lat,lng] 对），
// 纹理层样式（TRACK_STYLE：低透明宽线实线走廊，半透明已写进 TRACK_COLOR），
// 一条合并+切段走廊一条 polyline；这里按下标转 {latitude,longitude}
function buildTrackLines(tracks) {
  return (tracks || []).map((t) => ({
    points: (t.points || []).map((p) => ({ latitude: p[0], longitude: p[1] })),
    color: TRACK_COLOR,
    width: TRACK_STYLE.width,
    dottedLine: TRACK_STYLE.dottedLine,
    arrowLine: false
  }));
}

// 辉光层：glowTracks（GLOW_EPS 低频骨架）同款转换，更宽更透明垫在走廊之下——
// 城市级视野里生活区光晕
function buildGlowLines(glowTracks) {
  return (glowTracks || []).map((t) => ({
    points: (t.points || []).map((p) => ({ latitude: p[0], longitude: p[1] })),
    color: GLOW_COLOR,
    width: GLOW_STYLE.width,
    dottedLine: GLOW_STYLE.dottedLine,
    arrowLine: false
  }));
}

// 折线装配序：辉光（最底，bloom）→ 轨迹走廊（纹理层）→ 航线弧（事件层，计划盖过实际）
function buildPolylines(journeys, tracks, glowTracks) {
  return [...buildGlowLines(glowTracks), ...buildTrackLines(tracks), ...buildRoutes(journeys)];
}

// 初始视野：城市包围盒 → include-points（地图自动适配缩放），center 为首帧渲染兜底。
// 包络必须覆盖完整 geometry（Google Maps fitBounds 语义——bounds 由调用方对全部
// 几何负责）：journeys 端点与 flight 弧线中途点都可能落在 visited 城市包络之外
// （伊斯坦布尔 28.98°E、莫斯科 55.8°N、雅加达 -6.2°S 是航段端点；莫斯科→海参崴
// FV5802 弧顶 61°N——旧首帧包络只框 7 个到访城市，莫斯科段从左缘进场、弧顶被上缘
// 裁断、雅加达弧被下缘裁断），故 journeys 弧线采样点一并计入极值（train 两点直连
// 端点即城市，统一处理无新极值）。包围盒四向外扩 12% 留白（Google Maps
// newLatLngBounds(bounds, padding) 同款语义——map 组件的 include-points 没有
// padding 参数，贴边城市的光晕点/callout 标签会被屏幕边裁掉），外扩后的 4 个角点
// 并入点集撑出视口；纬度 ±85/经度 ±180 clamp 防越界。
// journeys 缺省退纯城市包络（向后兼容单参调用）
const FIT_PAD = 0.12;
// 最小缩放视口几何：scale 3 一屏世界宽 2048px（ci/probe-region.mjs getRegion 实测：
// 390px 视口容纳 68.51° 经度 = 5.689 px/° = 2048/360），即每逻辑像素对应 360/2048
// 度经度。include-points 请求的全量包络（含 12% 外扩）宽过 5.689×windowWidth 度时
// 地图钳在 scale 3——真机 scale 下限 3，钳制不可越，弧线全量入画与到访点框定在该
// 视野下不可兼得。且钳制下组件的居中不受控：实测全量包络仍按包络经度中心居中
// （84.31°E 精确吻合包络中心），7 个到访点被挤进屏幕右缘 1/4、莫斯科/东京/大阪/
// 符拉迪沃斯托克整点出画，首帧 3/4 是空旷内陆。装不下时退「到访点框定」：弧线
// 照常绘制、端点出画是「网络延伸到屏外」的诚实信号（Google Maps fitBounds 最小
// 缩放钳制同款行为），画得下才走全量几何包络。windowWidth 缺省视作无穷宽（老
// 调用/门禁沙盒保持全量包络语义）
const MIN_ZOOM_PX_PER_DEG = 2048 / 360;
function fitView(visited, journeys, windowWidth) {
  const pts = (visited || []).map((c) => ({ latitude: c.lat, longitude: c.lng }));
  const arcPts = (journeys || []).flatMap((j) =>
    j.mode === "train"
      ? [
          { latitude: j.from.lat, longitude: j.from.lng },
          { latitude: j.to.lat, longitude: j.to.lng }
        ]
      : gcArc(j.from.lat, j.from.lng, j.to.lat, j.to.lng)
  );
  const view = (points) => {
    const minLat = Math.min(...points.map((p) => p.latitude));
    const maxLat = Math.max(...points.map((p) => p.latitude));
    const minLng = Math.min(...points.map((p) => p.longitude));
    const maxLng = Math.max(...points.map((p) => p.longitude));
    const padLat = (maxLat - minLat) * FIT_PAD, padLng = (maxLng - minLng) * FIT_PAD;
    const corners = [
      [minLat - padLat, minLng - padLng],
      [minLat - padLat, maxLng + padLng],
      [maxLat + padLat, minLng - padLng],
      [maxLat + padLat, maxLng + padLng]
    ].map(([la, ln]) => ({
      latitude: Math.max(-85, Math.min(85, la)),
      longitude: Math.max(-180, Math.min(180, ln))
    }));
    return {
      corners,
      center: { latitude: (minLat + maxLat) / 2, longitude: (minLng + maxLng) / 2 },
      lngSpan: Math.max(...corners.map((c) => c.longitude)) - Math.min(...corners.map((c) => c.longitude))
    };
  };
  const full = view([...pts, ...arcPts]); // 全量几何极值（弧线中途点/越境端点计入）
  const vis = view(pts); // 到访点极值（钳制分支的框定语义）
  // 全量包络（含外扩）在最小缩放下一屏放不下 → 退到访点框定
  const sel = full.lngSpan > (windowWidth || Infinity) / MIN_ZOOM_PX_PER_DEG ? vis : full;
  return {
    includePoints: [...pts, ...sel.corners], // 视口点集仍是城市点+外扩角（弧线极值已进包围盒）
    center: sel.center
  };
}

module.exports = { MODE_COLOR, TRACK_COLOR, TRACK_STYLE, GLOW_COLOR, GLOW_STYLE, MARKER_STYLE, TRANSIT_STYLE, TRANSIT_VISIT_RADIUS_KM, CALLOUT_STYLE, LABEL_STYLE, SIZE_TIERS, sizeForDays, labelText, labelHalfWidth, FIT_PAD, gcArc, cityDistanceKm, transitCities, journeySegmentAtLine, buildMarkers, buildTransitMarkers, buildRoutes, buildTrackLines, buildGlowLines, buildPolylines, fitView };
