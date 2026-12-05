import type { ViewerKind } from '../core/types';

export const RELATIONSHIP_TYPES = [
  // Existing v1.0 relationship types (preserved for full backward compatibility)
  'derived-from',
  'exported-as',
  'rendered-from',
  'edited-from',
  'preview-of',
  'version-of',
  'contains',
  'references',
  'source',
  // UCAP v1.1 creative provenance relationship types
  'original',
  'exported-from',
  'declared-export',
  'texture-modified',
  'mesh-modified',
  'rig-modified',
  'animation-added',
  'converted-from',
  'composed-from',
] as const;

export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export interface AssetNode {
  assetId: string;
  filename: string;
  mimeType: string;
  /** Human-readable format identifier, e.g. "GLB", "GLTF", "BLEND", "PNG", "MP4" */
  fileFormat?: string;
  byteLength: number;
  sha256: string;
  role?: string;
  mediaKind: ViewerKind;
  /** Optional self-declared creation timestamp (ISO 8601) */
  createdAt?: string;
  /** Local workspace registration timestamp (ISO 8601), distinct from declared creation time */
  registeredAt?: string;
  /** Additional user-facing filename aliases when duplicate bytes are loaded under another name */
  aliases?: string[];
  /** Optional self-declared description */
  description?: string;
  /** Optional self-declared license identifier (e.g., CC-BY-4.0, All Rights Reserved) */
  license?: string;
  /** Optional reference to creator's public key fingerprint or URI */
  creatorPublicKeyRef?: string;
  /** Optional declared parent asset IDs (may reference assets outside this manifest) */
  parentAssetIds?: string[];
  declaredMetadata?: Record<string, string | number | boolean>;
}

export interface AssetRelationshipEdge {
  fromAssetId: string;
  toAssetId: string;
  type: RelationshipType;
  /** Optional transformation description (e.g., "blender-to-glb-export", "retopology") */
  transformation?: string;
  /** Optional public key hex of the creator declaring this relationship */
  declaredByPublicKeyHex?: string;
  /** Optional ISO 8601 timestamp when relationship was declared */
  declaredAt?: string;
  note?: string;
}

export interface MissingParentReference {
  assetId: string;
  missingParentId: string;
}

export interface DagValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  missingParentRefs: MissingParentReference[];
  topologicalOrder: string[];
}

/**
 * Validates that assets have unique IDs, all edges reference existing assets,
 * no self-loops exist, and the graph is a strict Directed Acyclic Graph (DAG).
 * Handles missing external parentAssetIds gracefully as warnings rather than fatal errors.
 */
