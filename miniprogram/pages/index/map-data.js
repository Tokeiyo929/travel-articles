"use strict";

// 原生 map 组件数据装配（纯函数，零 wx 依赖，ci/test-map.mjs §2 直测）：
// articles.js 的 visited（城市真实 lat/lng）与 journeys（起讫 lat/lng 航段）→
// <map> 的 markers/polyline/include-points 三件套。交通方式配色是品牌真源，
// 页面与门禁同源引用。

// flight 赭红与品牌强调色同源；train 石灰与旧 Canvas 航线配色同源
const MODE_COLOR = { flight: "#a4452c", train: "#5b6470" };
// 足迹轨迹：暖灰虚线，垫在航线下面（航线是「计划」，轨迹是「实际走过」）。
// 分层语法（derive/Strava 热力图同款）：轨迹是纹理层——细线+半透明退成底纹，
// 航线是事件层——粗线高饱和；三层同宽是「看不清」的根因
const TRACK_COLOR = "#9c8a72";
const TRACK_STYLE = { width: 1, alpha: 0.45, dottedLine: true };
// 缩放联动 declutter：GPS 轨迹只在城市级视野有意义，低缩放（全国）只留
// 航线网+城市点（开源地图生态标准做法）。scale≥8 进城市级，轨迹浮现
const TRACK_SCALE = 8;
function shouldShowTracks(scale) {
  return scale >= TRACK_SCALE;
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
// 不带 iconPath = 默认大头针（原生皮肤，零包内资产）；callout 恒显城市名
function buildMarkers(visited) {
  return (visited || []).map((c, i) => ({
    id: i,
    latitude: c.lat,
    longitude: c.lng,
    callout: {
      content: c.name,
      display: "ALWAYS",
      color: "#2c2620",
      bgColor: "#ffffff",
      borderColor: "#d8d0c0",
      borderWidth: 1,
      borderRadius: 6,
      padding: 5,
      fontSize: 11,
      textAlign: "center"
    }
  }));
}

// 航段折线：一段一条 polyline。形态按语义分——flight 大圆弧采样（航旅纵横同款，
// 中途向高纬鼓出）；train 贴地走，两点直连实线（京沪高铁画成弧线是形态错误），
// 颜色按交通方式，arrowLine 保留方向感
function buildRoutes(journeys) {
  return (journeys || []).map((j) => ({
    points: j.mode === "train"
      ? [
          { latitude: j.from.lat, longitude: j.from.lng },
          { latitude: j.to.lat, longitude: j.to.lng }
        ]
      : gcArc(j.from.lat, j.from.lng, j.to.lat, j.to.lng),
    color: MODE_COLOR[j.mode] || MODE_COLOR.flight,
    width: 3,
    arrowLine: true
  }));
}

// 足迹轨迹：trackpoints 全天 GPS 记录（build.js 已 DP 抽稀，扁平 [lat,lng] 对），
// 纹理层样式（TRACK_STYLE：细线半透明虚线），一天（或连续同地多日合并）一段
// polyline；这里按下标转 {latitude,longitude}
function buildTrackLines(tracks) {
  return (tracks || []).map((t) => ({
    points: (t.points || []).map((p) => ({ latitude: p[0], longitude: p[1] })),
    color: TRACK_COLOR,
    width: TRACK_STYLE.width,
    alpha: TRACK_STYLE.alpha,
    dottedLine: TRACK_STYLE.dottedLine,
    arrowLine: false
  }));
}

// 折线装配序：轨迹先（垫底），航线弧后（上层，计划盖过实际）
function buildPolylines(journeys, tracks) {
  return [...buildTrackLines(tracks), ...buildRoutes(journeys)];
}

// 初始视野：城市包围盒 → include-points（地图自动适配缩放），center 为首帧渲染兜底
function fitView(visited) {
  const pts = (visited || []).map((c) => ({ latitude: c.lat, longitude: c.lng }));
  const lats = pts.map((p) => p.latitude);
  const lngs = pts.map((p) => p.longitude);
  return {
    includePoints: pts,
    center: {
      latitude: (Math.min(...lats) + Math.max(...lats)) / 2,
      longitude: (Math.min(...lngs) + Math.max(...lngs)) / 2
    }
  };
}

module.exports = { MODE_COLOR, TRACK_COLOR, TRACK_STYLE, TRACK_SCALE, gcArc, shouldShowTracks, buildMarkers, buildRoutes, buildTrackLines, buildPolylines, fitView };
