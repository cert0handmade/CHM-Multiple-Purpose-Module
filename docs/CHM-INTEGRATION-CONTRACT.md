# CHM Core Integration Contract

**Status:** Design Specification (Phase 0)  
**ADRs Referenced:** [ADR-004](./adr/ADR-004-manifest-format.md), [ADR-006](./adr/ADR-006-core-integration.md), [ADR-010](./adr/ADR-010-versioning.md)

---

## 1. Purpose

This document defines the exact contract between **Certified Handmade Core** (`hand-drawing-art-DRM-Toolkit`) and **CHM Multiple Purpose Module** (`CHM-Multiple-Purpose-Module`).

The contract guarantees that:
- CHM-MPM works **100% independently** when no CHM Core host is present.
- CHM Core remains **100% unaffected** unless it explicitly opts into lazy-loading CHM-MPM.
- Private signing keys **never cross the boundary** into CHM-MPM.

---

## 2. Adapter Architecture

```mermaid
sequenceDiagram
    participant Core as CHM Core Host (Optional)
    participant Adapter as ChmIntegrationAdapter
    participant MPM as CHM-MPM Workspace
    participant Viewer as Media Viewer

    Note over MPM: Standalone Mode: adapter = null (full viewing & unsigned DAG)
    Note over Core,Adapter: Integrated Mode: Core injects ChmIntegrationAdapter

    MPM->>Adapter: verifyChmProof(proofInput, optionalArtworkBlob)
    Adapter->>Core: Delegate to Core public verifier (v1/v2/v3/.chmevidence)
    Core-->>Adapter: ChmProofVerificationSummary
    Adapter-->>MPM: Normalized VerificationResult (verified facts only)

    opt User explicitly requests signing an MPM Manifest
        MPM->>MPM: Canonicalize payload (JCS) + prepend "CHM-MPM-MANIFEST1\0"
        MPM->>Adapter: requestManifestSignature(signingBytes, expectedPubKeyHex)
        Adapter->>Core: Prompt user confirmation & sign with Web Crypto CryptoKey
        Core-->>Adapter: { signature64, publicKey32 } (NEVER private key)
        Adapter-->>MPM: Attach signature block to .chmproj.json
    end
```

---

## 3. TypeScript Interface Contract

```ts
export interface ChmPublicKeyRef {
  /** 64-char lowercase hex of 32-byte Ed25519 public key */
  publicKeyHex: string;
  /** Human-readable CHM-XXXX-XXXX-XXXX-XXXX fingerprint */
  fingerprintShort: string;
  /** Full SHA-256(publicKey32) hex */
  fingerprintFullHex: string;
}

export interface ChmProofRef {
  /** 'chm-cbor-v1' | 'chm-cbor-v2' | 'chm-cbor-v3' | 'chm-evidence-v1' | 'chm-proof-json-v2' */
  protocol: string;
  /** SHA-256 hex of raw proofBytes (matches Core VaultProofRecord.id & .chmevidence proofSha256) */
  proofSha256Hex: string;
  /** Optional UUIDv4 artworkId from Core manifest */
  artworkId?: string;
  /** Optional Ed25519 public key reference */
  publicKey?: ChmPublicKeyRef;
}

export type ChmVerificationStatus =
  | 'verified'
  | 'signature-valid-file-unmatched'
  | 'signature-valid-file-not-provided'
  | 'invalid-signature'
  | 'tampered-or-malformed'
  | 'unsupported-protocol-version'
  | 'verifier-unavailable';

export interface ChmVerificationResult {
  status: ChmVerificationStatus;
  protocolVersion?: number | string;
  artworkId?: string;
  proofSha256Hex?: string;
  publicKey?: ChmPublicKeyRef;
  /** Verified evidence file hashes extracted from v3 evidenceHashes or .chmevidence */
  evidenceHashes?: Array<{
    sha256Hex: string;
    byteLength: number;
    category?: string;
    label?: string;
    mimeType?: string;
  }>;
  /** Cryptographic warnings (e.g., key revoked via .chnotice.json) */
  warnings: string[];
  /** Human-readable diagnostic message */
  detail: string;
}

export interface ChmIntegrationAdapter {
  /** Adapter contract version (SemVer) */
  readonly contractVersion: '1.0.0';
  /** Supported Core protocol versions */
  readonly supportedProtocols: readonly string[];

  /** Read-only verification of a .chproof.json, #proof= token, or raw CBOR proof */
  verifyProof(
    proofInput: string | Uint8Array,
    options?: {
      evidenceInput?: string | Uint8Array;
      localFiles?: Array<{ name: string; sha256Hex: string; byteLength: number }>;
    }
  ): Promise<ChmVerificationResult>;

  /** Read-only Ed25519 signature verification (strict canonical R/S, zip215: false) */
  verifyEd25519(
    publicKey32: Uint8Array,
    message: Uint8Array,
    signature64: Uint8Array
  ): Promise<boolean>;

  /** Compute CHM-XXXX-XXXX-XXXX-XXXX fingerprint */
  computeFingerprint(publicKey32: Uint8Array): Promise<ChmPublicKeyRef>;

  /**
   * Optional signing port. Present ONLY when running inside an authenticated CHM Core host
   * that prompts the user before signing. MPM NEVER receives private key material.
   */
  requestSignature?: (request: {
    domainPrefix: 'CHM-MPM-MANIFEST1\0';
    canonicalPayloadBytes: Uint8Array;
    manifestId: string;
    summaryForUser: string;
  }) => Promise<{
    publicKey32: Uint8Array;
    signature64: Uint8Array;
  } | null>;
}
```

