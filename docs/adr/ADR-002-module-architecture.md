# ADR-002: Independent Module Architecture

**Status:** Proposed (Phase 0 Design)  
**Date:** 2026-12-05

## 1. Context
CHM-MPM must serve both end-users (photographers, 3D artists, illustrators wanting a local viewer + provenance workspace) and software developers (including optional future integration inside Certified Handmade Core or third-party tools).

## 2. Problem
Which distribution architecture (Standalone Web App, Reusable TS/JS Library, npm Package, Independently Deployable Viewer Module, or Lazy-Loaded Core Integration) provides the best balance of maintainability, dependency isolation, security, and reusability?

## 3. Available Alternatives
- **A. Standalone Web App only:** Easy to deploy, but cannot be embedded or reused programmatically.
- **B. Reusable TS/JS Library only:** Great for developers, but gives creators no immediately usable local tool.
- **C. Public npm Package from Day 1:** Adds release/registry overhead before APIs stabilize.
- **D. Independently Deployable Micro-Frontend / Iframe:** Strong origin isolation, but cumbersome `File` object transfer and UX friction.
- **E. Hybrid Modular Library + Standalone Reference PWA + Optional Lazy Core Integration (Selected):** Pure-TS workspace packages (`core`, `graph`, `manifest`, `viewer-*`, `chm-adapter`) paired with a standalone static PWA (`apps/standalone`).

## 4. Advantages
- Pure-TS domain packages (`core`, `graph`, `manifest`) have zero React/DOM coupling and can be reused in browsers, Electron/Tauri, or Node CLIs.
- Standalone PWA can be deployed independently (e.g., Cloudflare Pages or self-hosted) with its own tailored CSP (`media-src 'self' blob:`) and zero impact on Core.
- Core can optionally consume specific subpath exports via dynamic `import()` in Phase 6 (or link out to the standalone origin).

## 5. Disadvantages
- Workspace monorepo setup requires clean internal build orchestration and disciplined public TypeScript exports.

## 6. Security Implications
Allows the standalone PWA to enforce a zero-egress CSP (`connect-src 'self' blob:`), stricter than Core's `connect-src 'self' blob: wss: https:` (which Core needs for Nostr/IPFS/Drive).

## 7. Performance Implications
Subpath isolation guarantees each viewer (`viewer-photo`, `viewer-animation`, `viewer-video`, `viewer-3d`) is tree-shaken and dynamically imported only when needed.

## 8. Decision
**Adopt Alternative E (Hybrid Modular TypeScript Library + Standalone Reference PWA, with Optional Lazy-Loaded Core Integration in Phase 6).** Publishing to npm is deferred until Phase 1+ API stabilization and maintainer approval (git-pinned commits, as Core uses for `@yomiplush/chm-exchange`, remain an immediate zero-registry option).

## 9. Consequences
- Repository structure separates `packages/*` (reusable ESM modules) from `apps/standalone` (reference web app).
- Core integration remains strictly optional.

## 10. Open Questions
- Final npm package scope (`@cert0handmade/chm-mpm` vs `@chm/mpm`) if/when published.
- Whether Phase 6 Core integration should be in-process lazy `import()` or cross-origin standalone launch (`mpm.certified-handmade.com`).
