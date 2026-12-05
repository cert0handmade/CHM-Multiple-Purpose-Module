# Licensing & Dependency Audit

**Status:** Design Specification (Phase 0 — Pre-Installation Evaluation)  
**Project License:** MIT (`CHM-Multiple-Purpose-Module/LICENSE`)  
**Policy:** Permissive licenses only (MIT, Apache-2.0, BSD-2/3-Clause, ISC). Zero GPL/AGPL/LGPL/proprietary runtime dependencies. Zero runtime CDN dependencies.

---

## 1. Candidate Runtime Dependencies

| Candidate Package | Purpose / Subsystem | License | Maintenance Status | Est. Size (Gzipped) | Transitive Deps | External Network? | Lazy-Loadable? | Security & Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **`@noble/hashes`** | Streaming SHA-256 (`sha256.create()`) in Web Worker | MIT | Actively maintained (audited by Cure53, already used in CHM Core v1.6.0) | ~6–10 KiB (tree-shaken `sha2.js`) | 0 | No | Yes (Worker chunk) | **APPROVED** — Audited, zero deps, matches Core. |
| **`@noble/ed25519`** | Optional standalone Ed25519 signature verification (`zip215: false`) | MIT | Actively maintained (audited, already used in CHM Core v1.6.0) | ~5 KiB | 0 (`@noble/hashes` peer/explicit) | No | Yes (verify-only chunk) | **APPROVED (Verify-Only)** — Used only when standalone MPM verifies a signed `.chmproj.json` without Core host. |
| **`fflate`** | Bounded streaming PNG `Unzlib` pre-flight bomb guard | MIT | Actively maintained (already used in CHM Core v1.6.0) | ~8 KiB (tree-shaken `Unzlib`) | 0 | No | Yes (Worker chunk) | **APPROVED** — Proven in Core's `pngCodec.ts`. |
| **`three`** (`three` + `three/examples/jsm/loaders/GLTFLoader.js` + `OrbitControls`) | 3D GLB/glTF WebGL rendering (`viewer-3d`) | MIT | Very active, industry standard | ~150–180 KiB (tree-shaken) | 0 | **No** (when external URIs & CDN decoders are blocked) | **MANDATORY** (isolated dynamic `import()`) | **APPROVED (Strictly Isolated)** — Must NEVER enter initial bundle or Core. |
| **`exifr`** (or minimal custom pure-TS IFD reader) | Read-only EXIF / ICC description parsing (`viewer-photo`) | MIT | Mature / low-churn | ~12–15 KiB (`mini`/`lite` build) | 0 | No | Yes (on metadata panel open) | **CONDITIONAL** — Evaluate minimal custom pure-TS EXIF/ICC parser vs `exifr` lite in Phase 2 to minimize attack surface. |
| **`lucide-react`** | UI icons (reference standalone app only) | ISC | Very active (already used in CHM Core v1.6.0) | Tree-shaken (~3–5 KiB) | 0 | No | Yes | **APPROVED (Standalone App UI only)** — Not in pure TS domain packages. |
| **`react` / `react-dom`** | Reference standalone app UI | MIT | Active (v19, matches Core) | Peer dep in UI adapters | Minimal | No | N/A | **APPROVED (UI layer only)** — Domain packages (`core`, `graph`, `manifest`) remain framework-agnostic. |

---

## 2. Rejected / Deferred Candidates

| Candidate | License | Reason for Rejection / Deferral |
| --- | --- | --- |
| **`@google/model-viewer`** | Apache-2.0 | Heavier wrapper around Three.js; less granular security control over `LoadingManager` URI blocking and mesh/material inspection. |
| **`@babylonjs/core`** | Apache-2.0 | Excessive bundle size (~450+ KiB gzipped) for a lightweight provenance viewer. |
| **`ffmpeg.wasm`** | MIT / LGPL / GPL (codec builds) | Massive WASM payload (25+ MiB), requires `COOP`/`COEP` (`SharedArrayBuffer`) which breaks Core's GIS OAuth popup (`same-origin-allow-popups`), and GPL/LGPL codec licensing hazards. |
| **`mp4box.js`** | BSD-3-Clause | Unnecessary since `HTMLMediaElement` plays local MP4/WebM natively. |
| **`utif2` (TIFF decoder)** | MIT | Deferred until Phase 2+ only if real user demand justifies extra parser surface; TIFF works as `source-only` hashable asset by default. |
| **`canonicalize` (RFC 8785 JCS)** | Apache-2.0 | Small (~1 KiB) or implement ~60-line auditable RFC 8785 JCS serializer directly with full RFC test vectors (zero extra dependency). |

---

## 3. Supply-Chain Hygiene Requirements

- Lockfile (`package-lock.json`) committed and installed via `npm ci` in CI.
- `npm audit --omit=dev` and Dependabot enabled from Phase 1.
- Zero `postinstall` script execution required by runtime dependencies.
- Maintain a `THIRD_PARTY_LICENSES.md` mirroring CHM Core's practice.
