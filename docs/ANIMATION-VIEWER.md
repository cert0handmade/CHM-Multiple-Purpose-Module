# Animated Image Viewer Specification (`viewer-animation`)

**Status:** Design Specification (Phase 0)  
**Parent Spec:** [Media Viewer Master Spec](./MEDIA-VIEWER-SPEC.md)

---

## 1. Supported Formats

| Format | Detection | Playback Strategy | Frame-by-Frame Stepping |
| --- | --- | --- | --- |
| **GIF (GIF87a / GIF89a)** | Magic `GIF87a`/`GIF89a` + `> 1` Image Descriptor | Tier A: Native `<img>` for low-RAM playback; Tier B: `ImageDecoder` (WebCodecs) when paused/stepping | Supported on browsers with `ImageDecoder`; graceful play/pause fallback via canvas snapshot on browsers without `ImageDecoder`. |
| **APNG** | PNG signature + `acTL` chunk (`num_frames > 1`) before `IDAT` | Tier A: Native `<img>`; Tier B: `ImageDecoder` (`image/png`) | Supported where `ImageDecoder` supports `image/png` (Chromium/Safari 17.4+); metadata always parsed in pure TS from `acTL`/`fcTL`. |
| **Animated WebP** | `RIFF....WEBP` + `VP8X` anim bit + `ANIM` chunk | Tier A: Native `<img>`; Tier B: `ImageDecoder` (`image/webp`) | Supported where `ImageDecoder` supports `image/webp`; metadata always parsed in pure TS from `ANIM`/`ANMF`. |

---

## 2. Architecture: Zero-Eager-Decode Design

A common bug in web animation viewers is decoding every frame of a GIF/APNG/WebP into an array of `ImageData` or `Canvas` objects on load. A 500-frame `1920×1080` APNG would consume `500 × 1920 × 1080 × 4 ≈ 4.15 GiB` of RAM and immediately crash mobile Safari or Chrome.

**CHM-MPM prohibits eager full-frame decoding.** Instead, it uses a two-stage architecture:

1. **Stage 1 — Lightweight Binary Header & Metadata Parser (Web Worker, zero pixel decode):**
   - Scans only structural chunks (`GIF` Graphic Control Extensions + Netscape `2.0` loop block; `APNG` `acTL` + `fcTL` delay numerators/denominators; `WebP` `ANIM` + `ANMF` durations) to extract:
     - Canvas dimensions (`width × height`)
     - Exact frame count (capped at `MAX_ANIMATION_FRAMES_SCAN = 5000`)
     - Total duration (ms) and average/min/max FPS
     - Loop count (`0 = infinite`, `N = finite loops`)
   - Memory footprint: `< 1 MiB` regardless of frame count.
2. **Stage 2 — On-Demand Playback & Bounded Frame Cache:**
   - **Normal Playback Mode:** Uses native browser `<img>` (or streaming `ImageDecoder` decode of only the *current* frame, immediately calling `frame.close()` after drawing to `<canvas>`).
   - **Paused / Frame-Stepping Mode:** When the user pauses or steps frame-by-frame (`Prev Frame` / `Next Frame` / timeline scrub), uses `ImageDecoder.decode({ frameIndex })` on demand with a strict **LRU cache capped at `<= 64 MiB` total decoded RGBA bytes** (typically `<= 8` frames at 1080p), explicitly calling `VideoFrame.close()` on eviction.
   - **Fallback when `ImageDecoder` is unavailable (e.g., older Firefox/Safari):** Native `<img>` playback with Pause implemented by freezing the current frame onto a single `<canvas>` snapshot; frame-stepping controls display an honest capability note rather than crashing or bundling a heavy WASM decoder.

---

## 3. Required Capabilities

- **Playback Controls:** Play / Pause, Restart, Frame Step Backward / Forward (where `ImageDecoder` is available), Playback Speed selector (`0.25×`, `0.5×`, `1×`, `2×` when rendered via `ImageDecoder` canvas; clearly indicates `1×` native lock in fallback mode).
- **Animation Telemetry Panel:**
  - Format (`GIF89a`, `APNG`, `Animated WebP`), dimensions, file size.
  - Frame count, loop count (`Infinite` vs `N loops`), total duration, effective FPS.
  - Original unmodified file `SHA-256` hash.
- **Reduced Motion Compliance:**
  - When `prefers-reduced-motion: reduce` (or MPM Low-Power Mode) is active, animations MUST **load paused on Frame 0** with a prominent "Play Animation" button rather than auto-playing.

---

## 4. Large Animation Safeguards

| Guard | Default Limit | Behavior on Exceed |
| --- | --- | --- |
| Max file size | `50 MiB` | Block decode with clear error; SHA-256 hashing still available. |
| Max frame dimensions | `4096 × 4096` (`<= 16 MP` per frame) | Block canvas frame-stepping; warn user before native render. |
| Max frame count for scrubbing | `1000` frames | Allow native playback; disable random-access scrubbing to avoid decode stalls. |
| Decoded frame cache budget | `64 MiB` (desktop) / `24 MiB` (mobile) | Evict oldest `VideoFrame` via `.close()` immediately. |
| Decode timeout per frame | `5,000 ms` | Abort decode and surface `DECODE_TIMEOUT`. |
