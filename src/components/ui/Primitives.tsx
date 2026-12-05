import { useEffect, useState } from 'react';
import { AlertTriangle, HelpCircle, X } from 'lucide-react';

export type StatusTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export function StatusBadge({
  tone,
  icon,
  label,
}: {
  tone: StatusTone;
  icon?: React.ReactNode;
  label: string;
}) {
  const styles: Record<StatusTone, React.CSSProperties> = {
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
    neutral: {
      background: 'var(--ga-surface-solid)',
      borderColor: 'var(--ga-border)',
      color: 'var(--ga-text-secondary)',
    },
  };

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
      style={styles[tone]}
    >
      {icon}
      {label}
    </span>
  );
}

export function ProgressBar({
  value,
  max,
  label,
}: {
  value: number;
  max: number;
  label: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  return (
    <div className="w-full">
      <div className="mb-1 flex items-center justify-between text-xs ga-text-secondary">
        <span>{label}</span>
        <span className="font-mono">{pct}%</span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
        className="h-2 w-full overflow-hidden rounded-full"
        style={{ background: 'var(--ga-bg-tint)' }}
      >
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${pct}%`, background: 'var(--ga-accent)' }}
        />
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-8 text-center ga-surface"
      style={{ borderColor: 'var(--ga-border-strong)' }}
    >
      <div
        className="flex h-12 w-12 items-center justify-center rounded-2xl"
        style={{ background: 'var(--ga-accent-soft)', color: 'var(--ga-accent)' }}
      >
        {icon}
      </div>
      <div className="max-w-md">
        <h3 className="text-base font-bold">{title}</h3>
        <p className="mt-1 text-sm ga-text-muted">{description}</p>
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export function ErrorBanner({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border p-4 text-sm"
      style={{
        background: 'var(--ga-error-bg)',
        borderColor: 'var(--ga-error-border)',
        color: 'var(--ga-error-text)',
      }}
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <div className="font-semibold">{title}</div>
          <p className="mt-0.5 text-xs opacity-90">{message}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

export type ConceptTopic =
  | 'integrity'
  | 'signature'
  | 'declaration'
  | 'relationships'
  | 'manifest'
  | 'localOnly';

const CONCEPT_COPY: Record<
  ConceptTopic,
  { titleJa: string; titleEn: string; bodyJa: string; bodyEn: string }
> = {
  integrity: {
    titleJa: 'ファイルの整合性（デジタル指紋）とは？',
    titleEn: 'What is File Integrity (Digital Fingerprint)?',
    bodyJa:
      'ファイルの中身から計算される固有の文字列（SHA-256）です。1バイトでも書き換わると別の値になるため、「以前記録したファイルと同じ内容か」を確かめられます。誰が作ったかを証明するものではありません。',
    bodyEn:
      'A unique fingerprint (SHA-256) calculated from the exact bytes of a file. If even one byte changes, the fingerprint changes—so you can check whether a file has changed. It does not prove who created it.',
  },
  signature: {
    titleJa: 'デジタル署名とは？',
    titleEn: 'What is a Digital Signature?',
    bodyJa:
      '鍵の持ち主が「この記録内容に署名した」ことを数学的に確認する仕組みです。ただし、署名が有効であっても、制作工程が手描きであることや公開鍵が本人のものであることは別途確認が必要です。',
    bodyEn:
      'A mathematical check that the holder of a signing key approved a specific record. A valid signature does not by itself prove who owns that key in real life, or how the artwork was made.',
  },
  declaration: {
    titleJa: '制作者申告とは？',
    titleEn: 'What is a Creator Declaration?',
    bodyJa:
      '制作者が自分で記入した「制作方法・使用ツール・ライセンス」などの説明です。第三者が検証した事実ではなく、あくまで制作者の申告内容として表示されます。',
    bodyEn:
      'Information written by the creator describing their process, tools, or license. It is shown transparently as a self-declaration, not as independently proven fact.',
  },
  relationships: {
    titleJa: 'ファイル同士のつながりとは？',
    titleEn: 'What are Asset Relationships?',
    bodyJa:
      '元の制作ファイル（例: .blend や .psd）と書き出した画像・3Dモデルを結びつけて整理する機能です。プロジェクト内の制作の流れをわかりやすく残せます。',
    bodyEn:
      'Links connecting original source files (such as .blend or .psd) with exported images, videos, or 3D models so your project stays organized.',
  },
  manifest: {
    titleJa: 'ポータブル記録ファイル（マニフェスト）とは？',
    titleEn: 'What is a Portable Project Record (Manifest)?',
    bodyJa:
      'プロジェクト内のファイル一覧・デジタル指紋・つながりをまとめた小さなJSONファイル（.chmproj.json）です。原本ファイル自体は一切変更されません。',
    bodyEn:
      'A small JSON file (.chmproj.json) storing your file list, digital fingerprints, and connections. Your original creative files are never modified.',
  },
  localOnly: {
    titleJa: 'ローカル完結処理とは？',
    titleEn: 'What does Local-Only Processing mean?',
    bodyJa:
      '選んだ画像・動画・3Dモデル・ソースファイルはすべてお使いのブラウザ内だけで処理されます。サーバーへアップロードされることはありません。',
    bodyEn:
      'Every file you open is processed directly inside your browser on your device. Nothing is uploaded to any server.',
  },
};

export function ConceptHelp({
  topic,
  lang,
  label,
}: {
  topic: ConceptTopic;
  lang: 'ja' | 'en';
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const copy = CONCEPT_COPY[topic];
  const title = lang === 'ja' ? copy.titleJa : copy.titleEn;
  const body = lang === 'ja' ? copy.bodyJa : copy.bodyEn;

  return (
    <div className="inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[var(--ga-accent)] hover:underline"
      >
        <HelpCircle className="h-3.5 w-3.5 shrink-0" />
        {label ?? title}
      </button>
      {open && (
        <div
          className="mt-1.5 rounded-xl border p-3 text-xs leading-relaxed"
          style={{
            background: 'var(--ga-info-bg)',
            borderColor: 'var(--ga-info-border)',
            color: 'var(--ga-info-text)',
          }}
        >
          <div className="font-semibold">{title}</div>
          <p className="mt-1 opacity-90">{body}</p>
        </div>
      )}
    </div>
  );
}

export function ModalDialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-2xl border p-6 shadow-2xl"
        style={{
          background: 'var(--ga-surface-solid)',
          borderColor: 'var(--ga-border-strong)',
          color: 'var(--ga-text)',
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="ga-btn-icon"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
