# Staged Development Roadmap

**Status:** Active Implementation (v0.1.0 — Phases 0–4 Core Subsystems, UCAP, and Beginner/Detailed UX Implemented)  
**Note:** Complexity is estimated qualitatively (`Low` / `Medium` / `High`) rather than inventing arbitrary calendar dates before stakeholder approval.

---

## Phase 0 — Architecture & Security Design *(Current Phase)*

- **Objectives:** Audit CHM Core (`hand-drawing-art-DRM-Toolkit` v1.6.0), inspect `CHM-Multiple-Purpose-Module`, define all subsystem specifications, threat model, integration contract, and formal ADRs.
- **Deliverables:** Complete `docs/` suite (19 specs + 10 ADRs + updated `README.md`).
- **Dependencies:** Read-only access to CHM Core source & production site.
- **Risks:** Premature implementation before architectural sign-off.
- **Acceptance Criteria:** All Definition-of-Done items verified; Core repository untouched; all open questions explicitly surfaced.
- **Estimated Complexity:** Medium.
- **Prerequisites:** None.

---

## Phase 1 — Foundation & Core Infrastructure

- **Objectives:** Establish the independent modular repository scaffold, pure-TS domain core, streaming SHA-256 worker, magic-byte sniffer, resource budget guard, ObjectURL lifecycle manager, CI, and testing harness.
- **Deliverables:**
  - Monorepo/package workspace (`packages/core`, `packages/graph`, `packages/manifest`, `apps/standalone` shell).
  - Untrusted file intake + magic-byte sniffer + `MPM_RESOURCE_BUDGET`.
  - Streaming SHA-256 Web Worker (`@noble/hashes/sha2.js`, 2 MiB chunks, cancellable).
  - GitHub Actions CI (typecheck, lint, Vitest, Playwright, `npm audit`, bundle-size gate).
- **Dependencies:** Approval of Phase 0 ADRs (specifically ADR-001, ADR-002, ADR-008, ADR-009).
- **Risks:** Cross-browser Worker bundling quirks in Vite 8 / Safari.
- **Acceptance Criteria:**
  - 500 MiB synthetic Blob hashes in Worker with `< 32 MiB` heap delta and clean cancellation.
  - Zero external network requests in CI E2E test.
  - Standalone shell builds `<= 45 KiB` gzipped.
- **Estimated Complexity:** Medium.
- **Prerequisites:** Phase 0 sign-off.

---

## Phase 2 — Photo & Animation Viewers

- **Objectives:** Deliver local-first Photo Viewer (`viewer-photo`) and Animated Image Viewer (`viewer-animation`) with decompression-bomb protection, SVG sandboxing, and privacy-aware EXIF display.
- **Deliverables:**
  - `packages/viewer-photo` (zoom/pan/fit/1:1/fullscreen, pre-flight bounds, PNG `Unzlib` guard, SVG `<img src="blob:">` policy, optional lazy EXIF/ICC viewer with GPS warning).
  - `packages/viewer-animation` (GIF/APNG/Anim WebP header parser, `ImageDecoder` progressive frame-stepping with `<= 64 MiB` LRU cache, reduced-motion pause).
- **Dependencies:** Phase 1 (`core`, Worker, ObjectURL registry).
- **Risks:** Safari `ImageDecoder` edge cases; mobile touch-gesture conflicts (pinch-zoom vs browser zoom).
- **Acceptance Criteria:**
  - All malformed/bomb/malicious-SVG test fixtures safely rejected or sandboxed.
  - `viewer-photo` and `viewer-animation` chunks each `<= 20 KiB` gzipped.
  - Zero `axe-core` critical/serious violations; full keyboard & touch support.
- **Estimated Complexity:** Medium.
- **Prerequisites:** Phase 1 complete.

---

## Phase 3 — Asset Relationship Management & Provenance Manifests

- **Objectives:** Deliver the Asset Relationship DAG engine, `chm-mpm-manifest` v1.0 codec, RFC 8785 JCS canonicalization, optional signature verification, and the opt-in Creative Asset Workspace UI.
- **Deliverables:**
  - `packages/graph` (normalized DAG, cycle detection, topological sort, content-addressed matching).
  - `packages/manifest` (`.chmproj.json` validator, JCS canonicalizer, `CHM-MPM-MANIFEST1\0` verifier, `tests/vectors/mpm-manifest-v1-vectors.json`).
  - Opt-in IndexedDB workspace persistence (`chm-mpm-workspace-v1`) + portable JSON export/import.
  - Simple Mode vs Advanced Mode workspace UI with distinct Verified vs Creator-Declared badges.
