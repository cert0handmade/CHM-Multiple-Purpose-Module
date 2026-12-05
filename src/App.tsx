import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ExternalLink,
  Globe,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import {
  BeginnerWorkspace,
  type BeginnerLoadedAsset,
  type BeginnerTask,
} from './components/BeginnerWorkspace';
import { DetailedWorkspace } from './components/DetailedWorkspace';
import {
  GalleryDeck,
  type GalleryDeckItem,
  type GallerySceneId,
} from './components/GalleryDeck';
import { OnboardingModal } from './components/OnboardingModal';
import { QrVerificationBanner } from './components/QrVerificationBanner';
import type { GltfInspectionReport } from './modules/3d/gltfInspector';
import type { ChmVerificationResult } from './modules/chm-adapter/adapter';
import {
  computeStreamingSha256,
  globalHashQueue,
  type HashQueueStatus,
} from './modules/core/hashClient';
import { sniffMediaFile } from './modules/core/sniffer';
import {
  getMpmPreference,
  loadWorkspaceDraft,
  setMpmPreference,
} from './modules/core/workspaceStorage';
import type { AssetNode } from './modules/graph/dag';
import {
  createEmptyManifest,
  type ChmMpmManifestV1,
  type ManifestVerificationResult,
} from './modules/manifest/manifest';
import {
  parseLocalVerificationUrlHash,
  type ParsedQrVerificationHash,
} from './modules/qr/authCard';
import type { ModelStats } from './modules/viewers/Model3DViewer';
import { SourceOnlyCard } from './modules/viewers/SourceOnlyCard';

// STRICT LAZY LOADING — Three.js (Model3DViewer) NEVER enters the initial bundle!
const PhotoViewer = lazy(() =>
  import('./modules/viewers/PhotoViewer').then((m) => ({ default: m.PhotoViewer })),
);
const AnimationViewer = lazy(() =>
  import('./modules/viewers/AnimationViewer').then((m) => ({ default: m.AnimationViewer })),
);
const VideoViewer = lazy(() =>
  import('./modules/viewers/VideoViewer').then((m) => ({ default: m.VideoViewer })),
);
const Model3DViewer = lazy(() =>
  import('./modules/viewers/Model3DViewer').then((m) => ({ default: m.Model3DViewer })),
);

type InterfaceMode = 'beginner' | 'detailed';

