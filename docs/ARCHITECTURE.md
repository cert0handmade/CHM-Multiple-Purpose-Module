# System Architecture — CHM Multiple Purpose Module (CHM-MPM)

**Status:** Design Specification (Phase 0)  
**ADRs Referenced:** [ADR-001](./adr/ADR-001-repository-separation.md), [ADR-002](./adr/ADR-002-module-architecture.md), [ADR-003](./adr/ADR-003-viewer-technologies.md), [ADR-006](./adr/ADR-006-core-integration.md), [ADR-009](./adr/ADR-009-dependency-isolation.md)

---

## 1. Architectural Overview

CHM-MPM is designed as a **layered, modular, local-first architecture** that operates completely independently as a standalone web application and reusable TypeScript library, while supporting strictly optional, read-only cryptographic verification integration with Certified Handmade Core.

### High-Level System Architecture

```mermaid
flowchart TB
    subgraph Core["Certified Handmade Core (hand-drawing-art-DRM-Toolkit)"]
        CoreID["Ed25519 Identity & Key Custody<br/>(Web Crypto / IndexedDB)"]
        CoreProto["Protocol v1/v2/v3 & .chmevidence<br/>(CBOR + SHA-256 + QR)"]
        CoreVault["Proof Vault & Sync<br/>(IndexedDB / Drive / Nostr)"]
    end

    subgraph Adapter["Optional CHM Integration Layer (@chm/mpm-chm-adapter)"]
        VerifyBridge["Read-Only Proof Verifier Bridge"]
        SignerPort["Opaque SignBytesCallback Port<br/>(No Private Key Access)"]
        EvidenceBridge["Evidence Hash Exporter / Importer"]
    end

    subgraph MPM["CHM Multiple Purpose Module (CHM-Multiple-Purpose-Module)"]
        subgraph UI["Presentation Layer (Optional Reference App / Embeddable UI)"]
            Shell["Creative Asset Workspace<br/>(Simple / Advanced Modes)"]
            ViewerHost["Lazy Viewer Host<br/>(Dynamic import() Router)"]
        end

        subgraph Viewers["Isolated Media Viewer Subsystems (Lazy-Loaded)"]
            VPhoto["Photo Viewer<br/>(JPEG/PNG/WebP/AVIF/BMP/GIF/SVG*)"]
            VAnim["Animation Viewer<br/>(GIF/APNG/Anim WebP)"]
            VVideo["Video Viewer<br/>(MP4/WebM via HTMLMediaElement)"]
            V3D["3D Model Viewer<br/>(GLB/glTF via Three.js)"]
        end

        subgraph Domain["Pure TypeScript Domain Core (Zero UI / Zero WebGL)"]
            Sniff["Untrusted File Intake & Magic-Byte Sniffer"]
            HashWorker["Streaming SHA-256 Web Worker<br/>(2 MiB chunks, @noble/hashes)"]
            Graph["Asset Relationship DAG Engine"]
            Manifest["Provenance Manifest Codec<br/>(chm-mpm-manifest v1.0 JSON + JCS)"]
            ObjReg["Object URL & Resource Budget Manager"]
        end

        subgraph Storage["Local-First Persistence (Opt-In)"]
            Mem["Session Memory (Default)"]
            IDB["IndexedDB (chm-mpm-workspace-v1)"]
            FS["File System Access API (Optional)"]
            Export["Portable JSON Export / Import"]
        end
    end

    CoreProto -.->|"Public Verify Interface"| VerifyBridge
    CoreID -.->|"User-Approved Sign Callback"| SignerPort
    CoreProto -.->|"Hash Reference Only"| EvidenceBridge

    VerifyBridge --> Manifest
    SignerPort --> Manifest
    EvidenceBridge --> Graph

    Shell --> ViewerHost
    Shell --> Graph
    Shell --> Manifest

    ViewerHost -.->|"lazy import()"| VPhoto
    ViewerHost -.->|"lazy import()"| VAnim
    ViewerHost -.->|"lazy import()"| VVideo
    ViewerHost -.->|"lazy import()"| V3D

    VPhoto & VAnim & VVideo & V3D --> Sniff
    VPhoto & VAnim & VVideo & V3D --> ObjReg
    Sniff --> HashWorker
    HashWorker --> Graph
    Graph --> Manifest
    Manifest --> Storage
```

---

## 2. Distribution & Packaging Architecture (Evaluated Trade-offs)

Per ADR-002, five distribution options were evaluated:

| Option | Description | Pros | Cons | Verdict |
| --- | --- | --- | --- | --- |
| **A. Standalone Web App** | Independently hosted static PWA (e.g., `mpm.certified-handmade.com` or self-hosted) | Zero impact on Core bundle/CSP; independent release cycle; usable immediately by photographers/3D artists | Separate URL if not embedded | **Adopted (Reference App)** |
| **B. Reusable TS/JS Library** | Modular ESM TypeScript library with subpath exports | Reusable by CHM Core, third-party tools, desktop wrappers, or CLIs; clean unit testing | Requires disciplined public API contracts | **Adopted (Core Artifact)** |
| **C. Installable npm Package** | Published npm package (or git-pinned package like `@yomiplush/chm-exchange`) | Standard JS consumption; versioned SemVer | Publishing/supply-chain maintenance overhead | **Deferred until Phase 1+ approval** (git-pinned or scoped npm) |
| **D. Independently Deployable Viewer Module** | Isolated micro-frontend / iframe viewer | Strong origin/CSP isolation for untrusted 3D/video | Cross-frame `File` transfer complexity; UX friction | **Optional future deployment mode** |
| **E. Lazy-Loaded Integration in CHM Core** | Dynamic `import()` inside CHM Core behind an optional route/action | Seamless UX for existing CHM users | Requires Core CSP `media-src` update for video; Core must adopt package dependency | **Optional Phase 6 integration** |

