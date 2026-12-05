# ADR-003: Media Viewer Technology Selection

**Status:** Accepted (Phase 0 Design)  
**Date:** 2026-12-05

## 1. Context
CHM-MPM requires four independent local media viewers: Photo, Animated Image, Video, and 3D Model. All viewers must be local-first, MIT-compatible, offline-capable, secure against untrusted files, and lightweight on mobile/low-spec devices.

## 2. Problem
Which browser APIs and open-source libraries should power each media viewer subsystem without introducing heavy dependencies, license conflicts, or security risks?

## 3. Available Alternatives
- **Photo:** Native `createImageBitmap`/`<img>` + pre-flight sniffing (Selected) vs WASM image decoders (`libvips`/ImageMagick WASM — too heavy).
- **Animation:** Native `<img>` + progressive WebCodecs `ImageDecoder` + pure-TS header parsers (Selected) vs eager full-frame JS/WASM GIF/APNG decoders (OOM risk).
- **Video:** Native `HTMLMediaElement` (`<video src="blob:">`) (Selected) vs MediaSource API (`MSE` — poor iPhone Safari support, requires remuxer) vs `ffmpeg.wasm` (25+ MiB, requires `COOP`/`COEP` `SharedArrayBuffer`, GPL/LGPL risks).
- **3D Model:** Three.js (`three` + `GLTFLoader` + `OrbitControls`, MIT) (Selected) vs Google `<model-viewer>` (Apache-2.0, less granular URI-blocking/inspection control) vs Babylon.js (450+ KiB).

## 4. Advantages
- Zero-dependency native playback for Photo, Animation, and Video keeps initial chunks tiny (`<= 20 KiB` gzipped each).
- Three.js (MIT) provides complete programmatic control over `THREE.LoadingManager` (mandatory for blocking external URIs), wireframe, material/texture inspection, polygon counts, and on-demand rendering.
- `HTMLMediaElement` streams multi-GB local MP4/WebM directly from disk across all desktop and mobile browsers.

## 5. Disadvantages
- Native Video codec support varies by OS/browser (e.g., WebM/VP9 on older iOS Safari, HEVC on Firefox).
- WebCodecs `ImageDecoder` frame-stepping is not universally available in Firefox (requires honest fallback to native pause snapshot).
- TIFF is not natively decoded in Chromium/Firefox (deferred as `source-only` by default).

## 6. Security Implications
- Three.js `LoadingManager.setURLModifier()` enforces a hard block on `http:`/`https:`/`//`/`file:` URIs.
- SVG is restricted exclusively to `<img src="blob:">` (never inline DOM).
- Pre-flight header sniffing and PNG `Unzlib` bounds run before browser decode.

## 7. Performance Implications
- Three.js (~150–180 KiB gzipped) is strictly isolated inside a lazy dynamic `import()` chunk loaded ONLY when opening `.glb`/`.gltf`.
- Zero eager animation frame decoding prevents mobile tab crashes.
- On-demand 3D rendering eliminates idle GPU drain.

## 8. Decision
**Adopt:**
1. **Photo:** Native decode + pure-TS pre-flight sniffer + sandboxed `<img src="blob:">` SVG policy.
2. **Animation:** Native playback + progressive `ImageDecoder` (`<= 64 MiB` LRU cache) + pure-TS metadata parsers.
3. **Video:** Native `HTMLMediaElement` (`<video src="blob:">`) + Web Worker streaming SHA-256.
4. **3D:** Strictly lazy-loaded **Three.js (MIT)** + `GLTFLoader` + `OrbitControls` with URI hard-blocking and pre-flight GLB bounds. `.blend` files are hashed as source assets, never rendered in browser.

## 9. Consequences
- Viewers gracefully report unsupported OS codecs or missing `ImageDecoder` rather than faking support or bundling massive WASM polyfills.

## 10. Open Questions
- Whether to use a minimal custom pure-TS EXIF/ICC reader vs `exifr` (`lite` build, MIT) in Phase 2.
- Whether optional lazy-loaded TIFF decoding (`utif2`, MIT) or self-hosted local Draco/KTX2 WASM decoders should ever be added in later phases.
