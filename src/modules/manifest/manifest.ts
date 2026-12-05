import * as ed25519 from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, sha256HexSync } from '../core/hashClient';
import { MPM_RESOURCE_BUDGET } from '../core/resourceBudget';
import { validateAssetDag } from '../graph/dag';
import type { AssetNode, AssetRelationshipEdge } from '../graph/dag';
import { canonicalizeJcs } from './jcs';

// Configure @noble/ed25519 v3 hash function
ed25519.hashes.sha512 = (...m: Uint8Array[]) => {
  const total = m.reduce((s, a) => s + a.length, 0);
  const merged = new Uint8Array(total);
  let off = 0;
  for (const a of m) {
    merged.set(a, off);
    off += a.length;
  }
  return sha512(merged);
};

export const MPM_MANIFEST_FORMAT = 'chm-mpm-manifest' as const;
export const MPM_MANIFEST_SCHEMA_VERSION = '1.0' as const;
export const MPM_MANIFEST_SCHEMA_VERSION_UCAP = '1.1' as const;
export const SUPPORTED_MANIFEST_SCHEMA_VERSIONS = ['1.0', '1.1'] as const;
export type SupportedManifestSchemaVersion = (typeof SUPPORTED_MANIFEST_SCHEMA_VERSIONS)[number];
export const MPM_MANIFEST_DOMAIN_PREFIX = 'CHM-MPM-MANIFEST1\0' as const;

export interface ChmProofRef {
  protocol: string;
  proofSha256: string;
  artworkId?: string;
  targetAssetId?: string;
}

export interface ManifestCreatorInfo {
  publicKeyHex?: string;
  publicKeyFingerprint?: string;
  /** Optional external reference to creator public key (e.g., fingerprint, URL, or DID — self-declared) */
  publicKeyRef?: string;
  declaredDisplayName?: string;
}

export interface ManifestDeclaration {
  creationMethod?: string;
  software?: string[];
  hardware?: string[];
  description?: string;
  license?: string;
  notes?: string;
}

export interface ManifestIntegrityBlock {
  payloadCanonicalization: 'rfc8785-jcs';
  payloadSha256: string;
}

export interface ManifestSignatureBlock {
  algorithm: 'Ed25519';
  domainPrefix: 'CHM-MPM-MANIFEST1\\0';
  publicKeyHex: string;
  signatureBase64Url: string;
}

export interface ChmMpmManifestV1 {
  format: typeof MPM_MANIFEST_FORMAT;
  schemaVersion: SupportedManifestSchemaVersion;
  manifestId: string;
  /** Optional UCAP project identifier grouping related creative assets */
  projectId?: string;
  declaredCreatedAt?: string;
  description?: string;
  license?: string;
  creator?: ManifestCreatorInfo;
  declaration?: ManifestDeclaration;
  assets: AssetNode[];
  relationships: AssetRelationshipEdge[];
  chmProofRefs?: ChmProofRef[];
  integrity?: ManifestIntegrityBlock;
  signature?: ManifestSignatureBlock;
}

/** Alias for Universal Creative Asset Provenance manifest (v1.0 & v1.1 compatible) */
export type UniversalAssetManifest = ChmMpmManifestV1;

export type ManifestVerifyStatus =
  | 'unsigned-valid'
  | 'signed-verified'
  | 'invalid-signature'
  | 'integrity-mismatch'
  | 'invalid-schema'
  | 'unsupported-schema-version';