### Recommended Monorepo / Modular Package Layout

```text
CHM-Multiple-Purpose-Module/
├── docs/                       # Phase 0: Specifications, Audit, ADRs
├── packages/                   # Phase 1+: Modular ESM packages (planned)
│   ├── core/                   # Sniffer, ResourceBudget, Streaming SHA-256 Worker, ObjectURL Registry
│   ├── graph/                  # Asset Relationship DAG Engine (pure TS, zero DOM)
│   ├── manifest/               # chm-mpm-manifest v1.0 schema, validator, JCS canonicalizer (pure TS)
│   ├── viewer-photo/           # Photo Viewer subsystem
│   ├── viewer-animation/       # Animated Image Viewer subsystem
│   ├── viewer-video/           # Video Viewer subsystem
│   ├── viewer-3d/              # Three.js GLB/glTF Viewer subsystem (strictly isolated)
│   └── chm-adapter/            # Optional Certified Handmade verification & signing port
└── apps/
    └── standalone/             # Optional standalone local-first PWA (Vite + React)
```

---

## 3. Core Data Flow

```mermaid
sequenceDiagram
    actor User
    participant Intake as File Intake & Sniffer
    participant Worker as Streaming SHA-256 Worker
    participant Viewer as Lazy Media Viewer
    participant Graph as Asset Relationship DAG
    participant Manifest as Provenance Manifest
    participant CHM as Optional CHM Adapter

    User->>Intake: Drop / Select local file(s)
    Intake->>Intake: Sniff magic bytes + validate header & resource budget
    alt Fails validation / exceeds budget
        Intake-->>User: Structured error (no decode attempted)
    else Valid media or source asset
        par Async Integrity Hashing
            Intake->>Worker: Stream File.slice() (2 MiB chunks)
            Worker-->>Graph: { sha256, byteLength }
        and Local Preview (if viewable format)
            Intake->>Viewer: Lazy-load matching viewer + create tracked ObjectURL
            Viewer-->>User: Render locally (zero network upload)
        end
        User->>Graph: (Optional) Link assets (e.g. .blend -> .glb -> .png)
        User->>Manifest: (Optional) Export portable .chmproj.json
        opt User attaches CHM Proof / .chmevidence
            Manifest->>CHM: Verify referenced CHM proof (read-only)
            CHM-->>User: Display Verified Cryptographic Facts vs Self-Declared Metadata
        end
    end
```

---

## 4. Trust Boundaries

```mermaid
flowchart LR
    subgraph Untrusted["Zone 0: Untrusted External Input"]
        Files["Local Media & Project Files<br/>(Images, GIF, MP4, GLB, .blend, .psd)"]
        ExtManifest["Imported .chmproj.json / .chproof.json"]
    end

    subgraph Quarantine["Zone 1: Validation & Worker Isolation"]
        Sniff["Magic-Byte Sniffer & Pre-Flight Bounds"]
        HashW["Web Worker: Streaming SHA-256 & Parsers"]
    end

    subgraph SandboxUI["Zone 2: Browser Rendering Sandbox"]
        Img["<img> / Canvas / ImageBitmap"]
        Vid["<video src='blob:'>"]
        WebGL["WebGL Canvas (Three.js, URI-blocked)"]
    end

    subgraph CryptoBoundary["Zone 3: Cryptographic Trust Boundary (CHM Core Only)"]
        Verify["Deterministic Ed25519 + CBOR Verification"]
        KeyCustody["Non-Extractable Private Keys<br/>(NEVER exposed to MPM)"]
    end

    Files --> Sniff
    ExtManifest --> Sniff
    Sniff -->|"Bounded bytes"| HashW
    Sniff -->|"Validated Blob"| SandboxUI
    HashW -->|"Digests & Parsed DAG"| Verify
    Verify -.->|"Read-only Verification Result"| SandboxUI
    KeyCustody -.->|"User-approved signature bytes only"| Verify
```

---

## 5. Deployment Architecture

CHM-MPM requires **zero backend infrastructure**:

- **Static Hosting (Primary):** Any static CDN / Cloudflare Pages / GitHub Pages / self-hosted Nginx or Caddy serving prebuilt HTML/JS/CSS/Worker bundles with strict security headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`).
- **Offline PWA:** Service Worker precaches the lightweight shell and domain core; heavy viewer chunks (e.g., `viewer-3d`) are cached on demand (`CacheFirst`) once requested, keeping initial download small for low-bandwidth users.
- **Zero External Runtime Calls:** No CDN scripts, no remote Three.js decoders, no remote fonts, no analytics endpoints.
