const { visited, journeys, tracks } = require("../../data/atlas.js");
const {
  buildMarkers, buildTransitMarkers, buildRoutes, buildTrackLines, nearestLine, journeySegmentAtLine, fitView
} = require("./map-data.js");

Page({
  data: {
    cityCount: visited.length,
    countryCount: new Set(visited.map(c => c.country).filter(Boolean)).size,
    stayDays: visited.reduce((sum, c) => sum + c.days, 0),
    cities: visited.map((c, id) => ({ name: c.name, id })).filter(c => visited[c.id].trip),
    brandPadTop: 12,
    listOpen: false,
    markers: [], routes: [], includePoints: [], centerLat: 0, centerLng: 0
  },

  onLoad() {
    const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    const routes = buildRoutes(journeys);
    const fit = fitView(visited, routes, win.windowWidth);
    this._transit = buildTransitMarkers(journeys, visited);
    this.setData({
      brandPadTop: (win.statusBarHeight || 20) + 6,
      markers: buildMarkers(visited).concat(this._transit),
      routes: buildTrackLines(tracks).concat(routes),
      includePoints: fit.includePoints,
      centerLat: fit.center.latitude,
      centerLng: fit.center.longitude
    });
  },

  onShow() {
    this._opening = false;
  },

  toggleList() {
    this.setData({ listOpen: !this.data.listOpen });
  },

  openCity(e) {
    this.openMarker(e.currentTarget.dataset.id);
  },

  onMarkerTap(e) {
    this.openMarker(e.detail?.markerId ?? e.markerId);
  },

  openMarker(id) {
    if (this._opening || !Number.isInteger(id)) return;
    const city = visited[id];
    if (!city) {
      const transit = this._transit[id - visited.length];
      if (transit) wx.showToast({ title: transit.name + " · 经停", icon: "none" });
      return;
    }
    if (!city.trip) {
      wx.showToast({ title: city.name + " · 手帖未至", icon: "none" });
      return;
    }
    this._opening = true;
    const fromList = this.data.listOpen;
    if (fromList) this.setData({ listOpen: false });
    wx.navigateTo({
      url: "/pages/trip/trip?id=" + city.trip,
      fail: () => {
        this._opening = false;
        if (fromList) this.setData({ listOpen: true });
        wx.showToast({ title: "打开失败，请重试", icon: "none" });
      }
    });
  },

  onLineTap(e) {
    const detail = e.detail || e;
    const idx = Number.isFinite(detail.latitude) && Number.isFinite(detail.longitude)
      ? nearestLine(detail, this.data.routes)
      : detail.polylineId ?? detail.lineIndex;
    const j = journeySegmentAtLine(idx, tracks.length, journeys);
    if (!j) return;
    const tag = j.no || (j.mode === "train" ? "列车" : j.mode === "bus" ? "巴士" : "航班");
    wx.showToast({ title: tag + " · " + j.from.name + "—" + j.to.name, icon: "none" });
  },

  onShareAppMessage() {
    return { title: "山河手帖 · 到过 " + visited.length + " 座城市的旅行手帖" };
  },
  onShareTimeline() {
    return this.onShareAppMessage();
  }
});
