// L2 细节层瓦片切片：ci/map-detail.png (2160×1440，build-map-layers 的 ci/ 中间
// 产物，不进包) 按 3×2 等切成 map-tile-{i}-{j}.png（每片 720×720）落 assets。
// 与 build-map-layers.mjs 同为零依赖管线：手写 PNG 解码（同 test-map.mjs decodePNG）
// + PNG 编码（zlib deflate + CRC32），不改依赖面。
// 网格参数与 map-logic.js L2TILE 同源（cols=3 rows=2）；改 L2TILE 网格需同步本脚本
// 与 test-map 产物断言。运行：node ci/build-map-tiles.mjs
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const A = path.join(ROOT, "..", "miniprogram", "assets");
const COLS = 3, ROWS = 2;

function decodePNG(p) {
  const b = fs.readFileSync(p);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error("not png");
  let o = 8, w = 0, h = 0, ct = -1; const id = [];
  while (o < b.length) {
    const L = b.readUInt32BE(o), T = b.toString("ascii", o + 4, o + 8), d = b.subarray(o + 8, o + 8 + L);
    if (T === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (T === "IDAT") id.push(d); else if (T === "IEND") break;
    o += 12 + L;
  }
  const ch = ct === 6 ? 4 : ct === 2 ? 3 : -1;
  const raw = zlib.inflateSync(Buffer.concat(id));
  const st = w * ch;
  const out = Buffer.alloc(h * st);
  let pos = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[pos++]; const line = raw.subarray(pos, pos + st); pos += st; const row = y * st;
    for (let x = 0; x < st; x++) {
      const a = x >= ch ? out[row + x - ch] : 0, bb = y > 0 ? out[row - st + x] : 0, c = x >= ch && y > 0 ? out[row - st + x - ch] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += bb; else if (f === 3) v += (a + bb) >> 1;
      else if (f === 4) { const pp = a + bb - c, pa = Math.abs(pp - a), pb = Math.abs(pp - bb), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? bb : c; }
      out[row + x] = v & 255;
    }
  }
  return { w, h, ch, data: out };
}

// PNG 编码（colortype 2 RGB / bitdepth 8 / filter 0）：IHDR+IDAT+IEND，CRC32 手写
const CRC_T = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  // CRC 按规范覆盖 type+data，但块体只放 data——此前把 body（含重复 type）整段拼入，
  // 每块多 4 字节导致结构错位（test-map 产物断言 Z_BUF_ERROR 实锤）
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([head, data, crc]);
}
function encodePNG(w, h, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // depth 8 / RGB
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter none
    rgb.copy(raw, y * (1 + w * 3) + 1, y * w * 3, (y + 1) * w * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

const src = decodePNG(path.join(ROOT, "map-detail.png"));
if (src.w % COLS !== 0 || src.h % ROWS !== 0) throw new Error(`源 ${src.w}x${src.h} 不能整除 ${COLS}x${ROWS} 网格`);
const tw = src.w / COLS, th = src.h / ROWS;
const manifest = [];
for (let j = 0; j < ROWS; j++) {
  for (let i = 0; i < COLS; i++) {
    const out = Buffer.alloc(tw * th * 3);
    for (let y = 0; y < th; y++) {
      const sy = j * th + y, sx = i * tw;
      src.data.copy(out, y * tw * 3, (sy * src.w + sx) * 3, (sy * src.w + sx + tw) * 3);
    }
    const f = path.join(A, `map-tile-${i}-${j}.png`);
    fs.writeFileSync(f, encodePNG(tw, th, out));
    manifest.push(`${path.basename(f)} ${tw}x${th} ${fs.statSync(f).size}B`);
  }
}
console.log(`[build-map-tiles] ${src.w}x${src.h} -> ${COLS}x${ROWS} 片\n  ` + manifest.join("\n  "));
