// 单帧驱动器（maplibre frame_manager 同思想：全屏每帧最多一次重绘）：把
// 「手势/动画帧回调」与「波纹节流重绘」合流到同一个 rAF 循环——否则波纹循环
// 每帧无条件重绘、手势帧又各自登记 rAF，同一屏幕帧里两次全帧 drawFrame
//（拖动/动画期间渲染成本翻倍）。合流语义：
//   - 有手势帧回调的帧由回调自带重绘，波纹重绘让位（波纹相位按墙钟在
//     renderMap 里取，任何一次重绘都带当前相位，不会视觉停滞）
//   - 波纹 last 只在真实渲染时推进：手势占用的帧不欠波纹的账，手势一停
//     下一帧即恢复 24fps 节奏
// rAF 不可用的极老基础库不走本模块（index.js 退回旧 setInterval 波纹 +
// 手势缺省调度，不合流，行为同前）。页面隐藏 stop() 保留队列：挂起的动画
// 帧在重新可见 start() 时接着跑，墙钟进度自会快进到目标位。
const PULSE_STEP = 41; // 波纹重绘间隔 ms（~24fps；2.4s 周期 57 步相位步进约 1.6% 无可见阶跃）

function createFrameLoop(requestFrame, cancelFrame, render) {
  const queue = []; // 待执行帧回调 [{id, cb}]（同帧积压下一帧一次清空）
  let seq = 0;
  let running = false;
  let frameId = null;
  let last = 0; // 上次真实渲染的 rAF 时间戳（波纹节流基准）

  function tick(t) {
    frameId = null;
    const tasks = queue.splice(0);
    if (tasks.length) {
      for (let i = 0; i < tasks.length; i++) tasks[i].cb(); // 帧回调自带重绘
    } else if (t - last >= PULSE_STEP) {
      last = t;
      render();
    }
    if (running) frameId = requestFrame(tick);
  }

  // 帧回调登记（map-gesture 的 requestFrame 注入点）：下一帧执行恰一次
  function schedule(cb) {
    const id = ++seq;
    queue.push({ id: id, cb: cb });
    return id;
  }

  // 撤销未执行的帧回调（map-gesture clearTimer 注入点）；已执行的 id 为 no-op
  function cancel(id) {
    for (let i = 0; i < queue.length; i++) {
      if (queue[i].id === id) { queue.splice(i, 1); return; }
    }
  }

  function start() {
    if (running) return;
    running = true;
    frameId = requestFrame(tick);
  }

  function stop() {
    running = false;
    if (frameId != null) { cancelFrame(frameId); frameId = null; }
  }

  return { schedule: schedule, cancel: cancel, start: start, stop: stop };
}

module.exports = { createFrameLoop: createFrameLoop, PULSE_STEP: PULSE_STEP };
