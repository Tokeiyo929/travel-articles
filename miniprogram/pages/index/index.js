const DB = require("../../data/articles.js");
// 原生 map 组件（腾讯地图内核）：真实街道/地形瓦片、拖动缩放、世界环绕全由组件自理。
// 页面只装配数据（map-data.js 纯函数）、处理标记点按——canvas/手势/瓦片引擎与
// 缩放档位联动（真机链路不稳）均已退役
const { buildMarkers, buildTransitMarkers, buildPolylines, journeySegmentAtLine, fitView } = require("./map-data.js");

Page({
  data: {
    cityCount: 0,
    countryCount: 0,
    stayDays: 0,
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
    // 航线区间的折线数组下标基线（轨迹段数，buildPolylines 装配序同源；辉光撤层
    // 后基线只有轨迹）：bindlinetap 回传整包下标，onLineTap 减基线才是 journeys 段
    this._lineBase = (DB.tracks || []).length;
    this._journeys = DB.journeys || [];
    // 窗口信息一次取齐（getSystemInfoSync 已废弃，官方迁移指南推荐 getWindowInfo）；
    // 极老基础库保底走 getSystemInfoSync
    let win;
    try {
      win = wx.getWindowInfo();
    } catch (e) {
      win = wx.getSystemInfoSync();
    }
    // 首帧包络含 journeys 全量几何（fitBounds 完整 geometry 语义——伊斯坦布尔/
    // 莫斯科/迪拜段与 61°N 弧顶、雅加达弧都在 visited 城市包络之外，只并城市点
    // 则航段被屏边裁断）；第三参窗口宽供 fitView 判最小缩放钳制（scale 3 下全量
    // 包络放不下时退到访点框定，见 map-data.js 注释）
    const fit = fitView(visited, DB.journeys || [], win.windowWidth);
    // 经停微点点名（id→城名索引，markertap 渐进披露用）：与 markers 装配同源同份
    this._transit = buildTransitMarkers(DB.journeys || [], visited);
    this.setData({
      cityCount: visited.length,
      countryCount: new Set(visited.map((c) => c.country).filter(Boolean)).size,
      // 停留总天数（footprint-map stats panel 同款标配项）：城市 days 由构建端从
      // 轨迹就近记天产出（点尺寸分级同源数据），这里是同一份天数的行内可见出口
      stayDays: visited.reduce((s, c) => s + (Number(c.days) || 0), 0),
      // 顶部标题避让状态栏（env(safe-area-inset-top) 部分环境为 0）
      brandPadTop: (win.statusBarHeight || 20) + 6,
      // 到访光晕点（id=visited 下标，markertap 查 _visited 导航）+ 经停端点微点
      //（id=visited.length 起，落 _visited 之外 markertap 静默返回——微点只是
      // 航线网端点锚，不开手帖）
      markers: buildMarkers(visited).concat(buildTransitMarkers(DB.journeys || [], visited)),
      // 辉光层（最底，bloom）+ 轨迹纹理层（低透明暖灰走廊，重复路段叠加变深）+
      // 航线事件层在上——缩放档位联动已退役：真机链路不稳导致轨迹整层不可见
      routes: buildPolylines(DB.journeys || [], DB.tracks || []),
      includePoints: fit.includePoints,
      centerLat: fit.center.latitude,
      centerLng: fit.center.longitude
    });
  },
  // 标记点按：markerId 即 visited 下标；visited 落空后按 transit 基线查微点——
  // 经停城不开手帖但点名给反馈（渐进披露，Google Maps POI 小点同款），死点
  // 是交互死角。500ms 节流：双击缩放与标记点按并存，双击第一击也点按，防双跳
  onMarkerTap(e) {
    if (!this._visited) return;
    const id = e && e.detail && e.detail.markerId != null ? e.detail.markerId : e.markerId;
    const m = this._visited[id];
    if (!m) {
      const t = (this._transit || [])[id - this._visited.length];
      if (t) wx.showToast({ title: `${t.name} · 经停`, icon: "none" });
      return;
    }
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
  // 航线点按：bindlinetap 回传整包 polyline 下标，减 _lineBase 落在 journeys 区间
  // 才点名（辉光/轨迹纹理层是背景，点背景不响应）；班次号在位出班次号（数据键
  // no，航班号/车次号同语义——r54 实锤：前版读 j.flight 死键恒空，点名从未出过
  // 班次号），缺位按交通方式兜底——渐进披露闭环（点城出城名·经停，点线出段名），
  // 不导航零节流
  onLineTap(e) {
    if (!this._journeys) return;
    const idx = e && e.detail && e.detail.lineIndex != null ? e.detail.lineIndex : e.lineIndex;
    const j = journeySegmentAtLine(idx, this._lineBase, this._journeys);
    if (!j) return;
    const tag = j.no || (j.mode === "train" ? "列车" : j.mode === "bus" ? "巴士" : "航班");
    wx.showToast({ title: `${tag} · ${j.from.name}—${j.to.name}`, icon: "none" });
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
