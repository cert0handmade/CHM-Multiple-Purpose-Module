import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Grid,
  Info,
  Maximize2,
  RotateCcw,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { extractPhotoMetadata } from '../core/exifParser';
import type { ExtractedPhotoMetadata } from '../core/exifParser';
import { globalObjectUrlRegistry } from '../core/objectUrlRegistry';
import {
  MPM_RESOURCE_BUDGET,
  preflightValidateJpeg,
  preflightValidatePng,
  preflightValidateWebp,
  scanSvgSecurity,
} from '../core/resourceBudget';
import type { SniffedMediaInfo } from '../core/types';

interface PhotoViewerProps {
  file: Blob;
  sniffed: SniffedMediaInfo;
  lang?: 'ja' | 'en';
}

export function PhotoViewer({ file, sniffed, lang = 'en' }: PhotoViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [svgWarnings, setSvgWarnings] = useState<string[]>([]);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [checkerboard, setCheckerboard] = useState(true);
  const [showMeta, setShowMeta] = useState(false);
  const [exifMeta, setExifMeta] = useState<ExtractedPhotoMetadata | null>(null);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    setError(null);
    setSvgWarnings([]);
    setNaturalSize(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setExifMeta(null);

    async function prepare() {
      if (file.size > MPM_RESOURCE_BUDGET.imageMaxFileBytes) {
        setError(
          `File size (${(file.size / 1048576).toFixed(1)} MiB) exceeds safe photo decode limit (50 MiB). SHA-256 hashing still runs safely.`,
        );
        return;
      }

      if (sniffed.detectedMime === 'image/svg+xml') {
        const text = await file.text();
        if (cancelled) return;
        const scan = scanSvgSecurity(text, file.size);
        setSvgWarnings(scan.findings);
        if (scan.blocked) {
          setError(scan.findings[0] ?? 'SVG blocked by security policy.');
          return;
        }
        const safeBlob = new Blob([text], { type: 'image/svg+xml' });
        createdUrl = globalObjectUrlRegistry.create(safeBlob);
        setObjectUrl(createdUrl);
        return;
      }

      // Pre-flight header & decompression-bomb validation
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (cancelled) return;

      if (sniffed.detectedMime === 'image/png') {
        const check = preflightValidatePng(bytes);
        if (!check.ok) {
          setError(check.errorMessage ?? 'PNG failed pre-flight safety check.');
          return;
        }
      } else if (sniffed.detectedMime === 'image/jpeg') {
        const check = preflightValidateJpeg(bytes);
        if (!check.ok) {
          setError(check.errorMessage ?? 'JPEG failed pre-flight safety check.');
          return;
        }
      } else if (sniffed.detectedMime === 'image/webp') {
        const check = preflightValidateWebp(bytes);
        if (!check.ok) {
          setError(check.errorMessage ?? 'WebP failed pre-flight safety check.');
          return;
        }
      }

      createdUrl = globalObjectUrlRegistry.create(file);
      setObjectUrl(createdUrl);

      const meta = await extractPhotoMetadata(file).catch(() => null);
      if (!cancelled && meta) setExifMeta(meta);
    }

    void prepare();

    return () => {
      cancelled = true;
      if (createdUrl) {
        globalObjectUrlRegistry.revoke(createdUrl);
      }
      setObjectUrl(null);
    };
  }, [file, sniffed.detectedMime]);

  const handleReset = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleFullscreen = () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void containerRef.current.requestFullscreen?.();
    }
  };

  if (error) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center justify-center gap-3 rounded-2xl border p-8 text-center"
        style={{
          background: 'var(--ga-error-bg)',
          borderColor: 'var(--ga-error-border)',
          color: 'var(--ga-error-text)',
        }}
      >
        <ShieldAlert className="h-8 w-8" />
        <p className="text-sm font-semibold">
          {lang === 'ja' ? '写真ビューアー安全ガード' : 'Photo Viewer Safety Guard'}
        </p>
        <p className="max-w-md text-xs opacity-90">{error}</p>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="flex flex-col gap-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ga-surface">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.1, Number((z / 1.25).toFixed(2))))}
            className="ga-btn-icon"
            aria-label={lang === 'ja' ? '縮小' : 'Zoom out'}
            title={lang === 'ja' ? '縮小' : 'Zoom out'}
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="min-w-[54px] text-center text-xs font-mono font-semibold">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(16, Number((z * 1.25).toFixed(2))))}
            className="ga-btn-icon"
            aria-label={lang === 'ja' ? '拡大' : 'Zoom in'}
            title={lang === 'ja' ? '拡大' : 'Zoom in'}
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="ga-btn-chip"
            title={lang === 'ja' ? '画面に合わせる' : 'Fit to screen'}
          >
            <RotateCcw className="h-3.5 w-3.5" /> {lang === 'ja' ? '全体表示' : 'Fit'}
          </button>
          <button
            type="button"
            onClick={() => setCheckerboard((c) => !c)}
            className={`ga-btn-chip ${checkerboard ? 'ga-btn-chip-active' : ''}`}
            title={lang === 'ja' ? '透過グリッド切替' : 'Toggle transparency grid'}
          >
            <Grid className="h-3.5 w-3.5" /> {lang === 'ja' ? 'グリッド' : 'Grid'}
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {naturalSize && (
            <span className="font-mono ga-text-muted">
              {naturalSize.w} × {naturalSize.h} px
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowMeta((s) => !s)}
            className={`ga-btn-chip ${showMeta ? 'ga-btn-chip-active' : ''}`}
          >
            <Info className="h-3.5 w-3.5" /> EXIF / ICC
          </button>
          <button
            type="button"
            onClick={handleFullscreen}
            className="ga-btn-icon"
            aria-label={lang === 'ja' ? '全画面切替' : 'Toggle fullscreen'}
            title={lang === 'ja' ? '全画面' : 'Fullscreen'}
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* GPS Privacy Warning */}
      {exifMeta?.hasGpsTags && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs"
          style={{
            background: 'var(--ga-warning-bg)',
            borderColor: 'var(--ga-warning-border)',
            color: 'var(--ga-warning-text)',
          }}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {lang === 'ja' ? (
              <>
                <strong>GPS / 位置情報 EXIF を検出しました:</strong> 原本ファイルは変更されず、エクスポートする
                .chmproj.json には既定で含まれません。
              </>
            ) : (
              <>
                <strong>GPS / Location EXIF Detected:</strong> Original bytes are untouched, and EXIF
                metadata is excluded from exported `.chmproj.json` manifests by default.
              </>
            )}
          </span>
        </div>
      )}

      {/* SVG Sandboxed Notice */}
      {svgWarnings.length > 0 && (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-xl border px-3 py-2 text-xs"
          style={{
            background: 'var(--ga-warning-bg)',
            borderColor: 'var(--ga-warning-border)',
            color: 'var(--ga-warning-text)',
          }}
        >
          <strong>SVG Security Notice (Rendered strictly inside sandboxed &lt;img&gt;):</strong>
          <ul className="list-disc pl-4">
            {svgWarnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Viewport */}
      <div
        className={`relative flex h-[440px] w-full items-center justify-center overflow-hidden rounded-2xl border select-none ${
          checkerboard ? 'chm-checkerboard' : 'bg-[var(--ga-bg-tint)]'
        }`}
        style={{ borderColor: 'var(--ga-border)', cursor: dragging ? 'grabbing' : 'grab' }}
        onWheel={(e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
          setZoom((z) => Math.min(16, Math.max(0.1, Number((z * factor).toFixed(2)))));
        }}
        onPointerDown={(e) => {
          setDragging(true);
          setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
        }}
        onPointerUp={() => setDragging(false)}
        onDoubleClick={() => {
          if (zoom === 1) setZoom(2);
          else handleReset();
        }}
      >
        {objectUrl && (
          <img
            src={objectUrl}
            alt={sniffed.sanitizedFilename}
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
            }}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              imageRendering: zoom >= 4 ? 'pixelated' : 'auto',
              maxHeight: '100%',
              maxWidth: '100%',
              objectFit: 'contain',
              transition: dragging ? 'none' : 'transform 100ms ease-out',
            }}
          />
        )}
      </div>

      {/* Collapsible EXIF/ICC Metadata */}
      {showMeta && (
        <div className="grid grid-cols-2 gap-2 rounded-xl border p-3 text-xs sm:grid-cols-3 ga-surface">
          <div>
            <div className="ga-text-muted">Orientation</div>
            <div className="font-mono">{exifMeta?.orientation ?? 'Default (1)'}</div>
          </div>
          <div>
            <div className="ga-text-muted">Camera</div>
            <div className="font-mono">
              {[exifMeta?.make, exifMeta?.model].filter(Boolean).join(' ') || 'Not present'}
            </div>
          </div>
          <div>
            <div className="ga-text-muted">Software</div>
            <div className="font-mono">{exifMeta?.software || 'Not present'}</div>
          </div>
          <div>
            <div className="ga-text-muted">EXIF DateTime</div>
            <div className="font-mono">{exifMeta?.dateTime || 'Not present'}</div>
          </div>
          <div>
            <div className="ga-text-muted">ICC Profile</div>
            <div className="font-mono">{exifMeta?.iccProfileName || 'Standard / sRGB'}</div>
          </div>
          <div>
            <div className="ga-text-muted">GPS Tags</div>
            <div className="font-mono">{exifMeta?.hasGpsTags ? 'Present (Warning)' : 'None detected'}</div>
          </div>
        </div>
      )}
    </div>
  );
}
