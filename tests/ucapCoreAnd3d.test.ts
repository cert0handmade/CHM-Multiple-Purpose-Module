import { describe, expect, it } from 'vitest';
import * as ed25519 from '@noble/ed25519';
import { inspectGltfBytes } from '../src/modules/3d/gltfInspector';
import { bytesToHex, computeStreamingSha256, sha256HexSync } from '../src/modules/core/hashClient';
import { MPM_RESOURCE_BUDGET } from '../src/modules/core/resourceBudget';
import { sniffMediaFile } from '../src/modules/core/sniffer';
import {
  canAddRelationshipEdge,
  createBlendToGlbRelationship,
  validateAssetDag,
} from '../src/modules/graph/dag';
import type { AssetNode } from '../src/modules/graph/dag';
import {
  createEmptyManifest,
  finalizeUnsignedManifest,
  parseAndVerifyManifest,
  signManifestWithCallback,
  signManifestWithSeedForTests,
  verifyLocalAssetAgainstManifest,
} from '../src/modules/manifest/manifest';
import {
  buildLocalVerificationQrPayload,
  generateAuthCardArtifacts,
} from '../src/modules/qr/authCard';
import { encodeQrCode, renderQrToSvg } from '../src/modules/qr/qrEncoder';
import {
  computeExperimentalD2Descriptor,
  PERCEPTUAL_3D_RESEARCH_LIMITATIONS,
} from '../src/modules/research/perceptual3dFingerprint';

/**
 * Builds a synthetic, self-contained valid GLB 2.0 binary file (single triangle mesh).
 */
function buildSyntheticGlb(
  jsonObj: Record<string, unknown>,
  binPayload = new Uint8Array(36),
): Uint8Array<ArrayBuffer> {
  const jsonStr = JSON.stringify(jsonObj);
  const jsonRaw = new TextEncoder().encode(jsonStr);
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunkLen = jsonRaw.length + jsonPad;

  const binPad = (4 - (binPayload.length % 4)) % 4;
  const binChunkLen = binPayload.length + binPad;

  const totalLen = 12 + 8 + jsonChunkLen + (binChunkLen > 0 ? 8 + binChunkLen : 0);
  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer);

  // Header: magic "glTF", version 2, totalLength
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLen, true);

  // Chunk 0: JSON
  dv.setUint32(12, jsonChunkLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonRaw, 20);
  for (let i = 0; i < jsonPad; i++) out[20 + jsonRaw.length + i] = 0x20;

  // Chunk 1: BIN
  if (binChunkLen > 0) {
    const binOff = 20 + jsonChunkLen;
    dv.setUint32(binOff, binChunkLen, true);
    dv.setUint32(binOff + 4, 0x004e4942, true);
    out.set(binPayload, binOff + 8);
  }

  return out;
}

const VALID_MINIMAL_GLTF = {
  asset: {
    version: '2.0',
    generator: 'Blender 4.2 glTF Exporter (Synthetic Test)',
    copyright: 'Test Artist',
  },
  nodes: [{ mesh: 0 }],
  meshes: [
    {
      primitives: [{ attributes: { POSITION: 0 }, mode: 4 }],
    },
  ],
  materials: [{ name: 'Mat_Base' }],
  textures: [{ source: 0 }],
  images: [{ mimeType: 'image/png', bufferView: 0 }],
  animations: [{ name: 'Idle' }],
  accessors: [
    {
      componentType: 5126,
      count: 3,
      type: 'VEC3',
      min: [-1, 0, -0.5],
      max: [1, 2, 0.5],
    },
  ],
};

