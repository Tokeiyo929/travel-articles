const DB = require("../../data/articles.js");
// 原生 map 组件（腾讯地图内核）：真实街道/地形瓦片、拖动缩放、世界环绕全由组件自理。
// 页面只装配数据（map-data.js 纯函数）与处理标记点按——canvas/手势/瓦片引擎已退役
const { buildMarkers, buildPolylines, fitView } = require("./map-data.js");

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
      // 轨迹（trackpoints 实际足迹，虚线垫底）+ 航线（大圆弧，上层）
      routes: buildPolylines(DB.journeys || [], DB.tracks || []),
      includePoints: fit.includePoints,
      centerLat: fit.center.latitude,
      centerLng: fit.center.longitude
    });
  },
  onReady() {
    // 地图上下文供「回到足迹」重适配城市包围盒（组件手势自理，页面不再驱动帧）
    this._mapCtx = wx.createMapContext("map");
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
  // 回到足迹：重适配城市包围盒（padding 四周留白避免城市贴边）
  onHomeTap() {
    if (!this._mapCtx || !this._visited) return;
    this._mapCtx.includePoints({
      points: this._visited.map((c) => ({ latitude: c.lat, longitude: c.lng })),
      padding: [80, 40, 80, 40]
    });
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