function mapAssetToGalleryScene(asset: BeginnerLoadedAsset): GallerySceneId {
  const mime = (asset.sniffed.detectedMime || '').toLowerCase();
  const kind = asset.sniffed.viewerKind;
  if (kind === '3d') return '3d';
  if (kind === 'video' || mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (kind === 'animation' || mime === 'image/gif') return 'gif';
  return 'art';
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    getMpmPreference('theme', 'dark') === 'light' ? 'light' : 'dark',
  );
  const [lang, setLang] = useState<'ja' | 'en'>(() =>
    getMpmPreference('lang', 'ja') === 'en' ? 'en' : 'ja',
  );
  const [mode, setMode] = useState<InterfaceMode>(() => {
    const saved = getMpmPreference('mode', 'beginner');
    return saved === 'detailed' || saved === 'advanced' ? 'detailed' : 'beginner';
  });
  const [beginnerTask, setBeginnerTask] = useState<BeginnerTask>('home');
  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    () => getMpmPreference('onboarding_seen', 'no') !== 'yes',
  );
  const [lowPowerMode, setLowPowerMode] = useState<boolean>(
    () => getMpmPreference('low_power', 'off') === 'on',
  );
  const [reducedMotion, setReducedMotion] = useState(false);
  const [qrHashData, setQrHashData] = useState<ParsedQrVerificationHash | null>(() =>
    typeof window !== 'undefined' ? parseLocalVerificationUrlHash(window.location.hash) : null,
  );
  const [hashQueueStatus, setHashQueueStatus] = useState<HashQueueStatus>(() =>
    globalHashQueue.getStatus(),
  );

  const [loadedAssets, setLoadedAssets] = useState<BeginnerLoadedAsset[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [manifest, setManifest] = useState<ChmMpmManifestV1>(() => createEmptyManifest());
  const [manifestVerify, setManifestVerify] = useState<ManifestVerificationResult | null>(null);
  const [chmResult, setChmResult] = useState<ChmVerificationResult | null>(null);
  const [gltfReports, setGltfReports] = useState<Record<string, GltfInspectionReport>>({});
  const [modelStatsMap, setModelStatsMap] = useState<Record<string, ModelStats>>({});
  const [previewMap, setPreviewMap] = useState<Record<string, string>>({});

  const abortMapRef = useRef<Map<string, AbortController>>(new Map());

  useEffect(() => {
    const onHashChange = () => {
      setQrHashData(parseLocalVerificationUrlHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    setMpmPreference('theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    setMpmPreference('lang', lang);
  }, [lang]);

  useEffect(() => {
    setMpmPreference('mode', mode);
  }, [mode]);

  useEffect(() => {
    setMpmPreference('low_power', lowPowerMode ? 'on' : 'off');
    globalHashQueue.setConcurrency(lowPowerMode ? 1 : 2);
  }, [lowPowerMode]);

  useEffect(() => globalHashQueue.subscribe(setHashQueueStatus), []);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  useEffect(() => {
    void loadWorkspaceDraft()
      .then((draft) => {
        if (draft) setManifest(draft);
      })
      .catch(() => {});
  }, []);

  /**
   * Any user edit to manifest contents MUST invalidate stale signature verification
   * results and strip obsolete signature/integrity blocks so edited manifests can
   * never inherit old verification badges.
   */
  const handleManifestEdit = useCallback((next: ChmMpmManifestV1) => {
    const { signature: _sig, integrity: _int, ...unsigned } = next;
    setManifest(unsigned);
    setManifestVerify(null);
  }, []);

  const handleImportManifestResult = useCallback((res: ManifestVerificationResult) => {
    setManifestVerify(res);
    if (res.manifest) {
      setManifest(res.manifest);
    }
  }, []);

  const handleCancelHash = useCallback((assetId: string) => {
    const ctrl = abortMapRef.current.get(assetId);
    if (ctrl) {
      ctrl.abort();
      abortMapRef.current.delete(assetId);
    }
    setLoadedAssets((prev) =>
      prev.map((item) =>
        item.assetId === assetId
          ? { ...item, integrity: { ...item.integrity, status: 'aborted' } }
          : item,
      ),
    );
  }, []);

  const handleRemoveAsset = useCallback((assetId: string) => {
    const ctrl = abortMapRef.current.get(assetId);
    if (ctrl) {
      ctrl.abort();
      abortMapRef.current.delete(assetId);
    }
    setLoadedAssets((prev) => prev.filter((item) => item.assetId !== assetId));
    setSelectedAssetId((curr) => (curr === assetId ? null : curr));
    setManifest((prev) => {
      const { signature: _sig, integrity: _int, ...unsigned } = prev;
      return {
        ...unsigned,
        assets: unsigned.assets.filter((a) => a.assetId !== assetId),
        relationships: unsigned.relationships.filter(
          (r) => r.fromAssetId !== assetId && r.toAssetId !== assetId,
        ),
      };
    });
    setManifestVerify(null);
  }, []);

  const handleClearSession = useCallback(() => {
    for (const ctrl of abortMapRef.current.values()) {
      ctrl.abort();
    }
    abortMapRef.current.clear();
    setLoadedAssets([]);
    setSelectedAssetId(null);
    setManifest(createEmptyManifest());
    setManifestVerify(null);
    setChmResult(null);
    setGltfReports({});
    setModelStatsMap({});
    setPreviewMap({});
    setBeginnerTask('home');
  }, []);

  const ingestFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    for (const file of files) {
      const sniffed = await sniffMediaFile(file, file.name, file.type);
      const tempAssetId = `asset-${crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now()}`;

      const initialItem: BeginnerLoadedAsset = {
        assetId: tempAssetId,
        file,
        sniffed,
        integrity: {
          status: 'hashing',
          progressBytes: 0,
          totalBytes: file.size,
        },
      };

      setLoadedAssets((prev) => [...prev, initialItem]);
      setSelectedAssetId(tempAssetId);

      const controller = new AbortController();
      abortMapRef.current.set(tempAssetId, controller);

      void computeStreamingSha256(file, {
        signal: controller.signal,
        onProgress: (processedBytes, totalBytes) => {
          setLoadedAssets((prev) =>
            prev.map((item) =>
              item.assetId === tempAssetId
                ? {
                    ...item,
                    integrity: {
                      ...item.integrity,
                      status: 'hashing',
                      progressBytes: processedBytes,
                      totalBytes,
                    },
                  }
                : item,
            ),
          );
        },
      })
        .then(({ sha256Hex, byteLength }) => {
          let resolvedAssetId = tempAssetId;

          setManifest((prev) => {
            const existing = prev.assets.find(
              (a) => a.sha256.toLowerCase() === sha256Hex.toLowerCase() && a.byteLength === byteLength,
            );
            if (existing) {
              resolvedAssetId = existing.assetId;
              // Record user-facing filename alias if distinct, without duplicating assetId
              if (
                existing.filename !== sniffed.sanitizedFilename &&
                !(existing.aliases ?? []).includes(sniffed.sanitizedFilename)
              ) {
                const { signature: _sig, integrity: _int, ...unsigned } = prev;
                setManifestVerify(null);
                return {
                  ...unsigned,
                  assets: unsigned.assets.map((a) =>
                    a.assetId === existing.assetId
                      ? { ...a, aliases: [...(a.aliases ?? []), sniffed.sanitizedFilename] }
                      : a,
                  ),
                };
              }
              return prev;
            }

            const node: AssetNode = {
              assetId: tempAssetId,
              filename: sniffed.sanitizedFilename,
              mimeType: sniffed.detectedMime,
              fileFormat: sniffed.fileFormat,
              byteLength,
              sha256: sha256Hex,
              mediaKind: sniffed.viewerKind,
              registeredAt: new Date().toISOString(),
            };
            const { signature: _sig, integrity: _int, ...unsigned } = prev;
            setManifestVerify(null);
            return { ...unsigned, assets: [...unsigned.assets, node] };
          });

          setLoadedAssets((prev) => {
            const alreadyHasCanonical =
              resolvedAssetId !== tempAssetId &&
              prev.some((item) => item.assetId === resolvedAssetId);
            if (alreadyHasCanonical) {
              return prev.filter((item) => item.assetId !== tempAssetId);
            }
            return prev.map((item) =>
              item.assetId === tempAssetId
                ? {
                    ...item,
                    assetId: resolvedAssetId,
                    integrity: {
                      status: 'ready',
                      progressBytes: byteLength,
                      totalBytes: byteLength,
                      sha256Hex,
                    },
                  }
                : item,
            );
          });
          if (resolvedAssetId !== tempAssetId) {
            setSelectedAssetId(resolvedAssetId);
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setLoadedAssets((prev) =>
            prev.map((item) =>
              item.assetId === tempAssetId
                ? {
                    ...item,
                    integrity: {
                      ...item.integrity,
                      status: 'error',
                      error: err instanceof Error ? err.message : 'Hashing failed',
                    },
                  }
                : item,
            ),
          );
        })
        .finally(() => {
          abortMapRef.current.delete(tempAssetId);
        });
    }
  }, []);

  const activeAsset =
    loadedAssets.find((a) => a.assetId === selectedAssetId) ?? loadedAssets[0] ?? null;

  const renderViewer = useCallback(
    (asset: BeginnerLoadedAsset) => (
      <Suspense
        fallback={
          <div className="flex h-[320px] items-center justify-center rounded-2xl border text-xs ga-surface ga-text-muted">
            <Sparkles className="mr-2 h-4 w-4 animate-pulse" />
            {lang === 'ja' ? 'ビューアーを読み込み中…' : 'Loading viewer…'}
          </div>
        }
      >
        {asset.sniffed.viewerKind === 'photo' && (
          <PhotoViewer file={asset.file} sniffed={asset.sniffed} lang={lang} />
        )}
        {asset.sniffed.viewerKind === 'animation' && (
          <AnimationViewer
            file={asset.file}
            sniffed={asset.sniffed}
            reducedMotion={reducedMotion || lowPowerMode}
            lang={lang}
          />
        )}
        {asset.sniffed.viewerKind === 'video' && (
          <VideoViewer file={asset.file} sniffed={asset.sniffed} lang={lang} />
        )}
        {asset.sniffed.viewerKind === '3d' && (
          <Model3DViewer
            file={asset.file}
            sniffed={asset.sniffed}
            lowPowerMode={lowPowerMode}
            lang={lang}
            onInspected={(report, runtimeStats) => {
              setGltfReports((prev) => ({ ...prev, [asset.assetId]: report }));
              if (runtimeStats) {
                setModelStatsMap((prev) => ({ ...prev, [asset.assetId]: runtimeStats }));
              }
            }}
            onCapturePreview={(pngDataUrl) => {
              setPreviewMap((prev) => ({ ...prev, [asset.assetId]: pngDataUrl }));
            }}
          />
        )}
        {asset.sniffed.viewerKind === 'source-only' && <SourceOnlyCard sniffed={asset.sniffed} />}
      </Suspense>
    ),
    [lang, lowPowerMode, reducedMotion],
  );

  return (
    <div className="min-h-screen px-4 py-5 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-4">
        {/* Application Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 ga-surface">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{ background: 'var(--ga-accent-soft)', color: 'var(--ga-accent)' }}
            >
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight">CHM Multiple Purpose Module</h1>
              <p className="text-xs ga-text-muted">
                {mode === 'beginner'
                  ? lang === 'ja'
                    ? 'かんたんモード • 100% ローカル完結'
                    : 'Beginner Mode • 100% Local-First'
                  : lang === 'ja'
                    ? '詳細モード • クリエイティブ資産 & 暗号検証ワークスペース'
                    : 'Detailed Mode • Creative Asset & Cryptographic Workspace'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Explicit Mode Switcher */}
            <div
              role="group"
              aria-label={lang === 'ja' ? 'インターフェースモード' : 'Interface mode'}
              className="inline-flex rounded-xl border p-0.5"
              style={{ borderColor: 'var(--ga-border)', background: 'var(--ga-surface-solid)' }}
            >
              <button
                type="button"
                onClick={() => setMode('beginner')}
                aria-pressed={mode === 'beginner'}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition ${
                  mode === 'beginner'
                    ? 'bg-[var(--ga-accent-soft)] text-[var(--ga-accent)]'
                    : 'ga-text-secondary'
                }`}
              >
                {lang === 'ja' ? 'かんたん' : 'Beginner'}
              </button>
              <button
                type="button"
                onClick={() => setMode('detailed')}
                aria-pressed={mode === 'detailed'}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs font-semibold transition ${
                  mode === 'detailed'
                    ? 'bg-[var(--ga-accent-soft)] text-[var(--ga-accent)]'
                    : 'ga-text-secondary'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {lang === 'ja' ? '詳細' : 'Detailed'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowOnboarding(true)}
              className="ga-btn-chip"
              aria-label={lang === 'ja' ? 'はじめてのガイドを開く' : 'Open introductory guide'}
            >
              <BookOpen className="h-3.5 w-3.5" />
              {lang === 'ja' ? 'ガイド' : 'Guide'}
            </button>

            <button
              type="button"
              onClick={() => setLowPowerMode((p) => !p)}
              className={`ga-btn-chip ${lowPowerMode ? 'ga-btn-chip-active' : ''}`}
              title={lang === 'ja' ? '省電力モード' : 'Low-Power Mode'}
            >
              <Zap className="h-3.5 w-3.5" />
              {lowPowerMode ? 'Lite ON' : 'Lite'}
            </button>

            <button
              type="button"
              onClick={() => setLang((l) => (l === 'ja' ? 'en' : 'ja'))}
              className="ga-btn-chip"
              aria-label="Toggle language"
            >
              <Globe className="h-3.5 w-3.5" />
              {lang === 'ja' ? '日本語' : 'EN'}
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="ga-btn-icon"
              aria-label="Toggle light or dark theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <a
              href="https://www.certified-handmade.com/"
              target="_blank"
              rel="noreferrer"
              className="ga-btn-chip"
            >
              Certified Handmade <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </header>

        {/* QR Verification Banner — ALWAYS visible when QR hash is present, even before any file is loaded */}
        {qrHashData && (
          <QrVerificationBanner
            qrData={qrHashData}
            localFile={
              activeAsset
                ? {
                    filename: activeAsset.sniffed.sanitizedFilename,
                    sha256Hex: activeAsset.integrity.sha256Hex,
                    byteLength: activeAsset.file.size,
                  }
                : null
            }
            lang={lang}
            onDismiss={() => setQrHashData(null)}
          />
        )}

        {/* GalleryDeck: 5-Scene Pull-Tabs with Load Balancing */}
        {loadedAssets.length > 0 && (
          <div className="mb-4">
            <GalleryDeck
              items={loadedAssets.map<GalleryDeckItem>((asset) => ({
                id: asset.assetId,
                title: asset.file.name,
                scene: mapAssetToGalleryScene(asset),
                thumbnailUrl: previewMap[asset.assetId],
                verified:
                  asset.integrity.status === 'ready' && Boolean(asset.integrity.sha256Hex),
                sha256Short: asset.integrity.sha256Hex?.slice(0, 12),
                triangleCount: modelStatsMap[asset.assetId]?.triangles,
                byteLength: asset.file.size,
              }))}
              mode={mode === 'beginner' ? 'simple' : 'advance'}
              onModeChange={(next) => setMode(next === 'simple' ? 'beginner' : 'detailed')}
              onSelectItem={(item) => setSelectedAssetId(item.id)}
              onSceneUnload={() => {
                // Release active heavy viewer when switching away from a scene
                setSelectedAssetId(null);
              }}
            />
          </div>
        )}

        {/* Distinct Mode Environments */}
        {mode === 'beginner' ? (
          <BeginnerWorkspace
            task={beginnerTask}
            onSelectTask={setBeginnerTask}
            loadedAssets={loadedAssets}
            activeAsset={activeAsset}
            onSelectAsset={setSelectedAssetId}
            onRemoveAsset={handleRemoveAsset}
            onCancelHash={handleCancelHash}
            onIngestFiles={(files) => void ingestFiles(files)}
            manifest={manifest}
            manifestVerify={manifestVerify}
            onChangeManifest={handleManifestEdit}
            onImportManifestResult={handleImportManifestResult}
            onSwitchToDetailed={() => setMode('detailed')}
            onResetSession={handleClearSession}
            lang={lang}
            renderViewer={renderViewer}
          />
        ) : (
          <DetailedWorkspace
            loadedAssets={loadedAssets}
            activeAsset={activeAsset}
            onSelectAsset={setSelectedAssetId}
            onRemoveAsset={handleRemoveAsset}
            onCancelHash={handleCancelHash}
            onIngestFiles={(files) => void ingestFiles(files)}
            manifest={manifest}
            manifestVerify={manifestVerify}
            onChangeManifest={handleManifestEdit}
            onManifestVerified={setManifestVerify}
            chmResult={chmResult}
            onChmResult={setChmResult}
            gltfReports={gltfReports}
            modelStatsMap={modelStatsMap}
            previewMap={previewMap}
            hashQueueStatus={hashQueueStatus}
            lowPowerMode={lowPowerMode}
            onToggleLowPower={() => setLowPowerMode((p) => !p)}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            lang={lang}
            onToggleLang={() => setLang((l) => (l === 'ja' ? 'en' : 'ja'))}
            onClearSessionOnly={handleClearSession}
            renderViewer={renderViewer}
          />
        )}

        {/* Footer */}
        <footer
          className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs ga-text-muted"
          style={{ borderColor: 'var(--ga-border)' }}
        >
          <span>
            CHM Multiple Purpose Module (MIT) —{' '}
            {lang === 'ja'
              ? '暗号署名やハッシュは制作工程の数学的証明ではなく、ファイル整合性と鍵保持者の申告を検証します。'
              : 'Signatures & hashes verify file integrity and key-holder declarations — not mathematical proof of creation.'}
          </span>
          <a
            href="https://github.com/cert0handmade/CHM-Multiple-Purpose-Module"
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-[var(--ga-accent)]"
          >
            GitHub Repository
          </a>
        </footer>
      </div>

      {/* Optional First-Time Onboarding */}
      <OnboardingModal
        open={showOnboarding}
        lang={lang}
        onClose={() => {
          setShowOnboarding(false);
          setMpmPreference('onboarding_seen', 'yes');
        }}
        onSelectGoal={(goal) => {
          setMode('beginner');
          setBeginnerTask(goal);
        }}
      />
    </div>
  );
}
