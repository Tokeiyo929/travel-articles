"use strict";

const MODE_COLOR = { flight: "#a4452c", train: "#5b6470", bus: "#5b6470" };

// 半透明轨迹放在航线下方。重复走过的路段自然叠深。
const TRACK_COLOR = "#9c8a72c0";
const TRACK_STYLE = { width: 2, dottedLine: false };

const ROUTE_STYLE = { width: 2, alpha: "c0" };

const MARKER_STYLE = {
  iconPath: "/assets/marker-dot.png",
  width: 24,
  height: 24,
  anchor: { x: 0.5, y: 0.5 }
};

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

const CALLOUT_STYLE = {
  display: "ALWAYS",
  color: "#2c2620",
  bgColor: "#fffdf8ff",
  borderWidth: 0,
  borderRadius: 3,
  padding: 3,
  fontSize: 10,
  textAlign: "center"
};

const { display, ...labelColors } = CALLOUT_STYLE;
const LABEL_STYLE = { ...labelColors, anchorX: 0, anchorY: 14 };

function labelText(c) {
  return (c && c.name) || "";
}

const ARC_SAMPLES = 48;
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
function gcArc(lat1, lng1, lat2, lng2) {
  const a1 = lat1 * D2R, b1 = lng1 * D2R, a2 = lat2 * D2R, b2 = lng2 * D2R;
  const v1 = [Math.cos(a1) * Math.cos(b1), Math.cos(a1) * Math.sin(b1), Math.sin(a1)];
  const v2 = [Math.cos(a2) * Math.cos(b2), Math.cos(a2) * Math.sin(b2), Math.sin(a2)];
  const dot = Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
  const omega = Math.acos(dot);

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
      m.label = { content: text, ...LABEL_STYLE, anchorY: size / 2 + 2 };
    } else {
      m.callout = { content: text, ...CALLOUT_STYLE };
    }
    return m;
  });
}

const TRANSIT_STYLE = {
  iconPath: "/assets/transit-dot.png",
  width: 12,
  height: 12,
  anchor: { x: 0.5, y: 0.5 }
};
const TRANSIT_VISIT_RADIUS_KM = 40;
const EARTH_R_KM = 6371;

function cityDistanceKm(a, b) {
  const dLa = (b.lat - a.lat) * D2R, dLo = (b.lng - a.lng) * D2R;
  const h = Math.sin(dLa / 2) ** 2
    + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLo / 2) ** 2;
  return 2 * EARTH_R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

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

// 原生 polylinetap 有时只给坐标。按地图的墨卡托投影求最近线段，
// 同时比较背景轨迹，重合时优先后绘制的航线。
function projectedY(latitude) {
  return Math.asinh(Math.tan(Math.max(-85, Math.min(85, latitude)) * D2R));
}

function nearestLine({ latitude, longitude }, lines) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return -1;
  const x = longitude * D2R, y = projectedY(latitude);
  let best = Infinity, index = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const points = lines[i].points;
    if (points.length < 2) continue;
    let ax = points[0].longitude * D2R, ay = projectedY(points[0].latitude);
    for (let k = 1; k < points.length; k++) {
      const bx = points[k].longitude * D2R, by = projectedY(points[k].latitude);
      const dx = bx - ax, dy = by - ay;
      const length2 = dx * dx + dy * dy;
      const dot = (x - ax) * dx + (y - ay) * dy;
      const t = length2 ? Math.max(0, Math.min(1, dot / length2)) : 0;
      const distance2 = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
      if (distance2 < best) {
        best = distance2;
        index = i;
      }
      ax = bx;
      ay = by;
    }
  }
  return index;
}

function journeySegmentAtLine(lineIndex, lineBase, journeys) {
  if (!Number.isInteger(lineIndex)) return null;
  const i = lineIndex - lineBase;
  if (i < 0 || i >= (journeys || []).length) return null;
  return journeys[i];
}

function buildRoutes(journeys) {
  return (journeys || []).map((j) => ({
    points: j.mode === "train" || j.mode === "bus"
      ? [
          { latitude: j.from.lat, longitude: j.from.lng },
          { latitude: j.to.lat, longitude: j.to.lng }
        ]
      : gcArc(j.from.lat, j.from.lng, j.to.lat, j.to.lng),
    color: (MODE_COLOR[j.mode] || MODE_COLOR.flight) + ROUTE_STYLE.alpha,
    width: ROUTE_STYLE.width
  }));
}

function buildTrackLines(tracks) {
  return (tracks || []).map((t) => ({
    points: (t.points || []).map((p) => ({ latitude: p[0], longitude: p[1] })),
    color: TRACK_COLOR,
    width: TRACK_STYLE.width,
    dottedLine: TRACK_STYLE.dottedLine,
    arrowLine: false
  }));
}

const FIT_PAD = 0.12;

const MIN_ZOOM_PX_PER_DEG = 2048 / 360;
// 微信地图最小缩放等级为 3。全量航线放不下时，优先保证到访城市可见。
function fitView(visited, routes = [], windowWidth) {
  const pts = (visited || []).map((c) => ({ latitude: c.lat, longitude: c.lng }));
  const arcPts = routes.flatMap(route => route.points);
  if (!pts.length && !arcPts.length) {
    return { includePoints: [], center: { latitude: 0, longitude: 0 } };
  }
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
  const tooWide = full.lngSpan > (windowWidth || Infinity) / MIN_ZOOM_PX_PER_DEG;
  const sel = tooWide && pts.length ? view(pts) : full;
  return { includePoints: [...pts, ...sel.corners], center: sel.center };
}

module.exports = {
  MODE_COLOR, TRACK_COLOR, TRACK_STYLE, ROUTE_STYLE, MARKER_STYLE, TRANSIT_STYLE,
  TRANSIT_VISIT_RADIUS_KM, CALLOUT_STYLE, LABEL_STYLE, SIZE_TIERS, sizeForDays,
  labelText, FIT_PAD, gcArc, cityDistanceKm, transitCities, nearestLine, journeySegmentAtLine,
  buildMarkers, buildTransitMarkers, buildRoutes, buildTrackLines, fitView
};
