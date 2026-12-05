import { MPM_RESOURCE_BUDGET } from '../core/resourceBudget';

export const REMOTE_URI_PATTERN = /^(https?:|\/\/|ftp:|file:|ws:|wss:|javascript:|vbscript:)/i;
const DATA_URI_PATTERN = /^data:/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface UntrustedGltfEmbeddedMetadata {
  /** Always false: embedded file metadata is untrusted and never proves authorship. */
  readonly trusted: false;
  generator?: string;
  copyright?: string;
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  extrasSummary?: Record<string, string | number | boolean>;
}

export interface GltfBoundingBox {
  min: [number, number, number];
  max: [number, number, number];
  size: [number, number, number];
}

export interface GltfInspectionReport {
  ok: boolean;
  format: 'GLB' | 'GLTF';
  gltfVersion: string;
  byteLength: number;
  nodeCount: number;
  meshCount: number;
  estimatedTriangles: number;
  materialCount: number;
  textureCount: number;
  imageCount: number;
  animationCount: number;
  skinCount: number;
  boundingBox?: GltfBoundingBox;
  blockedRemoteUris: string[];
  missingExternalResources: string[];
  untrustedEmbeddedMetadata: UntrustedGltfEmbeddedMetadata;
  errorCode?: 'BUDGET_EXCEEDED' | 'MALFORMED_MEDIA' | 'SECURITY_BLOCKED';
  error?: string;
  warnings: string[];
}

