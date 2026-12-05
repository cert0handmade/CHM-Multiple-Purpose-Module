/**
 * Pure TypeScript ISO/IEC 18004 QR Code Encoder (Byte Mode, Error Correction Level M, Versions 1–10).
 * Zero external dependencies, zero network calls, deterministic local-first output.
 */

export interface QrMatrix {
  version: number;
  size: number;
  /** Row-major boolean matrix (true = dark module) */
  modules: boolean[];
}

// Capacity & RS block specs for EC Level M (Versions 1..10)
// [totalCodewords, ecCodewordsPerBlock, numBlocksGroup1, dataCodewordsGroup1, numBlocksGroup2, dataCodewordsGroup2]
const VERSION_SPECS_M: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [0, 0, 0, 0, 0, 0], // dummy 0
  [26, 10, 1, 16, 0, 0], // V1: 14 bytes max
  [44, 16, 1, 28, 0, 0], // V2: 26 bytes
  [70, 26, 1, 44, 0, 0], // V3: 42 bytes
  [100, 18, 2, 32, 0, 0], // V4: 62 bytes
  [134, 24, 2, 43, 0, 0], // V5: 84 bytes
  [172, 16, 4, 27, 0, 0], // V6: 106 bytes
  [196, 18, 4, 31, 0, 0], // V7: 122 bytes
  [242, 22, 2, 38, 2, 39], // V8: 152 bytes
  [292, 22, 3, 36, 2, 37], // V9: 180 bytes
  [346, 26, 4, 43, 1, 44], // V10: 213 bytes
];

const ALIGNMENT_POSITIONS: ReadonlyArray<readonly number[]> = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function selectVersionForBytes(byteLen: number): number {
  for (let v = 1; v <= 10; v++) {
    const [, , b1, d1, b2, d2] = VERSION_SPECS_M[v];
    const totalDataCodewords = b1 * d1 + b2 * d2;
    const countBits = v <= 9 ? 8 : 16;
    const maxBytes = Math.floor((totalDataCodewords * 8 - 4 - countBits) / 8);
    if (byteLen <= maxBytes) return v;
  }
  throw new Error(
    `QR payload (${byteLen} bytes) exceeds maximum local QR capacity (213 bytes for Version 10-M).`,
  );
}

function buildCodewords(payload: Uint8Array, version: number): Uint8Array {
  const [, ecPerBlock, b1, d1, b2, d2] = VERSION_SPECS_M[version];
  const totalData = b1 * d1 + b2 * d2;

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte = 0100
  pushBits(0b0100, 4);
  // Character count indicator
  pushBits(payload.length, version <= 9 ? 8 : 16);
  // Payload bytes
  for (let i = 0; i < payload.length; i++) {
    pushBits(payload[i], 8);
  }
  // Terminator (up to 4 zero bits)
  const capBits = totalData * 8;
  const termLen = Math.min(4, capBits - bits.length);
  pushBits(0, termLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(totalData);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    dataBytes[i] = b;
  }
  // Pad codewords 0xEC, 0x11
  for (let i = byteCount; i < totalData; i++) {
    dataBytes[i] = (i - byteCount) % 2 === 0 ? 0xec : 0x11;
  }

  // Split into RS blocks & compute EC
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < b1; i++) {
    const blk = dataBytes.subarray(offset, offset + d1);
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeRemainder(blk, ecPerBlock));
    offset += d1;
  }
  for (let i = 0; i < b2; i++) {
    const blk = dataBytes.subarray(offset, offset + d2);
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeRemainder(blk, ecPerBlock));
    offset += d2;
  }

  // Interleave data codewords, then EC codewords
  const out: number[] = [];
  const maxDataLen = Math.max(d1, d2);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      out.push(ec[i]);
    }
  }
  return new Uint8Array(out);
}

function computeFormatBits(mask: number): number {
  // EC Level M = 00 (2 bits) + 3-bit mask
  const data = (0b00 << 3) | (mask & 0b111);
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) {
    if ((rem >>> (i + 10)) & 1) {
      rem ^= 0b10100110111 << i;
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 5; i >= 0; i--) {
    if ((rem >>> (i + 12)) & 1) {
      rem ^= 0b1111100100101 << i;
    }
  }
  return (version << 12) | rem;
}

