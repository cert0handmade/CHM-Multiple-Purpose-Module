# ADR-004: Provenance Manifest Format

**Status:** Proposed (Phase 0 Design)  
**Date:** 2026-12-05

## 1. Context
Certified Handmade Core provides Protocol v1/v2/v3 CBOR proofs (`<= 2048 B`, max 8 `evidenceHashes`) and `.chmevidence` v1 CBOR extensions (`<= 32,768 B`, max 24 flat `evidenceRecords`, closed key allowlists `1..11` and `1..5`, mandatory binding to a single 2D RGBA8 primary raster proof). CHM-MPM must record multi-file creative asset graphs across photography, 3D, illustration, and video without modifying Core's existing protocols.

## 2. Problem
Should CHM-MPM extend `.chmevidence`, invent a standalone format, reference Core proofs externally, or use a hybrid approach?

## 3. Available Alternatives
- **A. Pure Independent Manifest (No CHM References):** Loses seamless linkage to existing Certified Handmade proofs.
- **B. Modify `.chmevidence` CBOR Schema:** Violates Core non-modification rule, breaks existing Core & CLI verifiers, and still cannot represent non-raster root workflows (e.g., `.blend` → `.glb` with no PNG).
- **C. Separate Unsigned Manifest Only:** Works for local organization, but lacks standalone cryptographic integrity when no Core PNG proof exists.
- **D. Hybrid Portable JSON Manifest (`chm-mpm-manifest` v1.0, `.chmproj.json`) (Selected):** Human-readable JSON supporting unsigned local mode, optional `chmProofRefs[]` linking unmodified Core proofs, optional Ed25519 signature over `CHM-MPM-MANIFEST1\0 || RFC8785-JCS(payload)` via external signer, AND zero-change inclusion as a hashed opaque evidence file inside Core `.chmevidence`.

## 4. Advantages
- **Zero breaking changes** to Core Protocol v1/v2/v3 or `.chmevidence`.
- Human-readable and inspectable in any text editor or CLI (`jq` + `sha256sum`) without requiring the web app.
- Supports non-raster workflows (pure 3D, video, audio, RAW photography) natively.
- Standard RFC 8785 JCS canonicalization avoids inventing a bespoke serialization standard.

## 5. Disadvantages
- Introduces a second provenance artifact format (`.chmproj.json`) alongside Core's `.chproof.json` and `.chmevidence`, requiring clear UX explanation.
- Signed JSON requires strict integer bounds (`<= 2^53 - 1`) and JCS test vectors to avoid cross-language drift.

## 6. Security Implications
- Strict domain separation (`CHM-MPM-MANIFEST1\0`) prevents cross-protocol signature replay with Core's `CHM1\0`, `CHM3\0`, `CHM-EVIDENCE1\0`, or `CHM-PROOF-V2\0`.
- Clear structural separation between verifiable integrity fields (`sha256`, `byteLength`, `signature`) and self-declared fields (`declaration`, `relationships`, `declaredCreatedAt`).

## 7. Performance Implications
JSON parsing and JCS canonicalization for manifests up to `2 MiB` (`<= 500` assets) execute in `< 10 ms` in JS/Workers.

## 8. Decision
**Adopt Alternative D: Hybrid `chm-mpm-manifest` v1.0 (`.chmproj.json`) with RFC 8785 JCS canonicalization and optional `CHM-MPM-MANIFEST1\0` Ed25519 signing.**

## 9. Consequences
- Phase 3 must deliver `tests/vectors/mpm-manifest-v1-vectors.json` and an independent CLI verifier in Phase 7.
- Core proofs referenced in `chmProofRefs[]` are never altered or re-signed.

## 10. Open Questions
- Preferred canonical file extension: `.chmproj.json` vs `.chmmpm.json` vs `.chm-manifest.json`.
- Whether deterministic RFC 8949 CBOR binary export should be offered as an optional compact secondary encoding in v1.1+.
