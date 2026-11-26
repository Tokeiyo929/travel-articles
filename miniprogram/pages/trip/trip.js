const DB = require("../../data/articles.js");

Page({
  data: {
    trip: null,
    // 点按播放挂载表（块索引→true=已挂 video）：video 是原生组件，游记同屏最多
    // 5 个视频，全量挂载=5 个媒体上下文——零挂载起手，占位图点按才挂并自动播放
    playing: {}
  },
  onLoad(options) {
    const trip = DB.articles[String(options.id || "1")];
    if (!trip) {
      wx.reLaunch({ url: "/pages/index/index" });
      return;
    }
    wx.setNavigationBarTitle({ title: trip.title });
    this.setData({ trip });
  },
  // 占位图点按 → 挂载 video 自动播放（bindtap 自带 data-idx）
  playVideo(e) {
    const idx = e.currentTarget.dataset.idx;
    if (idx === undefined || idx === null) return;
    this.setData({ ["playing." + idx]: true });
  },
  // 播完/出错 → 卸载 video 回占位（ended/error 共用；出错留占位图可重试点按）
  onVideoDone(e) {
    const idx = e.currentTarget.dataset.idx;
    if (idx === undefined || idx === null) return;
    this.setData({ ["playing." + idx]: false });
  },

  onShareAppMessage() {
    const trip = this.data.trip;
    return {
      title: trip.title,
      imageUrl: trip.cover
    };
  }
});
