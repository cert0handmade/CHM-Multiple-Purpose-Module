# ADR-001: Repository and Package Separation

**Status:** Accepted (Phase 0 Design)  
**Date:** 2026-12-05

## 1. Context
Certified Handmade (`cert0handmade/hand-drawing-art-DRM-Toolkit`, v1.6.0) is a focused, security-hardened cryptographic artwork signing and verification PWA with strict CSP, minimal dependencies (19 runtime packages, zero WebGL/3D/video libraries), and independent Node/Go offline verifiers. Community feedback motivated a broader multi-media creative provenance and local media viewing toolkit (Photo, Animation, Video, 3D, Asset Relationship DAGs).

## 2. Problem
Should the new media viewers and multi-file asset relationship system be added directly inside `hand-drawing-art-DRM-Toolkit` or developed in a strictly separate repository (`cert0handmade/CHM-Multiple-Purpose-Module`)?

## 3. Available Alternatives
- **Alternative A — Monolith inside Core:** Add Three.js, EXIF/animation/video viewers, and DAG editors directly into `hand-drawing-art-DRM-Toolkit`.
- **Alternative B — Strict Repository Separation (Selected):** Host CHM-MPM in its own MIT-licensed repository (`CHM-Multiple-Purpose-Module`), mirroring the existing precedent of `@yomiplush/chm-exchange`.
- **Alternative C — Fork Core:** Fork `hand-drawing-art-DRM-Toolkit` and modify its protocols to support multi-asset media.

## 4. Advantages
- Preserves CHM Core's small dependency tree, security audit scope, and calm Simple Mode UX.
- Isolates heavy/high-risk media parsers (Three.js/WebGL, EXIF, video) away from Core's Ed25519 private-key custody (`keyStore.ts`).
- Enables CHM-MPM to be independently useful to photographers, 3D artists, and third-party software projects without requiring Certified Handmade.
- Avoids forcing CSP changes (such as `media-src 'self' blob:`) onto `certified-handmade.com` before explicit review.

## 5. Disadvantages
- Requires defining and maintaining a formal integration contract (`ChmIntegrationAdapter`) and version compatibility matrix.
- Slight duplication of build/CI boilerplate across two repositories.

## 6. Security Implications
Strongly positive: prevents vulnerabilities in complex 3D/media parsers from sharing a privilege boundary or IndexedDB database with Ed25519 private keys.

## 7. Performance Implications
Guarantees `0 B` impact on Certified Handmade Core's default bundle size, Service Worker precache, and Lite Mode low-bandwidth footprint.

## 8. Decision
**Adopt Alternative B: Strict Repository and Package Separation.** `hand-drawing-art-DRM-Toolkit` remains the sole authority for CHM identity, signing, and Protocol v1/v2/v3/`.chmevidence`. `CHM-Multiple-Purpose-Module` owns media viewers, asset relationships, MPM provenance manifests, and optional integration adapters.

## 9. Consequences
- No code or protocol modifications are made to `hand-drawing-art-DRM-Toolkit`.
- Integration with Core in Phase 6 must occur solely through documented public interfaces.

## 10. Open Questions
- Should Core maintainers eventually extract a tiny public `@chm/verify-core` package from `hand-drawing-art-DRM-Toolkit` (currently `"private": true`) so both Core and MPM share exact CBOR/Ed25519 verification code without duplication?
