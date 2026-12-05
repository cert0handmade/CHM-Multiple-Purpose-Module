# Performance & Low-Spec Hardware Engineering

**Status:** Design Specification (Phase 0)  
**ADR Referenced:** [ADR-009](./adr/ADR-009-dependency-isolation.md)

---

## 1. Performance Objectives

CHM-MPM must remain fast, responsive, and memory-safe on low-spec laptops, older Android phones, iPhones, and iPads — and must add **zero bytes** to Certified Handmade Core's initial bundle.

---

## 2. Bundle Isolation & Lazy Loading Budgets

| Chunk / Subsystem | Load Trigger | Target Gzipped Budget |
| --- | --- | --- |
| **CHM Core Impact (Default)** | Core initial load | **`0 B`** (zero mandatory dependency) |
| **MPM Shell + Domain Core (`core`, `graph`, `manifest`)** | Opening standalone MPM app | `<= 45 KiB` gzipped |
| **Streaming SHA-256 Worker (`@noble/hashes/sha2.js`)** | First file dropped | `<= 12 KiB` gzipped (separate worker chunk) |
| **Photo Viewer (`viewer-photo`)** | Opening JPEG/PNG/WebP/AVIF/BMP/SVG | `<= 20 KiB` gzipped (+ optional EXIF parser `<= 15 KiB` lazy on metadata expand) |
| **Animation Viewer (`viewer-animation`)** | Opening GIF/APNG/Anim WebP | `<= 15 KiB` gzipped |
| **Video Viewer (`viewer-video`)** | Opening MP4/WebM | `<= 15 KiB` gzipped (native `<video>`) |
| **3D Model Viewer (`viewer-3d` + Three.js)** | **ONLY** when user opens `.glb`/`.gltf` | `<= 185 KiB` gzipped (strictly isolated dynamic `import()`) |

**Strict Cross-Viewer Isolation Rule:**
- Opening a photo MUST NEVER download or parse Three.js or video code.
- Opening a video MUST NEVER initialize WebGL or animation frame caches.
- Opening a 3D model MUST NOT initialize video/EXIF modules.

---

## 3. Off-Main-Thread Processing (Web Workers)

To keep the UI at 60fps and prevent browser "Page Unresponsive" dialogs:
1. **Streaming SHA-256 Worker:** Computes hashes in `2 MiB` `File.slice()` chunks off the main thread, yielding cleanly and supporting instant `AbortController` cancellation.
2. **Header / Metadata / Manifest Parser Worker:** Runs magic-byte sniffing, PNG `IDAT` pre-inflate bounds checks, GIF/APNG/WebP frame-header scans, EXIF IFD parsing, and GLB JSON structural validation off the main thread.
3. **Transferable Buffers:** Use `Transferable` `ArrayBuffer`s where applicable to avoid structured-clone memory spikes.

---

## 4. Memory-Efficient Rendering & Low-Power Modes

- **Mobile GPU & RAM Safeguards:**
  - Automatically detect constrained environments (`navigator.deviceMemory <= 4`, `navigator.hardwareConcurrency <= 4`, or mobile Safari UA) and enable tighter defaults (`35 MiB` 3D cap, `2048 px` max 3D texture, `24 MiB` animation frame cache, `dpr <= 1.5`).
  - Provide an explicit **Low-Power / Lite Mode** toggle (consistent with CHM Core's Lite Mode) that caps WebGL DPR to `1`, disables shadows/antialiasing in 3D, disables animated transitions, and pauses animated images on Frame 0.
- **On-Demand 3D Rendering:** Three.js renders only when the camera moves, a control changes, or an animation clip is actively playing — zero idle GPU drain.
- **Reduced Motion (`prefers-reduced-motion: reduce`):** Automatically pauses GIF/APNG/WebP on Frame 0, disables 3D auto-orbit/spring animations, and removes UI transition motion.

---

## 5. Offline & Slow-Network Resilience

- **100% Local File Usability Offline:** Once the static PWA shell is cached, opening, viewing, hashing, linking assets, and exporting/verifying `.chmproj.json` manifests work with **zero internet connection**.
- **Low-Bandwidth Precaching:** Mirroring CHM Core's `src/sw.ts` (`isSwLowBandwidth()`), Service Worker precaches only the lightweight app shell on `saveData` / `2g` connections; `viewer-3d` is cached on-demand only if the user explicitly opens a 3D model.
