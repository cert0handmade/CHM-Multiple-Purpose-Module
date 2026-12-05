/**
 * ISOLATED RESEARCH MODULE — Perceptual 3D Fingerprinting
 *
 * WARNING:
 * - This module is strictly EXPERIMENTAL and MUST NOT be imported in the core
 *   CHM-MPM authentication, manifest signing, or verification paths.
 * - Perceptual similarity is NOT cryptographic proof of ownership, authorship,
 *   or plagiarism. Never automatically accuse creators based on similarity scores.
 */

export type FingerprintMethod =
  | 'mesh-topology-histogram'
  | 'geometric-d2-shape-distribution'
  | 'perceptual-3d-spherical-harmonics'
  | 'texture-perceptual-hash'
  | 'multi-view-render-embedding';

export interface ResearchLimitationNote {
  category:
    | 'false-positives'
    | 'false-negatives'
    | 'mesh-transformations'
    | 'retopology'
    | 'texture-replacement'
    | 'format-conversion';
  summary: string;
}

export const PERCEPTUAL_3D_RESEARCH_LIMITATIONS: readonly ResearchLimitationNote[] = [
  {
    category: 'false-positives',
    summary:
      'Common base meshes (spheres, cubes, stylized anime heads, standard humanoid T-poses, procedural primitives) produce high geometric similarity across completely independent artists.',
  },
  {
    category: 'false-negatives',
    summary:
      'Non-rigid posing, blendshapes, decimation, or partial kitbashing can dramatically alter topological and multi-view descriptors even for closely derived assets.',
  },
  {
    category: 'mesh-transformations',
    summary:
      'Non-uniform scaling, mirroring, coordinate-system axis swaps (Y-up vs Z-up), and armature rest-pose edits break naive vertex-position descriptors unless carefully normalized.',
  },
  {
    category: 'retopology',
    summary:
      'Quad-to-tri conversion, remeshing, or subdivision completely invalidates vertex-degree and edge-connectivity topology hashes while preserving visual silhouette.',
  },
  {
    category: 'texture-replacement',
    summary:
      'UV unwrapping changes, texture atlas repacking, or material shader swaps defeat 2D texture perceptual hashes even when underlying geometry is identical.',
  },
  {
    category: 'format-conversion',
    summary:
      'Exporting BLEND -> FBX -> GLB alters vertex ordering, normal quantization, tangent space, and Draco compression, breaking byte-level hashes and perturbing geometric descriptors.',
  },
];

export interface ExperimentalD2Descriptor {
  readonly experimental: true;
  readonly method: 'geometric-d2-shape-distribution';
  readonly disclaimer: 'Similarity is not proof of plagiarism or ownership.';
  bins: number[];
  vertexCount: number;
  normalizedDiameter: number;
}

/**
 * Deterministic, local-only prototype of a normalized D2 pairwise distance histogram
 * over a bounded sample of 3D vertex positions (x, y, z).
 * Provided strictly for offline research evaluation — never for authentication decisions.
 */
export function computeExperimentalD2Descriptor(
  positions: Float32Array,
  binCount = 16,
  maxSamples = 128,
): ExperimentalD2Descriptor {
  const vertexCount = Math.floor(positions.length / 3);
  const bins = new Array<number>(binCount).fill(0);
  if (vertexCount < 2 || binCount < 1) {
    return {
      experimental: true,
      method: 'geometric-d2-shape-distribution',
      disclaimer: 'Similarity is not proof of plagiarism or ownership.',
      bins,
      vertexCount,
      normalizedDiameter: 0,
    };
  }

  // Deterministic strided sampling (no Math.random)
  const step = Math.max(1, Math.floor(vertexCount / maxSamples));
  const sampled: Array<[number, number, number]> = [];
  for (let i = 0; i < vertexCount && sampled.length < maxSamples; i += step) {
    sampled.push([positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]);
  }

  const dists: number[] = [];
  let maxDist = 0;
  for (let i = 0; i < sampled.length; i++) {
    for (let j = i + 1; j < sampled.length; j++) {
      const dx = sampled[i][0] - sampled[j][0];
      const dy = sampled[i][1] - sampled[j][1];
      const dz = sampled[i][2] - sampled[j][2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (Number.isFinite(d)) {
        dists.push(d);
        if (d > maxDist) maxDist = d;
      }
    }
  }

  if (maxDist > 0 && dists.length > 0) {
    for (const d of dists) {
      const idx = Math.min(binCount - 1, Math.floor((d / maxDist) * binCount));
      bins[idx]++;
    }
    for (let i = 0; i < binCount; i++) {
      bins[i] = Number((bins[i] / dists.length).toFixed(4));
    }
  }

  return {
    experimental: true,
    method: 'geometric-d2-shape-distribution',
    disclaimer: 'Similarity is not proof of plagiarism or ownership.',
    bins,
    vertexCount,
    normalizedDiameter: Number(maxDist.toFixed(4)),
  };
}
