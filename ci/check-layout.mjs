// 运行前在微信开发者工具中启动自动化，见 README。
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import automator from "miniprogram-automator";
import atlas from "../miniprogram/data/atlas.js";
import db from "../miniprogram/data/articles.js";

const port = process.env.WXAUTO_PORT || 9420;
const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:" + port });

async function until(read, description) {
  for (let i = 0; i < 40; i++) {
    const value = await read();
    if (value) return value;
    await wait(250);
  }
  throw new Error("等待超时 " + description);
}

async function current(path) {
  return until(async () => {
    const page = await mini.currentPage();
    return page?.path === path && page;
  }, path);
}

try {
  const home = await mini.reLaunch("/pages/index/index");
  const map = await until(() => home.$("#map"), "地图");
  const size = await map.size();
  assert.deepEqual(size, await (await home.$(".page")).size());
  const markers = await home.data("markers");
  assert.ok(markers.length >= atlas.visited.length);
  await (await home.$(".list-toggle")).tap();
  await until(() => home.$(".city"), "城市列表");
  const cities = await home.$$(".city");
  const entries = atlas.visited.filter(c => c.trip);
  assert.equal(cities.length, entries.length);
  const city = entries.length - 1;
  assert.ok((await cities[city].text()).includes(entries[city].name));
  await cities[city].tap();
  const page = await current("pages/trip/trip");
  const trip = db.articles[entries[city].trip];
  await until(() => page.$(".head-title"), "标题");
  assert.equal(await (await page.$(".head-title")).text(), trip.title);
  assert.equal((await page.$$(".para")).length, trip.blocks.filter(b => b.t === "p").length);
  const next = await page.data("next");
  await (await page.$(".next-card")).tap();
  await until(async () => (await page.data("trip")).id === next.id, "下一篇");
  assert.equal(await (await page.$(".head-title")).text(), next.title);
  const share = await mini.evaluate(() => getCurrentPages().pop().onShareAppMessage());
  assert.equal(share.path, "/pages/trip/trip?id=" + next.id);
  await (await page.$(".kicker")).tap();
  const back = await current("pages/index/index");
  await until(async () => !(await back.data("listOpen")), "关闭城市列表");
  console.log("微信开发者工具通过：地图、列表选城、阅读、切篇、分享路径、返回地图");
} finally {
  await mini.disconnect();
}
