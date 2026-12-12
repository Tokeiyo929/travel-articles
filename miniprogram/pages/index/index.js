const DB = require("../../data/articles.js");
// 逻辑与渲染分离的唯一真源：平面坐标/bounds/淡化分带/初始视图/手感常数全在 map-logic.js
//（map-gesture 状态机与 map-draw 绘制同源引用，ci/test-map.mjs 门禁覆盖三者）
const logic = require("./map-logic.js");
const draw = require("./map-draw.js");
const { createGesture } = require("./map-gesture.js");

Page({
  data: {
    cityCount: 0,
    countryCount: 0,
    brandPadTop: 12
  },
  onLoad() {
    const visited = DB.visited || [];
    // 窗口信息一次取齐（getSystemInfoSync 已废弃，官方迁移指南推荐 getWindowInfo）；
    // 极老基础库保底走 getSystemInfoSync
    let win;
    try {
      win = wx.getWindowInfo();
    } catch (e) {
      win = wx.getSystemInfoSync();
    }
    // 视口参数挂 this（canvas 侧每帧读取，setData 只留浮层文案要用的）
    this._areaW = win.windowWidth;
    this._areaH = win.windowHeight;
    this._dpr = win.pixelRatio || 2;
    this._visited = visited;
    this.setData({
      cityCount: visited.length,
      countryCount: new Set(visited.map((c) => c.country).filter(Boolean)).size,
      // 顶部标题避让状态栏（env(safe-area-inset-top) 部分环境为 0）
      brandPadTop: (win.statusBarHeight || 20) + 6
    });
  },
  onReady() {
    wx.createSelectorQuery()
      .select("#map")
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res || !res[0] || !res[0].node) return;
        const node = res[0].node;
        // 物理分辨率 = 逻辑尺寸 × DPR：canvas 2d 缺省按 CSS 尺寸 1:1 建位图，
        // 矢量锐度全靠这一步放大（等价 web 的 canvas.width = cssW * devicePixelRatio）
        node.width = Math.round(res[0].width * this._dpr);
        node.height = Math.round(res[0].height * this._dpr);
        const ctx = node.getContext("2d");
        ctx.scale(this._dpr, this._dpr); // 之后全按逻辑像素绘制，drawFrame 无需感知 dpr
        this._ctx = ctx;
        // 手势状态机：render 帧驱动重绘，onTap 做 tap slop 通过后的标记命中。
        // canvas 节点自带 rAF（与屏幕刷新同频）则注入，缺省 setInterval 兜底
        const opts = {
          render: () => this.renderMap(),
          onTap: (x, y) => this.onMapTap(x, y)
        };
        if (node.requestAnimationFrame) {
          opts.requestFrame = (cb) => node.requestAnimationFrame(cb);
          opts.cancelFrame = (id) => node.cancelAnimationFrame(id);
        }
        this._gesture = createGesture(opts);
        // 初始视图：cover 铺满 + 对准足迹中心（公式全在 map-logic.js），注入即首帧重绘
        const v0 = logic.initialView(this._visited, logic.MAP_W, logic.MAP_H, this._areaW, this._areaH);
        this._gesture.configure({
          mapW: logic.MAP_W,
          mapH: logic.MAP_H,
          areaW: this._areaW,
          areaH: this._areaH,
          initTx: v0.tx,
          initTy: v0.ty,
          initS: v0.s0
        });
      });
  },
  // 全帧重绘唯一入口：手势/动画帧回调里跑，静态帧零回调
  renderMap() {
    if (!this._ctx || !this._gesture) return;
    const v = this._gesture.view();
    draw.drawFrame(this._ctx, this._areaW, this._areaH, { tx: v.tx, ty: v.ty, s: v.s }, this._visited);
  },
  // ---- 触摸事件转发（wxml 绑页面方法 → 手势状态机；WXS 层绑定随瓦片方案退场）----
  onMapTouchStart(e) { if (this._gesture) this._gesture.touchstart(e); },
  onMapTouchMove(e) { if (this._gesture) this._gesture.touchmove(e); },
  onMapTouchEnd(e) { if (this._gesture) this._gesture.touchend(e); },
  onMapTouchCancel(e) { if (this._gesture) this._gesture.touchcancel(e); },
  // 回到初始视野（手势状态机收敛动画帧驱动回 configure 注入的初值）
  onHomeTap() { if (this._gesture) this._gesture.home(); },
  // 点按命中（手势层裁决 tap slop 后回传屏幕坐标）：拖动/捏合起手不算点按。
  // 命中标记→有手帖进游记，没有则提示；空白处无动作（同旧行为）
  onMapTap(x, y) {
    if (!this._gesture || !this._visited) return;
    const v = this._gesture.view();
    const m = draw.hitMarker({ tx: v.tx, ty: v.ty, s: v.s }, x, y, this._visited);
    if (m) this.openCity(m);
  },
  // 进手帖。500ms 节流：双击缩放与标记点按并存，双击第一击也点按，防 navigateTo 双跳
  openCity(m) {
    const now = Date.now();
    if (this._lastOpen && now - this._lastOpen < 500) return;
    this._lastOpen = now;
    const trip = m.trip;
    const name = m.name || "此城";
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
