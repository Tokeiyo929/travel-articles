const DB = require("../../data/articles.js");

// 边界与夹取（与 mapGesture.wxs 同一套数学，逻辑层算初始视图，WXS 接管后由它维护）
function boundsOf(s, mapW, mapH, areaW, areaH) {
  const maxX = mapW * s - areaW;
  const maxY = mapH * s - areaH;
  return {
    x: maxX > 0 ? [-maxX, 0] : [-maxX / 2, -maxX / 2],
    y: maxY > 0 ? [-maxY, 0] : [-maxY / 2, -maxY / 2]
  };
}
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

Page({
  data: {
    visited: [],
    cityCount: 0,
    countryCount: 0,
    routesSrc: "",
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
    initTx: 0,
    initTy: 0,
    initS: 1,
    brandPadTop: 12
  },
  onLoad() {
    const visited = DB.visited || [];
    const sys = wx.getSystemInfoSync();
    const areaW = sys.windowWidth;
    const areaH = sys.windowHeight;
    // 放大版地图：宽 = 屏宽 2.4 倍（等距圆柱 2:1）
    const mapW = Math.round(areaW * 2.4);
    const mapH = Math.round(mapW / 2);

    // 足迹区中心（无足迹时退回欧亚大陆腹地）
    let fx = 0.5, fy = 0.35;
    if (visited.length) {
      fx = visited.reduce((s, c) => s + c.x, 0) / visited.length / 100;
      fy = visited.reduce((s, c) => s + c.y, 0) / visited.length / 100;
    }

    // 初始 cover 铺满 + 对准足迹中心
    const s0 = Math.max(areaW / mapW, areaH / mapH);
    const b0 = boundsOf(s0, mapW, mapH, areaW, areaH);
    const tx0 = clamp(-(fx * mapW * s0 - areaW / 2), b0.x[0], b0.x[1]);
    const ty0 = clamp(-(fy * mapH * s0 - areaH / 2), b0.y[0], b0.y[1]);

    // 顶部标题避让状态栏（env(safe-area-inset-top) 部分环境为 0）
    let brandPadTop = 12;
    try {
      const win = wx.getWindowInfo ? wx.getWindowInfo() : sys;
      brandPadTop = (win.statusBarHeight || 20) + 6;
    } catch (e) { /* 保底 12 */ }

    this.setData({
      visited,
      cityCount: visited.length,
      countryCount: new Set(visited.map((c) => c.country).filter(Boolean)).size,
      routesSrc: DB.routesSvg || "",
      mapW,
      mapH,
      areaW,
      areaH,
      initS: s0,
      initTx: tx0,
      initTy: ty0,
      initTf: `translate3d(${tx0}px,${ty0}px,0) scale(${s0})`,
      // em 反缩放基准：1em = 14/s0 px（标记内尺寸全用 em，屏幕尺寸恒定）
      initMarkersFont: (14 / s0).toFixed(3) + "px",
      brandPadTop
    });
  },
  // WXS 探针：回传手势引擎内部状态（automator 自测用）
  onWxsTouch(e) {
    this.setData({ wxsProbe: e || "?" });
  },
  // 点城市标记（WXS 手势层不拦截 tap）：有手帖进游记，没有则提示
  // 500ms 节流：双击缩放与标记点按并存，防 navigateTo 双跳
  openCity(e) {
    const now = Date.now();
    if (this._lastOpen && now - this._lastOpen < 500) return;
    this._lastOpen = now;
    const trip = e.currentTarget.dataset.trip;
    const name = e.currentTarget.dataset.name || "此城";
    if (trip) {
      wx.navigateTo({ url: `/pages/trip/trip?id=${trip}` });
    } else {
      wx.showToast({ title: `${name} · 手帖未至`, icon: "none" });
    }
  }
});
