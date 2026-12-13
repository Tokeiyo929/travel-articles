// 城市级视野真渲染探针（第 7 轮巡查）：历轮验收全部停在首帧全国视野——辉光层
// （宽 6 8% alpha）、轨迹走廊（宽 2 35% alpha）、微点、标签在「城市级缩放」下的
// 真渲染从未被看过，而用户实际使用正是从全国视野缩进城市看「住过的地方」。本探针
// 用 MapContext.includePoints 把地图推到三处城市级视野（新加坡/新山重叠对、河内
// 到访城、广深港经停群），每处落盘帧 + 实测 region——GLOW_EPS=3000m 的辉光骨架
// 在深缩放下 3000m≈194px 的抽稀误差会不会显形成折角，就是本轮最该回答的问题。
// 视野锚点从 ci/out/markers.json 取真实装配坐标（单源，不在探针里复制城市表）。
// 前置：node ci/probe-region.mjs 先跑过一次（markers.json 已落盘）；自动化窗口先
// 手动起（配方同 shot.mjs 头注释）：cli.bat auto --project ... --auto-port 9420
// 用法：node ci/probe-cityview.mjs
import automator from "miniprogram-automator";
import fs from "node:fs";

const markers = JSON.parse(fs.readFileSync("ci/out/markers.json", "utf-8"));
const nameOf = (m) => {
  if (m.name) return m.name;
  for (const key of ["callout", "label"]) {
    const c = (m[key] || {}).content || "";
    if (c) return c.split(" · ")[0];
  }
  return "";
};
const byName = (name) => {
  const m = markers.find((x) => nameOf(x) === name);
  if (!m) throw new Error(`marker 不在装配里: ${name}`);
  return [m.latitude, m.longitude];
};

// 三处城市级视野：重叠对（新加坡/新山——重叠点点击歧义靠缩放解决的承诺兑现处）、
// 到访城（河内——走廊+辉光最密处）、经停群（广深港——三微点+航线弧交汇处）
const VIEWS = [
  ["sg", ["新加坡", "新山"]],
  ["hanoi", ["河内"]],
  ["gz", ["广州", "深圳", "香港"]]
];

const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
try {
  const page = await mini.reLaunch("/pages/index/index");
  await new Promise((r) => setTimeout(r, 4000));
  for (const [key, names] of VIEWS) {
    const pts = names.map(byName).map(([lat, lng]) => ({ latitude: lat, longitude: lng }));
    // 目标城市紧包 + 20% 外扩：单点退最小 0.05° 盒（河内压到 px/°≈7000 的深缩放），
    // 压出城市级高缩放
    const lats = pts.map((p) => p.latitude);
    const lngs = pts.map((p) => p.longitude);
    const dLat = Math.max((Math.max(...lats) - Math.min(...lats)) * 1.2, 0.05);
    const dLng = Math.max((Math.max(...lngs) - Math.min(...lngs)) * 1.2, 0.05);
    const cLat = (Math.max(...lats) + Math.min(...lats)) / 2;
    const cLng = (Math.max(...lngs) + Math.min(...lngs)) / 2;
    const box = [
      { latitude: cLat - dLat / 2, longitude: cLng - dLng / 2 },
      { latitude: cLat + dLat / 2, longitude: cLng + dLng / 2 }
    ];
    // 命令式 MapContext.includePoints 在自动化窗口静默失效（getRegion 三帧全原值
    // 实锤），改走声明式通道：include-points 属性值变更触发组件重新 fit，与首帧
    // 同机制，setData 即生效
    await page.setData({ includePoints: box });
    await new Promise((r) => setTimeout(r, 3000));
    // 实测 region 落盘（census 投影锚点 + 目检对账，data 通道读回同 probe-region 配方）
    await mini.evaluate((k) => {
      wx.createMapContext("map").getRegion({
        success: (r) => getCurrentPages().pop().setData({ _dbg: { key: k, region: r } })
      });
      return "kicked";
    }, key);
    let region = null;
    for (let i = 0; i < 15 && !region; i++) {
      await new Promise((r) => setTimeout(r, 300));
      const d = await page.data();
      if (d._dbg && d._dbg.key === key) region = d._dbg.region;
    }
    fs.writeFileSync(`ci/out/region-city-${key}.json`, JSON.stringify(region));
    await mini.screenshot({ path: `ci/out/city-${key}.png` });
    console.log(`[OK] ${key}:`, JSON.stringify(region));
  }
} finally {
  await mini.disconnect();
}