function placeFunctionPatterns(version: number, size: number): {
  modules: boolean[];
  isFunction: boolean[];
} {
  const modules = new Array<boolean>(size * size).fill(false);
  const isFunction = new Array<boolean>(size * size).fill(false);

  const setFn = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const idx = y * size + x;
    modules[idx] = dark;
    isFunction[idx] = true;
  };

  // Finder patterns + separators
  const drawFinder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const dark = dist !== 2 && dist !== 4;
        setFn(cx + dx, cy + dy, dark);
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFn(i, 6, i % 2 === 0);
    setFn(6, i, i % 2 === 0);
  }

  // Alignment patterns (skip only the 3 corners overlapping finder patterns, NOT timing patterns!)
  const pos = ALIGNMENT_POSITIONS[version];
  for (const cy of pos) {
    for (const cx of pos) {
      const overlapsFinder =
        (cx === 6 && cy === 6) ||
        (cx === 6 && cy === size - 7) ||
        (cx === size - 7 && cy === 6);
      if (overlapsFinder) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFn(cx + dx, cy + dy, dist !== 1);
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFn(8, i, false);
      setFn(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFn(size - 1 - i, 8, false);
  }
  for (let i = 0; i < 7; i++) {
    setFn(8, size - 1 - i, false);
  }
  setFn(8, size - 8, true); // Dark module

  // Version info for v >= 7
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFn(b, a, bit);
      setFn(a, b, bit);
    }
  }

  return { modules, isFunction };
}

function drawFormatInfo(modules: boolean[], size: number, mask: number) {
  const bits = computeFormatBits(mask);
  const set = (x: number, y: number, v: boolean) => {
    modules[y * size + x] = v;
  };
  for (let i = 0; i <= 5; i++) set(8, i, ((bits >>> i) & 1) === 1);
  set(8, 7, ((bits >>> 6) & 1) === 1);
  set(8, 8, ((bits >>> 7) & 1) === 1);
  set(7, 8, ((bits >>> 8) & 1) === 1);
  for (let i = 9; i < 15; i++) set(14 - i, 8, ((bits >>> i) & 1) === 1);

  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, ((bits >>> i) & 1) === 1);
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, ((bits >>> i) & 1) === 1);
}

function maskCondition(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    case 7:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function computePenalty(modules: boolean[], size: number): number {
  let penalty = 0;
  // Rule 1: adjacent modules in row/col of same color
  for (let y = 0; y < size; y++) {
    let runColor = modules[y * size];
    let runLen = 1;
    for (let x = 1; x < size; x++) {
      const c = modules[y * size + x];
      if (c === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = c;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let x = 0; x < size; x++) {
    let runColor = modules[x];
    let runLen = 1;
    for (let y = 1; y < size; y++) {
      const c = modules[y * size + x];
      if (c === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = c;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  // Rule 2: 2x2 blocks
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y * size + x];
      if (
        c === modules[y * size + x + 1] &&
        c === modules[(y + 1) * size + x] &&
        c === modules[(y + 1) * size + x + 1]
      ) {
        penalty += 3;
      }
    }
  }
  // Rule 4: balance of dark modules
  let dark = 0;
  for (let i = 0; i < modules.length; i++) if (modules[i]) dark++;
  const pct = (dark * 100) / modules.length;
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return penalty;
}

/**
 * Encodes a UTF-8 text string into a deterministic QR code matrix (EC Level M).
 */
export function encodeQrCode(text: string): QrMatrix {
  const payload = new TextEncoder().encode(text);
  const version = selectVersionForBytes(payload.length);
  const size = version * 4 + 17;
  const codewords = buildCodewords(payload, version);
  const { modules: baseModules, isFunction } = placeFunctionPatterns(version, size);

  // Place data bits in zigzag columns
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const upward = ((right + 1) & 2) === 0;
      const y = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const idx = y * size + x;
        if (!isFunction[idx]) {
          const bit =
            bitIdx < totalBits
              ? ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1
              : false;
          baseModules[idx] = bit;
          bitIdx++;
        }
      }
    }
  }

  // Evaluate all 8 masks and pick lowest penalty
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.slice();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        if (!isFunction[idx] && maskCondition(mask, x, y)) {
          candidate[idx] = !candidate[idx];
        }
      }
    }
    drawFormatInfo(candidate, size, mask);
    const pen = computePenalty(candidate, size);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  // Ensure format info matches bestMask
  drawFormatInfo(bestModules, size, bestMask);
  return { version, size, modules: bestModules };
}

/**
 * Renders a QR matrix into a clean standalone SVG string (with quiet zone = 4 modules).
 */
export function renderQrToSvg(qr: QrMatrix, pixelSize = 180): string {
  const quiet = 4;
  const total = qr.size + quiet * 2;
  const paths: string[] = [];
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.modules[y * qr.size + x]) {
        paths.push(`M${x + quiet},${y + quiet}h1v1h-1z`);
      }
    }
  }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges" role="img" aria-label="CHM Local Verification QR Code">`,
    `<rect width="${total}" height="${total}" fill="#ffffff"/>`,
    `<path d="${paths.join('')}" fill="#0b1d3a"/>`,
    `</svg>`,
  ].join('');
}
