# CHM Multiple Purpose Module (CHM-MPM)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
**Status:** v0.1.0 — Beginner & Detailed Mode UX, Universal Creative Asset Provenance (UCAP), Local-First Media Viewers & Verification Toolkit  
**Live App:** [https://multiple-purpose-modules.certified-handmade.com/](https://multiple-purpose-modules.certified-handmade.com/)

**CHM Multiple Purpose Module (CHM-MPM)** is an independent, local-first, MIT-licensed **Universal Creative Asset Provenance (UCAP), Asset Relationship Management & Local Media Viewing Toolkit** designed as an optional ecosystem companion to [Certified Handmade](https://github.com/cert0handmade/hand-drawing-art-DRM-Toolkit) (`https://www.certified-handmade.com/`).

## Quick Start

```bash
npm install
npm run dev      # Local development server
npm test         # Run unit, security, DAG, manifest & CHM adapter tests
npm run build    # Typecheck + production build with strict lazy 3D chunking
```

---

## Core Mission & Principles

- **Local-First & Zero Infrastructure:** No backend, no cloud database, no mandatory accounts, no uploads, no tracking, no ads, no telemetry, no blockchain/NFT/crypto.
- **Strict Repository Separation:** Certified Handmade Core remains the exclusive authority for Ed25519 identity, signing, Protocol v1/v2/v3, `.chmevidence`, and Proof Vault. CHM-MPM owns media viewers, multi-file asset relationship graphs, portable provenance manifests, and optional read-only CHM integration.
- **Epistemic Honesty:** Cryptographic hashes and signatures verify *file integrity* and *key-holder declarations* — never mathematical proof of how a creative work was made.
- **Zero Core Bloat:** Heavy viewers (especially 3D/Three.js) are strictly isolated and lazy-loaded, adding `0 B` to Certified Handmade Core's default bundle.

---

## Planned Subsystems

1. **Photo Viewer** — JPEG, PNG, WebP, AVIF, BMP, GIF, restricted sandboxed SVG policy, optional EXIF/ICC inspection with GPS privacy warnings.
2. **Animated Image Viewer** — GIF, APNG, Animated WebP with zero-eager-decode safeguards and progressive `ImageDecoder` frame stepping.
3. **Video Viewer** — Local browser-native MP4/WebM playback (`HTMLMediaElement`) + incremental streaming SHA-256 in a Web Worker.
4. **3D Model Viewer** — Strictly lazy-loaded Three.js GLB/glTF 2.0 viewer with hard-blocked remote URIs (`.blend` files linked as hashed source assets).
5. **Creative Asset Relationship System** — Normalized typed Directed Acyclic Graph (DAG) for Photography, 3D, Illustration, Animation, and Video workflows.
6. **Provenance Manifest (`chm-mpm-manifest` v1.0)** — Portable `.chmproj.json` with RFC 8785 JCS canonicalization, optional external-signer Ed25519 signature (`CHM-MPM-MANIFEST1\0`), and zero-protocol-change CHM Core interoperability.
7. **Optional CHM Integration Adapter** — Read-only verification bridge (`ChmIntegrationAdapter`) with zero private-key access.

---

## Documentation Index

### Architecture & Audit
- [Universal Creative Asset Provenance (UCAP) Architecture & Guide](./docs/UCAP-ARCHITECTURE.md)
- [Product Scope](./docs/PRODUCT-SCOPE.md)
- [Repository & Ecosystem Audit](./docs/REPOSITORY-AUDIT.md)
- [System Architecture](./docs/ARCHITECTURE.md)
- [System Boundaries & Ownership](./docs/SYSTEM-BOUNDARIES.md)
- [CHM Core Integration Contract](./docs/CHM-INTEGRATION-CONTRACT.md)

### Media Viewer Specifications
- [Media Viewer Master Specification](./docs/MEDIA-VIEWER-SPEC.md)
- [Photo Viewer Specification](./docs/PHOTO-VIEWER.md)
- [Animated Image Viewer Specification](./docs/ANIMATION-VIEWER.md)
- [Video Viewer Specification](./docs/VIDEO-VIEWER.md)
- [3D Model Viewer Specification](./docs/3D-VIEWER.md)

### Provenance, Security, UX & Delivery
- [Creative Asset Relationship Model](./docs/ASSET-RELATIONSHIP-MODEL.md)
- [Provenance Manifest Specification](./docs/PROVENANCE-MANIFEST-SPEC.md)
- [Security & Threat Model](./docs/SECURITY-THREAT-MODEL.md)
- [Performance & Low-Spec Hardware](./docs/PERFORMANCE.md)
- [UX & Interface Specification](./docs/UX-SPECIFICATION.md)
- [Testing & QA Strategy](./docs/TESTING-STRATEGY.md)
- [Licensing & Dependency Audit](./docs/DEPENDENCY-AUDIT.md)
- [Browser & Protocol Compatibility](./docs/COMPATIBILITY.md)
- [Staged Development Roadmap](./docs/ROADMAP.md)

### Architecture Decision Records (ADRs)
- [ADR-001: Repository and Package Separation](./docs/adr/ADR-001-repository-separation.md)
- [ADR-002: Independent Module Architecture](./docs/adr/ADR-002-module-architecture.md)
- [ADR-003: Media Viewer Technology Selection](./docs/adr/ADR-003-viewer-technologies.md)
- [ADR-004: Provenance Manifest Format](./docs/adr/ADR-004-manifest-format.md)
- [ADR-005: Asset Relationship Model](./docs/adr/ADR-005-asset-relationships.md)
- [ADR-006: CHM Core Integration Contract](./docs/adr/ADR-006-core-integration.md)
- [ADR-007: Local-First Storage Strategy](./docs/adr/ADR-007-local-storage.md)
- [ADR-008: Security and Untrusted Media Handling](./docs/adr/ADR-008-security.md)
- [ADR-009: Dependency and Bundle Isolation](./docs/adr/ADR-009-dependency-isolation.md)
- [ADR-010: Versioning and Backward Compatibility](./docs/adr/ADR-010-versioning.md)

---

## License

MIT License — see [LICENSE](./LICENSE).
