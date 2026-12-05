# Security & Threat Model — CHM Multiple Purpose Module

**Status:** Design Specification (Phase 0)  
**ADR Referenced:** [ADR-008](./adr/ADR-008-security.md)

---

## 1. Security Posture & Assets Protected

CHM-MPM processes **untrusted local files** (photos, animated images, videos, 3D models, and imported JSON manifests) inside a user's browser. Even though files are local, they frequently originate from untrusted third parties (clients, stock libraries, downloaded assets, or proofs sent for verification).

**Protected Assets:**
1. User's browser stability and device responsiveness (availability against OOM/GPU hang).
2. User's privacy (EXIF GPS/device metadata, local filenames, IP address — zero unsolicited network egress).
3. Cryptographic integrity of displayed verification results (no spoofing "Verified" for self-declared or mismatched data).
4. Complete isolation from CHM Core's Ed25519 private keys (`keyStore` / IndexedDB).

---

## 2. Threat Matrix & Mitigations

### 2.1 Untrusted Media Files

| Threat | Attack Vector | Mitigation |
| --- | --- | --- |
| **Decompression Bombs** | 1×1 PNG with multi-GB zlib `IDAT`, oversized WebP/JPEG dimensions, billion-laughs SVG | Pre-flight header dimension sniffing (`<= 8192 px`, `<= 32 MP`, `<= 128 MiB` RGBA8) + streaming `fflate` `Unzlib` bound before decode; SVG capped at `10 MiB` and scanned for `<!ENTITY`. |
| **Malformed Media Headers / Parser Crashes** | Truncated MP4/WebM, corrupted GIF/APNG chunks, invalid GLB chunk lengths | Strict bounds-checked `DataView` parsing inside Web Worker; `try/catch` + worker decode deadline (`90s` max, `5s` per animation frame); fail closed to `MALFORMED_MEDIA`. |
| **Malicious SVG (XSS / SSRF)** | `<script>`, `onload=`, `<foreignObject>`, `<image href="https://tracker.evil/">` | **Never inline SVG in DOM.** Render strictly via `<img src="blob:...">` (scripts & external fetches disabled by HTML5 spec) + pre-flight static scan warning. |
| **Malformed / Hostile GLB & glTF** | Million-triangle GPU DoS, 16K textures, external `https://` texture URI IP leak, remote Draco WASM fetch | Custom `THREE.LoadingManager` **hard-blocks all non-local URIs**; pre-flight GLB JSON inspection caps triangles (`500k`), nodes (`4096`), meshes (`1024`), textures (`16`), and texture size (`4096px`/`2048px` mobile); `webglcontextlost` recovery. |
| **Memory & CPU Exhaustion** | Eagerly decoding 1000-frame APNG, loading 2 GiB MP4 into `ArrayBuffer` for hashing | Zero eager animation decode (LRU cache `<= 64 MiB` with `VideoFrame.close()`); `2 MiB` chunked `File.slice()` streaming SHA-256 in Worker; on-demand 3D rendering. |

### 2.2 Browser Security

| Threat | Attack Vector | Mitigation |
| --- | --- | --- |
| **XSS / DOM Injection** | Malicious `filename`, EXIF `ImageDescription`, glTF material name, or manifest `notes` | Render all untrusted strings strictly as React text nodes (never `dangerouslySetInnerHTML`, never `innerHTML`); sanitize/reject control chars and RTL override characters (`U+202E`) in filenames. |
| **Blob / Object URL Leaks** | Switching files repeatedly leaks GBs of browser memory | Centralized `ResourceLifecycleManager` tracks every `URL.createObjectURL()` and revokes on file switch, unmount, and `pagehide`. |
| **CSP Incompatibility & Egress** | Silent CDN script loads, unexpected `fetch()` calls, `<video src="blob:">` blocked | Standalone CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self'; connect-src 'self' blob:; object-src 'none'; frame-ancestors 'none';`. Zero external CDN dependencies. |
| **Prototype Pollution** | Imported `.chmproj.json` with `__proto__` / `constructor` keys | Schema validator strips/rejects forbidden keys and uses `Object.create(null)` / `Map` for ID lookups. |

### 2.3 Cryptographic Security

| Threat | Attack Vector | Mitigation |
| --- | --- | --- |
| **Hash Substitution / Asset Substitution** | Attacker swaps `final.png` with an altered image while keeping the same filename | Matching is strictly by `(sha256, byteLength)`; filename is never trusted as identity. |
| **Manifest Tampering** | Modifying edges or `declaration` in a signed `.chmproj.json` | Ed25519 signature verifies over `CHM-MPM-MANIFEST1\0 || JCS(unsignedPayload)`; any 1-byte change fails verification immediately. |
| **Cross-Protocol Signature Replay** | Replaying a CHM Core `CHM1\0` or `.chmevidence` signature as an MPM manifest signature (or vice versa) | Strictly disjoint domain separation prefix `CHM-MPM-MANIFEST1\0` + strict Ed25519 canonical R/S (`zip215: false`). |
| **Public-Key Confusion** | Claiming `creator.publicKeyHex` belongs to Artist A while signing with Key B | Verifier enforces `signature.publicKeyHex === creator.publicKeyHex` (when both present) and displays the verified `CHM-XXXX-XXXX-XXXX-XXXX` fingerprint prominently. |
| **Untrusted Creator Declarations** | Treating a valid signature as proof that an image was hand-drawn or photographed | UI uses distinct visual badges: **"Cryptographically Verified"** (hashes, signatures) vs **"Creator-Declared"** (relationships, creation method, timestamps). |
| **Private Key Exposure** | Bug in Three.js or media parser attempting to read CHM Core keys | Strict repository & storage boundary: MPM never touches `certified-handmade-store` IndexedDB and never receives private keys. |

### 2.4 Privacy Threats

| Threat | Mitigation |
| --- | --- |
| **EXIF GPS & Camera Serial Disclosure** | Warn user when GPS/location tags are detected; exclude EXIF from `.chmproj.json` exports by default; never mutate source bytes silently. |
| **Original Filename / Path Disclosure** | Never record full local OS paths; allow users to alias/redact filenames in `.chmproj.json` (verification relies on `sha256` + `byteLength`). |
| **Accidental Upload / Network Leakage** | Zero upload endpoints exist; standalone viewer operates with `connect-src 'self' blob:` (zero remote network requests). |
| **Persistent Browser Storage Leakage** | Ephemeral RAM session by default; IndexedDB workspace persistence (`chm-mpm-workspace-v1`) is opt-in with a one-click **"Clear Local Workspace"** control. |
