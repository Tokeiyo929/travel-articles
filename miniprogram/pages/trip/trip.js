const DB = require("../../data/articles.js");

// 相邻 img 块合并为横滑图集（微信图集交互惯例：swiper+计数徽标，同场景连拍
// 收拢一组）。video 不入组：video 是原生组件，swiper-item 内嵌原生 video 同层
// 渲染层级有坑（点播挂载/自动播放受影响），相邻视频对保持纵向各自点播。
// article 数据正本不动（build.js 产物），loadTrip 运行时派生 view model；
// blockIdx 透传原块序——imgFail/playing 挂载表都按块 index 寻址
function toSections(blocks) {
  const sections = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (b.t === "img" && blocks[i + 1] && blocks[i + 1].t === "img") {
      const imgs = [];
      while (i < blocks.length && blocks[i].t === "img") {
        imgs.push({ src: blocks[i].src, alt: blocks[i].alt || "", blockIdx: i });
        i++;
      }
      sections.push({ t: "gallery", imgs });
    } else {
      sections.push(Object.assign({}, b, { blockIdx: i }));
      i++;
    }
  }
  return sections;
}

Page({
  data: {
    trip: null,
    // 点按播放挂载表（块索引→true=已挂 video）：video 是原生组件，游记同屏最多
    // 5 个视频，全量挂载=5 个媒体上下文——零挂载起手，占位图点按才挂并自动播放
    playing: {},
    // 图集预览（wx.previewImage 微信官方标配）：本篇全部 img 块按序 src，
    // onLoad 预收集，tap 时只定位 current 不重遍历 blocks
    gallery: [],
    // 图片加载失败挂载表（块 index→true）：图源是 GitHub Pages 国内访问不稳，
    // binderror 落失败占位、点按重试（重挂 image 重新请求，与 video 点播同语法）
    imgFail: {},
    // 文末「下一篇」卡（内容型小程序标配，消除死胡同）：trips 数组序环形 +1
    next: null,
    // 回顶浮钮（公众号文章页/TDesign BackTop 惯例）：滚过一屏才浮出——长游记
    // 滚到文末回文头没有手段（返回离开页面，goNext 只在换篇时回顶）
    showTop: false,
    // 横滑图集当前页（section 序→子图序）：onGalSwipe 写入，计数徽标与图注取值用
    galCur: {},
    // 渲染用块流（loadTrip 派生）：相邻 img 合并成 gallery section，其余透传
    sections: []
  },
  onLoad(options) {
    // 朋友圈分享卡点开按 path?query 冷启动落地，query 必须带回真实 id——
    // onLoad 兜底 "1" 会把分享出去的游记错落成第一篇
    const id = String(options.id || "1");
    if (!DB.articles[id]) {
      wx.reLaunch({ url: "/pages/index/index" });
      return;
    }
    this.loadTrip(id);
  },
  // 装载一篇（onLoad 冷启动与文末「下一篇」共用）：标题栏/分享 id/gallery 全同步，
  // playing 整体清空——上篇视频若在播，切篇必须卸载（wx:if 重渲染回占位）
  loadTrip(id) {
    this._tripId = id;
    const trip = DB.articles[id];
    // 下一篇按 trips 数组序环形 +1（顺序真源是数组，不依赖 articles 键序）；
    // idx<0 只在数据校验破防时出现，next=null 隐藏卡片
    const trips = DB.trips || [];
    const idx = trips.findIndex((t) => String(t.id) === id);
    const next = idx >= 0 ? trips[(idx + 1) % trips.length] : null;
    wx.setNavigationBarTitle({ title: trip.title });
    this.setData({
      trip,
      next,
      playing: {},
      imgFail: {},
      galCur: {},
      sections: toSections(trip.blocks),
      gallery: trip.blocks.filter((b) => b.t === "img").map((b) => b.src)
    });
  },
  // 文末下一篇：就地换数据不重载页面（redirectTo 闪白、navigateTo 无限堆栈），
  // 回顶与换篇并行——loadTrip 内标题栏/分享 id/playing 清空全同步
  goNext() {
    const next = this.data.next;
    if (!next) return;
    wx.pageScrollTo({ scrollTop: 0, duration: 300 });
    this.loadTrip(String(next.id));
  },
  // 品牌名回首页（logo 回首页惯例）：栈里有首页（navigateTo 正常流）走返回，
  // 分享卡冷启动落地栈里没有首页（栈长 1）走 reLaunch——两种来源都能逛地图
  goHome() {
    if (getCurrentPages().length > 1) {
      wx.navigateBack();
    } else {
      wx.reLaunch({ url: "/pages/index/index" });
    }
  },
  // 回顶浮钮显隐（onPageScroll 滚动高频回调：状态翻转才 setData，滚动每帧
  // setData 会卡列表渲染——惯例防抖法）。阈值 600≈一屏视口，滚过一屏才浮出
  onPageScroll(e) {
    const show = e.scrollTop > 600;
    if (show !== this.data.showTop) this.setData({ showTop: show });
  },
  // 点浮钮回顶：与 goNext 换篇回顶同款 pageScrollTo 平滑滚动，showTop 由
  // onPageScroll 在滚动到顶时自然归 false（浮钮自行隐去）
  goTop() {
    wx.pageScrollTo({ scrollTop: 0, duration: 300 });
  },
  // 点图全屏预览：原生自带双指缩放/左右滑动/保存。current 用 dataset.src 直接
  // 定位（块 index ≠ gallery index，src 是预览层唯一稳定键）
  previewFig(e) {
    const cur = e.currentTarget.dataset.src;
    if (!cur) return;
    wx.previewImage({ current: cur, urls: this.data.gallery });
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
  // 图片加载失败 → 失败占位（点按重试）；重试=置 false 重挂 image 重新请求
  onImgError(e) {
    const idx = e.currentTarget.dataset.idx;
    if (idx === undefined || idx === null) return;
    this.setData({ ["imgFail." + idx]: true });
  },
  retryImg(e) {
    const idx = e.currentTarget.dataset.idx;
    if (idx === undefined || idx === null) return;
    this.setData({ ["imgFail." + idx]: false });
  },
  // 图集横滑计数：swiper change 只在人手滑动时触发（低频，无需防抖），
  // key=section 序（wx:for index）；计数徽标与图注随 current 切换
  onGalSwipe(e) {
    const gi = e.currentTarget.dataset.gidx;
    if (gi === undefined || gi === null) return;
    this.setData({ ["galCur." + gi]: e.detail.current });
  },

  onShareAppMessage() {
    const trip = this.data.trip;
    return {
      title: trip.title,
      // path 必须显式带当前 _tripId：微信默认 path 取页面原始 onLoad query，
      // goNext 就地换数据后原始 query 不变——转发出去会标题新篇、落地旧篇；
      // 朋友圈通道 onShareTimeline 的 query 已同源 _tripId，两条分享通道对称
      path: "/pages/trip/trip?id=" + this._tripId,
      imageUrl: trip.cover
    };
  },
  // 分享朋友圈（基础库 2.11.3+）：卡片点开落地 path?query，query 必须带 id；
  // imageUrl 1:1 裁剪由原生处理，cover 横图被裁可接受
  onShareTimeline() {
    const trip = this.data.trip;
    return {
      title: trip.title,
      query: "id=" + this._tripId,
      imageUrl: trip.cover
    };
  }
});
