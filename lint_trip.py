# -*- coding: utf-8 -*-
"""游记文风 lint —— 山河手帖写作工作流的可机械检查部分。

对标开源 prose linter（Vale / proselint）的思路：风格规则要么进 skill 供人执行，
要么做成这里可自动检查的条目。用法：

    python -I lint_trip.py trip5.md        # 单篇检查
    python -I lint_trip.py trip1.md trip2.md ...  # 多篇

退出码：有 ERROR 返回 1。WARN 不挡发布，但修订轮里要逐条回应。

规则来源（skill「多轮修订与违和感诊断」一节）：
  R1 front-matter 五项齐全，excerpt ≤3 句
  R2 禁词与空洞感叹
  R3 正文无"几点几分"式钟点（引号/图注/front-matter 除外）
  R4 段末金句配额：全文点题短句 ≤4，且不许连续两节都以短句收尾
  R5 分号并列：一段最多一处"；"
  R6 括号翻译：全文 ≤3 处（专名后的（中文）式注音）
  R7 图片/视频文件存在；图注不带感叹号
  R8 小节均质度：≥3 个小节都只有 ≤2 个正文段 → 报"流水账结构"
  R9 人在场：含"我/我们/动作动词"的正文段占比 < 50% 报警
  R10 单节媒体配额：任一小节图+视频 > 6 报错（阈值以 trip1 校准——用户验收过的
      金标准单节最多 6；2026-12-04 trip5 第六轮反馈起生效：超配的节就是幻灯片节奏）
  R11 全文媒体预算：图+视频总数 > 预算报错；预算读 front-matter `image_budget:`，
      缺省 24（trip1-3 为 17-19，trip4=27 与 trip5 v5=36 均为未策展的"全收"档案）
  R12 节奏指纹报告：段长 min/均值/max 与每节「段数×媒体数」分布随摘要打印（报告项，
      不判错——重写轮的前后对比靠人工看它是否真的变了）
"""
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent

BANNED = [
    "美哭了", "太治愈", "治愈系", "绝绝子", "人间值得", "此生必去",
    "非常漂亮", "充满了烟火气", "打卡圣地", "不虚此行", "流连忘返",
]
CLOCK = re.compile(r"\d{1,2}[点时]\d{1,2}分|\d{1,2}点(?!前|后|的)|\d{1,2}:\d{2}")
CJK_SHORT_END = re.compile(r"([^\d]{1,14})[。]")
PAREN_TRANS = re.compile(r"[A-Za-zА-Яа-яЁё]{2,}（[^）]{1,14}）")
ACTION = re.compile(r"我|我们|买了|尝了|咬|吃|走|进|坐|试|蹭|递|拎|举|拆|掏|抬|挤")


def fail(msgs, level, line, msg):
    msgs.append((level, line, msg))


