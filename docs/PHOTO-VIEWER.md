# Photo Viewer Specification (`viewer-photo`)

**Status:** Design Specification (Phase 0)  
**Parent Spec:** [Media Viewer Master Spec](./MEDIA-VIEWER-SPEC.md)

---

## 1. Supported Formats & Browser Compatibility

| Format | Support Tier | Decoding Strategy | Notes |
| --- | --- | --- | --- |
| **JPEG** | Tier 1 (Required) | Pre-flight SOF dimension check → native `createImageBitmap` / `<img>` | Respects EXIF orientation (`imageOrientation: 'from-image'`). |
| **PNG** | Tier 1 (Required) | Pre-flight `IHDR` + chunk/zlib guard → native `createImageBitmap` / `<img>` | Preserves transparency over configurable checkerboard backdrop. |
| **WebP (Static)** | Tier 1 (Required) | Pre-flight `VP8X`/`VP8 `/`VP8L` dimension check → native decode | Universal in modern Chromium, Firefox, Safari 14+. |
| **AVIF** | Tier 1 (Progressive) | ISO-BMFF `ftyp` check → native decode with graceful fallback | Supported in Chromium 85+, Firefox 93+, Safari 16.4+. Graceful error on older browsers. |
| **BMP** | Tier 1 (Required) | Pre-flight DIB header check → native decode | Rejects malformed negative/oversized dimensions before decode. |
| **GIF (Single-frame)** | Tier 1 (Required) | Header check; multi-frame GIFs route to `viewer-animation` | Static single-frame GIFs render in Photo Viewer. |
| **TIFF** | Tier 2 (Optional/Deferred) | Native on Safari only; **not** natively supported in Chromium/Firefox | Treated as `source-only` (hashable, downloadable) by default unless an optional lazy-loaded pure-JS decoder (e.g., `utif2`, MIT) is explicitly approved in Phase 2+. |
| **SVG** | Tier 3 (Restricted Security Policy) | **Strict sandboxed `<img src="blob:">` ONLY** | See Section 4 for mandatory SVG security policy. |

---

## 2. Required Capabilities

- **Viewport & Navigation:**
  - Smooth zoom in/out (`10%` to `1600%`), mouse-wheel zoom centered on cursor, pinch-to-zoom on touch devices.
  - Pan via pointer drag and keyboard arrow keys; double-click / double-tap toggles Fit-to-Screen ↔ `100%` Actual Pixel Size.
  - Controls: Fit to Screen, `100%` (1:1 pixels), Zoom In/Out, Reset View, Fullscreen (`Fullscreen API` with fallback).
  - Optional pixel-grid rendering (`image-rendering: pixelated`) when zoomed `>= 400%` for pixel-art and detail inspection.
- **Technical Inspection Panel (Opt-in / Collapsible):**
  - Natural dimensions (`width × height` px, aspect ratio, megapixels).
  - Detected MIME type vs declared MIME type (flags mismatches).
  - Exact file size (`byteLength` + human-readable units).
  - Streaming `SHA-256` hash (computed on original, unmodified file bytes in Worker).
  - Optional metadata display: EXIF, IPTC/XMP summary, ICC color profile name, and orientation flag.

---

## 3. EXIF, ICC Color Profiles, Orientation & Privacy

1. **Orientation:**
   - Browsers apply EXIF Orientation tags automatically when rendering via `<img>` or `createImageBitmap(..., { imageOrientation: 'from-image' })`.
   - The metadata panel MUST display the raw EXIF orientation value (`1..8`) alongside rendered dimensions so photographers can diagnose rotated exports.
2. **ICC Color Profiles:**
   - Modern browsers honor embedded Display P3 / Adobe RGB / sRGB ICC profiles in `<img>` and color-managed canvases.
   - The metadata inspector reads only the ICC profile description tag (`desc` / `mluc`) from JPEG `APP2` (`ICC_PROFILE`) or PNG `iCCP` chunks — never modifying the image bytes.
3. **Privacy & EXIF Location Disclosure (Critical):**
   - Original photos frequently contain sensitive metadata: **GPS coordinates**, camera serial numbers, lens/device models, local timestamps, and software history.
   - **Read-Only Default:** CHM-MPM NEVER silently strips or mutates source files.
   - **Explicit Privacy Warning:** If GPS tags (`GPSLatitude`, `GPSLongitude`) or identifying metadata are detected, the UI displays a clear **"Location / Sensitive EXIF Detected"** notice and warns the user before including raw EXIF fields in any exported `.chmproj.json` manifest (EXIF fields are **excluded from exported manifests by default**).

---

## 4. Mandatory SVG Security Policy

SVG is an XML document format capable of embedding `<script>`, event handlers (`onload`, `onclick`), `<foreignObject>`, external `<image href="https://...">` tracking beacons, and XML entity expansion ("Billion Laughs").

Therefore, CHM-MPM enforces a **strict 5-rule SVG policy**:
1. **Never inline SVG into the DOM:** SVG files MUST NEVER be injected via `innerHTML`, `DOMParser` + append, `<object>`, `<embed>`, or `<iframe>` without sandbox.
2. **Render exclusively via `<img src="blob:...">`:** In HTML5 browsers, SVG rendered inside `<img>` executes **zero scripts**, blocks external subresource fetches, and disables interactive event handlers.
3. **Pre-flight static scan (Worker):** Before creating a `blob:` URL, scan the SVG text (capped at `10 MiB` max file size) for `<!ENTITY`, `<script`, `javascript:`, `foreignObject`, and external `http://`/`https://` `href`/`xlink:href` references. If suspicious constructs are detected, show a warning badge and block rendering unless the user explicitly acknowledges (still strictly inside `<img>` where scripts cannot execute).
4. **No SVG-to-Canvas taint bypass:** Do not pass untrusted SVGs to privileged signing pipelines.
5. **Original bytes untouched:** SHA-256 is computed over the raw unmodified `.svg` bytes.

---

## 5. Memory & Decompression Bomb Safeguards

- Pre-flight header parsing MUST execute before `createImageBitmap()` or `<img>` assignment:
  - Reject files exceeding `50 MiB` (default; configurable with explicit warning).
  - Reject decoded dimensions exceeding `8192 px` per axis or `32 MP` (`128 MiB` RGBA8) by default (aligned with CHM Core `RESOURCE_BUDGET`).
  - PNG `IDAT` streams are pre-validated with bounded streaming `Unzlib` (`fflate`) to stop 1×1 PNG decompression bombs before browser decode.
- Object URLs created for `<img>` are tracked and revoked immediately on file close/switch.
