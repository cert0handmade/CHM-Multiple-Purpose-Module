# Video Viewer Specification (`viewer-video`)

**Status:** Design Specification (Phase 0)  
**Parent Spec:** [Media Viewer Master Spec](./MEDIA-VIEWER-SPEC.md)

---

## 1. Playback Architecture: `HTMLMediaElement` vs. MediaSource API (MSE)

| Criterion | `HTMLMediaElement` (`<video src="blob:">`) | MediaSource API (`MSE`) |
| --- | --- | --- |
| **Local File Support** | Native zero-copy streaming via `URL.createObjectURL(file)`. Browser handles seeking & buffering directly from disk. | Requires reading chunks in JS, demuxing/remuxing to fragmented MP4 (fMP4) or WebM clusters, and managing `SourceBuffer` quotas. |
| **Browser & iOS Support** | Universal across Desktop Chromium, Firefox, Safari, iPadOS, iOS Safari, Android. | **Not supported on iPhone Safari** (`ManagedMediaSource` only on iOS 17.1+ with strict fMP4 constraints). |
| **Memory Overhead** | Very low; browser manages decoded frame ring buffer natively. | High JS heap & `SourceBuffer` quota pressure. |
| **Dependency Footprint** | `0 B` (built into every browser). | Requires heavy JS/WASM demuxer/remuxer (e.g., mp4box.js). |
| **Verdict** | **SELECTED** | **REJECTED for local file viewing** |

**No Transcoding Server / No Upload:** All playback occurs 100% locally via `HTMLMediaElement`. Unsupported codecs display a clear local compatibility diagnostic rather than prompting an upload or server transcode.

---

## 2. Formats & Codec Compatibility Matrix

| Container | Video / Audio Codecs | Desktop Chrome/Edge | Firefox | Safari (macOS/iOS) |
| --- | --- | --- | --- | --- |
| **MP4 (`.mp4`)** | H.264 (AVC) + AAC | Supported | Supported | Supported (Baseline/Main/High) |
| **MP4 (`.mp4`)** | H.265 (HEVC) + AAC | Hardware-dependent | Limited/OS-dependent | Supported |
| **MP4 (`.mp4`)** | AV1 + Opus/AAC | Supported | Supported | Safari 17+ (hardware/software dependent) |
| **WebM (`.webm`)** | VP9 + Opus | Supported | Supported | macOS Safari 14.1+ / iOS 17.4+ (VP9 partial on older iOS) |
| **WebM (`.webm`)** | VP8 + Vorbis/Opus | Supported | Supported | Limited on iOS Safari |
| **WebM (`.webm`)** | AV1 + Opus | Supported | Supported | Safari 17+ (limited) |

Before mounting playback, CHM-MPM checks container magic bytes (`ftyp` for MP4, EBML `webm` for WebM) and optionally probes `MediaCapabilities` / `video.canPlayType()` to warn cleanly if the browser lacks a codec.

---

## 3. Required Capabilities

- **Playback Controls:** Play / Pause, Seek bar with timestamp (`HH:MM:SS.ms`), Volume / Mute, Playback Speed (`0.25×`, `0.5×`, `1×`, `1.25×`, `1.5×`, `2×`), Fullscreen, Picture-in-Picture (where supported).
- **Technical Metadata Display:**
  - Duration (`video.duration`), natural resolution (`videoWidth × videoHeight`), aspect ratio.
  - File size (`byteLength`) and detected container MIME (`video/mp4` or `video/webm`).
  - Codec info where available (extracted via lightweight pure-TS header inspection of MP4 `avc1`/`hvc1`/`av01`/`mp4a` boxes or WebM `CodecID` elements — zero full-file read, reads only header/moov metadata atoms).
- **Poster Frame Preview:**
  - Generates a local poster preview by seeking a detached/muted `<video>` (or current paused frame) and capturing a bounded thumbnail (`<= 640px` wide) onto `<canvas>` — strictly in RAM, never uploaded, never mutating the video file.
- **Audio Safety:** Video loads **muted or paused** by default (never auto-plays with sound).

---

## 4. Incremental Streaming SHA-256 Verification (Zero Full-File RAM Load)

Video files routinely range from `100 MiB` to `2+ GiB`. Loading a `1.5 GiB` MP4 into an `ArrayBuffer` for `crypto.subtle.digest()` would crash most browser tabs.

**CHM-MPM Solution (Aligned with CHM Core `sha256Streamed`):**
- Executes inside a dedicated **Web Worker** using incremental `@noble/hashes/sha2.js` (`sha256.create()`).
- Reads `File.slice(offset, offset + 2_097_152).arrayBuffer()` (`2 MiB` chunks) sequentially, feeds each chunk to `hasher.update(chunk)`, and immediately releases the chunk reference for GC.
- Peak RAM usage for hashing a `2 GiB` video: **`~4–8 MiB`**.
- Supports `AbortSignal` cancellation (e.g., if user switches files mid-hash) and throttled progress events (`~10 Hz`) to the UI.
- **Default Streaming Hash Cap:** `2 GiB` (configurable up to `4 GiB` with user warning about hashing duration on mobile CPUs).

---

## 5. Critical CSP Compatibility Requirement

> **Audit Finding (`hand-drawing-art-DRM-Toolkit/public/_headers`):** Certified Handmade Core's current production CSP omits `media-src`, so `media-src` falls back to `default-src 'self'`. That **blocks `<video src="blob:...">`**.

- **Standalone CHM-MPM Deployment:** MUST set `media-src 'self' blob:;` in its CSP headers.
- **Core Integration (Phase 6):** Either run Video Viewer on CHM-MPM's separate origin, OR propose a dedicated, reviewed CSP addition (`media-src 'self' blob:`) to CHM Core before embedding `<video>`.
- **Lifecycle:** `video.pause()`, `video.removeAttribute('src')`, `video.load()`, and `URL.revokeObjectURL(url)` MUST all run on unmount/file-switch to immediately release OS media decoder handles.
