# ADR-007: Local-First Storage Strategy

**Status:** Accepted (Phase 0 Design)  
**Date:** 2026-12-05

## 1. Context
Creative media files (RAW photos, `.blend` projects, multi-GB MP4s, GLB models) are far larger than Core's `~1 KiB` CBOR proofs. Silently copying large user files into browser IndexedDB would exhaust storage quotas, slow down devices, and risk data loss under browser eviction (especially Safari's 7-day script-writable storage eviction).

## 2. Problem
How should CHM-MPM handle local file access, workspace persistence, and cross-device portability without a backend or cloud database?

## 3. Available Alternatives
- **A. Auto-Persist All Dropped Media Blobs into IndexedDB:** Fast quota exhaustion, mobile crashes, and privacy residue.
- **B. Pure Ephemeral Memory Only (No Persistence):** Simple and private, but users lose multi-file relationship drafts on accidental page reload.
- **C. Ephemeral Media + Opt-In Metadata Workspace (`chm-mpm-workspace-v1`) + Portable JSON Export (Selected):** Media files stay ephemeral `File` handles in RAM (or File System Access API handles where supported); only lightweight workspace metadata/manifest drafts persist opt-in in a dedicated IndexedDB database (`chm-mpm-workspace-v1`), paired with portable `.chmproj.json` export/import.

## 4. Advantages
- Zero silent storage bloat or privacy leakage of original media bytes.
- Strictly isolated from Core's `certified-handmade-store` (v7), `certified-handmade-gallerydeck`, and `chm_*` `localStorage` keys.
- Portable `.chmproj.json` files work across any OS/browser/device without vendor lock-in.

## 5. Disadvantages
- After reloading the browser, users must re-select large media files (unless using Chromium's File System Access API directory handle with re-granted permission) to preview pixels again, though hash records and DAG relationships remain intact.

## 6. Security Implications
One-click **"Clear Local Workspace"** wipes `chm-mpm-workspace-v1` completely; original files on disk are opened read-only and never modified.

## 7. Performance Implications
Prevents multi-hundred-MB IndexedDB serialization stalls and quota errors on iOS/Android.

## 8. Decision
**Adopt Alternative C: Ephemeral RAM media handles by default, opt-in metadata-only IndexedDB (`chm-mpm-workspace-v1`) with `chm_mpm_*` preference prefix, optional File System Access API read-only support, and portable `.chmproj.json` export.**

## 9. Consequences
- No cloud storage or sync transport is included in CHM-MPM Phase 1–6.
- UI clearly warns users to export `.chmproj.json` because browser storage is volatile.

## 10. Open Questions
- Whether optional user-supplied encrypted bundle export (similar to Core's `.gdvault`) is ever needed in a post-v1.0 release, or whether standard OS ZIP + `.chmproj.json` is strictly preferable.
