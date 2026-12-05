# ADR-010: Versioning and Backward Compatibility

**Status:** Proposed (Phase 0 Design)  
**Date:** 2026-12-05

## 1. Context
CHM-MPM consists of independent software packages, a portable provenance manifest format (`.chmproj.json`), and an optional integration contract with Certified Handmade Core (`Protocol v1/v2/v3`, `.chmevidence v1`, `JSON Proof v2`). These three artifacts evolve at different speeds.

## 2. Problem
How should package versions, manifest schema versions, and Core protocol compatibility be versioned so older manifests remain verifiable long-term without breaking changes?

## 3. Available Alternatives
- **A. Lock All Versions Together (Single Monolithic Version):** Forces manifest version bumps on minor UI bugfixes.
- **B. Independent Three-Axis Versioning (Selected):**
  1. **Software Packages:** SemVer 2.0.0 (`MAJOR.MINOR.PATCH`).
  2. **Manifest Format (`chm-mpm-manifest`):** Explicit `schemaVersion` (`"1.0"`, `"1.1"`, `"2.0"`).
  3. **Core Adapter Contract (`ChmIntegrationAdapter`):** Explicit `contractVersion` (`"1.0.0"`) + `supportedProtocols` list.

## 4. Advantages
- UI or viewer updates never invalidate existing `.chmproj.json` manifests.
- Explicit `schemaVersion` and `contractVersion` enable deterministic compatibility checks and graceful degradation.
- Breaking manifest changes (`2.0`) are cleanly separated via a new domain separation prefix (`CHM-MPM-MANIFEST2\0`).

## 5. Disadvantages
- Requires maintaining a compatibility matrix (`docs/COMPATIBILITY.md`) and frozen golden test vectors across schema versions.

## 6. Security Implications
Prevents version-downgrade or cross-version signature confusion by binding `schemaVersion` inside the signed canonical payload and requiring a new domain prefix for any major signing-format revision.

## 7. Performance Implications
Negligible (integer/string version check at parse start).

## 8. Decision
**Adopt Alternative B: Independent Three-Axis Versioning (SemVer for packages, `schemaVersion` for manifests, `contractVersion` for Core integration) with strict forward-compatibility graceful degradation.**

## 9. Consequences
- Unsigned v1.0 readers ignore unknown optional v1.x fields with a notice; signed verification always hashes the exact canonical payload.
- Unknown future Core protocol versions return `unsupported-protocol-version` without blocking local media viewing.

## 10. Open Questions
- Minimum support window / deprecation policy for `0.x` pre-1.0 manifest drafts before freezing `schemaVersion: "1.0"`.
