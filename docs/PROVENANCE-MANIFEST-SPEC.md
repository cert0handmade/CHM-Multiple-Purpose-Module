# Provenance Manifest Specification (`chm-mpm-manifest` v1.0)

**Status:** Design Specification (Phase 0 — Draft v1.0)  
**File Extension:** `.chmproj.json` (preferred)  
**ADR Referenced:** [ADR-004](./adr/ADR-004-manifest-format.md), [ADR-010](./adr/ADR-010-versioning.md)

---

## 1. Strategy Evaluation & Recommendation

Four manifest strategies were evaluated against the core repository audit (`docs/REPOSITORY-AUDIT.md`):

| Option | Description | Pros | Cons | Verdict |
| --- | --- | --- | --- | --- |
| **A. Independent CHM-MPM Manifest** | Standalone JSON manifest with no CHM awareness | Simple, flexible, non-raster workflows supported | Weak interoperability with existing CHM proofs | Insufficient alone |
| **B. Direct Extension of `.chmevidence`** | Add DAG fields into `.chmevidence` CBOR | Single file format | **Violates restriction:** Core `.chmevidence` has closed key allowlist `1..11`, max 24 flat records, requires primary PNG proof, and would break Core verifiers | **REJECTED** |
| **C. Separate Manifest Referencing CHM Proof IDs** | Independent JSON referencing Core `proofSha256` / `artworkId` | Zero Core protocol changes; supports standalone non-raster works | Unsigned unless wrapped in Core `.chmevidence` or signed separately | Strong baseline |
| **D. Hybrid (Independent Portable JSON + Optional CHM Binding & Optional Ed25519 Signature)** | Portable `.chmproj.json` supporting: (1) unsigned local use, (2) optional `chmProofRefs[]` linking Core proofs, (3) optional Ed25519 signature via external host signer (`CHM-MPM-MANIFEST1\0`), AND (4) hashable as an opaque evidence entry inside Core `.chmevidence` | Zero breaking changes to Core v1/v2/v3 or `.chmevidence`; works standalone for 3D/Video/Photo; independently inspectable without the website | Requires clear canonicalization & test vectors for optional signed mode | **SELECTED** |

---

## 2. Conceptual Data Structure (`chm-mpm-manifest` v1.0)

Every field is explicitly classified as **Verified/Verifiable** (cryptographically bound when hashed/signed) vs **Self-Declared** (creator assertion only):

```json
{
  "format": "chm-mpm-manifest",
  "schemaVersion": "1.0",
  "manifestId": "0194b7d2-8f3c-7b2a-9e11-4d8a3f90c211",
  "declaredCreatedAt": "2026-12-05T06:00:00Z",
  "creator": {
    "publicKeyHex": "a1b2...64-hex-chars...",
    "publicKeyFingerprint": "CHM-1A2B-3C4D-5E6F-7890",
    "declaredDisplayName": "Artist Name (optional, self-declared)"
  },
  "declaration": {
    "creationMethod": "human-authored",
    "software": ["Blender 4.2", "Krita 5.2"],
    "hardware": ["Linux Workstation"],
    "notes": "Self-declared workflow notes (not cryptographically proven)."
  },
  "assets": [
    {
      "assetId": "asset-blend-01",
      "filename": "character.blend",
      "mimeType": "application/x-blender",
      "byteLength": 48234496,
      "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      "role": "source-project",
      "mediaKind": "source-only",
      "declaredMetadata": {
        "description": "Original rigged character scene"
      }
    },
    {
      "assetId": "asset-glb-01",
      "filename": "character.glb",
      "mimeType": "model/gltf-binary",
      "byteLength": 12582912,
      "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      "role": "interchange-3d",
      "mediaKind": "3d",
      "declaredMetadata": {
        "triangles": 42180,
        "textures": 4
      }
    },
    {
      "assetId": "asset-render-01",
      "filename": "character-render.png",
      "mimeType": "image/png",
      "byteLength": 4194304,
      "sha256": "4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a",
      "role": "final-render",
      "mediaKind": "photo"
    }
  ],
  "relationships": [
    {
      "fromAssetId": "asset-blend-01",
      "toAssetId": "asset-glb-01",
      "type": "exported-as",
      "note": "Exported glTF 2.0 binary with embedded textures"
    },
    {
      "fromAssetId": "asset-render-01",
      "toAssetId": "asset-blend-01",
      "type": "rendered-from",
      "note": "Cycles render pass"
    }
  ],
  "chmProofRefs": [
    {
      "protocol": "chm-cbor-v3",
      "proofSha256": "7d865e959b2466918c9863afca942d0fb89d7c9ac0c99bafc3749504ded97730",
      "artworkId": "550e8400-e29b-41d4-a716-446655440000",
      "targetAssetId": "asset-render-01"
    }
  ],
  "integrity": {
    "payloadCanonicalization": "rfc8785-jcs",
    "payloadSha256": "..."
  },
  "signature": {
    "algorithm": "Ed25519",
    "domainPrefix": "CHM-MPM-MANIFEST1\\0",
    "publicKeyHex": "a1b2...64-hex-chars...",
    "signatureBase64Url": "..."
  }
}
```

