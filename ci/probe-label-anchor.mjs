// label anchorX 真渲染语义探针：微信文档页面截断取不到 marker label anchorX 定义，
// 首帧截图对拍实锤「新加坡 below-label 盒相对 marker 左偏恰好一个 labelHalfWidth」
// 后，用两个锚点不同的测试 marker 分离语义——
//   id=900 anchorX=0    ：若语义=盒左上角偏移→盒左端贴 markerX；
//                         若语义=盒中心偏移→盒中心对 markerX（居中）
//   id=901 anchorX=-33  ：60px 宽内容半宽 33；若=左上角→盒居中于点下；
//                         若=中心→盒明显左偏 33px
// 两测试点互相印证（id=900 与 id=901 的盒相对各自点的水平关系决定语义归谁）。
// 自动化窗口先手动起（配方同 shot.mjs 头注释）：cli.bat auto --project ... --auto-port 9420
// 用法：node ci/probe-label-anchor.mjs
import automator from "miniprogram-automator";

const mk = (id, lat, anchorX) => ({
  id,
  latitude: lat,
  longitude: 121,
  iconPath: "/assets/marker-dot.png",
  width: 24,
  height: 24,
  anchor: { x: 0.5, y: 0.5 },
  label: {
    content: "AAAAAAAAAA", // 10×ASCII 6px + padding 6 = 66px 盒，半宽 33
    color: "#2c2620",
    bgColor: "#fffdf8ff",
    borderWidth: 0,
    borderRadius: 3,
    padding: 3,
    fontSize: 10,
    textAlign: "center",
    anchorX,
    anchorY: 18
  }
});

const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
try {
  const page = await mini.reLaunch("/pages/index/index");
  await new Promise((r) => setTimeout(r, 4000));
  const d = await page.data();
  await page.setData({
    markers: [...d.markers, mk(900, 18, 0), mk(901, 10, -33)]
  });
  await new Promise((r) => setTimeout(r, 1500));
  await mini.screenshot({ path: "ci/out/label-anchor-probe.png" });
  console.log("[OK] label-anchor probe -> ci/out/label-anchor-probe.png");
} finally {
  await mini.disconnect();
}
