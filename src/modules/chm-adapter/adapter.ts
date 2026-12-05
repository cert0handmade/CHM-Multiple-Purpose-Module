import { decode as cborDecode, encode as cborEncode } from 'cborg';
import * as ed25519 from '@noble/ed25519';
import { inflateSync } from 'fflate';
import { bytesToHex, sha256HexSync } from '../core/hashClient';
import { base64UrlDecode, computeChmFingerprintFromHex } from '../manifest/manifest';

export interface ChmPublicKeyRef {
  publicKeyHex: string;
  fingerprintShort: string;
  fingerprintFullHex: string;
}

export type ChmVerificationStatus =
  | 'verified'
  | 'signature-valid-file-unmatched'
  | 'signature-valid-file-not-provided'
  | 'invalid-signature'
  | 'tampered-or-malformed'
  | 'unsupported-protocol-version'
  | 'verifier-unavailable';

export interface ChmEvidenceHashEntry {
  sha256Hex: string;
  byteLength: number;
  category?: string;
  label?: string;
  mimeType?: string;
}

export interface ChmVerificationResult {
  status: ChmVerificationStatus;
  protocolVersion?: number | string;
  artworkId?: string;
  proofSha256Hex?: string;
  publicKey?: ChmPublicKeyRef;
  evidenceHashes: ChmEvidenceHashEntry[];
  warnings: string[];
  detail: string;
}

export interface ChmIntegrationAdapter {
  readonly contractVersion: '1.0.0';
  readonly supportedProtocols: readonly string[];
  verifyProof(
    proofInput: string | Uint8Array,
    options?: {
      localFiles?: Array<{ name: string; sha256Hex: string; byteLength: number }>;
    },
  ): Promise<ChmVerificationResult>;
}

const STRICT_CBOR_OPTIONS = {
  allowIndefinite: false,
  allowUndefined: false,
  allowInfinity: false,
  allowNaN: false,
  allowBigInt: false,
  strict: true,
  useMaps: true,
  rejectDuplicateMapKeys: true,
  rejectInvalidUtf8: true,
} as const;

const EVIDENCE_CATEGORIES: Record<number, string> = {
  1: 'sketch',
  2: 'wip',
  3: 'intermediate',
  4: 'timelapse',
  5: 'project-file',
  6: 'other',
};

