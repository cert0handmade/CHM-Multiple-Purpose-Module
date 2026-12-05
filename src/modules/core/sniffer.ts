import type { SniffedMediaInfo, ViewerKind } from './types';

const SNIFF_HEAD_BYTES = 65_536;

/**
 * Strip control chars and bidirectional/RTL override chars (e.g. U+202E)
 * from untrusted filenames before display or manifest recording.
 */
export function sanitizeFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'unnamed';
  const cleaned = base
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim();
  const safe = cleaned.length > 0 ? cleaned : 'unnamed';
  return safe.slice(0, 256);
}

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

function matchesBytes(buf: Uint8Array, offset: number, sig: readonly number[]): boolean {
  if (offset + sig.length > buf.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (buf[offset + i] !== sig[i]) return false;
  }
  return true;
}

function readAscii(buf: Uint8Array, offset: number, len: number): string {
  if (offset + len > buf.length) return '';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += String.fromCharCode(buf[offset + i]);
  }
  return out;
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  if (offset + 4 > buf.length) return 0;
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function readUint32LE(buf: Uint8Array, offset: number): number {
  if (offset + 4 > buf.length) return 0;
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

function detectApngFromHeader(head: Uint8Array): boolean {
  let offset = 8; // skip 8-byte PNG signature
  let chunks = 0;
  while (offset + 12 <= head.length && chunks < 128) {
    const length = readUint32BE(head, offset);
    const type = readAscii(head, offset + 4, 4);
    if (type === 'acTL' && offset + 12 <= head.length) {
      const numFrames = readUint32BE(head, offset + 8);
      return numFrames > 1;
    }
    if (type === 'IDAT') return false;
    const next = offset + 12 + length;
    if (next <= offset) break;
    offset = next;
    chunks++;
  }
  return false;
}

function detectAnimatedWebpFromHeader(head: Uint8Array): boolean {
  let offset = 12; // skip RIFF....WEBP
  let chunks = 0;
  while (offset + 8 <= head.length && chunks < 64) {
    const fourcc = readAscii(head, offset, 4);
    const size = readUint32LE(head, offset + 4);
    if (fourcc === 'VP8X' && offset + 9 <= head.length) {
      const flags = head[offset + 8];
      if ((flags & 0x02) !== 0) return true;
    }
    if (fourcc === 'ANIM') return true;
    const padded = size + (size & 1);
    const next = offset + 8 + padded;
    if (next <= offset) break;
    offset = next;
    chunks++;
  }
  return false;
}

function detectAnimatedGifFromHeader(head: Uint8Array): boolean {
  // Scan GIF header bytes for > 1 image descriptor (0x2C) or NETSCAPE2.0 loop extension
  const text = readAscii(head, 0, Math.min(head.length, 4096));
  if (text.includes('NETSCAPE2.0') || text.includes('ANIMEXTS1.0')) {
    return true;
  }
  let imageDescriptors = 0;
  for (let i = 13; i < head.length - 1; i++) {
    if (head[i] === 0x2c) {
      imageDescriptors++;
      if (imageDescriptors > 1) return true;
    }
  }
  return false;
}

function looksLikeSvg(head: Uint8Array): boolean {
  const sample = new TextDecoder('utf-8', { fatal: false })
    .decode(head.subarray(0, Math.min(head.length, 2048)))
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (!sample.startsWith('<')) return false;
  return /<svg[\s>]/i.test(sample);
}

function looksLikeGltfJson(head: Uint8Array): boolean {
  const sample = new TextDecoder('utf-8', { fatal: false })
    .decode(head.subarray(0, Math.min(head.length, 4096)))
    .trimStart();
  if (!sample.startsWith('{')) return false;
  return /"asset"\s*:\s*\{/.test(sample) && /"version"\s*:\s*"2\./.test(sample);
}

function sniffFromBytes(
  head: Uint8Array,
  ext: string,
): { mime: string; viewerKind: ViewerKind; isAnimated: boolean; warnings: string[] } {
  const warnings: string[] = [];

  // PNG / APNG
  if (matchesBytes(head, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    const isApng = detectApngFromHeader(head);
    return {
      mime: isApng ? 'image/apng' : 'image/png',
      viewerKind: isApng ? 'animation' : 'photo',
      isAnimated: isApng,
      warnings,
    };
  }

  // JPEG
  if (matchesBytes(head, 0, [0xff, 0xd8, 0xff])) {
    return { mime: 'image/jpeg', viewerKind: 'photo', isAnimated: false, warnings };
  }

  // WebP (Static / Animated)
  if (readAscii(head, 0, 4) === 'RIFF' && readAscii(head, 8, 4) === 'WEBP') {
    const isAnim = detectAnimatedWebpFromHeader(head);
    return {
      mime: 'image/webp',
      viewerKind: isAnim ? 'animation' : 'photo',
      isAnimated: isAnim,
      warnings,
    };
  }

  // GIF87a / GIF89a
  const gifSig = readAscii(head, 0, 6);
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    const isAnim = detectAnimatedGifFromHeader(head);
    return {
      mime: 'image/gif',
      viewerKind: isAnim ? 'animation' : 'photo',
      isAnimated: isAnim,
      warnings,
    };
  }

  // BMP
  if (head.length >= 26 && head[0] === 0x42 && head[1] === 0x4d) {
    return { mime: 'image/bmp', viewerKind: 'photo', isAnimated: false, warnings };
  }

  // ISO-BMFF (AVIF or MP4)
  if (head.length >= 12 && readAscii(head, 4, 4) === 'ftyp') {
    const majorBrand = readAscii(head, 8, 4);
    const brandsWindow = readAscii(head, 8, Math.min(head.length - 8, 48));
    if (majorBrand === 'avif' || majorBrand === 'avis' || brandsWindow.includes('avif')) {
      return {
        mime: 'image/avif',
        viewerKind: 'photo',
        isAnimated: majorBrand === 'avis',
        warnings,
      };
    }
    if (
      ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V ', 'qt  ', 'dash'].includes(majorBrand) ||
      brandsWindow.includes('mp4')
    ) {
      return { mime: 'video/mp4', viewerKind: 'video', isAnimated: true, warnings };
    }
  }

  // WebM (EBML)
  if (matchesBytes(head, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
    const headerAscii = readAscii(head, 0, Math.min(head.length, 64));
    if (headerAscii.includes('webm')) {
      return { mime: 'video/webm', viewerKind: 'video', isAnimated: true, warnings };
    }
  }

  // GLB (Binary glTF 2.0)
  if (head.length >= 12 && readAscii(head, 0, 4) === 'glTF' && readUint32LE(head, 4) === 2) {
    return { mime: 'model/gltf-binary', viewerKind: '3d', isAnimated: false, warnings };
  }

  // Blender .blend (explicitly source-only, NEVER rendered in browser)
  if (readAscii(head, 0, 7) === 'BLENDER') {
    warnings.push(
      'Blender .blend files cannot be rendered directly in the browser. Link this file as a hashed Source Asset and export a self-contained .glb for 3D preview.',
    );
    return { mime: 'application/x-blender', viewerKind: 'source-only', isAnimated: false, warnings };
  }

  // Adobe PSD / PSB
  if (readAscii(head, 0, 4) === '8BPS') {
    return { mime: 'image/vnd.adobe.photoshop', viewerKind: 'source-only', isAnimated: false, warnings };
  }

  // Clip Studio Paint .clip
  if (readAscii(head, 0, 8) === 'CSFCHUNK') {
    return { mime: 'application/x-clip-studio-paint', viewerKind: 'source-only', isAnimated: false, warnings };
  }

  // TIFF / DNG RAW
  if (
    matchesBytes(head, 0, [0x49, 0x49, 0x2a, 0x00]) ||
    matchesBytes(head, 0, [0x4d, 0x4d, 0x00, 0x2a])
  ) {
    const isDng = ext === 'dng';
    return {
      mime: isDng ? 'image/x-adobe-dng' : 'image/tiff',
      viewerKind: 'source-only',
      isAnimated: false,
      warnings: [
        isDng
          ? 'RAW/DNG source detected. Stored as a hash-verified source asset (not browser-rendered).'
          : 'TIFF detected. Treated as a hash-verified source asset by default for cross-browser safety.',
      ],
    };
  }

  // glTF JSON
  if (looksLikeGltfJson(head)) {
    return { mime: 'model/gltf+json', viewerKind: '3d', isAnimated: false, warnings };
  }

  // Autodesk FBX (Binary "Kaydara FBX Binary  \0")
  if (head.length >= 21 && readAscii(head, 0, 20) === 'Kaydara FBX Binary  ') {
    warnings.push(
      'FBX detected as a hash-verified source/interchange asset. Direct browser 3D rendering is not implemented for FBX; export a self-contained .glb for 3D inspection.',
    );
    return { mime: 'model/vnd.autodesk.fbx', viewerKind: 'source-only', isAnimated: false, warnings };
  }

  // SVG (Strict sandboxed policy)
  if (looksLikeSvg(head)) {
    warnings.push('SVG rendered strictly inside sandboxed <img> (scripts and external fetches disabled).');
    return { mime: 'image/svg+xml', viewerKind: 'photo', isAnimated: false, warnings };
  }

  // Wavefront OBJ (extension + ASCII geometry heuristic; hash-verified source-only)
  if (ext === 'obj') {
    const sample = new TextDecoder('utf-8', { fatal: false }).decode(
      head.subarray(0, Math.min(head.length, 4096)),
    );
    if (/^\s*(?:v\s+-?\d|vt\s+|vn\s+|f\s+\d|mtllib\s+|o\s+|g\s+|#)/m.test(sample)) {
      warnings.push(
        'Wavefront OBJ detected as a hash-verified 3D asset (file integrity & manifest registration supported; browser 3D rendering not yet enabled for OBJ).',
      );
      return { mime: 'model/obj', viewerKind: 'source-only', isAnimated: false, warnings };
    }
  }

  // STL (ASCII "solid " or binary >= 84 bytes with .stl extension; hash-verified source-only)
  if (ext === 'stl') {
    const startsSolid = readAscii(head, 0, 6).toLowerCase() === 'solid ';
    if (startsSolid || head.length >= 84) {
      warnings.push(
        'STL mesh detected as a hash-verified 3D asset (file integrity & manifest registration supported; browser 3D rendering not yet enabled for STL).',
      );
      return { mime: 'model/stl', viewerKind: 'source-only', isAnimated: false, warnings };
    }
  }

  // ASCII FBX fallback by extension
  if (ext === 'fbx') {
    warnings.push(
      'FBX file detected by extension as a hash-verified source asset (not browser-rendered).',
    );
    return { mime: 'model/vnd.autodesk.fbx', viewerKind: 'source-only', isAnimated: false, warnings };
  }

  // Fallback source-only creative file
  const fallbackMime =
    ext === 'kra'
      ? 'application/x-krita'
      : ext === 'procreate'
        ? 'application/x-procreate'
        : ext === 'blend'
          ? 'application/x-blender'
          : 'application/octet-stream';

  return { mime: fallbackMime, viewerKind: 'source-only', isAnimated: false, warnings };
}

function formatCodeFromMime(mime: string, ext: string): { fileFormat: string; isKnownFormat: boolean } {
  const map: Record<string, string> = {
    'image/png': 'PNG',
    'image/apng': 'APNG',
    'image/jpeg': 'JPEG',
    'image/webp': 'WebP',
    'image/gif': 'GIF',
    'image/bmp': 'BMP',
    'image/avif': 'AVIF',
    'image/svg+xml': 'SVG',
    'video/mp4': 'MP4',
    'video/webm': 'WebM',
    'model/gltf-binary': 'GLB',
    'model/gltf+json': 'GLTF',
    'application/x-blender': 'BLEND',
    'model/vnd.autodesk.fbx': 'FBX',
    'model/obj': 'OBJ',
    'model/stl': 'STL',
    'image/vnd.adobe.photoshop': 'PSD',
    'application/x-clip-studio-paint': 'CLIP',
    'image/x-adobe-dng': 'DNG',
    'image/tiff': 'TIFF',
    'application/x-krita': 'KRA',
    'application/x-procreate': 'PROCREATE',
  };
  if (map[mime]) {
    return { fileFormat: map[mime], isKnownFormat: true };
  }
  return {
    fileFormat: ext ? ext.toUpperCase() : 'BINARY',
    isKnownFormat: false,
  };
}

export async function sniffMediaFile(
  file: Blob,
  filename: string,
  declaredMime = '',
): Promise<SniffedMediaInfo> {
  const sanitizedFilename = sanitizeFilename(filename);
  const extension = getExtension(sanitizedFilename);
  const headBuf = new Uint8Array(await file.slice(0, SNIFF_HEAD_BYTES).arrayBuffer());
  const detected = sniffFromBytes(headBuf, extension);

  const normalizedDeclared = declaredMime.trim().toLowerCase();
  const mimeMismatch =
    normalizedDeclared.length > 0 &&
    normalizedDeclared !== 'application/octet-stream' &&
    normalizedDeclared !== detected.mime &&
    !(normalizedDeclared === 'image/png' && detected.mime === 'image/apng') &&
    !(normalizedDeclared === 'image/jpg' && detected.mime === 'image/jpeg');

  const warnings = [...detected.warnings];
  if (mimeMismatch) {
    warnings.push(
      `Declared MIME (${normalizedDeclared}) does not match detected magic bytes (${detected.mime}). Using detected format.`,
    );
  }

  const { fileFormat, isKnownFormat } = formatCodeFromMime(detected.mime, extension);

  return {
    detectedMime: detected.mime,
    declaredMime: normalizedDeclared,
    mimeMismatch,
    extension,
    fileFormat,
    isKnownFormat,
    sanitizedFilename,
    viewerKind: detected.viewerKind,
    isAnimated: detected.isAnimated,
    byteLength: file.size,
    warnings,
  };
}
