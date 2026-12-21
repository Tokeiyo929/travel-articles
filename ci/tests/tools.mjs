import { ROOT, fs, path, require, ok } from "./helpers.mjs";
const geo = fs.readFileSync(path.join(ROOT, "track_utils.py"), "utf8");
const haversine = geo.slice(geo.indexOf("def haversine"));
let gmBad = "";
try {
  const gmSrc = fs.readFileSync(path.join(ROOT, "gen_marker.py"), "utf8");
  const gmAnchors = {
    "头锚 cover": "def cover(x, y, r, cx=CX, cy=CY):",
    "头锚 over": "def over(dst, src_a, src_rgb):",
    "头锚 chunk": "def chunk(tag, data):",
    "常数 SIZE": "SIZE = 96",
    "常数 CX": "CX = CY = SIZE / 2.0",
    "常数 DISP": "DISP = 24.0",
    "常数 K": "K = SIZE / DISP",
    "常数 R_CORE": "R_CORE = 6.0 * K",
    "常数 R_RING": "R_RING = 7.5 * K",
    "常数 R_HALO0": "R_HALO0 = 8.0 * K",
    "常数 R_HALO1": "R_HALO1 = 12.0 * K",
    "常数 FILL": "FILL = (164, 69, 44)",
    "常数 RING": "RING = (242, 234, 216)",
    "常数 HALO_A": "HALO_A = 0.28",
    "常数 TSIZE": "TSIZE = 48",
    "常数 TCX": "TCX = TCY = TSIZE / 2.0",
    "常数 TDISP": "TDISP = 12.0",
    "常数 TK": "TK = TSIZE / TDISP",
    "常数 TR_CORE": "TR_CORE = 3.0 * TK",
    "常数 TR_RING": "TR_RING = 4.5 * TK",
    "体特征 cover": "return total / 16.0",
    "体特征 over": "(src_rgb[i] * src_a + dst[i] * dst[3] * (1 - src_a)) / a for i in range(3)",
    "体特征 chunk": "zlib.crc32(tag + data) & 0xFFFFFFFF",
  };
  for (const [tag, s] of Object.entries(gmAnchors)) {
    if (gmSrc.split(s).length - 1 !== 1) throw new Error(tag + " 计数漂移");
  }
  const gmLine = (s) => {
    const i = gmSrc.indexOf(s);
    if (i < 0) throw new Error("常数行缺失: " + s);
    return gmSrc.slice(i, gmSrc.indexOf("\n", i) + 1);
  };
  const gmFn = (h, t) => {
    const i = gmSrc.indexOf(h);
    if (i < 0) throw new Error("头锚缺失: " + h);
    const j = gmSrc.indexOf(t, i);
    if (j < 0) throw new Error("收口缺失: " + h);
    let seg = gmSrc.slice(i, j);
    if (!seg.endsWith("\n")) seg += "\n";
    return seg;
  };
  const gmStdin =
    ["SIZE = 96", "CX = CY", "DISP = 24", "K = SIZE", "R_CORE = ", "R_RING = ", "R_HALO0 = ", "R_HALO1 = ",
     "FILL = ", "RING = (242", "HALO_A = ", "TSIZE = 48", "TCX = TCY", "TDISP = 12", "TK = TSIZE",
     "TR_CORE = ", "TR_RING = "].map(gmLine).join("") +
    gmFn("def cover", "\n\n# 自下而上") + gmFn("def over", "\n\nrows") + gmFn("def chunk", "\n\npng") + "\n";
  const gmHarness = [
    "import sys, json, struct, zlib",
    'sys.stdout.reconfigure(encoding="utf-8")',
    "exec(sys.stdin.read())",
    "out = {",
    '  "cIn": cover(48, 48, 24.0),',
    '  "cOut": cover(0, 0, 0.5),',
    '  "cCore": cover(41, 48, 7.0),',
    '  "cEdge": cover(55, 48, 7.6),',
    '  "cTrans": cover(20, 20, 10.5, cx=24.0, cy=24.0),',
    '  "oZero": list(over((0.0, 0.0, 0.0, 0.0), 0.0, (164, 69, 44))),',
    '  "oPure": list(over((0.0, 0.0, 0.0, 0.0), 1.0, (164, 69, 44))),',
    '  "oMix": list(over((0.0, 0.0, 0.0, 0.5), 0.28, (164, 69, 44))),',
    '  "oRing": list(over((164.0, 69.0, 44.0, 1.0), 0.28, (242, 234, 216))),',
    '  "kLen": chunk(b"IDAT", b"ab").hex(),',
    '  "kEnd": chunk(b"IEND", b"").hex()',
    "}",
    'print(json.dumps(out, ensure_ascii=False, separators=(",", ":")))',
  ].join("\n");
  const gp = require("child_process").spawnSync("python", ["-X", "utf8", "-c", gmHarness], { input: gmStdin, encoding: "utf8" });
  if (gp.error) throw new Error("python spawn 失败: " + gp.error.message);
  if (gp.status !== 0)
    throw new Error("py harness exit " + gp.status + ": " + (gp.stderr || "").trim().split("\n").pop());
  const gmGot = gp.stdout.trim();
  const gmWant =
    '{"cIn":1.0,"cOut":0.0,"cCore":1.0,"cEdge":0.5,"cTrans":1.0,"oZero":[0.0,0.0,0.0,0.0],"oPure":[164.0,69.0,44.0,1.0],' +
    '"oMix":[71.75,30.1875,19.25,0.64],"oRing":[185.84,115.20000000000002,92.16,1.0],' +
    '"kLen":"00000002494441546162a3a1e728","kEnd":"0000000049454e44ae426082"}';
  if (gmGot !== gmWant) throw new Error("三函数行为漂移: got " + gmGot.slice(0, 160));
} catch (e) {
  gmBad = e.message;
}
ok("S3 py gen_marker render core", gmBad === "", gmBad);