def lint(path):
    text = Path(path).read_text(encoding="utf-8")
    msgs = []
    lines = text.splitlines()

    # ---- front-matter ----
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    fm, body = {}, text
    if m:
        fm_raw = m.group(1)
        body = text[m.end():]
        for row in fm_raw.splitlines():
            if ":" in row:
                k, _, v = row.partition(":")
                fm[k.strip()] = v.strip()
    for k in ("title", "date", "location", "cover", "spots", "excerpt"):
        if k not in fm or not fm[k]:
            fail(msgs, "ERROR", 1, f"front-matter 缺 {k}")
    exc = fm.get("excerpt", "")
    if exc and exc.count("。") + exc.count("！") + exc.count("？") > 3:
        fail(msgs, "WARN", 1, "excerpt 超过 3 句")

    # split sections by H1 (line numbers are absolute, front-matter included)
    section_re = re.compile(r"^# (.+)", re.M)
    heads = list(section_re.finditer(body))
    fm_lines = text[: len(text) - len(body)].count("\n")  # lines consumed by front-matter block
    sections = []
    for i, h in enumerate(heads):
        end = heads[i + 1].start() if i + 1 < len(heads) else len(body)
        off = body[: h.start()].count("\n") + fm_lines + 1  # 1-based file line of the heading
        sections.append((h.group(1).strip(), body[h.end():end], off))

    # prose paragraphs = non-empty, not image/video/html/bullet/caption
    def prose_paras(chunk, base_line):
        out = []
        cur, cur_line = [], base_line
        ln = base_line
        for row in chunk.splitlines():
            ln += 1
            s = row.strip()
            if not s or s.startswith(("![", "<", "-", "#", ">")) or s.startswith(("|", "```")):
                if cur:
                    out.append((" ".join(cur), cur_line))
                    cur = []
                continue
            if not cur:
                cur_line = ln
            cur.append(s)
        if cur:
            out.append((" ".join(cur), cur_line))
        return out

    all_prose = []
    for title, chunk, off in sections:
        for p, pln in prose_paras(chunk, off):
            all_prose.append((p, pln, title))

    # R2 banned words
    for w in BANNED:
        for i, row in enumerate(lines, 1):
            if w in row and not row.strip().startswith("#"):
                fail(msgs, "ERROR", i, f"禁词「{w}」")

    # R3 clock times in prose only
    for p, pln, t in all_prose:
        for hit in CLOCK.finditer(p):
            seg = p[max(0, hit.start() - 2):hit.end() + 2]
            if "「" in p[:hit.start()][-8:] or "“" in p[:hit.start()][-8:]:
                continue
            fail(msgs, "WARN", pln, f"钟点式表述「{hit.group()}」（…{seg}…）→ 换清晨/正午/入夜")

    # R4 punchy endings: final sentence short AND few clauses
    def punch_tail(p):
        tail = [x for x in re.split(r"[。！？]", p.strip()) if x]
        if not tail:
            return None
        s = tail[-1]
        if s.endswith("："):  # 引导句不是点题句
            return None
        clauses = re.split(r"[，、——…：;]", s)
        if len(s) <= 16 and len([c for c in clauses if c.strip()]) <= 2:
            return s
        return None

    punches, dash_tails, section_last = [], [], []
    for p, pln, t in all_prose:
        s = punch_tail(p)
        if s:
            punches.append((pln, s, t))
        m = re.search(r"——[^。——！？]{1,16}[。！？]\s*$", p)
        if m:
            dash_tails.append((pln, m.group().strip("——。！？"), t))
    for title, chunk, off in sections:
        paras = prose_paras(chunk, off)
        if paras:
            section_last.append((title, punch_tail(paras[-1][0]) or ""))
    if len(punches) > 5:
        for pln, s, t in punches:
            fail(msgs, "WARN", pln, f"段末点题短句「{s}」（{t}）——全文配额 5，当前 {len(punches)}")
    if len(dash_tails) > 2:
        for pln, s, t in dash_tails:
            fail(msgs, "WARN", pln, f"段末「——」粘着的升华句「{s}」（{t}）——全文配额 2，当前 {len(dash_tails)}")
    prev = None
    for t, s in section_last:
        if prev and s and prev[1]:
            fail(msgs, "WARN", 0, f"相邻小节都以短句收尾：{prev[0]} → {t}，节奏同构")
        prev = (t, s)

    # R5 semicolon chains
    for p, pln, t in all_prose:
        if p.count("；") >= 2:
            fail(msgs, "WARN", pln, f"一段内 {p.count('；')} 处「；」并列（{t}）——拆句")

    # R6 paren translations
    trans = [(pln, t.group(), t) for p, pln, t in all_prose for t in PAREN_TRANS.finditer(p)]
    if len(trans) > 3:
        for pln, s, t in trans:
            fail(msgs, "WARN", pln, f"括号翻译「{s}」——全文配额 3，当前 {len(trans)}")

    # R7 media existence & captions
    for i, row in enumerate(lines, 1):
        for alt, p in re.findall(r"!\[([^\]]*)\]\(([^)]+)\)", row):
            if not (REPO / p).exists():
                fail(msgs, "ERROR", i, f"图片不存在 {p}")
            if "！" in alt:
                fail(msgs, "WARN", i, f"图注带感叹号：{alt}")
        for p in re.findall(r'(?:src|poster)="([^"]+)"', row):
            if not (REPO / p).exists():
                fail(msgs, "ERROR", i, f"视频文件不存在 {p}")

    # R8 section uniformity
    thin = 0
    for title, chunk, off in sections:
        if len(prose_paras(chunk, off)) <= 2:
            thin += 1
    if thin >= 3:
        fail(msgs, "WARN", 0, f"{thin} 个小节只有 ≤2 个正文段——小节均质/流水账结构（trip1 每节约 3-5 段）")

    # R9 presence
    if all_prose:
        act = sum(1 for p, _, _ in all_prose if ACTION.search(p))
        ratio = act / len(all_prose)
        if ratio < 0.5:
            fail(msgs, "WARN", 0, f"人在场占比 {ratio:.0%}（{act}/{len(all_prose)}）——静物段太多，加回'我做了什么'")

    # R10 per-section media quota + R11 total budget (count <img> blocks and <video>, not posters)
    def media_count(chunk):
        return (len(re.findall(r"!\[[^\]]*\]\(", chunk))
                + len(re.findall(r"<video\b", chunk)))
    sec_media = [(t, media_count(chunk)) for t, chunk, _ in sections]
    for t, n in sec_media:
        if n > 6:
            fail(msgs, "ERROR", 0, f"小节「{t}」含 {n} 个图/视频——单节配额 6（trip1 校准），超配即幻灯片节奏，做选图策展")
    total_media = sum(n for _, n in sec_media)
    budget = int(fm.get("image_budget", 24))
    if total_media > budget:
        fail(msgs, "ERROR", 0, f"全文图+视频 {total_media} 超预算 {budget}——图集是叙事素材不是存档，每图回答'它推进了什么'，答不上就撤")

    return msgs, {
        "sections": [t for t, _, _ in sections],
        "prose": len(all_prose),
        "punch": len(punches) + len(dash_tails),
        "presence": f"{act/len(all_prose):.0%}" if all_prose else "n/a",
        # R12 rhythm fingerprint (report-only)
        "per_section": " · ".join(f"{t}={n}" for t, n in sec_media if n or True),
        "para_lengths": [len(p) for p, _, _ in all_prose],
    }


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    args = [a for a in sys.argv[1:] if not a.startswith("-")]
    if not args:
        print(__doc__)
        return 2
    bad = 0
    for path in args:
        msgs, info = lint(path)
        ls = info.get("para_lengths") or [0]
        print(f"\n== {path} ==  小节 {len(info['sections'])} · 正文段 {info['prose']} · 点题句 {info['punch']} · 人在场 {info['presence']}")
        print(f"   节奏指纹: 段长 min {min(ls)} / 均值 {sum(ls)//len(ls)} / max {max(ls)} ｜每节媒体 {info.get('per_section', '')}")
        if not msgs:
            print("   PASS")
        for level, line, msg in sorted(msgs, key=lambda x: (x[1], x[0])):
            print(f"   {level:5s} L{line}: {msg}")
            if level == "ERROR":
                bad = 1
    return bad


if __name__ == "__main__":
    sys.exit(main())
