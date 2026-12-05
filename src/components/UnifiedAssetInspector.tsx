import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileCode2,
  GitBranch,
  Info,
  KeyRound,
  Link2,
  Loader2,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { GltfInspectionReport } from '../modules/3d/gltfInspector';
import type { ChmVerificationResult } from '../modules/chm-adapter/adapter';
import type { IntegrityDigestState, SniffedMediaInfo } from '../modules/core/types';
import {
  canAddRelationshipEdge,
  createBlendToGlbRelationship,
  validateAssetDag,
} from '../modules/graph/dag';
import type { AssetNode } from '../modules/graph/dag';
import {
  buildManifestSigningBytes,
  verifyLocalAssetAgainstManifest,
} from '../modules/manifest/manifest';
import type {
  ChmMpmManifestV1,
  ManifestVerificationResult,
} from '../modules/manifest/manifest';
import {
  generateAuthCardArtifacts,
  renderAuthCardToPngDataUrl,
} from '../modules/qr/authCard';
import type { ModelStats } from '../modules/viewers/Model3DViewer';

export interface UnifiedAssetInspectorProps {
  assetId: string;
  sniffed: SniffedMediaInfo;
  integrity: IntegrityDigestState;
  manifest: ChmMpmManifestV1;
  manifestVerify: ManifestVerificationResult | null;
  chmResult: ChmVerificationResult | null;
  gltfReport: GltfInspectionReport | null;
  modelStats: ModelStats | null;
  previewDataUrl: string | null;
  onChangeManifest: (next: ChmMpmManifestV1) => void;
  onSelectAsset: (assetId: string) => void;
  lang: 'ja' | 'en';
  /** Slot for Section 1: Asset Preview (lazy-loaded viewer) */
  previewSlot: React.ReactNode;
}

function StatusPill({
  tone,
  icon,
  label,
}: {
  tone: 'success' | 'warning' | 'error' | 'info';
  icon: React.ReactNode;
  label: string;
}) {
  const styles = {
    success: {
      background: 'var(--ga-success-bg)',
      borderColor: 'var(--ga-success-border)',
      color: 'var(--ga-success-text)',
    },
    warning: {
      background: 'var(--ga-warning-bg)',
      borderColor: 'var(--ga-warning-border)',
      color: 'var(--ga-warning-text)',
    },
    error: {
      background: 'var(--ga-error-bg)',
      borderColor: 'var(--ga-error-border)',
      color: 'var(--ga-error-text)',
    },
    info: {
      background: 'var(--ga-info-bg)',
      borderColor: 'var(--ga-info-border)',
      color: 'var(--ga-info-text)',
    },
  }[tone];

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
      style={styles}
    >
      {icon}
      {label}
    </span>
  );
}

