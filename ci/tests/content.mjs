import { ROOT, MP, IDX, fs, path, vm, require, DB, ok } from "./helpers.mjs";
const indexHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const tplSrc = fs.readFileSync(path.join(ROOT, "templates/trip.html"), "utf8");
const { visited, journeys } = DB;
const ART_BYTES = Buffer.byteLength(JSON.stringify(DB));
const TRACK_PTS = (DB.tracks || []).reduce((n, t) => n + (t.points || t.polyline || []).length, 0);
ok("S1 budget articles bytes <= 524288", ART_BYTES <= 524288, String(ART_BYTES));
ok("S1 budget track points <= 12000", TRACK_PTS <= 12000, String(TRACK_PTS));
const numIds = (arr) => arr.map(Number).sort((a, b) => a - b);
const CFG_IDS = numIds((JSON.parse(fs.readFileSync(path.join(ROOT, "trips-config.json"), "utf8")).trips || []).map((t) => t.id));
const JS_IDS = numIds((DB.trips || []).map((t) => t.id));
const MD_IDS = numIds(
  fs
    .readdirSync(ROOT)
    .filter((f) => /^trip\d+\.md$/.test(f))
    .map((f) => f.match(/^trip(\d+)\.md$/)[1])
);
ok("S1 trips three-source ids", JSON.stringify(CFG_IDS) === JSON.stringify(JS_IDS) && JSON.stringify(CFG_IDS) === JSON.stringify(MD_IDS), `cfg[${CFG_IDS}] js[${JS_IDS}] md[${MD_IDS}]`);
ok(
  "S1 trips articles body per id",
  (DB.trips || []).every((t) => Array.isArray((DB.articles || {})[t.id]?.blocks) && DB.articles[t.id].blocks.length > 5)
);
let bodyPlain = true;
for (const t of DB.trips || []) {
  for (const b of ((DB.articles || {})[t.id] || {}).blocks || []) {
    for (const v of [b.x, b.alt, b.cap]) {
      if (typeof v === "string" && /[<&>]/.test(v)) bodyPlain = false;
    }
  }
}
ok("S1 articles body text-only", bodyPlain);
let mdVideo = 0, mdImg = 0;
for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
  const txt = fs.readFileSync(path.join(ROOT, f), "utf8");
  mdVideo += (txt.match(/<figure><video/g) || []).length;
  mdImg += (txt.match(/^!\[/gm) || []).length;
}
const jsVideo = (DB.trips || []).reduce((s, t) => s + ((DB.articles[t.id] || {}).blocks || []).filter((b) => b.t === "video").length, 0);
const jsImg = (DB.trips || []).reduce((s, t) => s + ((DB.articles[t.id] || {}).blocks || []).filter((b) => b.t === "img").length, 0);
ok("S1 articles media parity", mdVideo === jsVideo && mdImg === jsImg, `md v${mdVideo}/i${mdImg} js v${jsVideo}/i${jsImg}`);
let mdMediaDiskOk = true, mdMediaDiskBad = "";
const mdMedia = {}; // id -> {img:[basename], vsrc:[], vposter:[]}
for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
  const id = f.match(/^trip(\d+)\.md$/)[1];
  const txt = fs.readFileSync(path.join(ROOT, f), "utf8");
  mdMedia[id] = {
    img: [...txt.matchAll(/^!\[[^\]]*\]\(([^)\s]+)\)/gm)].map((m) => m[1].split("/").pop()),
    vsrc: [...txt.matchAll(/<figure><video\b[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1].split("/").pop()),
    vposter: [...txt.matchAll(/<figure><video\b[^>]*\sposter="([^"]*)"/g)].map((m) => m[1].split("/").pop()),
  };
  const paths = [
    ...[...txt.matchAll(/^!\[[^\]]*\]\(([^)\s]+)\)/gm)].map((m) => m[1]),
    ...[...txt.matchAll(/<figure><video\b[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1]),
    ...[...txt.matchAll(/<figure><video\b[^>]*\sposter="([^"]*)"/g)].map((m) => m[1]),
  ].filter((p) => !/^https?:/.test(p));
  for (const p of paths) {
    if (!fs.existsSync(path.join(ROOT, p)) && mdMediaDiskOk) { mdMediaDiskOk = false; mdMediaDiskBad = `${f} missing ${p}`; }
  }
}
ok("S1 md media disk inventory", mdMediaDiskOk, mdMediaDiskBad);
let mdMediaFmtOk = true, mdMediaFmtBad = "";
const mediaFmt = (p) => {
  if (!mdMediaFmtOk) return;
  const ext = p.toLowerCase().split(".").pop();
  const sig = { webp: (b) => b.length >= 12 && b.slice(0, 4).toString("latin1") === "RIFF" && b.slice(8, 12).toString("latin1") === "WEBP",
    mp4: (b) => b.length >= 8 && b.slice(4, 8).toString("latin1") === "ftyp",
    jpg: (b) => b.length >= 3 && b.slice(0, 3).toString("hex") === "ffd8ff" }[ext];
  if (!sig) return;
  const fp = path.join(ROOT, p);
  if (!fs.existsSync(fp)) return;
  const fh = fs.openSync(fp, "r");
  try { const b = Buffer.alloc(12); fs.readSync(fh, b, 0, 12, 0); if (!sig(b)) { mdMediaFmtOk = false; mdMediaFmtBad = `${p} 内容不是 ${ext}`; } }
  finally { fs.closeSync(fh); }
};
for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
  const txt = fs.readFileSync(path.join(ROOT, f), "utf8");
  for (const p of [
    ...[...txt.matchAll(/^!\[[^\]]*\]\(([^)\s]+)\)/gm)].map((m) => m[1]),
    ...[...txt.matchAll(/<figure><video\b[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1]),
    ...[...txt.matchAll(/<figure><video\b[^>]*\sposter="([^"]*)"/g)].map((m) => m[1]),
  ].filter((p) => !/^https?:/.test(p))) mediaFmt(p);
}
for (const t of DB.trips || []) if (t.cover && !/^https?:/.test(t.cover)) mediaFmt(t.cover);
ok("S1 md media format magic", mdMediaFmtOk, mdMediaFmtBad);
{
  const fp = path.join(ROOT, "favicon.svg");
  let svgOk = true, svgBad = "";
  if (fs.existsSync(fp)) {
    const head = fs.readFileSync(fp).slice(0, 64).toString("utf8");
    if (!/^\uFEFF?\s*(?:<\?xml[\s\S]*?\?>\s*)?<svg[\s>]/.test(head)) { svgOk = false; svgBad = "内容不是 svg"; }
  }
  ok("S3 favicon.svg family magic", svgOk, svgBad);
}
{
  const fp = path.join(ROOT, ".nojekyll");
  const nojOk = fs.existsSync(fp);
  ok("S3 .nojekyll pages contract", nojOk, nojOk ? "" : "缺失：Pages 将跑 Jekyll 转换带 frontmatter 的 trip*.md 撞壳页");
}
{
  let giOk = true, giBad = "";
  let raw = "";
  try { raw = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8"); } catch { giOk = false; giBad = ".gitignore 缺失"; }
  if (giOk) {
    raw = raw.replace(/^\uFEFF/, "");
    const eff = raw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#") && !l.startsWith("!"));
    const need = ["ci/profiles/*.key", "/.local/", "ci/output/", "ci/out/", ".zcode/", "node_modules/", "materials/tracks/_raw_days_cache.json"];
    const miss = need.filter((k) => !eff.includes(k));
    if (miss.length) { giOk = false; giBad = "安全豁免条目缺失: " + miss.join(","); }
    if (giOk) {
      let tracked = [];
      try {
        tracked = require("child_process").execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
      } catch (e) { giOk = false; giBad = "git ls-files 失败: " + String(e).slice(0, 60); }
      if (giOk) {
        const ESC = /[.+^${}()|[\]\\]/;
        const toRe = (p) => {
          const body = p.endsWith("/") ? p.slice(0, -1) : p;
          let r = "";
          for (let i = 0; i < body.length; i++) {
            const c = body[i];
            if (c === "*") { if (body[i + 1] === "*") { r += ".*"; i++; if (body[i + 1] === "/") i++; } else r += "[^/]*"; }
            else if (c === "?") r += "[^/]";
            else r += ESC.test(c) ? "\\" + c : c;
          }
          return body.includes("/") ? new RegExp("^" + r + "$") : new RegExp("(^|/)" + r + "$");
        };
        outer: for (const p of eff) {
          const re = toRe(p);
          for (const t of tracked) if (re.test(t)) { giOk = false; giBad = "gitignore 条目命中 tracked: " + p + " <- " + t; break outer; }
        }
      }
    }
  }
  ok("S3 .gitignore key entries + tracked conflict", giOk, giBad);
}
let mdJsSetOk = true, mdJsSetBad = "";
for (const t of DB.trips || []) {
  const m = mdMedia[String(t.id)];
  const blocks = (DB.articles[t.id] || {}).blocks || [];
  const js = {
    img: blocks.filter((b) => b.t === "img").map((b) => String(b.src || "").split("/").pop()),
    vsrc: blocks.filter((b) => b.t === "video").map((b) => String(b.src || "").split("/").pop()),
    vposter: blocks.filter((b) => b.t === "video").map((b) => String(b.poster || "").split("/").pop()),
  };
  for (const k of ["img", "vsrc", "vposter"]) {
    const mm = (m && m[k]) || [];
    const oM = mm.filter((x) => !js[k].includes(x));
    const oJ = js[k].filter((x) => !mm.includes(x));
    if ((oM.length || oJ.length) && mdJsSetOk) { mdJsSetOk = false; mdJsSetBad = `trip${t.id} ${k} onlyMd=${oM} onlyJs=${oJ}`; }
  }
}
ok("S1 md/js media set parity", mdJsSetOk, mdJsSetBad);
let coverOk = true, coverBad = "";
const coverCheck = (id, c) => {
  if (coverOk) {
    if (typeof c !== "string" || !/^https?:\/\/tokeiyo929\.github\.io\//.test(c)) {
      coverOk = false; coverBad = `trip${id} cover not local URL: ${String(c).slice(0, 40)}`; return;
    }
    const p = c.replace(/^https?:\/\/[^/]+\//, "").replace(/^travel-articles\//, "");
    if (!fs.existsSync(path.join(ROOT, p))) { coverOk = false; coverBad = `trip${id} cover missing ${p}`; }
  }
};
for (const t of DB.trips || []) coverCheck(t.id, t.cover);
for (const [id, a] of Object.entries(DB.articles || {})) coverCheck(id, a.cover);
ok("S1 articles cover disk inventory", coverOk, coverBad);
const cspOf = (s) => (s.match(/Content-Security-Policy"\s+content="([^"]+)"/) || [])[1] || "";
ok(
  "S3 index.html CSP parity with trip template",
  cspOf(indexHtml) !== "" && cspOf(indexHtml) === cspOf(tplSrc)
);
const sitePages = ["index.html", "404.html"].concat(
  fs.readdirSync(ROOT).filter((f) => /^trip\d+\.html$/.test(f))
);
const unsafePages = sitePages.filter(
  (f) => fs.readFileSync(path.join(ROOT, f), "utf8").includes("'unsafe-inline'")
);
ok("S3 site pages no unsafe-inline", unsafePages.length === 0, unsafePages.join(","));
ok(
  "S3 index.html no inline script/style",
  !/<style[\s>]/.test(indexHtml) && !/<script(?![^>]*\bsrc=)[^>]*>/.test(indexHtml)
);
const SITE_BASE = "https://tokeiyo929.github.io/travel-articles";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const metaOf = (html, kind, name) =>
  (html.match(new RegExp(`<meta ${kind}="${name}" content="([^"]*)"`)) || [])[1];
const socialCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "trips-config.json"), "utf8"));
const socialTripPages = fs.readdirSync(ROOT).filter((f) => /^trip\d+\.html$/.test(f));
const socialCfgByLink = Object.fromEntries(socialCfg.trips.map((t) => [t.link, t]));
const descBad = socialTripPages.filter(
  (f) => metaOf(fs.readFileSync(path.join(ROOT, f), "utf8"), "name", "description")
    !== esc(socialCfgByLink[f]?.excerpt || "")
);
ok(
  "S3 trip pages description == config excerpt",
  socialTripPages.length === socialCfg.trips.length && descBad.length === 0,
  descBad.join(",")
);
const ogIdBad = socialTripPages.filter((f) => {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  return metaOf(html, "property", "og:type") !== "article" ||
    metaOf(html, "property", "og:title") !== esc(socialCfgByLink[f]?.title || "") ||
    metaOf(html, "property", "og:site_name") !== "山河手帖" ||
    metaOf(html, "property", "og:locale") !== "zh_CN";
});
ok("S3 trip pages og identity", ogIdBad.length === 0, ogIdBad.join(","));
const urlBad = socialTripPages.filter((f) => {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  const expect = `${SITE_BASE}/${f}`;
  const canonical = (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
  return canonical !== expect || metaOf(html, "property", "og:url") !== expect;
});
ok("S3 trip pages canonical+og:url absolute", urlBad.length === 0, urlBad.join(","));
const imgBad = socialTripPages.filter((f) => {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  const img = metaOf(html, "property", "og:image");
  return !(img || "").startsWith(SITE_BASE + "/") ||
    !fs.existsSync(path.join(ROOT, img.slice(SITE_BASE.length + 1)));
});
ok("S3 trip pages og:image exists on disk", imgBad.length === 0, imgBad.join(","));
const ogImgBad = socialTripPages.filter((f) => {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  const img = (metaOf(html, "property", "og:image") || "").replace(SITE_BASE + "/", "");
  return img !== (socialCfgByLink[f]?.cover || "");
});
ok("S3 trip pages og:image == config cover", ogImgBad.length === 0, ogImgBad.join(","));
const visTitleBad = socialTripPages.filter((f) => {
  const html = fs.readFileSync(path.join(ROOT, f), "utf8");
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
  const h1 = (html.match(/<h1[^>]*>([^<]*)<\/h1>/g) || []).map((m) => m.replace(/<[^>]+>/g, ""));
  const t = socialCfgByLink[f]?.title || "";
  return title !== t + " · 山河手帖" || h1.length !== 1 || h1[0] !== t;
});
ok("S3 trip pages visible h1/title == config title", visTitleBad.length === 0, visTitleBad.join(","));
const idxTitle = (indexHtml.match(/<title>([^<]*)<\/title>/) || [])[1];
const idxCanonical = (indexHtml.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
const idxImg = metaOf(indexHtml, "property", "og:image");
ok(
  "S3 index.html social meta suite",
  (metaOf(indexHtml, "name", "description") || "").length > 0 &&
    idxCanonical === SITE_BASE + "/" &&
    metaOf(indexHtml, "property", "og:type") === "website" &&
    metaOf(indexHtml, "property", "og:title") === idxTitle &&
    (idxImg || "").startsWith(SITE_BASE + "/") &&
    fs.existsSync(path.join(ROOT, idxImg.slice(SITE_BASE.length + 1)))
);
const newestTripPage = socialTripPages
  .slice()
  .sort((a, b) => (socialCfgByLink[a]?.date || "").localeCompare(socialCfgByLink[b]?.date || ""))
  .at(-1);
const newestCover = newestTripPage
  ? metaOf(fs.readFileSync(path.join(ROOT, newestTripPage), "utf8"), "property", "og:image")
  : "";
ok(
  "S3 index og:image == newest trip cover",
  (idxImg || "") !== "" && idxImg === newestCover,
  `index=${idxImg}, newest(${newestTripPage})=${newestCover}`
);
const sitemapPath = path.join(ROOT, "sitemap.xml");
const sitemapXml = fs.existsSync(sitemapPath) ? fs.readFileSync(sitemapPath, "utf8") : "";
const sitemapEntries = [...sitemapXml.matchAll(/<url>\s*<loc>([^<]*)<\/loc>\s*<lastmod>([^<]*)<\/lastmod>\s*<\/url>/g)];
const sitemapMap = Object.fromEntries(sitemapEntries.map((m) => [m[1], m[2]]));
const expectLocs = [SITE_BASE + "/", ...socialTripPages.map((f) => `${SITE_BASE}/${f}`)].sort();
const gotLocs = Object.keys(sitemapMap).sort();
ok(
  "S3 sitemap urls == site pages",
  sitemapXml.includes("http://www.sitemaps.org/schemas/sitemap/0.9") &&
    sitemapXml.includes('encoding="UTF-8"') &&
    expectLocs.length === gotLocs.length &&
    expectLocs.every((u, i) => u === gotLocs[i]),
  `expect ${expectLocs.length} locs, got ${gotLocs.length}${gotLocs.length ? ": " + gotLocs.join(",") : ""}`
);
const cfgDates = socialTripPages.map((f) => socialCfgByLink[f]?.date || "");
const lastmodBad = expectLocs.filter((u) => {
  const want = u === SITE_BASE + "/"
    ? cfgDates.slice().sort().at(-1)
    : socialCfgByLink[u.slice(SITE_BASE.length + 1)]?.date || "";
  return sitemapMap[u] !== want;
});
ok("S3 sitemap lastmod == config dates", lastmodBad.length === 0, lastmodBad.join(","));
{
  const sx = sitemapXml.replace(/^\uFEFF/, "");
  const swBad = [];
  if (!/^<\?xml\s+version="[^"]+"\s+encoding="[^"]+"\s*\?>/.test(sx))
    swBad.push("XML 声明形态/闭合坏");
  const tagStack = [];
  for (const m of sx.matchAll(/<(\/?)([A-Za-z][A-Za-z0-9-]*)([^>]*)>/g)) {
    if (m[3].trimEnd().endsWith("/")) continue;
    if (m[1]) {
      const top = tagStack.pop();
      if (top !== m[2]) { swBad.push(`标签交叉: </${m[2]}> 弹栈得 ${top}`); break; }
    } else tagStack.push(m[2]);
  }
  if (!swBad.length && tagStack.length) swBad.push("标签未闭合: " + tagStack.join(","));
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9A-Fa-f]+);)/.test(sx))
    swBad.push("裸 & 非法实体");
  ok("S3 sitemap xml wellformed", swBad.length === 0, swBad.join(" | "));
}
const cfgTrips = (JSON.parse(fs.readFileSync(path.join(ROOT, "trips-config.json"), "utf8")).trips || []);
const dateFmtBad = cfgTrips
  .filter((t) => !/^\d{4}-\d{2}-\d{2}$/.test(t.date || ""))
  .map((t) => `trip${t.id} date=${JSON.stringify(t.date)}`);
