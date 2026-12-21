import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { test } from "node:test";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MP = path.join(ROOT, "miniprogram");
const IDX = path.join(MP, "pages", "index");
const require = createRequire(import.meta.url);
const DB = { ...require("../../miniprogram/data/articles.js"), ...require("../../miniprogram/data/atlas.js") };
function ok(name, condition, detail) {
  test(name, () => assert.ok(condition, detail || name));
}

export { ROOT, MP, IDX, fs, path, vm, require, DB, ok };
