import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '../src/App';
import { DagGraphVisualizer } from '../src/components/DagGraphVisualizer';
import { BoundedHashQueue } from '../src/modules/core/hashClient';
import { MPM_RESOURCE_BUDGET } from '../src/modules/core/resourceBudget';
import {
  buildLocalVerificationQrPayload,
  evaluateQrAgainstLocalFile,
  parseLocalVerificationUrlHash,
} from '../src/modules/qr/authCard';
import { VideoViewer } from '../src/modules/viewers/VideoViewer';

describe('CHM-MPM UX/UI/DX Transformation & Regression Tests', () => {
  beforeEach(() => {
    localStorage.clear();
    window.location.hash = '';
  });

  it('defaults to Beginner Mode, shows optional onboarding, and exposes 3 primary tasks', () => {
    localStorage.setItem('chm_mpm_lang', 'en');
    render(<App />);

    // Onboarding dialog appears for first-time visitor and can be skipped
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // Three primary beginner tasks are visible
    expect(screen.getByText('A. View a File')).toBeTruthy();
    expect(screen.getByText('B. Check a File')).toBeTruthy();
    expect(screen.getByText('C. Organize a Project')).toBeTruthy();
  });

  it('switches cleanly between Beginner Mode and Detailed Mode with structured tabs', () => {
    localStorage.setItem('chm_mpm_lang', 'en');
    localStorage.setItem('chm_mpm_onboarding_seen', 'yes');
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Detailed' }));
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Asset Explorer' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Relationship Graph' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Verification' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Settings' })).toBeTruthy();
  });

  it('synchronizes document.documentElement.lang when switching languages', () => {
    localStorage.setItem('chm_mpm_lang', 'en');
    localStorage.setItem('chm_mpm_onboarding_seen', 'yes');
    render(<App />);

    expect(document.documentElement.lang).toBe('en');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle language' }));
    expect(document.documentElement.lang).toBe('ja');
  });

  it('displays QR verification info BEFORE any file is loaded and evaluates full SHA-256 + byteLength', () => {
    const fullHex = 'a'.repeat(64);
    const payload = buildLocalVerificationQrPayload({
      projectId: 'proj-1',
      assetId: 'asset-1',
      filename: 'art.png',
      fileFormat: 'PNG',
      sha256Hex: fullHex,
      byteLength: 12345,
      creatorDeclaration: 'Undeclared',
      signatureState: 'manifest-unsigned',
    });
    const hashPart = payload.slice(payload.indexOf('#'));
    const parsed = parseLocalVerificationUrlHash(hashPart);
    expect(parsed).not.toBeNull();
    expect(parsed?.isFullDigest).toBe(true);
    expect(parsed?.sha256).toBe(fullHex);

    // Match confirmed
    const matched = evaluateQrAgainstLocalFile(parsed!, { sha256Hex: fullHex, byteLength: 12345 });
    expect(matched.outcome).toBe('match-confirmed');
    expect(matched.signatureVerified).toBe(false);
    expect(matched.publicKeyAuthenticated).toBe(false);

    // Mismatch on byte length
    const sizeMismatch = evaluateQrAgainstLocalFile(parsed!, { sha256Hex: fullHex, byteLength: 999 });
    expect(sizeMismatch.outcome).toBe('mismatch-detected');

    // Renders in App even with NO file loaded
    localStorage.setItem('chm_mpm_lang', 'en');
    localStorage.setItem('chm_mpm_onboarding_seen', 'yes');
    window.location.hash = hashPart;
    render(<App />);
    expect(screen.getByLabelText('QR Local Verification')).toBeTruthy();
    expect(screen.getByText('Not Yet Verified')).toBeTruthy();
  });

  it('enforces bounded concurrency and supports cancellation in BoundedHashQueue', async () => {
    const queue = new BoundedHashQueue(2);
    let active = 0;
    let maxObserved = 0;

    const makeJob = (ms: number) => async () => {
      active++;
      maxObserved = Math.max(maxObserved, active);
      await new Promise((r) => setTimeout(r, ms));
      active--;
      return 'ok';
    };

    const ac = new AbortController();
    const p1 = queue.enqueue(makeJob(25));
    const p2 = queue.enqueue(makeJob(25));
    const p3 = queue.enqueue(makeJob(25), ac.signal);
    ac.abort();

    await expect(p3).rejects.toThrow(/aborted/i);
    await Promise.all([p1, p2]);
    expect(maxObserved).toBeLessThanOrEqual(2);
  });

  it('enforces videoMaxFileBytes budget in VideoViewer', () => {
    const fakeHugeBlob = { size: MPM_RESOURCE_BUDGET.videoMaxFileBytes + 1 } as unknown as Blob;
    render(
      <VideoViewer
        file={fakeHugeBlob}
        sniffed={{
          detectedMime: 'video/mp4',
          declaredMime: 'video/mp4',
          mimeMismatch: false,
          extension: 'mp4',
          fileFormat: 'MP4',
          isKnownFormat: true,
          sanitizedFilename: 'huge.mp4',
          viewerKind: 'video',
          isAnimated: false,
          byteLength: MPM_RESOURCE_BUDGET.videoMaxFileBytes + 1,
          warnings: [],
        }}
        lang="en"
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('exceeds safe playback limit');
  });

  it('renders interactive SVG DAG visualizer with accessible structured list and node selection', () => {
    const onSelect = vi.fn();
    render(
      <DagGraphVisualizer
        assets={[
          {
            assetId: 'src-1',
            filename: 'scene.blend',
            mimeType: 'application/x-blender',
            fileFormat: 'BLEND',
            byteLength: 4096,
            sha256: 'a'.repeat(64),
            mediaKind: 'source-only',
          },
          {
            assetId: 'exp-1',
            filename: 'scene.glb',
            mimeType: 'model/gltf-binary',
            fileFormat: 'GLB',
            byteLength: 2048,
            sha256: 'b'.repeat(64),
            mediaKind: '3d',
          },
        ]}
        relationships={[
          {
            fromAssetId: 'src-1',
            toAssetId: 'exp-1',
            type: 'declared-export',
          },
        ]}
        selectedAssetId="src-1"
        onSelectAsset={onSelect}
        lang="ja"
      />,
    );

    expect(screen.getByText('DAG 正常（循環なし）')).toBeTruthy();
    expect(screen.getByText('アクセシブルな構造化リスト表示')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'scene.glb (3d)' }));
    expect(onSelect).toHaveBeenCalledWith('exp-1');
  });
});
