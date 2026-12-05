import { FileArchive, ShieldCheck } from 'lucide-react';
import type { SniffedMediaInfo } from '../core/types';

interface SourceOnlyCardProps {
  sniffed: SniffedMediaInfo;
}

export function SourceOnlyCard({ sniffed }: SourceOnlyCardProps) {
  return (
    <div
      className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-2xl border p-8 text-center ga-surface"
      style={{ borderColor: 'var(--ga-border)' }}
    >
      <div
        className="flex h-14 w-14 items-center justify-center rounded-2xl"
        style={{ background: 'var(--ga-accent-soft)', color: 'var(--ga-accent)' }}
      >
        <FileArchive className="h-7 w-7" />
      </div>
      <div className="text-base font-semibold">{sniffed.sanitizedFilename}</div>
      <div className="font-mono text-xs ga-text-muted">
        {sniffed.detectedMime} • {(sniffed.byteLength / 1048576).toFixed(2)} MiB
      </div>
      <p className="max-w-md text-xs ga-text-secondary">
        This source format (e.g., Blender <code>.blend</code>, RAW <code>.dng</code>,{' '}
        <code>.psd</code>, <code>.clip</code>, <code>.kra</code>) is not rendered directly in the
        browser. Its exact SHA-256 hash is computed locally so you can link it as a{' '}
        <strong>Source Asset</strong> to exported renders, GLB models, or videos in your provenance
        graph.
      </p>
      <span
        className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
        style={{
          background: 'var(--ga-info-bg)',
          borderColor: 'var(--ga-info-border)',
          color: 'var(--ga-info-text)',
        }}
      >
        <ShieldCheck className="h-3.5 w-3.5" /> Original source bytes remain untouched & local
      </span>
    </div>
  );
}