---

## 4. Discovery, Evidence Reuse & Interoperability Flows

### 4.1 Discovering Existing CHM Proofs
CHM-MPM never scrapes Core's IndexedDB. Proof discovery happens strictly through explicit user action or host injection:
1. User drops a `.chproof.json`, `.chmevidence`, or signed PNG alongside their creative assets in CHM-MPM.
2. User imports a `.chmproj.json` manifest that contains `chmProofRefs[]`.
3. In integrated mode, CHM Core passes a selected `VaultProofRecord` (public proof bytes + metadata, never private keys) to CHM-MPM via `ChmIntegrationAdapter`.

### 4.2 Reusing Existing Evidence Hashes Without Protocol Changes
- When a user verifies a Core v3 proof (`evidenceHashes`, up to 8 entries) or `.chmevidence` (`evidenceRecords`, up to 24 entries), `ChmVerificationResult.evidenceHashes` returns the signed `(sha256Hex, byteLength, category, label, mimeType)` tuples.
- CHM-MPM matches these tuples against local assets loaded in the workspace by `(sha256Hex, byteLength)` and marks matching nodes as **"Hash Covered by Verified CHM Proof"**.
- Conversely, a user can export a `.chmproj.json` manifest from CHM-MPM and attach it as an evidence file in Core's existing `.chmevidence` flow (`category: 'other'`, `mimeType: 'application/json'`). Existing Core verifiers validate its SHA-256 without any protocol change.

### 4.3 Handling Unsupported Protocol Versions
- If CHM-MPM encounters a Core proof version newer than `supportedProtocols` (e.g., hypothetical Protocol v4), the adapter MUST return `status: 'unsupported-protocol-version'` rather than throwing an unhandled exception or falsely reporting `'invalid-signature'`.
- All local media viewers and unsigned asset relationship views MUST remain fully usable even when a proof version is unsupported or no adapter is attached (`status: 'verifier-unavailable'`).

---

## 5. Minimal Future Core Enhancement Proposal (Separate Review Required)

During the Phase 0 audit of `hand-drawing-art-DRM-Toolkit` v1.6.0, two small structural gaps were identified for future Phase 6 integration. **No Core changes are made in Phase 0; these are documented strictly as separate proposals:**

1. **Pure Verification Export Surface:** `drm-toolkit/package.json` is currently `"private": true` with no library `exports`, and `src/core/manifest/evidenceExtension.ts:4` has a top-level import of `../storage/keyStore` (which pulls in IndexedDB). Extracting or exposing a tiny pure-TS verification facade (zero DOM/IndexedDB) would allow `chm-adapter` to reuse Core's exact verifiers without duplication.
2. **CSP `media-src` Policy (Only if Video Viewer is Embedded Inside Core Origin):** Core's `public/_headers` currently omits `media-src`, causing `default-src 'self'` to block `<video src="blob:...">`. If Core embeds CHM-MPM's Video Viewer on the same origin, Core would need `media-src 'self' blob:`. If CHM-MPM is deployed on a separate origin (e.g., `mpm.certified-handmade.com`), **zero Core CSP changes are required**.

---

## 6. Compatibility Testing Contract

- **Golden Test Vectors:** CHM-MPM's `chm-adapter` test suite MUST import frozen copies of Core's `tests/vectors/protocol-vectors.json` (v1, v2, v3, `.chmevidence`, key notices) and assert identical verification outcomes.
- **Contract-Only Integration Tests:** Core ↔ MPM integration tests MUST exercise only `ChmIntegrationAdapter` public methods — never Core internal modules or IndexedDB internals.
- **Zero-Core-Mutation Gate:** CI verifies that standalone MPM builds and passes all unit/viewer/manifest tests with zero dependency on `hand-drawing-art-DRM-Toolkit`.