function formatUuid(bytes: Uint8Array): string {
  const h = bytesToHex(bytes);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function extractProofBytesFromInput(input: string | Uint8Array): Uint8Array {
  if (input instanceof Uint8Array) return input;
  const trimmed = input.trim();
  if (trimmed.startsWith('{')) {
    const json = JSON.parse(trimmed) as Record<string, unknown>;
    if (json.format === 'certified-handmade-proof-bundle' && typeof json.proofBase64Url === 'string') {
      return base64UrlDecode(json.proofBase64Url);
    }
    if (json.format === 'certified-handmade-evidence' && typeof json.evidenceBase64Url === 'string') {
      return base64UrlDecode(json.evidenceBase64Url);
    }
    throw new Error('Unrecognized CHM JSON bundle format.');
  }
  const match = trimmed.match(/(?:#proof=|proof=|#chm=|chm=)([A-Za-z0-9_-]+)/);
  if (match) return base64UrlDecode(match[1]);
  if (trimmed.startsWith('chm-evidence:')) {
    return base64UrlDecode(trimmed.slice('chm-evidence:'.length));
  }
  return base64UrlDecode(trimmed);
}

/**
 * Read-only standalone adapter verifying Certified Handmade Protocol v1 / v2 / v3 CBOR proofs
 * and extracting v3 evidenceHashes to cross-check against local MPM assets.
 * NEVER accesses private keys or Core IndexedDB.
 */
export const standaloneChmReadOnlyAdapter: ChmIntegrationAdapter = {
  contractVersion: '1.0.0',
  supportedProtocols: ['chm-cbor-v1', 'chm-cbor-v2', 'chm-cbor-v3', 'chm-upe-v2'],

  async verifyProof(proofInput, options): Promise<ChmVerificationResult> {
    const warnings: string[] = [];
    let proofBytes: Uint8Array;
    try {
      proofBytes = extractProofBytesFromInput(proofInput);
    } catch (err) {
      return {
        status: 'tampered-or-malformed',
        evidenceHashes: [],
        warnings,
        detail: err instanceof Error ? err.message : 'Unable to decode CHM proof input.',
      };
    }

    if (proofBytes.length > 32_768) {
      return {
        status: 'tampered-or-malformed',
        evidenceHashes: [],
        warnings,
        detail: 'Proof exceeds maximum CBOR byte budget.',
      };
    }

    const proofSha256Hex = sha256HexSync(proofBytes);

    // CHM-UPE v2 ("CHM\x02" binary magic header from @chm/core)
    if (
      proofBytes.length >= 6 &&
      proofBytes[0] === 0x43 &&
      proofBytes[1] === 0x48 &&
      proofBytes[2] === 0x4d &&
      proofBytes[3] === 0x02
    ) {
      try {
        const upeMap = cborDecode(proofBytes.subarray(4), STRICT_CBOR_OPTIONS);
        if (!(upeMap instanceof Map)) {
          throw new Error('CHM-UPE v2 root must be a CBOR map.');
        }
        const sig = upeMap.get(99);
        const issuerMap = upeMap.get(6);
        const l1Map = upeMap.get(7);
        const idBytes = upeMap.get(2);
        if (
          !(sig instanceof Uint8Array) ||
          sig.length !== 64 ||
          !(issuerMap instanceof Map) ||
          !(l1Map instanceof Map)
        ) {
          throw new Error('CHM-UPE v2 missing required signature, issuer, or Layer 1 fields.');
        }
        const masterPub = issuerMap.get(1);
        const subPub = issuerMap.get(2);
        const verifyPub = subPub instanceof Uint8Array ? subPub : masterPub;
        if (!(verifyPub instanceof Uint8Array) || verifyPub.length !== 32) {
          throw new Error('CHM-UPE v2 invalid Ed25519 public key.');
        }

        const unsignedMap = new Map(upeMap);
        unsignedMap.delete(99);
        const payloadEncoded = cborEncode(unsignedMap);
        const prefix = new TextEncoder().encode('CHM-UPE-v2\0');
        const signingInput = new Uint8Array(prefix.length + payloadEncoded.length);
        signingInput.set(prefix, 0);
        signingInput.set(payloadEncoded, prefix.length);

        const sigOk = await ed25519.verifyAsync(sig, signingInput, verifyPub);
        const pubHex = bytesToHex(verifyPub);
        const fpShort = computeChmFingerprintFromHex(pubHex);
        const publicKey: ChmPublicKeyRef = {
          publicKeyHex: pubHex,
          fingerprintShort: fpShort,
          fingerprintFullHex: sha256HexSync(verifyPub),
        };

        const rootBytes = l1Map.get(2);
        const rootHex = rootBytes instanceof Uint8Array ? bytesToHex(rootBytes) : '';
        const evidenceHashes: ChmEvidenceHashEntry[] = [];
        if (rootHex) {
          evidenceHashes.push({
            sha256Hex: rootHex,
            byteLength: 0,
            category: 'l1-root',
            label: String(l1Map.get(1) ?? 'sha256'),
            mimeType: typeof upeMap.get(5) === 'string' ? (upeMap.get(5) as string) : undefined,
          });
        }
        const rawParts = l1Map.get(3);
        if (Array.isArray(rawParts)) {
          for (const pm of rawParts) {
            if (pm instanceof Map) {
              const pPath = pm.get(1);
              const pHash = pm.get(2);
              if (typeof pPath === 'string' && pHash instanceof Uint8Array) {
                evidenceHashes.push({
                  sha256Hex: bytesToHex(pHash),
                  byteLength: 0,
                  category: 'merkle-part',
                  label: pPath,
                });
              }
            }
          }
        }

        const artworkId = idBytes instanceof Uint8Array && idBytes.length === 16 ? formatUuid(idBytes) : undefined;
        if (!sigOk) {
          return {
            status: 'invalid-signature',
            protocolVersion: 'chm-upe-v2',
            artworkId,
            proofSha256Hex,
            publicKey,
            evidenceHashes,
            warnings,
            detail: 'CHM-UPE v2 Ed25519 signature verification failed.',
          };
        }

        const localFiles = options?.localFiles ?? [];
        if (localFiles.length === 0) {
          return {
            status: 'signature-valid-file-not-provided',
            protocolVersion: 'chm-upe-v2',
            artworkId,
            proofSha256Hex,
            publicKey,
            evidenceHashes,
            warnings,
            detail: 'CHM-UPE v2 signature valid (no local asset provided for Layer 1 comparison).',
          };
        }
        const matched = localFiles.some((f) => f.sha256Hex.toLowerCase() === rootHex.toLowerCase());
        return {
          status: matched ? 'verified' : 'signature-valid-file-unmatched',
          protocolVersion: 'chm-upe-v2',
          artworkId,
          proofSha256Hex,
          publicKey,
          evidenceHashes,
          warnings,
          detail: matched
            ? 'CHM-UPE v2 Ed25519 signature and Layer 1 hash verified.'
            : 'CHM-UPE v2 signature is valid, but Layer 1 hash did not match the provided local file.',
        };
      } catch (err) {
        return {
          status: 'tampered-or-malformed',
          protocolVersion: 'chm-upe-v2',
          proofSha256Hex,
          evidenceHashes: [],
          warnings,
          detail: err instanceof Error ? err.message : 'Malformed CHM-UPE v2 envelope.',
        };
      }
    }

    let outer: unknown;
    try {
      outer = cborDecode(proofBytes, STRICT_CBOR_OPTIONS);
    } catch {
      return {
        status: 'tampered-or-malformed',
        proofSha256Hex,
        evidenceHashes: [],
        warnings,
        detail: 'Malformed or non-strict CBOR envelope.',
      };
    }

    if (!Array.isArray(outer) || outer.length < 3) {
      return {
        status: 'tampered-or-malformed',
        proofSha256Hex,
        evidenceHashes: [],
        warnings,
        detail: 'Invalid CHM CBOR envelope tuple.',
      };
    }

    const version = outer[0];
    if (version !== 1 && version !== 2 && version !== 3) {
      return {
        status: 'unsupported-protocol-version',
        protocolVersion: String(version),
        proofSha256Hex,
        evidenceHashes: [],
        warnings,
        detail: `Protocol version ${String(version)} is not supported by this read-only adapter.`,
      };
    }

    let payloadBytes: Uint8Array;
    let signature64: Uint8Array;
    let domainPrefix: string;

    if (version === 3) {
      if (outer.length !== 4) {
        return {
          status: 'tampered-or-malformed',
          protocolVersion: 3,
          proofSha256Hex,
          evidenceHashes: [],
          warnings,
          detail: 'Invalid Protocol v3 envelope length.',
        };
      }
      const compFlag = outer[1];
      const rawPayload = outer[2];
      signature64 = outer[3] as Uint8Array;
      if (!(rawPayload instanceof Uint8Array) || !(signature64 instanceof Uint8Array)) {
        return {
          status: 'tampered-or-malformed',
          protocolVersion: 3,
          proofSha256Hex,
          evidenceHashes: [],
          warnings,
          detail: 'Invalid Protocol v3 payload/signature types.',
        };
      }
      if (compFlag === 1) {
        try {
          payloadBytes = inflateSync(rawPayload);
          if (payloadBytes.length > 8192) throw new Error('Inflated payload exceeds 8192 B');
        } catch {
          return {
            status: 'tampered-or-malformed',
            protocolVersion: 3,
            proofSha256Hex,
            evidenceHashes: [],
            warnings,
            detail: 'Failed to inflate compressed Protocol v3 payload.',
          };
        }
      } else if (compFlag === 0) {
        payloadBytes = rawPayload;
      } else {
        return {
          status: 'tampered-or-malformed',
          protocolVersion: 3,
          proofSha256Hex,
          evidenceHashes: [],
          warnings,
          detail: 'Invalid Protocol v3 compression flag.',
        };
      }
      domainPrefix = 'CHM3\0';
    } else {
      payloadBytes = outer[1] as Uint8Array;
      signature64 = outer[2] as Uint8Array;
      domainPrefix = 'CHM1\0';
    }

    if (!(payloadBytes instanceof Uint8Array) || !(signature64 instanceof Uint8Array) || signature64.length !== 64) {
      return {
        status: 'tampered-or-malformed',
        protocolVersion: version,
        proofSha256Hex,
        evidenceHashes: [],
        warnings,
        detail: 'Invalid payload or 64-byte Ed25519 signature.',
      };
    }

    let payloadMap: unknown;
    try {
      payloadMap = cborDecode(payloadBytes, STRICT_CBOR_OPTIONS);
    } catch {
      return {
        status: 'tampered-or-malformed',
        protocolVersion: version,
        proofSha256Hex,
        evidenceHashes: [],
        warnings,
        detail: 'Failed to decode inner CBOR payload map.',
      };
    }

    if (!(payloadMap instanceof Map)) {
      return {
        status: 'tampered-or-malformed',
        protocolVersion: version,
        proofSha256Hex,
        evidenceHashes: [],
        warnings,
        detail: 'Inner payload is not a CBOR map.',
      };
    }

    const artworkIdBytes = payloadMap.get(1);
    const pubKeyBytes = payloadMap.get(2);
    if (!(artworkIdBytes instanceof Uint8Array) || artworkIdBytes.length !== 16) {
      return {
        status: 'tampered-or-malformed',
        protocolVersion: version,
        proofSha256Hex,
        evidenceHashes: [],
        warnings,
        detail: 'Missing or invalid artworkId (key 1).',
      };
    }
    if (!(pubKeyBytes instanceof Uint8Array) || pubKeyBytes.length !== 32) {
      return {
        status: 'tampered-or-malformed',
        protocolVersion: version,
        proofSha256Hex,
        evidenceHashes: [],
        warnings,
        detail: 'Missing or invalid Ed25519 publicKey (key 2).',
      };
    }

    const prefixBytes = new TextEncoder().encode(domainPrefix);
    const signingMsg = new Uint8Array(prefixBytes.length + payloadBytes.length);
    signingMsg.set(prefixBytes, 0);
    signingMsg.set(payloadBytes, prefixBytes.length);

    let sigOk = false;
    try {
      sigOk = ed25519.verify(signature64, signingMsg, pubKeyBytes, { zip215: false });
    } catch {
      sigOk = false;
    }

    const publicKeyHex = bytesToHex(pubKeyBytes);
    const publicKey: ChmPublicKeyRef = {
      publicKeyHex,
      fingerprintShort: computeChmFingerprintFromHex(publicKeyHex),
      fingerprintFullHex: sha256HexSync(pubKeyBytes),
    };
    const artworkId = formatUuid(artworkIdBytes);

    if (!sigOk) {
      return {
        status: 'invalid-signature',
        protocolVersion: version,
        artworkId,
        proofSha256Hex,
        publicKey,
        evidenceHashes: [],
        warnings,
        detail: 'Ed25519 signature verification failed for this CHM proof.',
      };
    }

    // Extract v3 evidenceHashes (key 16) if present
    const evidenceHashes: ChmEvidenceHashEntry[] = [];
    const rawEvidence = payloadMap.get(16);
    if (Array.isArray(rawEvidence)) {
      for (const tuple of rawEvidence) {
        if (Array.isArray(tuple) && tuple[0] instanceof Uint8Array && tuple[0].length === 32 && typeof tuple[1] === 'number') {
          evidenceHashes.push({
            sha256Hex: bytesToHex(tuple[0]),
            byteLength: tuple[1],
            category: typeof tuple[2] === 'number' ? EVIDENCE_CATEGORIES[tuple[2]] : undefined,
            label: typeof tuple[3] === 'string' ? tuple[3] : undefined,
            mimeType: typeof tuple[4] === 'string' ? tuple[4] : undefined,
          });
        }
      }
    }

    if (options?.localFiles && options.localFiles.length > 0 && evidenceHashes.length > 0) {
      const matched = options.localFiles.some((f) =>
        evidenceHashes.some(
          (e) => e.sha256Hex.toLowerCase() === f.sha256Hex.toLowerCase() && e.byteLength === f.byteLength,
        ),
      );
      return {
        status: matched ? 'verified' : 'signature-valid-file-unmatched',
        protocolVersion: version,
        artworkId,
        proofSha256Hex,
        publicKey,
        evidenceHashes,
        warnings,
        detail: matched
          ? `CHM Protocol v${version} signature verified and matches local workspace evidence hash(es).`
          : `CHM Protocol v${version} signature verified, but none of the loaded workspace files matched its evidenceHashes.`,
      };
    }

    return {
      status: 'signature-valid-file-not-provided',
      protocolVersion: version,
      artworkId,
      proofSha256Hex,
      publicKey,
      evidenceHashes,
      warnings,
      detail: `CHM Protocol v${version} Ed25519 signature verified (${publicKey.fingerprintShort}).`,
    };
  },
};
