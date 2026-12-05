# Media Viewer Master Specification

**Status:** Design Specification (Phase 0)  
**Subsystems:** [Photo Viewer](./PHOTO-VIEWER.md) | [Animation Viewer](./ANIMATION-VIEWER.md) | [Video Viewer](./VIDEO-VIEWER.md) | [3D Model Viewer](./3D-VIEWER.md)

---

## 1. Shared Viewer Architecture

All CHM-MPM media viewers implement a common lifecycle and security contract so that:
1. Each viewer is **independently lazy-loaded** via dynamic `import()` and never bundles dependencies of other viewers.
2. Every file passes through the **Untrusted File Intake & Magic-Byte Sniffer** before any viewer is mounted.
3. Original file bytes are **strictly read-only** — never mutated, re-encoded in place, or uploaded.
4. Every viewer registers its `blob:` Object URLs, Web Workers, GPU/WebGL contexts, and `ImageBitmap` instances with a centralized **`ResourceLifecycleManager`** so memory is deterministically freed on file switch or unmount.

---

## 2. Unified Viewer Contract

```ts
export type ViewerKind = 'photo' | 'animation' | 'video' | '3d' | 'source-only';

export interface SniffedMediaInfo {
  detectedMime: string;
  declaredMime: string;
  mimeMismatch: boolean;
  extension: string;
  viewerKind: ViewerKind;
  isAnimated: boolean;
  byteLength: number;
  warnings: string[];
}

export interface IntegrityDigestState {
  status: 'idle' | 'hashing' | 'ready' | 'error' | 'aborted';
  progressBytes: number;
  totalBytes: number;
  sha256Hex?: string;
  error?: string;
}

export interface MediaViewerProps {
  file: File | Blob;
  filename: string;
  sniffed: SniffedMediaInfo;
  integrity: IntegrityDigestState;
  lowPowerMode: boolean;
  reducedMotion: boolean;
  onMetadataExtracted?: (metadata: Record<string, unknown>) => void;
  onError?: (error: ViewerError) => void;
}

export interface ViewerError {
  code:
    | 'UNSUPPORTED_FORMAT'
    | 'BUDGET_EXCEEDED'
    | 'MALFORMED_MEDIA'
    | 'SECURITY_BLOCKED'
    | 'DECODE_TIMEOUT'
    | 'WEBGL_UNAVAILABLE'
    | 'CODEC_UNSUPPORTED';
  message: string;
  recoverable: boolean;
}
```

---

## 3. Untrusted Intake & Magic-Byte Sniffing Pipeline

File extensions and `File.type` (OS-supplied MIME) are treated as **untrusted hints**. Routing to a viewer MUST be decided by reading the first `<= 64 KiB` header bytes:

| Format | Magic Signature / Structural Check | Routed Viewer |
| --- | --- | --- |
| **JPEG** | `FF D8 FF` | `photo` |
| **PNG (Static)** | `89 50 4E 47 0D 0A 1A 0A` (no `acTL` chunk before `IDAT`) | `photo` |
| **APNG** | PNG signature + valid `acTL` chunk (`num_frames > 1`) before `IDAT` | `animation` |
| **WebP (Static)** | `RIFF....WEBP` without `ANIM` chunk / `VP8X` animation flag | `photo` |
| **WebP (Animated)** | `RIFF....WEBP` with `VP8X` animation bit (`0x02`) + `ANIM` chunk | `animation` |
| **GIF (Static/Animated)** | `GIF87a` or `GIF89a`; >1 image descriptor → `animation`, else `photo` | `animation` / `photo` |
| **AVIF** | ISO-BMFF `ftyp` box containing brand `avif` or `avis` | `photo` |
| **BMP** | `42 4D` (`BM`) with valid DIB header | `photo` |
| **TIFF (Optional)** | `49 49 2A 00` (LE) or `4D 4D 00 2A` (BE) | `photo` (if enabled/supported) or `source-only` |
| **SVG (Restricted)** | UTF-8 XML with `<svg` root (after optional BOM/XML decl/comments) | `photo` (strict sandboxed policy only) |
| **MP4** | ISO-BMFF `ftyp` box (`isom`, `iso2`, `mp41`, `mp42`, `avc1`, `M4V `) | `video` |
| **WebM** | EBML header `1A 45 DF A3` with DocType `webm` | `video` |
| **GLB** | `67 6C 54 46` (`glTF`), uint32 version `=== 2` | `3d` |
| **glTF (JSON)** | Valid JSON object with `"asset": { "version": "2.0" }` | `3d` (with external URI blocklist) |
| **Source-Only Creative Files** | `.blend` (`BLENDER`), `.psd`/`8BPS`, `.clip`/`CSFCHUNK`, `.kra`, `.dng`, `.cr3`, `.arw`, `.nef`, etc. | `source-only` (metadata + SHA-256 + DAG node, no browser render) |

If `declaredMime` conflicts with `detectedMime`, CHM-MPM displays a non-blocking **MIME mismatch warning** and uses `detectedMime`.

---

## 4. Shared Resource Limits (Safe Defaults)

| Subsystem | Default Max File Size | Additional Hard Bounds | Configurable? |
| --- | --- | --- | --- |
| **Photo** | `50 MiB` (aligned with CHM Core `RESOURCE_BUDGET`) | Max dimension `8192 px` (strict) / `16384 px` (override), `32 MP` (`128 MiB` RGBA8) | Yes (with OOM warning) |
| **Animation** | `50 MiB` | Max `1000` frames metadata scan; max `64 MiB` active decoded frame cache; no full-frame eager decode | Yes |
| **Video** | `2 GiB` (streaming playback & chunked SHA-256) | Streaming `File.slice()` in `2 MiB` chunks; zero full-file RAM buffer | Yes |
| **3D (GLB/glTF)** | `100 MiB` (desktop) / `35 MiB` (mobile) | Max `500,000` triangles (warn > `150,000`), max `16` textures, max `4096×4096` texture, `0` remote fetches | Yes (with GPU warning) |
| **Hashing Only (`source-only`)** | `4 GiB` (streaming `File.slice()`) | `2 MiB` chunks in Web Worker, cancellable via `AbortSignal` | Yes |

---

## 5. Non-Visual & Integrity Features Common to All Viewers

- **Always-Available Integrity Bar:** Displays streaming `SHA-256` progress, final hex digest (copyable), exact `byteLength`, detected MIME, and whether the hash matches an imported `.chmproj.json` or verified CHM proof.
- **No Silent Network Requests:** Viewers MUST NOT fetch remote fonts, textures, environment maps, codecs, or poster images.
- **Deterministic Cleanup:** Every viewer implements `dispose()` invoked on unmount, file change, or `pagehide` to call `URL.revokeObjectURL()`, terminate/cancel workers, close `ImageBitmap`s, and call `renderer.dispose()` + `forceContextLoss()` for WebGL.
