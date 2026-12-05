/**
 * Device Capability Profiler & 3D Auto-Culling Policy (Tier 0 - Tier 3)
 *
 * Detects low-spec devices automatically BEFORE initializing heavy WebGL
 * contexts, and provides runtime FPS-based auto-downgrade + mesh culling rules.
 */

export type PerformanceTier = 0 | 1 | 2 | 3;

export interface DeviceSignals {
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  isMobile?: boolean;
  prefersReducedMotion?: boolean;
  webglRenderer?: string;
  maxTextureSize?: number;
  triangleCount?: number;
}

export interface TierPolicy {
  tier: PerformanceTier;
  labelJa: string;
  labelEn: string;
  enableWebGL: boolean;
  maxDpr: number;
  enableShadows: boolean;
  enableAntialias: boolean;
  maxTextureDimension: number;
  /** Minimum bounding-sphere radius ratio relative to model root to keep visible */
  smallMeshCullRatio: number;
  forceBackfaceCulling: boolean;
  downgradeToLambert: boolean;
  onDemandRenderOnly: boolean;
  maxWorkerConcurrency: number;
  maxConcurrentGifPlay: number;
}

export const TIER_POLICIES: Record<PerformanceTier, TierPolicy> = {
  0: {
    tier: 0,
    labelJa: 'フル品質',
    labelEn: 'Full',
    enableWebGL: true,
    maxDpr: 2.0,
    enableShadows: true,
    enableAntialias: true,
    maxTextureDimension: 4096,
    smallMeshCullRatio: 0,
    forceBackfaceCulling: false,
    downgradeToLambert: false,
    onDemandRenderOnly: true,
    maxWorkerConcurrency: 4,
    maxConcurrentGifPlay: 3,
  },
  1: {
    tier: 1,
    labelJa: 'バランス',
    labelEn: 'Balanced',
    enableWebGL: true,
    maxDpr: 1.0,
    enableShadows: false,
    enableAntialias: true,
    maxTextureDimension: 2048,
    smallMeshCullRatio: 0.005,
    forceBackfaceCulling: true,
    downgradeToLambert: false,
    onDemandRenderOnly: true,
    maxWorkerConcurrency: 2,
    maxConcurrentGifPlay: 2,
  },
  2: {
    tier: 2,
    labelJa: 'かるい表示モード（自動カリング）',
    labelEn: 'Low-Spec (Auto-Culling)',
    enableWebGL: true,
    maxDpr: 1.0,
    enableShadows: false,
    enableAntialias: false,
    maxTextureDimension: 1024,
    smallMeshCullRatio: 0.025,
    forceBackfaceCulling: true,
    downgradeToLambert: true,
    onDemandRenderOnly: true,
    maxWorkerConcurrency: 1,
    maxConcurrentGifPlay: 1,
  },
  3: {
    tier: 3,
    labelJa: '超軽量・静的プレビューモード',
    labelEn: 'Ultra-Safe Static Preview',
    enableWebGL: false,
    maxDpr: 1.0,
    enableShadows: false,
    enableAntialias: false,
    maxTextureDimension: 512,
    smallMeshCullRatio: 1.0,
    forceBackfaceCulling: true,
    downgradeToLambert: true,
    onDemandRenderOnly: true,
    maxWorkerConcurrency: 1,
    maxConcurrentGifPlay: 0,
  },
};

const SOFTWARE_RENDERER_PATTERN = /swiftshader|llvmpipe|software|microsoft basic render/i;

/**
 * Pure deterministic evaluator that maps device & model signals to a PerformanceTier.
 */
export function evaluatePerformanceTier(signals: DeviceSignals): TierPolicy {
  // Hard guard: software renderer or extreme triangle count -> Tier 3 (No WebGL)
  if (
    (signals.webglRenderer && SOFTWARE_RENDERER_PATTERN.test(signals.webglRenderer)) ||
    (typeof signals.triangleCount === 'number' && signals.triangleCount > 500_000)
  ) {
    return TIER_POLICIES[3];
  }

  let penalty = 0;

  if (typeof signals.hardwareConcurrency === 'number') {
    if (signals.hardwareConcurrency <= 2) penalty += 2;
    else if (signals.hardwareConcurrency <= 4) penalty += 1;
  }

  if (typeof signals.deviceMemoryGb === 'number') {
    if (signals.deviceMemoryGb <= 2) penalty += 2;
    else if (signals.deviceMemoryGb <= 4) penalty += 1;
  }

  if (signals.isMobile) penalty += 1;
  if (signals.prefersReducedMotion) penalty += 1;
  if (typeof signals.maxTextureSize === 'number' && signals.maxTextureSize <= 4096) {
    penalty += 1;
  }
  if (typeof signals.triangleCount === 'number' && signals.triangleCount > 150_000) {
    penalty += 1;
  }

  if (penalty >= 4) return TIER_POLICIES[2];
  if (penalty >= 2) return TIER_POLICIES[1];
  return TIER_POLICIES[0];
}

/**
 * Runtime FPS-based auto-downgrade helper.
 * If 30-frame moving average drops below 24fps, steps down one tier (max Tier 3).
 */
export function shouldDowngradeTierForFps(
  currentTier: PerformanceTier,
  averageFps: number,
): PerformanceTier {
  if (averageFps < 24 && currentTier < 3) {
    return (currentTier + 1) as PerformanceTier;
  }
  return currentTier;
}

/**
 * Decides whether a sub-mesh should be culled on low-spec tiers based on
 * its bounding-sphere radius relative to the model's root bounding-sphere radius.
 */
export function shouldCullSubMesh(
  meshRadius: number,
  rootRadius: number,
  policy: TierPolicy,
): boolean {
  if (policy.smallMeshCullRatio <= 0 || rootRadius <= 0) return false;
  return meshRadius / rootRadius < policy.smallMeshCullRatio;
}

/**
 * Collects live browser signals safely (works in SSR / jsdom without throwing).
 */
export function detectBrowserDevicePolicy(triangleCount?: number): TierPolicy {
  if (typeof navigator === 'undefined') {
    return TIER_POLICIES[1];
  }

  const nav = navigator as Navigator & { deviceMemory?: number };
  const isMobile = /Android|iPhone|iPad|iPod/i.test(nav.userAgent ?? '');
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return evaluatePerformanceTier({
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemoryGb: nav.deviceMemory,
    isMobile,
    prefersReducedMotion,
    triangleCount,
  });
}
