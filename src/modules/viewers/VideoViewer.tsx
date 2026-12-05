import { useEffect, useRef, useState } from 'react';
import { Camera, Film, Gauge, Volume2, VolumeX } from 'lucide-react';
import { globalObjectUrlRegistry } from '../core/objectUrlRegistry';
import { MPM_RESOURCE_BUDGET } from '../core/resourceBudget';
import type { SniffedMediaInfo } from '../core/types';

interface VideoViewerProps {
  file: Blob;
  sniffed: SniffedMediaInfo;
  lang?: 'ja' | 'en';
}

export function VideoViewer({ file, sniffed, lang = 'en' }: VideoViewerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [muted, setMuted] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [meta, setMeta] = useState<{ duration: number; w: number; h: number } | null>(null);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setMeta(null);
    setPosterUrl(null);
    if (file.size > MPM_RESOURCE_BUDGET.videoMaxFileBytes) {
      setObjectUrl(null);
      setError(
        lang === 'ja'
          ? `動画ファイルサイズが安全な上限（${Math.round(MPM_RESOURCE_BUDGET.videoMaxFileBytes / (1024 * 1024 * 1024))} GiB）を超えています。SHA-256 計算は引き続き利用できます。`
          : `Video file size exceeds safe playback limit (${Math.round(MPM_RESOURCE_BUDGET.videoMaxFileBytes / (1024 * 1024 * 1024))} GiB). SHA-256 hashing remains available.`,
      );
      return;
    }
    const url = globalObjectUrlRegistry.create(file);
    setObjectUrl(url);

    return () => {
      const el = videoRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
      globalObjectUrlRegistry.revoke(url);
      setObjectUrl(null);
    };
  }, [file, lang]);

  const handleCapturePoster = () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0 || v.videoHeight === 0) return;
    const scale = Math.min(1, 640 / v.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    setPosterUrl(canvas.toDataURL('image/png'));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ga-surface">
        <div className="flex items-center gap-2 text-xs">
          <Film className="h-4 w-4 text-[var(--ga-accent)]" />
          <span className="font-mono">{sniffed.detectedMime}</span>
          {meta && (
            <span className="font-mono ga-text-muted">
              {meta.w}×{meta.h} • {meta.duration.toFixed(1)}s
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="ga-btn-chip"
            title="Toggle mute"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            {muted ? 'Muted' : 'Audio On'}
          </button>

          <label className="inline-flex items-center gap-1 text-xs ga-text-muted">
            <Gauge className="h-3.5 w-3.5" />
            <select
              value={speed}
              onChange={(e) => {
                const next = Number(e.target.value);
                setSpeed(next);
                if (videoRef.current) videoRef.current.playbackRate = next;
              }}
              className="rounded-lg border px-1.5 py-1 text-xs ga-input"
              aria-label="Playback speed"
            >
              {[0.25, 0.5, 1, 1.25, 1.5, 2].map((r) => (
                <option key={r} value={r}>
                  {r}×
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={handleCapturePoster}
            className="ga-btn-chip"
            title="Capture local poster preview (RAM only)"
          >
            <Camera className="h-3.5 w-3.5" /> Poster Preview
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border px-3 py-2 text-xs"
          style={{
            background: 'var(--ga-error-bg)',
            borderColor: 'var(--ga-error-border)',
            color: 'var(--ga-error-text)',
          }}
        >
          {error}
        </div>
      )}

      <div
        className="flex h-[440px] w-full items-center justify-center overflow-hidden rounded-2xl border bg-black"
        style={{ borderColor: 'var(--ga-border)' }}
      >
        {objectUrl && (
          <video
            ref={videoRef}
            src={objectUrl}
            controls
            muted={muted}
            playsInline
            preload="metadata"
            className="max-h-full max-w-full"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setMeta({ duration: v.duration, w: v.videoWidth, h: v.videoHeight });
            }}
            onError={() => {
              setError(
                'Browser cannot decode this video codec locally (e.g., HEVC or VP9 on unsupported OS). Original file SHA-256 hashing still works normally.',
              );
            }}
          />
        )}
      </div>

      {posterUrl && (
        <div className="flex items-center gap-3 rounded-xl border p-3 text-xs ga-surface">
          <img
            src={posterUrl}
            alt="Captured local poster frame"
            className="h-16 w-28 rounded-lg border object-cover"
            style={{ borderColor: 'var(--ga-border)' }}
          />
          <div>
            <div className="font-semibold">Local Poster Frame Preview (RAM only)</div>
            <div className="ga-text-muted">Original video file bytes remain completely unmodified.</div>
          </div>
        </div>
      )}
    </div>
  );
}
