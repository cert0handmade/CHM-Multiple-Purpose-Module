# ADR-006: CHM Core Integration Contract

**Status:** Proposed (Phase 0 Design)  
**Date:** 2026-12-05

## 1. Context
Certified Handmade Core (`hand-drawing-art-DRM-Toolkit` v1.6.0) owns Ed25519 key custody, Protocol v1/v2/v3, `.chmevidence`, and the Proof Vault. Its `package.json` is currently `"private": true` with no library `exports`, and `evidenceExtension.ts` imports `../storage/keyStore`. CHM-MPM must integrate optionally without duplicating Core crypto or ever touching Core private keys.

## 2. Problem
How should CHM-MPM verify referenced CHM proofs and optionally request manifest signatures from a CHM Core host while maintaining strict security and zero mandatory coupling?

## 3. Available Alternatives
- **A. Direct Internal Imports / Shared IndexedDB:** Violates repository separation and exposes Core's `certified-handmade-store` private-key boundary.
- **B. Duplicate Core CBOR/Ed25519 Implementation in MPM:** High drift risk; violates single source of truth.
- **C. Formal Adapter Interface (`ChmIntegrationAdapter`) (Selected):** MPM defines a minimal, versioned TypeScript port (`verifyProof`, `verifyEd25519`, `computeFingerprint`, optional `requestSignature` callback). Standalone MPM works with `adapter = null`; integrated hosts inject an implementation.

## 4. Advantages
- Private keys **never** leave Core (`requestSignature` returns only `{ publicKey32, signature64 }` after explicit user consent in Core).
- Cleanly decouples MPM from Core's internal file paths and IndexedDB schema.
- Allows independent testing using mocked adapters and frozen golden vectors from `tests/vectors/protocol-vectors.json`.

## 5. Disadvantages
- Requires a small future Core RFC in Phase 6 if Core wants to expose a pure, IndexedDB-free verification export surface (removing `evidenceExtension.ts`'s top-level `keyStore` import).

## 6. Security Implications
Prevents untrusted media parsers in MPM from ever accessing Core's Web Crypto `CryptoKey`s, encrypted seeds, or Vault passphrases.

## 7. Performance Implications
Zero runtime overhead when running standalone; strictly lazy-loaded when running inside an integrated host.

## 8. Decision
**Adopt Alternative C: `ChmIntegrationAdapter` (`contractVersion: "1.0.0"`) with strictly read-only verification and an optional opaque `requestSignature` host port.**

## 9. Consequences
- CHM-MPM never reads `certified-handmade-store` IndexedDB.
- Unsupported future Core protocol versions return `unsupported-protocol-version` gracefully.

## 10. Open Questions
- Whether Core maintainers prefer: (a) a separate pure-TS `@chm/verify-core` package shared by Core and MPM, or (b) keeping Core verification strictly inside Core and linking to standalone MPM (`mpm.certified-handmade.com`) via portable file handoff.
- Whether Core will add `media-src 'self' blob:` to `public/_headers` if Video Viewer is ever embedded on the same origin.
