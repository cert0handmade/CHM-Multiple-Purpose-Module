import { describe, expect, it } from 'vitest';
import { encode as cborEncode, rfc8949EncodeOptions } from 'cborg';
import * as ed25519 from '@noble/ed25519';
import { standaloneChmReadOnlyAdapter } from '../src/modules/chm-adapter/adapter';
import { hexToBytes, sha256BytesSync } from '../src/modules/core/hashClient';
import { base64UrlEncode } from '../src/modules/manifest/manifest';

describe('CHM Core Read-Only Integration Adapter', () => {
  it('verifies Protocol v3 CBOR proof and matches v3 evidenceHashes against local MPM files', async () => {
    const seed32 = new Uint8Array(32).fill(42);
    const pubKey32 = ed25519.getPublicKey(seed32);
    const artworkId16 = new Uint8Array(16).fill(1);
    const evidenceFileBytes = new TextEncoder().encode('blender-source-bytes');
    const evidenceSha = sha256BytesSync(evidenceFileBytes);

    const payloadMap = new Map<number, unknown>([
      [1, artworkId16],
      [2, pubKey32],
      [3, new Uint8Array(32).fill(9)],
      [16, [[evidenceSha, evidenceFileBytes.length, 5, 'character.blend', 'application/x-blender']]],
    ]);
    const payloadBytes = cborEncode(payloadMap, rfc8949EncodeOptions);
    const prefix = new TextEncoder().encode('CHM3\0');
    const msg = new Uint8Array(prefix.length + payloadBytes.length);
    msg.set(prefix, 0);
    msg.set(payloadBytes, prefix.length);
    const sig64 = ed25519.sign(msg, seed32);

    const envelope = cborEncode([3, 0, payloadBytes, sig64], rfc8949EncodeOptions);
    const proofToken = `#proof=${base64UrlEncode(envelope)}`;

    const res = await standaloneChmReadOnlyAdapter.verifyProof(proofToken, {
      localFiles: [
        {
          name: 'character.blend',
          sha256Hex: Array.from(evidenceSha)
            .map((b) => b.toString(16).padStart(2, '0'))
            .join(''),
          byteLength: evidenceFileBytes.length,
        },
      ],
    });

    expect(res.status).toBe('verified');
    expect(res.protocolVersion).toBe(3);
    expect(res.evidenceHashes).toHaveLength(1);
    expect(res.publicKey?.fingerprintShort).toMatch(/^CHM-/);
  });

  it('gracefully reports unsupported protocol versions without throwing', async () => {
    const futureEnvelope = cborEncode([99, new Uint8Array(4), new Uint8Array(64)], rfc8949EncodeOptions);
    const res = await standaloneChmReadOnlyAdapter.verifyProof(futureEnvelope);
    expect(res.status).toBe('unsupported-protocol-version');
  });

  it('rejects tampered signature bytes', async () => {
    const seed32 = hexToBytes('11'.repeat(32));
    const pubKey32 = ed25519.getPublicKey(seed32);
    const payloadMap = new Map<number, unknown>([
      [1, new Uint8Array(16).fill(2)],
      [2, pubKey32],
    ]);
    const payloadBytes = cborEncode(payloadMap, rfc8949EncodeOptions);
    const badSig = new Uint8Array(64).fill(0xaa);
    const envelope = cborEncode([1, payloadBytes, badSig], rfc8949EncodeOptions);
    const res = await standaloneChmReadOnlyAdapter.verifyProof(envelope);
    expect(res.status).toBe('invalid-signature');
  });
});
