# Product Scope — CHM Multiple Purpose Module (CHM-MPM)

**Document Status:** Design Specification (Phase 0 — Pre-Implementation)  
**Repository:** `cert0handmade/CHM-Multiple-Purpose-Module`  
**License:** MIT  
**Related Core Project:** [`cert0handmade/hand-drawing-art-DRM-Toolkit`](https://github.com/cert0handmade/hand-drawing-art-DRM-Toolkit) (Certified Handmade v1.6.0)

---

## 1. Mission & Positioning

**CHM Multiple Purpose Module (CHM-MPM)** is an independent, local-first, open-source **Creative Provenance, Asset Relationship Management & Local Media Viewing Toolkit**.

It extends the Certified Handmade ecosystem without altering Certified Handmade's core cryptographic architecture, dependency footprint, or user-facing simplicity.

### Conceptual Positioning

| Layer | Repository | Primary Responsibility |
| --- | --- | --- |
| **Cryptographic Trust & Verification Foundation** | `hand-drawing-art-DRM-Toolkit` (CHM Core) | Author Ed25519 identity, signing, Protocol v1/v2/v3 QR proofs, `.chmevidence`, key notices, Proof Vault, offline CLI verifiers. |
| **Creative Asset Viewing & Provenance Relationship Layer** | `CHM-Multiple-Purpose-Module` (CHM-MPM) | Local media viewers (Photo, Animation, Video, 3D), multi-file asset relationship graphs, portable provenance manifests, and optional read-only CHM verification integration. |

---

## 2. Origin & Problem Statement

CHM-MPM originates from constructive technical feedback from an external software engineer:

> Certified Handmade should not be understood solely as a mechanism for proving whether an artwork was hand-drawn. Its underlying cryptographic capabilities are broadly valuable for recording verifiable relationships between creative outputs and their associated source materials across multiple media disciplines.

Real-world creative workflows routinely span multiple file formats and derivation stages:

- **Photography:** `photo.dng` (RAW) → `photo-edited.jpg` → `photo-final.png` + editing sidecars/metadata
- **3D Art:** `character.blend` (Blender project) → `character.glb` (interchange 3D model) → `character-render.png` (rendered still) + textures/materials
- **Digital Illustration:** `sketch.kra` → `final.psd` → `final.png` → `preview.gif`
- **Animation & Video:** `project-file` → `render.mp4` / `render.webm` → `poster.png` / `preview.webp`

### Epistemic Honesty Principle (Mandatory)

> **A cryptographic signature and verified file hash establish specific cryptographic facts — NEVER mathematical proof of how an artwork was created.**

Specifically:
- **Cryptographically Verifiable Facts:**
  - A file's exact bytes match a recorded `SHA-256` digest and `byteLength`.
  - A manifest or CHM proof was signed by the holder of a specific Ed25519 private key corresponding to `publicKey`.
  - A signed manifest has not been modified since signing.
- **Self-Declared (Non-Cryptographic) Assertions:**
  - Whether a work was hand-drawn, photographed, modeled, or AI-assisted (`creationMethod`).
  - Which software or hardware produced it (`creationEnvironment`).
  - That file B was actually exported or rendered from file A (the relationship edge is a signed declaration by the creator, not a cryptographic zero-knowledge proof of execution).
  - Self-declared timestamps (`createdAt`, `issuedAt`) without an external trusted timestamping authority.

Every UI surface, manifest schema, and API in CHM-MPM MUST visibly and structurally preserve this boundary.

---

## 3. Target Subsystems (In Scope)

1. **Photo Viewer (`viewer-photo`)**: Local-first raster image inspection (JPEG, PNG, WebP, AVIF, BMP, GIF; optional TIFF subject to browser support; strictly sandboxed SVG policy) with zoom/pan, pixel inspection, streaming SHA-256, and privacy-aware metadata display.
2. **Animated Image Viewer (`viewer-animation`)**: Local playback and inspection for GIF, APNG, and Animated WebP with play/pause, bounded frame stepping where supported, loop/timing metadata, and memory safeguards.
3. **Video Viewer (`viewer-video`)**: Local browser-native playback (`HTMLMediaElement`) for MP4 and WebM with playback controls, metadata/resolution display, poster frame preview, and incremental streaming SHA-256 verification without loading the file into RAM.
4. **3D Model Viewer (`viewer-3d`)**: Strictly lazy-loaded WebGL viewer (Three.js + `GLTFLoader`) for self-contained GLB and local glTF interchange models with orbit/pan/zoom, lighting, background, wireframe, material/texture inspection, polygon/vertex stats, animation playback, and SHA-256 verification.
5. **Creative Asset Relationship System (`asset-graph`)**: Typed Directed Acyclic Graph (DAG) modeling multi-source, multi-output, branching, and revisioned creative workflows with hash-based integrity linking.
6. **Provenance Manifest Management (`manifest`)**: Versioned, portable, human-readable JSON provenance manifest (`chm-mpm-manifest` v1.0) supporting unsigned local use, optional Ed25519 signature via external host signer, and zero-protocol-change interoperability with CHM Core.
7. **Optional CHM Integration Adapter (`chm-adapter`)**: Read-only bridge to verify referenced CHM Protocol v1/v2/v3 proofs and `.chmevidence` bundles without duplicating Core's cryptographic implementation or accessing private keys.

---

## 4. Explicit Non-Goals (Out of Scope)

CHM-MPM MUST NOT:
- Require any backend server, cloud database, paid API, or mandatory user account.
- Introduce blockchain, NFTs, cryptocurrency, or token-gating.
- Upload original creative assets to any external server.
- Track users, inject ads, or emit telemetry.
- Act as copy-protection DRM, pixel encryption, or screenshot blocking.
- Render proprietary binary project formats directly in the browser (e.g., Blender `.blend`, Maya `.ma/.mb`, After Effects `.aep`). Such files are supported as **hashed source assets** in the relationship graph, not rendered natively.
- Provide a server-side video or 3D transcoding service.
- Replace or compete with Certified Handmade's Ed25519 identity system or modify CHM Core's Protocol v1/v2/v3 or `.chmevidence` formats.
- Become a mandatory runtime dependency of Certified Handmade Core.

---

## 5. Guiding Principles Inherited from Certified Handmade

- **Local-First & Offline-Capable:** Core viewing, hashing, relationship authoring, and manifest verification work 100% locally in the browser with zero network requests.
- **Zero Mandatory Cost:** MIT-licensed, free and open source, zero paid infrastructure.
- **Progressive Disclosure:** Basic media viewing requires zero provenance setup; relationship graphs and signed manifests are opt-in layers.
- **Strict Dependency & Bundle Isolation:** Heavy viewers (especially 3D/Three.js) are strictly lazy-loaded and never impact the initial load of either CHM-MPM or CHM Core.
- **Untrusted Input Posture:** Every media file, filename, MIME type, EXIF block, SVG, GLB, and manifest is treated as potentially hostile input.

---

## 6. Success Criteria for Phase 0 (Design Audit)

- Core repository (`hand-drawing-art-DRM-Toolkit` v1.6.0) audited against actual source code.
- New repository (`CHM-Multiple-Purpose-Module`) inspected and structured as a documentation-first project.
- All 7 subsystems specified with clear interfaces, limits, threat models, and browser compatibility matrices.
- 10 Architecture Decision Records (ADRs) documented with explicit open questions separated from finalized decisions.
- Zero modifications to the core repository and zero premature feature implementation.
