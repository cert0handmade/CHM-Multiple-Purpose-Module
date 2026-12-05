# User Experience & Interface Specification

**Status:** Design Specification (Phase 0)  
**Visual Alignment:** Consistent with Certified Handmade's **Gentle Azure** Light/Dark design tokens (`--ga-*` in `drm-toolkit/src/index.css`) without modifying Core's interface.

---

## 1. Core UX Principles

1. **Viewer First, Provenance Opt-In:** Dropping a photo, GIF, video, or GLB opens it immediately in the media viewer with zero mandatory forms, modals, or manifest setup.
2. **Progressive Disclosure (Simple Mode vs. Advanced Mode):**
   - **Simple Mode (Default):** Clean media stage + compact Integrity Pill (file type, dimensions, SHA-256 copy button, optional CHM proof status badge).
   - **Advanced Mode:** Full Creative Asset Workspace with multi-file list, interactive relationship graph, manifest editor, metadata/EXIF/material inspector, and export tools.
3. **Unmistakable Epistemic Distinction:**
   - **Cryptographically Verified** facts (SHA-256 file match, valid Ed25519 signature, verified CHM proof ref) use a dedicated **Verified Shield badge** (`--ga-success-*` tokens) with exact wording (e.g., *"File hash matches signed manifest"*).
   - **Creator-Declared** assertions (relationship edges, `creationMethod`, software/hardware, timestamps) use a distinct **Declared / Info badge** (`--ga-info-*` tokens) with explicit labeling (*"Self-declared by creator — not mathematically proven"*).
   - Never use ambiguous labels like *"100% Authentic"* or *"Proven Human-Made"*.
4. **Touch-First & Responsive:**
   - Minimum `44×44 px` touch targets on mobile/tablet (`iPad Safari`, `iPhone Safari`, Android).
   - Pinch-to-zoom, drag-to-pan, and one-finger 3D orbit gestures with clear on-screen zoom/reset fallback buttons for accessibility.

---

## 2. Optional Creative Asset Workspace (Advanced Mode)

When a user manages multiple related files, the workspace organizes features into 7 progressive sections (none are mandatory to use the basic viewer):

| Section | Purpose | Simple Mode Visibility |
| --- | --- | --- |
| **1. Overview** | Project summary, asset count, integrity summary, and quick dropzone | Hidden (viewer-only) |
| **2. Assets** | List of loaded & hash-only assets with role tags, sizes, and SHA-256 status | Hidden |
| **3. Relationships** | Interactive DAG view & simple edge editor (`From → Type → To`) with cycle prevention | Hidden |
| **4. Preview** | Active lazy-loaded viewer (`Photo` / `Animation` / `Video` / `3D` / `Source-Only Card`) | **Always Primary** |
| **5. Provenance** | Optional creator declarations (`creationMethod`, software/hardware, notes) | Collapsed drawer |
| **6. Verification** | Verify imported `.chmproj.json` and optional CHM `.chproof.json` / `.chmevidence` | Compact badge in Simple Mode; full panel in Advanced |
| **7. Export** | Export portable `.chmproj.json`, copy manifest SHA-256 for Core `.chmevidence`, or clear local workspace | Hidden until requested |

---

## 3. Accessibility (WCAG 2.2 AA)

- **Keyboard Navigation:**
  - All viewer controls (zoom, pan via arrows, play/pause, frame step, 3D camera orbit via arrow keys + `+/-` zoom, reset, fullscreen) reachable via `Tab` with visible `--ga-focus` focus rings.
  - Asset Relationship DAG provides a fully keyboard-navigable **structured list/table view** alongside the visual graph so screen-reader and keyboard users are never blocked by a canvas graph.
- **Screen Reader Support:**
  - `aria-live="polite"` status announcements for streaming hash completion, verification results, and viewer load/error states.
  - Semantic landmarks (`<main>`, `<nav>`, `<aside>`), descriptive `aria-label`s on icon buttons.
- **Motion & Contrast:**
  - Honors `prefers-reduced-motion: reduce` (auto-pauses animations and 3D motion).
  - Maintains `>= 4.5:1` text contrast in both Gentle Azure Light and Dark themes.

---

## 4. Clear, Actionable Error States

Every failure mode renders a structured, human-readable alert (mirroring CHM Core's `FriendlyErrorAlert` pattern):
- **Unsupported Format (e.g., `.blend`, `.dng`, `.psd`):** *"This format cannot be rendered in the browser, but its SHA-256 hash has been computed and it can be linked as a Source Asset in your provenance graph."*
- **Security Blocked (e.g., external URI in `.gltf`):** *"Blocked external resource reference (`https://...`) to protect your privacy. Export a self-contained `.glb` or include local texture files."*
- **Budget Exceeded:** *"File exceeds safe browser memory limit (50 MiB / 32 MP). You can still compute its SHA-256 hash without decoding pixels."*
- **Hash Mismatch:** *"Local file does not match the SHA-256 recorded in the manifest. The file may have been re-encoded or modified."*
