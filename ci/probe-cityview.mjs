// 城市级视野真渲染探针（第 7 轮巡查起源，第 10 轮扩到八处、第 11 轮补上海九处）：历轮验收曾全部停在
// 首帧全国视野——微点、标签、轨迹走廊、航线在「城市级缩放」下的真渲染从未被看过，
// 而用户实际使用正是从全国视野缩进城市看「住过的地方」。本探针用声明式 include-points
// setData 通道（MapContext.includePoints 命令式在自动化窗口静默失效，见下方注释）
// 把地图推到 VIEWS 表的八处城市级视野，每处落盘帧 + 实测 region，逐帧目检 +
// probe_marker_census.py 逐点投影对账——城市级视野的逐项找缺口底座。辉光层的深缩放
// 显形问题已于第 8 轮差分实帧定案整层撤除，层归属差分职责由 probe-glow-toggle.mjs
// 接棒保留。视野锚点从 ci/out/markers.json 取真实装配坐标（单源，不在探针里复制城市表）。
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

// 城市级视野表（第 10 轮扩展到 8 处、第 11 轮补上海 9 处）：重叠对（新加坡/新山——
// 重叠点点击歧义靠缩放解决的承诺兑现处）、到访城（河内/东京/大阪/金边/符拉迪沃斯
// 托克——7 到访城全覆盖，前三处第 7 轮、后四城第 10 轮）、经停群（广深港——三微点+
// 航线弧交汇处）、经停微点城（雅加达——journeys 弧线端点微点的城市级渲染从未看过，
// 12px 微点无走廊无标签的城市级帧；上海——trip4 补录三段后的新经停微点城，东京→
// 上海弧端点+虹桥轨迹走廊距市区 18km 不入城市中心帧，弧端与走廊不汇聚的第 11 轮
// 定案帧，防未来轮次当鬼路/缺口重查）
const VIEWS = [
  ["sg", ["新加坡", "新山"]],
  ["hanoi", ["河内"]],
  ["gz", ["广州", "深圳", "香港"]],
  ["tokyo", ["东京"]],
  ["osaka", ["大阪"]],
  ["phnom-penh", ["金边"]],
  ["vladivostok", ["符拉迪沃斯托克"]],
  ["jakarta", ["雅加达"]],
  ["shanghai", ["上海"]]
];
// argv 键列表（逗号分隔，缺省全跑）：单键复跑不用等 9 帧全重拍
const wanted = (process.argv[2] || "").split(",").filter(Boolean);
const views = wanted.length ? VIEWS.filter(([k]) => wanted.includes(k)) : VIEWS;
if (wanted.length && views.length !== wanted.length) {
  throw new Error(`视野键不存在: ${wanted.filter((k) => !VIEWS.some(([v]) => v === k)).join(",")}`);
}

const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
try {
  const page = await mini.reLaunch("/pages/index/index");
  await new Promise((r) => setTimeout(r, 4000));
  for (const [key, names] of views) {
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
