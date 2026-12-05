import { useState } from 'react';
import {
  Activity,
  Eye,
  FileJson,
  FolderOpen,
  GitBranch,
  Layers,
  Settings,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { GltfInspectionReport } from '../modules/3d/gltfInspector';
import type { ChmVerificationResult } from '../modules/chm-adapter/adapter';
import type { HashQueueStatus } from '../modules/core/hashClient';
import { MPM_RESOURCE_BUDGET } from '../modules/core/resourceBudget';
import { clearWorkspaceStorage, saveWorkspaceDraft } from '../modules/core/workspaceStorage';
import type { ChmMpmManifestV1, ManifestVerificationResult } from '../modules/manifest/manifest';
import type { ModelStats } from '../modules/viewers/Model3DViewer';
import type { BeginnerLoadedAsset } from './BeginnerWorkspace';
import { DagGraphVisualizer } from './DagGraphVisualizer';
import { IntegrityBadgeBar } from './IntegrityBadgeBar';
import { RelationshipWorkspacePanel } from './RelationshipWorkspacePanel';
import { UnifiedAssetInspector } from './UnifiedAssetInspector';
import { EmptyState, StatusBadge } from './ui/Primitives';

export type DetailedTab =
  | 'overview'
  | 'assets'
  | 'graph'
  | 'media'
  | 'verify'
  | 'manifest'
  | 'settings';

interface DetailedWorkspaceProps {
  loadedAssets: BeginnerLoadedAsset[];
  activeAsset: BeginnerLoadedAsset | null;
  onSelectAsset: (assetId: string) => void;
  onRemoveAsset: (assetId: string) => void;
  onCancelHash: (assetId: string) => void;
  onIngestFiles: (files: FileList | File[]) => void;
  manifest: ChmMpmManifestV1;
  manifestVerify: ManifestVerificationResult | null;
  onChangeManifest: (next: ChmMpmManifestV1) => void;
  onManifestVerified: (res: ManifestVerificationResult | null) => void;
  chmResult: ChmVerificationResult | null;
  onChmResult: (res: ChmVerificationResult | null) => void;
  gltfReports: Record<string, GltfInspectionReport>;
  modelStatsMap: Record<string, ModelStats>;
  previewMap: Record<string, string>;
  hashQueueStatus: HashQueueStatus;
  lowPowerMode: boolean;
  onToggleLowPower: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  lang: 'ja' | 'en';
  onToggleLang: () => void;
  onClearSessionOnly: () => void;
  renderViewer: (asset: BeginnerLoadedAsset) => React.ReactNode;
}

export function DetailedWorkspace({
  loadedAssets,
  activeAsset,
  onSelectAsset,
  onRemoveAsset,
  onCancelHash,
  onIngestFiles,
  manifest,
  manifestVerify,
  onChangeManifest,
  onManifestVerified,
  chmResult,
  onChmResult,
  gltfReports,
  modelStatsMap,
  previewMap,
  hashQueueStatus,
  lowPowerMode,
  onToggleLowPower,
  theme,
  onToggleTheme,
  lang,
  onToggleLang,
  onClearSessionOnly,
  renderViewer,
}: DetailedWorkspaceProps) {
  const [tab, setTab] = useState<DetailedTab>('overview');
  const [storageMsg, setStorageMsg] = useState<string | null>(null);

  const totalBytes = loadedAssets.reduce((sum, a) => sum + a.file.size, 0);
  const hashedCount = loadedAssets.filter((a) => a.integrity.status === 'ready').length;

  const isCoveredByChm = Boolean(
    activeAsset?.integrity.sha256Hex &&
      chmResult?.evidenceHashes.some(
        (e) =>
          e.sha256Hex.toLowerCase() === activeAsset.integrity.sha256Hex?.toLowerCase() &&
          e.byteLength === activeAsset.file.size,
      ),
  );

  const tabs: Array<{ id: DetailedTab; labelJa: string; labelEn: string; icon: React.ReactNode }> = [
    { id: 'overview', labelJa: '概要', labelEn: 'Overview', icon: <Activity className="h-4 w-4" /> },
    { id: 'assets', labelJa: '資産一覧', labelEn: 'Asset Explorer', icon: <Layers className="h-4 w-4" /> },
    { id: 'graph', labelJa: '関係グラフ', labelEn: 'Relationship Graph', icon: <GitBranch className="h-4 w-4" /> },
    { id: 'media', labelJa: 'メディア検査', labelEn: 'Media Inspection', icon: <Eye className="h-4 w-4" /> },
    { id: 'verify', labelJa: '暗号検証', labelEn: 'Verification', icon: <ShieldCheck className="h-4 w-4" /> },
    { id: 'manifest', labelJa: 'マニフェスト', labelEn: 'Manifest', icon: <FileJson className="h-4 w-4" /> },
    { id: 'settings', labelJa: '詳細設定', labelEn: 'Settings', icon: <Settings className="h-4 w-4" /> },
  ];

  return (
    <main className="flex flex-col gap-4">
      {/* Structured Professional Navigation */}
      <nav
        aria-label={lang === 'ja' ? '詳細ワークスペースナビゲーション' : 'Detailed workspace navigation'}
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-2 ga-surface"
      >
        <div role="tablist" className="flex flex-wrap items-center gap-1">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`ga-btn-chip ${tab === item.id ? 'ga-btn-chip-active' : ''}`}
            >
              {item.icon}
              {lang === 'ja' ? item.labelJa : item.labelEn}
            </button>
          ))}
        </div>

        <label className="ga-btn-primary cursor-pointer">
          <FolderOpen className="h-4 w-4" />
          {lang === 'ja' ? 'ファイルを追加' : 'Add Files'}
          <input
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) onIngestFiles(e.target.files);
              e.currentTarget.value = '';
            }}
          />
        </label>
      </nav>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border p-4 ga-surface">
            <div className="text-xs ga-text-muted">{lang === 'ja' ? '読み込みファイル数' : 'Loaded Files'}</div>
            <div className="mt-1 text-2xl font-bold">{loadedAssets.length}</div>
            <div className="mt-1 text-xs ga-text-muted">
              {manifest.assets.length} {lang === 'ja' ? '件マニフェスト登録済' : 'in manifest'}
            </div>
          </div>
          <div className="rounded-2xl border p-4 ga-surface">
            <div className="text-xs ga-text-muted">{lang === 'ja' ? '合計サイズ' : 'Total Size'}</div>
            <div className="mt-1 font-mono text-2xl font-bold">
              {(totalBytes / (1024 * 1024)).toFixed(2)} MiB
            </div>
            <div className="mt-1 text-xs ga-text-muted">
              {manifest.relationships.length} {lang === 'ja' ? '件の関係エッジ' : 'DAG relationships'}
            </div>
          </div>
          <div className="rounded-2xl border p-4 ga-surface">
            <div className="text-xs ga-text-muted">{lang === 'ja' ? 'SHA-256 キュー状態' : 'Hashing Queue'}</div>
            <div className="mt-1 text-2xl font-bold">
              {hashedCount} / {loadedAssets.length}
            </div>
            <div className="mt-1 font-mono text-xs ga-text-muted">
              active: {hashQueueStatus.active} • queued: {hashQueueStatus.queued} (max {hashQueueStatus.concurrency})
            </div>
          </div>
          <div className="rounded-2xl border p-4 ga-surface">
            <div className="text-xs ga-text-muted">{lang === 'ja' ? 'マニフェスト検証状態' : 'Manifest Verification'}</div>
            <div className="mt-2">
              <StatusBadge
                tone={
                  manifestVerify?.status === 'signed-verified'
                    ? 'success'
                    : manifestVerify?.status === 'invalid-signature' ||
                        manifestVerify?.status === 'integrity-mismatch'
                      ? 'error'
                      : 'neutral'
                }
                label={manifestVerify?.status ?? (lang === 'ja' ? '未検証 / 編集中' : 'Unverified / Draft')}
              />
            </div>
            <div className="mt-1 font-mono text-[11px] ga-text-muted">
              Schema v{manifest.schemaVersion}
            </div>
          </div>
        </section>
      )}

      {/* TAB 2: ASSET EXPLORER */}
      {tab === 'assets' && (
        <section className="rounded-2xl border p-4 ga-surface">
          <h2 className="mb-3 text-sm font-bold">
            {lang === 'ja' ? '資産インベントリ (Asset Explorer)' : 'Asset Inventory (Asset Explorer)'}
          </h2>
          {loadedAssets.length === 0 ? (
            <EmptyState
              icon={<Layers className="h-6 w-6" />}
              title={lang === 'ja' ? 'ファイルがありません' : 'No assets loaded'}
              description={
                lang === 'ja'
                  ? '右上の「ファイルを追加」からローカルファイルを選択してください。'
                  : 'Use "Add Files" above to load local assets for inspection and hashing.'
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b ga-text-muted" style={{ borderColor: 'var(--ga-border)' }}>
                  <tr>
                    <th className="py-2 pr-3">Filename</th>
                    <th className="py-2 pr-3">Asset ID</th>
                    <th className="py-2 pr-3">MIME / Kind</th>
                    <th className="py-2 pr-3">Size</th>
                    <th className="py-2 pr-3">SHA-256</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--ga-border)' }}>
                  {loadedAssets.map((item) => (
                    <tr key={item.assetId}>
                      <td className="py-2.5 pr-3 font-semibold">{item.sniffed.sanitizedFilename}</td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] ga-text-muted">{item.assetId}</td>
                      <td className="py-2.5 pr-3 font-mono text-[11px]">
                        {item.sniffed.detectedMime} ({item.sniffed.viewerKind})
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{item.file.size.toLocaleString()} B</td>
                      <td className="py-2.5 pr-3 font-mono text-[11px]">
                        {item.integrity.status === 'ready' && item.integrity.sha256Hex
                          ? `${item.integrity.sha256Hex.slice(0, 16)}…`
                          : item.integrity.status}
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectAsset(item.assetId);
                              setTab('media');
                            }}
                            className="ga-btn-chip"
                          >
                            {lang === 'ja' ? '検査' : 'Inspect'}
                          </button>
                          {item.integrity.status === 'hashing' && (
                            <button
                              type="button"
                              onClick={() => onCancelHash(item.assetId)}
                              className="ga-btn-chip"
                            >
                              {lang === 'ja' ? '中止' : 'Cancel'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onRemoveAsset(item.assetId)}
                            className="ga-btn-icon"
                            aria-label={`Remove ${item.sniffed.sanitizedFilename}`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3 & 6: RELATIONSHIP GRAPH & MANIFEST MANAGEMENT */}
      {(tab === 'graph' || tab === 'manifest') && (
        <div className="flex flex-col gap-4">
          {tab === 'graph' && (
            <DagGraphVisualizer
              assets={manifest.assets}
              relationships={manifest.relationships}
              selectedAssetId={activeAsset?.assetId ?? null}
              onSelectAsset={(id) => {
                onSelectAsset(id);
                setTab('media');
              }}
              lang={lang}
            />
          )}
          <RelationshipWorkspacePanel
            manifest={manifest}
            onChangeManifest={onChangeManifest}
            selectedAssetId={activeAsset?.assetId ?? null}
            onSelectAsset={(id) => {
              onSelectAsset(id);
              setTab('media');
            }}
            chmResult={chmResult}
            onChmResult={onChmResult}
            onManifestVerified={onManifestVerified}
            lang={lang}
          />
        </div>
      )}

      {/* TAB 4 & 5: MEDIA INSPECTION & CRYPTOGRAPHIC VERIFICATION */}
      {(tab === 'media' || tab === 'verify') && (
        <>
          {!activeAsset ? (
            <EmptyState
              icon={<Eye className="h-6 w-6" />}
              title={lang === 'ja' ? '検査するファイルが選択されていません' : 'No file selected for inspection'}
              description={
                lang === 'ja'
                  ? 'ローカルファイルを追加すると、メディアビューアーと暗号学的検証パネルが表示されます。'
                  : 'Add a local file to open the media viewer and full cryptographic verification inspector.'
              }
            />
          ) : (
            <div className="flex flex-col gap-3">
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
                onChangeManifest={onChangeManifest}
                onSelectAsset={onSelectAsset}
                lang={lang}
                previewSlot={renderViewer(activeAsset)}
              />
            </div>
          )}
        </>
      )}

      {/* TAB 7: ADVANCED SETTINGS */}
      {tab === 'settings' && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-2xl border p-5 ga-surface">
            <h2 className="text-sm font-bold">
              {lang === 'ja' ? 'パフォーマンスと表示設定' : 'Performance & Appearance'}
            </h2>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3" style={{ borderColor: 'var(--ga-border)' }}>
              <div>
                <div className="text-xs font-semibold">
                  {lang === 'ja' ? '省電力モード (Low-Power Mode)' : 'Low-Power Mode'}
                </div>
                <p className="text-[11px] ga-text-muted">
                  {lang === 'ja'
                    ? 'ハッシュ並列数を1に制限し、アニメーション自動再生を停止、3Dファイル上限をモバイル向け(35 MiB)に調整します。'
                    : 'Limits hash concurrency to 1 worker, pauses animation autoplay, and applies mobile 3D memory budgets (35 MiB).'}
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleLowPower}
                className={`ga-btn-chip ${lowPowerMode ? 'ga-btn-chip-active' : ''}`}
              >
                <Zap className="h-3.5 w-3.5" />
                {lowPowerMode ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={onToggleTheme} className="ga-btn-secondary">
                {lang === 'ja' ? `テーマ切替 (${theme})` : `Toggle Theme (${theme})`}
              </button>
              <button type="button" onClick={onToggleLang} className="ga-btn-secondary">
                {lang === 'ja' ? '言語切替 (日本語 / EN)' : 'Switch Language (EN / 日本語)'}
              </button>
            </div>

            <div className="rounded-xl border p-3 font-mono text-[11px] ga-text-muted" style={{ borderColor: 'var(--ga-border)' }}>
              <div>Image max: {MPM_RESOURCE_BUDGET.imageMaxFileBytes / (1024 * 1024)} MiB ({MPM_RESOURCE_BUDGET.imageMaxDimension}px)</div>
              <div>Video max: {MPM_RESOURCE_BUDGET.videoMaxFileBytes / (1024 * 1024 * 1024)} GiB</div>
              <div>3D max: {(lowPowerMode ? MPM_RESOURCE_BUDGET.model3dMaxFileBytesMobile : MPM_RESOURCE_BUDGET.model3dMaxFileBytesDesktop) / (1024 * 1024)} MiB</div>
              <div>Manifest max: {MPM_RESOURCE_BUDGET.manifestMaxFileBytes / (1024 * 1024)} MiB</div>
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-2xl border p-5 ga-surface">
            <h2 className="text-sm font-bold">
              {lang === 'ja' ? 'ローカル保存とセッション管理' : 'Local Storage & Session Controls'}
            </h2>
            <p className="text-xs ga-text-secondary">
              {lang === 'ja'
                ? '保存済み下書き（IndexedDB）の削除と、現在の作業セッションのクリアは明確に分離されています。'
                : 'Clearing the persisted IndexedDB draft is separated from clearing your current working session.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  await saveWorkspaceDraft(manifest);
                  setStorageMsg(
                    lang === 'ja'
                      ? '現在の下書きを IndexedDB に保存しました。'
                      : 'Saved current draft to IndexedDB.',
                  );
                }}
                className="ga-btn-secondary"
              >
                {lang === 'ja' ? '下書きを保存' : 'Save Draft'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await clearWorkspaceStorage();
                  setStorageMsg(
                    lang === 'ja'
                      ? 'IndexedDB の保存済み下書きを消去しました（現在の画面は維持されます）。'
                      : 'Cleared persisted IndexedDB draft (current working session preserved).',
                  );
                }}
                className="ga-btn-chip"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {lang === 'ja' ? '保存済み下書きのみ消去' : 'Clear Saved Draft Only'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearSessionOnly();
                  setStorageMsg(
                    lang === 'ja'
                      ? '現在の作業セッションをクリアしました。'
                      : 'Cleared current working session.',
                  );
                }}
                className="ga-btn-chip"
              >
                <X className="h-3.5 w-3.5" />
                {lang === 'ja' ? '現在のセッションをクリア' : 'Clear Current Session'}
              </button>
            </div>
            {storageMsg && <p className="text-xs ga-text-secondary">{storageMsg}</p>}
          </div>
        </section>
      )}
    </main>
  );
}
