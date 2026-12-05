import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Eye,
  FolderKanban,
  FolderOpen,
  Link2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  UploadCloud,
  X,
} from 'lucide-react';
import type { IntegrityDigestState, SniffedMediaInfo } from '../modules/core/types';
import { MPM_RESOURCE_BUDGET } from '../modules/core/resourceBudget';
import { canAddRelationshipEdge, type AssetRelationshipEdge } from '../modules/graph/dag';
import {
  finalizeUnsignedManifest,
  parseAndVerifyManifest,
  verifyLocalAssetAgainstManifest,
  type ChmMpmManifestV1,
  type ManifestVerificationResult,
} from '../modules/manifest/manifest';
import { ConceptHelp, ErrorBanner, ProgressBar, StatusBadge } from './ui/Primitives';

export type BeginnerTask = 'home' | 'view' | 'check' | 'organize';

export interface BeginnerLoadedAsset {
  assetId: string;
  file: File;
  sniffed: SniffedMediaInfo;
  integrity: IntegrityDigestState;
}

interface BeginnerWorkspaceProps {
  task: BeginnerTask;
  onSelectTask: (task: BeginnerTask) => void;
  loadedAssets: BeginnerLoadedAsset[];
  activeAsset: BeginnerLoadedAsset | null;
  onSelectAsset: (assetId: string) => void;
  onRemoveAsset: (assetId: string) => void;
  onCancelHash: (assetId: string) => void;
  onIngestFiles: (files: FileList | File[]) => void;
  manifest: ChmMpmManifestV1;
  manifestVerify: ManifestVerificationResult | null;
  onChangeManifest: (next: ChmMpmManifestV1) => void;
  onImportManifestResult: (res: ManifestVerificationResult) => void;
  onSwitchToDetailed: () => void;
  onResetSession: () => void;
  lang: 'ja' | 'en';
  renderViewer: (asset: BeginnerLoadedAsset) => React.ReactNode;
}

function describeFormatCapability(sniffed: SniffedMediaInfo, lang: 'ja' | 'en'): string {
  const fmt = sniffed.fileFormat || sniffed.extension.toUpperCase() || 'FILE';
  if (sniffed.viewerKind === 'photo') {
    return lang === 'ja'
      ? `${fmt} 画像として認識しました。ズーム・移動・EXIF確認と、改ざんチェック用のデジタル指紋計算ができます。`
      : `Recognized as a ${fmt} image. You can zoom, pan, inspect metadata, and calculate its local digital fingerprint.`;
  }
  if (sniffed.viewerKind === 'animation') {
    return lang === 'ja'
      ? `${fmt} アニメーション画像として認識しました。再生・一時停止・コマ送りとデジタル指紋計算ができます。`
      : `Recognized as an animated ${fmt} image. You can play, pause, step frames, and calculate its local digital fingerprint.`;
  }
  if (sniffed.viewerKind === 'video') {
    return lang === 'ja'
      ? `${fmt} 動画として認識しました。ローカル再生・速度調整とデジタル指紋計算ができます。`
      : `Recognized as a ${fmt} video. You can play it locally, adjust speed, and calculate its local digital fingerprint.`;
  }
  if (sniffed.viewerKind === '3d') {
    return lang === 'ja'
      ? `${fmt} 3Dモデルとして認識しました。360度プレビュー・構造確認・デジタル指紋計算ができます（外部通信は遮断されます）。`
      : `Recognized as a ${fmt} 3D model. You can inspect it in 3D locally with external network references blocked, and calculate its digital fingerprint.`;
  }
  return lang === 'ja'
    ? `${fmt} 制作ソースファイルとして認識しました。ブラウザ上での直接プレビューには非対応ですが、デジタル指紋の計算とプロジェクト整理に利用できます。`
    : `Recognized as a ${fmt} source file. Browser preview is not available for this format, but you can calculate its digital fingerprint and link it to exported files.`;
}

