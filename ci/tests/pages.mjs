import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { MP, fs, path, vm, DB } from "./helpers.mjs";

function mount(name) {
  const file = path.join(MP, "pages", name, name + ".js");
  const calls = [];
  const wx = { getWindowInfo: () => ({ windowWidth: 390, statusBarHeight: 28 }) };
  for (const api of ["navigateTo", "navigateBack", "reLaunch", "setNavigationBarTitle",
    "pageScrollTo", "showToast", "previewImage"]) {
    wx[api] = args => calls.push([api, args]);
  }
  let page;
  vm.runInNewContext(fs.readFileSync(file, "utf8"), {
    require: createRequire(file), wx, getCurrentPages: () => [page],
    Page: definition => { page = definition; }
  }, { filename: file });
  page.setData = update => {
    for (const [key, value] of Object.entries(update)) {
      const [field, sub] = key.split(".");
      if (sub === undefined) page.data[field] = value;
      else page.data[field][sub] = value;
    }
  };
  const wxml = fs.readFileSync(file.replace(/\.js$/, ".wxml"), "utf8");
  for (const [, method] of wxml.matchAll(/(?:bind|catch):?\w+="(\w+)"/g)) {
    assert.equal(typeof page[method], "function", method);
  }
  return { page, calls, wxml };
}
const tap = dataset => ({ currentTarget: { dataset } });

test("城市名与圆点共用入口，防连点，失败可重试，返回后可再次进入", () => {
  const { page, calls, wxml } = mount("index");
  for (const event of ["markertap", "callouttap", "labeltap"]) {
    assert.ok(wxml.includes("bind" + event + '="onMarkerTap"'));
  }
  page.onLoad();
  page.onShow();
  assert.equal(page.data.routes.length, DB.tracks.length + DB.journeys.length);
  assert.equal(page.data.routes[0].color, "#9c8a72c0");
  assert.ok(Buffer.byteLength(JSON.stringify(page.data)) < 1024 * 1024);
  page.toggleList();
  page.openCity(tap({ id: 0 }));
  page.onMarkerTap({ detail: { markerId: 0 } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].url, "/pages/trip/trip?id=" + DB.visited[0].trip);
  assert.equal(page.data.listOpen, false);
  calls[0][1].fail();
  assert.equal(page.data.listOpen, true);
  page.onMarkerTap({ markerId: 1 });
  assert.equal(calls.at(-1)[0], "navigateTo");
  page.onShow();
  page.onMarkerTap({ detail: { markerId: 0 } });
  assert.equal(calls.at(-1)[1].url, calls[0][1].url);
});

test("经停点与航线提示，背景轨迹不响应", () => {
  const { page, calls } = mount("index");
  page.onLoad();
  assert.ok(fs.readFileSync(path.join(MP, "pages/index/index.wxml"), "utf8").includes('bindpolylinetap="onLineTap"'));
  page.onLineTap({ detail: page.data.routes[0].points[0] });
  page.onLineTap({ detail: { lineIndex: 0 } });
  assert.equal(calls.length, 0);
  page.onLineTap({ detail: { lineIndex: DB.tracks.length } });
  assert.ok(calls[0][1].title.includes(DB.journeys[0].to.name));
  page.onMarkerTap({ detail: { markerId: DB.visited.length } });
  assert.match(calls[1][1].title, /经停/);
  const flight = DB.journeys.findIndex(j => j.mode === "flight");
  const points = page.data.routes[DB.tracks.length + flight].points;
  page.onLineTap({ detail: points[24] });
  assert.ok(calls[2][1].title.includes(DB.journeys[flight].to.name));
  page.onLineTap({ detail: { polylineId: DB.tracks.length } });
  assert.equal(calls[3][1].title, calls[0][1].title);
});

test("每篇只传一份正文，图集有唯一标识，预览按原图序", () => {
  const { page, calls } = mount("trip");
  const keys = new Set();
  for (const { id } of DB.trips) {
    page.onLoad({ id });
    const { sections, trip } = page.data;
    assert.ok(!trip.blocks && !page.data.gallery);
    for (const section of sections) {
      assert.ok(section.key && !keys.has(section.key));
      keys.add(section.key);
    }
    const urls = DB.articles[id].blocks.filter(b => b.t === "img").map(b => b.src);
    const src = urls.at(-1);
    page.previewFig(tap({ src }));
    assert.equal(calls.at(-1)[1].current, src);
    assert.deepEqual(calls.at(-1)[1].urls, urls);
  }
});

test("轮播、播放互斥、失败重试、切篇清理及过期事件", () => {
  const { page, calls } = mount("trip");
  page.onLoad({ id: "5" });
  const gidx = page.data.sections.findIndex(s => s.t === "gallery");
  assert.ok(gidx >= 0);
  const swipe = { ...tap({ id: 5, gidx }), detail: { current: 1, source: "touch" } };
  page.onGalSwipe(swipe);
  assert.equal(page.data.galCur[gidx], 1);
  page.onGalSwipe({ ...swipe, detail: { current: 0, source: "" } });
  assert.equal(page.data.galCur[gidx], 1);
  const first = tap({ id: 5, idx: 0 });
  const second = tap({ id: 5, idx: 2 });
  page.playVideo(first);
  page.playVideo(second);
  page.onVideoDone(first);
  assert.equal(page.data.playing, 2);
  page.onVideoDone({ ...second, type: "error" });
  assert.equal(page.data.playing, null);
  assert.equal(calls.at(-1)[0], "showToast");
  page.onImgError(first);
  assert.equal(page.data.imgFail[0], true);
  page.retryImg(first);
  assert.equal(page.data.imgFail[0], false);
  page.onPageScroll({ scrollTop: 750 });
  assert.equal(page.data.showTop, true);
  const { id } = page.data.next;
  page.goNext(tap({ id }));
  page.goNext(tap({ id }));
  page.onGalSwipe(swipe);
  page.onImgError(first);
  assert.equal(page.data.showTop, false);
  assert.equal(page.data.galCur[gidx], undefined);
  assert.equal(page.data.imgFail[0], undefined);
  assert.equal(page.onShareAppMessage().path, "/pages/trip/trip?id=" + id);
  assert.equal(page.onShareTimeline().query, "id=" + id);
  page.goHome();
  assert.equal(calls.at(-1)[0], "reLaunch");
});

test("无效分享参数退回地图", () => {
  for (const id of ["toString", "__proto__", "999999"]) {
    const { page, calls } = mount("trip");
    page.onLoad({ id });
    assert.equal(calls[0][0], "reLaunch");
  }
});
