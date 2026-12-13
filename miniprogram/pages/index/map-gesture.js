// Canvas 地图手势状态机：mapGesture.wxs（视图层 WXS）→ 逻辑层 JS 移植。
// 状态机结构与手感常数逐行对齐旧 WXS（拖动/捏合锚点锁定/惯性滑行/双击缩放/
// 双指轻点/双击按住拖动/tap slop 判定/触摸取消即收），纯函数全部复用 map-logic.js。
// 移植时随渲染模型变化的三处：apply(setStyle) → render(st) 重绘回调；
// getDate()/setInterval(ANIM.dt) → now()/requestFrame（墙钟算进度，帧驱动重绘）；
// onMapSettle 瓦片上报与 markerFont em 反缩放随瓦片方案一并退场。
// 零 wx.* 依赖（Node 沙盒可直接 require 做手势模拟单测），时钟与帧调度可注入。
const logic = require("./map-logic.js");

// 双击窗口：两击间隔上限（maplibre clickZoom 同 300ms 量级；旧 WXS 同值内联）
const DOUBLE_TAP_MS = 300;

// opts: { render() 重绘回调 | onTap(x,y) tap slop 通过后的点按（index.js 做标记命中）
//        | requestFrame(cb)→id / cancelFrame(id) 帧调度（缺省 setInterval）
//        | now() 墙钟（单测注入）| onPhase(phase) 动画阶段观察（单测/调试） }
function createGesture(opts) {
  const render = opts.render || function () {};
  const onTap = opts.onTap || null;
  const onPhase = opts.onPhase || null;
  const now = opts.now || Date.now;
  // 缺省帧调度：setInterval 包成 rAF 的一次性语义（回调执行前自清，下一帧由 loop 重登记）——
  // 直接把重复句柄交给 loop 会越滚越多（旧句柄永不清 → 僵尸定时器拖死进程）
  const requestFrame = opts.requestFrame || function (cb) {
    const id = setInterval(function () { clearInterval(id); cb(); }, logic.ANIM.dt);
    return id;
  };
  const cancelFrame = opts.cancelFrame || function (id) { clearInterval(id); };

  const st = {
    d: null, // 视口与初始视图 {mapW,mapH,areaW,areaH,initTx,initTy,initS}
    tx: 0, ty: 0, s: 1,
    rawX: 0, rawY: 0, // 未钳合法区前的拖动累计值（松手回弹的回滚基准）
    minS: logic.SCALE_MIN, maxS: logic.SCALE_MAX,
    pinch: false, baseS: 1, d0: 1,
    mx: 0, my: 0, // 捏合锚点：起手中心下的地图点（绝对式锁定）
    lx: 0, ly: 0, // 上一采样指位（增量 dx/dy）
    cx: 0, cy: 0, // 当前指位
    moved: 0, // 累计位移（tap slop 与双指轻点判定）
    pcx: 0, pcy: 0, pd: 0, // 捏合中心与指距
    lastTap: 0, lastTapX: 0, lastTapY: 0,
    dz: null, // 双击按住拖动缩放待命 {id,y,baseS,k}
    pinT: 0,
    samples: [], // 惯性测速采样窗 [{t,x,y}]（Leaflet _prunePositions：只留窗内样本）
    timer: null, // 帧驱动句柄（收敛动画、惯性与事件合帧共用）
    dirty: false // 事件标脏：touchmove 高频事件只更新状态，重绘合并到下一帧
  };

  function phase(p) { if (onPhase) onPhase(p, st); }

  // 事件合帧（maplibre _requestFrame 模式）：touchmove 事件频率可超屏幕刷新率，
  // 直绘会一帧内重复全帧重绘——事件只更新状态标脏，重绘合并到下一帧。动画循环
  // 在跑时免标脏（动画帧自会重绘）。帧回调即 render 一次，下一事件再登记
  function invalidate() {
    if (st.timer != null) return;
    st.dirty = true;
    st.timer = requestFrame(function () {
      st.timer = null;
      if (st.dirty) { st.dirty = false; render(); }
    });
  }

  function clearTimer() {
    if (st.timer != null) { cancelFrame(st.timer); st.timer = null; }
  }

  // 惯性滑行（Leaflet Map.Drag 闭式规划一次到位，帧驱动 ease-out）：
  // 撞界轴锁定在界值、另一轴继续滑（maplibre camera 每帧独立 clamp 语义，无回弹）
  // ——斜甩向边界时垂直分量不被吃掉；双轴都撞死或规划到位才停
  function startFling(v) {
    const plan = logic.flingPlan(v.vx, v.vy);
    if (!plan) return false;
    clearTimer();
    const x0 = st.tx, y0 = st.ty;
    const t0 = now();
    let xs = null, ys = null; // 撞死轴的锁定界值（null=该轴仍在滑）
    phase("fling");
    loop(() => {
      const pr = (now() - t0) / plan.dur;
      const e = logic.flingEase(pr >= 1 ? 1 : pr);
      const b = logic.bounds(st.s, st.d);
      if (xs === null) {
        const rx = x0 + plan.dx * e;
        st.tx = logic.clamp(rx, b.x[0], b.x[1]);
        if (st.tx !== rx) xs = st.tx; // 撞界：本帧落界值，之后 x 轴冻结
      }
      if (ys === null) {
        const ry = y0 + plan.dy * e;
        st.ty = logic.clamp(ry, b.y[0], b.y[1]);
        if (st.ty !== ry) ys = st.ty;
      }
      render();
      if (pr >= 1) return false;
      return xs === null || ys === null; // 双轴撞死即停
    });
    return true;
  }
  // 帧循环：cb 返回 false 即停。rAF 是一次性调度（下一帧重绘前执行），动画帧天然
  // 节流到屏幕刷新；返回 false 后句柄已自灭，置 null 让 clearTimer 免空转
  function loop(cb) {
    const tick = () => {
      if (cb() === false) { st.timer = null; return; }
      st.timer = requestFrame(tick);
    };
    st.timer = requestFrame(tick);
  }

  // 收敛动画（双击/松手回弹/回主页）：墙钟算 progress，animEase 出缓动，
  // 逐帧 lerp 到 (nx,ny,ns)；到点后吸附目标值再停（免浮点尾巴）
  function startAnim(nx, ny, ns, ph) {
    clearTimer();
    // 无限横流归一：目标 x 取当前视野最近整周期副本（世界周期平铺，哪个副本都是
    // 同一片地图，画面语义不变）——tx 只在整周期差内收敛，多次交互不长漂；已
    // 在最近副本上时 wk=0 逐位不变
    const wk = Math.round((st.tx - nx) / logic.wrapPeriod(ns));
    if (wk) nx += wk * logic.wrapPeriod(ns);
    if (nx === st.tx && ny === st.ty && ns === st.s) {
      // 已在目标位仍补一帧：clearTimer 可能取消了待渲染的事件合帧，不补屏幕停旧帧
      st.dirty = false;
      render();
      return;
    }
    const x0 = st.tx, y0 = st.ty, s0 = st.s;
    const t0 = now();
    phase(ph);
    loop(() => {
      const p = (now() - t0) / logic.ANIM.dur;
      const e = logic.animEase(p >= 1 ? 1 : p);
      st.tx = x0 + (nx - x0) * e;
      st.ty = y0 + (ny - y0) * e;
      st.s = s0 + (ns - s0) * e;
      if (p >= 1) { st.tx = nx; st.ty = ny; st.s = ns; render(); return false; }
      render();
      return true;
    });
  }

  // 注入视口与初始视图（initialView 算好 tx/ty/s0 后一次到位），注入即首帧重绘。
  // 旧 WXS 的 lazy-adopt 分支（首触摸才落初始视图）退场：canvas 初始化本来就异步，
  // 首帧前画不出东西，触摸事件先到的竞态不存在
  function configure(d) {
    st.d = d;
    st.tx = d.initTx; st.ty = d.initTy; st.s = d.initS;
    st.rawX = st.tx; st.rawY = st.ty;
    render();
  }

  function beginPinch(t, ts) {
    st.pinch = true;
    st.pinT = ts;
    st.baseS = st.s;
    st.d0 = dist(t[0], t[1]);
    st.pcx = (t[0].pageX + t[1].pageX) / 2;
    st.pcy = (t[0].pageY + t[1].pageY) / 2;
    st.pd = st.d0;
    st.lastTap = 0; // 捏合打断双击判定
    st.dz = null;
    st.mx = (st.pcx - st.tx) / st.s;
    st.my = (st.pcy - st.ty) / st.s;
    // 进捏合重置手势累计（Leaflet TouchZoom._onTouchStart 每次进捏合 _moved=false、
    // Drag._onDown 重定拖动基准同式）：moved 只在单指入口清零，双指轻点会带着上次
    // 拖动/捏合的累计永判超距（tap2 永远不触发）；raw 不重锚，双指零移动按住松手/
    // 取消时取到上个动画（fling/startAnim 推进 tx 不回写 raw）之前的陈旧基准，
    // 相机动回旧位。已有位移的捏合不等价（pinchMove 每帧同步 raw=tx，值恒等）
    st.moved = 0;
    st.rawX = st.tx; st.rawY = st.ty;
  }

  function dist(a, b) {
    const dx = a.pageX - b.pageX;
    const dy = a.pageY - b.pageY;
    return Math.sqrt(dx * dx + dy * dy) || 1;
  }

  // ---- 触摸事件入口（页面 wxml 直接绑）----

  function touchstart(e) {
    if (!st.d) return;
    clearTimer(); // 再抓屏即从当前渲染值继续（收敛动画/惯性一并中断）
    const ts = e.timeStamp;
    st.samples = [];
    const t = e.touches;
    if (t.length >= 2) { beginPinch(t, ts); return; }
    const f = t[0];
    st.cx = f.pageX; st.cy = f.pageY;
    st.lx = st.cx; st.ly = st.cy;
    st.moved = 0;
    st.pinch = false;
    st.rawX = st.tx; st.rawY = st.ty;
    // 双击窗内第二击 → TapDragZoom 待命（拖了走缩放，没拖松手走双击）
    st.dz = null;
    if (st.lastTap && ts - st.lastTap < DOUBLE_TAP_MS) {
      const ddx = f.pageX - st.lastTapX;
      const ddy = f.pageY - st.lastTapY;
      if (ddx * ddx + ddy * ddy < logic.DOUBLE_SLOP * logic.DOUBLE_SLOP) {
        st.dz = { id: f.identifier, y: f.pageY, baseS: st.s, k: 1 };
      }
    }
  }

  function touchmove(e) {
    if (!st.d) return;
    const t = e.touches;
    if (t.length >= 2) {
      if (!st.pinch) beginPinch(t, e.timeStamp);
      pinchMove(t);
      return;
    }
    if (st.pinch) return; // 收指由 touchend 接管
    const f = t[0];
    if (st.dz && f.identifier === st.dz.id) { dzMove(f); return; }
    dragMove(f, e.timeStamp);
  }

  // 捏合：指距比驱动 scale（橡皮筋出界），起手锚点地图点锁定在当前捏合中心
  function pinchMove(t) {
    const d1 = dist(t[0], t[1]);
    const cx = (t[0].pageX + t[1].pageX) / 2;
    const cy = (t[0].pageY + t[1].pageY) / 2;
    st.moved += Math.abs(cx - st.pcx) + Math.abs(cy - st.pcy) + Math.abs(d1 - st.pd);
    const ns = logic.rubberClamp(st.baseS * (d1 / st.d0), st.minS, st.maxS,
      logic.SCALE_MAX - logic.SCALE_MIN);
    const z = logic.pinchAnchor(st.mx, st.my, cx, cy, ns);
    const b = logic.bounds(ns, st.d);
    st.tx = logic.clamp(z.tx, b.x[0], b.x[1]);
    st.ty = logic.clamp(z.ty, b.y[0], b.y[1]);
    st.s = ns;
    st.rawX = st.tx; st.rawY = st.ty;
    st.pcx = cx; st.pcy = cy; st.pd = d1;
    invalidate();
  }

  // TapDragZoom：每帧增量 dy → zoom 因子累积（向下拖=放大），
  // 绕视口中心锚定，只消费 y 不平移
  function dzMove(f) {
    const dyz = f.pageY - st.dz.y;
    st.dz.y = f.pageY;
    st.dz.k *= logic.tapDragFactor(dyz);
    st.moved += Math.abs(f.pageX - st.cx) + Math.abs(f.pageY - st.cy);
    st.cx = f.pageX; st.cy = f.pageY;
    const ns = logic.rubberClamp(st.dz.baseS * st.dz.k, st.minS, st.maxS,
      logic.SCALE_MAX - logic.SCALE_MIN);
    const z = logic.anchorZoom(st.tx, st.ty, ns / st.s, st.d.areaW / 2, st.d.areaH / 2);
    const b = logic.bounds(ns, st.d);
    st.tx = logic.clamp(z.tx, b.x[0], b.x[1]);
    st.ty = logic.clamp(z.ty, b.y[0], b.y[1]);
    st.s = ns;
    st.rawX = st.tx; st.rawY = st.ty;
    invalidate();
  }

  // 单指拖动：raw 累计 + 橡皮筋出界显示；尾两采样供惯性测速
  function dragMove(f, ts) {
    const dx = f.pageX - st.lx;
    const dy = f.pageY - st.ly;
    st.cx = f.pageX; st.cy = f.pageY;
    st.lx = f.pageX; st.ly = f.pageY;
    st.moved += Math.abs(dx) + Math.abs(dy);
    st.rawX += dx; st.rawY += dy;
    const b = logic.bounds(st.s, st.d);
    st.tx = logic.rubberClamp(st.rawX, b.x[0], b.x[1], st.d.areaW);
    st.ty = logic.rubberClamp(st.rawY, b.y[0], b.y[1], st.d.areaH);
    st.samples.push({ t: ts, x: f.pageX, y: f.pageY });
    while (st.samples.length > 1 && ts - st.samples[0].t > logic.FLING.winMs) st.samples.shift();
    invalidate();
  }

  function touchend(e) {
    if (!st.d) return;
    clearTimer();
    const ts = e.timeStamp;
    st.dz = null;
    if (st.pinch) {
      st.pinch = false;
      if (e.touches.length >= 1) {
        // 一指残留 → 拖动接管（基准点与测速采样重置）
        const f = e.touches[0];
        st.lx = f.pageX; st.ly = f.pageY;
        st.cx = f.pageX; st.cy = f.pageY;
        st.rawX = st.tx; st.rawY = st.ty;
        st.samples = [{ t: ts, x: f.pageX, y: f.pageY }];
        return;
      }
      // 双指轻点缩小：两指同点短暂停留 → s/2，捏合中心锚定
      if (st.moved < logic.TAP2.maxDist && ts - st.pinT < logic.TAP2.winMs) {
        const t2 = logic.clamp(st.s / 2, st.minS, st.maxS);
        const z = logic.anchorZoom(st.tx, st.ty, t2 / st.s, st.pcx, st.pcy);
        const b = logic.bounds(t2, st.d);
        startAnim(logic.clamp(z.tx, b.x[0], b.x[1]), logic.clamp(z.ty, b.y[0], b.y[1]), t2, "end-tap2");
        return;
      }
      // 捏合收尾：scale 收回界内 + 位移回合法区（rubberClamp 的显示值松手即回）。
      // 收界绕捏合中心重锚（maplibre _clampCenterByZoom 同题，收界不漂锚）：mx 是
      // 整段捏合被锁在中心下的地图点，pinchAnchor 续锁即可；界内 ns===st.s 恒等逐位不变
      const ns = logic.clamp(st.s, st.minS, st.maxS);
      const z = ns === st.s ? { tx: st.rawX, ty: st.rawY }
        : logic.pinchAnchor(st.mx, st.my, st.pcx, st.pcy, ns);
      const b = logic.bounds(ns, st.d);
      startAnim(logic.clamp(z.tx, b.x[0], b.x[1]), logic.clamp(z.ty, b.y[0], b.y[1]), ns, "end-pinch");
      return;
    }
    endSingle(e.changedTouches[0], ts);
  }

  // 单指收尾：双击缩放 / 点按登记（onTap 回调做标记命中）/ 惯性滑行 / 回弹归位
  function endSingle(f, ts) {
    if (st.moved < logic.TAP_MOVE) {
      // 双击窗内第二击（touchstart 已备 dz，未拖走）→ 点位锚定缩放
      if (st.lastTap && ts - st.lastTap < DOUBLE_TAP_MS) {
        const ddx = f.pageX - st.lastTapX;
        const ddy = f.pageY - st.lastTapY;
        if (ddx * ddx + ddy * ddy < logic.DOUBLE_SLOP * logic.DOUBLE_SLOP) {
          st.lastTap = 0;
          const ns = logic.dblTapTarget(st.s, st.d.initS, st.maxS);
          const z = logic.anchorZoom(st.tx, st.ty, ns / st.s, f.pageX, f.pageY);
          const b = logic.bounds(ns, st.d);
          startAnim(logic.clamp(z.tx, b.x[0], b.x[1]), logic.clamp(z.ty, b.y[0], b.y[1]), ns, "dbl");
          return;
        }
      }
      // 首击登记双击窗；onTap 交 index.js 做标记命中（双击第一击也点按，同旧行为）
      st.lastTap = ts;
      st.lastTapX = f.pageX;
      st.lastTapY = f.pageY;
      if (onTap) onTap(f.pageX, f.pageY);
      return;
    }
    // 拖动收尾：release 时刻剪掉窗外静置样本（_prunePositions 同式——静置超窗即
    // 不足两样本→零速，手指停住再松手不甩），再测速起滑；不起滑则回弹归位
    while (st.samples.length && ts - st.samples[0].t > logic.FLING.winMs) st.samples.shift();
    const v = logic.velocityFrom(st.samples);
    if (!logic.flingStart(v) || !startFling(v)) settle();
  }

  // 松手回弹：橡皮筋显示值回合法区（raw 是回滚基准）。TapDragZoom 松手的唯一出口
  // 也是这里——rubberClamp 停在界外的 scale 一并收界（end-pinch 同款），绕视口中心
  // 锚定缩回；界内时 ns===st.s，行为逐位不变
  function settle() {
    const ns = logic.clamp(st.s, st.minS, st.maxS);
    const z = ns === st.s ? { tx: st.tx, ty: st.ty }
      : logic.anchorZoom(st.tx, st.ty, ns / st.s, st.d.areaW / 2, st.d.areaH / 2);
    const b = logic.bounds(ns, st.d);
    startAnim(logic.clamp(z.tx, b.x[0], b.x[1]), logic.clamp(z.ty, b.y[0], b.y[1]), ns, "settle");
  }

  // 回初始视野（页面「回到足迹」按钮）：收敛动画帧驱动回 configure 注入的初值，
  // 与旧 WXS onHomeTap 同语义——动画中再按即从当前渲染值继续（startAnim 自带 clearTimer）
  function home() {
    if (!st.d) return;
    startAnim(st.d.initTx, st.d.initTy, st.d.initS, "home");
  }

  // 触摸取消即收：无惯性无回弹动画，直接钳回合法区（旧 WXS 同款）
  function touchcancel() {
    clearTimer();
    const wasPinch = st.pinch;
    st.pinch = false;
    st.dz = null;
    st.samples = [];
    if (st.d) {
      // dz 松手同洞：取消时 rubberClamp 停在界外的 scale 直接硬钳收界（无动画，旧
      // WXS 即收同款）。收界重锚防跳（end-pinch 同修）：捏合绕捏合中心（pinchAnchor
      // 续锁），dz/单指绕视口中心（settle 同款）；界内恒等，逐位不变
      const s0 = st.s;
      const ns = logic.clamp(s0, st.minS, st.maxS);
      let z;
      if (ns === s0) z = { tx: st.rawX, ty: st.rawY };
      else if (wasPinch) z = logic.pinchAnchor(st.mx, st.my, st.pcx, st.pcy, ns);
      else z = logic.anchorZoom(st.tx, st.ty, ns / s0, st.d.areaW / 2, st.d.areaH / 2);
      st.s = ns;
      const b = logic.bounds(ns, st.d);
      st.tx = logic.clamp(z.tx, b.x[0], b.x[1]);
      st.ty = logic.clamp(z.ty, b.y[0], b.y[1]);
      // x 归一到本机周期窗（无限横流下 tx 有界不漂）；raw 同步平移保 raw≡tx，
      // 否则下一把拖动的基准差一整段世界宽，一落指就瞬移
      const pd = logic.normalizeX(st.tx, logic.wrapPeriod(st.s)) - st.tx;
      if (pd) { st.tx += pd; st.rawX += pd; }
      render();
    }
  }

  // index.js 绑定：configure 一次性注入视图，四个 touch 入口直挂 wxml，
  // view() 供点按命中（hitMarker）与跳转取当前 tx/ty/s
  return {
    configure: configure,
    touchstart: touchstart,
    touchmove: touchmove,
    touchend: touchend,
    touchcancel: touchcancel,
    home: home,
    view: function () { return { tx: st.tx, ty: st.ty, s: st.s }; }
  };
}

module.exports = { createGesture: createGesture };
