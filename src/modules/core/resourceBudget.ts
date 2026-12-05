import { Unzlib } from 'fflate';

export const MPM_RESOURCE_BUDGET = {
  imageMaxFileBytes: 50 * 1024 * 1024, // 50 MiB (aligned with CHM Core)
  imageMaxDimension: 8192,
  imageMaxPixels: 33_554_432, // 32 MP
  imageMaxRasterBytes: 128 * 1024 * 1024, // 128 MiB RGBA8
  pngMaxChunks: 4096,
  svgMaxFileBytes: 10 * 1024 * 1024, // 10 MiB
  animationMaxFileBytes: 50 * 1024 * 1024,
  animationMaxFramesScan: 5000,
  animationMaxScrubFrames: 1000,
  animationMaxCacheBytesDesktop: 64 * 1024 * 1024,
  animationMaxCacheBytesMobile: 24 * 1024 * 1024,
  videoMaxFileBytes: 2 * 1024 * 1024 * 1024, // 2 GiB
  model3dMaxFileBytesDesktop: 100 * 1024 * 1024,
  model3dMaxFileBytesMobile: 35 * 1024 * 1024,
  model3dMaxJsonBytes: 16 * 1024 * 1024,
  model3dMaxNodes: 4096,
  model3dMaxMeshes: 1024,
  model3dMaxTriangles: 500_000,
  model3dWarnTriangles: 150_000,
  model3dMaxTextures: 16,
  model3dMaxTextureDimDesktop: 4096,
  model3dMaxTextureDimMobile: 2048,
  manifestMaxFileBytes: 2 * 1024 * 1024, // 2 MiB
  manifestMaxAssets: 500,
  manifestMaxRelationships: 2000,
  hashMaxFileBytes: 4 * 1024 * 1024 * 1024, // 4 GiB
} as const;

export interface PreFlightCheckResult {
  ok: boolean;
  width?: number;
  height?: number;
  errorCode?: 'BUDGET_EXCEEDED' | 'MALFORMED_MEDIA' | 'SECURITY_BLOCKED';
  errorMessage?: string;
  warnings: string[];
}

function readU32BE(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function readU16BE(b: Uint8Array, o: number): number {
  return (b[o] << 8) | b[o + 1];
}

function readU32LE(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

function readAscii(b: Uint8Array, o: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(b[o + i]);
  return s;
}

export function checkDimensionsAgainstBudget(
  width: number,
  height: number,
): PreFlightCheckResult {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return {
      ok: false,
      errorCode: 'MALFORMED_MEDIA',
      errorMessage: 'Image header declares invalid or zero dimensions.',
      warnings: [],
    };
  }
  if (width > MPM_RESOURCE_BUDGET.imageMaxDimension || height > MPM_RESOURCE_BUDGET.imageMaxDimension) {
    return {
      ok: false,
      width,
      height,
      errorCode: 'BUDGET_EXCEEDED',
      errorMessage: `Image dimensions (${width}×${height}) exceed safe limit (${MPM_RESOURCE_BUDGET.imageMaxDimension}px).`,
      warnings: [],
    };
  }
  const pixels = width * height;
  if (pixels > MPM_RESOURCE_BUDGET.imageMaxPixels) {
    return {
      ok: false,
      width,
      height,
      errorCode: 'BUDGET_EXCEEDED',
      errorMessage: `Image pixel count (${(pixels / 1e6).toFixed(1)} MP) exceeds safe limit (32 MP).`,
      warnings: [],
    };
  }
  return { ok: true, width, height, warnings: [] };
}

/**
 * Validates PNG header, chunk count, and streaming IDAT Unzlib output ceiling
 * to stop 1x1 PNG decompression bombs before browser decoding.
 */
export function preflightValidatePng(bytes: Uint8Array): PreFlightCheckResult {
  if (bytes.length < 33) {
    return { ok: false, errorCode: 'MALFORMED_MEDIA', errorMessage: 'Truncated PNG file.', warnings: [] };
  }
  const ihdrLen = readU32BE(bytes, 8);
  const ihdrType = readAscii(bytes, 12, 4);
  if (ihdrType !== 'IHDR' || ihdrLen !== 13) {
    return { ok: false, errorCode: 'MALFORMED_MEDIA', errorMessage: 'Invalid PNG IHDR chunk.', warnings: [] };
  }
  const width = readU32BE(bytes, 16);
  const height = readU32BE(bytes, 20);
  const bitDepth = bytes[24];
  const colorType = bytes[25];

  const dimCheck = checkDimensionsAgainstBudget(width, height);
  if (!dimCheck.ok) return dimCheck;

  const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : colorType === 6 ? 4 : 4;
  const bytesPerRow = Math.ceil((width * channels * Math.max(1, bitDepth)) / 8) + 1;
  // Allow generous 2x headroom for Adam7 interlace padding while still capping bombs tightly
  const maxExpectedInflated = Math.min(
    MPM_RESOURCE_BUDGET.imageMaxRasterBytes,
    Math.max(4096, bytesPerRow * height * 2),
  );

  let offset = 8;
  let chunks = 0;
  let totalInflated = 0;
  let bombDetected = false;

  const unzlib = new Unzlib((chunk) => {
    totalInflated += chunk.length;
    if (totalInflated > maxExpectedInflated) {
      bombDetected = true;
    }
  });

  while (offset + 12 <= bytes.length) {
    chunks++;
    if (chunks > MPM_RESOURCE_BUDGET.pngMaxChunks) {
      return {
        ok: false,
        width,
        height,
        errorCode: 'BUDGET_EXCEEDED',
        errorMessage: `PNG chunk count exceeds safe limit (${MPM_RESOURCE_BUDGET.pngMaxChunks}).`,
        warnings: [],
      };
    }
    const len = readU32BE(bytes, offset);
    const type = readAscii(bytes, offset + 4, 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) {
      return { ok: false, width, height, errorCode: 'MALFORMED_MEDIA', errorMessage: 'Truncated PNG chunk.', warnings: [] };
    }
    if (type === 'IDAT') {
      try {
        unzlib.push(bytes.subarray(dataStart, dataEnd), false);
      } catch {
        return { ok: false, width, height, errorCode: 'MALFORMED_MEDIA', errorMessage: 'Corrupted PNG IDAT zlib stream.', warnings: [] };
      }
      if (bombDetected) {
        return {
          ok: false,
          width,
          height,
          errorCode: 'BUDGET_EXCEEDED',
          errorMessage: 'PNG IDAT decompressed stream exceeds expected raster size (possible decompression bomb).',
          warnings: [],
        };
      }
    }
    if (type === 'IEND') break;
    offset = dataEnd + 4;
  }

  return { ok: true, width, height, warnings: [] };
}

export function preflightValidateJpeg(bytes: Uint8Array): PreFlightCheckResult {
  let offset = 2;
  let segments = 0;
  while (offset + 4 <= bytes.length && segments < 4096) {
    if (bytes[offset] !== 0xff) break;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) break;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (offset + 2 > bytes.length) break;
    const segLen = readU16BE(bytes, offset);
    if (segLen < 2 || offset + segLen > bytes.length) break;

    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof && segLen >= 7) {
      const height = readU16BE(bytes, offset + 3);
      const width = readU16BE(bytes, offset + 5);
      return checkDimensionsAgainstBudget(width, height);
    }
    offset += segLen;
    segments++;
  }
  return { ok: true, warnings: [] };
}

