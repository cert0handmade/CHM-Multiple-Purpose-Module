# Universal Creative Asset Provenance (UCAP) — Architecture & Guide

**Status:** Implemented (`chm-mpm-manifest` v1.1 — Backward-Compatible with v1.0)  
**Philosophy:** Local-first • Zero Upload • No Blockchain / No NFT / No Cryptocurrency • No Central Authority • Open-Source (MIT)

---

## 1. Epistemic Foundation & Cryptographic Limitations

CHM-MPM is an **integrity and provenance declaration toolkit**.

> **CRITICAL DISTINCTION:**
> - **File Integrity (SHA-256)** proves only that a file's exact bytes match a recorded digest.
> - **Ed25519 Signature Validity** proves only that the holder of a specific private key signed a canonicalized manifest payload.
> - **Creator Identity** is NOT automatically proven by a valid signature unless the signing public key is independently verified/pinned out-of-band.
> - **Creator Declarations** (e.g., `"human-authored"`, tool lists, `BLEND -> GLB` export links) are **self-declared statements**.
>
> **CHM-MPM is NOT an automatic AI detector and does NOT mathematically prove that an asset was handmade, that AI was never used, or that declared production history is truthful.**

---

## 2. Universal Asset Manifest (`chm-mpm-manifest` v1.0 & v1.1)

UCAP extends the existing `chm-mpm-manifest` format without introducing a second incompatible protocol:

- **Cryptographic Primitives:** Reuses `@noble/hashes` SHA-256 (streaming 2 MiB chunks in Web Worker) and `@noble/ed25519` v3 (strict `{ zip215: false }`) with the existing domain prefix `CHM-MPM-MANIFEST1\0`.
- **Canonical Serialization:** Deterministic RFC 8785 JCS (`src/modules/manifest/jcs.ts`) over the manifest payload with `integrity` and `signature` stripped.
- **Backward Compatibility:**
  - `schemaVersion: "1.0"` manifests continue to parse, canonicalize, and verify with zero breaking changes.
  - `schemaVersion: "1.1"` adds optional UCAP fields: `projectId`, `description`, `license`, `creator.publicKeyRef`, per-asset `fileFormat`, `createdAt`, `description`, `license`, `creatorPublicKeyRef`, `parentAssetIds`, and per-edge `transformation`, `declaredByPublicKeyHex`, `declaredAt`.
- **External Signer Port:** `signManifestWithCallback` allows CHM Core or an external host signer to sign canonical manifest bytes without exposing private keys to MPM storage.

---

## 3. Supported Media Format Matrix

| Category | Formats | Local SHA-256 & Manifest | Browser Preview | Special Safeguards / Notes |
| --- | --- | --- | --- | --- |
| **2D Images** | PNG, JPEG, WebP, AVIF, BMP | Yes | Yes (`PhotoViewer`) | Magic-byte sniffing, PNG zlib bomb guard, dimension budget |
| **Vector** | SVG | Yes | Yes (Sandboxed `<img>`) | `<!ENTITY>` hard-blocked; `<script>`, `on*=`, `javascript:`, external URLs flagged |
| **Animated Images** | GIF, APNG, Animated WebP | Yes | Yes (`AnimationViewer`) | Preserves animation; zero-eager-decode; original file untouched |
| **Video** | MP4, WebM | Yes | Yes (`VideoViewer`) | Streaming SHA-256; browser-native `<video>` metadata without full decode |
| **3D Models (First-Class)** | GLB, GLTF 2.0 | Yes | Yes (`Model3DViewer` — lazy Three.js) | Defensive pre-flight parser (`gltfInspector.ts`), strict size/node/mesh/texture/triangle limits, remote & relative external URIs hard-blocked, embedded metadata marked untrusted |
| **3D Source Projects** | BLEND | Yes | No (`SourceOnlyCard`) | Never browser-rendered; linked via creator-declared `declared-export` edge to exported GLB |
| **Additional 3D Formats** | FBX, OBJ, STL | Yes | No (`SourceOnlyCard`) | File integrity & manifest registration supported; direct browser 3D rendering not promised |
| **Other Creative Sources** | PSD, CLIP, DNG, TIFF, KRA, Procreate | Yes | No (`SourceOnlyCard`) | Hash-verified source assets |
| **Unsupported / Unknown** | Any other binary | Yes (SHA-256 only) | No (`SourceOnlyCard`) | Explicitly badged `Unsupported Format` in Inspector UI |