describe('UCAP Core, GLB/GLTF Defensive Inspection, DAG, QR & Formats', () => {
  it('maintains SHA-256 consistency between sync and streaming implementations', async () => {
    const glb = buildSyntheticGlb(VALID_MINIMAL_GLTF);
    const syncHex = sha256HexSync(glb);
    const streamRes = await computeStreamingSha256(new Blob([glb]));
    expect(streamRes.sha256Hex).toBe(syncHex);
    expect(streamRes.byteLength).toBe(glb.byteLength);
  });

  it('inspects valid synthetic GLB and GLTF without modifying bytes and marks embedded metadata untrusted', () => {
    const glb = buildSyntheticGlb(VALID_MINIMAL_GLTF);
    const beforeHash = sha256HexSync(glb);
    const report = inspectGltfBytes(glb, { mimeType: 'model/gltf-binary' });
    const afterHash = sha256HexSync(glb);

    expect(beforeHash).toBe(afterHash);
    expect(report.ok).toBe(true);
    expect(report.format).toBe('GLB');
    expect(report.gltfVersion).toBe('2.0');
    expect(report.meshCount).toBe(1);
    expect(report.estimatedTriangles).toBe(1);
    expect(report.materialCount).toBe(1);
    expect(report.textureCount).toBe(1);
    expect(report.animationCount).toBe(1);
    expect(report.boundingBox?.size).toEqual([2, 2, 1]);
    expect(report.untrustedEmbeddedMetadata.trusted).toBe(false);
    expect(report.untrustedEmbeddedMetadata.generator).toContain('Blender 4.2');

    // Standalone JSON .gltf
    const gltfBytes = new TextEncoder().encode(JSON.stringify(VALID_MINIMAL_GLTF));
    const gltfReport = inspectGltfBytes(gltfBytes, { mimeType: 'model/gltf+json' });
    expect(gltfReport.ok).toBe(true);
    expect(gltfReport.format).toBe('GLTF');
    expect(gltfReport.meshCount).toBe(1);
  });

  it('rejects malformed GLB/GLTF, oversized files, remote URIs, and handles missing external resources gracefully', () => {
    // Truncated GLB
    const truncated = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    const rTrunc = inspectGltfBytes(truncated, { mimeType: 'model/gltf-binary' });
    expect(rTrunc.ok).toBe(false);
    expect(rTrunc.errorCode).toBe('MALFORMED_MEDIA');

    // Invalid JSON in .gltf
    const badJson = new TextEncoder().encode('{not valid json');
    const rBadJson = inspectGltfBytes(badJson, { mimeType: 'model/gltf+json' });
    expect(rBadJson.ok).toBe(false);
    expect(rBadJson.errorCode).toBe('MALFORMED_MEDIA');

    // Oversized file budget (mobile limit)
    const oversized = new Uint8Array(MPM_RESOURCE_BUDGET.model3dMaxFileBytesMobile + 1024);
    oversized.set([0x67, 0x6c, 0x54, 0x46], 0);
    const rBig = inspectGltfBytes(oversized, { mimeType: 'model/gltf-binary', lowPowerMode: true });
    expect(rBig.ok).toBe(false);
    expect(rBig.errorCode).toBe('BUDGET_EXCEEDED');

    // Remote URI hard-blocked
    const remoteGltf = new TextEncoder().encode(
      JSON.stringify({
        asset: { version: '2.0' },
        images: [{ uri: 'https://evil.example/pixel.png' }],
      }),
    );
    const rRemote = inspectGltfBytes(remoteGltf, { mimeType: 'model/gltf+json' });
    expect(rRemote.ok).toBe(false);
    expect(rRemote.errorCode).toBe('SECURITY_BLOCKED');
    expect(rRemote.blockedRemoteUris).toContain('https://evil.example/pixel.png');

    // Missing external local resources handled gracefully (no network fetch!)
    const extLocalGltf = new TextEncoder().encode(
      JSON.stringify({
        asset: { version: '2.0' },
        buffers: [{ uri: 'character.bin', byteLength: 128 }],
        images: [{ uri: 'textures/albedo.png' }],
      }),
    );
    const rMissing = inspectGltfBytes(extLocalGltf, { mimeType: 'model/gltf+json' });
    expect(rMissing.ok).toBe(true);
    expect(rMissing.missingExternalResources).toEqual([
      'buffer:character.bin',
      'image:textures/albedo.png',
    ]);
    expect(rMissing.warnings.length).toBeGreaterThan(0);
  });

  it('preserves v1.0 backward compatibility and supports v1.1 UCAP signing via external callback', async () => {
    const seed = new Uint8Array(32).fill(42);
    const pubHex = bytesToHex(ed25519.getPublicKey(seed));

    // v1.0 manifest still verifies cleanly
    const v1 = createEmptyManifest('1.0');
    v1.assets = [
      {
        assetId: 'a1',
        filename: 'legacy.png',
        mimeType: 'image/png',
        byteLength: 100,
        sha256: '1'.repeat(64),
        mediaKind: 'photo',
      },
    ];
    const signedV1 = signManifestWithSeedForTests(v1, seed);
    const resV1 = await parseAndVerifyManifest(JSON.stringify(signedV1));
    expect(resV1.status).toBe('signed-verified');
    expect(resV1.manifest?.schemaVersion).toBe('1.0');

    // v1.1 UCAP manifest signed via opaque callback (no private key stored)
    const v11 = createEmptyManifest('1.1');
    v11.projectId = 'proj-mech-01';
    v11.license = 'CC-BY-4.0';
    v11.description = 'Handmade character model';
    v11.assets = [
      {
        assetId: 'blend-src',
        filename: 'mech.blend',
        mimeType: 'application/x-blender',
        fileFormat: 'BLEND',
        byteLength: 5000,
        sha256: '2'.repeat(64),
        mediaKind: 'source-only',
      },
      {
        assetId: 'glb-out',
        filename: 'mech.glb',
        mimeType: 'model/gltf-binary',
        fileFormat: 'GLB',
        byteLength: 2000,
        sha256: '3'.repeat(64),
        mediaKind: '3d',
        parentAssetIds: ['blend-src'],
      },
    ];
    v11.relationships = [createBlendToGlbRelationship('blend-src', 'glb-out')];

    const signedV11 = await signManifestWithCallback(v11, pubHex, async (bytes) =>
      ed25519.sign(bytes, seed),
    );
    const resV11 = await parseAndVerifyManifest(JSON.stringify(signedV11));
    expect(resV11.status).toBe('signed-verified');
    expect(resV11.manifest?.schemaVersion).toBe('1.1');
    expect(resV11.manifest?.projectId).toBe('proj-mech-01');
  });

  it('independently evaluates file hash match, modified files, missing manifests, and unverified creator keys', async () => {
    const glb = buildSyntheticGlb(VALID_MINIMAL_GLTF);
    const glbHash = sha256HexSync(glb);
    const seed = new Uint8Array(32).fill(9);

    // 1. Missing manifest
    const missingReport = verifyLocalAssetAgainstManifest(
      { filename: 'character.glb', sha256Hex: glbHash, byteLength: glb.byteLength },
      null,
    );
    expect(missingReport.fileIntegrity).toBe('manifest-missing');
    expect(missingReport.signatureState).toBe('manifest-missing');

    // 2. Unsigned manifest with matching file hash -> file-hash-match, manifest-unsigned (NEVER valid signature)
    const base = createEmptyManifest('1.1');
    base.assets = [
      {
        assetId: 'glb-1',
        filename: 'character.glb',
        mimeType: 'model/gltf-binary',
        byteLength: glb.byteLength,
        sha256: glbHash,
        mediaKind: '3d',
      },
    ];
    const unsignedVerify = await parseAndVerifyManifest(
      JSON.stringify(finalizeUnsignedManifest(base)),
    );
    const unsignedReport = verifyLocalAssetAgainstManifest(
      { filename: 'character.glb', sha256Hex: glbHash, byteLength: glb.byteLength },
      unsignedVerify,
    );
    expect(unsignedReport.fileIntegrity).toBe('file-hash-match');
    expect(unsignedReport.signatureState).toBe('manifest-unsigned');

    // 3. Signed manifest with modified local file -> file-hash-mismatch while signature-valid!
    const signedVerify = await parseAndVerifyManifest(
      JSON.stringify(signManifestWithSeedForTests(base, seed)),
    );
    const modifiedReport = verifyLocalAssetAgainstManifest(
      { filename: 'character.glb', sha256Hex: 'f'.repeat(64), byteLength: glb.byteLength },
      signedVerify,
    );
    expect(modifiedReport.fileIntegrity).toBe('file-hash-mismatch');
    expect(modifiedReport.signatureState).toBe('signature-valid');
    expect(modifiedReport.creatorKeyState).toBe('creator-key-unverified');
  });

  it('validates expanded UCAP DAG relationships, prevents cycles, and handles missing parentAssetIds gracefully', () => {
    const assets: AssetNode[] = [
      {
        assetId: 'blend-1',
        filename: 'hero.blend',
        mimeType: 'application/x-blender',
        byteLength: 1000,
        sha256: 'a'.repeat(64),
        mediaKind: 'source-only',
        parentAssetIds: ['external-concept-sketch-99'], // Missing external parent -> warning, not error!
      },
      {
        assetId: 'glb-1',
        filename: 'hero.glb',
        mimeType: 'model/gltf-binary',
        byteLength: 500,
        sha256: 'b'.repeat(64),
        mediaKind: '3d',
      },
      {
        assetId: 'glb-2',
        filename: 'hero-retex.glb',
        mimeType: 'model/gltf-binary',
        byteLength: 520,
        sha256: 'c'.repeat(64),
        mediaKind: '3d',
      },
    ];

    const edges = [
      createBlendToGlbRelationship('blend-1', 'glb-1'),
      { fromAssetId: 'glb-1', toAssetId: 'glb-2', type: 'texture-modified' as const },
    ];
    const res = validateAssetDag(assets, edges);
    expect(res.valid).toBe(true);
    expect(res.missingParentRefs).toEqual([
      { assetId: 'blend-1', missingParentId: 'external-concept-sketch-99' },
    ]);
    expect(res.warnings.length).toBeGreaterThan(0);

    // Cycle rejected
    const cycleCheck = canAddRelationshipEdge(assets, edges, {
      fromAssetId: 'glb-2',
      toAssetId: 'blend-1',
      type: 'mesh-modified',
    });
    expect(cycleCheck.ok).toBe(false);
    expect(cycleCheck.reason).toContain('Cycle');
  });

  it('generates deterministic local QR codes and authentication card artifacts', () => {
    const payload = buildLocalVerificationQrPayload({
      projectId: 'proj-001',
      assetId: 'asset-glb-01',
      filename: 'character.glb',
      fileFormat: 'GLB',
      sha256Hex: 'a'.repeat(64),
      byteLength: 123456,
      creatorDeclaration: 'human-authored',
      publicKeyFingerprint: 'CHM-1234-5678-9ABC-DEF0',
      signatureState: 'signature-valid',
    });
    expect(payload).toContain('https://multiple-purpose-modules.certified-handmade.com/#ucap=1');

    const qr1 = encodeQrCode(payload);
    const qr2 = encodeQrCode(payload);
    expect(qr1.size).toBeGreaterThanOrEqual(21);
    expect(qr1.modules).toEqual(qr2.modules);

    const svg = renderQrToSvg(qr1);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('</svg>');

    const artifacts = generateAuthCardArtifacts({
      projectId: 'proj-001',
      assetId: 'asset-glb-01',
      filename: 'character.glb',
      fileFormat: 'GLB',
      sha256Hex: 'a'.repeat(64),
      byteLength: 123456,
      creatorDeclaration: 'human-authored',
      signatureState: 'manifest-unsigned',
    });
    expect(artifacts.qrSvg).toContain('<path');
    expect(artifacts.verificationInstructions).toContain('offline');
  });

  it('sniffs additional 3D formats (FBX, OBJ, STL) as hash-verified source-only assets', async () => {
    const fbxHead = new TextEncoder().encode('Kaydara FBX Binary  \0\x1a\x00');
    const fbx = await sniffMediaFile(new Blob([fbxHead]), 'prop.fbx');
    expect(fbx.detectedMime).toBe('model/vnd.autodesk.fbx');
    expect(fbx.fileFormat).toBe('FBX');
    expect(fbx.viewerKind).toBe('source-only');

    const objHead = new TextEncoder().encode('# Wavefront OBJ\nv 0.0 1.0 0.0\nf 1 2 3\n');
    const obj = await sniffMediaFile(new Blob([objHead]), 'prop.obj');
    expect(obj.detectedMime).toBe('model/obj');
    expect(obj.fileFormat).toBe('OBJ');
    expect(obj.viewerKind).toBe('source-only');

    const stlHead = new TextEncoder().encode('solid cube\nfacet normal 0 0 1\nendsolid cube\n');
    const stl = await sniffMediaFile(new Blob([stlHead]), 'cube.stl');
    expect(stl.detectedMime).toBe('model/stl');
    expect(stl.fileFormat).toBe('STL');
    expect(stl.viewerKind).toBe('source-only');
  });

  it('keeps perceptual 3D fingerprinting isolated with documented limitations', () => {
    expect(PERCEPTUAL_3D_RESEARCH_LIMITATIONS.length).toBeGreaterThanOrEqual(6);
    const cubeVerts = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const desc = computeExperimentalD2Descriptor(cubeVerts, 8);
    expect(desc.experimental).toBe(true);
    expect(desc.disclaimer).toContain('not proof of plagiarism');
    expect(desc.bins.length).toBe(8);
  });
});
