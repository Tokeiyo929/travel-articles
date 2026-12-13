// <map> 真实可视 region/scale 实测（getRegion/getScale→setData 落页面 data，data 通道读回）：
// include-points 只是请求，组件按瓦片金字塔取整 + 最小缩放钳制后真实 region 可能两样——
// 视口级改动的验收要用这张实测底片对拍（2026-12-13 首帧钳制轮的取证配方）。
// 自动化窗口先手动起（配方同 shot.mjs 头注释）：cli.bat auto --project ... --auto-port 9420
// 用法：node ci/probe-region.mjs
import automator from "miniprogram-automator";

const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
try {
  const page = await mini.reLaunch("/pages/index/index");
  await new Promise((r) => setTimeout(r, 4000));
  await mini.evaluate(() => {
    wx.createMapContext("map").getRegion({
      success: (r) => {
        getCurrentPages().pop().setData({ _dbg: r });
      }
    });
    return "kicked";
  });
  let region = null;
  for (let i = 0; i < 15 && !region; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const d = await page.data();
    if (d._dbg) region = d._dbg;
  }
  console.log("region:", JSON.stringify(region));
  // 顺带取 scale（可选失败）
  await mini.evaluate(() => {
    wx.createMapContext("map").getScale({
      success: (r) => {
        getCurrentPages().pop().setData({ _dbgScale: r });
      }
    });
  });
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const d = await page.data();
    if (d._dbgScale) { console.log("scale:", d._dbgScale); break; }
  }
} finally {
  await mini.disconnect();
}
