// 地图页/trip 页真渲染截图验收（miniprogram-automator，微信开发者工具自动化端口）：
// 历轮像素级改动（点分级/标签 anchorX/错位分派）的「核 v1」全是静态门禁文字推理，
// 这里补一张真实渲染首帧。自动化窗口须先手动起（automator 内部 spawn cli.bat 在
// Node>=18.20 因 .bat 强制 shell:true 会 EINVAL，launch 直连必挂）：
//   "D:/Tencent/微信web开发者工具/cli.bat" auto --project D:/GitHub/travel-articles/miniprogram --auto-port 9420
// 用法：node ci/shot.mjs
import automator from "miniprogram-automator";

const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
try {
  const page = await mini.reLaunch("/pages/index/index");
  await new Promise((r) => setTimeout(r, 4000)); // 地图瓦片/标记渲染落定
  await mini.screenshot({ path: "ci/out/index-first-frame.png" });
  console.log("[OK] index first frame -> ci/out/index-first-frame.png");
  console.log("page path:", page.path, "| data.markers:", (await page.data()).markers.length);

  await mini.reLaunch("/pages/trip/trip?id=7");
  await new Promise((r) => setTimeout(r, 2500));
  await mini.screenshot({ path: "ci/out/trip7.png" });
  console.log("[OK] trip7 -> ci/out/trip7.png");
} finally {
  await mini.close();
}