let ltBad = "";
try {
  const ltSrc = fs.readFileSync(path.join(ROOT, "lint_trip.py"), "utf8");
  const ltAnchors = {
    "头锚 fail": "def fail(msgs, level, line, msg):",
    "头锚 lint": "def lint(path):",
    "头锚 main": "def main():",
    "守卫 __main__": '__name__ == "__main__"',
    "常数 CLOCK": 'CLOCK = re.compile(r"\\d{1,2}[点时]\\d{1,2}分|\\d{1,2}点(?!前|后|的)|\\d{1,2}:\\d{2}")',
    "常数 PAREN_TRANS": 'PAREN_TRANS = re.compile(r"[A-Za-zА-Яа-яЁё]{2,}（[^）]{1,14}）")',
    "常数 ACTION": "ACTION = re.compile(",
    "BANNED 行一": '"美哭了", "太治愈", "治愈系", "绝绝子", "人间值得", "此生必去",',
    "BANNED 行二": '"非常漂亮", "充满了烟火气", "打卡圣地", "不虚此行", "流连忘返",',
    "五键元组": '("title", "date", "location", "cover", "spots", "excerpt")',
    "excerpt 句数": 'exc.count("。") + exc.count("！") + exc.count("？") > 3',
    "引号窗": '「" in p[:hit.start()][-8:] or',
    "金句判据": "if len(s) <= 16 and len([c for c in clauses if c.strip()]) <= 2:",
    "punch 阈值": "if len(punches) > 5:",
    "dash 阈值": "if len(dash_tails) > 2:",
    "；阈值": 'if p.count("；") >= 2:',
    "trans 阈值": "if len(trans) > 3:",
    "thin 阈值": "if thin >= 3:",
    "ratio 阈值": "if ratio < 0.5:",
  };
  for (const [tag, s] of Object.entries(ltAnchors)) {
    if (ltSrc.split(s).length - 1 !== 1) throw new Error(tag + " 计数漂移");
  }
  const ltSA = "---\ntitle: 试帖\ndate: 2026-01-01\nlocation: somewhere\ncover: cover.jpg\nspots: a\n---\n\n# 美哭了打卡\n美哭了这一段。8点30分出发。\n一段；有；两处。\n## 子题\n\n# 二节\n![注！](missing.jpg)\n\n# 三节\n";
  const ltSB = "---\ntitle: 清帖\ndate: 2026-01-02\nlocation: 城南\ncover: cover.jpg\nspots: a, b\nexcerpt: 一。二。三。\n---\n\n# 第一节\n我走进巷口，尝了一碗热汤。汤很烫。\n我坐下来拆开一笼小笼包，慢慢吃完，汤底也喝得干净。\n\n# 第二节\n我举着相机拍了很久，把晚霞收进镜头里。\n我拎着袋子挤出人群，走了三站才回到住处，鞋底磨得发热。\n";
  const ltSC = "---\ntitle: 边界\ndate: 2026-01-03\nlocation: x\ncover: cover.jpg\nspots: a\nexcerpt: 一。二。三。四。\n---\n\n# 边界节\n我买了早餐，尝了咖啡。钟点「8点30分」在引号里跳过。\nAlpha（英文注）与 Beta（二注）与 Gamma（三注）与 Delta（四注）都是括号翻译。\n";
  const ltTail = [
    "import os, json, tempfile, types",
    "SA = " + JSON.stringify(ltSA),
    "SB = " + JSON.stringify(ltSB),
    "SC = " + JSON.stringify(ltSC),
    "def put(tag, text):",
    "    p = os.path.join(tempfile.mkdtemp(), tag + \".md\")",
    "    f = open(p, \"w\", encoding=\"utf-8\", newline=\"\\n\")",
    "    f.write(text)",
    "    f.close()",
    "    return p",
    "pa = put(\"sa\", SA)",
    "pb = put(\"sb\", SB)",
    "pc = put(\"sc\", SC)",
    "ma, ia = lint(pa)",
    "mb, ib = lint(pb)",
    "mc, ic = lint(pc)",
    "_print = print",
    "print = lambda *a, **k: None",
    "_sv = lambda argv: types.SimpleNamespace(argv=argv, stdout=types.SimpleNamespace(reconfigure=lambda *a, **k: None))",
    "sys = _sv([\"lint_trip.py\", pa])",
    "e1 = main()",
    "sys = _sv([\"lint_trip.py\", pb])",
    "e2 = main()",
    "sys = _sv([\"lint_trip.py\"])",
    "e3 = main()",
    "out = {\"a\": {\"msgs\": [[lv, ln, m] for lv, ln, m in ma], \"info\": ia},",
    "       \"b\": {\"msgs\": [[lv, ln, m] for lv, ln, m in mb], \"info\": ib},",
    "       \"c\": {\"msgs\": [[lv, ln, m] for lv, ln, m in mc], \"info\": ic},",
    "       \"ec\": [e1, e2, e3]}",
    "_print(json.dumps(out, ensure_ascii=False, separators=(\",\", \":\")))",
  ].join("\n");
  const ltStdin = ltSrc + "\n\n# ---- r143 gate tail ----\n" + ltTail;
  const ltHarness = [
    "import sys, os, tempfile",
    "sys.stdout.reconfigure(encoding=\"utf-8\")",
    "d = tempfile.mkdtemp()",
    "g = {\"__name__\": \"lt_sandbox\", \"__file__\": os.path.join(d, \"lint_trip.py\")}",
    "exec(sys.stdin.buffer.read().decode(\"utf-8\"), g)",
  ].join("\n");
  const lr = require("child_process").spawnSync("python", ["-I", "-c", ltHarness], { input: ltStdin, encoding: "utf8" });
  if (lr.error) throw new Error("python spawn 失败: " + lr.error.message);
  if (lr.status !== 0)
    throw new Error("py harness exit " + lr.status + ": " + (lr.stderr || "").trim().split("\n").pop());
  const ltGot = lr.stdout.trim();
  const ltWant = `{"a":{"msgs":[["ERROR",1,"front-matter 缺 excerpt"],["ERROR",10,"禁词「美哭了」"],["WARN",11,"钟点式表述「8点30分」（…段。8点30分出发…）→ 换清晨/正午/入夜"],["WARN",11,"一段内 2 处「；」并列（美哭了打卡）——拆句"],["ERROR",15,"图片不存在 missing.jpg"],["WARN",15,"图注带感叹号：注！"],["WARN",0,"3 个小节只有 ≤2 个正文段——小节均质/流水账结构（trip1 每节约 3-5 段）"],["WARN",0,"人在场占比 0%（0/1）——静物段太多，加回'我做了什么'"]],"info":{"sections":["美哭了打卡","二节","三节"],"prose":1,"punch":1,"presence":"0%","per_section":"美哭了打卡=0 · 二节=1 · 三节=0","para_lengths":[24]}},"b":{"msgs":[],"info":{"sections":["第一节","第二节"],"prose":2,"punch":0,"presence":"100%","per_section":"第一节=0 · 第二节=0","para_lengths":[43,47]}},"c":{"msgs":[["WARN",1,"excerpt 超过 3 句"],["WARN",12,"括号翻译「Alpha（英文注）」——全文配额 3，当前 4"],["WARN",12,"括号翻译「Beta（二注）」——全文配额 3，当前 4"],["WARN",12,"括号翻译「Gamma（三注）」——全文配额 3，当前 4"],["WARN",12,"括号翻译「Delta（四注）」——全文配额 3，当前 4"]],"info":{"sections":["边界节"],"prose":1,"punch":0,"presence":"100%","per_section":"边界节=0","para_lengths":[77]}},"ec":[1,0,2]}`;
  if (ltGot !== ltWant) throw new Error("lint 行为漂移: got " + ltGot.slice(0, 160));
} catch (e) {
  ltBad = e.message;
}
ok("S3 py lint_trip rules", ltBad === "", ltBad);

