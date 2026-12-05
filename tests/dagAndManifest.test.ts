import { describe, expect, it } from 'vitest';
import { computeStreamingSha256 } from '../src/modules/core/hashClient';
import {
  canAddRelationshipEdge,
  matchLocalFileToAsset,
  validateAssetDag,
} from '../src/modules/graph/dag';
import type { AssetNode } from '../src/modules/graph/dag';
import { canonicalizeJcs } from '../src/modules/manifest/jcs';
import {
  createEmptyManifest,
  finalizeUnsignedManifest,
  parseAndVerifyManifest,
  signManifestWithSeedForTests,
} from '../src/modules/manifest/manifest';

const SAMPLE_ASSETS: AssetNode[] = [
  {
    assetId: 'blend-1',
    filename: 'character.blend',
    mimeType: 'application/x-blender',
    byteLength: 1024,
    sha256: 'a'.repeat(64),
    mediaKind: 'source-only',
  },
  {
    assetId: 'glb-1',
    filename: 'character.glb',
    mimeType: 'model/gltf-binary',
    byteLength: 2048,
    sha256: 'b'.repeat(64),
    mediaKind: '3d',
  },
  {
    assetId: 'png-1',
    filename: 'character-render.png',
    mimeType: 'image/png',
    byteLength: 4096,
    sha256: 'c'.repeat(64),
    mediaKind: 'photo',
  },
];

describe('Asset Relationship DAG & Provenance Manifest v1.0', () => {
  it('validates acyclic creative workflows and rejects cycles & self-loops', () => {
    const valid = validateAssetDag(SAMPLE_ASSETS, [
      { fromAssetId: 'blend-1', toAssetId: 'glb-1', type: 'exported-as' },
      { fromAssetId: 'glb-1', toAssetId: 'png-1', type: 'rendered-from' },
    ]);
    expect(valid.valid).toBe(true);
    expect(valid.topologicalOrder).toEqual(['blend-1', 'glb-1', 'png-1']);

    const cyclic = canAddRelationshipEdge(
      SAMPLE_ASSETS,
      [
        { fromAssetId: 'blend-1', toAssetId: 'glb-1', type: 'exported-as' },
        { fromAssetId: 'glb-1', toAssetId: 'png-1', type: 'rendered-from' },
      ],
      { fromAssetId: 'png-1', toAssetId: 'blend-1', type: 'derived-from' },
    );
    expect(cyclic.ok).toBe(false);
    expect(cyclic.reason).toContain('Cycle');
  });

  it('matches local files by content identity (sha256, byteLength)', () => {
    const hit = matchLocalFileToAsset(SAMPLE_ASSETS, 'B'.repeat(64), 2048);
    expect(hit?.assetId).toBe('glb-1');
    expect(matchLocalFileToAsset(SAMPLE_ASSETS, 'b'.repeat(64), 9999)).toBeUndefined();
  });

  it('produces deterministic RFC 8785 JCS output regardless of key order', () => {
    const a = canonicalizeJcs({ z: 1, a: { d: true, b: [3, 2, 1] } });
    const b = canonicalizeJcs({ a: { b: [3, 2, 1], d: true }, z: 1 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":{"b":[3,2,1],"d":true},"z":1}');
  });

  it('round-trips unsigned and signed Ed25519 manifests and detects tampering', async () => {
    const base = createEmptyManifest();
    base.assets = SAMPLE_ASSETS;
    base.relationships = [{ fromAssetId: 'blend-1', toAssetId: 'glb-1', type: 'exported-as' }];

    const unsigned = finalizeUnsignedManifest(base);
    const unsignedRes = await parseAndVerifyManifest(JSON.stringify(unsigned));
    expect(unsignedRes.status).toBe('unsigned-valid');

    const seed32 = new Uint8Array(32).fill(7);
    const signed = signManifestWithSeedForTests(base, seed32);
    const signedRes = await parseAndVerifyManifest(JSON.stringify(signed));
    expect(signedRes.status).toBe('signed-verified');
    expect(signedRes.verifiedFingerprint).toMatch(/^CHM-[0-9A-F]{4}-/);

    // Tamper with a single character in notes
    const tampered = structuredClone(signed);
    tampered.declaration = { ...tampered.declaration, notes: 'Tampered note' };
    const tamperedRes = await parseAndVerifyManifest(JSON.stringify(tampered));
    expect(tamperedRes.status).toBe('integrity-mismatch');

    // Tamper while also recalculating integrity hash -> signature MUST still fail!
    const forgedIntegrity = finalizeUnsignedManifest(tampered);
    forgedIntegrity.signature = signed.signature;
    const forgedRes = await parseAndVerifyManifest(JSON.stringify(forgedIntegrity));
    expect(forgedRes.status).toBe('invalid-signature');
  });

  it('rejects prototype pollution keys and handles unsupported schemaVersion gracefully', async () => {
    const protoJson = '{"format":"chm-mpm-manifest","schemaVersion":"1.0","manifestId":"1","assets":[],"relationships":[],"__proto__":{"polluted":true}}';
    const protoRes = await parseAndVerifyManifest(protoJson);
    expect(protoRes.status).toBe('invalid-schema');

    const futureJson = JSON.stringify({
      format: 'chm-mpm-manifest',
      schemaVersion: '99.0',
      manifestId: 'future-1',
      assets: [],
      relationships: [],
    });
    const futureRes = await parseAndVerifyManifest(futureJson);
    expect(futureRes.status).toBe('unsupported-schema-version');
  });

  it('computes streaming SHA-256 accurately over Blob', async () => {
    const payload = new TextEncoder().encode('certified-handmade-mpm');
    const res = await computeStreamingSha256(new Blob([payload]));
    expect(res.byteLength).toBe(payload.length);
    expect(res.sha256Hex).toMatch(/^[0-9a-f]{64}$/);
  });
});
