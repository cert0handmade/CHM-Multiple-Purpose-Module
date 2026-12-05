export interface ExtractedPhotoMetadata {
  orientation?: number;
  make?: string;
  model?: string;
  software?: string;
  dateTime?: string;
  hasGpsTags: boolean;
  iccProfileName?: string;
}

function readU16(b: Uint8Array, o: number, le: boolean): number {
  return le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1];
}

function readU32(b: Uint8Array, o: number, le: boolean): number {
  return le
    ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
    : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function readAscii(b: Uint8Array, o: number, len: number): string {
  const end = Math.min(b.length, o + len);
  let out = '';
  for (let i = o; i < end; i++) {
    const c = b[i];
    if (c === 0) break;
    if (c >= 32 && c <= 126) out += String.fromCharCode(c);
  }
  return out.trim();
}

function parseTiffIfd0(buf: Uint8Array, tiffStart: number): ExtractedPhotoMetadata {
  const meta: ExtractedPhotoMetadata = { hasGpsTags: false };
  if (tiffStart + 8 > buf.length) return meta;
  const endian = readAscii(buf, tiffStart, 2);
  const le = endian === 'II';
  if (!le && endian !== 'MM') return meta;
  if (readU16(buf, tiffStart + 2, le) !== 42) return meta;

  const ifdOffset = readU32(buf, tiffStart + 4, le);
  const ifdPos = tiffStart + ifdOffset;
  if (ifdPos + 2 > buf.length) return meta;

  const entryCount = Math.min(readU16(buf, ifdPos, le), 128);
  for (let i = 0; i < entryCount; i++) {
    const entry = ifdPos + 2 + i * 12;
    if (entry + 12 > buf.length) break;
    const tag = readU16(buf, entry, le);
    const type = readU16(buf, entry + 2, le);
    const count = readU32(buf, entry + 4, le);
    const valOffset = readU32(buf, entry + 8, le);

    if (tag === 0x8825) {
      // GPSInfo IFD Pointer
      meta.hasGpsTags = true;
    } else if (tag === 0x0112 && type === 3) {
      meta.orientation = readU16(buf, entry + 8, le);
    } else if (type === 2 && count > 0 && count <= 128) {
      const strPos = count <= 4 ? entry + 8 : tiffStart + valOffset;
      if (strPos + count <= buf.length) {
        const str = readAscii(buf, strPos, count);
        if (tag === 0x010f) meta.make = str;
        else if (tag === 0x0110) meta.model = str;
        else if (tag === 0x0131) meta.software = str;
        else if (tag === 0x0132) meta.dateTime = str;
      }
    }
  }
  return meta;
}

/**
 * Read-only, zero-dependency EXIF (APP1) and ICC profile name (APP2/iCCP) reader.
 * Never modifies original file bytes.
 */
export async function extractPhotoMetadata(blob: Blob): Promise<ExtractedPhotoMetadata> {
  // Inspect only the first 256 KiB for header metadata
  const head = new Uint8Array(await blob.slice(0, 262_144).arrayBuffer());
  const meta: ExtractedPhotoMetadata = { hasGpsTags: false };

  // JPEG APP1 (EXIF) & APP2 (ICC_PROFILE)
  if (head.length >= 4 && head[0] === 0xff && head[1] === 0xd8) {
    let offset = 2;
    let segments = 0;
    while (offset + 4 <= head.length && segments < 128) {
      if (head[offset] !== 0xff) break;
      const marker = head[offset + 1];
      if (marker === 0xda || marker === 0xd9) break;
      const len = readU16(head, offset + 2, false);
      if (len < 2 || offset + 2 + len > head.length) break;
      const segStart = offset + 4;

      if (marker === 0xe1 && readAscii(head, segStart, 4) === 'Exif') {
        const parsed = parseTiffIfd0(head, segStart + 6);
        Object.assign(meta, parsed);
      } else if (marker === 0xe2 && readAscii(head, segStart, 11) === 'ICC_PROFILE') {
        meta.iccProfileName = meta.iccProfileName ?? 'Embedded ICC Profile (JPEG APP2)';
      }

      offset += 2 + len;
      segments++;
    }
    return meta;
  }

  // PNG iCCP chunk name
  if (head.length >= 33 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
    let offset = 8;
    let chunks = 0;
    while (offset + 12 <= head.length && chunks < 64) {
      const len = readU32(head, offset, false);
      const type = readAscii(head, offset + 4, 4);
      if (type === 'iCCP' && offset + 8 + Math.min(len, 80) <= head.length) {
        const profileName = readAscii(head, offset + 8, Math.min(len, 79));
        meta.iccProfileName = profileName || 'Embedded ICC Profile (PNG iCCP)';
        break;
      }
      if (type === 'IDAT') break;
      const next = offset + 12 + len;
      if (next <= offset) break;
      offset = next;
      chunks++;
    }
  }

  return meta;
}
