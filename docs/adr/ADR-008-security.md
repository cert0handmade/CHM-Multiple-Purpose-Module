# ADR-008: Security and Untrusted Media Handling

**Status:** Accepted (Phase 0 Design)  
**Date:** 2026-12-05

## 1. Context
CHM-MPM opens arbitrary media files and provenance manifests that may come from untrusted external sources. Browser media decoders, SVG parsers, EXIF metadata, and WebGL/glTF loaders are historically rich sources of XSS, DoS/OOM, GPU hangs, and privacy leaks.

## 2. Problem
What mandatory security controls must govern untrusted file intake, parsing, rendering, CSP, and privacy?

## 3. Available Alternatives
- **A. Trust Browser Defaults & File Extensions:** Vulnerable to MIME spoofing, inline SVG XSS, GLB external-URI IP leaks, and PNG/APNG OOM bombs.
- **B. Server-Side Sanitization Proxy:** Violates Core's zero-backend, zero-upload, local-first principles.
- **C. Defense-in-Depth Client-Side Quarantine Pipeline (Selected):** Magic-byte sniffing, pre-flight header/dimension/chunk/zlib bounds in Web Worker, hard URI blocking in `THREE.LoadingManager`, sandboxed `<img src="blob:">` SVG policy, centralized ObjectURL revocation, strict standalone CSP, and privacy-first EXIF warnings.

## 4. Advantages
- Preserves 100% local-first privacy (zero uploads) while systematically neutralizing common browser media attack vectors.
- Aligned with Certified Handmade Core's proven `RESOURCE_BUDGET` philosophy.

## 5. Disadvantages
- Some valid edge-case files (e.g., 100 MP gigapixel panoramas or `.gltf` with remote CDN textures) are blocked by default until the user overrides a limit or exports a self-contained `.glb`.

## 6. Security Implications
Establishes clear, testable security invariants (zero outbound network requests, zero inline SVG, zero external glTF fetches, prototype-pollution-proof manifest parsing, strict domain-separated Ed25519 verification).

## 7. Performance Implications
Pre-flight header inspection adds `< 5 ms` per file and prevents catastrophic multi-GB OOM stalls.

## 8. Decision
**Adopt Alternative C: Mandatory 6-Layer Untrusted Media Security Pipeline** (documented in [SECURITY-THREAT-MODEL.md](../SECURITY-THREAT-MODEL.md)):
1. Magic-byte sniffing (never trust extensions/`File.type`).
2. Pre-flight bounds & streaming PNG `Unzlib` check in Web Worker.
3. SVG restricted to `<img src="blob:">` + static warning scan.
4. Three.js `LoadingManager` hard-blocks all remote URIs + triangle/texture/node caps.
5. Standalone CSP with `media-src 'self' blob:`, `connect-src 'self' blob:`, `object-src 'none'`, `frame-ancestors 'none'`.
6. Explicit EXIF GPS warnings & filename redaction support.

## 9. Consequences
- Every viewer subsystem must pass adversarial/malformed fixture tests in CI before merge.

## 10. Open Questions
- Whether an optional iframe-sandboxed viewer deployment mode (distinct origin) should be provided for high-risk untrusted `.glb` inspection in enterprise/archival contexts.