export interface ManifestVerificationResult {
  status: ManifestVerifyStatus;
  manifest?: ChmMpmManifestV1;
  payloadSha256?: string;
  verifiedPublicKeyHex?: string;
  verifiedFingerprint?: string;
  errors: string[];
  warnings: string[];
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenKeys(val: unknown, depth = 0): boolean {
  if (depth > 20 || val === null || typeof val !== 'object') return false;
  if (Array.isArray(val)) return val.some((item) => hasForbiddenKeys(item, depth + 1));
  for (const key of Object.keys(val as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasForbiddenKeys((val as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(str: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error('Invalid base64url characters');
  }
  const padLen = (4 - (str.length % 4)) % 4;
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  if (base64UrlEncode(out) !== str) {
    throw new Error('Non-canonical base64url encoding');
  }
  return out;
}

export function computeChmFingerprintFromHex(publicKeyHex: string): string {
  const pubBytes = hexToBytes(publicKeyHex);
  const digest = sha256HexSync(pubBytes).toUpperCase();
  return `CHM-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}`;
}

export function stripIntegrityAndSignature(
  manifest: ChmMpmManifestV1,
): Omit<ChmMpmManifestV1, 'integrity' | 'signature'> {
  const clone: Record<string, unknown> = { ...manifest };
  delete clone.integrity;
  delete clone.signature;
  return clone as Omit<ChmMpmManifestV1, 'integrity' | 'signature'>;
}

export function buildManifestSigningBytes(manifest: ChmMpmManifestV1): {
  canonicalJson: string;
  payloadSha256: string;
  signingBytes: Uint8Array;
} {
  const unsigned = stripIntegrityAndSignature(manifest);
  const canonicalJson = canonicalizeJcs(unsigned);
  const encoder = new TextEncoder();
  const payloadBytes = encoder.encode(canonicalJson);
  const payloadSha256 = sha256HexSync(payloadBytes);
  const prefixBytes = encoder.encode(MPM_MANIFEST_DOMAIN_PREFIX);
  const signingBytes = new Uint8Array(prefixBytes.length + payloadBytes.length);
  signingBytes.set(prefixBytes, 0);
  signingBytes.set(payloadBytes, prefixBytes.length);
  return { canonicalJson, payloadSha256, signingBytes };
}

export function finalizeUnsignedManifest(manifest: ChmMpmManifestV1): ChmMpmManifestV1 {
  const { payloadSha256 } = buildManifestSigningBytes(manifest);
  return {
    ...stripIntegrityAndSignature(manifest),
    integrity: {
      payloadCanonicalization: 'rfc8785-jcs',
      payloadSha256,
    },
  };
}

export function createEmptyManifest(
  schemaVersion: SupportedManifestSchemaVersion = MPM_MANIFEST_SCHEMA_VERSION_UCAP,
): ChmMpmManifestV1 {
  const id =
    typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `mpm-${Date.now()}`;
  return {
    format: MPM_MANIFEST_FORMAT,
    schemaVersion,
    manifestId: id,
    projectId: `proj-${id.slice(0, 8)}`,
    declaredCreatedAt: new Date().toISOString(),
    declaration: {
      creationMethod: 'human-authored',
      software: [],
      hardware: [],
      notes: '',
    },
    assets: [],
    relationships: [],
    chmProofRefs: [],
  };
}

/**
 * Parses, validates, and (if signed) cryptographically verifies a .chmproj.json manifest.
 */
export async function parseAndVerifyManifest(rawJson: string): Promise<ManifestVerificationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (new TextEncoder().encode(rawJson).length > MPM_RESOURCE_BUDGET.manifestMaxFileBytes) {
    return {
      status: 'invalid-schema',
      errors: [`Manifest exceeds maximum size (${MPM_RESOURCE_BUDGET.manifestMaxFileBytes} bytes).`],
      warnings,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { status: 'invalid-schema', errors: ['Invalid JSON syntax.'], warnings };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { status: 'invalid-schema', errors: ['Manifest root must be a JSON object.'], warnings };
  }

  if (hasForbiddenKeys(parsed)) {
    return {
      status: 'invalid-schema',
      errors: ['Manifest contains forbidden prototype-pollution keys (__proto__/constructor/prototype).'],
      warnings,
    };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== MPM_MANIFEST_FORMAT) {
    return {
      status: 'invalid-schema',
      errors: [`Expected format "${MPM_MANIFEST_FORMAT}", got "${String(obj.format)}".`],
      warnings,
    };
  }

  if (typeof obj.schemaVersion !== 'string') {
    return { status: 'invalid-schema', errors: ['Missing schemaVersion string.'], warnings };
  }

  if (
    !SUPPORTED_MANIFEST_SCHEMA_VERSIONS.includes(
      obj.schemaVersion as SupportedManifestSchemaVersion,
    )
  ) {
    return {
      status: 'unsupported-schema-version',
      errors: [
        `Unsupported manifest schemaVersion "${obj.schemaVersion}". Supported: ${SUPPORTED_MANIFEST_SCHEMA_VERSIONS.join(', ')}.`,
      ],
      warnings,
    };
  }

  if (typeof obj.manifestId !== 'string' || obj.manifestId.length === 0 || obj.manifestId.length > 128) {
    errors.push('Invalid or missing manifestId.');
  }
  if (!Array.isArray(obj.assets)) {
    errors.push('assets must be an array.');
  } else if (obj.assets.length > MPM_RESOURCE_BUDGET.manifestMaxAssets) {
    errors.push(`assets exceeds safe limit (${MPM_RESOURCE_BUDGET.manifestMaxAssets}).`);
  }
  if (!Array.isArray(obj.relationships)) {
    errors.push('relationships must be an array.');
  } else if (obj.relationships.length > MPM_RESOURCE_BUDGET.manifestMaxRelationships) {
    errors.push(`relationships exceeds safe limit (${MPM_RESOURCE_BUDGET.manifestMaxRelationships}).`);
  }

  if (errors.length > 0) {
    return { status: 'invalid-schema', errors, warnings };
  }

  const manifest = obj as unknown as ChmMpmManifestV1;

  for (const asset of manifest.assets) {
    if (!/^[0-9a-f]{64}$/i.test(asset.sha256)) {
      errors.push(`Asset "${asset.assetId}" has invalid SHA-256 hex.`);
    }
    if (!Number.isSafeInteger(asset.byteLength) || asset.byteLength < 0) {
      errors.push(`Asset "${asset.assetId}" has invalid byteLength.`);
    }
  }

  const dagCheck = validateAssetDag(manifest.assets, manifest.relationships);
  if (!dagCheck.valid) {
    errors.push(...dagCheck.errors);
  }
  if (dagCheck.warnings.length > 0) {
    warnings.push(...dagCheck.warnings);
  }

  if (errors.length > 0) {
    return { status: 'invalid-schema', errors, warnings };
  }

  const { payloadSha256, signingBytes } = buildManifestSigningBytes(manifest);

  if (manifest.integrity && manifest.integrity.payloadSha256.toLowerCase() !== payloadSha256) {
    return {
      status: 'integrity-mismatch',
      manifest,
      payloadSha256,
      errors: ['integrity.payloadSha256 does not match canonicalized manifest payload.'],
      warnings,
    };
  }

  if (!manifest.signature) {
    warnings.push('Manifest is unsigned. File hashes can be verified locally, but authorship is self-declared.');
    return {
      status: 'unsigned-valid',
      manifest,
      payloadSha256,
      errors: [],
      warnings,
    };
  }

  // Verify Ed25519 signature strictly (zip215: false)
  const sig = manifest.signature;
  if (sig.algorithm !== 'Ed25519' || sig.domainPrefix !== 'CHM-MPM-MANIFEST1\\0') {
    return {
      status: 'invalid-signature',
      manifest,
      payloadSha256,
      errors: ['Invalid signature algorithm or domainPrefix.'],
      warnings,
    };
  }

  if (
    manifest.creator?.publicKeyHex &&
    manifest.creator.publicKeyHex.toLowerCase() !== sig.publicKeyHex.toLowerCase()
  ) {
    return {
      status: 'invalid-signature',
      manifest,
      payloadSha256,
      errors: ['Public key mismatch between creator.publicKeyHex and signature.publicKeyHex.'],
      warnings,
    };
  }

  try {
    const pubBytes = hexToBytes(sig.publicKeyHex);
    const sigBytes = base64UrlDecode(sig.signatureBase64Url);
    if (pubBytes.length !== 32 || sigBytes.length !== 64) {
      throw new Error('Invalid Ed25519 key or signature byte length.');
    }
    const ok = ed25519.verify(sigBytes, signingBytes, pubBytes, { zip215: false });
    if (!ok) {
      return {
        status: 'invalid-signature',
        manifest,
        payloadSha256,
        errors: ['Ed25519 signature verification failed (manifest may have been tampered with).'],
        warnings,
      };
    }

    const verifiedFingerprint = computeChmFingerprintFromHex(bytesToHex(pubBytes));
    return {
      status: 'signed-verified',
      manifest,
      payloadSha256,
      verifiedPublicKeyHex: bytesToHex(pubBytes),
      verifiedFingerprint,
      errors: [],
      warnings,
    };
  } catch (err) {
    return {
      status: 'invalid-signature',
      manifest,
      payloadSha256,
      errors: [err instanceof Error ? err.message : 'Signature verification error.'],
      warnings,
    };
  }
}

/**
 * Helper for test vectors / external signers only (MPM app never stores private keys).
 */
export function signManifestWithSeedForTests(
  manifest: ChmMpmManifestV1,
  seed32: Uint8Array,
): ChmMpmManifestV1 {
  const pubBytes = ed25519.getPublicKey(seed32);
  const publicKeyHex = bytesToHex(pubBytes);
  const base: ChmMpmManifestV1 = {
    ...stripIntegrityAndSignature(manifest),
    creator: {
      ...manifest.creator,
      publicKeyHex,
      publicKeyFingerprint: computeChmFingerprintFromHex(publicKeyHex),
    },
  };
  const { payloadSha256, signingBytes } = buildManifestSigningBytes(base);
  const sigBytes = ed25519.sign(signingBytes, seed32);
  return {
    ...base,
    integrity: {
      payloadCanonicalization: 'rfc8785-jcs',
      payloadSha256,
    },
    signature: {
      algorithm: 'Ed25519',
      domainPrefix: 'CHM-MPM-MANIFEST1\\0',
      publicKeyHex,
      signatureBase64Url: base64UrlEncode(sigBytes),
    },
  };
}

/**
 * Signs a manifest using an opaque external signer callback (e.g., CHM Core or hardware/host signer).
 * Private keys are NEVER exposed to or persisted by CHM-MPM.
 */
export async function signManifestWithCallback(
  manifest: ChmMpmManifestV1,
  publicKeyHex: string,
  signBytes: (signingBytes: Uint8Array) => Promise<Uint8Array>,
): Promise<ChmMpmManifestV1> {
  const pubBytes = hexToBytes(publicKeyHex);
  if (pubBytes.length !== 32) {
    throw new Error('Ed25519 publicKeyHex must be 32 bytes (64 hex characters).');
  }
  const normalizedPubHex = bytesToHex(pubBytes);
  const base: ChmMpmManifestV1 = {
    ...stripIntegrityAndSignature(manifest),
    creator: {
      ...manifest.creator,
      publicKeyHex: normalizedPubHex,
      publicKeyFingerprint: computeChmFingerprintFromHex(normalizedPubHex),
    },
  };
  const { payloadSha256, signingBytes } = buildManifestSigningBytes(base);
  const sigBytes = await signBytes(signingBytes);
  if (sigBytes.length !== 64) {
    throw new Error('Ed25519 signature callback must return exactly 64 bytes.');
  }
  const ok = ed25519.verify(sigBytes, signingBytes, pubBytes, { zip215: false });
  if (!ok) {
    throw new Error('External signer produced a signature that failed local Ed25519 verification.');
  }
  return {
    ...base,
    integrity: {
      payloadCanonicalization: 'rfc8785-jcs',
      payloadSha256,
    },
    signature: {
      algorithm: 'Ed25519',
      domainPrefix: 'CHM-MPM-MANIFEST1\\0',
      publicKeyHex: normalizedPubHex,
      signatureBase64Url: base64UrlEncode(sigBytes),
    },
  };
}

export type FileIntegrityState =
  | 'file-hash-match'
  | 'file-hash-mismatch'
  | 'manifest-missing'
  | 'asset-not-in-manifest'
  | 'hashing';

export type SignatureVerificationState =
  | 'signature-valid'
  | 'signature-invalid'
  | 'manifest-unsigned'
  | 'manifest-missing';

export type CreatorKeyState =
  | 'creator-key-pinned-match'
  | 'creator-key-unverified'
  | 'creator-key-missing';

export interface LocalAssetVerificationReport {
  fileIntegrity: FileIntegrityState;
  signatureState: SignatureVerificationState;
  creatorKeyState: CreatorKeyState;
  manifestStatus: ManifestVerifyStatus | 'manifest-missing';
  matchedAsset?: AssetNode;
  expectedSha256?: string;
  actualSha256?: string;
  verifiedPublicKeyHex?: string;
  verifiedFingerprint?: string;
  notes: string[];
}

/**
 * Independently evaluates file integrity, manifest integrity, Ed25519 signature validity,
 * and creator key association for a local file against an optional verified manifest.
 *
 * Epistemic invariant:
 * - A file hash match NEVER implies a valid signature or verified creator identity.
 * - A valid Ed25519 signature proves only that the corresponding key signed the manifest payload,
 *   NOT that the asset was handmade or that self-declared history is truthful.
 */
export function verifyLocalAssetAgainstManifest(
  localFile: {
    filename: string;
    sha256Hex?: string;
    byteLength: number;
  },
  manifestResult: ManifestVerificationResult | null,
  options?: {
    pinnedCreatorPublicKeyHex?: string;
  },
): LocalAssetVerificationReport {
  const notes: string[] = [];

  if (!manifestResult || !manifestResult.manifest) {
    return {
      fileIntegrity: localFile.sha256Hex ? 'manifest-missing' : 'hashing',
      signatureState: 'manifest-missing',
      creatorKeyState: 'creator-key-missing',
      manifestStatus: manifestResult ? manifestResult.status : 'manifest-missing',
      actualSha256: localFile.sha256Hex,
      notes: [
        'No verified manifest loaded. Local SHA-256 can still be computed and compared manually.',
      ],
    };
  }

  const manifest = manifestResult.manifest;
  const signatureState: SignatureVerificationState =
    manifestResult.status === 'signed-verified'
      ? 'signature-valid'
      : manifestResult.status === 'unsigned-valid'
        ? 'manifest-unsigned'
        : 'signature-invalid';

  let creatorKeyState: CreatorKeyState = 'creator-key-missing';
  if (signatureState === 'signature-valid' && manifestResult.verifiedPublicKeyHex) {
    const pinned = options?.pinnedCreatorPublicKeyHex?.trim().toLowerCase();
    if (pinned && pinned === manifestResult.verifiedPublicKeyHex.toLowerCase()) {
      creatorKeyState = 'creator-key-pinned-match';
      notes.push('Signing key matches the locally pinned creator public key.');
    } else {
      creatorKeyState = 'creator-key-unverified';
      notes.push(
        'Ed25519 signature is mathematically valid for its embedded public key, but real-world creator identity is not independently verified.',
      );
    }
  } else if (manifest.creator?.publicKeyHex) {
    creatorKeyState = 'creator-key-unverified';
  }

  if (!localFile.sha256Hex) {
    return {
      fileIntegrity: 'hashing',
      signatureState,
      creatorKeyState,
      manifestStatus: manifestResult.status,
      verifiedPublicKeyHex: manifestResult.verifiedPublicKeyHex,
      verifiedFingerprint: manifestResult.verifiedFingerprint,
      notes,
    };
  }

  const normHash = localFile.sha256Hex.trim().toLowerCase();
  const exactMatch = manifest.assets.find(
    (a) => a.sha256.toLowerCase() === normHash && a.byteLength === localFile.byteLength,
  );
  if (exactMatch) {
    if (signatureState !== 'signature-valid') {
      notes.push(
        'File bytes match the manifest hash, but the manifest does not have a valid Ed25519 signature.',
      );
    }
    return {
      fileIntegrity: 'file-hash-match',
      signatureState,
      creatorKeyState,
      manifestStatus: manifestResult.status,
      matchedAsset: exactMatch,
      expectedSha256: exactMatch.sha256,
      actualSha256: normHash,
      verifiedPublicKeyHex: manifestResult.verifiedPublicKeyHex,
      verifiedFingerprint: manifestResult.verifiedFingerprint,
      notes,
    };
  }

  // Check if filename matches a declared asset whose hash/size differs -> explicit mismatch
  const byName = manifest.assets.find(
    (a) => a.filename.toLowerCase() === localFile.filename.toLowerCase(),
  );
  if (byName) {
    notes.push(
      `Filename "${localFile.filename}" matches manifest asset "${byName.assetId}", but the SHA-256 digest or byte size differs (file modified or wrong version).`,
    );
    return {
      fileIntegrity: 'file-hash-mismatch',
      signatureState,
      creatorKeyState,
      manifestStatus: manifestResult.status,
      matchedAsset: byName,
      expectedSha256: byName.sha256,
      actualSha256: normHash,
      verifiedPublicKeyHex: manifestResult.verifiedPublicKeyHex,
      verifiedFingerprint: manifestResult.verifiedFingerprint,
      notes,
    };
  }

  notes.push('This local file is not listed in the loaded manifest.');
  return {
    fileIntegrity: 'asset-not-in-manifest',
    signatureState,
    creatorKeyState,
    manifestStatus: manifestResult.status,
    actualSha256: normHash,
    verifiedPublicKeyHex: manifestResult.verifiedPublicKeyHex,
    verifiedFingerprint: manifestResult.verifiedFingerprint,
    notes,
  };
}