export function validateAssetDag(
  assets: readonly AssetNode[],
  relationships: readonly AssetRelationshipEdge[],
): DagValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const missingParentRefs: MissingParentReference[] = [];
  const assetIds = new Set<string>();

  for (const a of assets) {
    if (!a.assetId || typeof a.assetId !== 'string') {
      errors.push('Asset is missing a valid assetId.');
      continue;
    }
    if (assetIds.has(a.assetId)) {
      errors.push(`Duplicate assetId: ${a.assetId}`);
    }
    assetIds.add(a.assetId);
  }

  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const id of assetIds) {
    adj.set(id, []);
    inDegree.set(id, 0);
  }

  // Track explicit edge pairs so parentAssetIds don't double-count inDegree
  const edgeSet = new Set<string>();

  for (const edge of relationships) {
    if (!assetIds.has(edge.fromAssetId)) {
      errors.push(`Relationship references unknown fromAssetId: ${edge.fromAssetId}`);
      continue;
    }
    if (!assetIds.has(edge.toAssetId)) {
      errors.push(`Relationship references unknown toAssetId: ${edge.toAssetId}`);
      continue;
    }
    if (edge.fromAssetId === edge.toAssetId) {
      errors.push(`Self-loop detected on assetId: ${edge.fromAssetId}`);
      continue;
    }
    if (!RELATIONSHIP_TYPES.includes(edge.type)) {
      errors.push(`Unknown relationship type: ${String(edge.type)}`);
      continue;
    }
    const key = `${edge.fromAssetId}->${edge.toAssetId}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      adj.get(edge.fromAssetId)!.push(edge.toAssetId);
      inDegree.set(edge.toAssetId, (inDegree.get(edge.toAssetId) ?? 0) + 1);
    }
  }

  // Check optional parentAssetIds references gracefully
  for (const asset of assets) {
    if (!Array.isArray(asset.parentAssetIds)) continue;
    for (const parentId of asset.parentAssetIds) {
      if (parentId === asset.assetId) {
        errors.push(`Self-loop detected in parentAssetIds on assetId: ${asset.assetId}`);
        continue;
      }
      if (!assetIds.has(parentId)) {
        missingParentRefs.push({ assetId: asset.assetId, missingParentId: parentId });
        warnings.push(
          `Asset "${asset.assetId}" references external/missing parentAssetId "${parentId}" (not present in this manifest).`,
        );
      } else {
        const key = `${parentId}->${asset.assetId}`;
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          adj.get(parentId)!.push(asset.assetId);
          inDegree.set(asset.assetId, (inDegree.get(asset.assetId) ?? 0) + 1);
        }
      }
    }
  }

  // Kahn's topological sort for O(V + E) cycle detection
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  const order: string[] = [];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    order.push(curr);
    for (const next of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  if (order.length !== assetIds.size) {
    errors.push('Cycle detected in asset relationship graph. Relationships must form a DAG.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    missingParentRefs,
    topologicalOrder: order,
  };
}

/**
 * Checks whether adding a new edge would create a cycle or duplicate edge.
 */
export function canAddRelationshipEdge(
  assets: readonly AssetNode[],
  existing: readonly AssetRelationshipEdge[],
  candidate: AssetRelationshipEdge,
): { ok: boolean; reason?: string } {
  if (candidate.fromAssetId === candidate.toAssetId) {
    return { ok: false, reason: 'An asset cannot link to itself.' };
  }
  const dup = existing.some(
    (e) =>
      e.fromAssetId === candidate.fromAssetId &&
      e.toAssetId === candidate.toAssetId &&
      e.type === candidate.type,
  );
  if (dup) {
    return { ok: false, reason: 'This exact relationship already exists.' };
  }
  const res = validateAssetDag(assets, [...existing, candidate]);
  if (!res.valid) {
    return { ok: false, reason: res.errors[0] };
  }
  return { ok: true };
}

/**
 * Builds a creator-declared BLEND-to-GLB export relationship edge.
 * Epistemic note: this records a creator declaration; it does not mathematically
 * prove the export process occurred from that exact .blend file.
 */
export function createBlendToGlbRelationship(
  blendAssetId: string,
  glbAssetId: string,
  options?: {
    note?: string;
    declaredByPublicKeyHex?: string;
  },
): AssetRelationshipEdge {
  return {
    fromAssetId: blendAssetId,
    toAssetId: glbAssetId,
    type: 'declared-export',
    transformation: 'blender-to-glb-export',
    declaredByPublicKeyHex: options?.declaredByPublicKeyHex,
    declaredAt: new Date().toISOString(),
    note:
      options?.note?.trim() ||
      'Creator-declared export from Blender source (.blend) to glTF/GLB. Represents a creator declaration, not independent proof of export.',
  };
}

/**
 * Matches a local file's (sha256, byteLength) against manifest asset nodes.
 * Content identity is primary; filename is never trusted over hash.
 */
export function matchLocalFileToAsset(
  assets: readonly AssetNode[],
  sha256Hex: string,
  byteLength: number,
): AssetNode | undefined {
  const norm = sha256Hex.trim().toLowerCase();
  return assets.find((a) => a.sha256.toLowerCase() === norm && a.byteLength === byteLength);
}