ok("S3 config dates ISO format", dateFmtBad.length === 0, dateFmtBad.join(","));
const cfgRefBad = [];
for (const t of cfgTrips) {
  if (!t.link || !fs.existsSync(path.join(ROOT, t.link))) cfgRefBad.push(`trip${t.id} link=${t.link} missing`);
  if (!t.cover || !fs.existsSync(path.join(ROOT, t.cover))) cfgRefBad.push(`trip${t.id} cover=${t.cover} missing`);
}
ok("S3 config link/cover targets exist on disk", cfgRefBad.length === 0, cfgRefBad.join(","));
const fmtKeysBad = [];
for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
  const m = fs.readFileSync(path.join(ROOT, f), "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) { fmtKeysBad.push(`${f} no front-matter`); continue; }
  const keys = [...m[1].matchAll(/^([A-Za-z_-]+):/gm)].map((x) => x[1]).sort();
  const want = ["cover", "date", "excerpt", "location", "spots", "title"];
  if (keys.join(",") !== want.join(",")) fmtKeysBad.push(`${f} front-matter keys=${keys.join(",") || "(empty)"}`);
}
ok("S3 md front-matter key inventory", fmtKeysBad.length === 0, fmtKeysBad.join(","));
{
  const mdMeta = {};
  for (const f of fs.readdirSync(ROOT).filter((f) => /^trip\d+\.md$/.test(f))) {
    const m = fs.readFileSync(path.join(ROOT, f), "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (m) {
      const o = {};
      for (const line of m[1].split(/\r?\n/)) {
        const k = line.match(/^([A-Za-z_-]+):\s*(.*)$/);
        if (k) o[k[1]] = k[2].trim();
      }
      mdMeta[f] = o;
    }
  }
  const syncBad = [];
  for (const t of cfgTrips) {
    const md = mdMeta[t.link.replace(".html", ".md")];
    if (!md) { syncBad.push(`trip${t.id} md missing`); continue; }
    for (const k of ["title", "date", "location", "cover", "excerpt"]) {
      if ((t[k] || "") !== (md[k] || "")) syncBad.push(`trip${t.id} ${k} cfg≠md`);
    }
    const norm = (v) => (Array.isArray(v) ? v : String(v || "").split(",")).map((s) => s.trim()).filter(Boolean);
    if (norm(t.spots).join("|") !== norm(md.spots).join("|")) syncBad.push(`trip${t.id} spots cfg≠md`);
  }
  ok("S3 config md front-matter value sync", syncBad.length === 0, syncBad.join(","));
}
{
  const coverBad = [];
  for (const t of cfgTrips) {
    const art = DB.articles[t.id];
    const a = ((art && art.cover) || "").replace(SITE_BASE + "/", "");
    const c = t.cover || "";
    if (!a || !c || a !== c) coverBad.push(`trip${t.id} cover cfg≠js`);
  }
  ok("S3 config articles cover sync", coverBad.length === 0, coverBad.join(","));
}
{
  const scalarBad = [];
  for (const t of cfgTrips) {
    const art = DB.articles[t.id];
    for (const k of ["title", "date", "location"]) {
      const a = (art && art[k]) || "";
      const c = t[k] || "";
      if (!a || !c || a !== c) scalarBad.push(`trip${t.id} ${k} cfg≠js`);
    }
  }
  ok("S3 config articles scalar sync", scalarBad.length === 0, scalarBad.join(","));
}
{
  const spotsBad = [];
  for (const t of cfgTrips) {
    const art = DB.articles[t.id];
    const a = Array.isArray(art && art.spots) ? art.spots : [];
    const c = Array.isArray(t.spots) ? t.spots : [];
    const same = a.length === c.length && a.every((s, i) => s === c[i]);
    if (a.length === 0 || c.length === 0 || !same)
      spotsBad.push(`trip${t.id} spots cfg≠js(${a.length}/${c.length})`);
  }
  ok("S3 config articles spots sync", spotsBad.length === 0, spotsBad.join(","));
}
{
  const countrySet = new Set(visited.map((c) => c.country).filter(Boolean));
  const prefixBad = [];
  for (const t of cfgTrips) {
    const p = (t.location || "").split("·")[0].trim();
    if (!p || !countrySet.has(p)) prefixBad.push(`trip${t.id} prefix「${p}」∉visited`);
  }
  ok("S3 trip location country prefix in visited vocabulary", prefixBad.length === 0, prefixBad.join(","));
}
{
  const entrySet = new Set(
    visited
      .map((c) => c.trip)
      .filter((t) => t != null)
      .map(Number)
  );
  const entryBad = CFG_IDS.filter((id) => !entrySet.has(id));
  ok("S3 published trips map entry completeness", entryBad.length === 0, entryBad.map((id) => `trip${id} 地图无入口`).join(","));
}
{
  const imgSeqBad = [];
  for (const t of cfgTrips) {
    const mdPath = path.join(ROOT, `trip${t.id}.md`);
    const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, "utf8") : "";
    const mdSeq = [...md.matchAll(/!\[[^\]]*\]\(([^)\s]+\.webp)/g)].map((m) => m[1].split("/").pop());
    const blkSeq = ((DB.articles[String(t.id)] || {}).blocks || [])
      .filter((b) => b.t === "img")
      .map((b) => String(b.src || "").split("/").pop());
    const same = mdSeq.length === blkSeq.length && mdSeq.every((x, i) => x === blkSeq[i]);
    if (mdSeq.length === 0 || !same)
      imgSeqBad.push(`trip${t.id} 图序 md(${mdSeq.length})≠blk(${blkSeq.length})`);
  }
  ok("S3 md blocks image sequence sync", imgSeqBad.length === 0, imgSeqBad.join(","));
}
{
  const h1SeqBad = [];
  for (const t of cfgTrips) {
    const mdPath = path.join(ROOT, `trip${t.id}.md`);
    const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, "utf8") : "";
    const mdH1 = [...md.matchAll(/^# (.+)$/gm)].map((m) => m[1].trim());
    const blkH1 = ((DB.articles[String(t.id)] || {}).blocks || [])
      .filter((b) => b.t === "h1")
      .map((b) => String(b.x || "").trim());
    const same = mdH1.length === blkH1.length && mdH1.every((x, i) => x === blkH1[i]);
    if (mdH1.length === 0 || !same)
      h1SeqBad.push(`trip${t.id} h1序 md(${mdH1.length})≠blk(${blkH1.length})`);
  }
  ok("S3 md blocks h1 sequence sync", h1SeqBad.length === 0, h1SeqBad.join(","));
}
{
  const VIDEO_RE = /^<figure><video[^>]*poster="([^"]+)"[^>]*src="([^"]+)"[^>]*><\/video><figcaption>([^<]*)<\/figcaption><\/figure>$/;
  const IMG_RE = /^!\[([^\]]*)\]\(([^)]+)\)$/;
  const LI_RE = /^- \*\*(.+?)\*\*[：:]\s*(.*)$/;
  const pSeqBad = [];
  for (const t of cfgTrips) {
    const mdPath = path.join(ROOT, `trip${t.id}.md`);
    const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, "utf8") : "";
    const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
    const mdP = [];
    for (const raw of body.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("# ")) continue;
      if (VIDEO_RE.test(line)) continue;
      if (IMG_RE.test(line)) continue;
      if (LI_RE.test(line)) continue;
      if (line.startsWith("- ")) continue;
      mdP.push(line);
    }
    const blkP = ((DB.articles[String(t.id)] || {}).blocks || [])
      .filter((b) => b.t === "p")
      .map((b) => String(b.x || "").trim());
    const same = mdP.length === blkP.length && mdP.every((x, i) => x === blkP[i]);
    if (mdP.length === 0 || !same)
      pSeqBad.push(`trip${t.id} 段落序 md(${mdP.length})≠blk(${blkP.length})`);
  }
  ok("S3 md blocks p sequence sync", pSeqBad.length === 0, pSeqBad.join(","));
}
{
  const VIDEO_RE = /^<figure><video[^>]*poster="([^"]+)"[^>]*src="([^"]+)"[^>]*><\/video><figcaption>([^<]*)<\/figcaption><\/figure>$/;
  const vidSeqBad = [];
  for (const t of cfgTrips) {
    const mdPath = path.join(ROOT, `trip${t.id}.md`);
    const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, "utf8") : "";
    const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
    const mdV = [];
    for (const raw of body.split(/\r?\n/)) {
      const m = raw.trim().match(VIDEO_RE);
      if (m) mdV.push([m[1], m[2], m[3]]);
    }
    const blkV = ((DB.articles[String(t.id)] || {}).blocks || [])
      .filter((b) => b.t === "video")
      .map((b) => [
        String(b.poster || "").replace(SITE_BASE + "/", ""),
        String(b.src || "").replace(SITE_BASE + "/", ""),
        String(b.cap || ""),
      ]);
    const same = mdV.length === blkV.length &&
      mdV.every((v, i) => v[0] === blkV[i][0] && v[1] === blkV[i][1] && v[2] === blkV[i][2]);
    if (!same) vidSeqBad.push(`trip${t.id} 视频序 md(${mdV.length})≠blk(${blkV.length})`);
  }
  ok("S3 md blocks video sequence sync", vidSeqBad.length === 0, vidSeqBad.join(","));
}
{
  const LI_RE = /^- \*\*(.+?)\*\*[：:]\s*(.*)$/;
  const liSeqBad = [];
  for (const t of cfgTrips) {
    const mdPath = path.join(ROOT, `trip${t.id}.md`);
    const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, "utf8") : "";
    const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
    const mdL = [];
    for (const raw of body.split(/\r?\n/)) {
      const line = raw.trim();
      const m = line.match(LI_RE);
      if (m) mdL.push([m[1], m[2]]);
      else if (line.startsWith("- ")) mdL.push(["", line.slice(2).trim()]);
    }
    const blkL = ((DB.articles[String(t.id)] || {}).blocks || [])
      .filter((b) => b.t === "li")
      .map((b) => [String(b.lead || ""), String(b.x || "").trim()]);
    const same = mdL.length === blkL.length && mdL.every((v, i) => v[0] === blkL[i][0] && v[1] === blkL[i][1]);
    if (mdL.length === 0 || !same)
      liSeqBad.push(`trip${t.id} 条目序 md(${mdL.length})≠blk(${blkL.length})`);
  }
  ok("S3 md blocks li sequence sync", liSeqBad.length === 0, liSeqBad.join(","));
}
const robotsTxt = fs.existsSync(path.join(ROOT, "robots.txt"))
  ? fs.readFileSync(path.join(ROOT, "robots.txt"), "utf8") : "";
