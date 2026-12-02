// Serbian Cyrillic -> Latin. OSM names in Svrljig are in Cyrillic; the repo and the game use Latin only.
// `node scripts/latin.mjs file...` rewrites the files in place; scripts/bake.mjs also runs every OSM download through it.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const UP = ['A', 'B', 'V', 'G', 'D', 'Đ', 'E', 'Ž', 'Z', 'I', 'J', 'K', 'L', 'Lj', 'M', 'N', 'Nj', 'O', 'P', 'R', 'S', 'T', 'Ć', 'U', 'F', 'H', 'C', 'Č', 'Dž', 'Š'];
// Unicode code points of the 30 Serbian Cyrillic capitals, in the same order as UP
const CP = [0x410, 0x411, 0x412, 0x413, 0x414, 0x402, 0x415, 0x416, 0x417, 0x418, 0x408, 0x41a, 0x41b, 0x409, 0x41c, 0x41d, 0x40a, 0x41e, 0x41f, 0x420, 0x421, 0x422, 0x40b, 0x423, 0x424, 0x425, 0x426, 0x427, 0x40f, 0x428];
const MAP = new Map();
CP.forEach((c, i) => { MAP.set(String.fromCodePoint(c), UP[i]); MAP.set(String.fromCodePoint(c).toLowerCase(), UP[i].toLowerCase()); });

export function latin(s) {
  if (!s) return s;
  return s.replace(/[\u0400-\u04ff]/g, ch => MAP.get(ch) ?? ch);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const f of process.argv.slice(2)) {
    const a = fs.readFileSync(f, 'utf8'), b = latin(a);
    if (a !== b) { fs.writeFileSync(f, b); console.log('latin:', f); }
  }
}
