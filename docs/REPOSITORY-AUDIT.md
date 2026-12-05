# Repository & Ecosystem Audit Report

**Audit Date:** 2026-12-05  
**Core Repository Audited:** `cert0handmade/hand-drawing-art-DRM-Toolkit` (`main` @ `c88929be55f7e5b61a58293a3e297030a38679f5`, v1.6.0)  
**Target Repository Audited:** `cert0handmade/CHM-Multiple-Purpose-Module` (`main` @ `99b8fe2601c4842c81e1ae7eecd294866be059c9`)  
**Production Website Inspected:** `https://www.certified-handmade.com/` (HTTP 200 via Cloudflare Pages)  
**Audit Mode:** Strictly read-only inspection of source code, documentation, build configs, and live HTTP headers.

---

## 1. Executive Summary

Certified Handmade (`hand-drawing-art-DRM-Toolkit` v1.6.0) is a mature, security-hardened, local-first React 19 / TypeScript / Vite 8 PWA implementing Ed25519 artwork provenance, deterministic RFC 8949 CBOR protocols (`v1`, `v2`, `v3`), `.chmevidence` extensions, JSON Native Project Proof v2 (`proofV2.ts`), multi-tier local/cloud storage, and independent Node/Go offline CLI verifiers.

**Key Audit Findings Driving CHM-MPM Architecture:**

1. **Existing Protocol v3 and `.chmevidence` CANNOT natively express multi-file creative DAGs.** Both enforce strict closed CBOR key allowlists, canonical re-encoding checks, flat evidence lists (`<= 8` in v3, `<= 24` in `.chmevidence`), a fixed 6-value `EvidenceCategory` enum, and mandatory binding to a single 2D RGBA8 primary raster proof.
2. **Core already has a streaming SHA-256 implementation (`sha256Streamed`)** in `src/core/crypto/sha256.ts` using `@noble/hashes/sha2.js` over 2 MiB `Blob.slice()` chunks — validating that incremental large-file hashing works cleanly in browsers without loading files into RAM.
3. **Core's production CSP (`public/_headers`) omits `media-src`.** Because `media-src` falls back to `default-src 'self'`, `<video src="blob:...">` is **blocked** on `certified-handmade.com` today. Standalone CHM-MPM deployments must declare `media-src 'self' blob:`, and any future embedded video integration inside Core will require an explicit CSP review.
4. **Core has NO WebGL / 3D rendering library.** `src/components/tutorial/InteractiveTutorialStage3D.tsx` uses pure CSS 3D transforms (`rotateX`/`rotateY`). Introducing Three.js into Core would bloat its bundle and attack surface — strongly validating repository separation.
5. **Core already establishes an external companion-package precedent:** `@yomiplush/chm-exchange` is consumed via a dedicated adapter layer (`src/core/exchange/hostAdapter.ts`, `src/core/exchange/proofAdapter.ts`), demonstrating how CHM-MPM can integrate optionally without coupling.
6. **Core `package.json` is `"private": true` with no library `exports`.** CHM-MPM cannot directly `import` Core modules from npm today without either a future thin shared-verification package or clean interface contracts.

---

## 2. Core Repository (`hand-drawing-art-DRM-Toolkit`) — Confirmed Implementation

### 2.1 Cryptographic APIs & Domain Separation

Confirmed in `src/core/crypto/` and `src/core/manifest/`:

