// 在两处经度相同的测试标记上比较 label 偏移。
import fs from "node:fs";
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

fs.mkdirSync("ci/out", { recursive: true });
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
