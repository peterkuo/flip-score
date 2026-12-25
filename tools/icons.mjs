// Original minimalist split-flap scoreboard icon generator (zero dependencies).
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

function hex(c) {
  return [(c >> 16) & 255, (c >> 8) & 255, c & 255];
}

function blend(bg, fg, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    Math.round(bg[0] * (1 - a) + fg[0] * a),
    Math.round(bg[1] * (1 - a) + fg[1] * a),
    Math.round(bg[2] * (1 - a) + fg[2] * a)
  ];
}

function sdRoundBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

// Crisp geometric 7-segment-style digit masks for "2" and "1"
function inSegmentDigit(u, v, digit) {
  // u in [0, 1], v in [0, 1]
  const t = 0.21;
  if (digit === 1) {
    return u >= 0.42 && u <= 0.64 && v >= 0.08 && v <= 0.92;
  }
  if (digit === 2) {
    const top = v >= 0.08 && v <= 0.08 + t && u >= 0.14 && u <= 0.86;
    const mid = v >= 0.5 - t / 2 && v <= 0.5 + t / 2 && u >= 0.14 && u <= 0.86;
    const bot = v >= 0.92 - t && v <= 0.92 && u >= 0.14 && u <= 0.86;
    const ur = u >= 0.86 - t && u <= 0.86 && v >= 0.08 && v <= 0.5 + t / 2;
    const ll = u >= 0.14 && u <= 0.14 + t && v >= 0.5 - t / 2 && v <= 0.92;
    return top || mid || bot || ur || ll;
  }
  return false;
}

const cBg = hex(0xeae6de);
const cFrame = hex(0x25282c);
const cCardTop = hex(0x1e2022);
const cCardBot = hex(0x17191b);
const cBlue = hex(0x3a6491);
const cRed = hex(0xb34b40);
const cInk = hex(0xf5f2ea);
const cSeam = hex(0x0c0d0e);
const cPin = hex(0x6c7075);

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  const aa = 1.2 / n;
  for (let y = 0; y < n; y++) {
    const row = y * (n * 3 + 1);
    data[row] = 0;
    const py = (y + 0.5) / n;
    for (let x = 0; x < n; x++) {
      const px = (x + 0.5) / n;
      let col = cBg;

      // Subtle outer shadow under scoreboard body
      const dBody = sdRoundBox(px, py, 0.5, 0.5, 0.43, 0.31, 0.075);
      const dShadow = sdRoundBox(px, py - 0.022, 0.5, 0.5, 0.43, 0.31, 0.075);
      if (dShadow < 0.04) {
        col = blend(col, hex(0x22201c), 0.14 * Math.max(0, 1 - Math.max(0, dShadow) / 0.04));
      }
      if (dBody < aa) {
        col = blend(col, cFrame, (aa - dBody) / (2 * aa));
      }

      // Two inner split-flap plates
      const plates = [
        { cx: 0.305, stripe: cBlue, digit: 2 },
        { cx: 0.695, stripe: cRed, digit: 1 }
      ];
      for (const p of plates) {
        const dp = sdRoundBox(px, py, p.cx, 0.52, 0.165, 0.215, 0.04);
        if (dp < aa) {
          const base = py < 0.52 ? cCardTop : cCardBot;
          col = blend(col, base, (aa - dp) / (2 * aa));

          // Color accent strip above each flap plate
          const ds = sdRoundBox(px, py, p.cx, 0.265, 0.12, 0.018, 0.009);
          if (ds < aa) col = blend(col, p.stripe, (aa - ds) / (2 * aa));

          // Crisp digit glyphs
          const u = (px - (p.cx - 0.095)) / 0.19;
          const v = (py - (0.52 - 0.14)) / 0.28;
          if (u >= 0 && u <= 1 && v >= 0 && v <= 1 && inSegmentDigit(u, v, p.digit)) {
            col = blend(col, cInk, 0.96);
          }

          // Center split-flap mechanical seam
          if (Math.abs(py - 0.52) < 0.011 && Math.abs(px - p.cx) < 0.165) {
            col = blend(col, cSeam, 0.9);
          }
          // Tiny metal side hinge pins
          if (Math.abs(py - 0.52) < 0.018 && Math.abs(Math.abs(px - p.cx) - 0.162) < 0.011) {
            col = blend(col, cPin, 0.85);
          }
        }
      }

      // Top bar accent stripe across frame
      const dt = sdRoundBox(px, py, 0.305, 0.265, 0.12, 0.019, 0.009);
      if (dt < aa) col = blend(col, cBlue, (aa - dt) / (2 * aa));
      const dtr = sdRoundBox(px, py, 0.695, 0.265, 0.12, 0.019, 0.009);
      if (dtr < aa) col = blend(col, cRed, (aa - dtr) / (2 * aa));

      const idx = row + 1 + x * 3;
      data[idx] = col[0];
      data[idx + 1] = col[1];
      data[idx + 2] = col[2];
    }
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(n), u32(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
console.log('Generated flip-score icons: 180, 192, 512');
