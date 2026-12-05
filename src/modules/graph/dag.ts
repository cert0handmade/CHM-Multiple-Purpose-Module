import type { ViewerKind } from '../core/types';

export const RELATIONSHIP_TYPES = [
  'derived-from',
  'exported-as',
  'rendered-from',
  'edited-from',
  'preview-of',
  'version-of',
  'contains',
  'references',
  'source',
] as const;

export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export interface AssetNode {
  assetId: string;
  filename: string;
  mimeType: string;
  byteLength: number;
  sha256: string;
  role?: string;
  mediaKind: ViewerKind;
  declaredMetadata?: Record<string, string | number | boolean>;
}

export interface AssetRelationshipEdge {
  fromAssetId: string;
  toAssetId: string;
  type: RelationshipType;
  note?: string;
}

export interface DagValidationResult {
  valid: boolean;
  errors: string[];
  topologicalOrder: string[];
}

/**
 * Validates that assets have unique IDs, all edges reference existing assets,
 * no self-loops exist, and the graph is a strict Directed Acyclic Graph (DAG).
 */
export function validateAssetDag(
  assets: readonly AssetNode[],
  relationships: readonly AssetRelationshipEdge[],
): DagValidationResult {
  const errors: string[] = [];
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
    adj.get(edge.fromAssetId)!.push(edge.toAssetId);
    inDegree.set(edge.toAssetId, (inDegree.get(edge.toAssetId) ?? 0) + 1);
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
