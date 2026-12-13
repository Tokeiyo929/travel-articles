"use strict";

// WGS84 → GCJ02 转换（纯函数，零依赖，Node/小程序/门禁三端同源）。
// 腾讯地图国内瓦片底图是 GCJ02 坐标系，Neon 库里 GPS 原始轨迹是 WGS84——
// 直接画上去整体偏移数百米（实测国内点中位 579m），纹理层悬空离街。
// 算法为标准公开近似（椭球参数 A/EE + 三角级数偏移，与 eviltransform/
// coordtransform 等开源实现同源），精度约 1-2m，对 55m 抽稀容差可忽略。

const A = 6378245;
const EE = 0.00669342162296594623;

function transformLat(x, y) {
  let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  r += ((20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3) * Math.PI)) * 2) / 3;
  r += ((160 * Math.sin((y / 12) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30)) * 2) / 3;
  return r;
}

function transformLng(x, y) {
  let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  r += ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3;
  r += ((150 * Math.sin((x / 12) * Math.PI) + 300 * Math.sin((x / 30) * Math.PI)) * 2) / 3;
  return r;
}

// 境外城市锚点圆（lat, lng, 半径 km）：bbox 只是粗框，日本/越南大半落框内，
// 裸 bbox 会给境外点几百米假偏移（实测大阪 600m/新加坡 1.4km）。手帖 7 城全落
// bbox 内须显式豁免；莫斯科/迪拜/雅加达/纽约等已在中国大 bbox 外自动豁免。
// 新去 bbox 内境外城市：在此补锚点，否则当地轨迹会被假偏移
const OVERSEAS_ANCHORS = [
  { lat: 21.0285, lng: 105.8542, km: 30 }, // 河内
  { lat: 11.5564, lng: 104.9282, km: 30 }, // 金边
  { lat: 34.6937, lng: 135.5023, km: 40 }, // 大阪（关西圈）
  { lat: 35.6762, lng: 139.6503, km: 40 }, // 东京
  { lat: 43.1155, lng: 131.8855, km: 30 }, // 符拉迪沃斯托克
  { lat: 1.3521, lng: 103.8198, km: 30 }, // 新加坡
  { lat: 1.4921, lng: 103.7414, km: 30 } // 新山
];

function inOverseasAnchor(lat, lng) {
  for (const a of OVERSEAS_ANCHORS) {
    const dx = (lng - a.lng) * 111.32 * Math.cos((((lat + a.lat) / 2) * Math.PI) / 180);
    const dy = (lat - a.lat) * 110.54;
    if (Math.sqrt(dx * dx + dy * dy) <= a.km) return true;
  }
  return false;
}

// 中国大 bbox 外（或境外锚点圆内）原样返回；框内境内点做 GCJ 偏移
function wgs2gcj(lat, lng) {
  if (lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271 || inOverseasAnchor(lat, lng)) {
    return [lat, lng];
  }
  const dLat = transformLat(lng - 105, lat - 35);
  const dLng = transformLng(lng - 105, lat - 35);
  const m = 1 - EE * Math.sin((lat / 180) * Math.PI) ** 2;
  const sq = Math.sqrt(m);
  return [
    lat + (dLat * 180) / (((A * (1 - EE)) / (m * sq)) * Math.PI),
    lng + (dLng * 180) / ((A / sq) * Math.cos((lat / 180) * Math.PI) * Math.PI)
  ];
}

module.exports = { wgs2gcj };
