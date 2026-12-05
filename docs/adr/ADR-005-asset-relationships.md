# ADR-005: Asset Relationship Model

**Status:** Proposed (Phase 0 Design)  
**Date:** 2026-12-05

## 1. Context
Creative projects involve many-to-many file relationships: multiple textures feeding a `.blend` scene, a `.blend` exporting both a `.glb` and multiple PNG renders, RAW photos branching into multiple edited exports, and iterative revisions.

## 2. Problem
What data structure should model relationships between creative assets while preventing invalid cycles, supporting missing/withheld files, and preserving epistemic honesty?

## 3. Available Alternatives
- **A. Nested Tree (Parent → Children JSON):** Cannot represent multi-source fan-in (e.g., 3 textures + 1 rig → 1 render) or shared ancestors without duplicating nodes.
- **B. Flat Tag/Category List (like Core `.chmevidence`):** Cannot express *which* file derived from *which* source.
- **C. Typed Directed Acyclic Graph (DAG) with Normalized `assets[]` + `relationships[]` (Selected):** Explicit nodes identified by `assetId` + `(sha256, byteLength)` and explicit typed directed edges.

## 4. Advantages
- Naturally models fan-in, fan-out, branching workflows, and revision chains without duplicating asset metadata.
- Matches files across devices by `(sha256, byteLength)` rather than fragile OS file paths.
- Supports hash-only stubs for withheld private sources (e.g., `.blend`, `.dng`) or deleted intermediate files.
- Acyclicity validation guarantees bounded `O(V + E)` traversal and clean visual rendering.

## 5. Disadvantages
- Slightly more complex UI than a flat file list (mitigated by hiding the graph in Simple Mode and offering a keyboard-accessible list view alongside the visual DAG).

## 6. Security Implications
- Enforces `maxAssets = 500`, `maxRelationships = 2000`, and DFS cycle detection to prevent infinite-loop DoS on maliciously crafted manifests.
- Explicitly labels edges as **creator-declared**, preventing users from misinterpreting a graph edge as cryptographic proof of how a file was produced.

## 7. Performance Implications
Topological sort and cycle detection over 500 nodes / 2,000 edges run in `< 1 ms`.

## 8. Decision
**Adopt Alternative C: Normalized Typed DAG (`assets[]` + `relationships[]`) with explicit cycle rejection and content-addressed `(sha256, byteLength)` matching.**

## 9. Consequences
- Re-exporting a file creates a new `assetId` linked via `version-of` rather than mutating prior hashes.
- Chronological timestamps (`declaredCreatedAt`) are strictly optional and never treated as authorship proof.

## 10. Open Questions
- Edge direction normalization: whether all relationship verbs should be standardized strictly `upstream -> downstream` (e.g., `exported-as`, `rendered-to`, `edited-to`) vs preserving natural passive verbs (`derived-from`, `rendered-from`, `edited-from`) with documented `(from, to)` semantics.