---

## 4. 3D Provenance Workflow & BLEND-to-GLB Relationships

1. **Hash Original Bytes:** Original `.blend` and `.glb` files are hashed via streaming SHA-256 without modifying a single byte of either file.
2. **Defensive 3D Inspection (`src/modules/3d/gltfInspector.ts`):**
   - Validates GLB binary header/chunk bounds or glTF JSON structure before Three.js or WebGL touches the data.
   - Extracts mesh count, estimated triangles, material/texture/animation counts, bounding box, glTF version, and file size.
   - Tags embedded `asset.generator`, `asset.copyright`, and `asset.extras` with `trusted: false` so UI never mistakes internal file metadata for verified authorship.
   - Blocks remote URIs (`http:`, `https:`, `//`, `ftp:`, `file:`, `ws:`, `wss:`, `javascript:`) and disables automatic fetching of relative external `.bin`/image files.
3. **BLEND-to-GLB Relationship Declaration:**
   ```text
   character.blend (source-project, SHA-256 #1)
         |
         | declared-export [transformation: blender-to-glb-export]
         v
   character.glb   (3D model, SHA-256 #2)
   ```
   - Recorded in the Asset Relationship DAG (`src/modules/graph/dag.ts`).
   - Supported UCAP relationship types: `original`, `exported-from`, `declared-export`, `derived-from`, `texture-modified`, `mesh-modified`, `rig-modified`, `animation-added`, `converted-from`, `composed-from` (plus all v1.0 types).
   - Cycles and self-loops are rejected via Kahn's topological sort; missing external `parentAssetIds` are reported gracefully as non-fatal warnings.
   - **Important:** This relationship is a creator declaration and does not independently prove the export process.

---

## 5. Optional QR Authentication Card

- Implemented in `src/modules/qr/qrEncoder.ts` (zero-dependency pure-TS ISO/IEC 18004 QR encoder) and `src/modules/qr/authCard.ts`.
- Contains: Model/asset preview image, Creator Declaration, Project ID, Asset ID, compact local verification QR code (`CHM-UCAP:1|...`), and offline verification instructions.
- Generated as a separate optional PNG image without modifying the original 3D model or embedding QR geometry into meshes.
- Requires no central online verification server.

---

## 6. Local Verification & Independent UI States

`UnifiedAssetInspector` (`src/components/UnifiedAssetInspector.tsx`) evaluates and renders verification properties **independently**:

- **File Integrity:** `File Hash Match` (informational blue — never a green "VERIFIED" badge by itself), `File Hash Mismatch`, `Manifest Missing`.
- **Signature Verification:** `Signature Valid`, `Signature Invalid`, `Manifest Unsigned`, `Manifest Missing`.
- **Creator Key Association:** `Creator Key Unverified` (shown unless locally pinned).
- **Format Status:** `Unsupported Format` for unrecognized binary blobs.

---

## 7. Security Considerations

- **No Automatic Uploads or External Network Requests:** Enforced by strict CSP (`public/_headers`) and `THREE.LoadingManager.setURLModifier`.
- **Defensive Parsing & Resource Budgets:** Hard ceilings on file bytes (desktop & mobile), JSON chunk bytes, nodes, meshes, textures, triangles, PNG IDAT zlib inflation, and SVG XML entities.
- **No Unsafe HTML Rendering:** All untrusted filenames and metadata are stripped of control/RTL-override characters and rendered as escaped React text; QR SVGs render inside `<img>` tags, never `dangerouslySetInnerHTML`.
- **Untrusted Metadata Isolation:** Embedded metadata inside imported files is explicitly segregated and never trusted as proof of authorship.

---

## 8. Isolated Research: Perceptual 3D Fingerprinting

`src/modules/research/perceptual3dFingerprint.ts` is strictly isolated from core authentication and verification paths. It documents known limitations across:
- **False positives** (common base meshes, T-poses, primitives)
- **False negatives** (posing, blendshapes, decimation)
- **Mesh transformations** (non-uniform scale, mirroring, axis swaps)
- **Retopology** (remeshing, subdivision, quad-to-tri)
- **Texture replacement** (UV repacking, shader swaps)
- **Format conversion** (`BLEND -> FBX -> GLB` quantization & vertex reordering)

**Similarity is never proof of plagiarism or ownership and must never be used to automatically accuse creators.**
