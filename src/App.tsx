import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  FolderOpen,
  Globe,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  UploadCloud,
  Zap,
} from 'lucide-react';
import { IntegrityBadgeBar } from './components/IntegrityBadgeBar';
import { RelationshipWorkspacePanel } from './components/RelationshipWorkspacePanel';
import { UnifiedAssetInspector } from './components/UnifiedAssetInspector';
import type { GltfInspectionReport } from './modules/3d/gltfInspector';
import type { ChmVerificationResult } from './modules/chm-adapter/adapter';
import { computeStreamingSha256 } from './modules/core/hashClient';
import { sniffMediaFile } from './modules/core/sniffer';
import type { IntegrityDigestState, SniffedMediaInfo } from './modules/core/types';
import {
  getMpmPreference,
  loadWorkspaceDraft,
  setMpmPreference,
} from './modules/core/workspaceStorage';
import type { AssetNode } from './modules/graph/dag';
import { createEmptyManifest } from './modules/manifest/manifest';
import type { ChmMpmManifestV1, ManifestVerificationResult } from './modules/manifest/manifest';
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

interface LoadedLocalAsset {
  assetId: string;
  file: File;
  sniffed: SniffedMediaInfo;
  integrity: IntegrityDigestState;
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    getMpmPreference('theme', 'dark') === 'light' ? 'light' : 'dark',
  );
  const [lang, setLang] = useState<'ja' | 'en'>(() =>
    getMpmPreference('lang', 'ja') === 'en' ? 'en' : 'ja',
  );
  const [qrHashData, setQrHashData] = useState<ParsedQrVerificationHash | null>(() =>
    typeof window !== 'undefined' ? parseLocalVerificationUrlHash(window.location.hash) : null,
  );

  useEffect(() => {
    const onHashChange = () => {
      setQrHashData(parseLocalVerificationUrlHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const [advancedMode, setAdvancedMode] = useState<boolean>(
    () => getMpmPreference('mode', 'simple') === 'advanced',
  );
  const [lowPowerMode, setLowPowerMode] = useState<boolean>(
    () => getMpmPreference('low_power', 'off') === 'on',
  );
  const [reducedMotion, setReducedMotion] = useState(false);

  const [loadedAssets, setLoadedAssets] = useState<LoadedLocalAsset[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [manifest, setManifest] = useState<ChmMpmManifestV1>(() => createEmptyManifest());
  const [manifestVerify, setManifestVerify] = useState<ManifestVerificationResult | null>(null);
  const [chmResult, setChmResult] = useState<ChmVerificationResult | null>(null);
  const [gltfReports, setGltfReports] = useState<Record<string, GltfInspectionReport>>({});
  const [modelStatsMap, setModelStatsMap] = useState<Record<string, ModelStats>>({});
  const [previewMap, setPreviewMap] = useState<Record<string, string>>({});
  const [isDragging, setIsDragging] = useState(false);

  const abortMapRef = useRef<Map<string, AbortController>>(new Map());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    setMpmPreference('theme', theme);
  }, [theme]);

  useEffect(() => {
    setMpmPreference('lang', lang);
  }, [lang]);

  useEffect(() => {
    setMpmPreference('mode', advancedMode ? 'advanced' : 'simple');
  }, [advancedMode]);

  useEffect(() => {
    setMpmPreference('low_power', lowPowerMode ? 'on' : 'off');
  }, [lowPowerMode]);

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

  const ingestFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    for (const file of files) {
      const sniffed = await sniffMediaFile(file, file.name, file.type);
      const assetId = `asset-${crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now()}`;

      const initialItem: LoadedLocalAsset = {
        assetId,
        file,
        sniffed,
        integrity: {
          status: 'hashing',
          progressBytes: 0,
          totalBytes: file.size,
        },
      };

      setLoadedAssets((prev) => [...prev, initialItem]);
      setSelectedAssetId(assetId);

      // Start streaming SHA-256 in dedicated Web Worker
      const controller = new AbortController();
      abortMapRef.current.set(assetId, controller);

      void computeStreamingSha256(file, {
        signal: controller.signal,
        onProgress: (processedBytes, totalBytes) => {
          setLoadedAssets((prev) =>
            prev.map((item) =>
              item.assetId === assetId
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
          setLoadedAssets((prev) =>
            prev.map((item) =>
              item.assetId === assetId
                ? {
                    ...item,
                    integrity: {
                      status: 'ready',
                      progressBytes: byteLength,
                      totalBytes: byteLength,
                      sha256Hex,
                    },
                  }
                : item,
            ),
          );

          const node: AssetNode = {
            assetId,
            filename: sniffed.sanitizedFilename,
            mimeType: sniffed.detectedMime,
            fileFormat: sniffed.fileFormat,
            byteLength,
            sha256: sha256Hex,
            mediaKind: sniffed.viewerKind,
            createdAt: new Date().toISOString(),
          };

          setManifest((prev) => {
            if (prev.assets.some((a) => a.sha256 === sha256Hex && a.byteLength === byteLength)) {
              return prev;
            }
            return { ...prev, assets: [...prev.assets, node] };
          });
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setLoadedAssets((prev) =>
            prev.map((item) =>
              item.assetId === assetId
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
          abortMapRef.current.delete(assetId);
        });
    }
  }, []);

  const activeAsset = loadedAssets.find((a) => a.assetId === selectedAssetId) ?? loadedAssets[0] ?? null;

  const isCoveredByChm = Boolean(
    activeAsset?.integrity.sha256Hex &&
      chmResult?.evidenceHashes.some(
        (e) =>
          e.sha256Hex.toLowerCase() === activeAsset.integrity.sha256Hex?.toLowerCase() &&
          e.byteLength === activeAsset.file.size,
      ),
  );

  return (
    <div className="min-h-screen px-4 py-5 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-4">
        {/* Header */}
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
                {lang === 'ja'
                  ? 'ローカル完結型 クリエイティブ資産ビューアー & プロヴェナンス関係管理'
                  : 'Local-First Creative Media Viewer & Asset Provenance Workspace'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAdvancedMode((m) => !m)}
              className={`ga-btn-chip ${advancedMode ? 'ga-btn-chip-active' : ''}`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {advancedMode
                ? lang === 'ja'
                  ? 'Advanced モード'
                  : 'Advanced Mode'
                : lang === 'ja'
                  ? 'Simple モード'
                  : 'Simple Mode'}
            </button>

            <button
              type="button"
              onClick={() => setLowPowerMode((p) => !p)}
              className={`ga-btn-chip ${lowPowerMode ? 'ga-btn-chip-active' : ''}`}
              title="Low-power / Lite rendering mode"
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

        {/* Principle Guarantee Strip */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] font-medium ga-text-muted">
          <span>No Blockchain</span>
          <span>•</span>
          <span>No NFT / No Crypto</span>
          <span>•</span>
          <span>No Central Authority</span>
          <span>•</span>
          <span>No Upload Required (100% Local)</span>
          <span>•</span>
          <span>MIT Open Source</span>
        </div>

        {/* File Dropzone */}
        <section
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files.length > 0) {
              void ingestFiles(e.dataTransfer.files);
            }
          }}
          className={`flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center transition ${
            isDragging ? 'border-[var(--ga-accent)] bg-[var(--ga-accent-soft)]' : 'ga-surface'
          }`}
          style={{ borderColor: isDragging ? 'var(--ga-accent)' : 'var(--ga-border-strong)' }}
        >
          <UploadCloud className="h-8 w-8 text-[var(--ga-accent)]" />
          <div>
            <p className="text-sm font-semibold">
              {lang === 'ja'
                ? '写真・GIF/APNG/WebP・動画 (MP4/WebM)・3D (GLB/glTF)・制作ソース (.blend/.psd/.dng) をドロップ'
                : 'Drop Photo, Animated Image, Video (MP4/WebM), 3D (GLB/glTF), or Source Files (.blend/.psd/.dng)'}
            </p>
            <p className="mt-0.5 text-xs ga-text-muted">
              {lang === 'ja'
                ? 'ファイルは一切サーバーへ送信されません。ブラウザ内で安全にプレビュー＆ストリーミング SHA-256 計算を行います。'
                : 'Files never leave your device. Local preview & streaming SHA-256 hashing run entirely in your browser.'}
            </p>
          </div>
          <label className="ga-btn-primary cursor-pointer">
            <FolderOpen className="h-4 w-4" />
            {lang === 'ja' ? 'ローカルファイルを選択（複数可）' : 'Select Local File(s)'}
            <input
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void ingestFiles(e.target.files);
                e.currentTarget.value = '';
              }}
            />
          </label>
        </section>

        {/* Loaded File Switcher Strip */}
        {loadedAssets.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            {loadedAssets.map((item) => (
              <button
                key={item.assetId}
                type="button"
                onClick={() => setSelectedAssetId(item.assetId)}
                className={`ga-btn-chip ${
                  activeAsset?.assetId === item.assetId ? 'ga-btn-chip-active' : ''
                }`}
              >
                {item.sniffed.sanitizedFilename}
              </button>
            ))}
          </div>
        )}

        {/* Active Viewer + Unified UCAP Asset Inspector */}
        {activeAsset && (
          <main className="flex flex-col gap-3">
            {qrHashData && (
              <section
                aria-label="QR Local Verification"
                className="rounded-2xl border border-sky-400/40 bg-sky-500/10 px-4 py-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-sky-300">
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {lang === 'ja'
                        ? 'QRコード証明データを受信しました（100% ローカル処理・サーバー未送信）'
                        : 'QR Proof Fragment Loaded (100% Local — Never Sent to Server)'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQrHashData(null)}
                    className="rounded-md border border-sky-400/30 px-2 py-0.5 text-[11px] hover:bg-sky-400/10"
                  >
                    {lang === 'ja' ? '閉じる' : 'Dismiss'}
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-1 font-mono text-[11px] opacity-90 sm:grid-cols-2">
                  <div>Project: {qrHashData.projectId}</div>
                  <div>Asset: {qrHashData.assetId}</div>
                  <div>SHA-256 Prefix: {qrHashData.sha256Prefix}…</div>
                  <div>Bytes: {qrHashData.byteLength.toLocaleString()}</div>
                  {qrHashData.publicKeyFingerprint && (
                    <div className="sm:col-span-2">Key Fingerprint: {qrHashData.publicKeyFingerprint}</div>
                  )}
                </div>
                <p className="mt-2 text-[11px] opacity-80">
                  {lang === 'ja'
                    ? '原本ファイルを下のエリアにドロップすると、SHA-256 ダイジェストをローカルで即時照合できます（AI判定ではなく暗号学的来歴・改ざん検知です）。'
                    : 'Drop the original unmodified file below to compare its SHA-256 digest locally (cryptographic provenance & tamper detection, not an AI detector).'}
                </p>
              </section>
            )}
            <IntegrityBadgeBar
              sniffed={activeAsset.sniffed}
              integrity={activeAsset.integrity}
              chmHashCovered={isCoveredByChm}
              lang={lang}
            />

            <UnifiedAssetInspector
              assetId={activeAsset.assetId}
              sniffed={activeAsset.sniffed}
              integrity={activeAsset.integrity}
              manifest={manifest}
              manifestVerify={manifestVerify}
              chmResult={chmResult}
              gltfReport={gltfReports[activeAsset.assetId] ?? null}
              modelStats={modelStatsMap[activeAsset.assetId] ?? null}
              previewDataUrl={previewMap[activeAsset.assetId] ?? null}
              onChangeManifest={setManifest}
              onSelectAsset={(id) => setSelectedAssetId(id)}
              lang={lang}
              previewSlot={
                <Suspense
                  fallback={
                    <div className="flex h-[320px] items-center justify-center rounded-2xl border text-xs ga-surface ga-text-muted">
                      <Sparkles className="mr-2 h-4 w-4 animate-pulse" />
                      {lang === 'ja'
                        ? 'ビューアーモジュールを遅延読み込み中…'
                        : 'Lazy-loading viewer subsystem…'}
                    </div>
                  }
                >
                  {activeAsset.sniffed.viewerKind === 'photo' && (
                    <PhotoViewer file={activeAsset.file} sniffed={activeAsset.sniffed} />
                  )}
                  {activeAsset.sniffed.viewerKind === 'animation' && (
                    <AnimationViewer
                      file={activeAsset.file}
                      sniffed={activeAsset.sniffed}
                      reducedMotion={reducedMotion || lowPowerMode}
                    />
                  )}
                  {activeAsset.sniffed.viewerKind === 'video' && (
                    <VideoViewer file={activeAsset.file} sniffed={activeAsset.sniffed} />
                  )}
                  {activeAsset.sniffed.viewerKind === '3d' && (
                    <Model3DViewer
                      file={activeAsset.file}
                      sniffed={activeAsset.sniffed}
                      lowPowerMode={lowPowerMode}
                      onInspected={(report, runtimeStats) => {
                        setGltfReports((prev) => ({ ...prev, [activeAsset.assetId]: report }));
                        if (runtimeStats) {
                          setModelStatsMap((prev) => ({
                            ...prev,
                            [activeAsset.assetId]: runtimeStats,
                          }));
                        }
                      }}
                      onCapturePreview={(pngDataUrl) => {
                        setPreviewMap((prev) => ({ ...prev, [activeAsset.assetId]: pngDataUrl }));
                      }}
                    />
                  )}
                  {activeAsset.sniffed.viewerKind === 'source-only' && (
                    <SourceOnlyCard sniffed={activeAsset.sniffed} />
                  )}
                </Suspense>
              }
            />
          </main>
        )}

        {/* Advanced Creative Asset Workspace (Opt-In) */}
        {advancedMode && (
          <RelationshipWorkspacePanel
            manifest={manifest}
            onChangeManifest={setManifest}
            selectedAssetId={activeAsset?.assetId ?? null}
            onSelectAsset={(id) => setSelectedAssetId(id)}
            chmResult={chmResult}
            onChmResult={setChmResult}
            onManifestVerified={setManifestVerify}
            lang={lang}
          />
        )}

        {/* Footer */}
        <footer className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs ga-text-muted" style={{ borderColor: 'var(--ga-border)' }}>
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
    </div>
  );
}
