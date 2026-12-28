/**
 * Generates build/icon.png (256x256 RGBA PNG) using only Node.js built-ins.
 * Renders the NexMix studio emblem: dark rounded badge with Aurora purple-to-cyan
 * vertical fader/wave bars so electron-builder can package a crisp Windows icon.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function clamp(v, min = 0, max = 1) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mixColor(c1, c2, t) {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t)),
  ];
}

function roundedRectSDF(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

function drawCapsule(x, y, x1, y1, x2, y2, radius) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : clamp(((x - x1) * dx + (y - y1) * dy) / lenSq);
  const px = x1 + dx * t;
  const py = y1 + dy * t;
  return Math.hypot(x - px, y - py) - radius;
}

function renderIcon() {
  const stride = SIZE * 4 + 1;
  const raw = Buffer.alloc(stride * SIZE);

  const bgTop = [11, 14, 26]; // #0b0e1a
  const bgBot = [20, 26, 46]; // #141a2e
  const purple = [139, 92, 246]; // #8b5cf6
  const cyan = [34, 211, 238]; // #22d3ee
  const borderCol = [56, 70, 112];

  // Stylized NexMix "N" audio-fader mark
  const strokes = [
    // Left vertical bar
    {x1: 68, y1: 68, x2: 68, y2: 188, r: 15},
    // Diagonal connecting stroke
    {x1: 68, y1: 70, x2: 188, y2: 186, r: 14},
    // Right vertical bar
    {x1: 188, y1: 68, x2: 188, y2: 188, r: 15},
  ];

  // Subtle side meter accent ticks
  const ticks = [
    {x1: 42, y1: 108, x2: 42, y2: 170, r: 5},
    {x1: 214, y1: 86, x2: 214, y2: 148, r: 5},
  ];

  for (let y = 0; y < SIZE; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < SIZE; x++) {
      const idx = rowStart + 1 + x * 4;
      const dOuter = roundedRectSDF(x + 0.5, y + 0.5, SIZE / 2, SIZE / 2, 118, 118, 52);
      const outerAlpha = clamp(1 - dOuter);
      if (outerAlpha <= 0) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      const diagT = clamp((x * 0.55 + y * 0.45) / SIZE);
      let col = mixColor(bgTop, bgBot, diagT);

      // Soft internal radial glow
      const distCenter = Math.hypot(x - SIZE / 2, y - SIZE / 2) / 140;
      const glow = clamp(1 - distCenter);
      const glowCol = mixColor(purple, cyan, clamp(x / SIZE));
      col = mixColor(col, glowCol, glow * glow * 0.28);

      // Subtle rim highlight
      if (dOuter > -5 && dOuter < -0.5) {
        const rimT = clamp(1 - Math.abs(dOuter + 2.5) / 2.2);
        const rimCol = mixColor(borderCol, glowCol, 0.35);
        col = mixColor(col, rimCol, rimT * 0.75);
      }

      // Draw accent meter ticks
      for (const s of ticks) {
        const d = drawCapsule(x + 0.5, y + 0.5, s.x1, s.y1, s.x2, s.y2, s.r);
        const a = clamp(1 - d);
        if (a > 0) {
          const tickCol = mixColor(purple, cyan, clamp((x - 36) / 184));
          col = mixColor(col, tickCol, a * 0.65);
        }
      }

      // Draw main N emblem with gradient
      let minStroke = Infinity;
      for (const s of strokes) {
        const d = drawCapsule(x + 0.5, y + 0.5, s.x1, s.y1, s.x2, s.y2, s.r);
        if (d < minStroke) minStroke = d;
      }
      const nAlpha = clamp(1 - minStroke);
      if (nAlpha > 0) {
        const gradT = clamp((x - 56) / 144 * 0.75 + (1 - (y - 56) / 144) * 0.25);
        const nCol = mixColor(purple, cyan, gradT);
        col = mixColor(col, nCol, nAlpha);
      }

      // Small bright fader cap indicator dot on right bar
      const dCap = roundedRectSDF(x + 0.5, y + 0.5, 188, 128, 20, 8, 4);
      const capAlpha = clamp(1 - dCap);
      if (capAlpha > 0) {
        col = mixColor(col, [241, 245, 255], capAlpha * 0.92);
      }

      raw[idx] = col[0];
      raw[idx + 1] = col[1];
      raw[idx + 2] = col[2];
      raw[idx + 3] = Math.round(outerAlpha * 255);
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = zlib.deflateSync(raw, {level: 9});
  const iend = Buffer.alloc(0);

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', iend),
  ]);
}

const outDir = path.resolve(process.cwd(), 'build');
fs.mkdirSync(outDir, {recursive: true});
const outFile = path.join(outDir, 'icon.png');
fs.writeFileSync(outFile, renderIcon());
console.log(`Generated app icon: ${outFile}`);
