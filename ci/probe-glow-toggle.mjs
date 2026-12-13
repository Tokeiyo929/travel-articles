// 辉光层归属差分探针（第 8 轮巡查）：SG 城市级帧上「宽白带斜穿空地、与走廊分离」
// 的疑似 GLOW_EPS=3000m 骨架切角显形——同一视野下 setData 滤掉 width===6（辉光）
// 前后各截一帧，白带消失=辉光实锤。复用 probe-cityview 的声明式 include-points
// 推近机制与 markers.json 单源锚点。
// 前置：node ci/probe-region.mjs 先跑过（markers.json 已落盘）；自动化窗口先手动起
// （配方同 shot.mjs 头注释）：cli.bat auto --project ... --auto-port 9420
// 用法：node ci/probe-glow-toggle.mjs [城市键，默认 sg]
import automator from "miniprogram-automator";
import fs from "node:fs";

const key = process.argv[2] || "sg";
const markers = JSON.parse(fs.readFileSync("ci/out/markers.json", "utf-8"));
const nameOf = (m) => {
  if (m.name) return m.name;
  for (const k of ["callout", "label"]) {
    const c = (m[k] || {}).content || "";
    if (c) return c.split(" · ")[0];
  }
  return "";
};
const VIEWS = {
  sg: ["新加坡", "新山"],
  hanoi: ["河内"],
  gz: ["广州", "深圳", "香港"]
};

const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
try {
  const page = await mini.reLaunch("/pages/index/index");
  await new Promise((r) => setTimeout(r, 4000));
  const pts = VIEWS[key].map((n) => {
    const m = markers.find((x) => nameOf(x) === n);
    if (!m) throw new Error(`marker 不在装配里: ${n}`);
    return { latitude: m.latitude, longitude: m.longitude };
  });
  const lats = pts.map((p) => p.latitude);
  const lngs = pts.map((p) => p.longitude);
  const dLat = Math.max((Math.max(...lats) - Math.min(...lats)) * 1.2, 0.05);
  const dLng = Math.max((Math.max(...lngs) - Math.min(...lngs)) * 1.2, 0.05);
  const box = [
    { latitude: (Math.max(...lats) + Math.min(...lats)) / 2 - dLat / 2, longitude: (Math.max(...lngs) + Math.min(...lngs)) / 2 - dLng / 2 },
    { latitude: (Math.max(...lats) + Math.min(...lats)) / 2 + dLat / 2, longitude: (Math.max(...lngs) + Math.min(...lngs)) / 2 + dLng / 2 }
  ];
  await page.setData({ includePoints: box });
  await new Promise((r) => setTimeout(r, 3000));
  // 辉光在帧：原样
  await mini.screenshot({ path: `ci/out/r8-${key}-glow-on.png` });
  // 辉光离帧：滤掉 width===6（仅诊断 setData，探针退出后 reLaunch 恢复，不落盘）
  const routes = (await page.data()).routes || [];
  const noGlow = routes.filter((p) => p.width !== 6);
  console.log(`routes=${routes.length} 滤后=${noGlow.length}（滤掉 ${routes.length - noGlow.length} 段辉光）`);
  await page.setData({ routes: noGlow });
  await new Promise((r) => setTimeout(r, 2500));
  await mini.screenshot({ path: `ci/out/r8-${key}-glow-off.png` });
  console.log(`[OK] ${key}: glow-on/glow-off 双帧落盘`);
} finally {
  await mini.disconnect();
}
