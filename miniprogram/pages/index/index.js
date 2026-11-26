const DB = require("../../data/articles.js");
// 逻辑与渲染分离的唯一真源：bounds/淡化分带/初始视图/标记字号全在 map-logic.js
// （手势 wxs require 的是本文件逐字节复制出的 map-logic.wxs，ci/test-map.mjs 断言一致）
const logic = require("./map-logic.js");

Page({
  data: {
    visited: [],
    cityCount: 0,
    countryCount: 0,
    mapW: 0,
    mapH: 0,
    areaW: 0,
    areaH: 0,
    // 初始视图（onLoad 算好即渲染，不依赖首次触摸）：
    // cover 缩放铺满全屏 + 对准足迹区中心
    initTf: "",
    initMarkersFont: "",
    // LOD 初始不透明度（s0≈1.8 概览带：航线全显、细节层隐藏）
    initRoutesOpacity: "1",
    initDetailOpacity: "0",
    // L2 细节层瓦片挂载清单（regionTiles 产物，onMapSettle 手势落位后更新；
    // k=i:j 稳定 key 复用 DOM=keepBuffer 等价）。初始空=细节层 s<2.25 不挂
    tiles: [],
    // 瓦片淡入（Leaflet GridLayer fadeAnimation 同构）：新挂载 opacity 0，bindload
    // 置位后过渡到 1；onMapSettle 裁剪 tileOn 到新清单键集=未变瓦片不重播不闪
    tileOn: {},
    initTx: 0,
    initTy: 0,
    initS: 1,
    brandPadTop: 12,
    // WXS 探针开关（v14 设计）：默认关=生产零 onWxsTouch 桥调用；联调/回归用
    // page.setData({debug:true}) 临时打开，下次 touchstart 缓存进 st.debug 生效
    debug: false
  },
  onLoad() {
    const visited = DB.visited || [];
    // 窗口信息一次取齐（getSystemInfoSync 已废弃，官方迁移指南推荐 getWindowInfo）；
    // 极老基础库保底走 getSystemInfoSync
    let areaW, areaH, statusBarHeight;
    try {
      const win = wx.getWindowInfo();
      areaW = win.windowWidth;
      areaH = win.windowHeight;
      statusBarHeight = win.statusBarHeight;
    } catch (e) {
      const sys = wx.getSystemInfoSync();
      areaW = sys.windowWidth;
      areaH = sys.windowHeight;
      statusBarHeight = sys.statusBarHeight;
    }
    // 放大版地图：宽 = 屏宽 2.4 倍（等距圆柱 2:1）
    const mapW = Math.round(areaW * 2.4);
    const mapH = Math.round(mapW / 2);

    // 初始视图：cover 铺满 + 对准足迹中心（公式全在 map-logic.js）
    const v0 = logic.initialView(visited, mapW, mapH, areaW, areaH);
    const s0 = v0.s0;
    const tx0 = v0.tx;
    const ty0 = v0.ty;

    // 顶部标题避让状态栏（env(safe-area-inset-top) 部分环境为 0）
    const brandPadTop = (statusBarHeight || 20) + 6;

    this.setData({
      visited,
      cityCount: visited.length,
      countryCount: new Set(visited.map((c) => c.country).filter(Boolean)).size,
      mapW,
      mapH,
      areaW,
      areaH,
      initS: s0,
      initTx: tx0,
      initTy: ty0,
      initTf: `translate3d(${tx0}px,${ty0}px,0) scale(${s0})`,
      // 标记字号同出 logic（标记内尺寸全用 em，屏幕尺寸恒定）
      initMarkersFont: logic.markerFont(s0),
      brandPadTop
    });
  },
  // WXS 探针：回传手势引擎内部状态（真机/联调取证用，无需开发者工具）
  onWxsTouch(e) {
    this.setData({ wxsProbe: e || "?" });
  },
  // 瓦片挂载清单更新（WXS 三挂点每 settle 路径上报：startAnim 目标值/fling 实际
  // 终值/touchcancel 落位，Leaflet GridLayer setView 语义——END 后算一次，不进
  // 每帧路径）。tilesEqual 去重：清单不变跳过 setData，已挂 image 不重载不闪。
  // tileOn 裁剪到新清单键集：清单中已有键保 true 不重播（keepBuffer 平滑），
  // 出区清空键=回程重新挂载重播淡入
  onMapSettle(e) {
    if (!e || !this.data.mapW) return;
    const tiles = logic.regionTiles(e.tx, e.ty, e.s, this.data.areaW, this.data.areaH, this.data.mapW, this.data.mapH);
    if (logic.tilesEqual(tiles, this.data.tiles)) return;
    const on = {};
    for (let i = 0; i < tiles.length; i++) {
      if (this.data.tileOn[tiles[i].k]) on[tiles[i].k] = true;
    }
    this.setData({ tiles, tileOn: on });
  },
  // 瓦片位图解码完成：opacity 0→1 过渡（bindload 每片一次，END 后低频路径）；
  // 整体对象替换而非 setData 路径键——k 含冒号，路径写法有歧义风险
  onTileLoad(e) {
    const k = e && e.currentTarget && e.currentTarget.dataset.k;
    if (!k) return;
    const on = Object.assign({}, this.data.tileOn);
    on[k] = true;
    this.setData({ tileOn: on });
  },
  // 点城市标记（WXS 手势层裁决 tap slop 后回传 payload：拖动/捏合起手落在标记上不算点按）：
  // 有手帖进游记，没有则提示。500ms 节流：双击缩放与标记点按并存，防 navigateTo 双跳
  openCity(payload) {
    const now = Date.now();
    if (this._lastOpen && now - this._lastOpen < 500) return;
    this._lastOpen = now;
    const trip = payload && payload.trip;
    const name = (payload && payload.name) || "此城";
    if (trip) {
      wx.navigateTo({ url: `/pages/trip/trip?id=${trip}` });
    } else {
      wx.showToast({ title: `${name} · 手帖未至`, icon: "none" });
    }
  },
  // 分享卡片（内容型小程序标配）：无声明时转发卡=默认截图+小程序名，无品牌语境；
  // 文案带 cityCount 动态数字。imageUrl 省略=当前页截图，地图页截图天然是分享图
  onShareAppMessage() {
    return {
      title: `山河手帖 · 到过 ${this.data.cityCount} 座城市的旅行手帖`
    };
  },
  onShareTimeline() {
    return {
      title: `山河手帖 · 到过 ${this.data.cityCount} 座城市的旅行手帖`
    };
  }
});