### Field Classification Table

| Field | Required? | Cryptographically Verified? | Notes |
| --- | --- | --- | --- |
| `format` (`"chm-mpm-manifest"`) | Required | Bound if signed | Magic identifier |
| `schemaVersion` (`"1.0"`) | Required | Bound if signed | Explicit schema version |
| `manifestId` (UUIDv4/v7) | Required | Bound if signed | Unique manifest identifier |
| `assets[].sha256` & `byteLength` | Required | **Verifiable against local file** | Core integrity anchor |
| `assets[].filename`, `mimeType`, `role` | Required / Optional | Integrity-bound if signed; **self-declared** | Filenames may be redacted for privacy |
| `relationships[]` | Required (may be `[]`) | Integrity-bound if signed; **self-declared** | DAG edges |
| `declaration.*`, `declaredCreatedAt` | Optional | Integrity-bound if signed; **self-declared** | Never presented as proof of creation |
| `chmProofRefs[]` | Optional | **Verifiable via CHM Core** | Links to unmodified Core proofs |
| `integrity.payloadSha256` | Optional (Required if signed) | **Verifiable** | `SHA-256(JCS(manifestWithoutIntegrityAndSignature))` |
| `signature` | Optional | **Verifiable via Ed25519** | Omitted in unsigned local manifests |

---

## 3. Canonicalization, Domain Separation & Signing Strategy

To avoid inventing a bespoke cryptographic standard:

1. **Standard Canonicalization — RFC 8785 (JCS: JSON Canonicalization Scheme):**
   - Deterministic UTF-8 JSON serialization (lexicographical key sorting by UTF-16 code units, no insignificant whitespace, standard ECMAScript number serialization).
   - Well-specified RFC with tiny, auditable implementations across TypeScript, Go, Rust, and Python — making the manifest independently verifiable outside the web app.
   - Note: All integers in signed fields (`byteLength`) MUST be safe IEEE-754 integers (`0 <= n <= 2^53 - 1`), and floating-point numbers are disallowed in signed core fields to avoid cross-language formatting drift.
2. **Domain Separation:**
   - Signing input: `UTF8("CHM-MPM-MANIFEST1\0") || UTF8(JCS(unsignedPayload))`
   - `unsignedPayload` is the manifest JSON object with the top-level `integrity` and `signature` properties removed.
   - Strictly disjoint from all CHM Core domain prefixes (`CHM1\0`, `CHM3\0`, `CHM-EVIDENCE1\0`, `CHM-NOTICE1\0`, `CHM-CHALLENGE1\0`, `CHM-PROOF-V2\0`).
3. **Avoid Duplicate Signing:**
   - `chmProofRefs[]` stores only reference hashes (`proofSha256`, `artworkId`) — it does **not** re-sign or alter the underlying CHM Core proof bytes.
4. **Independent Verification & Test Vectors:**
   - Phase 1/3 deliverables MUST publish `tests/vectors/mpm-manifest-v1-vectors.json` containing:
     - Unsigned valid manifest vector
     - Canonical JCS byte output + `payloadSha256`
     - Signed valid manifest vector (using deterministic test seed)
     - Tampered payload, wrong domain prefix, cyclic graph, and unknown `schemaVersion` negative vectors
   - Anyone can verify a `.chmproj.json` using standard `jq` / RFC 8785 JCS + `sha256sum` + Ed25519 without visiting any website.

---

## 4. Size & Structural Budgets

- Max `.chmproj.json` file size: `2 MiB` (aligned with Core `RESOURCE_BUDGET.manifestMaxFileBytes`).
- Max `assets[]` entries: `500` (default).
- Max `relationships[]` entries: `2,000` (default).
- Max string lengths: `filename <= 256 B`, `note <= 512 B`, `notes <= 4,000 B`.
- Rejects prototype-pollution keys (`__proto__`, `constructor`, `prototype`) during JSON validation.
