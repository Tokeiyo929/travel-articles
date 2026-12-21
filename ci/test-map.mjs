// 兼容现有发布脚本的入口。每组测试在独立进程运行，任一失败都要阻止发布。
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const suites = ["map", "content", "tools", "pages", "build"];
const result = spawnSync(process.execPath, [
  "--test", "--test-reporter=spec", ...suites.map(name => "ci/tests/" + name + ".mjs")
], { cwd: root, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
