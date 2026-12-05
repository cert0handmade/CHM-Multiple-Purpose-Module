import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  CHM_MPM_SIGNING_DOMAIN_PREFIX,
  buildMpmSigningBytes,
  validateSignResponseEvent,
} from '../src/modules/chm-adapter/signerBridge';
import {
  evaluatePerformanceTier,
  shouldCullSubMesh,
  shouldDowngradeTierForFps,
  TIER_POLICIES,
} from '../src/modules/core/deviceProfiler';
import {
  GalleryDeck,
  GALLERY_SCENE_TABS,
  type GalleryDeckItem,
} from '../src/components/GalleryDeck';

describe('Core Signer Bridge (postMessage security)', () => {
  it('prepends CHM-MPM-MANIFEST1\\0 domain separation prefix', () => {
    const payload = new TextEncoder().encode('{"hello":"world"}');
    const signingBytes = buildMpmSigningBytes(payload);
    const decoded = new TextDecoder().decode(signingBytes);
    expect(decoded.startsWith(CHM_MPM_SIGNING_DOMAIN_PREFIX)).toBe(true);
    expect(decoded.endsWith('{"hello":"world"}')).toBe(true);
  });

  it('rejects responses from spoofed origins or mismatched requestIds', () => {
    const validResponse = {
      type: 'CHM_SIGN_RESPONSE',
      requestId: 'req-123',
      status: 'approved',
      publicKeyHex: 'a'.repeat(64),
      signatureHex: 'b'.repeat(128),
    };

    expect(
      validateSignResponseEvent(
        'https://evil.example.com',
        validResponse,
        'https://www.certified-handmade.com',
        'req-123',
      ),
    ).toBeNull();

    expect(
      validateSignResponseEvent(
        'https://www.certified-handmade.com',
        validResponse,
        'https://www.certified-handmade.com',
        'req-other',
      ),
    ).toBeNull();

    expect(
      validateSignResponseEvent(
        'https://www.certified-handmade.com',
        validResponse,
        'https://www.certified-handmade.com',
        'req-123',
      ),
    ).not.toBeNull();
  });
});

describe('Device Capability Profiler & 3D Auto-Culling', () => {
  it('assigns Tier 3 (no WebGL) for software renderers or >500k triangles', () => {
    expect(
      evaluatePerformanceTier({ webglRenderer: 'Google SwiftShader' }).tier,
    ).toBe(3);
    expect(evaluatePerformanceTier({ triangleCount: 600_000 }).tier).toBe(3);
  });

  it('assigns Tier 2 (Auto-Culling) for low-spec mobile devices', () => {
    const policy = evaluatePerformanceTier({
      hardwareConcurrency: 2,
      deviceMemoryGb: 2,
      isMobile: true,
    });
    expect(policy.tier).toBe(2);
    expect(policy.forceBackfaceCulling).toBe(true);
    expect(policy.downgradeToLambert).toBe(true);
    expect(policy.maxWorkerConcurrency).toBe(1);
  });

  it('culls tiny decorative sub-meshes on Tier 2 and downgrades when FPS < 24', () => {
    expect(shouldCullSubMesh(0.01, 1.0, TIER_POLICIES[2])).toBe(true);
    expect(shouldCullSubMesh(0.2, 1.0, TIER_POLICIES[2])).toBe(false);
    expect(shouldCullSubMesh(0.01, 1.0, TIER_POLICIES[0])).toBe(false);

    expect(shouldDowngradeTierForFps(0, 18)).toBe(1);
    expect(shouldDowngradeTierForFps(2, 15)).toBe(3);
    expect(shouldDowngradeTierForFps(1, 55)).toBe(1);
  });
});

describe('GalleryDeck 5-Scene Pull-Tabs & Load Balancing', () => {
  const sampleItems: GalleryDeckItem[] = [
    { id: '1', title: 'hero_art.png', scene: 'art', verified: true },
    { id: '2', title: 'walk_cycle.gif', scene: 'gif', verified: true },
    { id: '3', title: 'bgm_theme.wav', scene: 'audio', verified: false },
    { id: '4', title: 'pv_clip.mp4', scene: 'video', verified: true },
    {
      id: '5',
      title: 'character.glb',
      scene: '3d',
      verified: true,
      triangleCount: 180_000,
      sha256Short: '9f8a7b6c',
    },
  ];

  it('renders all 5 scene pull-tabs and triggers onSceneUnload when switching', () => {
    const onSceneUnload = vi.fn();
    render(
      <GalleryDeck
        items={sampleItems}
        forcedTier={2}
        onSceneUnload={onSceneUnload}
      />,
    );

    expect(GALLERY_SCENE_TABS).toHaveLength(5);
    expect(screen.getByRole('tab', { name: /イラスト\(Art\)/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /GIF/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /音源/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /動画/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /3Dモデル/ })).toBeTruthy();

    // Simple mode shows friendly low-spec badge, hides advance diagnostics
    expect(screen.getByTestId('low-spec-badge').textContent).toContain(
      'かるい表示モード',
    );
    expect(screen.queryByTestId('advance-perf-bar')).toBeNull();

    // Switch to 3D scene -> unloads 'art' scene
    fireEvent.click(screen.getByRole('tab', { name: /3Dモデル/ }));
    expect(onSceneUnload).toHaveBeenCalledWith('art');
    expect(screen.getByText('character.glb')).toBeTruthy();

    // Switch to Advance mode -> reveals diagnostics bar
    fireEvent.click(screen.getByRole('button', { name: /詳細（アドバンス）/ }));
    expect(screen.getByTestId('advance-perf-bar')).toBeTruthy();
  });
});
