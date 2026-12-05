import { useEffect, useMemo, useState } from 'react';
import {
  detectBrowserDevicePolicy,
  TIER_POLICIES,
  type PerformanceTier,
  type TierPolicy,
} from '../modules/core/deviceProfiler';

export type GallerySceneId = 'art' | 'gif' | 'audio' | 'video' | '3d';

export interface GalleryDeckItem {
  id: string;
  title: string;
  scene: GallerySceneId;
  /** Lightweight static preview URL (WebP/PNG/SVG) — never mounts live WebGL/<video> in grid */
  thumbnailUrl?: string;
  verified: boolean;
  /** Optional metadata shown only in Advance mode */
  sha256Short?: string;
  triangleCount?: number;
  byteLength?: number;
}

export interface GallerySceneTabDef {
  id: GallerySceneId;
  icon: string;
  labelJa: string;
  labelEn: string;
  emptyHintJa: string;
}

export const GALLERY_SCENE_TABS: readonly GallerySceneTabDef[] = [
  {
    id: 'art',
    icon: '🎨',
    labelJa: 'イラスト(Art)',
    labelEn: 'Art',
    emptyHintJa: '手描きイラスト（PNG / PSD / CLIP）をここにドロップ',
  },
  {
    id: 'gif',
    icon: '🎞️',
    labelJa: 'GIF',
    labelEn: 'GIF',
    emptyHintJa: 'GIFアニメーションをここにドロップ（一覧では軽量静止画で表示）',
  },
  {
    id: 'audio',
    icon: '🎵',
    labelJa: '音源',
    labelEn: 'Audio',
    emptyHintJa: '音源ファイル（WAV / MP3 / FLAC）をここにドロップ',
  },
  {
    id: 'video',
    icon: '🎬',
    labelJa: '動画',
    labelEn: 'Video',
    emptyHintJa: '動画ファイル（MP4 / WebM）をここにドロップ（単一デコーダで軽量表示）',
  },
  {
    id: '3d',
    icon: '🧊',
    labelJa: '3Dモデル',
    labelEn: '3D Models',
    emptyHintJa: '3Dモデル（GLB / glTF）をここにドロップ（低スペック時は自動カリング）',
  },
] as const;

export interface GalleryDeckProps {
  items: GalleryDeckItem[];
  initialScene?: GallerySceneId;
  mode?: 'simple' | 'advance';
  onModeChange?: (mode: 'simple' | 'advance') => void;
  onSelectItem?: (item: GalleryDeckItem) => void;
  /** Invoked whenever leaving a scene so host can dispose WebGL / revoke ObjectURLs / pause media */
  onSceneUnload?: (previousScene: GallerySceneId) => void;
  /** Optional override for deterministic testing */
  forcedTier?: PerformanceTier;
}