export function BeginnerWorkspace({
  task,
  onSelectTask,
  loadedAssets,
  activeAsset,
  onSelectAsset,
  onRemoveAsset,
  onCancelHash,
  onIngestFiles,
  manifest,
  manifestVerify,
  onChangeManifest,
  onImportManifestResult,
  onSwitchToDetailed,
  onResetSession,
  lang,
  renderViewer,
}: BeginnerWorkspaceProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [copied, setCopied] = useState(false);
  const [expectedHashInput, setExpectedHashInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState('');
  const [exportId, setExportId] = useState('');
  const [linkMsg, setLinkMsg] = useState<string | null>(null);

  const verificationReport = useMemo(() => {
    if (!activeAsset) return null;
    return verifyLocalAssetAgainstManifest(
      {
        filename: activeAsset.sniffed.sanitizedFilename,
        sha256Hex: activeAsset.integrity.sha256Hex,
        byteLength: activeAsset.file.size,
      },
      manifestVerify,
    );
  }, [activeAsset, manifestVerify]);

  const manualHashOutcome = useMemo(() => {
    const clean = expectedHashInput.trim().toLowerCase();
    if (!clean || !activeAsset?.integrity.sha256Hex) return null;
    if (!/^[0-9a-f]{16,64}$/.test(clean)) return 'invalid-format' as const;
    const actual = activeAsset.integrity.sha256Hex.toLowerCase();
    const matched = clean.length === 64 ? actual === clean : actual.startsWith(clean);
    return matched ? ('match-confirmed' as const) : ('mismatch-detected' as const);
  }, [expectedHashInput, activeAsset?.integrity.sha256Hex]);

  const handleCopyHash = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleImportRecord = async (file: File) => {
    setImportError(null);
    if (file.size > MPM_RESOURCE_BUDGET.manifestMaxFileBytes) {
      setImportError(
        lang === 'ja'
          ? '記録ファイルのサイズが上限（2 MiB）を超えています。'
          : 'This record file exceeds the 2 MiB safety limit.',
      );
      return;
    }
    const text = await file.text();
    const res = await parseAndVerifyManifest(text);
    onImportManifestResult(res);
    if (!res.manifest) {
      setImportError(
        res.errors[0] ||
          (lang === 'ja' ? '記録ファイルを読み込めませんでした。' : 'Could not read this record file.'),
      );
    }
  };

  const handleConnectFiles = () => {
    setLinkMsg(null);
    if (!sourceId || !exportId) {
      setLinkMsg(
        lang === 'ja'
          ? '元のファイルと書き出しファイルの両方を選んでください。'
          : 'Choose both an original file and an exported file.',
      );
      return;
    }
    const edge: AssetRelationshipEdge = {
      fromAssetId: sourceId,
      toAssetId: exportId,
      type: 'exported-as',
      declaredAt: new Date().toISOString(),
    };
    const check = canAddRelationshipEdge(manifest.assets, manifest.relationships, edge);
    if (!check.ok) {
      setLinkMsg(check.reason ?? 'Could not connect these files.');
      return;
    }
    onChangeManifest({
      ...manifest,
      relationships: [...manifest.relationships, edge],
    });
    setLinkMsg(
      lang === 'ja'
        ? 'ファイル同士のつながりを記録しました。'
        : 'Connected the original file to its exported version.',
    );
  };

  const handleExportRecord = () => {
    const finalized = finalizeUnsignedManifest(manifest);
    const blob = new Blob([JSON.stringify(finalized, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `project-record-${manifest.manifestId.slice(0, 8)}.chmproj.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const dropzone = (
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
          onIngestFiles(e.dataTransfer.files);
          if (task === 'home') onSelectTask('view');
        }
      }}
      className={`flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-7 text-center transition ${
        isDragging ? 'bg-[var(--ga-accent-soft)]' : 'ga-surface'
      }`}
      style={{ borderColor: isDragging ? 'var(--ga-accent)' : 'var(--ga-border-strong)' }}
    >
      <UploadCloud className="h-9 w-9 text-[var(--ga-accent)]" />
      <div className="max-w-lg">
        <p className="text-base font-bold">
          {lang === 'ja'
            ? 'ここにファイルをドロップ、または選択してください'
            : 'Drop a file here, or choose from your device'}
        </p>
        <p className="mt-1 text-xs ga-text-muted">
          {lang === 'ja'
            ? '画像・GIF/APNG・動画・3Dモデル・制作元ファイルに対応。ファイルは外部へ送信されません。'
            : 'Supports photos, animations, videos, 3D models, and source files. Everything stays on your device.'}
        </p>
      </div>
      <label className="ga-btn-primary cursor-pointer">
        <FolderOpen className="h-4 w-4" />
        {lang === 'ja' ? 'ファイルを選ぶ' : 'Choose File(s)'}
        <input
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onIngestFiles(e.target.files);
              if (task === 'home') onSelectTask('view');
            }
            e.currentTarget.value = '';
          }}
        />
      </label>
    </section>
  );

  // 1. HOME SCREEN (no files loaded or user explicitly navigated Home)
  if (task === 'home' && !activeAsset) {
    return (
      <main className="flex flex-col gap-6">
        <section className="text-center">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {lang === 'ja' ? '今日は何をしますか？' : 'What would you like to do?'}
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm ga-text-secondary">
            {lang === 'ja'
              ? '写真・動画・3Dモデルの確認から、ファイルの改ざんチェック、プロジェクトの整理まで、すべてブラウザ内だけで完結します。'
              : 'View creative files, check whether a file has changed, or organize a project—completely locally in your browser.'}
          </p>
        </section>

        {/* Three Primary Task Choices */}
        <section
          aria-label={lang === 'ja' ? '主なタスク' : 'Primary tasks'}
          className="grid grid-cols-1 gap-4 md:grid-cols-3"
        >
          <button
            type="button"
            onClick={() => onSelectTask('view')}
            className="flex flex-col items-start gap-3 rounded-2xl border p-5 text-left transition hover:border-[var(--ga-accent)] ga-surface"
          >
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl"
              style={{ background: 'var(--ga-accent-soft)', color: 'var(--ga-accent)' }}
            >
              <Eye className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold">
                {lang === 'ja' ? 'A. ファイルを見る' : 'A. View a File'}
              </h3>
              <p className="mt-1 text-xs leading-relaxed ga-text-muted">
                {lang === 'ja'
                  ? '画像・アニメーション・動画・3Dモデルを開いて、安全にプレビューします。'
                  : 'Open an image, animated graphic, video, or 3D model and inspect it safely.'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectTask('check')}
            className="flex flex-col items-start gap-3 rounded-2xl border p-5 text-left transition hover:border-[var(--ga-accent)] ga-surface"
          >
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl"
              style={{ background: 'var(--ga-accent-soft)', color: 'var(--ga-accent)' }}
            >
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold">
                {lang === 'ja' ? 'B. ファイルを確かめる' : 'B. Check a File'}
              </h3>
              <p className="mt-1 text-xs leading-relaxed ga-text-muted">
                {lang === 'ja'
                  ? 'ファイルのデジタル指紋を計算し、既存の記録やQRと一致するか確認します。'
                  : 'Calculate a digital fingerprint and compare it with a QR code or verification record.'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectTask('organize')}
            className="flex flex-col items-start gap-3 rounded-2xl border p-5 text-left transition hover:border-[var(--ga-accent)] ga-surface"
          >
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl"
              style={{ background: 'var(--ga-accent-soft)', color: 'var(--ga-accent)' }}
            >
              <FolderKanban className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold">
                {lang === 'ja' ? 'C. プロジェクトを整理する' : 'C. Organize a Project'}
              </h3>
              <p className="mt-1 text-xs leading-relaxed ga-text-muted">
                {lang === 'ja'
                  ? '複数の関連ファイルを追加し、元データと書き出し結果を結びつけて記録します。'
                  : 'Add related files, connect originals with exported versions, and save a portable record.'}
              </p>
            </div>
          </button>
        </section>

        {dropzone}

        <div className="flex flex-wrap items-center justify-center gap-3">
          <ConceptHelp topic="localOnly" lang={lang} />
          <ConceptHelp topic="integrity" lang={lang} />
          <ConceptHelp topic="signature" lang={lang} />
        </div>
      </main>
    );
  }

  // 2. GUIDED TASK WORKFLOWS (View / Check / Organize)
  return (
    <main className="flex flex-col gap-4">
      {/* Breadcrumb & Back / Reset Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectTask('home')}
            className="ga-btn-chip"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {lang === 'ja' ? 'ホーム' : 'Home'}
          </button>
          <div className="flex items-center gap-1 rounded-xl border p-1" style={{ borderColor: 'var(--ga-border)', background: 'var(--ga-surface-solid)' }}>
            {(['view', 'check', 'organize'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => onSelectTask(t)}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition ${
                  task === t
                    ? 'bg-[var(--ga-accent-soft)] text-[var(--ga-accent)]'
                    : 'ga-text-secondary hover:text-[var(--ga-text)]'
                }`}
              >
                {t === 'view'
                  ? lang === 'ja'
                    ? '見る'
                    : 'View'
                  : t === 'check'
                    ? lang === 'ja'
                      ? '確かめる'
                      : 'Check'
                    : lang === 'ja'
                      ? '整理する'
                      : 'Organize'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {loadedAssets.length > 0 && (
            <button type="button" onClick={onResetSession} className="ga-btn-chip">
              {lang === 'ja' ? 'やり直す' : 'Start Over'}
            </button>
          )}
          <button type="button" onClick={onSwitchToDetailed} className="ga-btn-chip">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {lang === 'ja' ? '詳細モードで開く' : 'Open Detailed Mode'}
          </button>
        </div>
      </div>

      {/* File switcher when multiple files are loaded */}
      {loadedAssets.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {loadedAssets.map((item) => (
            <div key={item.assetId} className="inline-flex items-center">
              <button
                type="button"
                onClick={() => onSelectAsset(item.assetId)}
                className={`ga-btn-chip ${
                  activeAsset?.assetId === item.assetId ? 'ga-btn-chip-active' : ''
                }`}
              >
                {item.sniffed.sanitizedFilename}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* If no file loaded yet in View or Check */}
      {!activeAsset && task !== 'organize' && dropzone}

      {/* TASK A: VIEW A FILE */}
      {activeAsset && (task === 'view' || task === 'home') && (
        <div className="flex flex-col gap-4">
          {/* Format identification + plain-language capability explanation */}
          <section className="rounded-2xl border p-4 ga-surface">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold">{activeAsset.sniffed.sanitizedFilename}</h2>
                  <StatusBadge
                    tone="info"
                    label={activeAsset.sniffed.fileFormat || activeAsset.sniffed.extension.toUpperCase() || 'FILE'}
                  />
                </div>
                <p className="mt-1 text-xs ga-text-secondary">
                  {describeFormatCapability(activeAsset.sniffed, lang)}
                </p>
              </div>
              <label className="ga-btn-secondary cursor-pointer">
                <FolderOpen className="h-4 w-4" />
                {lang === 'ja' ? '別のファイルを開く' : 'Open Another File'}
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
            </div>
          </section>

          {/* Immediate Viewer */}
          {renderViewer(activeAsset)}

          {/* Friendly Integrity Status Card (no wall of hex by default!) */}
          <section className="rounded-2xl border p-4 ga-surface" aria-live="polite">
            {activeAsset.integrity.status === 'hashing' && (
              <div className="flex flex-col gap-3">
                <ProgressBar
                  value={activeAsset.integrity.progressBytes}
                  max={activeAsset.integrity.totalBytes}
                  label={
                    lang === 'ja'
                      ? 'ファイルの整合性情報をローカルで計算しています…'
                      : 'Calculating file integrity information locally…'
                  }
                />
                <div>
                  <button
                    type="button"
                    onClick={() => onCancelHash(activeAsset.assetId)}
                    className="ga-btn-chip"
                  >
                    <X className="h-3.5 w-3.5" />
                    {lang === 'ja' ? '計算をキャンセル' : 'Cancel'}
                  </button>
                </div>
              </div>
            )}

            {activeAsset.integrity.status === 'ready' && activeAsset.integrity.sha256Hex && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-[var(--ga-success-text)]" />
                    <div>
                      <div className="text-sm font-bold">
                        {lang === 'ja'
                          ? 'ファイルの整合性情報が準備できました。'
                          : 'File integrity information is ready.'}
                      </div>
                      <p className="text-xs ga-text-muted">
                        {lang === 'ja'
                          ? 'このファイルが後で書き換わっていないか確認するためのデジタル指紋をローカルで作成しました。'
                          : 'A local digital fingerprint was created so you can check whether this file changes later.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTechDetails((v) => !v)}
                    aria-expanded={showTechDetails}
                    className="ga-btn-chip"
                  >
                    {showTechDetails ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    {lang === 'ja' ? '技術的な詳細を見る' : 'View technical details'}
                  </button>
                </div>

                {showTechDetails && (
                  <div
                    className="rounded-xl border p-3 text-xs"
                    style={{ borderColor: 'var(--ga-border)', background: 'var(--ga-surface-solid)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">SHA-256</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyHash(activeAsset.integrity.sha256Hex!)}
                        className="ga-btn-chip"
                      >
                        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copied ? (lang === 'ja' ? 'コピー済み' : 'Copied') : lang === 'ja' ? 'コピー' : 'Copy'}
                      </button>
                    </div>
                    <code className="mt-1.5 block break-all font-mono text-[11px] ga-text-secondary">
                      {activeAsset.integrity.sha256Hex}
                    </code>
                    <div className="mt-2 flex flex-wrap gap-4 font-mono text-[11px] ga-text-muted">
                      <span>MIME: {activeAsset.sniffed.detectedMime}</span>
                      <span>Size: {activeAsset.file.size.toLocaleString()} B</span>
                    </div>
                  </div>
                )}

                {/* Next Logical Actions */}
                <div className="flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--ga-border)' }}>
                  <button
                    type="button"
                    onClick={() => onSelectTask('check')}
                    className="ga-btn-primary"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {lang === 'ja' ? 'このファイルが変更されていないか確かめる' : 'Check whether this file has changed'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTask('organize')}
                    className="ga-btn-secondary"
                  >
                    <FolderKanban className="h-4 w-4" />
                    {lang === 'ja' ? 'プロジェクトとして整理する' : 'Organize into a project'}
                  </button>
                  <ConceptHelp topic="integrity" lang={lang} />
                </div>
              </div>
            )}

            {activeAsset.integrity.status === 'error' && (
              <ErrorBanner
                title={lang === 'ja' ? '指紋の計算に失敗しました' : 'Could not calculate file fingerprint'}
                message={activeAsset.integrity.error ?? 'Unknown error'}
              />
            )}

            {activeAsset.integrity.status === 'aborted' && (
              <p className="text-xs ga-text-muted">
                {lang === 'ja' ? '計算はキャンセルされました。' : 'Fingerprint calculation was cancelled.'}
              </p>
            )}
          </section>
        </div>
      )}

      {/* TASK B: CHECK A FILE */}
      {activeAsset && task === 'check' && (
        <section className="flex flex-col gap-4 rounded-2xl border p-5 ga-surface">
          <div>
            <h2 className="text-lg font-bold">
              {lang === 'ja' ? 'ファイルを確かめる' : 'Check a File'}
            </h2>
            <p className="mt-1 text-xs ga-text-secondary">
              {lang === 'ja'
                ? '既存の記録ファイル（.chmproj.json）を読み込むか、デジタル指紋（SHA-256）を貼り付けて一致を確認できます。'
                : 'Load an existing verification record (.chmproj.json) or paste a known digital fingerprint (SHA-256) to check if this file matches.'}
            </p>
          </div>

          {/* 3-Outcome Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Option 1: Load Verification Record */}
            <div className="flex flex-col gap-3 rounded-xl border p-4" style={{ borderColor: 'var(--ga-border)', background: 'var(--ga-surface-solid)' }}>
              <div className="text-sm font-bold">
                {lang === 'ja' ? '1. 記録ファイルと照合する' : '1. Compare with a Record File'}
              </div>
              <label className="ga-btn-primary w-fit cursor-pointer">
                <FolderOpen className="h-4 w-4" />
                {lang === 'ja' ? '記録ファイル (.chmproj.json) を選ぶ' : 'Load Record (.chmproj.json)'}
                <input
                  type="file"
                  accept=".json,.chmproj.json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportRecord(f);
                    e.currentTarget.value = '';
                  }}
                />
              </label>

              {importError && (
                <ErrorBanner
                  title={lang === 'ja' ? '読み込みエラー' : 'Import Error'}
                  message={importError}
                />
              )}

              {verificationReport && (
                <div className="space-y-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--ga-border)' }}>
                  <div className="flex flex-wrap items-center gap-2">
                    {verificationReport.fileIntegrity === 'file-hash-match' ? (
                      <StatusBadge
                        tone="success"
                        icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                        label={lang === 'ja' ? '一致を確認' : 'Match confirmed'}
                      />
                    ) : verificationReport.fileIntegrity === 'file-hash-mismatch' ? (
                      <StatusBadge
                        tone="error"
                        icon={<ShieldAlert className="h-3.5 w-3.5" />}
                        label={lang === 'ja' ? '不一致を検出' : 'Mismatch detected'}
                      />
                    ) : (
                      <StatusBadge
                        tone="neutral"
                        icon={<Clock className="h-3.5 w-3.5" />}
                        label={lang === 'ja' ? '未検証' : 'Not yet verified'}
                      />
                    )}

                    {verificationReport.signatureState === 'signature-valid' ? (
                      <StatusBadge
                        tone="success"
                        icon={<ShieldCheck className="h-3.5 w-3.5" />}
                        label={lang === 'ja' ? 'デジタル署名: 有効' : 'Digital signature: Valid'}
                      />
                    ) : verificationReport.signatureState === 'signature-invalid' ? (
                      <StatusBadge
                        tone="error"
                        icon={<ShieldAlert className="h-3.5 w-3.5" />}
                        label={lang === 'ja' ? 'デジタル署名: 無効' : 'Digital signature: Invalid'}
                      />
                    ) : (
                      <StatusBadge
                        tone="warning"
                        label={lang === 'ja' ? 'デジタル署名: なし' : 'Digital signature: None'}
                      />
                    )}
                  </div>
                  <p className="ga-text-muted">
                    {lang === 'ja'
                      ? '※ 一致や有効な署名は「ファイル内容と鍵保持者の記録」を確認するものであり、制作工程が手描きであることの証明ではありません。'
                      : 'Note: A match or valid signature checks file integrity and key-holder records—it does not prove how the work was created.'}
                  </p>
                </div>
              )}
            </div>

            {/* Option 2: Paste Fingerprint */}
            <div className="flex flex-col gap-3 rounded-xl border p-4" style={{ borderColor: 'var(--ga-border)', background: 'var(--ga-surface-solid)' }}>
              <label htmlFor="beginner-hash-input" className="text-sm font-bold">
                {lang === 'ja' ? '2. デジタル指紋 (SHA-256) を貼り付けて比較' : '2. Compare with a Pasted Fingerprint'}
              </label>
              <input
                id="beginner-hash-input"
                type="text"
                value={expectedHashInput}
                onChange={(e) => setExpectedHashInput(e.target.value)}
                placeholder={lang === 'ja' ? 'SHA-256 文字列を貼り付け…' : 'Paste SHA-256 hex digest…'}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 font-mono text-xs ga-input"
              />
              {manualHashOutcome === 'match-confirmed' && (
                <StatusBadge
                  tone="success"
                  icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? '一致を確認（ファイルは変更されていません）' : 'Match confirmed'}
                />
              )}
              {manualHashOutcome === 'mismatch-detected' && (
                <StatusBadge
                  tone="error"
                  icon={<ShieldAlert className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? '不一致を検出（ファイル内容が異なります）' : 'Mismatch detected'}
                />
              )}
              {manualHashOutcome === 'invalid-format' && (
                <StatusBadge
                  tone="warning"
                  label={lang === 'ja' ? '16〜64文字の16進数で入力してください' : 'Enter 16–64 hex characters'}
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <ConceptHelp topic="integrity" lang={lang} />
            <ConceptHelp topic="signature" lang={lang} />
            <ConceptHelp topic="declaration" lang={lang} />
          </div>
        </section>
      )}

      {/* TASK C: ORGANIZE A PROJECT */}
      {task === 'organize' && (
        <section className="flex flex-col gap-4 rounded-2xl border p-5 ga-surface">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">
                {lang === 'ja' ? 'プロジェクトを整理する' : 'Organize a Project'}
              </h2>
              <p className="mt-1 text-xs ga-text-secondary">
                {lang === 'ja'
                  ? '制作に使った複数ファイルを追加し、元のデータと書き出したファイルを結びつけられます。'
                  : 'Add related files, connect an original source file with its exported version, and optionally save a portable project record.'}
              </p>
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
          </div>

          {loadedAssets.length === 0 ? (
            dropzone
          ) : (
            <>
              <div className="space-y-2">
                {loadedAssets.map((item) => (
                  <div
                    key={item.assetId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs"
                    style={{ borderColor: 'var(--ga-border)', background: 'var(--ga-surface-solid)' }}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{item.sniffed.sanitizedFilename}</div>
                      <div className="ga-text-muted">
                        {item.sniffed.fileFormat || item.sniffed.extension.toUpperCase()} •{' '}
                        {(item.file.size / 1024).toFixed(0)} KiB •{' '}
                        {item.integrity.status === 'ready'
                          ? lang === 'ja'
                            ? '整合性情報あり'
                            : 'Integrity ready'
                          : lang === 'ja'
                            ? '計算中…'
                            : 'Processing…'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectAsset(item.assetId);
                          onSelectTask('view');
                        }}
                        className="ga-btn-chip"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {lang === 'ja' ? '見る' : 'View'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveAsset(item.assetId)}
                        className="ga-btn-icon"
                        aria-label={`Remove ${item.sniffed.sanitizedFilename}`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {manifest.assets.length >= 2 && (
                <div
                  className="flex flex-col gap-3 rounded-xl border p-4"
                  style={{ borderColor: 'var(--ga-border)', background: 'var(--ga-surface-solid)' }}
                >
                  <div className="flex items-center gap-2 text-sm font-bold">
                    <Link2 className="h-4 w-4 text-[var(--ga-accent)]" />
                    {lang === 'ja'
                      ? '元のファイルと書き出しファイルを結びつける'
                      : 'Connect an Original File with Its Exported Result'}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={sourceId}
                      onChange={(e) => setSourceId(e.target.value)}
                      className="min-h-[44px] rounded-xl border px-3 text-xs ga-input"
                      aria-label={lang === 'ja' ? '元のファイル' : 'Original file'}
                    >
                      <option value="">{lang === 'ja' ? '元のファイルを選択…' : 'Select original file…'}</option>
                      {manifest.assets.map((a) => (
                        <option key={a.assetId} value={a.assetId}>
                          {a.filename}
                        </option>
                      ))}
                    </select>
                    <select
                      value={exportId}
                      onChange={(e) => setExportId(e.target.value)}
                      className="min-h-[44px] rounded-xl border px-3 text-xs ga-input"
                      aria-label={lang === 'ja' ? '書き出しファイル' : 'Exported file'}
                    >
                      <option value="">{lang === 'ja' ? '書き出しファイルを選択…' : 'Select exported file…'}</option>
                      {manifest.assets.map((a) => (
                        <option key={a.assetId} value={a.assetId}>
                          {a.filename}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={handleConnectFiles} className="ga-btn-secondary">
                      <Link2 className="h-4 w-4" />
                      {lang === 'ja' ? 'つながりを追加' : 'Connect Files'}
                    </button>
                    <button type="button" onClick={handleExportRecord} className="ga-btn-primary">
                      <Download className="h-4 w-4" />
                      {lang === 'ja' ? 'ポータブル記録を保存 (.chmproj.json)' : 'Save Portable Project Record'}
                    </button>
                  </div>
                  {linkMsg && <p className="text-xs ga-text-secondary">{linkMsg}</p>}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <ConceptHelp topic="relationships" lang={lang} />
                <ConceptHelp topic="manifest" lang={lang} />
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}
