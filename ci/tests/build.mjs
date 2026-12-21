import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { ROOT, MP, fs, path, vm, require, DB } from "./helpers.mjs";
import build from "../../miniprogram/build.js";
import upload from "../upload-miniprogram.js";

test("重建与已提交的小程序地图、文章数据一致，不写工作区", () => {
  const files = build.buildData();
  for (const [file, data] of Object.entries(files)) {
    const expected = require(path.join(MP, "data", file));
    assert.deepEqual(data, expected, file);
  }
  for (const { trip } of DB.visited) {
    if (trip != null) assert.ok(DB.articles[trip], "地图引用了不存在的游记 " + trip);
  }
});

test("保留轨迹端点与转角，断档分段", () => {
  const a = [35, 139], b = [35, 139.1], c = [35.1, 139.1];
  assert.deepEqual(build.dpSimplify([a, [35, 139.05], b, c], 100), [a, b, c]);
  assert.deepEqual(build.splitByJump([a, b, [51, 0], [51, 0.1]]), [[a, b], [[51, 0], [51, 0.1]]]);
  assert.ok(build.distM(a, b) > 9000 && build.distM(a, b) < 9200);
});

test("网页可重复构建，删除源稿后首页和站点地图不保留旧条目", t => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), "travel-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => execFileSync("python", ["-I", "-X", "utf8", path.join(ROOT, "create_trip.py"), ...args],
    { cwd: dir, encoding: "utf8" });
  const read = (base, name) => fs.readFileSync(path.join(base, name), "utf8").replaceAll("\r\n", "\n");
  const mds = fs.readdirSync(ROOT).filter(file => /^trip\d+\.md$/.test(file));
  for (const md of mds) fs.copyFileSync(path.join(ROOT, md), path.join(dir, md));
  run("--rebuild");
  for (const file of ["trips-config.json", "index.html", "sitemap.xml", ...mds.map(f => f.replace(".md", ".html"))]) {
    assert.equal(read(dir, file), read(ROOT, file), file + " 需要重新构建");
  }
  const fixture = path.join(dir, "trip999.md");
  fs.writeFileSync(fixture, '\uFEFF---\r\nTitle: 你好 & <测试>\r\ndate: 2099-12-01\r\n---\r\n正文');
  run("trip999.md");
  assert.match(read(dir, "index.html"), /你好 &amp; &lt;测试&gt;/);
  assert.match(read(dir, "trip999.html"), /name="description" content="正文"/);
  assert.match(run("--list"), /trip999.md/);
  fs.unlinkSync(fixture);
  run("--rebuild");
  for (const file of ["index.html", "sitemap.xml", "trips-config.json"]) {
    assert.equal(read(dir, file), read(ROOT, file));
  }
});

test("预览标志在各个位置都有效，未知参数与空值明确失败", () => {
  for (const args of [["--preview"], ["--preview", "--desc", "预览"], ["--desc", "预览", "--preview"]]) {
    assert.equal(upload.parseArgs(args).preview, true);
  }
  for (const args of [["--preveiw"], ["--desc"], ["--version", "--preview"], ["--preview", "false"]]) {
    assert.throws(() => upload.parseArgs(args));
  }
});

test("预览与上传分开执行，测试失败时两个入口均停止，全部使用模拟服务", async () => {
  for (const preview of [true, false]) {
    for (const blocked of [true, false]) {
      const calls = [];
      const fake = {
        fs: { readFileSync: () => '{"appid":"test"}', existsSync: () => true, statSync: () => ({ isFile: () => true }), mkdirSync() {} },
        path,
        child_process: { execSync(cmd) {
          if (cmd.includes("test-map")) {
            calls.push("check");
            if (blocked) throw new Error("failed");
          }
          return "test";
        } },
        "miniprogram-ci": { Project: class {}, preview() { calls.push("preview"); }, upload() { calls.push("upload"); } }
      };
      const module = {};
      const load = name => fake[name];
      load.main = module;
      await vm.runInNewContext(fs.readFileSync(path.join(ROOT, "ci/upload-miniprogram.js"), "utf8"), {
        require: load, module, __dirname: path.join(ROOT, "ci"),
        process: {
          argv: ["node", "upload", ...(preview ? ["--preview"] : []), "--desc", "测试"],
          exit: code => calls.push(code)
        }
      });
      assert.deepEqual(calls, blocked ? ["check", 1] : ["check", preview ? "preview" : "upload"]);
    }
  }
});

test("轨迹工具不含数据库凭据，缺少环境变量时明确停止", () => {
  for (const file of ["pull_trackpoints.py", "pull_trackpoints_all.py", "track_utils.py"]) {
    const code = fs.readFileSync(path.join(ROOT, file), "utf8");
    assert.ok(!/postgres(?:ql)?:\/\/[^\s@]+@/i.test(code), file);
  }
  execFileSync("python", ["-X", "utf8", "-c", [
    "import os, track_utils",
    "os.environ.pop('TRAVEL_DATABASE_URL', None)",
    "try: track_utils.database_url()",
    "except SystemExit as e: assert 'TRAVEL_DATABASE_URL' in str(e)",
    "else: raise AssertionError('missing URL')",
    "os.environ['TRAVEL_DATABASE_URL'] = 'test'",
    "assert track_utils.database_url() == 'test'"
  ].join("\n")], { cwd: ROOT });
});