export function preflightValidateWebp(bytes: Uint8Array): PreFlightCheckResult {
  if (bytes.length < 30) return { ok: false, errorCode: 'MALFORMED_MEDIA', errorMessage: 'Truncated WebP.', warnings: [] };
  const chunk = readAscii(bytes, 12, 4);
  if (chunk === 'VP8X' && bytes.length >= 30) {
    const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
    const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
    return checkDimensionsAgainstBudget(width, height);
  }
  if (chunk === 'VP8 ' && bytes.length >= 30) {
    const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
    const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
    return checkDimensionsAgainstBudget(width, height);
  }
  if (chunk === 'VP8L' && bytes.length >= 25) {
    const bits = readU32LE(bytes, 21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return checkDimensionsAgainstBudget(width, height);
  }
  return { ok: true, warnings: [] };
}

export interface SvgSecurityScanResult {
  ok: boolean;
  blocked: boolean;
  findings: string[];
}

export function scanSvgSecurity(svgText: string, byteLength: number): SvgSecurityScanResult {
  const findings: string[] = [];
  if (byteLength > MPM_RESOURCE_BUDGET.svgMaxFileBytes) {
    return {
      ok: false,
      blocked: true,
      findings: [`SVG exceeds maximum safe size (${MPM_RESOURCE_BUDGET.svgMaxFileBytes / (1024 * 1024)} MiB).`],
    };
  }
  if (/<!ENTITY/i.test(svgText)) {
    findings.push('XML <!ENTITY> declaration detected (potential entity expansion attack).');
  }
  if (/<script[\s>]/i.test(svgText)) {
    findings.push('Embedded <script> tag detected.');
  }
  if (/\bon[a-z]+\s*=/i.test(svgText)) {
    findings.push('Inline event handler attribute (on*=) detected.');
  }
  if (/javascript\s*:/i.test(svgText)) {
    findings.push('javascript: URI detected.');
  }
  if (/<foreignObject[\s>]/i.test(svgText)) {
    findings.push('<foreignObject> element detected.');
  }
  if (/(?:xlink:)?href\s*=\s*["']\s*https?:\/\//i.test(svgText)) {
    findings.push('External http(s):// reference detected (disabled in sandboxed <img>).');
  }

  const hardBlock = /<!ENTITY/i.test(svgText);
  return {
    ok: !hardBlock,
    blocked: hardBlock,
    findings,
  };
}
