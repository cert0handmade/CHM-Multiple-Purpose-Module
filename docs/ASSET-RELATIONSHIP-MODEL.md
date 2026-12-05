# Creative Asset Relationship Model

**Status:** Design Specification (Phase 0)  
**ADR Referenced:** [ADR-005](./adr/ADR-005-asset-relationships.md)

---

## 1. Design Goal

Model real-world creative provenance across photography, 3D art, digital illustration, animation, and video using a **format-agnostic, portable, normalized Directed Acyclic Graph (DAG)** that clearly separates:

- **Cryptographic Integrity Facts** (`sha256`, `byteLength`, optional signature over manifest).
- **Creator-Declared Provenance Relationships** (directed edges between assets).

> **Epistemic Rule:** Recording `A → B` (`derived-from` / `exported-as`) records the **creator's declaration** that asset B was produced from asset A, bound to the exact SHA-256 digests of both files. It does **NOT** constitute mathematical proof of chronological order or creative execution.

---

## 2. Graph Representation: Typed DAG with Normalized Node & Edge Lists

Rather than nested JSON trees (which cannot represent multi-source merges, diamond dependencies, or shared textures without duplication), CHM-MPM uses a **normalized explicit node + edge list**:

- **Nodes (`assets[]`):** Each creative file or external/missing asset stub has a stable local `assetId` (UUIDv4 or deterministic slug within the manifest) and content identity `(sha256, byteLength)`.
- **Edges (`relationships[]`):** Explicit directed tuples `(fromAssetId, toAssetId, relationType, note?)`.
- **Acyclicity Invariant:** Derivation edges (`derived-from`, `exported-as`, `rendered-from`, `edited-from`, `version-of`, `preview-of`) MUST form a **DAG** (validated via topological sort / DFS cycle detection on import and edit). Non-derivation structural edges (`references`, `contains`) are also checked for self-loops and cycles to keep traversal bounded (`O(V + E)`).

### Example Multi-Discipline Asset Graphs

```mermaid
flowchart LR
    subgraph Photo["Photography Workflow"]
        DNG["photo.dng<br/>(RAW Source)"]
        JPG["photo-edited.jpg<br/>(Edited)"]
        PNG["photo-final.png<br/>(Final Export)"]
        DNG -->|"edited-from (reverse)<br/>/ exported-as"| JPG
        JPG -->|"exported-as"| PNG
    end

    subgraph Art3D["3D Artwork Workflow"]
        TEX["skin_albedo.png<br/>(Texture)"]
        BLEND["character.blend<br/>(Blender Source)"]
        GLB["character.glb<br/>(Interchange 3D)"]
        REND["character-render.png<br/>(CHM v3 Signed)"]
        TEX -->|"references"| BLEND
        BLEND -->|"exported-as"| GLB
        BLEND -->|"rendered-from (inv)"| REND
        GLB -->|"preview-of (inv)"| REND
    end

    subgraph Illus["Illustration & Animation"]
        KRA["sketch.kra"]
        PSD["final.psd"]
        FPNG["final.png"]
        GIF["preview.gif"]
        KRA -->|"edited-from (inv)"| PSD
        PSD -->|"exported-as"| FPNG
        FPNG -->|"preview-of (inv)"| GIF
    end
```

---

## 3. Canonical Edge Direction & Relationship Vocabulary

To eliminate directional ambiguity, **every derivation edge is stored in a single canonical direction: `source (fromAssetId) ──[type]──▶ target (toAssetId)`** (or explicitly typed with clear semantics):

| `type` | `fromAssetId` | `toAssetId` | Meaning |
| --- | --- | --- | --- |
| `derived-from` | Derived output | Source input | General derivation (`B derived-from A`). |
| `exported-as` | Source project | Exported output | Direct format export (`character.blend exported-as character.glb`). |
| `rendered-from` | Rendered output | Scene/project source | Rendered still or video (`character-render.png rendered-from character.blend`). |
| `edited-from` | Edited version | Prior/original asset | Retouching/color grading (`photo-edited.jpg edited-from photo.dng`). |
| `preview-of` | Preview/thumbnail/GIF | Primary work | Low-res preview, poster frame, or animated preview (`poster.png preview-of render.mp4`). |
| `version-of` | Newer revision | Previous revision | Iterative revision chain (`v2.psd version-of v1.psd`). |
| `contains` | Container/archive/scene | Contained asset | Composite or bundle membership. |
| `references` | Referencing asset | Referenced asset | External texture, rig, audio track, or font reference. |
| `source` | Primary/source file | Target output | Explicit source attribution when no narrower verb applies. |

> **Open Question (tracked in ADR-005):** Standardizing ALL edges to flow strictly `upstream -> downstream` (e.g., `has-derived`, `exported-as`, `rendered-to`, `edited-to`) vs keeping natural English active/passive verbs (`exported-as` vs `rendered-from`). For Phase 0, the schema explicitly documents `(fromAssetId, toAssetId)` semantics per `type` and validates directionality consistently.

---

## 4. Edge Cases & Lifecycle Semantics

| Scenario | How the Model Handles It |
| --- | --- |
| **Multiple source files (fan-in)** | Multiple edges point into one output asset (e.g., `rig.blend` + `texture.png` → `final-render.png`). Supported natively by DAG. |
| **Multiple output files (fan-out)** | One source has multiple outgoing edges (e.g., `final.psd` → `final.png`, `preview.gif`, `sns-crop.webp`). |
| **Branching workflows** | Two outputs share an ancestor (`photo.dng` → `color-grade-a.jpg` and `photo.dng` → `bw-print.png`). |
| **Revisions & Re-exporting** | Each re-export produces a **new** `assetId` with its own `sha256` and a `version-of` edge to the prior export — old hashes are never overwritten silently. |
| **Missing / Unsupplied source files** | Assets remain valid in the manifest as **hash-only records** (`availability: 'not-supplied'`). Verifiers report *"Hash recorded, local file not supplied"* — NEVER *"Invalid"* (matching CHM Core `evidenceVerifier.ts` semantics). |
| **Deleted / Intentionally withheld private sources** | Creators may keep a `.blend` or `.dng` private while still recording its `sha256` and `byteLength` (and optionally redacting `filename` to `"source-1.blend"`), allowing future disclosure and hash verification without publishing the raw file today. |
| **External references** | External references are stored as **descriptive metadata strings** (never auto-fetched by viewers). |
| **Duplicate files (identical bytes)** | Content-addressed deduplication detects identical `(sha256, byteLength)` on import and prompts whether to reuse the existing node or record distinct logical roles. |
| **Cross-device portability** | Nodes are matched to local files by `(sha256, byteLength)` first (filename is a secondary hint only), so renaming or moving folders across Windows/macOS/Linux/iOS never breaks verification. |
| **Chronological order vs. authorship** | Timestamps (`declaredCreatedAt`) are strictly optional, self-declared ISO-8601 strings and are never used to infer or prove cryptographic authorship. |
