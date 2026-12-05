import { useState } from 'react';
import { AlertTriangle, Check, Copy, Info, Loader2, ShieldCheck } from 'lucide-react';
import type { IntegrityDigestState, SniffedMediaInfo } from '../modules/core/types';

interface IntegrityBadgeBarProps {
  sniffed: SniffedMediaInfo;
  integrity: IntegrityDigestState;
  chmHashCovered?: boolean;
  lang: 'ja' | 'en';
}

export function IntegrityBadgeBar({
  sniffed,
  integrity,
  chmHashCovered = false,
  lang,
}: IntegrityBadgeBarProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!integrity.sha256Hex) return;
    await navigator.clipboard.writeText(integrity.sha256Hex).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const pct =
    integrity.totalBytes > 0
      ? Math.min(100, Math.round((integrity.progressBytes / integrity.totalBytes) * 100))
      : 0;

  return (
    <div className="flex flex-col gap-2 rounded-2xl border p-3.5 ga-surface">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{sniffed.sanitizedFilename}</span>
          <span className="rounded-md border px-2 py-0.5 font-mono text-[11px] ga-text-muted" style={{ borderColor: 'var(--ga-border)' }}>
            {sniffed.detectedMime}
          </span>
          <span className="font-mono text-xs ga-text-muted">
            {(sniffed.byteLength / 1048576).toFixed(2)} MiB
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {chmHashCovered ? (
            <span
              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
              style={{
                background: 'var(--ga-success-bg)',
                borderColor: 'var(--ga-success-border)',
                color: 'var(--ga-success-text)',
              }}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {lang === 'ja' ? 'CHM証明ハッシュ一致（暗号検証済）' : 'Matched Verified CHM Proof Hash'}
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
              style={{
                background: 'var(--ga-info-bg)',
                borderColor: 'var(--ga-info-border)',
                color: 'var(--ga-info-text)',
              }}
            >
              <Info className="h-3.5 w-3.5" />
              {lang === 'ja' ? 'ローカル計算のみ（未アップロード）' : 'Local Only • Zero Upload'}
            </span>
          )}
        </div>
      </div>

      {/* Streaming SHA-256 Status */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs" aria-live="polite">
        {integrity.status === 'hashing' && (
          <div className="flex items-center gap-2 ga-text-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>
              {lang === 'ja' ? `ストリーミング SHA-256 計算中 (${pct}%)…` : `Streaming SHA-256 (${pct}%)…`}
            </span>
          </div>
        )}

        {integrity.status === 'ready' && integrity.sha256Hex && (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 font-semibold ga-text-muted">SHA-256:</span>
            <code className="truncate rounded-md bg-black/5 px-2 py-0.5 font-mono text-[11px] dark:bg-white/10">
              {integrity.sha256Hex}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="ga-btn-chip shrink-0"
              aria-label="Copy SHA-256 hash"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? (lang === 'ja' ? 'コピー済' : 'Copied') : 'Copy'}
            </button>
          </div>
        )}

        {integrity.status === 'error' && (
          <span style={{ color: 'var(--ga-error-text)' }}>{integrity.error}</span>
        )}
      </div>

      {/* Warnings (MIME mismatch, .blend source-only notice, etc.) */}
      {sniffed.warnings.length > 0 && (
        <div
          className="flex flex-col gap-1 rounded-xl border px-3 py-2 text-xs"
          style={{
            background: 'var(--ga-warning-bg)',
            borderColor: 'var(--ga-warning-border)',
            color: 'var(--ga-warning-text)',
          }}
        >
          {sniffed.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
