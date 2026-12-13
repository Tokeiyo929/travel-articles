const DB = require("../../data/articles.js");
// 原生 map 组件（腾讯地图内核）：真实街道/地形瓦片、拖动缩放、世界环绕全由组件自理。
// 页面只装配数据（map-data.js 纯函数）、处理标记点按与缩放档位切换——
// canvas/手势/瓦片引擎已退役
const { buildMarkers, buildRoutes, buildTrackLines, fitView, shouldShowTracks } = require("./map-data.js");

Page({
  data: {
    cityCount: 0,
    countryCount: 0,
    brandPadTop: 12,
    markers: [],
    routes: [],
    includePoints: [],
    centerLat: 0,
    centerLng: 0
  },
  onLoad() {
    const visited = DB.visited || [];
    this._visited = visited;
    // 航线（事件层）与轨迹（纹理层）拆两份常驻内存：缩放档位切换时 setData
    // 只换 polyline 数组组合，不重复装配
    this._routes = buildRoutes(DB.journeys || []);
    this._tracks = buildTrackLines(DB.tracks || []);
    this._trackOn = false;
    const fit = fitView(visited);
    // 窗口信息一次取齐（getSystemInfoSync 已废弃，官方迁移指南推荐 getWindowInfo）；
    // 极老基础库保底走 getSystemInfoSync
    let win;
    try {
      win = wx.getWindowInfo();
    } catch (e) {
      win = wx.getSystemInfoSync();
    }
    this.setData({
      cityCount: visited.length,
      countryCount: new Set(visited.map((c) => c.country).filter(Boolean)).size,
      // 顶部标题避让状态栏（env(safe-area-inset-top) 部分环境为 0）
      brandPadTop: (win.statusBarHeight || 20) + 6,
      markers: buildMarkers(visited),
      // 首帧全国视野（include-points 兜底）：只装航线网+城市点，轨迹纹理层
      // 等缩放进城市级（scale≥8）由 onRegionChange 浮现——低缩放下 2.5 万点
      // 挤成毛毯与航线缠绕是「看不清」的根因
      routes: this._routes,
      includePoints: fit.includePoints,
      centerLat: fit.center.latitude,
      centerLng: fit.center.longitude
    });
  },
  // 缩放档位切换（regionchange 落定后）：只消费 end（手势/动画落定，begin 阶段
  // 频繁触发），300ms 节流 + getScale 判档 + 与上次档位去重，档位翻转才 setData
  onRegionChange(e) {
    if (!e || e.type !== "end") return;
    const now = Date.now();
    if (this._lastRegion && now - this._lastRegion < 300) return;
    this._lastRegion = now;
    if (!this._mapCtx) this._mapCtx = wx.createMapContext("map", this);
    this._mapCtx.getScale((res) => {
      const show = shouldShowTracks(res && res.scale);
      if (show === this._trackOn) return;
      this._trackOn = show;
      this.setData({ routes: show ? [...this._tracks, ...this._routes] : this._routes });
    });
  },
  // 标记点按：markerId 即 visited 下标。500ms 节流：双击缩放与标记点按并存，
  // 双击第一击也点按，防 navigateTo 双跳
  onMarkerTap(e) {
    if (!this._visited) return;
    const id = e && e.detail && e.detail.markerId != null ? e.detail.markerId : e.markerId;
    const m = this._visited[id];
    if (!m) return;
    const now = Date.now();
    if (this._lastOpen && now - this._lastOpen < 500) return;
    this._lastOpen = now;
    const name = m.name || "此城";
    if (m.trip) {
      wx.navigateTo({ url: `/pages/trip/trip?id=${m.trip}` });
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