export function GalleryDeck({
  items,
  initialScene = 'art',
  mode: controlledMode,
  onModeChange,
  onSelectItem,
  onSceneUnload,
  forcedTier,
}: GalleryDeckProps) {
  const [activeScene, setActiveScene] = useState<GallerySceneId>(initialScene);
  const [internalMode, setInternalMode] = useState<'simple' | 'advance'>('simple');
  const [manualTier, setManualTier] = useState<PerformanceTier | null>(null);

  const mode = controlledMode ?? internalMode;
  const setMode = (next: 'simple' | 'advance') => {
    setInternalMode(next);
    onModeChange?.(next);
  };

  const autoPolicy: TierPolicy = useMemo(() => {
    if (typeof forcedTier === 'number') return TIER_POLICIES[forcedTier];
    return detectBrowserDevicePolicy();
  }, [forcedTier]);

  const activePolicy: TierPolicy =
    mode === 'advance' && manualTier !== null ? TIER_POLICIES[manualTier] : autoPolicy;

  const handleSceneChange = (nextScene: GallerySceneId) => {
    if (nextScene === activeScene) return;
    onSceneUnload?.(activeScene);
    setActiveScene(nextScene);
  };

  useEffect(() => {
    return () => {
      onSceneUnload?.(activeScene);
    };
  }, [activeScene, onSceneUnload]);

  const sceneItems = useMemo(
    () => items.filter((item) => item.scene === activeScene),
    [items, activeScene],
  );

  const activeTabDef =
    GALLERY_SCENE_TABS.find((t) => t.id === activeScene) ?? GALLERY_SCENE_TABS[0];

  return (
    <section
      aria-label="GalleryDeck"
      className="rounded-2xl border border-slate-200/80 bg-white/90 p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950/90"
    >
      {/* Top Bar: Title + Simple/Advance Mode Toggle */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            GalleryDeck
          </h2>
          {activePolicy.tier >= 2 && (
            <span
              data-testid="low-spec-badge"
              className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
            >
              ⚡ かるい表示モードで動いています
            </span>
          )}
        </div>

        <div
          role="group"
          aria-label="表示モード切替"
          className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
        >
          <button
            type="button"
            onClick={() => setMode('simple')}
            aria-pressed={mode === 'simple'}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              mode === 'simple'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            🟢 シンプル
          </button>
          <button
            type="button"
            onClick={() => setMode('advance')}
            aria-pressed={mode === 'advance'}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              mode === 'advance'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            詳細（アドバンス）
          </button>
        </div>
      </div>

      {/* 5-Scene Pull-Tabs */}
      <div
        role="tablist"
        aria-label="メディアシーン切替"
        className="mb-4 flex flex-wrap gap-1.5 border-b border-slate-200 pb-2 dark:border-slate-800"
      >
        {GALLERY_SCENE_TABS.map((tab) => {
          const count = items.filter((i) => i.scene === tab.id).length;
          const selected = tab.id === activeScene;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => handleSceneChange(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-t-lg px-3 py-1.5 text-sm font-medium transition ${
                selected
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <span>{tab.icon}</span>
              <span>{tab.labelJa}</span>
              <span className="rounded-full bg-black/15 px-1.5 py-0.2 text-xs">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Advance-only Performance & Load-Balancing Diagnostics */}
      {mode === 'advance' && (
        <div
          data-testid="advance-perf-bar"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300"
        >
          <div>
            <strong>Tier {activePolicy.tier}</strong> ({activePolicy.labelJa}) / Worker並列上限:{' '}
            {activePolicy.maxWorkerConcurrency} / WebGL:{' '}
            {activePolicy.enableWebGL ? '単一コンテキスト許可' : '無効（静的プレビュー）'} /
            小メッシュカリング閾値: {(activePolicy.smallMeshCullRatio * 100).toFixed(1)}%
          </div>
          <label className="flex items-center gap-1.5">
            <span>ティア手動切替:</span>
            <select
              aria-label="ティア手動切替"
              value={manualTier === null ? 'auto' : String(manualTier)}
              onChange={(e) =>
                setManualTier(
                  e.target.value === 'auto'
                    ? null
                    : (Number(e.target.value) as PerformanceTier),
                )
              }
              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="auto">自動判定 (Tier {autoPolicy.tier})</option>
              <option value="0">Tier 0 (Full)</option>
              <option value="1">Tier 1 (Balanced)</option>
              <option value="2">Tier 2 (Auto-Culling)</option>
              <option value="3">Tier 3 (Static Only)</option>
            </select>
          </label>
        </div>
      )}

      {/* Active Scene Grid (Static Thumbnails Only — Zero Multi-WebGL / Multi-Video Overhead) */}
      <div role="tabpanel" aria-label={activeTabDef.labelJa}>
        {sceneItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
            <div className="mb-1 text-2xl">{activeTabDef.icon}</div>
            <p>{activeTabDef.emptyHintJa}</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {sceneItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem?.(item)}
                className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition hover:border-blue-400 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex aspect-square w-full items-center justify-center bg-slate-100 dark:bg-slate-800">
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-3xl">{activeTabDef.icon}</span>
                  )}
                </div>
                <div className="p-2.5">
                  <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.title}
                  </div>
                  <div className="mt-1 text-xs">
                    {item.verified ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        ✅ 本物です
                      </span>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">未サイン</span>
                    )}
                  </div>
                  {mode === 'advance' && (
                    <div className="mt-1 truncate font-mono text-[10px] text-slate-400">
                      {item.sha256Short ? `SHA256:${item.sha256Short}` : ''}
                      {typeof item.triangleCount === 'number'
                        ? ` · ${item.triangleCount.toLocaleString()} tris`
                        : ''}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
