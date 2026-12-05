# 3D Model Viewer Specification (`viewer-3d`)

**Status:** Design Specification (Phase 0)  
**Parent Spec:** [Media Viewer Master Spec](./MEDIA-VIEWER-SPEC.md)  
**ADR Referenced:** [ADR-003](./adr/ADR-003-viewer-technologies.md), [ADR-008](./adr/ADR-008-security.md), [ADR-009](./adr/ADR-009-dependency-isolation.md)

---

## 1. Format Policy & Blender `.blend` Clarification

- **Primary Interchange Formats (Tier 1):**
  - **GLB (`.glb`, Binary glTF 2.0)** — **Strongly Preferred.** Self-contained single file embedding geometry, materials, animations, and textures.
  - **glTF (`.gltf`, JSON glTF 2.0)** — Supported **only** when self-contained (embedded `data:` URIs) or when all referenced local `.bin`/texture files are explicitly supplied by the user in the same local selection/directory.
- **Blender `.blend` Files (Explicit Policy):**
  - **CHM-MPM DOES NOT render `.blend` files in the browser.** `.blend` is a complex, version-dependent internal memory-dump format of Blender's DNA structures and cannot be safely or faithfully rendered in a lightweight browser viewer.
  - **Recommended Provenance Workflow:** Keep `character.blend` as a **hashed source asset** (`source-only`) in the Asset Relationship DAG, export `character.glb` as the viewable interchange asset, and record the explicit relationship:
    `character.blend` —(`exported-as`)→ `character.glb` —(`rendered-from`)→ `character-render.png`.
- **Optional Formats (`.obj`, `.stl`, `.fbx`, `.usd`):** Deferred out of Phase 4 unless a compelling technical need arises; glTF 2.0 / GLB is the open, royalty-free Khronos standard.

---

## 2. WebGL Engine Evaluation & Selection

| Criterion | **Three.js (`three` + `GLTFLoader` + `OrbitControls`)** | Google `<model-viewer>` | Babylon.js |
| --- | --- | --- | --- |
| **License** | **MIT** | Apache-2.0 | Apache-2.0 |
| **Gzipped Bundle Size (Lazy Chunk)** | ~150–180 KiB (tree-shaken core + GLTFLoader + OrbitControls) | ~220–260 KiB (bundles Three.js + Web Component shell) | ~450+ KiB |
| **Security & URI Interception** | **Full control** via custom `THREE.LoadingManager.setURLModifier()` to hard-block all remote fetches | Harder to intercept/audit internal URL fetches & external HDR/Draco defaults | Full control, but much larger attack surface |
| **Inspection Capabilities** | Direct access to scene graph, wireframe toggle, triangle/vertex counts, material/texture list, `AnimationMixer` | Limited inspection APIs (primarily showcase-oriented) | Full access |
| **Zero-CDN / Offline** | 100% self-bundled, zero default CDN calls | Defaults often reference CDN decoders unless overridden | Self-bundled, heavy |
| **Verdict** | **SELECTED** | Rejected (less security & inspection control) | Rejected (excessive bundle weight) |

**Strict Isolation Invariant:** Three.js MUST live exclusively inside `viewer-3d` and MUST be loaded **only** via dynamic `import()` when a user opens a `.glb`/`.gltf` file. It MUST NEVER appear in the initial bundle of CHM-MPM or anywhere in CHM Core.

---

## 3. Required Capabilities

- **Camera & Navigation:**
  - `OrbitControls` with damping, touch pinch-zoom, two-finger pan, one-finger orbit, Reset Camera (auto-framed to model bounding box), Fullscreen.
- **Scene & Visual Controls:**
  - Lighting presets (Neutral Studio, Soft Daylight, High-Contrast Rim, Flat/Unlit) using procedural/local lights (zero remote HDRI fetches).
  - Background presets (Theme-matched, Dark Neutral, Light Neutral, Transparent/Checkerboard).
  - Wireframe overlay toggle (safe non-destructive material flag or clone).
- **Model Inspection Panel:**
  - Bounding box dimensions (`X × Y × Z` in glTF meters).
  - Mesh count, total triangles (polygons), total vertices.
  - Material list (name, PBR type, metallic/roughness, double-sided, alpha mode).
  - Embedded texture list (name, MIME, resolution `W × H`, estimated GPU VRAM).
  - Animation clips (list, Play / Pause, clip selector, scrub timeline via `THREE.AnimationMixer`).
- **Integrity Verification:**
  - Streaming `SHA-256` of the raw `.glb` (or `.gltf` + companion `.bin`/textures) computed in Web Worker.

---

## 4. Untrusted 3D Asset Security Policy

Malformed or adversarial 3D models can trigger browser crashes, GPU driver hangs (TDR), OOM, or SSRF/IP-leakage via external texture URIs.

1. **Zero Automatic Remote Resource Fetching (Hard Block):**
   - Custom `THREE.LoadingManager` rejects **every** URI starting with `http:`, `https:`, `//`, `ftp:`, `file:`, or `ws:`.
   - Only `blob:` URLs explicitly created by CHM-MPM from user-supplied local files and bounded `data:` URIs (`image/png`, `image/jpeg`, `image/webp`, `application/octet-stream`) are permitted.
   - Blocked external URIs are reported cleanly in the UI (`SECURITY_BLOCKED`: "External resource references are disabled for privacy and security").
2. **Pre-Flight GLB/glTF Structural Validation (Before WebGL Upload):**
   - Parse the GLB binary header (`magic === 0x46546C67`, `version === 2`, `length === file.size`) and JSON chunk **before** passing bytes to `GLTFLoader`.
   - Enforce safe defaults:
     - Max file size: `100 MiB` (desktop) / `35 MiB` (mobile).
     - Max JSON chunk size: `16 MiB`.
     - Max nodes: `4,096`; max meshes: `1,024`; max total triangles: `500,000` (warn at `> 150,000`).
     - Max textures: `16`; max texture dimension: `4096 × 4096` (desktop) / `2048 × 2048` (mobile).
     - Reject unsupported/risky extensions requiring remote WASM decoders (e.g., `KHR_draco_mesh_compression` or `KHR_texture_basisu` are rejected cleanly unless self-hosted local WASM decoders are explicitly bundled and enabled).
3. **WebGL Context Loss & Low-Power Mode:**
   - Listen to `webglcontextlost` and `webglcontextrestored`; render a friendly recovery state instead of a blank black canvas.
   - **On-Demand Rendering:** In static (non-animated) scenes, render frames **only** on camera movement, resize, or control change (not a permanent 60fps `requestAnimationFrame` loop), dramatically saving battery and mobile GPU heat.
   - Cap `devicePixelRatio` at `Math.min(window.devicePixelRatio, lowPowerMode ? 1 : 2)`.
   - On unmount: traverse scene, dispose every `BufferGeometry`, `Material`, and `Texture`, call `renderer.dispose()`, and release the WebGL context.
