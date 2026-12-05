import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { UnifiedAssetInspector } from '../src/components/UnifiedAssetInspector';
import type { SniffedMediaInfo } from '../src/modules/core/types';
import {
  createEmptyManifest,
  finalizeUnsignedManifest,
  parseAndVerifyManifest,
  signManifestWithSeedForTests,
} from '../src/modules/manifest/manifest';

const SAMPLE_SNIFFED_GLB: SniffedMediaInfo = {
  detectedMime: 'model/gltf-binary',
  declaredMime: 'model/gltf-binary',
  mimeMismatch: false,
  extension: 'glb',
  fileFormat: 'GLB',
  isKnownFormat: true,
  sanitizedFilename: 'character.glb',
  viewerKind: '3d',
  isAnimated: false,
  byteLength: 4096,
  warnings: [],
};

describe('UnifiedAssetInspector UI & Mobile/Epistemic Behavior', () => {
  it('separates File Hash Match from Signature Valid and never shows green VERIFIED for hash-only match', async () => {
    const manifest = createEmptyManifest('1.1');
    manifest.assets = [
      {
        assetId: 'asset-glb-1',
        filename: 'character.glb',
        mimeType: 'model/gltf-binary',
        fileFormat: 'GLB',
        byteLength: 4096,
        sha256: 'a'.repeat(64),
        mediaKind: '3d',
      },
    ];
    const unsignedVerify = await parseAndVerifyManifest(
      JSON.stringify(finalizeUnsignedManifest(manifest)),
    );

    render(
      <UnifiedAssetInspector
        assetId="asset-glb-1"
        sniffed={SAMPLE_SNIFFED_GLB}
        integrity={{
          status: 'ready',
          progressBytes: 4096,
          totalBytes: 4096,
          sha256Hex: 'a'.repeat(64),
        }}
        manifest={manifest}
        manifestVerify={unsignedVerify}
        chmResult={null}
        gltfReport={null}
        modelStats={null}
        previewDataUrl={null}
        onChangeManifest={vi.fn()}
        onSelectAsset={vi.fn()}
        lang="en"
        previewSlot={<div data-testid="mock-preview">3D Preview</div>}
      />,
    );

    expect(screen.getByTestId('mock-preview')).toBeTruthy();
    expect(screen.getByText('File Hash Match')).toBeTruthy();
    expect(screen.getByText('Manifest Unsigned')).toBeTruthy();
    // Must NOT display Signature Valid when manifest is unsigned
    expect(screen.queryByText('Signature Valid')).toBeNull();
    // QR Authentication Card rendered locally with SVG image
    expect(screen.getByAltText('Local verification QR code')).toBeTruthy();
  });

  it('displays Signature Valid independently alongside Creator Key Unverified and supports BLEND -> GLB quick link', async () => {
    const manifest = createEmptyManifest('1.1');
    manifest.assets = [
      {
        assetId: 'blend-1',
        filename: 'character.blend',
        mimeType: 'application/x-blender',
        fileFormat: 'BLEND',
        byteLength: 8192,
        sha256: 'b'.repeat(64),
        mediaKind: 'source-only',
      },
      {
        assetId: 'glb-1',
        filename: 'character.glb',
        mimeType: 'model/gltf-binary',
        fileFormat: 'GLB',
        byteLength: 4096,
        sha256: 'a'.repeat(64),
        mediaKind: '3d',
      },
    ];
    const seed = new Uint8Array(32).fill(5);
    const signed = signManifestWithSeedForTests(manifest, seed);
    const signedVerify = await parseAndVerifyManifest(JSON.stringify(signed));
    const onChange = vi.fn();

    render(
      <UnifiedAssetInspector
        assetId="glb-1"
        sniffed={SAMPLE_SNIFFED_GLB}
        integrity={{
          status: 'ready',
          progressBytes: 4096,
          totalBytes: 4096,
          sha256Hex: 'a'.repeat(64),
        }}
        manifest={signed}
        manifestVerify={signedVerify}
        chmResult={null}
        gltfReport={null}
        modelStats={null}
        previewDataUrl={null}
        onChangeManifest={onChange}
        onSelectAsset={vi.fn()}
        lang="en"
        previewSlot={<div>Preview</div>}
      />,
    );

    expect(screen.getByText('Signature Valid')).toBeTruthy();
    expect(screen.getByText('Creator Key Unverified')).toBeTruthy();

    // Quick BLEND -> GLB declared-export button
    const linkBtn = screen.getByRole('button', {
      name: /character\.blend → character\.glb \(declared-export\)/i,
    });
    fireEvent.click(linkBtn);
    expect(onChange).toHaveBeenCalledTimes(1);
    const updatedManifest = onChange.mock.calls[0][0];
    expect(updatedManifest.relationships).toHaveLength(1);
    expect(updatedManifest.relationships[0].type).toBe('declared-export');
    expect(updatedManifest.relationships[0].fromAssetId).toBe('blend-1');
    expect(updatedManifest.relationships[0].toAssetId).toBe('glb-1');
  });

  it('shows Unsupported Format badge for unrecognized binary blobs and preserves responsive mobile layout', () => {
    const unknownSniffed: SniffedMediaInfo = {
      detectedMime: 'application/octet-stream',
      declaredMime: '',
      mimeMismatch: false,
      extension: 'xyz',
      fileFormat: 'XYZ',
      isKnownFormat: false,
      sanitizedFilename: 'unknown.xyz',
      viewerKind: 'source-only',
      isAnimated: false,
      byteLength: 512,
      warnings: [],
    };

    const { container } = render(
      <UnifiedAssetInspector
        assetId="unk-1"
        sniffed={unknownSniffed}
        integrity={{
          status: 'ready',
          progressBytes: 512,
          totalBytes: 512,
          sha256Hex: 'c'.repeat(64),
        }}
        manifest={createEmptyManifest('1.1')}
        manifestVerify={null}
        chmResult={null}
        gltfReport={null}
        modelStats={null}
        previewDataUrl={null}
        onChangeManifest={vi.fn()}
        onSelectAsset={vi.fn()}
        lang="en"
        previewSlot={<div>Source Only</div>}
      />,
    );

    expect(screen.getByText('Unsupported Format')).toBeTruthy();
    expect(screen.getAllByText('Manifest Missing')).toHaveLength(2);
    // Responsive Tailwind grid classes present for mobile/tablet/desktop adaptation
    expect(container.innerHTML).toContain('lg:grid-cols-2');
    expect(container.innerHTML).toContain('sm:grid-cols-3');
  });
});
