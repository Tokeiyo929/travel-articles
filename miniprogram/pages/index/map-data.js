"use strict";

// 原生 map 组件数据装配（纯函数，零 wx 依赖，ci/test-map.mjs §2 直测）：
// articles.js 的 visited（城市真实 lat/lng）与 journeys（起讫 lat/lng 航段）→
// <map> 的 markers/polyline/include-points 三件套。交通方式配色是品牌真源，
// 页面与门禁同源引用。

// flight 赭红与品牌强调色同源；train 石灰与旧 Canvas 航线配色同源
const MODE_COLOR = { flight: "#a4452c", train: "#5b6470" };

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

// 航段折线：一段一条 polyline，起讫两点直线（原生地图不做弧线），颜色按交通方式
function buildRoutes(journeys) {
  return (journeys || []).map((j) => ({
    points: [
      { latitude: j.from.lat, longitude: j.from.lng },
      { latitude: j.to.lat, longitude: j.to.lng }
    ],
    color: MODE_COLOR[j.mode] || MODE_COLOR.flight,
    width: 2,
    arrowLine: true
  }));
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

module.exports = { MODE_COLOR, buildMarkers, buildRoutes, fitView };
