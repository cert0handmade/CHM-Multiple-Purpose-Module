import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { globalObjectUrlRegistry } from '../core/objectUrlRegistry';
import { MPM_RESOURCE_BUDGET } from '../core/resourceBudget';
import type { SniffedMediaInfo } from '../core/types';

interface AnimationViewerProps {
  file: Blob;
  sniffed: SniffedMediaInfo;
  reducedMotion: boolean;
}

interface AnimationHeaderStats {
  frameCount?: number;
  loopCount?: number;
  supportsImageDecoder: boolean;
}

export function AnimationViewer({ file, sniffed, reducedMotion }: AnimationViewerProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(!reducedMotion);
  const [frameIndex, setFrameIndex] = useState(0);
  const [stats, setStats] = useState<AnimationHeaderStats>({ supportsImageDecoder: false });
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const decoderRef = useRef<ImageDecoder | null>(null);

  useEffect(() => {
    setPlaying(!reducedMotion);
  }, [reducedMotion, file]);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    setError(null);
    setFrameIndex(0);

    if (file.size > MPM_RESOURCE_BUDGET.animationMaxFileBytes) {
      setError('Animated image exceeds 50 MiB safe memory limit. SHA-256 hashing remains available.');
      return;
    }

    createdUrl = globalObjectUrlRegistry.create(file);
    setObjectUrl(createdUrl);

    const hasImageDecoder = typeof window !== 'undefined' && 'ImageDecoder' in window;

    async function initDecoder() {
      if (!hasImageDecoder) {
        setStats({ supportsImageDecoder: false });
        return;
      }
      try {
        const mime = sniffed.detectedMime === 'image/apng' ? 'image/png' : sniffed.detectedMime;
        const supported = await ImageDecoder.isTypeSupported(mime);
        if (!supported || cancelled) {
          setStats({ supportsImageDecoder: false });
          return;
        }
        const decoder = new ImageDecoder({ data: file.stream(), type: mime });
        await decoder.tracks.ready;
        if (cancelled) {
          decoder.close();
          return;
        }
        decoderRef.current = decoder;
        const track = decoder.tracks.selectedTrack;
        setStats({
          frameCount: track?.frameCount,
          loopCount: track?.repetitionCount,
          supportsImageDecoder: true,
        });

        // Draw Frame 0 immediately for paused/reduced-motion state
        const result = await decoder.decode({ frameIndex: 0 });
        if (!cancelled && canvasRef.current) {
          const ctx = canvasRef.current.getContext('2d');
          canvasRef.current.width = result.image.displayWidth;
          canvasRef.current.height = result.image.displayHeight;
          ctx?.drawImage(result.image, 0, 0);
        }
        result.image.close();
      } catch {
        if (!cancelled) setStats({ supportsImageDecoder: false });
      }
    }

    void initDecoder();

    return () => {
      cancelled = true;
      decoderRef.current?.close();
      decoderRef.current = null;
      if (createdUrl) globalObjectUrlRegistry.revoke(createdUrl);
      setObjectUrl(null);
    };
  }, [file, sniffed.detectedMime]);

  const drawFrame = async (targetIdx: number) => {
    const decoder = decoderRef.current;
    if (!decoder || !canvasRef.current) return;
    const maxFrames = Math.min(
      stats.frameCount ?? 1,
      MPM_RESOURCE_BUDGET.animationMaxScrubFrames,
    );
    const wrapped = ((targetIdx % maxFrames) + maxFrames) % maxFrames;
    try {
      const result = await decoder.decode({ frameIndex: wrapped });
      const ctx = canvasRef.current.getContext('2d');
      canvasRef.current.width = result.image.displayWidth;
      canvasRef.current.height = result.image.displayHeight;
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      ctx?.drawImage(result.image, 0, 0);
      result.image.close(); // Immediately free GPU/RAM frame
      setFrameIndex(wrapped);
    } catch {
      // ignore frame decode error
    }
  };

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-2xl border p-6 text-center text-xs"
        style={{
          background: 'var(--ga-error-bg)',
          borderColor: 'var(--ga-error-border)',
          color: 'var(--ga-error-text)',
        }}
      >
        {error}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ga-surface">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="ga-btn-chip ga-btn-chip-active"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? 'Pause' : 'Play'}
          </button>

          {stats.supportsImageDecoder && (
            <>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  void drawFrame(frameIndex - 1);
                }}
                className="ga-btn-icon"
                aria-label="Previous frame"
                title="Previous frame"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  void drawFrame(frameIndex + 1);
                }}
                className="ga-btn-icon"
                aria-label="Next frame"
                title="Next frame"
              >
                <SkipForward className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  void drawFrame(0);
                }}
                className="ga-btn-icon"
                aria-label="Reset to frame 0"
                title="Frame 0"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono ga-text-muted">
          {stats.frameCount !== undefined && (
            <span>
              Frame {playing ? 'Playing' : `${frameIndex + 1}`} / {stats.frameCount}
            </span>
          )}
          {stats.loopCount !== undefined && (
            <span>Loops: {stats.loopCount === Infinity || stats.loopCount === 0 ? '∞' : stats.loopCount}</span>
          )}
          {!stats.supportsImageDecoder && (
            <span className="italic">Native playback (ImageDecoder frame-stepping unavailable in this browser)</span>
          )}
        </div>
      </div>

      <div
        className="chm-checkerboard flex h-[440px] w-full items-center justify-center overflow-hidden rounded-2xl border p-4"
        style={{ borderColor: 'var(--ga-border)' }}
      >
        {playing && objectUrl ? (
          <img
            src={objectUrl}
            alt={sniffed.sanitizedFilename}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <canvas
            ref={canvasRef}
            className="max-h-full max-w-full object-contain"
            aria-label={`Paused frame ${frameIndex + 1} of ${sniffed.sanitizedFilename}`}
          />
        )}
      </div>
    </div>
  );
}
