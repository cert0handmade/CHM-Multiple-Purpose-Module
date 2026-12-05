# ADR-009: Dependency and Bundle Isolation

**Status:** Accepted (Phase 0 Design)  
**Date:** 2026-12-05

## 1. Context
Certified Handmade Core serves low-bandwidth and mobile users (including an explicit Lite Mode and low-bandwidth Service Worker precache trim). Adding 3D rendering (`three`, ~150–180 KiB gzipped) or media parsers to an initial bundle would degrade load times and violate Core's lightweight principles.

## 2. Problem
How should CHM-MPM manage third-party dependencies, licensing, and JavaScript bundle splitting so heavy subsystems remain strictly isolated?

## 3. Available Alternatives
- **A. Single Monolithic Bundle:** Simple build, but forces every photo viewer user to download Three.js.
- **B. Runtime CDN Imports (esm.sh / unpkg / Google CDN):** Breaks offline operation, violates zero-tracking/zero-egress privacy, and introduces third-party supply-chain risk.
- **C. Strict Subpath Code Splitting + Dynamic `import()` + Zero-CDN Permissive Dependencies (Selected):** Every viewer is an isolated subpath/chunk loaded strictly on demand; all dependencies are self-bundled, MIT/Apache-2.0/BSD/ISC-licensed, and audited in CI.

## 4. Advantages
- `0 B` impact on CHM Core's default bundle.
- Photo/Animation/Video users never download Three.js.
- 100% offline-capable with zero third-party CDN tracking or availability risk.

## 5. Disadvantages
- Dynamic imports require clean loading states and chunk-load error recovery (matching Core's `RouteErrorBoundary` pattern in `src/App.tsx`).

## 6. Security Implications
Minimizes supply-chain surface (zero transitive deps for `@noble/hashes`, `@noble/ed25519`, `fflate`, `three`) and eliminates CDN tampering risks.

## 7. Performance Implications
Enforces hard gzipped CI budgets: Shell+Domain `<= 45 KiB`, Photo/Anim/Video `<= 20 KiB` each, Worker `<= 12 KiB`, lazy 3D `<= 185 KiB`.

## 8. Decision
**Adopt Alternative C: Strict Subpath & Dynamic-Import Isolation with Zero-CDN, Permissive-License-Only Dependencies and Automated CI Bundle-Size Gates.**

## 9. Consequences
- CI fails any build where `three` symbols leak into entry, photo, animation, or video chunks.
- `THIRD_PARTY_LICENSES.md` and `npm audit --omit=dev` are enforced from Phase 1.

## 10. Open Questions
- Whether to use Vite 8 + Rolldown (matching CHM Core) for both library builds and the standalone PWA.
