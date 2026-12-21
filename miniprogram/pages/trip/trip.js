const { articles, trips } = require("../../data/articles.js");

// 同一篇内按原始块序寻址。切篇时更换 key，避免复用上篇的 swiper 和原生媒体。
function toSections(blocks, id) {
  const sections = [];
  for (let i = 0; i < blocks.length;) {
    const key = id + "-" + i;
    const blockIdx = i;
    if (blocks[i].t === "img" && blocks[i + 1]?.t === "img") {
      const imgs = [];
      while (blocks[i]?.t === "img") {
        imgs.push({ ...blocks[i], blockIdx: i });
        i++;
      }
      sections.push({ key, blockIdx, t: "gallery", imgs });
    } else {
      sections.push({ ...blocks[i], key, blockIdx });
      i++;
    }
  }
  return sections;
}

Page({
  data: {
    trip: null, next: null, sections: [], showTop: false,
    playing: null, imgFail: {}, galCur: {}
  },

  onLoad(options) {
    const id = String(options.id ?? trips[0]?.id);
    if (!Object.prototype.hasOwnProperty.call(articles, id)) {
      wx.reLaunch({ url: "/pages/index/index" });
      return;
    }
    this.loadTrip(id);
  },

  loadTrip(id) {
    const { blocks, ...trip } = articles[id];
    const idx = trips.findIndex(t => t.id === trip.id);
    const next = trips.length > 1 ? trips[(idx + 1) % trips.length] : null;
    this._gallery = blocks.filter(b => b.t === "img").map(b => b.src);
    wx.setNavigationBarTitle({ title: trip.title });
    this.setData({
      trip, next, sections: toSections(blocks, id),
      playing: null, imgFail: {}, galCur: {}, showTop: false
    });
  },

  goNext(e) {
    const { next } = this.data;
    if (!next || e.currentTarget.dataset.id !== next.id) return;
    this.loadTrip(String(next.id));
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },

  goHome() {
    if (getCurrentPages().length > 1) wx.navigateBack();
    else wx.reLaunch({ url: "/pages/index/index" });
  },

  onPageScroll(e) {
    const showTop = e.scrollTop > 600;
    if (showTop !== this.data.showTop) this.setData({ showTop });
  },
  goTop() {
    wx.pageScrollTo({ scrollTop: 0, duration: 300 });
  },

  previewFig(e) {
    const current = e.currentTarget.dataset.src;
    if (this._gallery.includes(current)) wx.previewImage({ current, urls: this._gallery });
  },
  playVideo(e) {
    const { id, idx } = e.currentTarget.dataset;
    if (id === this.data.trip.id) this.setData({ playing: idx });
  },
  onVideoDone(e) {
    const { id, idx } = e.currentTarget.dataset;
    if (id !== this.data.trip.id || this.data.playing !== idx) return;
    this.setData({ playing: null });
    if (e.type === "error") wx.showToast({ title: "播放失败，点按重试", icon: "none" });
  },

  onImgError(e) {
    const { id, idx } = e.currentTarget.dataset;
    if (id === this.data.trip.id) this.setData({ ["imgFail." + idx]: true });
  },
  retryImg(e) {
    const { id, idx } = e.currentTarget.dataset;
    if (id === this.data.trip.id) this.setData({ ["imgFail." + idx]: false });
  },

  onGalSwipe(e) {
    const { id, gidx } = e.currentTarget.dataset;
    const { current, source } = e.detail;
    const group = this.data.sections[gidx];
    if (!source || id !== this.data.trip.id || !group?.imgs?.[current]) return;
    if (current !== (this.data.galCur[gidx] || 0)) this.setData({ ["galCur." + gidx]: current });
  },

  onShareAppMessage() {
    const { title, id, cover } = this.data.trip;
    return { title, path: "/pages/trip/trip?id=" + id, imageUrl: cover };
  },
  onShareTimeline() {
    const { title, id, cover } = this.data.trip;
    return { title, query: "id=" + id, imageUrl: cover };
  }
});