- **Ed25519 (`src/core/crypto/ed25519.ts`):**
  - Dual backend: Web Crypto API (`crypto.subtle` non-extractable PKCS#8 `CryptoKey`) + `@noble/ed25519` v3 (`@noble/hashes/sha2.js` SHA-512).
  - Strict public-key validation (`isValidStrictEd25519PublicKey`: rejects all-zero, small-order, and torsion points via `ed25519.Point.fromBytes()`).
  - Strict verification (`verifyEd25519Signature`: `{ zip215: false }` canonical R/S check + defense-in-depth Web Crypto cross-check).
  - Public key fingerprint (`computePublicKeyFingerprint`): `SHA-256(publicKey32)` hex + `CHM-XXXX-XXXX-XXXX-XXXX`.
- **SHA-256 & Encodings (`src/core/crypto/sha256.ts`):**
  - `sha256(Uint8Array)` (Web Crypto + `@noble/hashes` fallback), `sha256Sync(Uint8Array)`.
  - `sha256Streamed(Blob | Uint8Array, options?)`: incremental `nobleSha256.create()`, default chunk `2 MiB` (`DEFAULT_STREAM_CHUNK_BYTES`), default cap `512 MiB` (`MAX_EVIDENCE_FILE_BYTES`, overridable), `AbortSignal`, progress callback, and event-loop yield (`setTimeout(resolve, 0)`).
  - Strict canonical unpadded `base64UrlEncode`/`base64UrlDecode` and `constantTimeEqual`.
- **Deterministic CBOR (`cborg` v7):**
  - Strict RFC 8949 encoding and decoding (`allowIndefinite: false`, `rejectDuplicateMapKeys: true`, `rejectInvalidUtf8: true`, `useMaps: true`, `strict: true`) plus **byte-for-byte canonical re-encode equality check** on every decode.
- **Confirmed Domain Separation Prefixes:**
  - `CHM1\0` (Protocol v1 & v2 CBOR proofs)
  - `CHM3\0` (Protocol v3 compact CBOR proofs, always signed over uncompressed payload)
  - `CHM-EVIDENCE1\0` (`.chmevidence` v1 CBOR envelope)
  - `CHM-NOTICE1\0` (Key revocation/rotation notice)
  - `CHM-CHALLENGE1\0` (Key possession challenge)
  - `CHM-PROOF-V2\0` (JSON Native Project Proof v2 in `proofV2.ts`)
  - `CHM-SYNC-v1:{BIND,NOSTR-POP,OP}\0` (Auth-only Nostr device sync)

### 2.2 Proof & Evidence Formats

| Format | Source File | Structure & Hard Limits | Standalone? |
| --- | --- | --- | --- |
| **CBOR Proof v1 / v2** | `src/core/manifest/cborCodec.ts`, `types.ts` | `[1\|2, payloadBytes, sig64]`, `<= 2048 B`, keys `1..8` (v1) / `1..9` (v2 adds `qrMask`), commits to 2D RGBA8 `region` + `sha256`. | Yes (bound to primary PNG) |
| **CBOR Proof v3 Compact** | `src/core/manifest/cborCodec.ts`, `deflateRaw.ts`, `compactDictionary.ts` | `[3, compressionFlag, payloadOrDeflated, sig64]`, `<= 2048 B` wire / `<= 8192 B` inflated, keys `1..19`. Key `16` (`evidenceHashes`): flat list `<= 8` tuples `[sha256, byteLength, categoryCode?, label?, mimeType?]`. | Yes (bound to primary PNG) |
| **`.chmevidence` v1** | `src/core/manifest/evidenceExtension.ts`, `src/core/verify/evidenceVerifier.ts` | `[1, payloadBytes, sig64]`, `<= 32,768 B`, keys `1..11`. Key `11` (`evidenceRecords`): flat list `<= 24` maps `{1: sha256, 2: byteLength, 3?: label, 4?: category(1..6), 5?: mimeType}`. | **No** — requires primary proof (`proofSha256`, `artworkId`, `artworkSha256`) |
| **JSON Proof v2** | `src/core/manifest/proofV2.ts`, `src/core/exchange/proofAdapter.ts` | Canonical JSON `schema_version: "2"` binding single `source_project_sha256` → single `merged_image_sha256`; requires 2D `NativeProjectFormat` & `layer_count >= 1`. | Yes (2D native projects only) |

### 2.3 Can Existing Evidence Hashes Represent Multi-File Asset Relationships Without Changing the Protocol?

**Confirmed Answer: No (not natively).**

1. **Closed allowlists:** `cborCodec.ts:605-615` and `evidenceExtension.ts:564,752` throw on any unknown map key.
2. **Flat structure:** Neither `evidenceHashes` (max 8) nor `evidenceRecords` (max 24) has `assetId`, `parentId`, `edgeType`, or arbitrary metadata fields. `EvidenceCategory` is strictly `1..6` (`sketch`, `wip`, `intermediate`, `timelapse`, `project-file`, `other`).
3. **Mandatory 2D raster root:** v1/v2/v3 require a single 2D RGBA8 pixel hash (`CAR-v1`), and `.chmevidence` fails verification with `missing-primary-proof` without a primary proof. Pure 3D (`.blend` → `.glb`) or video (`.prproj` → `.mp4`) workflows with no signed PNG cannot use `.chmevidence` as a standalone root.
4. **Zero-protocol-change interoperability bridge (confirmed viable):** A separate CHM-MPM manifest file (e.g., `provenance.chmproj.json`) *can* be hashed (`SHA-256`) and included as one opaque entry (`category: 'other'`, `mimeType: 'application/json'`) inside an existing CHM v3 `evidenceHashes` or `.chmevidence` `evidenceRecords` list whenever a primary signed PNG exists. Existing verifiers will verify its file hash without breaking, while CHM-MPM parses the full relationship graph.

### 2.4 Image Decoding, Project Parsers & Resource Limits

Confirmed in `src/core/scanner/resourceBudget.ts`, `src/core/image/pngCodec.ts`, `src/core/scanner/zipImport.ts`, and `src/core/parsers/`:

- **Image Limits (`RESOURCE_BUDGET`):**
  - `imageMaxFileBytes`: `50 MiB`
  - `MAX_IMAGE_DIMENSION`: `8192 px` (input); `MAX_OUTPUT_DIMENSION`: `10240 px` (output)
  - `imageMaxPixels`: `32 MP` (`33,554,432 px`); `imageMaxRasterBytes`: `128 MiB` RGBA8
  - `pngMaxChunks`: `4096`; `pngMaxTextBytes`: `1 MiB`
  - `jpegMaxDecodeMemoryMb`: `128 MB`; `workerPerItemDeadlineMs`: `90,000 ms`
- **Decompression Bomb Guards:** PNG pre-flight header + chunk walk + streaming `fflate` `Unzlib` bound before `fast-png` decode; JPEG SOF and WebP `VP8X/VP8/VP8L` pre-flight dimension sniffing; ZIP Central Directory + streaming `fflate` `Inflate` (`archiveMaxDeflateRatio: 1032:1`, `archiveMaxNestedDepth: 0`).
- **Format Gaps for CHM-MPM:**
  - **GIF / APNG / Animated WebP:** No animation playback or frame inspection; GIF is rejected in project parsers and ZIP scanner.
  - **SVG:** No explicit magic-byte sniffing or sanitization policy in `pngCodec.ts` (relies on `previewDataUrl.ts` allowlist and browser CSP).
  - **Video (MP4/WebM) & 3D (GLB/glTF):** Completely absent from Core.
  - **Native Project Parsers (`src/core/parsers/`):** Real binary parsing for `.psd`/`.psb` and `.af*`; ZIP/structural/heuristic inspection for `.clip`, `.procreate`, `.kra`, `.ora`, `.sai`, `.sai2`, `.mdp`, `.xcf`. No `.dng`/RAW, `.blend`, or video project parsers.

### 2.5 Storage, PWA, CSP & Deployment

- **IndexedDB Databases in Core:**
  - `certified-handmade-store` (v7, 19 object stores — keys, vault, sync, profiles)
  - `certified-handmade-gallerydeck` (v1, `catalog` + `blobs`)
  - `certified-handmade-encrypted-vaults` (v1, `.gdvault` blobs)
  - `chm-helia-proofs-v1` (Helia IPFS blockstore)
- **Pluggable Storage:** `StorageProvider` (`IndexedDb`, `PortableFile`, `GoogleDrive` `drive.appdata`) and `GalleryDeck` adapters (`IndexedDb`, `FileSystemAccess`, `GoogleDrive`).
- **PWA (`vite-plugin-pwa` `injectManifest`, `src/sw.ts`):** Precache with low-bandwidth trim (`saveData`/`2g`), `CacheFirst` for `/assets/*`, Web Share Target `POST /share-target`.
- **CSP (`public/_headers` & live `certified-handmade.com`):**
  ```http
  default-src 'self';
  script-src 'self' https://accounts.google.com/gsi/client;
  style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style;
  frame-src https://accounts.google.com/gsi/;
  img-src 'self' blob: data:;
  font-src 'self';
  connect-src 'self' blob: wss: https:;
  worker-src 'self';
  manifest-src 'self';
  object-src 'none';
  base-uri 'self';
  form-action 'self';
  frame-ancestors 'none'
  ```
  **Critical Compatibility Finding:** `media-src` is omitted and inherits `default-src 'self'`, which blocks `blob:` URLs in `<video>`/`<audio>` on `certified-handmade.com`. Also, `COEP` is not set (`SharedArrayBuffer` unavailable).

### 2.6 UI, Routing, Dependencies & Testing

- **UI Architecture:** React 19, Tailwind CSS v4, Gentle Azure Light/Dark design tokens (`--ga-bg`, `--ga-surface`, `--ga-accent`, etc. in `src/index.css`), Simple Mode default + Advanced Mode cockpit (`Layout.tsx`), Lite Mode low-bandwidth toggle, 13 locales (`src/i18n/`).
- **Routing (`src/App.tsx`):** `BrowserRouter` with lazy-loaded routes (`/`, `/create`, `/verify`, `/p`, `/v`, `/n/:nostrId`, `/scanner`, `/keys`, `/devices`, `/vault`, `/storage`, `/exchange`, `/gallerydeck`, `/docs`, `/spec`, `/offline`, `/tutorial`, `/privacypolicy`).
- **Dependencies (`package.json`):** 19 runtime dependencies (all MIT/Apache-2.0/ISC), Vite 8 + Rolldown, manual chunks (`vendor`, `crypto`, `imaging`), lazy-loaded `helia`/`fflate`/`fzstd`.
- **Testing:** Vitest 5 (`jsdom`, ~65 unit + 4 integration + watermark bench), Playwright (`desktop-chromium` + `mobile-chromium` Pixel 7, 17 E2E specs including `@axe-core/playwright` a11y), independent Node/Go CLI vector tests (`tests/vectors/protocol-vectors.json`).

---

## 3. Target Repository (`CHM-Multiple-Purpose-Module`) — Confirmed State

- **Remote:** `https://github.com/cert0handmade/CHM-Multiple-Purpose-Module`
- **Default Branch:** `main` (commit `99b8fe2`, "Initial commit")
- **Existing Files:**
  - `LICENSE` (MIT License, `Copyright (c) 2026 Certified Handmade`, 21 lines) — **retained untouched, no duplicate created.**
  - `README.md` (placeholder: `# CHM-Multiple-Purpose-Module\nDLC`, 2 lines) — **updated with documentation index and architectural overview.**
- **Existing Code/Config:** None. Ideal clean slate for a documentation-first Phase 0 foundation.

---

## 4. Production Website (`https://www.certified-handmade.com/`) Inspection

- **Access Status:** Reachable (HTTP 200 via Cloudflare Pages, confirmed `2026-12-05`).
- **Confirmed Observations:**
  - Serves the `hand-drawing-art-DRM-Toolkit` v1.6.0 SPA with exact headers matching `public/_headers`.
  - Title: `Certified Handmade — Cryptographic Artwork Provenance & QR Certificates | 手描き証明・手描きDRM`.
  - Clean Simple Mode landing experience; Advanced Mode exposes a horizontal cockpit bar (`Keys`, `GalleryDeck`, `Create`, `Verify`, `Scanner`, `Exchange`, `Storage`, `Vault`, `Devices`, `Spec`, `Offline`).
- **Safe Integration Opportunities (Non-Disruptive):**
  1. **Standalone companion app link** (e.g., from `/docs`, `/gallerydeck`, or Advanced Mode) — zero impact on Core bundle or CSP.
  2. **Optional lazy-loaded route or drawer** (e.g., `/workspace` or "Inspect Asset Relationships" button inside `/verify` when a verified `.chmevidence` contains a `.chmproj.json` entry) — only after Core CSP and package boundaries are formally approved.
  3. **Simple Mode stays untouched** so casual artists signing or verifying a single illustration are never overwhelmed by 3D/video/DAG controls.

---

## 5. Reusability & Isolation Matrix

| Capability | Owner | Reusable Directly? | Notes / Compatibility Risk |
| --- | --- | --- | --- |
| Ed25519 sign/verify, strict key check, fingerprints | CHM Core | Conceptually pure (`ed25519.ts`), but Core is `"private": true` | Do NOT copy-paste signing or key custody into MPM. Use adapter or future shared `@chm/verify-core` package. |
| Streaming SHA-256 (`sha256Streamed`) | Shared pattern / MPM Worker | Pure `@noble/hashes/sha2.js` pattern | MPM implements a dedicated Web Worker using `@noble/hashes/sha2.js` `sha256.create()` (2 MiB chunks) with configurable cap > 512 MiB for video. |
| Protocol v1/v2/v3 & `.chmevidence` verification | CHM Core | Pure (`cborCodec.ts`, `evidenceVerifier.ts`) | Core `evidenceExtension.ts` currently has a top-level import of `../storage/keyStore` (line 4); decoupling is needed before packaging as a pure library. |
| `RESOURCE_BUDGET` & PNG/JPEG/WebP pre-flight sniffing | Pattern shared | Pure TS in Core | MPM defines its own `MPM_RESOURCE_BUDGET` superset aligned with Core's image limits. |
| Three.js / WebGL / Video / Animation / EXIF / DAG | CHM-MPM only | Isolated in MPM | MUST NEVER enter Core's default bundle or `dependencies`. |
| IndexedDB stores | Strictly isolated | Separate DB names | Core uses `certified-handmade-*`; MPM MUST use `chm-mpm-*` to prevent schema collisions. |

---

## 6. Confirmed Facts vs. Open Assumptions

| Category | Confirmed from Source/Live Inspection | Assumptions / Open Items Requiring Confirmation |
| --- | --- | --- |
| **Core Protocols** | v1/v2/v3 CBOR, `.chmevidence` v1, JSON Proof v2, closed allowlists, canonical re-encoding. | Whether Core maintainers plan to publish a public `@chm/verify-core` npm package in the future. |
| **Production CSP** | `media-src` is absent on `certified-handmade.com` (`public/_headers`). | Whether Core maintainers want to add `media-src 'self' blob:` or keep MPM hosted on a separate origin (e.g., `mpm.certified-handmade.com`). |
| **Browser APIs** | Web Crypto, `createImageBitmap`, `OffscreenCanvas`, `HTMLMediaElement`, WebGL2, File System Access (Chromium), `ImageDecoder` (Chromium/Safari 17.4+ partial). | Real-world memory ceilings on older iOS Safari devices (1–2 GB tab limit) require empirical testing in Phase 2/4/5. |
| **Package Scope** | Core uses `@yomiplush/chm-exchange` via git-pinned commit. | Final npm scope name for MPM (e.g., `@cert0handmade/chm-mpm` vs `@chm/mpm`). |
