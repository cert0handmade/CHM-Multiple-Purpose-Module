import { describe, expect, it } from 'vitest';
import { zlibSync } from 'fflate';
import {
  checkDimensionsAgainstBudget,
  preflightValidatePng,
  scanSvgSecurity,
} from '../src/modules/core/resourceBudget';
import { sanitizeFilename, sniffMediaFile } from '../src/modules/core/sniffer';
import { preflightValidateGltfJson } from '../src/modules/viewers/Model3DViewer';

function buildMinimalPng(width: number, height: number, idatPayload: Uint8Array): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width, false);
  dv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    return out;
  };

  const c1 = makeChunk('IHDR', ihdr);
  const c2 = makeChunk('IDAT', idatPayload);
  const c3 = makeChunk('IEND', new Uint8Array(0));
  const merged = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let off = 0;
  for (const part of [sig, c1, c2, c3]) {
    merged.set(part, off);
    off += part.length;
  }
  return merged;
}

describe('Untrusted File Sniffer & Security Guards', () => {
  it('strips control characters and RTL override U+202E from filenames', () => {
    expect(sanitizeFilename('evil\u202Egpj.exe')).toBe('evilgpj.exe');
    expect(sanitizeFilename('../../secret/photo.png')).toBe('photo.png');
  });

  it('detects Blender .blend as source-only (never browser-rendered)', async () => {
    const blendBytes = new TextEncoder().encode('BLENDER-v402REND...');
    const res = await sniffMediaFile(new Blob([blendBytes]), 'character.blend', 'application/octet-stream');
    expect(res.detectedMime).toBe('application/x-blender');
    expect(res.viewerKind).toBe('source-only');
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('flags MIME mismatch when a JPEG is disguised with image/png declared MIME', async () => {
    const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const res = await sniffMediaFile(new Blob([jpgBytes]), 'fake.png', 'image/png');
    expect(res.detectedMime).toBe('image/jpeg');
    expect(res.mimeMismatch).toBe(true);
    expect(res.viewerKind).toBe('photo');
  });

  it('routes GLB binary header to 3D viewer', async () => {
    const glb = new Uint8Array(20);
    const dv = new DataView(glb.buffer);
    glb.set([0x67, 0x6c, 0x54, 0x46], 0); // glTF
    dv.setUint32(4, 2, true); // version 2
    const res = await sniffMediaFile(new Blob([glb]), 'model.glb', 'model/gltf-binary');
    expect(res.detectedMime).toBe('model/gltf-binary');
    expect(res.viewerKind).toBe('3d');
  });

  it('rejects oversized image dimensions against RESOURCE_BUDGET', () => {
    expect(checkDimensionsAgainstBudget(10000, 10000).ok).toBe(false);
    expect(checkDimensionsAgainstBudget(1920, 1080).ok).toBe(true);
  });

  it('blocks 1x1 PNG decompression bomb before browser decoding', () => {
    // 1x1 RGBA8 expects 5 bytes; compress 200 KiB of zeros to simulate a zlib bomb
    const hugeZeros = new Uint8Array(200_000);
    const compressed = zlibSync(hugeZeros);
    const bombPng = buildMinimalPng(1, 1, compressed);
    const res = preflightValidatePng(bombPng);
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('BUDGET_EXCEEDED');
  });

  it('blocks XML <!ENTITY> in SVG and flags <script> / external https:// references', () => {
    const entitySvg = '<!DOCTYPE svg [<!ENTITY lol "lol">]><svg><script>alert(1)</script></svg>';
    const scan1 = scanSvgSecurity(entitySvg, entitySvg.length);
    expect(scan1.blocked).toBe(true);
    expect(scan1.findings.length).toBeGreaterThanOrEqual(2);

    const scriptSvg = '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/track.png"/></svg>';
    const scan2 = scanSvgSecurity(scriptSvg, scriptSvg.length);
    expect(scan2.blocked).toBe(false);
    expect(scan2.findings.some((f) => f.includes('External http(s)://'))).toBe(true);
  });

  it('hard-blocks external remote URIs in glTF JSON before WebGL upload', () => {
    const hostileGltf = {
      asset: { version: '2.0' },
      images: [{ uri: 'https://tracker.evil.example/texture.png' }],
      buffers: [{ uri: 'data:application/octet-stream;base64,AAAA' }],
    };
    const check = preflightValidateGltfJson(hostileGltf);
    expect(check.ok).toBe(false);
    expect(check.blockedUris).toEqual(['https://tracker.evil.example/texture.png']);
  });
});
