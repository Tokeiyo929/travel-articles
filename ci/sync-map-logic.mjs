// 把 miniprogram/pages/index/map-logic.js 原样复制为 map-logic.wxs。
// 原因：WXS 只能 require 其他 .wxs 文件，不能 require .js；页面 js 与手势 wxs
// 共用同一份逻辑真源，靠逐字节复制保证两边公式永远一致。
// 修改 map-logic.js 后必须先跑本脚本，再跑 node ci/test-map.mjs
// （测试里有 js↔wxs 逐字节一致性断言，忘记同步会直接红）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "miniprogram", "pages", "index", "map-logic.js");
const DST = SRC.replace(/\.js$/, ".wxs");
fs.copyFileSync(SRC, DST);
console.log("[sync] map-logic.js -> map-logic.wxs");
