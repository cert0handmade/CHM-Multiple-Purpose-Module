# Testing & Quality Assurance Strategy

**Status:** Design Specification (Phase 0)  
**Tooling Alignment:** Vitest (unit/integration/vectors), Playwright + `@axe-core/playwright` (browser/mobile/a11y E2E), `npm audit` & license checks in CI.

---

## 1. Test Pyramid & Coverage Domains

| Layer | Scope | Tooling | Mandatory Gate? |
| --- | --- | --- | --- |
| **1. Unit Tests** | Magic-byte sniffer, pre-flight bounds, DAG cycle/topological checks, RFC 8785 JCS canonicalization, streaming SHA-256 chunking, Object URL cleanup registry, EXIF/SVG/GLB header validators | Vitest (`node` & `jsdom`) | Yes (every PR) |
| **2. Cryptographic & Vector Tests** | Manifest v1.0 round-trip, canonical JCS byte equality, domain separation (`CHM-MPM-MANIFEST1\0`), strict Ed25519 verification (`zip215: false`), frozen CHM Core v1/v2/v3 & `.chmevidence` golden vectors | Vitest + `tests/vectors/*.json` | Yes (every PR) |
| **3. Malformed & Adversarial File Tests** | 1×1 PNG zlib bomb, oversized JPEG/WebP SOF, SVG with `<script>`/`<foreignObject>`/`<!ENTITY>`/`https://`, GLB with external `https://` texture URI, truncated MP4/WebM, cyclic `.chmproj.json`, `__proto__` injection | Vitest + Playwright | Yes (every PR) |
| **4. Integration Tests (Contract-Only)** | `ChmIntegrationAdapter` tested strictly through documented public interfaces; standalone MPM tested with `adapter = null` | Vitest | Yes (every PR) |
| **5. Browser & Mobile E2E Tests** | Desktop Chromium, Firefox, WebKit; Mobile Pixel 7 & iPhone emulation; offline Service Worker test; zero-network-request assertion (`page.on('request')` fails on external egress) | Playwright | Yes (CI) |
| **6. Memory & Large-File Stress Tests** | 500 MiB+ synthetic Blob streaming SHA-256 (assert heap delta `< 32 MiB`), 200-frame animation scrubbing, repeated file-switching ObjectURL leak check, 3D WebGL context loss & disposal | Playwright + Performance API | Pre-release / Nightly |
| **7. Accessibility Tests** | Keyboard-only viewer & DAG navigation, ARIA live announcements, contrast ratios, reduced motion | `@axe-core/playwright` | Yes (CI) |
| **8. Dependency & Bundle Audit** | `npm audit --omit=dev`, permissive license allowlist check, bundle size budget check (`viewer-3d` MUST NOT appear in initial chunk) | GitHub Actions CI | Yes (every PR) |

---

## 2. Manifest Test Vectors Specification

Before Phase 3 is marked complete, `tests/vectors/mpm-manifest-v1-vectors.json` MUST be published and verified by both TypeScript tests and an independent verifier script:
- `valid_unsigned_minimal`: Minimal unsigned manifest with 2 assets and 1 edge.
- `valid_signed_3d_workflow`: `.blend` → `.glb` → `.png` with `chmProofRefs`, JCS canonical UTF-8 hex, `payloadSha256`, and Ed25519 signature over `CHM-MPM-MANIFEST1\0 || JCS`.
- `invalid_tampered_note`: Single-character change in `note` fails signature verification.
- `invalid_wrong_domain_prefix`: Valid Ed25519 signature signed with `CHM1\0` instead of `CHM-MPM-MANIFEST1\0` MUST be rejected.
- `invalid_cyclic_graph`: `A → B → A` MUST be rejected by DAG validator.
- `invalid_pubkey_mismatch`: `creator.publicKeyHex !== signature.publicKeyHex` MUST be rejected.
- `unsupported_schema_version`: `schemaVersion: "99.0"` MUST return `unsupported-schema-version` cleanly without crashing.

---

## 3. Measurable Acceptance Criteria by Subsystem

- **Core Integrity:** `git status` / `git diff` in `hand-drawing-art-DRM-Toolkit` shows zero unintended protocol changes; all existing Core v1/v2/v3/`.chmevidence` vectors verify identically.
- **Zero Egress:** Playwright test loading Photo, Animation, Video, and 3D fixtures records **0** outbound HTTP/HTTPS/WS requests.
- **Bundle Isolation:** Automated build assertion confirms `three` / `GLTFLoader` symbols exist **only** in the lazy `viewer-3d` chunk and never in entry/photo/video chunks.
- **Memory Cleanup:** Switching 20 consecutive files revokes 100% of created `blob:` URLs (`activeObjectUrls === 0` after unmount).
- **Accessibility:** Zero critical or serious WCAG 2.2 AA violations reported by `axe-core` on Simple and Advanced workspace views.
