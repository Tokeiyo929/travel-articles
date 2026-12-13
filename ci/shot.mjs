// 地图页/trip 页真渲染截图验收（miniprogram-automator，微信开发者工具自动化端口）：
// 历轮像素级改动（点分级/标签 anchorX/错位分派）的「核 v1」全是静态门禁文字推理，
// 这里补一张真实渲染首帧。自动化窗口须先手动起（automator 内部 spawn cli.bat 在
// Node>=18.20 因 .bat 强制 shell:true 会 EINVAL，launch 直连必挂）：
//   "D:/Tencent/微信web开发者工具/cli.bat" auto --project D:/GitHub/travel-articles/miniprogram --auto-port 9420
// 用法：node ci/shot.mjs
//
// 交互链路真渲染证据：markertap/onLineTap 的 toast 分派（微点点名/航线段点名）
// 用 page.callMethod 直调 Page 方法（automator 无点地图线条的原生手势 API），
// toast 是原生 UI，mini.screenshot 能截到——断言截图文件落盘即交互证据，无
// 视觉断言（toast 文案由门禁 S3 字面量断言兜住）
import automator from "miniprogram-automator";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const DB = require("../miniprogram/data/articles.js"); // 算航线区间首条航段的整包下标

const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
// 交互链路触发走 mini.evaluate（AppService 上下文直调 getCurrentPages 尾页方法）：
// 本机 DevTools 的 Page.callMethod 协议处理器坏死（恒报 No context found，探针
// ci/probe-ctx.mjs 二分定位过），evaluate 是同语义备用通道——evaluate 本身要
// App.callFunction（AppService 侧 live context），实测可用。toast 是原生 UI，
// mini.screenshot 能截到——断言截图文件落盘即交互证据，无视觉断言（toast 文案
// 由门禁 S3 字面量断言兜住）
async function tap(method, arg, name) {
  // DevTools 长活自动化窗口实测怪癖：默认时长(1500ms)的原生 toast 撑不到 +400ms
  // 截图（四案例差分 ci/tmp-toast-probe.mjs：直调默认时长无 toast、显式 duration
  // 3000 出画），这里 capture 前猴子补丁强制 duration 3000——只影响取证截图，
  // 线上真机默认 1500ms 产品行为不变
  await mini.evaluate((m, a) => {
    const pages = getCurrentPages();
    const pg = pages[pages.length - 1];
    const orig = wx.showToast.bind(wx);
    wx.showToast = (o) => orig(Object.assign({}, o, { duration: 3000 }));
    pg[m](a); // onMarkerTap/onLineTap 同步调用 showToast，补丁即撤
    wx.showToast = orig;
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

  // 微点点名 toast：transit 微点 id = visited.length 起（7 城后第一个微点 id=7）
  await tap("onMarkerTap", { detail: { markerId: 7 } }, "index-transit-toast");

  // 航线段点名 toast：整包下标基线 = 总段数 - 航段数（= _lineBase，辉光+轨迹段数），
  // 传 journeys[0] 的整包下标；若 lineBase 装配错位，这里传的段会落空/错段，截图无 toast
  const d = await (await mini.currentPage()).data();
  await tap("onLineTap", { detail: { lineIndex: d.routes.length - DB.journeys.length } }, "index-linetap-toast");

  await mini.reLaunch("/pages/trip/trip?id=7");
  await new Promise((r) => setTimeout(r, 2500));
  await mini.screenshot({ path: "ci/out/trip7.png" });
  console.log("[OK] trip7 -> ci/out/trip7.png");
} finally {
  await mini.disconnect(); // close() 会关掉自动化窗口（下次 connect 落空），disconnect 只断 ws
}
