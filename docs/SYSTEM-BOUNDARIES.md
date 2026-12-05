# System Boundaries & Ownership Matrix

**Status:** Design Specification (Phase 0)  
**ADRs Referenced:** [ADR-001](./adr/ADR-001-repository-separation.md), [ADR-006](./adr/ADR-006-core-integration.md)

---

## 1. Strict Repository Separation

The Certified Handmade ecosystem is divided into two strictly separated repositories with non-overlapping authority:

1. **Core Repository (`cert0handmade/hand-drawing-art-DRM-Toolkit`)** — Authoritative Cryptographic Foundation.
2. **Extension Repository (`cert0handmade/CHM-Multiple-Purpose-Module`)** — Optional Creative Media Viewing & Asset Provenance Relationship Layer.

Neither repository merges into the other. Core MUST NOT depend on CHM-MPM at runtime unless an operator explicitly enables an optional, lazy-loaded integration adapter in a future approved release.

---

## 2. Responsibility Ownership Matrix

| Domain / Function | Owner | Rationale |
| --- | --- | --- |
| **Ed25519 Key Generation & Private Key Custody** (`keyStore.ts`, Web Crypto non-extractable keys, `.chkey.json` backup) | **CHM Core (Exclusive)** | Minimizes the private-key attack surface; untrusted media parsers (Three.js, video, EXIF) must never run in a privileged key-custody context. |
| **CHM Protocol v1 / v2 / v3 CBOR & QR Issuance/Verification** | **CHM Core (Exclusive)** | Single source of truth for canonical CBOR, `CHM1\0`/`CHM3\0` signing, QR burning, and test vectors. |
| **`.chmevidence` v1 Generation & Verification** | **CHM Core (Exclusive)** | Bound to primary CHM proofs (`CHM-EVIDENCE1\0`). |
| **Key Revocation/Rotation Notices (`CHM-NOTICE1\0`) & Challenges (`CHM-CHALLENGE1\0`)** | **CHM Core (Exclusive)** | Identity lifecycle belongs solely to Core. |
| **Proof Vault (`CHM-VAULT-v1`), Device Pairing (`CHM-Exchange`), Nostr/Drive/IPFS/ATProto Sync** | **CHM Core (Exclusive)** | Core owns cross-device proof custody and decentralized sync. |
| **Independent Offline CLI Verifiers (`tools/chm-verify.mjs`, Go CLI)** | **CHM Core (Exclusive)** | Zero-dependency verification of Core proofs. (MPM may later ship its own standalone manifest verifier CLI.) |
| **Photo Viewer (Zoom/Pan, EXIF/ICC display, SVG sandbox)** | **CHM-MPM (Exclusive)** | Media viewing UX and format parsers belong outside Core. |
| **Animated Image Viewer (GIF/APNG/Anim WebP)** | **CHM-MPM (Exclusive)** | Frame-stepping and animation inspection are viewer concerns. |
| **Video Viewer (MP4/WebM `HTMLMediaElement`)** | **CHM-MPM (Exclusive)** | Requires `media-src 'self' blob:` CSP and media-specific controls. |
| **3D Model Viewer (GLB/glTF via Three.js)** | **CHM-MPM (Exclusive)** | Isolates heavy WebGL dependencies (~150+ KiB gzipped) and GPU attack surface from Core. |
| **Creative Asset Relationship DAG (`assets[]`, `relationships[]`)** | **CHM-MPM (Exclusive)** | Generalized multi-file relationship modeling beyond 2D hand-drawn artwork. |
| **CHM-MPM Provenance Manifest (`chm-mpm-manifest` v1.0)** | **CHM-MPM (Exclusive)** | Portable JSON schema for asset graphs; optionally references Core proofs by hash/ID. |
| **Streaming SHA-256 Worker for Large Media** | **CHM-MPM (Owned, Pattern-Aligned with Core)** | MPM requires streaming hashing for multi-GB videos/3D assets in a dedicated worker without importing Core internals. |
| **CHM Integration Adapter (`chm-adapter`)** | **CHM-MPM (Owned) ↔ CHM Core (Public Contract)** | Translates between MPM manifest references and Core's public verification/signing interfaces. |

---

## 3. Data Format Ownership

| File Extension / Format | Owner | Mutation Policy |
| --- | --- | --- |
| `.chproof.json`, `#proof=`, `#45:`, signed PNGs | **CHM Core** | Read-only in MPM. Never modified by MPM. |
| `.chmevidence`, `chm-evidence:` | **CHM Core** | Read-only in MPM. Never modified by MPM. |
| `.chnotice.json`, `.chkey.json`, `.chmvault.json` | **CHM Core** | Never parsed or accessed by MPM (except optional read-only `.chnotice.json` pass-through to Core verifier). |
| `.chmproj.json` (CHM-MPM Provenance Manifest v1.0) | **CHM-MPM** | Owned and versioned by MPM. Can be hashed as an opaque evidence file in Core `.chmevidence`. |
| Original User Creative Files (`.dng`, `.blend`, `.psd`, `.glb`, `.mp4`, `.png`, etc.) | **User** | **Strictly immutable.** Neither Core nor MPM ever modifies original source files in place. |

---

## 4. Storage Isolation Boundaries

To prevent IndexedDB version conflicts or accidental data corruption:

- **CHM Core IndexedDB Databases (DO NOT TOUCH from MPM):**
  - `certified-handmade-store` (v7)
  - `certified-handmade-gallerydeck` (v1)
  - `certified-handmade-encrypted-vaults` (v1)
  - `chm-helia-proofs-v1`
- **CHM-MPM IndexedDB Database (Dedicated Namespace):**
  - `chm-mpm-workspace-v1` (stores only opt-in workspace metadata, manifest drafts, and cached lightweight thumbnails; never stores Core private keys).
- **LocalStorage Prefix Isolation:**
  - CHM Core uses `chm_*` keys.
  - CHM-MPM MUST use `chm_mpm_*` keys exclusively.

---

## 5. Forbidden Cross-Boundary Actions

1. CHM-MPM MUST NEVER import internal files from `hand-drawing-art-DRM-Toolkit/src/core/storage/keyStore.ts` or access `authorKeys` in IndexedDB.
2. CHM-MPM MUST NEVER copy-paste or fork Core's Ed25519 signing or Protocol v1/v2/v3 CBOR encoders.
3. CHM-MPM MUST NEVER invent a competing user identity system (no separate "MPM keypair" or "MPM account").
4. CHM Core MUST NEVER add Three.js, EXIF parsers, or video libraries to its default bundle.