export function UnifiedAssetInspector({
  assetId,
  sniffed,
  integrity,
  manifest,
  manifestVerify,
  chmResult,
  gltfReport,
  modelStats,
  previewDataUrl,
  onChangeManifest,
  onSelectAsset,
  lang,
  previewSlot,
}: UnifiedAssetInspectorProps) {
  const [copiedHash, setCopiedHash] = useState(false);
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const [cardBusy, setCardBusy] = useState(false);

  const verification = useMemo(
    () =>
      verifyLocalAssetAgainstManifest(
        {
          filename: sniffed.sanitizedFilename,
          sha256Hex: integrity.sha256Hex,
          byteLength: sniffed.byteLength,
        },
        manifestVerify,
      ),
    [sniffed.sanitizedFilename, sniffed.byteLength, integrity.sha256Hex, manifestVerify],
  );

  const dagStatus = useMemo(
    () => validateAssetDag(manifest.assets, manifest.relationships),
    [manifest.assets, manifest.relationships],
  );

  const chmHashMatched = Boolean(
    integrity.sha256Hex &&
      chmResult?.evidenceHashes.some(
        (e) =>
          e.sha256Hex.toLowerCase() === integrity.sha256Hex?.toLowerCase() &&
          e.byteLength === sniffed.byteLength,
      ),
  );

  const relatedEdges = useMemo(
    () =>
      manifest.relationships.filter(
        (e) => e.fromAssetId === assetId || e.toAssetId === assetId,
      ),
    [manifest.relationships, assetId],
  );

  const blendAssets = useMemo(
    () =>
      manifest.assets.filter(
        (a) => a.mimeType === 'application/x-blender' || a.filename.toLowerCase().endsWith('.blend'),
      ),
    [manifest.assets],
  );

  const glbAssets = useMemo(
    () =>
      manifest.assets.filter(
        (a) => a.mimeType === 'model/gltf-binary' || a.mimeType === 'model/gltf+json',
      ),
    [manifest.assets],
  );

  const canonicalInfo = useMemo(() => {
    try {
      return buildManifestSigningBytes(manifest);
    } catch {
      return null;
    }
  }, [manifest]);

  const authCardData = useMemo(() => {
    if (!integrity.sha256Hex) return null;
    return {
      projectId: manifest.projectId || manifest.manifestId.slice(0, 12),
      assetId,
      filename: sniffed.sanitizedFilename,
      fileFormat: sniffed.fileFormat || sniffed.extension.toUpperCase() || 'FILE',
      sha256Hex: integrity.sha256Hex,
      byteLength: sniffed.byteLength,
      creatorDisplayName: manifest.creator?.declaredDisplayName,
      creatorDeclaration:
        manifest.declaration?.creationMethod ||
        (lang === 'ja' ? '未申告 (Undeclared)' : 'Undeclared'),
      publicKeyFingerprint:
        verification.verifiedFingerprint || manifest.creator?.publicKeyFingerprint,
      signatureState: verification.signatureState,
      previewDataUrl: previewDataUrl ?? undefined,
    };
  }, [
    integrity.sha256Hex,
    manifest.projectId,
    manifest.manifestId,
    manifest.creator?.declaredDisplayName,
    manifest.creator?.publicKeyFingerprint,
    manifest.declaration?.creationMethod,
    assetId,
    sniffed.sanitizedFilename,
    sniffed.fileFormat,
    sniffed.extension,
    sniffed.byteLength,
    verification.verifiedFingerprint,
    verification.signatureState,
    previewDataUrl,
  ]);

  const authCardArtifacts = useMemo(() => {
    if (!authCardData) return null;
    try {
      return generateAuthCardArtifacts(authCardData);
    } catch {
      return null;
    }
  }, [authCardData]);

  const handleCopyHash = async () => {
    if (!integrity.sha256Hex) return;
    await navigator.clipboard.writeText(integrity.sha256Hex).catch(() => {});
    setCopiedHash(true);
    window.setTimeout(() => setCopiedHash(false), 1800);
  };

  const handleQuickBlendToGlb = (blendNode: AssetNode, glbNode: AssetNode) => {
    setLinkNotice(null);
    const edge = createBlendToGlbRelationship(blendNode.assetId, glbNode.assetId, {
      declaredByPublicKeyHex: manifest.creator?.publicKeyHex,
    });
    const check = canAddRelationshipEdge(manifest.assets, manifest.relationships, edge);
    if (!check.ok) {
      setLinkNotice(check.reason ?? 'Relationship already exists or creates a cycle.');
      return;
    }
    onChangeManifest({
      ...manifest,
      relationships: [...manifest.relationships, edge],
    });
    setLinkNotice(
      lang === 'ja'
        ? `申告リンクを追加しました: ${blendNode.filename} → (declared-export) → ${glbNode.filename}`
        : `Added declared export link: ${blendNode.filename} → (declared-export) → ${glbNode.filename}`,
    );
  };

  const handleDownloadAuthCard = async () => {
    if (!authCardData || !authCardArtifacts) return;
    setCardBusy(true);
    try {
      const pngUrl = await renderAuthCardToPngDataUrl(authCardData, authCardArtifacts);
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `chm-auth-card-${sniffed.sanitizedFilename.replace(/[^a-zA-Z0-9._-]/g, '_')}.png`;
      a.click();
    } finally {
      setCardBusy(false);
    }
  };

  const pct =
    integrity.totalBytes > 0
      ? Math.min(100, Math.round((integrity.progressBytes / integrity.totalBytes) * 100))
      : 0;

  return (
    <div className="flex flex-col gap-4" data-testid="unified-asset-inspector">
      {/* 1. Asset Preview */}
      <section aria-label={lang === 'ja' ? 'アセットプレビュー' : 'Asset Preview'}>
        {previewSlot}
      </section>

      {/* 2. Asset Information & 3. Integrity Verification & 4. Signature Verification */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Section 2 + 3: Asset Information & File Integrity */}
        <section className="flex flex-col gap-3 rounded-2xl border p-4 ga-surface">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">
              {lang === 'ja' ? 'アセット情報 & ファイル整合性' : 'Asset Information & Integrity Verification'}
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {sniffed.isKnownFormat === false && (
                <StatusPill
                  tone="warning"
                  icon={<AlertTriangle className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? '未対応形式' : 'Unsupported Format'}
                />
              )}
              {verification.fileIntegrity === 'file-hash-match' && (
                /* NEVER use a green "VERIFIED" label for file hash match alone! */
                <StatusPill
                  tone="info"
                  icon={<Info className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? 'ファイルハッシュ一致' : 'File Hash Match'}
                />
              )}
              {verification.fileIntegrity === 'file-hash-mismatch' && (
                <StatusPill
                  tone="error"
                  icon={<ShieldAlert className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? 'ファイルハッシュ不一致' : 'File Hash Mismatch'}
                />
              )}
              {verification.fileIntegrity === 'manifest-missing' && (
                <StatusPill
                  tone="info"
                  icon={<Info className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? 'マニフェスト未読込' : 'Manifest Missing'}
                />
              )}
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
            <div>
              <dt className="ga-text-muted">{lang === 'ja' ? 'ファイル名' : 'Filename'}</dt>
              <dd className="truncate font-semibold" title={sniffed.sanitizedFilename}>
                {sniffed.sanitizedFilename}
              </dd>
            </div>
            <div>
              <dt className="ga-text-muted">{lang === 'ja' ? '形式 / MIME' : 'Format / MIME'}</dt>
              <dd className="font-mono">
                {sniffed.fileFormat ?? 'BINARY'} ({sniffed.detectedMime})
              </dd>
            </div>
            <div>
              <dt className="ga-text-muted">{lang === 'ja' ? 'ファイルサイズ' : 'File Size'}</dt>
              <dd className="font-mono">
                {(sniffed.byteLength / 1048576).toFixed(2)} MiB ({sniffed.byteLength.toLocaleString()} B)
              </dd>
            </div>
            <div>
              <dt className="ga-text-muted">{lang === 'ja' ? 'メディア種別' : 'Media Type'}</dt>
              <dd className="font-mono">{sniffed.viewerKind}</dd>
            </div>
            <div>
              <dt className="ga-text-muted">{lang === 'ja' ? 'アセットID' : 'Asset ID'}</dt>
              <dd className="truncate font-mono">{assetId}</dd>
            </div>
            {gltfReport && (
              <div>
                <dt className="ga-text-muted">glTF Version</dt>
                <dd className="font-mono">{gltfReport.gltfVersion}</dd>
              </div>
            )}
          </dl>

          {/* SHA-256 Bar */}
          <div className="rounded-xl border p-2.5 text-xs" style={{ borderColor: 'var(--ga-border)' }}>
            {integrity.status === 'hashing' && (
              <div className="flex items-center gap-2 ga-text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>
                  {lang === 'ja'
                    ? `ストリーミング SHA-256 計算中 (${pct}%)…`
                    : `Computing local SHA-256 (${pct}%)…`}
                </span>
              </div>
            )}
            {integrity.status === 'ready' && integrity.sha256Hex && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold ga-text-muted">SHA-256:</span>
                <code className="min-w-0 flex-1 truncate rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px] dark:bg-white/10">
                  {integrity.sha256Hex}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyHash()}
                  className="ga-btn-chip shrink-0"
                >
                  {copiedHash ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedHash ? (lang === 'ja' ? 'コピー済' : 'Copied') : 'Copy'}
                </button>
              </div>
            )}
            {integrity.status === 'error' && (
              <span style={{ color: 'var(--ga-error-text)' }}>{integrity.error}</span>
            )}
          </div>
        </section>

        {/* Section 4: Signature Verification (Independent of File Hash!) */}
        <section className="flex flex-col gap-3 rounded-2xl border p-4 ga-surface">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold">
              <KeyRound className="h-4 w-4 text-[var(--ga-accent)]" />
              {lang === 'ja' ? '署名検証（独立評価）' : 'Signature Verification (Independent)'}
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {verification.signatureState === 'signature-valid' && (
                <StatusPill
                  tone="success"
                  icon={<ShieldCheck className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? '署名有効 (Ed25519)' : 'Signature Valid'}
                />
              )}
              {verification.signatureState === 'signature-invalid' && (
                <StatusPill
                  tone="error"
                  icon={<ShieldAlert className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? '署名無効' : 'Signature Invalid'}
                />
              )}
              {verification.signatureState === 'manifest-unsigned' && (
                <StatusPill
                  tone="warning"
                  icon={<AlertTriangle className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? '未署名マニフェスト' : 'Manifest Unsigned'}
                />
              )}
              {verification.signatureState === 'manifest-missing' && (
                <StatusPill
                  tone="info"
                  icon={<Info className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? 'マニフェスト未読込' : 'Manifest Missing'}
                />
              )}
              {verification.creatorKeyState === 'creator-key-unverified' && (
                <StatusPill
                  tone="warning"
                  icon={<UserCheck className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? '制作者鍵は未検証' : 'Creator Key Unverified'}
                />
              )}
              {chmHashMatched && (
                <StatusPill
                  tone="success"
                  icon={<ShieldCheck className="h-3.5 w-3.5" />}
                  label={lang === 'ja' ? 'CHM証明ハッシュ一致' : 'CHM Proof Matched'}
                />
              )}
            </div>
          </div>

          <p className="text-xs ga-text-secondary">
            {lang === 'ja'
              ? '暗号署名は「特定の鍵が特定のデータに署名した」ことのみを証明します。手描きであることやAI不使用、制作履歴の真実性を数学的に証明するものではありません。'
              : 'A cryptographic signature proves only that a specific key signed specific data. It does NOT mathematically prove that an asset was handmade, that AI was never used, or that declared history is truthful.'}
          </p>

          {verification.verifiedFingerprint && (
            <div className="rounded-xl border px-3 py-2 font-mono text-xs" style={{ borderColor: 'var(--ga-border)' }}>
              Signing Key Fingerprint: {verification.verifiedFingerprint}
            </div>
          )}

          {verification.notes.length > 0 && (
            <ul className="list-disc space-y-1 pl-4 text-xs ga-text-muted">
              {verification.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Section 5: Creator Declaration & Section 6: Provenance Relationships */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Section 5: Creator Declaration */}
        <section className="flex flex-col gap-3 rounded-2xl border p-4 ga-surface">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">
              {lang === 'ja' ? '制作者申告（自己申告）' : 'Creator Declaration'}
            </h2>
            <span className="rounded-full border px-2 py-0.5 text-[11px] font-medium ga-text-muted" style={{ borderColor: 'var(--ga-border)' }}>
              {lang === 'ja' ? '自己申告メタデータ' : 'Self-Declared'}
            </span>
          </div>

          <div className="grid gap-2 text-xs sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="ga-text-muted">{lang === 'ja' ? 'プロジェクトID' : 'Project ID'}</span>
              <input
                type="text"
                value={manifest.projectId ?? ''}
                onChange={(e) =>
                  onChangeManifest({ ...manifest, projectId: e.target.value })
                }
                placeholder="proj-character-01"
                className="rounded-lg border px-2.5 py-1.5 font-mono text-xs ga-input"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="ga-text-muted">{lang === 'ja' ? '制作者名（任意）' : 'Creator Display Name'}</span>
              <input
                type="text"
                value={manifest.creator?.declaredDisplayName ?? ''}
                onChange={(e) =>
                  onChangeManifest({
                    ...manifest,
                    creator: { ...manifest.creator, declaredDisplayName: e.target.value },
                  })
                }
                placeholder="Artist Name"
                className="rounded-lg border px-2.5 py-1.5 text-xs ga-input"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="ga-text-muted">{lang === 'ja' ? '制作方式申告' : 'Creation Method'}</span>
              <input
                type="text"
                value={manifest.declaration?.creationMethod ?? ''}
                onChange={(e) =>
                  onChangeManifest({
                    ...manifest,
                    declaration: { ...manifest.declaration, creationMethod: e.target.value },
                  })
                }
                placeholder="human-authored"
                className="rounded-lg border px-2.5 py-1.5 text-xs ga-input"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="ga-text-muted">{lang === 'ja' ? 'ライセンス（任意）' : 'License (Optional)'}</span>
              <input
                type="text"
                value={manifest.license ?? ''}
                onChange={(e) =>
                  onChangeManifest({ ...manifest, license: e.target.value })
                }
                placeholder="All Rights Reserved / CC-BY-4.0"
                className="rounded-lg border px-2.5 py-1.5 text-xs ga-input"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs">
            <span className="ga-text-muted">{lang === 'ja' ? '説明・備考（任意）' : 'Description / Notes'}</span>
            <textarea
              rows={2}
              value={manifest.description ?? ''}
              onChange={(e) =>
                onChangeManifest({ ...manifest, description: e.target.value })
              }
              placeholder={
                lang === 'ja'
                  ? '制作工程や使用ツールの自己申告メモ'
                  : 'Optional creator declaration notes (e.g., sculpted in Blender 4.2, exported to GLB)'
              }
              className="rounded-lg border px-2.5 py-1.5 text-xs ga-input"
            />
          </label>
        </section>

        {/* Section 6: Provenance Relationships (including BLEND -> GLB workflow) */}
        <section className="flex flex-col gap-3 rounded-2xl border p-4 ga-surface">
          <div className="flex items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold">
              <GitBranch className="h-4 w-4 text-[var(--ga-accent)]" />
              {lang === 'ja' ? '来歴リレーション (DAG)' : 'Provenance Relationships (DAG)'}
            </h2>
            <span className="font-mono text-[11px] ga-text-muted">
              {manifest.relationships.length} edge(s)
            </span>
          </div>

          {/* Quick BLEND -> GLB Declared Export Workflow */}
          {blendAssets.length > 0 && glbAssets.length > 0 && (
            <div
              className="flex flex-col gap-2 rounded-xl border p-3 text-xs"
              style={{
                background: 'var(--ga-info-bg)',
                borderColor: 'var(--ga-info-border)',
                color: 'var(--ga-info-text)',
              }}
            >
              <div className="font-semibold">
                {lang === 'ja'
                  ? 'Blenderソース → GLB 申告エクスポート連携'
                  : 'BLEND → GLB Declared Export Relationship'}
              </div>
              <p className="text-[11px] opacity-85">
                {lang === 'ja'
                  ? 'この関係は制作者による申告であり、エクスポート工程自体を独立して数学的に証明するものではありません。'
                  : 'This relationship represents a creator declaration. It does not independently prove the export process.'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {blendAssets.slice(0, 2).map((b) =>
                  glbAssets.slice(0, 2).map((g) => (
                    <button
                      key={`${b.assetId}-${g.assetId}`}
                      type="button"
                      onClick={() => handleQuickBlendToGlb(b, g)}
                      className="ga-btn-chip"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      {b.filename} → {g.filename} (declared-export)
                    </button>
                  )),
                )}
              </div>
              {linkNotice && <div className="text-[11px] font-medium">{linkNotice}</div>}
            </div>
          )}

          {relatedEdges.length === 0 ? (
            <p className="text-xs ga-text-muted">
              {lang === 'ja'
                ? 'このアセットに関連付けられた来歴リンクはまだありません。詳細モードのワークスペースから追加できます。'
                : 'No provenance relationships linked to this asset yet. Load a source file (e.g., .blend) or open Advanced Mode to link assets.'}
            </p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {relatedEdges.map((edge, idx) => {
                const from = manifest.assets.find((a) => a.assetId === edge.fromAssetId);
                const to = manifest.assets.find((a) => a.assetId === edge.toAssetId);
                return (
                  <div
                    key={`${edge.fromAssetId}-${edge.toAssetId}-${idx}`}
                    className="flex flex-wrap items-center gap-1.5 rounded-xl border px-3 py-2 text-xs"
                    style={{ borderColor: 'var(--ga-border)' }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectAsset(edge.fromAssetId)}
                      className="font-semibold underline-offset-2 hover:underline"
                    >
                      {from?.filename ?? edge.fromAssetId}
                    </button>
                    <span
                      className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                      style={{ background: 'var(--ga-accent-soft)', color: 'var(--ga-accent)' }}
                    >
                      {edge.type}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectAsset(edge.toAssetId)}
                      className="font-semibold underline-offset-2 hover:underline"
                    >
                      {to?.filename ?? edge.toAssetId}
                    </button>
                    {edge.transformation && (
                      <span className="font-mono text-[10px] ga-text-muted">
                        [{edge.transformation}]
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {dagStatus.missingParentRefs.length > 0 && (
            <div
              className="rounded-xl border px-3 py-2 text-[11px]"
              style={{
                background: 'var(--ga-warning-bg)',
                borderColor: 'var(--ga-warning-border)',
                color: 'var(--ga-warning-text)',
              }}
            >
              {lang === 'ja'
                ? `外部/未同梱の親アセット参照が ${dagStatus.missingParentRefs.length} 件あります。`
                : `${dagStatus.missingParentRefs.length} external/missing parent asset reference(s) detected (handled gracefully).`}
            </div>
          )}
        </section>
      </div>

      {/* Section 7: Optional QR Authentication Card */}
      {authCardData && authCardArtifacts && (
        <section className="flex flex-col gap-3 rounded-2xl border p-4 ga-surface">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold">
              <QrCode className="h-4 w-4 text-[var(--ga-accent)]" />
              {lang === 'ja'
                ? 'QR認証カード（任意・元ファイル非改変）'
                : 'QR Authentication Card (Optional • Original File Unmodified)'}
            </h2>
            <button
              type="button"
              onClick={() => void handleDownloadAuthCard()}
              disabled={cardBusy}
              className="ga-btn-primary disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {cardBusy
                ? lang === 'ja'
                  ? '生成中…'
                  : 'Rendering…'
                : lang === 'ja'
                  ? '認証カードPNGを保存'
                  : 'Download PNG Card'}
            </button>
          </div>

          <div className="grid items-center gap-4 sm:grid-cols-[140px_1fr_140px]">
            <div
              className="flex h-[120px] items-center justify-center overflow-hidden rounded-xl border bg-black/20"
              style={{ borderColor: 'var(--ga-border)' }}
            >
              {previewDataUrl ? (
                <img
                  src={previewDataUrl}
                  alt={`Preview of ${sniffed.sanitizedFilename}`}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="px-2 text-center font-mono text-[11px] ga-text-muted">
                  {sniffed.fileFormat ?? 'ASSET'}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1 text-xs">
              <div className="font-semibold">{sniffed.sanitizedFilename}</div>
              <div className="font-mono text-[11px] ga-text-muted">
                Project: {authCardData.projectId} • Asset: {authCardData.assetId}
              </div>
              <div className="text-[11px] ga-text-secondary">
                {lang === 'ja' ? '制作者申告' : 'Creator Declaration'}:{' '}
                {authCardData.creatorDisplayName ? `${authCardData.creatorDisplayName} — ` : ''}
                {authCardData.creatorDeclaration}
              </div>
              <p className="mt-1 text-[11px] ga-text-muted">
                {authCardArtifacts.verificationInstructions}
              </p>
            </div>

            <div className="flex flex-col items-center gap-1">
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(authCardArtifacts.qrSvg)}`}
                alt="Local verification QR code"
                className="h-[124px] w-[124px] rounded-lg border bg-white p-1"
                style={{ borderColor: 'var(--ga-border)' }}
              />
              <span className="font-mono text-[10px] ga-text-muted">
                QR v{authCardArtifacts.qrMatrix.version} (Local)
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Section 8: Advanced Technical Details */}
      <details className="rounded-2xl border p-4 ga-surface">
        <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold">
          <span className="inline-flex items-center gap-1.5">
            <FileCode2 className="h-4 w-4 text-[var(--ga-accent)]" />
            {lang === 'ja' ? '高度な技術詳細' : 'Advanced Technical Details'}
          </span>
          <ChevronDown className="h-4 w-4 ga-text-muted" />
        </summary>

        <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--ga-border)' }}>
            <div className="mb-1 font-semibold">Manifest Canonicalization (RFC 8785 JCS)</div>
            <div className="font-mono text-[11px] ga-text-muted">
              Format: {manifest.format} v{manifest.schemaVersion}
            </div>
            <div className="mt-1 break-all font-mono text-[11px] ga-text-muted">
              Payload SHA-256: {canonicalInfo?.payloadSha256 ?? 'unavailable'}
            </div>
            <div className="mt-1 font-mono text-[11px] ga-text-muted">
              DAG Valid: {dagStatus.valid ? 'true' : 'false'} ({dagStatus.topologicalOrder.length} nodes)
            </div>
          </div>

          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--ga-border)' }}>
            <div className="mb-1 font-semibold">Sniffer & Embedded Metadata (Untrusted)</div>
            <div className="font-mono text-[11px] ga-text-muted">
              Detected MIME: {sniffed.detectedMime} | Declared: {sniffed.declaredMime || '(none)'}
            </div>
            {gltfReport && (
              <div className="mt-1 font-mono text-[11px] ga-text-muted">
                glTF Nodes: {gltfReport.nodeCount} • Meshes: {modelStats?.meshes ?? gltfReport.meshCount} •
                Materials: {modelStats?.materials.length ?? gltfReport.materialCount} •
                Animations: {modelStats?.animations.length ?? gltfReport.animationCount}
              </div>
            )}
            {gltfReport?.untrustedEmbeddedMetadata.extensionsUsed && (
              <div className="mt-1 font-mono text-[11px] ga-text-muted">
                Extensions: {gltfReport.untrustedEmbeddedMetadata.extensionsUsed.join(', ')}
              </div>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