{
  let ptBad = "", ptJ = null;
  try {
    const ptSrc = fs.readFileSync(path.join(ROOT, "pull_trackpoints_all.py"), "utf8");
    const ptStdin = haversine + ptSrc.slice(ptSrc.indexOf("def radial_decimate"), ptSrc.indexOf("def fetch_days")) + ptSrc.slice(ptSrc.indexOf("def main()"), ptSrc.indexOf("if __name__", ptSrc.indexOf("def main()")));
    const ptHarness = [
      "import sys, json, math, re",
      "import os as _os",
      "from datetime import datetime, timedelta, timezone",
      "CST = timezone(timedelta(hours=8))",
      "ARGS = [None]; CACHE = [None]; JDUMP = []; OPENREC = []; MK = []; PRINTS = []",
      "class _F:",
      "    def __enter__(self): return self",
      "    def __exit__(self, *a): return False",
      "class _P:",
      "    exists = staticmethod(lambda p: True)",
      "    dirname = staticmethod(_os.path.dirname)",
      "    getsize = staticmethod(lambda p: 8192)",
      "class _O:",
      "    path = _P",
      "    @staticmethod",
      "    def makedirs(d, exist_ok=False): MK.append(d)",
      "class _AParser:",
      "    def __init__(self, *a, **k): pass",
      "    def add_argument(self, *a, **k): pass",
      "    def parse_args(self): return ARGS[0]",
      "class _APM:",
      "    ArgumentParser = _AParser",
      "class _J:",
      "    @staticmethod",
      "    def load(*a): return CACHE[0]",
      "    @staticmethod",
      "    def dump(o, f, **kw): JDUMP.append([o, kw])",
      "def _boom(*a, **k): raise RuntimeError('fetch_days called')",
      "def _open(p, mode='r', encoding=None, newline=None):",
      "    OPENREC.append([p, mode, encoding, newline]); return _F()",
      "def _print(*a, **k): PRINTS.append(' '.join(str(x) for x in a))",
      "g = {'math': math, 'datetime': datetime, 'CST': CST, 'os': _O, 'json': _J,",
      "     'open': _open, 'print': _print, 'argparse': _APM, 'fetch_days': _boom,",
      "     'OUT': 'materials/tracks/tracks_all.json',",
      "     'RAW_CACHE': 'materials/tracks/_raw_days_cache.json'}",
      'exec(sys.stdin.buffer.read().decode("utf-8"), g)',
      "hv, rd, dp, mn = g['haversine'], g['radial_decimate'], g['dp_simplify'], g['main']",
      "out = {}",
      "out['hv0'] = hv((39.9, 116.4), (39.9, 116.4)) == 0.0",
      "out['hv1'] = abs(hv((0, 0), (1, 0)) - 111194.92664455874) <= 1e-6",
      "out['hv2'] = abs(hv((0, 0), (0, 1)) - 111194.92664455874) <= 1e-6",
      "out['hv3'] = abs(hv((40, 116), (41, 117)) - 139688.6345468666) <= 1e-6",
      "p0 = (31.2, 121.5); p1 = (31.2005, 121.5); p2 = (31.201, 121.5); p3 = (31.2015, 121.5)",
      "q3 = (31.20051, 121.5); q = (31.20001, 121.5); q2 = (31.20002, 121.5)",
      "out['rd0e'] = rd([], 40) == []",
      "inp1 = [p0]; o1 = rd(inp1, 40)",
      "out['rd0s'] = (o1 == [p0]) and (o1 is not inp1)",
      "inp2 = [p0, p1]; o2 = rd(inp2, 40)",
      "out['rd0p'] = (o2 == [p0, p1]) and (o2 is not inp2)",
      "out['rd1'] = rd([p0, q, q2], 40) == []",
      "out['rd2'] = rd([p0, p1, p2, p3], 40) == [p1, p2, p3]",
      "out['rd4'] = rd([p0, p1, q3], 40) == [p1, q3]",
      "inp3 = [p0]; o3 = dp(inp3, 0.0005)",
      "out['dp0c'] = (o3 == [p0]) and (o3 is not inp3)",
      "out['dp0p'] = dp([p0, p1], 0.0005) == [p0, p1]",
      "out['dp1'] = dp([(0, 0), (1, 0), (2, 0)], 0.0005) == [(0, 0), (2, 0)]",
      "out['dp2a'] = len(dp([(0, 0), (1, 1), (2, 0)], 2.0)) == 2",
      "out['dp2b'] = len(dp([(0, 0), (1, 1), (2, 0)], 0.0005)) == 3",
      "out['dp3a'] = len(dp([(0, 0), (-1, 0), (1, 0)], 0.0005)) == 3",
      "out['dp3b'] = dp([(0, 0), (0.5, 0), (1, 0)], 0.0005) == [(0, 0), (1, 0)]",
      "zz = [(0, 0), (0.0005, 0), (0, 0.0005), (0.0005, 0.0006), (0, 0.001)]",
      "out['dp4'] = dp(zz, 0.0002) == zz",
      "def ns(): return type('NS', (), {'radius_m': 40.0, 'dp_deg': 0.0005, 'refresh': False})()",
      "def run_main():",
      "    ARGS[0] = ns()",
      "    PRINTS.clear(); OPENREC.clear(); MK.clear(); JDUMP.clear()",
      "    mn()",
      "CACHE[0] = {'raw_total': 5, 'days': {'2025-05-01': [",
      "  [0, 0, '2025-05-01T12:00:00.500+08:00'],",
      "  [0.0008, 0, '2025-05-01T12:00:30.700+08:00'],",
      "  [1.0, 1.0, '2025-05-01T13:00:00.000+08:00'],",
      "  [1.0009, 1.0, '2025-05-01T13:00:40.000+08:00'],",
      "  [0, 0, '2025-05-01T12:00:00.900+08:00']]}}",
      "run_main()",
      "doc = JDUMP[0][0]",
      "out['m1'] = {",
      "  'gen': bool(re.match(r'^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\+08:00$', doc['generated'])),",
      "  'source': doc['source'], 'params': doc['params'],",
      "  'days': [[d['date'], d['points']] for d in doc['days']],",
      "  'dumpKw': JDUMP[0][1], 'open': [r[:] for r in OPENREC], 'mk': MK[:], 'p': PRINTS[:]}",
      "CACHE[0] = {'raw_total': 3, 'days': {'2025-05-01': [",
      "  [31.2, 121.5, '2025-05-01T12:00:00+08:00'],",
      "  [31.20001, 121.5, '2025-05-01T12:00:20+08:00'],",
      "  [31.20002, 121.5, '2025-05-01T12:00:40+08:00']]}}",
      "run_main()",
      "out['m2'] = {'days': list(JDUMP[0][0]['days']), 'p': PRINTS[:]}",
      "CACHE[0] = {'raw_total': 1, 'days': {'2025-05-02': [[31.2, 121.5, '2025-05-02T12:00:00+08:00']]}}",
      "run_main()",
      "out['m3'] = {'days': list(JDUMP[0][0]['days']), 'p': PRINTS[:]}",
      "print(json.dumps({'flags': {k: out[k] for k in out if not k.startswith('m')}, 'm1': out['m1'], 'm2': out['m2'], 'm3': out['m3']}, ensure_ascii=False, separators=(',', ':')))",
    ].join("\n");
    const pr = require("child_process").spawnSync("python", ["-I", "-c", ptHarness], { input: ptStdin, encoding: "utf8" });
    if (pr.status !== 0) throw new Error("py 退出 " + pr.status + ": " + (pr.stderr || "").trim().split("\n").slice(-6).join(" | "));
    ptJ = JSON.parse((pr.stdout || "").trim());
  } catch (e) {
    ptBad = e.message;
  }
  const ptFw = '{"hv0":true,"hv1":true,"hv2":true,"hv3":true,"rd0e":true,"rd0s":true,"rd0p":true,"rd1":true,"rd2":true,"rd4":true,"dp0c":true,"dp0p":true,"dp1":true,"dp2a":true,"dp2b":true,"dp3a":true,"dp3b":true,"dp4":true}';
  const ptM1w = '{"gen":true,"source":"neon track_points (TrackRecorder) full pull","params":{"radius_m":40,"dp_deg":0.0005},"days":[["2025-05-01",[[0.0008,0],[1,1],[1.0009,1]]]],"dumpKw":{"ensure_ascii":false,"separators":[",",":"]},"open":[["materials/tracks/_raw_days_cache.json","r","utf-8",null],["materials/tracks/tracks_all.json","w","utf-8",null]],"mk":["materials/tracks"],"p":["loaded raw cache: 5 rows / 1 days","rows(raw)=5 dedup=4 days_with_motion=1","kept_raw_days_points=4 final_points=3","materials/tracks/tracks_all.json: 8 KB"]}';
  const ptM2w = '{"days":[],"p":["loaded raw cache: 3 rows / 1 days","rows(raw)=3 dedup=3 days_with_motion=0","kept_raw_days_points=3 final_points=0","materials/tracks/tracks_all.json: 8 KB"]}';
  const ptM3w = '{"days":[],"p":["loaded raw cache: 1 rows / 1 days","rows(raw)=1 dedup=1 days_with_motion=0","kept_raw_days_points=0 final_points=0","materials/tracks/tracks_all.json: 8 KB"]}';
  ok("S3 py pull_trackpoints_all run", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.flags) === ptFw, ptBad || "flags=" + (ptJ ? JSON.stringify(ptJ.flags) : "null"));
  ok("S3 py pull_trackpoints_all m1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m1) === ptM1w, ptBad || "m1=" + (ptJ ? JSON.stringify(ptJ.m1) : "null"));
  ok("S3 py pull_trackpoints_all m2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m2) === ptM2w, ptBad || "m2=" + (ptJ ? JSON.stringify(ptJ.m2) : "null"));
  ok("S3 py pull_trackpoints_all m3", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m3) === ptM3w, ptBad || "m3=" + (ptJ ? JSON.stringify(ptJ.m3) : "null"));
}

