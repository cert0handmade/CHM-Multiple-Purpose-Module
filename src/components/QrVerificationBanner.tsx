import { AlertTriangle, CheckCircle2, Clock, QrCode, X } from 'lucide-react';
import {
  evaluateQrAgainstLocalFile,
  type ParsedQrVerificationHash,
} from '../modules/qr/authCard';
import { StatusBadge } from './ui/Primitives';

interface QrVerificationBannerProps {
  qrData: ParsedQrVerificationHash;
  localFile?: {
    filename: string;
    sha256Hex?: string;
    byteLength: number;
  } | null;
  lang: 'ja' | 'en';
  onDismiss: () => void;
}

/**
 * Displays parsed QR verification information even BEFORE any local file is loaded,
 * and evaluates full/prefix SHA-256 + byte length locally once a file is available.
 */
export function QrVerificationBanner({
  qrData,
  localFile,
  lang,
  onDismiss,
}: QrVerificationBannerProps) {
  const evaluation = evaluateQrAgainstLocalFile(qrData, localFile);

  const outcomeBadge =
    evaluation.outcome === 'match-confirmed' ? (
      <StatusBadge
        tone="success"
        icon={<CheckCircle2 className="h-3.5 w-3.5" />}
        label={lang === 'ja' ? '一致を確認 (QRハッシュ一致)' : 'Match Confirmed (QR Hash)'}
      />
    ) : evaluation.outcome === 'mismatch-detected' ? (
      <StatusBadge
        tone="error"
        icon={<AlertTriangle className="h-3.5 w-3.5" />}
        label={lang === 'ja' ? '不一致を検出' : 'Mismatch Detected'}
      />
    ) : (
      <StatusBadge
        tone="info"
        icon={<Clock className="h-3.5 w-3.5" />}
        label={lang === 'ja' ? '未検証（ファイル未選択）' : 'Not Yet Verified'}
      />
    );

  return (
    <section
      aria-label={lang === 'ja' ? 'QRローカル照合' : 'QR Local Verification'}
      className="rounded-2xl border p-4 text-xs ga-surface"
      style={{ borderColor: 'var(--ga-border-strong)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <QrCode className="h-4 w-4 text-[var(--ga-accent)]" />
          <span className="text-sm font-bold">
            {lang === 'ja'
              ? 'QR照合データ（100% ローカル処理）'
              : 'QR Verification Record (100% Local)'}
          </span>
          {outcomeBadge}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="ga-btn-chip"
          aria-label={lang === 'ja' ? 'QR照合を閉じる' : 'Dismiss QR record'}
        >
          <X className="h-3.5 w-3.5" />
          {lang === 'ja' ? '閉じる' : 'Dismiss'}
        </button>
      </div>

      <p className="mt-2 text-xs leading-relaxed ga-text-secondary">
        {evaluation.outcome === 'match-confirmed'
          ? lang === 'ja'
            ? `選択中のファイル「${localFile?.filename}」のハッシュ値とファイルサイズがQR記録と一致しました。注意: QR一致はファイル整合性の確認であり、デジタル署名の検証や制作者本人の証明ではありません。`
            : `The selected file "${localFile?.filename}" matches the SHA-256 digest and byte size in this QR record. Note: a QR hash match checks file integrity only—it is not a verified digital signature and does not authenticate creator identity.`
          : evaluation.outcome === 'mismatch-detected'
            ? lang === 'ja'
              ? `選択中のファイル「${localFile?.filename}」はQR記録と一致しませんでした（ファイルが変更されたか、別のファイルの可能性があります）。`
              : `The selected file "${localFile?.filename}" does not match this QR record (the file may have been modified or is a different file).`
            : lang === 'ja'
              ? '原本ファイルを選択またはドロップすると、ブラウザ内でSHA-256とファイルサイズを即時照合します。'
              : 'Select or drop the original file below to compare its SHA-256 digest and byte size locally in your browser.'}
      </p>

      <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl border p-3 font-mono text-[11px] sm:grid-cols-2" style={{ borderColor: 'var(--ga-border)', background: 'var(--ga-surface-solid)' }}>
        <div>
          <span className="ga-text-muted">Project ID: </span>
          {qrData.projectId}
        </div>
        <div>
          <span className="ga-text-muted">Asset ID: </span>
          {qrData.assetId}
        </div>
        <div className="sm:col-span-2 break-all">
          <span className="ga-text-muted">
            {qrData.isFullDigest ? 'SHA-256 (Full): ' : 'SHA-256 (Legacy 32-char prefix): '}
          </span>
          {qrData.sha256}
        </div>
        <div>
          <span className="ga-text-muted">Expected Bytes: </span>
          {qrData.byteLength.toLocaleString()} B
        </div>
        <div>
          <span className="ga-text-muted">
            {lang === 'ja' ? '公開鍵認証: ' : 'Public Key Auth: '}
          </span>
          {qrData.publicKeyFingerprint
            ? `${qrData.publicKeyFingerprint} (${lang === 'ja' ? '未認証・自己申告' : 'Unauthenticated'})`
            : lang === 'ja'
              ? '含まれていません'
              : 'Not included'}
        </div>
      </div>
    </section>
  );
}
