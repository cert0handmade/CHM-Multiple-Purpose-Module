# Browser, Platform & Protocol Compatibility Matrix

**Status:** Design Specification (Phase 0)  
**ADR Referenced:** [ADR-010](./adr/ADR-010-versioning.md)

---

## 1. Browser & Device Compatibility Matrix

| Capability | Desktop Chromium (Chrome/Edge) | Desktop Firefox | Desktop Safari (macOS) | iPad Safari (iPadOS) | iPhone Safari (iOS) | Android Chrome / Firefox |
| --- | --- | --- | --- | --- | --- | --- |
| **Photo Viewer (JPEG/PNG/WebP/BMP/GIF)** | Full | Full | Full | Full | Full | Full |
| **Photo Viewer (AVIF)** | Full (v85+) | Full (v93+) | Full (v16.4+) | Full (iPadOS 16.4+) | Full (iOS 16.4+) | Full |
| **Photo Viewer (Sandboxed SVG via `<img>`)** | Full | Full | Full | Full | Full | Full |
| **Animation Playback (GIF/APNG/Anim WebP)** | Full | Full | Full | Full | Full | Full |
| **Animation Frame-Stepping (`ImageDecoder`)** | Full | **Fallback** (native pause snapshot; `ImageDecoder` limited/behind flag) | Partial (Safari 17.4+ progressive) | Partial (iPadOS 17.4+) | Partial (iOS 17.4+) | Full (Chrome) / Fallback (FF) |
| **Video Viewer (MP4 H.264/AAC)** | Full | Full | Full | Full | Full | Full |
| **Video Viewer (WebM VP9/Opus)** | Full | Full | Safari 14.1+ | iPadOS 17.4+ (partial older) | iOS 17.4+ (partial older) | Full |
| **3D Model Viewer (GLB/glTF WebGL2)** | Full | Full | Full | Full (tighter RAM/tex caps) | Full (tighter RAM/tex caps) | Full (tighter RAM/tex caps) |
| **Streaming SHA-256 Worker (`File.slice`)** | Full | Full | Full | Full | Full | Full |
| **IndexedDB Opt-In Workspace** | Full | Full | Full (7-day eviction if unused unless PWA installed) | Full (eviction caveats) | Full (eviction caveats) | Full |
| **File System Access API (`showDirectoryPicker`)** | Full | **Not supported** (graceful `<input type="file" multiple>` fallback) | **Not supported** (OPFS only; graceful file picker fallback) | **Not supported** | **Not supported** | **Not supported** |
| **Offline PWA Service Worker** | Full | Full | Full | Full | Full | Full |

> **Design Rule:** CHM-MPM MUST NEVER claim unsupported browser capabilities. Every progressive enhancement (`ImageDecoder`, `File System Access API`, `AVIF`, `WebM VP9` on older iOS) is feature-detected at runtime with a clean, honest fallback.

---

## 2. Certified Handmade Core Protocol Compatibility

| CHM Core Protocol / Artifact | CHM-MPM Support | How Handled |
| --- | --- | --- |
| **CBOR Proof v1 (`CHM1\0`)** | Read-only reference & verification via `chm-adapter` | Unmodified; verified through Core public verifier. |
| **CBOR Proof v2 (`CHM1\0` + `qrMask`)** | Read-only reference & verification via `chm-adapter` | Unmodified; verified through Core public verifier. |
| **CBOR Proof v3 Compact (`CHM3\0` + `evidenceHashes`)** | Read-only reference, verification & `evidenceHashes` matching | Matching `(sha256, byteLength)` highlights covered nodes in MPM DAG. |
| **`.chmevidence` v1 (`CHM-EVIDENCE1\0`)** | Read-only verification + zero-change interop | MPM `.chmproj.json` can be hashed as an opaque `category: 'other'` entry inside `.chmevidence`. |
| **JSON Native Project Proof v2 (`CHM-PROOF-V2\0`)** | Read-only reference via `chmProofRefs` | `protocol: "chm-proof-json-v2"`. |
| **Future Unknown Core Versions (e.g., v4)** | Graceful degradation | Returns `unsupported-protocol-version`; local media viewing & MPM DAG remain fully usable. |

---

## 3. Versioning Policy

- **Packages / Library API:** Strict SemVer 2.0.0 (`MAJOR.MINOR.PATCH`).
- **Manifest Format (`chm-mpm-manifest`):** Independent `schemaVersion` (`"1.0"`, `"1.1"`, `"2.0"`):
  - Minor bump (`1.x`): strictly additive optional fields; v1.0 unsigned readers ignore unknown optional fields gracefully; signed verification always hashes exact canonical JSON bytes.
  - Major bump (`2.0`): breaking structural or signing changes; requires a new domain separation prefix (`CHM-MPM-MANIFEST2\0`) and formal ADR.