{
  let ptBad = "", ptJ = null;
  try {
    const ptSrc = fs.readFileSync(path.join(ROOT, "pull_trackpoints_all.py"), "utf8");
    const ptStdin = ptSrc.slice(ptSrc.indexOf("def fetch_days"), ptSrc.indexOf("def main()"));
    const ptHarness = [
      "import sys, json",
      "from datetime import datetime, timedelta, timezone",
      "CST = timezone(timedelta(hours=8))",
      "OPREC = []; CREC = []; PRINTS = []; SCRIPTQ = []",
      "class _OpErr(Exception): pass",
      "class _Cur:",
      "    def execute(self, sql, params, *a):",
      "        step = SCRIPTQ[0]; del SCRIPTQ[0]",
      "        OPREC.append([sql, params])",
      "        if step[0] == 'raise': raise _OpErr(step[1])",
      "        self._rows = step[1]",
      "    def fetchall(self): return self._rows",
      "class _Conn:",
      "    def __enter__(self): return self",
      "    def __exit__(self, *a): return False",
      "    def cursor(self): return _Cur()",
      "def _connect(*a, **k):",
      "    CREC.append([list(a), k]); return _Conn()",
      "class _Psycopg:",
      "    OperationalError = _OpErr",
      "    connect = staticmethod(_connect)",
      "def _print(*a, **k): PRINTS.append(' '.join(str(x) for x in a))",
      "g = {'psycopg': _Psycopg, 'database_url': lambda: 'postgres://test', 'CST': CST, 'print': _print}",
      'exec(sys.stdin.buffer.read().decode("utf-8"), g)',
      "fd = g['fetch_days']",
      "out = {}",
      "def T(h, m=0, s=0, day=1): return datetime(2025, 5, day, h, m, s, tzinfo=CST)",
      "def reset(script):",
      "    SCRIPTQ[:] = [list(s) for s in script]",
      "    OPREC.clear(); CREC.clear(); PRINTS.clear()",
      "def fmt(days, raw):",
      "    return [[d, [[p[0], p[1], p[2].isoformat()] for p in pts]] for d, pts in sorted(days.items())], raw",
      "reset([('rows', [(1, 31.2, 121.5, T(12)), (2, 31.2, 121.6, T(13))]), ('rows', [])])",
      "r1 = fd()",
      "out['fd1'] = {'days': fmt(r1[0], r1[1]), 'exec': OPREC[:], 'prints': PRINTS[:], 'connN': len(CREC)}",
      "reset([('rows', [(1, 31.2, 121.5, T(23)), (2, 31.2, 121.5, T(1, day=2))]), ('rows', [])])",
      "r2 = fd()",
      "out['fd2'] = {'days': fmt(r2[0], r2[1]), 'prints': PRINTS[:]}",
      "reset([('raise', 'boom'), ('rows', [(1, 31.2, 121.5, T(12)), (2, 31.2, 121.5, T(12, 5))]), ('rows', [])])",
      "r3 = fd()",
      "out['fd3'] = {'days': fmt(r3[0], r3[1]), 'exec': OPREC[:], 'prints': PRINTS[:], 'connN': len(CREC)}",
      "reset([('raise', 'e1'), ('raise', 'e2'), ('raise', 'e3')])",
      "err4 = ''",
      "try: fd()",
      "except Exception as e: err4 = type(e).__name__ + ':' + str(e)",
      "out['fd4'] = {'err': err4, 'exec': OPREC[:], 'prints': PRINTS[:]}",
      "reset([('rows', [])])",
      "r5 = fd()",
      "out['fd5'] = {'days': fmt(r5[0], r5[1]), 'exec': OPREC[:], 'prints': PRINTS[:]}",
      "reset([('rows', [(1, 31.2, 121.5, T(12)), (2, 31.2, 121.5, T(12, 5))]),",
      "       ('rows', [(3, 31.2, 121.5, T(12, 10)), (4, 31.2, 121.5, T(12, 15))]), ('rows', [])])",
      "r6 = fd()",
      "out['fd6'] = {'days': fmt(r6[0], r6[1]), 'exec': OPREC[:], 'prints': PRINTS[:]}",
      "reset([('rows', [])])",
      "fd()",
      "out['fd7'] = {'conn': CREC[:]}",
      "reset([('rows', [(1, 31, 121, T(12)), (2, 31, 122, T(8, day=2))]), ('rows', [(3, 31, 120, T(10))]), ('rows', [])])",
      "days, total = fd()",
      "assert total == 3 and [p[1] for p in days['2025-05-01']] == [120, 121]",

      "print(json.dumps(out, ensure_ascii=False, separators=(',', ':')))",
    ].join("\n");
    const pr = require("child_process").spawnSync("python", ["-I", "-c", ptHarness], { input: ptStdin, encoding: "utf8" });
    if (pr.status !== 0) throw new Error("py 退出 " + pr.status + ": " + (pr.stderr || "").trim().split("\n").slice(-6).join(" | "));
    ptJ = JSON.parse((pr.stdout || "").trim());
  } catch (e) {
    ptBad = e.message;
  }
  const ptFd1w = '{"days":[[["2025-05-01",[[31.2,121.5,"2025-05-01T12:00:00+08:00"],[31.2,121.6,"2025-05-01T13:00:00+08:00"]]]],2],"exec":[["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[2,20000]]],"prints":["fetched 2 rows (up to id 2)"],"connN":2}';
  const ptFd2w = '{"days":[[["2025-05-01",[[31.2,121.5,"2025-05-01T23:00:00+08:00"]]],["2025-05-02",[[31.2,121.5,"2025-05-02T01:00:00+08:00"]]]],2],"prints":["fetched 2 rows (up to id 2)"]}';
  const ptFd3w = '{"days":[[["2025-05-01",[[31.2,121.5,"2025-05-01T12:00:00+08:00"],[31.2,121.5,"2025-05-01T12:05:00+08:00"]]]],2],"exec":[["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[2,20000]]],"prints":["chunk from id>0 failed (boom), retry 1/3","fetched 2 rows (up to id 2)"],"connN":3}';
  const ptFd4w = '{"err":"_OpErr:e3","exec":[["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]]],"prints":["chunk from id>0 failed (e1), retry 1/3","chunk from id>0 failed (e2), retry 2/3"]}';
  const ptFd5w = '{"days":[[],0],"exec":[["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]]],"prints":[]}';
  const ptFd6w = '{"days":[[["2025-05-01",[[31.2,121.5,"2025-05-01T12:00:00+08:00"],[31.2,121.5,"2025-05-01T12:05:00+08:00"],[31.2,121.5,"2025-05-01T12:10:00+08:00"],[31.2,121.5,"2025-05-01T12:15:00+08:00"]]]],4],"exec":[["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[0,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[2,20000]],["SELECT id, lat, lng, recorded_at FROM track_points WHERE accuracy > 0 AND accuracy < 100 AND id > %s ORDER BY id ASC LIMIT %s",[4,20000]]],"prints":["fetched 2 rows (up to id 2)","fetched 4 rows (up to id 4)"]}';
  const ptFd7w = '{"conn":[[["postgres://test"],{"connect_timeout":30,"keepalives":1,"keepalives_idle":20}]]}';
  ok("S3 py pull_trackpoints_all fd1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd1) === ptFd1w, ptBad || "fd1=" + (ptJ ? JSON.stringify(ptJ.fd1) : "null"));
  ok("S3 py pull_trackpoints_all fd2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd2) === ptFd2w, ptBad || "fd2=" + (ptJ ? JSON.stringify(ptJ.fd2) : "null"));
  ok("S3 py pull_trackpoints_all fd3", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd3) === ptFd3w, ptBad || "fd3=" + (ptJ ? JSON.stringify(ptJ.fd3) : "null"));
  ok("S3 py pull_trackpoints_all fd4", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd4) === ptFd4w, ptBad || "fd4=" + (ptJ ? JSON.stringify(ptJ.fd4) : "null"));
  ok("S3 py pull_trackpoints_all fd5", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd5) === ptFd5w, ptBad || "fd5=" + (ptJ ? JSON.stringify(ptJ.fd5) : "null"));
  ok("S3 py pull_trackpoints_all fd6", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd6) === ptFd6w, ptBad || "fd6=" + (ptJ ? JSON.stringify(ptJ.fd6) : "null"));
  ok("S3 py pull_trackpoints_all fd7", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd7) === ptFd7w, ptBad || "fd7=" + (ptJ ? JSON.stringify(ptJ.fd7) : "null"));
}

