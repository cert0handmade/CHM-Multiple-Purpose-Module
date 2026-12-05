import { useState } from 'react';
import {
  Download,
  GitBranch,
  Info,
  Link2,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { standaloneChmReadOnlyAdapter } from '../modules/chm-adapter/adapter';
import type { ChmVerificationResult } from '../modules/chm-adapter/adapter';
import { MPM_RESOURCE_BUDGET } from '../modules/core/resourceBudget';
import { clearWorkspaceStorage, saveWorkspaceDraft } from '../modules/core/workspaceStorage';
import { canAddRelationshipEdge, RELATIONSHIP_TYPES } from '../modules/graph/dag';
import type { AssetNode, AssetRelationshipEdge, RelationshipType } from '../modules/graph/dag';
import {
  finalizeUnsignedManifest,
  parseAndVerifyManifest,
} from '../modules/manifest/manifest';
import type { ChmMpmManifestV1, ManifestVerificationResult } from '../modules/manifest/manifest';

interface RelationshipWorkspacePanelProps {
  manifest: ChmMpmManifestV1;
  onChangeManifest: (next: ChmMpmManifestV1) => void;
  selectedAssetId: string | null;
  onSelectAsset: (assetId: string) => void;
  chmResult: ChmVerificationResult | null;
  onChmResult: (res: ChmVerificationResult | null) => void;
  onManifestVerified?: (res: ManifestVerificationResult | null) => void;
  lang: 'ja' | 'en';
}

export function RelationshipWorkspacePanel({
  manifest,
  onChangeManifest,
  selectedAssetId,
  onSelectAsset,
  chmResult,
  onChmResult,
  onManifestVerified,
  lang,
}: RelationshipWorkspacePanelProps) {
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [relType, setRelType] = useState<RelationshipType>('exported-as');
  const [relNote, setRelNote] = useState('');
  const [edgeError, setEdgeError] = useState<string | null>(null);
  const [proofInput, setProofInput] = useState('');
  const [manifestVerify, setManifestVerify] = useState<ManifestVerificationResult | null>(null);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);

  const handleAddEdge = () => {
    setEdgeError(null);
    if (!fromId || !toId) {
      setEdgeError(lang === 'ja' ? '両方のアセットを選択してください。' : 'Select both source and target assets.');
      return;
    }
    const candidate: AssetRelationshipEdge = {
      fromAssetId: fromId,
      toAssetId: toId,
      type: relType,
      note: relNote.trim() || undefined,
    };
    const check = canAddRelationshipEdge(manifest.assets, manifest.relationships, candidate);
    if (!check.ok) {
      setEdgeError(check.reason ?? 'Invalid relationship edge.');
      return;
    }
    onChangeManifest({
      ...manifest,
      relationships: [...manifest.relationships, candidate],
    });
    setRelNote('');
  };

  const handleRemoveEdge = (idx: number) => {
    onChangeManifest({
      ...manifest,
      relationships: manifest.relationships.filter((_, i) => i !== idx),
    });
  };

  const handleExportManifest = () => {
    const finalized = finalizeUnsignedManifest(manifest);
    const json = JSON.stringify(finalized, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `provenance-${manifest.manifestId.slice(0, 8)}.chmproj.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportManifestFile = async (file: File) => {
    if (file.size > MPM_RESOURCE_BUDGET.manifestMaxFileBytes) {
      const failed: ManifestVerificationResult = {
        status: 'invalid-schema',
        errors: [
          lang === 'ja'
            ? `マニフェストサイズが上限（${Math.round(MPM_RESOURCE_BUDGET.manifestMaxFileBytes / (1024 * 1024))} MiB）を超えています。`
            : `Manifest exceeds maximum safe size (${Math.round(MPM_RESOURCE_BUDGET.manifestMaxFileBytes / (1024 * 1024))} MiB).`,
        ],
        warnings: [],
      };
      setManifestVerify(failed);
      onManifestVerified?.(failed);
      return;
    }
    const text = await file.text();
    const result = await parseAndVerifyManifest(text);
    setManifestVerify(result);
    onManifestVerified?.(result);
    if (result.manifest) {
      onChangeManifest(result.manifest);
    }
  };

  const handleVerifyChmProof = async () => {
    if (!proofInput.trim()) return;
    const localFiles = manifest.assets.map((a) => ({
      name: a.filename,
      sha256Hex: a.sha256,
      byteLength: a.byteLength,
    }));
    const res = await standaloneChmReadOnlyAdapter.verifyProof(proofInput, { localFiles });
    onChmResult(res);
    if (res.proofSha256Hex && res.protocolVersion) {
      const exists = (manifest.chmProofRefs ?? []).some((r) => r.proofSha256 === res.proofSha256Hex);
      if (!exists) {
        onChangeManifest({
          ...manifest,
          chmProofRefs: [
            ...(manifest.chmProofRefs ?? []),
            {
              protocol: `chm-cbor-v${res.protocolVersion}`,
              proofSha256: res.proofSha256Hex,
              artworkId: res.artworkId,
            },
          ],
        });
      }
    }
  };

  const handleSaveLocal = async () => {
    await saveWorkspaceDraft(manifest);
    setStorageNotice(
      lang === 'ja'
        ? 'ワークスペース下書きを専用 IndexedDB (chm-mpm-workspace-v1) に保存しました。'
        : 'Saved metadata draft to isolated IndexedDB (chm-mpm-workspace-v1).',
    );
  };

  const handleClearLocal = async () => {
    await clearWorkspaceStorage();
    setStorageNotice(
      lang === 'ja' ? 'ローカル保存データを消去しました。' : 'Cleared local workspace storage.',
    );
  };

  const assetName = (id: string) =>
    manifest.assets.find((a) => a.assetId === id)?.filename ?? id;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Assets & Relationships DAG */}
      <section className="flex flex-col gap-3 rounded-2xl border p-4 ga-surface">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <GitBranch className="h-4 w-4 text-[var(--ga-accent)]" />
            {lang === 'ja' ? '資産関係グラフ (DAG・制作者自己申告)' : 'Asset Relationship DAG (Creator-Declared)'}
          </h2>
          <span
            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
            style={{
              background: 'var(--ga-info-bg)',
              borderColor: 'var(--ga-info-border)',
              color: 'var(--ga-info-text)',
            }}
          >
            <Info className="h-3 w-3" /> {manifest.assets.length} assets • {manifest.relationships.length} edges
          </span>
        </div>

        {/* Asset List */}
        <div className="flex flex-col gap-1.5">
          {manifest.assets.length === 0 ? (
            <p className="text-xs ga-text-muted">
              {lang === 'ja'
                ? '複数ファイルをドロップするとここに資産ノードが追加されます（例: .blend → .glb → .png）。'
                : 'Drop multiple files (e.g., .blend, .glb, .png) to build a provenance relationship graph.'}
            </p>
          ) : (
            manifest.assets.map((asset: AssetNode) => (
              <button
                key={asset.assetId}
                type="button"
                onClick={() => onSelectAsset(asset.assetId)}
                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                  selectedAssetId === asset.assetId ? 'ga-btn-chip-active' : 'ga-input'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold">{asset.filename}</div>
                  <div className="truncate font-mono text-[10px] ga-text-muted">
                    {asset.mediaKind} • {asset.sha256.slice(0, 16)}…
                  </div>
                </div>
                <span className="ml-2 shrink-0 font-mono text-[10px] ga-text-muted">
                  {(asset.byteLength / 1024).toFixed(0)} KiB
                </span>
              </button>
            ))
          )}
        </div>

        {/* Add Edge Form */}
        {manifest.assets.length >= 2 && (
          <div className="flex flex-col gap-2 rounded-xl border p-3" style={{ borderColor: 'var(--ga-border)' }}>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select
                value={fromId}
                onChange={(e) => setFromId(e.target.value)}
                className="rounded-lg border px-2 py-1.5 text-xs ga-input"
                aria-label="From asset"
              >
                <option value="">{lang === 'ja' ? '元アセットを選択' : 'From asset…'}</option>
                {manifest.assets.map((a) => (
                  <option key={a.assetId} value={a.assetId}>
                    {a.filename}
                  </option>
                ))}
              </select>

              <select
                value={relType}
                onChange={(e) => setRelType(e.target.value as RelationshipType)}
                className="rounded-lg border px-2 py-1.5 text-xs ga-input"
                aria-label="Relationship type"
              >
                {RELATIONSHIP_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>

              <select
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                className="rounded-lg border px-2 py-1.5 text-xs ga-input"
                aria-label="Target asset"
              >
                <option value="">{lang === 'ja' ? '先アセットを選択' : 'To asset…'}</option>
                {manifest.assets.map((a) => (
                  <option key={a.assetId} value={a.assetId}>
                    {a.filename}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={relNote}
                onChange={(e) => setRelNote(e.target.value)}
                placeholder={lang === 'ja' ? '任意の補足メモ（例: Blender 4.2 Cycles 出力）' : 'Optional note (e.g., Cycles export)'}
                className="flex-1 rounded-lg border px-2.5 py-1.5 text-xs ga-input"
              />
              <button type="button" onClick={handleAddEdge} className="ga-btn-primary">
                <Plus className="h-3.5 w-3.5" /> {lang === 'ja' ? '関連追加' : 'Link'}
              </button>
            </div>
            {edgeError && (
              <p className="text-xs" style={{ color: 'var(--ga-error-text)' }}>
                {edgeError}
              </p>
            )}
          </div>
        )}

        {/* Accessible Edge List */}
        {manifest.relationships.length > 0 && (
          <ul className="flex flex-col gap-1.5 text-xs">
            {manifest.relationships.map((edge, idx) => (
              <li
                key={`${edge.fromAssetId}-${edge.type}-${edge.toAssetId}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                style={{ borderColor: 'var(--ga-border)' }}
              >
                <div className="min-w-0">
                  <span className="font-semibold">{assetName(edge.fromAssetId)}</span>{' '}
                  <span className="rounded bg-[var(--ga-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ga-accent)]">
                    {edge.type}
                  </span>{' '}
                  <span className="font-semibold">{assetName(edge.toAssetId)}</span>
                  {edge.note && <div className="text-[11px] ga-text-muted">{edge.note}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveEdge(idx)}
                  className="ga-btn-icon"
                  aria-label="Remove relationship"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Provenance Manifest, CHM Verification & Export */}
      <section className="flex flex-col gap-3 rounded-2xl border p-4 ga-surface">
        <h2 className="flex items-center gap-2 text-sm font-bold">
          <ShieldCheck className="h-4 w-4 text-[var(--ga-accent)]" />
          {lang === 'ja' ? 'CHM証明検証 & マニフェスト入出力' : 'CHM Proof Verification & Manifest Export'}
        </h2>

        {/* Creator Declaration (explicitly labeled self-declared) */}
        <div className="flex flex-col gap-2 rounded-xl border p-3" style={{ borderColor: 'var(--ga-border)' }}>
          <div className="text-xs font-semibold ga-text-secondary">
            {lang === 'ja' ? '制作者の自己申告メタデータ（暗号学的証明ではありません）' : 'Creator-Declared Workflow Metadata (Self-Declared)'}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={manifest.declaration?.creationMethod ?? ''}
              onChange={(e) =>
                onChangeManifest({
                  ...manifest,
                  declaration: { ...manifest.declaration, creationMethod: e.target.value },
                })
              }
              placeholder="Creation method (e.g., human-authored)"
              className="rounded-lg border px-2.5 py-1.5 text-xs ga-input"
            />
            <input
              type="text"
              value={(manifest.declaration?.software ?? []).join(', ')}
              onChange={(e) =>
                onChangeManifest({
                  ...manifest,
                  declaration: {
                    ...manifest.declaration,
                    software: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                })
              }
              placeholder="Software (e.g., Blender 4.2, Krita)"
              className="rounded-lg border px-2.5 py-1.5 text-xs ga-input"
            />
          </div>
          <textarea
            rows={2}
            value={manifest.declaration?.notes ?? ''}
            onChange={(e) =>
              onChangeManifest({
                ...manifest,
                declaration: { ...manifest.declaration, notes: e.target.value },
              })
            }
            placeholder={lang === 'ja' ? '任意の制作メモ…' : 'Optional workflow notes…'}
            className="rounded-lg border px-2.5 py-1.5 text-xs ga-input"
          />
        </div>

        {/* Optional Read-Only CHM Core Proof Verifier */}
        <div className="flex flex-col gap-2 rounded-xl border p-3" style={{ borderColor: 'var(--ga-border)' }}>
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <Link2 className="h-3.5 w-3.5 text-[var(--ga-accent)]" />
            {lang === 'ja'
              ? 'Certified Handmade 証明の読み取り専用検証 (.chproof.json / #proof=)'
              : 'Verify Certified Handmade Proof (Read-Only, Zero Private Keys)'}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={proofInput}
              onChange={(e) => setProofInput(e.target.value)}
              placeholder="#proof=... or paste .chproof.json content"
              className="flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-xs ga-input"
            />
            <button type="button" onClick={() => void handleVerifyChmProof()} className="ga-btn-primary">
              {lang === 'ja' ? '検証' : 'Verify'}
            </button>
          </div>
          {chmResult && (
            <div
              className="rounded-xl border p-2.5 text-xs"
              style={{
                background:
                  chmResult.status === 'verified' || chmResult.status === 'signature-valid-file-not-provided'
                    ? 'var(--ga-success-bg)'
                    : 'var(--ga-warning-bg)',
                borderColor:
                  chmResult.status === 'verified' || chmResult.status === 'signature-valid-file-not-provided'
                    ? 'var(--ga-success-border)'
                    : 'var(--ga-warning-border)',
                color:
                  chmResult.status === 'verified' || chmResult.status === 'signature-valid-file-not-provided'
                    ? 'var(--ga-success-text)'
                    : 'var(--ga-warning-text)',
              }}
            >
              <div className="font-semibold">{chmResult.detail}</div>
              {chmResult.publicKey && (
                <div className="mt-1 font-mono text-[11px]">
                  Key Fingerprint: {chmResult.publicKey.fingerprintShort}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Export / Import / Opt-In Local Storage */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportManifest}
            disabled={manifest.assets.length === 0}
            className="ga-btn-primary disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {lang === 'ja' ? '.chmproj.json 出力' : 'Export .chmproj.json'}
          </button>

          <label className="ga-btn-chip cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            {lang === 'ja' ? 'マニフェスト読込・検証' : 'Import & Verify .chmproj.json'}
            <input
              type="file"
              accept=".json,.chmproj.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportManifestFile(f);
                e.currentTarget.value = '';
              }}
            />
          </label>

          <button type="button" onClick={() => void handleSaveLocal()} className="ga-btn-chip">
            <Save className="h-3.5 w-3.5" /> {lang === 'ja' ? '下書き保存' : 'Save Draft'}
          </button>

          <button type="button" onClick={() => void handleClearLocal()} className="ga-btn-chip">
            <Trash2 className="h-3.5 w-3.5" /> {lang === 'ja' ? 'ローカル消去' : 'Clear Local'}
          </button>
        </div>

        {manifestVerify && (
          <div
            className="rounded-xl border p-2.5 text-xs"
            style={{
              background:
                manifestVerify.status === 'signed-verified'
                  ? 'var(--ga-success-bg)'
                  : manifestVerify.status === 'unsigned-valid'
                    ? 'var(--ga-info-bg)'
                    : 'var(--ga-error-bg)',
              borderColor:
                manifestVerify.status === 'signed-verified'
                  ? 'var(--ga-success-border)'
                  : manifestVerify.status === 'unsigned-valid'
                    ? 'var(--ga-info-border)'
                    : 'var(--ga-error-border)',
            }}
          >
            <div className="font-semibold">
              Manifest Status: <code>{manifestVerify.status}</code>
            </div>
            {manifestVerify.verifiedFingerprint && (
              <div className="font-mono text-[11px]">Verified Key: {manifestVerify.verifiedFingerprint}</div>
            )}
            {manifestVerify.errors.map((e, i) => (
              <div key={i}>{e}</div>
            ))}
            {manifestVerify.warnings.map((w, i) => (
              <div key={i} className="opacity-85">
                {w}
              </div>
            ))}
          </div>
        )}

        {storageNotice && <p className="text-xs ga-text-muted">{storageNotice}</p>}
      </section>
    </div>
  );
}