- **Dependencies:** Phase 1 & Phase 2.
- **Risks:** Edge-direction UX confusion; canonical JSON edge cases across JS/Go/Python.
- **Acceptance Criteria:**
  - 100% pass rate on manifest golden & negative test vectors (round-trip, tamper, wrong domain, cycle, prototype pollution).
  - Basic media viewer remains usable without creating a manifest.
- **Estimated Complexity:** Medium–High.
- **Prerequisites:** Phase 2 complete; open questions in ADR-004 and ADR-005 resolved.

---

## Phase 4 — 3D Model Viewer (`viewer-3d`)

- **Objectives:** Deliver strictly lazy-loaded, URI-hardened GLB/glTF 2.0 viewing using Three.js.
- **Deliverables:**
  - `packages/viewer-3d` (pre-flight GLB JSON validator, custom URI-blocking `LoadingManager`, `OrbitControls`, lighting/background/wireframe toggles, material/texture/polygon inspector, `AnimationMixer`, on-demand rendering, `webglcontextlost` recovery).
- **Dependencies:** Phase 1 & Phase 3 (for `.blend` → `.glb` → `.png` workflow linking).
- **Risks:** Mobile Safari WebGL memory limits; malformed glTF GPU driver hangs.
- **Acceptance Criteria:**
  - Build test proves Three.js is **exclusively** inside the lazy `viewer-3d` chunk (`0 B` impact on entry/photo/video).
  - Adversarial `.gltf` with `https://` texture URI triggers `SECURITY_BLOCKED` with **0** network requests.
  - GPU disposal verified on repeated model switches.
- **Estimated Complexity:** High.
- **Prerequisites:** Phase 1 complete (can run in parallel with Phase 3 after Phase 1).

---

## Phase 5 — Video Viewer (`viewer-video`)

- **Objectives:** Deliver local MP4/WebM playback via `HTMLMediaElement` with incremental streaming SHA-256 verification and poster preview.
- **Deliverables:**
  - `packages/viewer-video` (`<video src="blob:">`, seek/speed/fullscreen/PiP, lightweight MP4/WebM header codec probe, local poster frame capture, Worker streaming SHA-256 up to 2 GiB).
- **Dependencies:** Phase 1 & standalone CSP (`media-src 'self' blob:`).
- **Risks:** Codec support differences on iOS Safari (WebM/VP9) and desktop browsers (HEVC/AV1).
- **Acceptance Criteria:**
  - Plays local MP4/WebM with zero upload and zero full-file RAM buffer.
  - Clean `CODEC_UNSUPPORTED` diagnostic on unsupported codecs.
  - Media handles and `blob:` URLs fully released on unmount.
- **Estimated Complexity:** Low–Medium.
- **Prerequisites:** Phase 1 complete.

---

## Phase 6 — Optional Certified Handmade Integration

- **Objectives:** Implement `packages/chm-adapter` bridging CHM Core's public verification interfaces and optional host signing port without ever exposing private keys.
- **Deliverables:**
  - `packages/chm-adapter` implementing `ChmIntegrationAdapter` (`v1.0.0`).
  - Frozen CHM Core v1/v2/v3 & `.chmevidence` golden vector compatibility test suite.
  - Separate, reviewed RFC proposal for any minimal Core public export or CSP `media-src` update (if embedded integration is desired).
- **Dependencies:** Phases 1–5; Core maintainer review of ADR-006.
- **Risks:** Core `evidenceExtension.ts` `keyStore` coupling; Core CSP `media-src` restriction if embedded on same origin.
- **Acceptance Criteria:**
  - Existing CHM Core proofs verify identically; Core initial bundle increases by `0 B`.
  - MPM works 100% standalone when `adapter = null`.
- **Estimated Complexity:** Medium.
- **Prerequisites:** Phases 1–5 complete; Core integration review approved.

---

## Phase 7 — Interoperability, Hardening & Stabilization

- **Objectives:** Cross-browser/mobile QA, independent CLI manifest verifier, security fuzzing, performance profiling on low-spec hardware, and documentation finalization.
- **Deliverables:**
  - Independent zero-UI Node.js CLI verifier for `.chmproj.json`.
  - Full Playwright matrix (Desktop Chromium/Firefox/WebKit + mobile viewports + offline PWA tests).
  - Published security review checklist and v1.0.0 release readiness sign-off.
- **Dependencies:** Phases 1–6.
- **Risks:** Safari/iOS memory eviction and WebGL quirks under stress.
- **Acceptance Criteria:** All test tiers green, zero high/critical advisories, full offline verification proven.
- **Estimated Complexity:** Medium.
- **Prerequisites:** Phase 6 complete.
