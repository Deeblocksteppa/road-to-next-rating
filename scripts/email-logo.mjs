/**
 * Writes public/email/logo.png: the logo tile for emails.
 *
 *   node scripts/email-logo.mjs
 *
 * 72x72 (shown at 36px, so 2x), background #0B0B0C baked in, and the mark from
 * src/components/brand/Logo.tsx (`LogoMark`): the same two round-capped
 * strokes on its 32-unit grid, grey plateau and optic line. Mail clients do
 * not show inline SVG, which is why this is a PNG.
 *
 * No image library: the strokes are drawn by distance to each segment, 8x8
 * samples per pixel, and the PNG is written with Node's zlib.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const SIZE = 72;
const SAMPLES = 8;

const BG = [0x0b, 0x0b, 0x0c];
const GREY = [0x80, 0x80, 0x7b];
const OPTIC = [0xd8, 0xe3, 0x4c];

// LogoMark's geometry, in its own 32-unit grid.
const GRID = 32;
const STROKE = 3.6;
const PLATEAU = [4, 22.5, 15.5, 22.5];
const LINE = [15.5, 22.5, 28, 9.5];

// The mark fills 80% of the tile. Its box is centred on the grid's centre.
const SCALE = (SIZE / GRID) * 0.8;
const OFFSET = SIZE / 2 - (GRID / 2) * SCALE;
const RADIUS = (STROKE / 2) * SCALE;

const place = ([x1, y1, x2, y2]) => [x1, y1, x2, y2].map((v) => v * SCALE + OFFSET);

function distance(px, py, [x1, y1, x2, y2]) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

const plateau = place(PLATEAU);
const line = place(LINE);

// Scanlines: one filter byte (0, none) then RGB per pixel.
const raw = Buffer.alloc(SIZE * (1 + SIZE * 3));
for (let y = 0; y < SIZE; y++) {
  const row = y * (1 + SIZE * 3);
  for (let x = 0; x < SIZE; x++) {
    const sum = [0, 0, 0];
    for (let sy = 0; sy < SAMPLES; sy++) {
      for (let sx = 0; sx < SAMPLES; sx++) {
        const px = x + (sx + 0.5) / SAMPLES;
        const py = y + (sy + 0.5) / SAMPLES;
        // The optic line is drawn second in the SVG, so it sits on top.
        const color =
          distance(px, py, line) <= RADIUS ? OPTIC : distance(px, py, plateau) <= RADIUS ? GREY : BG;
        for (let c = 0; c < 3; c++) sum[c] += color[c];
      }
    }
    for (let c = 0; c < 3; c++) {
      raw[row + 1 + x * 3 + c] = Math.round(sum[c] / (SAMPLES * SAMPLES));
    }
  }
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header[8] = 8; // bit depth
header[9] = 2; // color type: RGB, no alpha
// compression, filter, interlace: 0

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const out = resolve(dirname(fileURLToPath(import.meta.url)), "../public/email/logo.png");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(`${out} (${SIZE}x${SIZE}, ${png.length} bytes)`);
