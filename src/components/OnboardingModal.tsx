import { useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, FolderKanban, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { ModalDialog } from './ui/Primitives';

interface OnboardingModalProps {
  open: boolean;
  lang: 'ja' | 'en';
  onClose: () => void;
  onSelectGoal: (goal: 'view' | 'check' | 'organize') => void;
}

export function OnboardingModal({
  open,
  lang,
  onClose,
  onSelectGoal,
}: OnboardingModalProps) {
  const [step, setStep] = useState(0);

  const steps = [
    {
      title: lang === 'ja' ? 'CHM-MPM へようこそ' : 'Welcome to CHM-MPM',
      icon: <Sparkles className="h-6 w-6 text-[var(--ga-accent)]" />,
      body: (
        <div className="space-y-3 text-sm leading-relaxed ga-text-secondary">
          <p>
            {lang === 'ja'
              ? 'CHM Multiple Purpose Module は、写真・アニメーション・動画・3Dモデル・制作元ファイルを安全に確認し、整理できるローカル完結型ツールです。'
              : 'CHM Multiple Purpose Module helps you inspect photos, animations, videos, 3D models, and creative source files safely—right in your browser.'}
          </p>
          <p className="text-xs ga-text-muted">
            {lang === 'ja'
              ? '専門知識は不要です。必要なときだけ「詳細モード」へ切り替えられます。'
              : 'No technical background is required. You can switch to Detailed Mode whenever you want full technical controls.'}
          </p>
        </div>
      ),
    },
    {
      title: lang === 'ja' ? 'やりたいことを選べます' : 'Choose Your Goal',
      icon: <FolderKanban className="h-6 w-6 text-[var(--ga-accent)]" />,
      body: (
        <div className="space-y-2.5 text-sm">
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--ga-border)' }}>
            <div className="flex items-center gap-2 font-semibold">
              <Eye className="h-4 w-4 text-[var(--ga-accent)]" />
              {lang === 'ja' ? 'ファイルを見る' : 'View a File'}
            </div>
            <p className="mt-1 text-xs ga-text-muted">
              {lang === 'ja'
                ? '画像・GIF/APNG・動画・3Dモデルをすぐに開いてプレビューします。'
                : 'Open images, animated graphics, videos, or 3D models immediately.'}
            </p>
          </div>
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--ga-border)' }}>
            <div className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="h-4 w-4 text-[var(--ga-accent)]" />
              {lang === 'ja' ? 'ファイルを確かめる' : 'Check a File'}
            </div>
            <p className="mt-1 text-xs ga-text-muted">
              {lang === 'ja'
                ? 'ファイルが書き換わっていないか、QRや記録ファイルと照合します。'
                : 'Calculate a local fingerprint and compare it with a QR code or verification record.'}
            </p>
          </div>
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--ga-border)' }}>
            <div className="flex items-center gap-2 font-semibold">
              <FolderKanban className="h-4 w-4 text-[var(--ga-accent)]" />
              {lang === 'ja' ? 'プロジェクトを整理する' : 'Organize a Project'}
            </div>
            <p className="mt-1 text-xs ga-text-muted">
              {lang === 'ja'
                ? '元ファイルと書き出しファイルを結びつけ、ポータブルな記録を作成します。'
                : 'Group related files, connect originals with exports, and save a portable record.'}
            </p>
          </div>
        </div>
      ),
    },
    {
      title: lang === 'ja' ? '100% ローカル処理で安心' : '100% Local Processing',
      icon: <Lock className="h-6 w-6 text-[var(--ga-accent)]" />,
      body: (
        <div className="space-y-3 text-sm leading-relaxed ga-text-secondary">
          <p>
            {lang === 'ja'
              ? '開いたファイルはすべてお使いの端末（ブラウザ）の中だけで処理されます。サーバーへのアップロードやアカウント登録は一切不要です。'
              : 'Every file you select stays on your device and is processed locally in your browser. No uploads, no accounts, and no cloud services are required.'}
          </p>
          <p className="text-xs ga-text-muted">
            {lang === 'ja'
              ? '原本ファイル自体は一切書き換えられません。'
              : 'Your original files are never modified.'}
          </p>
        </div>
      ),
    },
    {
      title: lang === 'ja' ? 'さっそく始めましょう' : 'Start Using CHM-MPM',
      icon: <Sparkles className="h-6 w-6 text-[var(--ga-accent)]" />,
      body: (
        <div className="space-y-3 text-sm">
          <p className="ga-text-secondary">
            {lang === 'ja'
              ? '最初の目的を選ぶか、そのままファイル選択画面へ進めます。このガイドはいつでもヘッダーから見直せます。'
              : 'Pick a starting task below, or jump straight into the app. You can reopen this guide anytime from the header.'}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                onSelectGoal('view');
                onClose();
              }}
              className="ga-btn-secondary w-full"
            >
              {lang === 'ja' ? 'ファイルを見る' : 'View a File'}
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectGoal('check');
                onClose();
              }}
              className="ga-btn-secondary w-full"
            >
              {lang === 'ja' ? 'ファイルを確かめる' : 'Check a File'}
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectGoal('organize');
                onClose();
              }}
              className="ga-btn-secondary w-full"
            >
              {lang === 'ja' ? 'プロジェクト整理' : 'Organize'}
            </button>
          </div>
        </div>
      ),
    },
  ];

  const current = steps[step];

  return (
    <ModalDialog open={open} onClose={onClose} title={current.title}>
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
            style={{ background: 'var(--ga-accent-soft)' }}
          >
            {current.icon}
          </div>
          <div className="text-xs font-medium ga-text-muted">
            {lang === 'ja'
              ? `ステップ ${step + 1} / ${steps.length}`
              : `Step ${step + 1} of ${steps.length}`}
          </div>
        </div>

        {current.body}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4" style={{ borderColor: 'var(--ga-border)' }}>
          <button type="button" onClick={onClose} className="ga-btn-chip">
            {lang === 'ja' ? 'スキップ' : 'Skip'}
          </button>

          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="ga-btn-chip"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {lang === 'ja' ? '戻る' : 'Back'}
              </button>
            )}
            {step < steps.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
                className="ga-btn-primary"
              >
                {lang === 'ja' ? '次へ' : 'Next'}
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button type="button" onClick={onClose} className="ga-btn-primary">
                {lang === 'ja' ? '始める' : 'Get Started'}
              </button>
            )}
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
