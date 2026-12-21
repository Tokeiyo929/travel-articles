// 开发者工具截图。原生地图点按用页面回调模拟，接入方式见 README。
import automator from "miniprogram-automator";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const DB = require("../miniprogram/data/atlas.js"); // 算航线区间首条航段的整包下标

fs.mkdirSync("ci/out", { recursive: true });
const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:" + (process.env.WXAUTO_PORT || 9420) });
async function tap(method, arg, name) {
  await mini.evaluate((m, a) => {
    const pages = getCurrentPages();
    const pg = pages[pages.length - 1];
    const orig = wx.showToast;
    wx.showToast = (o) => orig.call(wx, Object.assign({}, o, { duration: 3000 }));
    try { pg[m](a); } finally { wx.showToast = orig; }
  }, method, arg);
  await new Promise((r) => setTimeout(r, 600));
  await mini.screenshot({ path: `ci/out/${name}.png` });
  console.log(`[OK] ${name} -> ci/out/${name}.png (${fs.statSync(`ci/out/${name}.png`).size} bytes)`);
}
try {
  const page = await mini.reLaunch("/pages/index/index");
  await new Promise((r) => setTimeout(r, 4000)); // 地图瓦片/标记渲染落定
  await mini.screenshot({ path: "ci/out/index-first-frame.png" });
  console.log("[OK] index first frame -> ci/out/index-first-frame.png");
  console.log("page path:", page.path, "| data.markers:", (await page.data()).markers.length);

  await tap("onMarkerTap", { detail: { markerId: DB.visited.length } }, "index-transit-toast");

  const { routes } = await (await mini.currentPage()).data();
  const route = routes.slice(DB.tracks.length).find(r => r.points.length > 2);
  await tap("onLineTap", { detail: route.points[Math.floor(route.points.length / 2)] }, "index-linetap-toast");

  await mini.reLaunch("/pages/trip/trip?id=7");
  await new Promise((r) => setTimeout(r, 2500));
  await mini.screenshot({ path: "ci/out/trip7.png" });
  console.log("[OK] trip7 -> ci/out/trip7.png");
} finally {
  await mini.disconnect(); // close() 会关掉自动化窗口（下次 connect 落空），disconnect 只断 ws
}
