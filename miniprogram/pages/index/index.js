const DB = require("../../data/articles.js");
// 逻辑与渲染分离的唯一真源：平面坐标/bounds/淡化分带/初始视图/手感常数全在 map-logic.js
//（map-gesture 状态机与 map-draw 绘制同源引用，ci/test-map.mjs 门禁覆盖三者）
const logic = require("./map-logic.js");
const draw = require("./map-draw.js");
const { createGesture } = require("./map-gesture.js");
const { createFrameLoop } = require("./map-frame.js");

// 静态层离屏缓存画布（map-draw drawFrame 消费 {canvas,ctx,key}）：物理分辨率与主
// canvas 同倍率——位图按 W×dpr/H×dpr 建，ctx 预 scale dpr，上层逻辑像素直绘同主
// 画布。缺 createOffscreenCanvas / 建 ctx 失败（极老基础库）返回 null——drawFrame
// 自动退回直绘。位图 ≈ 屏幕物理分辨率 ×4B（390×844@3 约 12MB），换来空闲帧免重画
// 万级陆地 lineTo
function buildStaticCache(W, H, dpr) {
  try {
    const c = wx.createOffscreenCanvas({ type: "2d", width: Math.round(W * dpr), height: Math.round(H * dpr) });
    const cctx = c.getContext && c.getContext("2d");
    if (!cctx) return null;
    cctx.scale(dpr, dpr);
    return { canvas: c, ctx: cctx, key: null };
  } catch (e) {
    return null;
  }
}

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
        this._canvasNode = node; // 波纹循环与帧调度共用（onShow 先于 onReady 的空转靠它挡）
        // 物理分辨率 = 逻辑尺寸 × DPR：canvas 2d 缺省按 CSS 尺寸 1:1 建位图，
        // 矢量锐度全靠这一步放大（等价 web 的 canvas.width = cssW * devicePixelRatio）
        node.width = Math.round(res[0].width * this._dpr);
        node.height = Math.round(res[0].height * this._dpr);
        const ctx = node.getContext("2d");
        ctx.scale(this._dpr, this._dpr); // 之后全按逻辑像素绘制，drawFrame 无需感知 dpr
        this._ctx = ctx;
        this._staticCache = buildStaticCache(this._areaW, this._areaH, this._dpr);
        // 单帧驱动器（maplibre frame_manager）：手势帧回调与波纹节流重绘合流，
        // 同屏帧最多一次全帧重绘——手势帧占用时波纹让位，见 map-frame.js 头注。
        // canvas 节点自带 rAF（与屏幕刷新同频）才建，缺省退回 setInterval 兜底
        const opts = {
          render: () => this.renderMap(true), // gesture 回调恒为活动帧（视图正在变化）
          onTap: (x, y) => this.onMapTap(x, y)
        };
        if (node.requestAnimationFrame) {
          this._frameLoop = createFrameLoop(
            (cb) => node.requestAnimationFrame(cb),
            (id) => node.cancelAnimationFrame(id),
            () => this.renderMap()
          );
          opts.requestFrame = (cb) => this._frameLoop.schedule(cb);
          opts.cancelFrame = (id) => this._frameLoop.cancel(id);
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
        this.startPulse(); // 首帧已出，波纹循环起搏
      });
  },
  // 全帧重绘唯一入口：手势/动画帧与波纹循环回调里跑。active=true 只来自 gesture 的
  // render 回调（configure 首帧/startAnim 动画与早退补帧/startFling/事件合帧/
  // touchcancel——视图正在变化的活动帧），波纹循环帧不传。活动帧省波纹环
  //（maplibre move 期间降级渲染思想）：拖动/动画中屏幕高频变化，2.4s 缓慢呼吸的
  // 波纹暂缺席不可感知；波纹相位墙钟自算，跳帧回来相位连续无跳变，动画落定后
  // 下一空闲帧恢复。dot/标签/避让照画——只省每视口内 dot 一条 arc+stroke+两次
  // globalAlpha。opts.time 喂墙钟，全程零 setData
  renderMap(active) {
    if (!this._ctx || !this._gesture) return;
    const v = this._gesture.view();
    draw.drawFrame(this._ctx, this._areaW, this._areaH,
      { tx: v.tx, ty: v.ty, s: v.s }, this._visited,
      { time: active ? null : Date.now(), staticCache: this._staticCache,
        canvas: this._canvasNode, dpr: this._dpr }); // 陆地 Path2D 探测/构建的宿主画布；dpr 供标签文本位图按设备分辨率烘焙
  },
  // ---- 帧循环（dot 波纹节流重绘 + 手势/动画帧回调合流，map-frame.js 驱动）----
  // 页面可见期间常驻 rAF 循环：空闲时波纹约 24fps 节流重绘，绘制侧相位按 2.4s 周期
  // 57 档量化（档宽 42.1ms 与本循环 41ms 间隔同量级，重绘帧间相位自然跨档，档内
  // 环几何恒定可按档缓存重放）；手势/动画帧回调经由 schedule 进同一循环，
  // 占用的帧波纹让位——同屏帧最多一次全帧重绘（旧实现两路各画一次翻倍）。
  // onLoad 后 onShow 先于 onReady：canvas 未就绪时 startPulse 空转，onReady
  // 尾部再起；进 trip 页 onHide 即停不空转（挂起帧队列保留，回显继续跑）。
  // 极老基础库无 canvas rAF：退回旧 setInterval 波纹 + 手势缺省调度（不合流）
  startPulse() {
    if (this._frameLoop) { this._frameLoop.start(); return; }
    if (this._pulseId != null || !this._canvasNode) return;
    this._pulseId = setInterval(() => this.renderMap(), 41); // 兜底：约 24fps
  },
  stopPulse() {
    if (this._frameLoop) { this._frameLoop.stop(); return; }
    if (this._pulseId == null) return;
    clearInterval(this._pulseId);
    this._pulseId = null;
  },
  onShow() { this.startPulse(); },
  onHide() { this.stopPulse(); },
  onUnload() { this.stopPulse(); },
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
    const m = draw.hitMarker({ tx: v.tx, ty: v.ty, s: v.s }, x, y, this._visited, this._areaW);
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