ok(
  "S3 robots.txt declares sitemap",
  /^User-agent: \*\s*$/m.test(robotsTxt) &&
    /^Allow: \/\s*$/m.test(robotsTxt) &&
    robotsTxt.includes(`Sitemap: ${SITE_BASE}/sitemap.xml`),
  robotsTxt ? "content mismatch" : "file missing"
);
const appJson = JSON.parse(fs.readFileSync(path.join(MP, "app.json"), "utf8"));
const routeBad = [];
const scanJs = [path.join(MP, "app.js")];
for (const d of fs.readdirSync(path.join(MP, "pages"), { withFileTypes: true }))
  if (d.isDirectory()) scanJs.push(path.join(MP, "pages", d.name, d.name + ".js"));
for (const f of scanJs) {
  if (!fs.existsSync(f)) continue;
  const rel = path.relative(MP, f);
  for (const m of fs.readFileSync(f, "utf8").matchAll(/(['"`])(\/pages\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+)/g))
    if (!appJson.pages.includes(m[2].replace(/^\//, ""))) routeBad.push(`${rel} ${m[2]}`);
}
ok("S4 route string inventory", routeBad.length === 0, routeBad.join(","));

const ghostPages = [];
for (const p of appJson.pages)
  for (const ext of ["js", "wxml"])
    if (!fs.existsSync(path.join(MP, p + "." + ext))) ghostPages.push(`${p}.${ext}`);
ok("S4 app.json page files inventory", ghostPages.length === 0, ghostPages.join(","));

let cfgBad = "";
try {
  const w = appJson.window || {};
  const wExp = {
    navigationBarBackgroundColor: "#f8f4ec",
    navigationBarTextStyle: "black",
    navigationBarTitleText: "山河手帖",
    backgroundColor: "#f8f4ec",
    backgroundTextStyle: "light"
  };
  for (const k of Object.keys(wExp))
    if (w[k] !== wExp[k]) cfgBad += "window." + k + " 漂移: " + w[k] + " | ";
  if (appJson.pages[0] !== "pages/index/index") cfgBad += "冷启动首页漂移: " + appJson.pages[0] + " | ";
  if (appJson.pages.length !== 2) cfgBad += "pages 数漂移: " + appJson.pages.length + " | ";
  if (appJson.lazyCodeLoading !== "requiredComponents") cfgBad += "lazyCodeLoading 漂移: " + appJson.lazyCodeLoading + " | ";
  if (appJson.sitemapLocation !== "sitemap.json") cfgBad += "sitemapLocation 漂移: " + appJson.sitemapLocation + " | ";
  const ixPg = JSON.parse(fs.readFileSync(path.join(MP, "pages", "index", "index.json"), "utf8"));
  const trPg = JSON.parse(fs.readFileSync(path.join(MP, "pages", "trip", "trip.json"), "utf8"));
  if (ixPg.navigationStyle !== "custom") cfgBad += "index.json navigationStyle 漂移: " + ixPg.navigationStyle + " | ";
  if ("navigationStyle" in trPg) cfgBad += "trip.json 误加 navigationStyle | ";
  const pc = JSON.parse(fs.readFileSync(path.join(MP, "project.config.json"), "utf8"));
  if (!/^wx[0-9a-f]{16}$/.test(pc.appid || "")) cfgBad += "appid 格式漂移: " + pc.appid + " | ";
  if (pc.compileType !== "miniprogram") cfgBad += "compileType 漂移: " + pc.compileType + " | ";
  const ig = ((pc.packOptions || {}).ignore || []).map((x) => x.value);
  if (!ig.includes("build.js")) cfgBad += "packOptions.ignore 丢 build.js: " + JSON.stringify(ig) + " | ";
  if (pc.setting && pc.setting.minified !== true) cfgBad += "setting.minified 漂移: " + pc.setting.minified + " | ";
} catch (e) {
  cfgBad = "配置对账异常: " + e.message;
}
ok("S4 mp config three-file contract", cfgBad === "", cfgBad);
let smsBad = "";
try {
  const sms = JSON.parse(fs.readFileSync(path.join(MP, "sitemap.json"), "utf8"));
  const rules = sms.rules || [];
  if (!rules.some((r) => r && r.action === "allow" && r.page === "*"))
    smsBad = "sitemap.json 缺 allow-all 规则: " + JSON.stringify(rules);
} catch (e) {
  smsBad = "sitemap.json 对账异常: " + e.message;
}
ok("S4 mp sitemap allow-all", smsBad === "", smsBad);
const mpMediaBad = [];
const MP_BASE = "https://tokeiyo929.github.io/travel-articles/";
const mpMediaPush = (tag, u) => {
  if (u === undefined) return;
  if (typeof u !== "string" || !u) { mpMediaBad.push(`${tag} 空值`); return; }
  if (!u.startsWith(MP_BASE)) { mpMediaBad.push(`${tag} 非 BASE 前缀 ${u.slice(0, 60)}`); return; }
  if (!fs.existsSync(path.join(ROOT, u.slice(MP_BASE.length)))) mpMediaBad.push(`${tag} ${u.slice(MP_BASE.length)} missing`);
};
for (const id of Object.keys(DB.articles || {}))
  (DB.articles[id].blocks || []).forEach((b, i) => {
    mpMediaPush(`article${id}.blocks[${i}].src`, b.src);
    mpMediaPush(`article${id}.blocks[${i}].poster`, b.poster);
  });
ok("S4 db block media urls exist on disk", mpMediaBad.length === 0, mpMediaBad.join(", "));