function hasForbiddenKeys(val: unknown, depth = 0): boolean {
  if (depth > 24 || val === null || typeof val !== 'object') return false;
  if (Array.isArray(val)) return val.some((item) => hasForbiddenKeys(item, depth + 1));
  for (const key of Object.keys(val as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasForbiddenKeys((val as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

function sanitizeTextField(val: unknown, maxLen = 256): string | undefined {
  if (typeof val !== 'string') return undefined;
  const cleaned = val
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim();
  return cleaned.length > 0 ? cleaned.slice(0, maxLen) : undefined;
}

function extractFlatExtras(extras: unknown): Record<string, string | number | boolean> | undefined {
  if (!extras || typeof extras !== 'object' || Array.isArray(extras)) return undefined;
  const out: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const [k, v] of Object.entries(extras as Record<string, unknown>)) {
    if (count >= 16) break;
    if (FORBIDDEN_KEYS.has(k)) continue;
    const safeKey = sanitizeTextField(k, 64);
    if (!safeKey) continue;
    if (typeof v === 'string') {
      const sv = sanitizeTextField(v, 256);
      if (sv !== undefined) {
        out[safeKey] = sv;
        count++;
      }
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[safeKey] = v;
      count++;
    } else if (typeof v === 'boolean') {
      out[safeKey] = v;
      count++;
    }
  }
  return count > 0 ? out : undefined;
}

function computeAccessorBoundsAndTriangles(json: Record<string, unknown>): {
  estimatedTriangles: number;
  boundingBox?: GltfBoundingBox;
} {
  const accessors = Array.isArray(json.accessors)
    ? (json.accessors as Array<Record<string, unknown>>)
    : [];
  const meshes = Array.isArray(json.meshes)
    ? (json.meshes as Array<Record<string, unknown>>)
    : [];

  let estimatedTriangles = 0;
  let hasBounds = false;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];

  for (const mesh of meshes) {
    const primitives = Array.isArray(mesh?.primitives)
      ? (mesh.primitives as Array<Record<string, unknown>>)
      : [];
    for (const prim of primitives) {
      const mode = typeof prim?.mode === 'number' ? prim.mode : 4; // 4 = TRIANGLES
      const indicesIdx = typeof prim?.indices === 'number' ? prim.indices : -1;
      const attrs =
        prim?.attributes && typeof prim.attributes === 'object'
          ? (prim.attributes as Record<string, unknown>)
          : {};
      const posIdx = typeof attrs.POSITION === 'number' ? attrs.POSITION : -1;

      if (posIdx >= 0 && posIdx < accessors.length) {
        const posAcc = accessors[posIdx];
        if (
          Array.isArray(posAcc?.min) &&
          Array.isArray(posAcc?.max) &&
          posAcc.min.length >= 3 &&
          posAcc.max.length >= 3
        ) {
          const mn = posAcc.min as number[];
          const mx = posAcc.max as number[];
          if (mn.slice(0, 3).every(Number.isFinite) && mx.slice(0, 3).every(Number.isFinite)) {
            hasBounds = true;
            for (let i = 0; i < 3; i++) {
              if (mn[i] < min[i]) min[i] = mn[i];
              if (mx[i] > max[i]) max[i] = mx[i];
            }
          }
        }
      }

      const countAccIdx = indicesIdx >= 0 ? indicesIdx : posIdx;
      if (countAccIdx >= 0 && countAccIdx < accessors.length) {
        const count = accessors[countAccIdx]?.count;
        if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
          if (mode === 4) {
            estimatedTriangles += Math.floor(count / 3);
          } else if (mode === 5 || mode === 6) {
            estimatedTriangles += Math.max(0, count - 2);
          }
        }
      }
    }
  }

  const boundingBox: GltfBoundingBox | undefined = hasBounds
    ? {
        min: [Number(min[0].toFixed(3)), Number(min[1].toFixed(3)), Number(min[2].toFixed(3))],
        max: [Number(max[0].toFixed(3)), Number(max[1].toFixed(3)), Number(max[2].toFixed(3))],
        size: [
          Number((max[0] - min[0]).toFixed(3)),
          Number((max[1] - min[1]).toFixed(3)),
          Number((max[2] - min[2]).toFixed(3)),
        ],
      }
    : undefined;

  return { estimatedTriangles, boundingBox };
}

/**
 * Validates parsed glTF 2.0 JSON defensively without touching WebGL or making network requests.
 */
export function inspectGltfJson(
  json: Record<string, unknown>,
  options: { format: 'GLB' | 'GLTF'; byteLength: number },
): GltfInspectionReport {
  const warnings: string[] = [];
  const blockedRemoteUris: string[] = [];
  const missingExternalResources: string[] = [];

  const emptyMeta: UntrustedGltfEmbeddedMetadata = { trusted: false };

  if (hasForbiddenKeys(json)) {
    return {
      ok: false,
      format: options.format,
      gltfVersion: 'unknown',
      byteLength: options.byteLength,
      nodeCount: 0,
      meshCount: 0,
      estimatedTriangles: 0,
      materialCount: 0,
      textureCount: 0,
      imageCount: 0,
      animationCount: 0,
      skinCount: 0,
      blockedRemoteUris,
      missingExternalResources,
      untrustedEmbeddedMetadata: emptyMeta,
      errorCode: 'SECURITY_BLOCKED',
      error: 'glTF JSON contains forbidden prototype-pollution keys.',
      warnings,
    };
  }

  const asset =
    json.asset && typeof json.asset === 'object' && !Array.isArray(json.asset)
      ? (json.asset as Record<string, unknown>)
      : null;
  const gltfVersion = sanitizeTextField(asset?.version, 32) ?? '';
  if (!gltfVersion || !gltfVersion.startsWith('2.')) {
    return {
      ok: false,
      format: options.format,
      gltfVersion: gltfVersion || 'missing',
      byteLength: options.byteLength,
      nodeCount: 0,
      meshCount: 0,
      estimatedTriangles: 0,
      materialCount: 0,
      textureCount: 0,
      imageCount: 0,
      animationCount: 0,
      skinCount: 0,
      blockedRemoteUris,
      missingExternalResources,
      untrustedEmbeddedMetadata: emptyMeta,
      errorCode: 'MALFORMED_MEDIA',
      error: `Unsupported or missing glTF asset.version ("${gltfVersion || 'none'}"). Only glTF 2.x is supported.`,
      warnings,
    };
  }

  const checkUriList = (arr: unknown, kind: string) => {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      if (item && typeof item === 'object' && typeof (item as { uri?: unknown }).uri === 'string') {
        const uri = (item as { uri: string }).uri.trim();
        if (!uri) continue;
        if (REMOTE_URI_PATTERN.test(uri)) {
          blockedRemoteUris.push(uri);
        } else if (!DATA_URI_PATTERN.test(uri)) {
          // Relative external file reference (e.g., "scene.bin" or "textures/albedo.png")
          missingExternalResources.push(`${kind}:${uri}`);
        }
      }
    }
  };

  checkUriList(json.buffers, 'buffer');
  checkUriList(json.images, 'image');

  const nodeCount = Array.isArray(json.nodes) ? json.nodes.length : 0;
  const meshCount = Array.isArray(json.meshes) ? json.meshes.length : 0;
  const materialCount = Array.isArray(json.materials) ? json.materials.length : 0;
  const textureCount = Array.isArray(json.textures) ? json.textures.length : 0;
  const imageCount = Array.isArray(json.images) ? json.images.length : 0;
  const animationCount = Array.isArray(json.animations) ? json.animations.length : 0;
  const skinCount = Array.isArray(json.skins) ? json.skins.length : 0;
  const { estimatedTriangles, boundingBox } = computeAccessorBoundsAndTriangles(json);

  const untrustedEmbeddedMetadata: UntrustedGltfEmbeddedMetadata = {
    trusted: false,
    generator: sanitizeTextField(asset?.generator, 160),
    copyright: sanitizeTextField(asset?.copyright, 256),
    extensionsUsed: Array.isArray(json.extensionsUsed)
      ? json.extensionsUsed
          .filter((x): x is string => typeof x === 'string')
          .slice(0, 32)
      : undefined,
    extensionsRequired: Array.isArray(json.extensionsRequired)
      ? json.extensionsRequired
          .filter((x): x is string => typeof x === 'string')
          .slice(0, 32)
      : undefined,
    extrasSummary: extractFlatExtras(asset?.extras),
  };

  if (blockedRemoteUris.length > 0) {
    return {
      ok: false,
      format: options.format,
      gltfVersion,
      byteLength: options.byteLength,
      nodeCount,
      meshCount,
      estimatedTriangles,
      materialCount,
      textureCount,
      imageCount,
      animationCount,
      skinCount,
      boundingBox,
      blockedRemoteUris,
      missingExternalResources,
      untrustedEmbeddedMetadata,
      errorCode: 'SECURITY_BLOCKED',
      error: `Blocked ${blockedRemoteUris.length} external remote URI(s) for privacy and security. Export a self-contained .glb file instead.`,
      warnings,
    };
  }

  if (missingExternalResources.length > 0) {
    warnings.push(
      `References ${missingExternalResources.length} external local resource(s) (${missingExternalResources.slice(0, 3).join(', ')}). CHM-MPM does not automatically fetch external resources; export a self-contained .glb for full 3D rendering.`,
    );
  }

  if (nodeCount > MPM_RESOURCE_BUDGET.model3dMaxNodes) {
    return {
      ok: false,
      format: options.format,
      gltfVersion,
      byteLength: options.byteLength,
      nodeCount,
      meshCount,
      estimatedTriangles,
      materialCount,
      textureCount,
      imageCount,
      animationCount,
      skinCount,
      boundingBox,
      blockedRemoteUris,
      missingExternalResources,
      untrustedEmbeddedMetadata,
      errorCode: 'BUDGET_EXCEEDED',
      error: `glTF node count (${nodeCount}) exceeds safe limit (${MPM_RESOURCE_BUDGET.model3dMaxNodes}).`,
      warnings,
    };
  }

  if (meshCount > MPM_RESOURCE_BUDGET.model3dMaxMeshes) {
    return {
      ok: false,
      format: options.format,
      gltfVersion,
      byteLength: options.byteLength,
      nodeCount,
      meshCount,
      estimatedTriangles,
      materialCount,
      textureCount,
      imageCount,
      animationCount,
      skinCount,
      boundingBox,
      blockedRemoteUris,
      missingExternalResources,
      untrustedEmbeddedMetadata,
      errorCode: 'BUDGET_EXCEEDED',
      error: `glTF mesh count (${meshCount}) exceeds safe limit (${MPM_RESOURCE_BUDGET.model3dMaxMeshes}).`,
      warnings,
    };
  }

  if (imageCount > MPM_RESOURCE_BUDGET.model3dMaxTextures) {
    return {
      ok: false,
      format: options.format,
      gltfVersion,
      byteLength: options.byteLength,
      nodeCount,
      meshCount,
      estimatedTriangles,
      materialCount,
      textureCount,
      imageCount,
      animationCount,
      skinCount,
      boundingBox,
      blockedRemoteUris,
      missingExternalResources,
      untrustedEmbeddedMetadata,
      errorCode: 'BUDGET_EXCEEDED',
      error: `glTF image/texture count (${imageCount}) exceeds safe limit (${MPM_RESOURCE_BUDGET.model3dMaxTextures}).`,
      warnings,
    };
  }

  if (estimatedTriangles > MPM_RESOURCE_BUDGET.model3dMaxTriangles) {
    return {
      ok: false,
      format: options.format,
      gltfVersion,
      byteLength: options.byteLength,
      nodeCount,
      meshCount,
      estimatedTriangles,
      materialCount,
      textureCount,
      imageCount,
      animationCount,
      skinCount,
      boundingBox,
      blockedRemoteUris,
      missingExternalResources,
      untrustedEmbeddedMetadata,
      errorCode: 'BUDGET_EXCEEDED',
      error: `Estimated triangle count (${estimatedTriangles.toLocaleString()}) exceeds safe GPU limit (${MPM_RESOURCE_BUDGET.model3dMaxTriangles.toLocaleString()}).`,
      warnings,
    };
  }

  if (estimatedTriangles > MPM_RESOURCE_BUDGET.model3dWarnTriangles) {
    warnings.push(
      `High polygon count (${estimatedTriangles.toLocaleString()} triangles). Consider enabling Low-Power Mode on mobile devices.`,
    );
  }

  return {
    ok: true,
    format: options.format,
    gltfVersion,
    byteLength: options.byteLength,
    nodeCount,
    meshCount,
    estimatedTriangles,
    materialCount,
    textureCount,
    imageCount,
    animationCount,
    skinCount,
    boundingBox,
    blockedRemoteUris,
    missingExternalResources,
    untrustedEmbeddedMetadata,
    warnings,
  };
}

/**
 * Defensively inspects raw GLB or glTF bytes before any WebGL / Three.js parsing.
 * Never mutates the input buffer and never triggers network requests.
 */
export function inspectGltfBytes(
  data: Uint8Array | ArrayBuffer,
  options?: {
    mimeType?: string;
    lowPowerMode?: boolean;
  },
): GltfInspectionReport {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const maxBytes = options?.lowPowerMode
    ? MPM_RESOURCE_BUDGET.model3dMaxFileBytesMobile
    : MPM_RESOURCE_BUDGET.model3dMaxFileBytesDesktop;

  const isGlbHeader =
    bytes.byteLength >= 4 &&
    bytes[0] === 0x67 &&
    bytes[1] === 0x6c &&
    bytes[2] === 0x54 &&
    bytes[3] === 0x46;
  const format: 'GLB' | 'GLTF' =
    options?.mimeType === 'model/gltf-binary' || isGlbHeader ? 'GLB' : 'GLTF';

  const makeFailure = (
    errorCode: 'BUDGET_EXCEEDED' | 'MALFORMED_MEDIA' | 'SECURITY_BLOCKED',
    error: string,
  ): GltfInspectionReport => ({
    ok: false,
    format,
    gltfVersion: 'unknown',
    byteLength: bytes.byteLength,
    nodeCount: 0,
    meshCount: 0,
    estimatedTriangles: 0,
    materialCount: 0,
    textureCount: 0,
    imageCount: 0,
    animationCount: 0,
    skinCount: 0,
    blockedRemoteUris: [],
    missingExternalResources: [],
    untrustedEmbeddedMetadata: { trusted: false },
    errorCode,
    error,
    warnings: [],
  });

  if (bytes.byteLength === 0) {
    return makeFailure('MALFORMED_MEDIA', 'Empty 3D model file.');
  }

  if (bytes.byteLength > maxBytes) {
    return makeFailure(
      'BUDGET_EXCEEDED',
      `3D model size (${(bytes.byteLength / 1048576).toFixed(1)} MiB) exceeds safe limit (${Math.round(maxBytes / 1048576)} MiB). SHA-256 hashing remains available.`,
    );
  }

  if (format === 'GLB') {
    if (bytes.byteLength < 20) {
      return makeFailure('MALFORMED_MEDIA', 'Truncated GLB binary header (< 20 bytes).');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const magic = view.getUint32(0, true);
    const version = view.getUint32(4, true);
    const declaredLength = view.getUint32(8, true);
    if (magic !== 0x46546c67) {
      return makeFailure('MALFORMED_MEDIA', 'Invalid GLB magic header.');
    }
    if (version !== 2) {
      return makeFailure('MALFORMED_MEDIA', `Unsupported GLB version (${version}). Only glTF 2.0 is supported.`);
    }
    if (declaredLength > bytes.byteLength) {
      return makeFailure(
        'MALFORMED_MEDIA',
        `GLB header declares ${declaredLength} bytes, but file has only ${bytes.byteLength} bytes (truncated).`,
      );
    }

    const jsonLen = view.getUint32(12, true);
    const jsonType = view.getUint32(16, true);
    if (jsonType !== 0x4e4f534a) {
      return makeFailure('MALFORMED_MEDIA', 'First GLB chunk is not JSON (0x4E4F534A).');
    }
    if (jsonLen > MPM_RESOURCE_BUDGET.model3dMaxJsonBytes) {
      return makeFailure(
        'BUDGET_EXCEEDED',
        `GLB JSON chunk (${jsonLen} bytes) exceeds safe limit (${MPM_RESOURCE_BUDGET.model3dMaxJsonBytes} bytes).`,
      );
    }
    if (20 + jsonLen > bytes.byteLength) {
      return makeFailure('MALFORMED_MEDIA', 'GLB JSON chunk length exceeds file bounds.');
    }

    // Validate optional BIN chunk bounds if present
    const binOffset = 20 + jsonLen;
    if (binOffset + 8 <= declaredLength) {
      const binLen = view.getUint32(binOffset, true);
      if (binOffset + 8 + binLen > bytes.byteLength) {
        return makeFailure('MALFORMED_MEDIA', 'GLB BIN chunk length exceeds file bounds.');
      }
    }

    let parsed: unknown;
    try {
      const jsonText = new TextDecoder('utf-8', { fatal: false }).decode(
        bytes.subarray(20, 20 + jsonLen),
      );
      parsed = JSON.parse(jsonText);
    } catch {
      return makeFailure('MALFORMED_MEDIA', 'Failed to parse GLB JSON chunk.');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return makeFailure('MALFORMED_MEDIA', 'GLB JSON chunk root must be an object.');
    }

    return inspectGltfJson(parsed as Record<string, unknown>, {
      format: 'GLB',
      byteLength: bytes.byteLength,
    });
  }

  // Standalone .gltf JSON
  if (bytes.byteLength > MPM_RESOURCE_BUDGET.model3dMaxJsonBytes) {
    return makeFailure(
      'BUDGET_EXCEEDED',
      `glTF JSON exceeds safe size limit (${Math.round(MPM_RESOURCE_BUDGET.model3dMaxJsonBytes / 1048576)} MiB).`,
    );
  }

  let parsed: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    parsed = JSON.parse(text);
  } catch {
    return makeFailure('MALFORMED_MEDIA', 'Failed to parse glTF JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return makeFailure('MALFORMED_MEDIA', 'glTF root must be a JSON object.');
  }

  return inspectGltfJson(parsed as Record<string, unknown>, {
    format: 'GLTF',
    byteLength: bytes.byteLength,
  });
}