{
  let ptBad = "", ptJ = null;
  try {
    const ptSrc = fs.readFileSync(path.join(ROOT, "pull_trackpoints.py"), "utf8");
    const ptStdin = haversine + ptSrc.slice(ptSrc.indexOf("def fetch_day"), ptSrc.indexOf("if __name__", ptSrc.indexOf("def main()")));
    const ptHarness = [
      "import sys, json, math, argparse",
      "sys.stdout.reconfigure(encoding=\"utf-8\")",
      "from datetime import datetime, timedelta, timezone",
      "UTC = timezone.utc",
      "CST = timezone(timedelta(hours=8))",
      "STOP_RADIUS_M = 50.0",
      "STOP_MIN_S = 300",
      "SESSION_GAP_S = 600",
      "SCRIPTQ = []; OPREC = []; CREC = []; PRINTS = []; OPENS = []; FILEBUF = []",
      "class _Cur:",
      "    def execute(self, sql, params, *a):",
      "        step = SCRIPTQ[0]; del SCRIPTQ[0]",
      "        OPREC.append([sql, params])",
      "        self._rows = step",
      "    def fetchall(self): return self._rows",
      "class _Conn:",
      "    def __enter__(self): return self",
      "    def __exit__(self, *a): return False",
      "    def cursor(self): return _Cur()",
      "def _connect(*a, **k):",
      "    CREC.append([list(a), k]); return _Conn()",
      "class _Psycopg:",
      "    connect = staticmethod(_connect)",
      "def _print(*a, **k): PRINTS.append(' '.join(str(x) for x in a))",
      "class _F:",
      "    def __init__(self): self.buf = []",
      "    def __enter__(self): return self",
      "    def __exit__(self, *a): return False",
      "    def write(self, s): FILEBUF.append(s)",
      "def _open(p, *a, **k): OPENS.append(p); return _F()",
      "g = {'math': math, 'argparse': argparse, 'datetime': datetime, 'timedelta': timedelta, 'CST': CST, 'STOP_RADIUS_M': STOP_RADIUS_M, 'STOP_MIN_S': STOP_MIN_S, 'SESSION_GAP_S': SESSION_GAP_S, 'psycopg': _Psycopg, 'database_url': lambda: 'postgres://test', 'json': json, 'open': _open, 'print': _print}",
      "exec(sys.stdin.buffer.read().decode(\"utf-8\"), g)",
      "fd = g['fetch_day']; fsx = g['find_stops']; ss = g['segment_stats']; mn = g['main']",
      "out = {}",
      "def TUTC(h, m=0, s=0): return datetime(2025, 5, 1, h, m, s, tzinfo=UTC)",
      "def TC(h, m=0, s=0): return datetime(2025, 5, 1, h, m, s, tzinfo=CST)",
      "def P(lat, lng, h, m=0, s=0, spd=None):",
      "    return {'lat': lat, 'lng': lng, 'ts': TC(h, m, s).isoformat(), 'spd': spd}",
      "def fmtExec():",
      "    return [[sql, [p.isoformat() for p in params]] for sql, params in OPREC[:]]",
      "def reset(rows):",
      "    SCRIPTQ[:] = [list(r) for r in rows]",
      "    OPREC.clear(); CREC.clear(); PRINTS.clear(); OPENS.clear(); FILEBUF.clear()",
      "rows1 = [",
      "    (31.2, 121.5, 5, 10, 1.5, 90, TUTC(12)),",
      "    (31.2, 121.5, 0, 10, 1.5, 90, TUTC(12, 0, 30)),",
      "    (31.2, 121.5, 100, 10, 1.5, 90, TUTC(12, 0, 40)),",
      "    (31.2000004, 121.5000004, 5, 10, 1.5, 90, TUTC(12)),",
      "    (31.2, 121.6, 99.5, 12, 2.0, 91, TUTC(12, 1)),",
      "]",
      "reset([rows1])",
      "out['fd1'] = {'pts': fd(_Conn().cursor(), '2025-05-01'), 'exec': fmtExec()}",
      "reset([[]])",
      "out['fd2'] = {'pts': fd(_Conn().cursor(), '2025-05-01'), 'exec': fmtExec()}",
      "ptsA = [P(31.2, 121.5, 12, 0, 0, 1.0), P(31.2, 121.5, 12, 3, 0, 1.2), P(31.2, 121.5, 12, 10, 0, 0.5), P(31.3, 121.6, 12, 20, 0, 2.0), P(31.3001, 121.6001, 12, 23, 0, 2.5)]",
      "st1, mv1 = fsx(ptsA)",
      "out['fs1'] = {'stops': st1, 'moves': [list(m) for m in mv1]}",
      "ptsB = [P(31.2, 121.5, 12, 0, 0), P(31.2004, 121.5004, 12, 11, 40)]",
      "st2, mv2 = fsx(ptsB)",
      "out['fs2'] = {'stops': st2, 'moves': [list(m) for m in mv2]}",
      "ptsC = [P(31.2, 121.5, 12), P(31.2, 121.5, 12, 5)]",
      "out['fs3'] = {'stops': fsx(ptsC)[0]}",
      "ptsD = [P(31.2, 121.5, 12), P(31.2, 121.5, 12, 4, 59)]",
      "out['fs4'] = {'moves': [list(m) for m in fsx(ptsD)[1]]}",
      "ptsG = [P(31.2, 121.5, 12), P(31.20005, 121.5, 12, 6)]",
      "st5, mv5 = fsx(ptsG)",
      "out['fs5'] = {'stops': st5, 'moves': [list(m) for m in mv5]}",
      "ptsE = [P(31.2, 121.5, 12, 0, 0, 3.0), P(31.3, 121.6, 12, 23, 0, None)]",
      "out['ss1'] = ss(ptsE, 0, 1)",
      "ptsF = [P(31.2, 121.5, 12, 0, 0), P(31.2001, 121.5001, 12, 1, 0), P(31.2002, 121.5002, 12, 2, 0)]",
      "out['ss2'] = ss(ptsF, 0, 2)",
      "out['ss3'] = ss(ptsF, 2, 2)",
      "reset([rows1])",
      "sys.argv = ['pt', '2025-05-01', 'r147demo']",
      "mn()",
      "out['m1'] = {'opens': OPENS[:], 'file': ''.join(FILEBUF), 'prints': PRINTS[:], 'conn': CREC[:]}",
      "reset([[]])",
      "sys.argv = ['pt', '2025-05-02', 'r147demo']",
      "mn()",
      "out['m2'] = {'opens': OPENS[:], 'file': ''.join(FILEBUF), 'prints': PRINTS[:], 'conn': CREC[:]}",
      "reset([rows1])",
      "sys.argv = ['pt', '2025-05-01', 'r147demo', '--json-only']",
      "mn()",
      "out['m3'] = {'opens': OPENS[:], 'file': ''.join(FILEBUF), 'prints': PRINTS[:]}",
      "print(json.dumps(out, ensure_ascii=False, separators=(',', ':')))",
    ].join("\n");
    const pr = require("child_process").spawnSync("python", ["-I", "-c", ptHarness], { input: ptStdin, encoding: "utf8" });
    if (pr.status !== 0) throw new Error("py 退出 " + pr.status + ": " + (pr.stderr || "").trim().split("\n").slice(-6).join(" | "));
    ptJ = JSON.parse((pr.stdout || "").trim());
  } catch (e) {
    ptBad = e.message;
  }
  const ptfd1w = "{\"pts\":[{\"lat\":31.2,\"lng\":121.5,\"acc\":5,\"alt\":10,\"spd\":1.5,\"hdg\":90,\"ts\":\"2025-05-01T20:00:00+08:00\"},{\"lat\":31.2,\"lng\":121.6,\"acc\":99.5,\"alt\":12,\"spd\":2,\"hdg\":91,\"ts\":\"2025-05-01T20:01:00+08:00\"}],\"exec\":[[\"SELECT lat, lng, accuracy, altitude, speed, heading, recorded_at FROM track_points WHERE recorded_at >= %s AND recorded_at < %s ORDER BY recorded_at ASC, id ASC\",[\"2025-05-01T00:00:00+08:00\",\"2025-05-02T00:00:00+08:00\"]]]}";
  const ptfd2w = "{\"pts\":[],\"exec\":[[\"SELECT lat, lng, accuracy, altitude, speed, heading, recorded_at FROM track_points WHERE recorded_at >= %s AND recorded_at < %s ORDER BY recorded_at ASC, id ASC\",[\"2025-05-01T00:00:00+08:00\",\"2025-05-02T00:00:00+08:00\"]]]}";
  const ptfs1w = "{\"stops\":[{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:10:00+08:00\",\"minutes\":10,\"points\":3,\"lat\":31.2,\"lng\":121.5}],\"moves\":[[3,4]]}";
  const ptfs2w = "{\"stops\":[{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:11:40+08:00\",\"minutes\":12,\"points\":2,\"lat\":31.2,\"lng\":121.5}],\"moves\":[]}";
  const ptfs3w = "{\"stops\":[{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:05:00+08:00\",\"minutes\":5,\"points\":2,\"lat\":31.2,\"lng\":121.5}]}";
  const ptfs4w = "{\"moves\":[[0,1]]}";
  const ptfs5w = "{\"stops\":[{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:06:00+08:00\",\"minutes\":6,\"points\":2,\"lat\":31.2,\"lng\":121.5}],\"moves\":[]}";
  const ptss1w = "{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:23:00+08:00\",\"minutes\":23,\"distance_m\":14629,\"max_speed_ms\":3}";
  const ptss2w = "{\"start\":\"2025-05-01T12:00:00+08:00\",\"end\":\"2025-05-01T12:02:00+08:00\",\"minutes\":2,\"distance_m\":29,\"max_speed_ms\":null}";
  const ptss3w = "{\"start\":\"2025-05-01T12:02:00+08:00\",\"end\":\"2025-05-01T12:02:00+08:00\",\"minutes\":0,\"distance_m\":0,\"max_speed_ms\":null}";
  const ptm1w = "{\"opens\":[\"materials/r147demo/trackpoints_2025-05-01.json\"],\"file\":\"{\\n \\\"date\\\": \\\"2025-05-01\\\",\\n \\\"tz\\\": \\\"UTC+8\\\",\\n \\\"source\\\": \\\"neon track_points (TrackRecorder)\\\",\\n \\\"points\\\": 2,\\n \\\"first_point\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n \\\"last_point\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n \\\"total_distance_m\\\": 9511,\\n \\\"stops\\\": [],\\n \\\"move_segments\\\": [\\n  {\\n   \\\"start\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n   \\\"end\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n   \\\"minutes\\\": 0,\\n   \\\"distance_m\\\": 0,\\n   \\\"max_speed_ms\\\": 1.5\\n  },\\n  {\\n   \\\"start\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n   \\\"end\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n   \\\"minutes\\\": 0,\\n   \\\"distance_m\\\": 0,\\n   \\\"max_speed_ms\\\": 2.0\\n  }\\n ],\\n \\\"raw\\\": [\\n  {\\n   \\\"lat\\\": 31.2,\\n   \\\"lng\\\": 121.5,\\n   \\\"acc\\\": 5,\\n   \\\"alt\\\": 10,\\n   \\\"spd\\\": 1.5,\\n   \\\"hdg\\\": 90,\\n   \\\"ts\\\": \\\"2025-05-01T20:00:00+08:00\\\"\\n  },\\n  {\\n   \\\"lat\\\": 31.2,\\n   \\\"lng\\\": 121.6,\\n   \\\"acc\\\": 99.5,\\n   \\\"alt\\\": 12,\\n   \\\"spd\\\": 2.0,\\n   \\\"hdg\\\": 91,\\n   \\\"ts\\\": \\\"2025-05-01T20:01:00+08:00\\\"\\n  }\\n ]\\n}\",\"prints\":[\"materials/r147demo/trackpoints_2025-05-01.json: 2 points, 9511 m, 0 stops, 2 move segments\",\"\\n== 停留 ==\",\"== 移动段 ==\",\"  20:00-20:00     0min      0m max=1.5m/s\",\"  20:01-20:01     0min      0m max=2.0m/s\"],\"conn\":[[[\"postgres://test\"],{}]]}";
  const ptm2w = "{\"opens\":[\"materials/r147demo/trackpoints_2025-05-02.json\"],\"file\":\"{\\n \\\"date\\\": \\\"2025-05-02\\\",\\n \\\"tz\\\": \\\"UTC+8\\\",\\n \\\"source\\\": \\\"neon track_points (TrackRecorder)\\\",\\n \\\"points\\\": 0,\\n \\\"first_point\\\": null,\\n \\\"last_point\\\": null,\\n \\\"total_distance_m\\\": 0,\\n \\\"stops\\\": [],\\n \\\"move_segments\\\": [],\\n \\\"raw\\\": []\\n}\",\"prints\":[\"materials/r147demo/trackpoints_2025-05-02.json: 0 points, 0 m, 0 stops, 0 move segments\",\"\\n== 停留 ==\",\"== 移动段 ==\"],\"conn\":[[[\"postgres://test\"],{}]]}";
  const ptm3w = "{\"opens\":[\"materials/r147demo/trackpoints_2025-05-01.json\"],\"file\":\"{\\n \\\"date\\\": \\\"2025-05-01\\\",\\n \\\"tz\\\": \\\"UTC+8\\\",\\n \\\"source\\\": \\\"neon track_points (TrackRecorder)\\\",\\n \\\"points\\\": 2,\\n \\\"first_point\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n \\\"last_point\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n \\\"total_distance_m\\\": 9511,\\n \\\"stops\\\": [],\\n \\\"move_segments\\\": [\\n  {\\n   \\\"start\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n   \\\"end\\\": \\\"2025-05-01T20:00:00+08:00\\\",\\n   \\\"minutes\\\": 0,\\n   \\\"distance_m\\\": 0,\\n   \\\"max_speed_ms\\\": 1.5\\n  },\\n  {\\n   \\\"start\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n   \\\"end\\\": \\\"2025-05-01T20:01:00+08:00\\\",\\n   \\\"minutes\\\": 0,\\n   \\\"distance_m\\\": 0,\\n   \\\"max_speed_ms\\\": 2.0\\n  }\\n ],\\n \\\"raw\\\": [\\n  {\\n   \\\"lat\\\": 31.2,\\n   \\\"lng\\\": 121.5,\\n   \\\"acc\\\": 5,\\n   \\\"alt\\\": 10,\\n   \\\"spd\\\": 1.5,\\n   \\\"hdg\\\": 90,\\n   \\\"ts\\\": \\\"2025-05-01T20:00:00+08:00\\\"\\n  },\\n  {\\n   \\\"lat\\\": 31.2,\\n   \\\"lng\\\": 121.6,\\n   \\\"acc\\\": 99.5,\\n   \\\"alt\\\": 12,\\n   \\\"spd\\\": 2.0,\\n   \\\"hdg\\\": 91,\\n   \\\"ts\\\": \\\"2025-05-01T20:01:00+08:00\\\"\\n  }\\n ]\\n}\",\"prints\":[\"materials/r147demo/trackpoints_2025-05-01.json: 2 points, 9511 m, 0 stops, 2 move segments\"]}";
  ok("S3 py pull_trackpoints fd1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd1) === ptfd1w, ptBad || "fd1=" + (ptJ ? JSON.stringify(ptJ.fd1) : "null"));
  ok("S3 py pull_trackpoints fd2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fd2) === ptfd2w, ptBad || "fd2=" + (ptJ ? JSON.stringify(ptJ.fd2) : "null"));
  ok("S3 py pull_trackpoints fs1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fs1) === ptfs1w, ptBad || "fs1=" + (ptJ ? JSON.stringify(ptJ.fs1) : "null"));
  ok("S3 py pull_trackpoints fs2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fs2) === ptfs2w, ptBad || "fs2=" + (ptJ ? JSON.stringify(ptJ.fs2) : "null"));
  ok("S3 py pull_trackpoints fs3", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fs3) === ptfs3w, ptBad || "fs3=" + (ptJ ? JSON.stringify(ptJ.fs3) : "null"));
  ok("S3 py pull_trackpoints fs4", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fs4) === ptfs4w, ptBad || "fs4=" + (ptJ ? JSON.stringify(ptJ.fs4) : "null"));
  ok("S3 py pull_trackpoints fs5", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.fs5) === ptfs5w, ptBad || "fs5=" + (ptJ ? JSON.stringify(ptJ.fs5) : "null"));
  ok("S3 py pull_trackpoints ss1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.ss1) === ptss1w, ptBad || "ss1=" + (ptJ ? JSON.stringify(ptJ.ss1) : "null"));
  ok("S3 py pull_trackpoints ss2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.ss2) === ptss2w, ptBad || "ss2=" + (ptJ ? JSON.stringify(ptJ.ss2) : "null"));
  ok("S3 py pull_trackpoints ss3", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.ss3) === ptss3w, ptBad || "ss3=" + (ptJ ? JSON.stringify(ptJ.ss3) : "null"));
  ok("S3 py pull_trackpoints m1", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m1) === ptm1w, ptBad || "m1=" + (ptJ ? JSON.stringify(ptJ.m1) : "null"));
  ok("S3 py pull_trackpoints m2", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m2) === ptm2w, ptBad || "m2=" + (ptJ ? JSON.stringify(ptJ.m2) : "null"));
  ok("S3 py pull_trackpoints m3", ptBad === "" && ptJ !== null && JSON.stringify(ptJ.m3) === ptm3w, ptBad || "m3=" + (ptJ ? JSON.stringify(ptJ.m3) : "null"));
}
