import { useMemo } from 'react';
import { AlertTriangle, GitBranch } from 'lucide-react';
import {
  validateAssetDag,
  type AssetNode,
  type AssetRelationshipEdge,
} from '../modules/graph/dag';
import { StatusBadge } from './ui/Primitives';

interface DagGraphVisualizerProps {
  assets: readonly AssetNode[];
  relationships: readonly AssetRelationshipEdge[];
  selectedAssetId: string | null;
  onSelectAsset: (assetId: string) => void;
  lang: 'ja' | 'en';
}

interface PositionedNode {
  asset: AssetNode;
  layer: number;
  x: number;
  y: number;
}

const NODE_W = 190;
const NODE_H = 56;
const COL_GAP = 72;
const ROW_GAP = 24;
const PAD = 24;

/**
 * Interactive SVG DAG visualizer with topological layered layout, keyboard-accessible
 * node buttons, cycle/missing-parent diagnostics, and an accessible structured list.
 */
export function DagGraphVisualizer({
  assets,
  relationships,
  selectedAssetId,
  onSelectAsset,
  lang,
}: DagGraphVisualizerProps) {
  const dag = useMemo(() => validateAssetDag(assets, relationships), [assets, relationships]);

  const layout = useMemo(() => {
    const byId = new Map<string, AssetNode>();
    for (const a of assets) byId.set(a.assetId, a);

    // Compute topological depth (layer) for each node
    const depth = new Map<string, number>();
    for (const id of dag.topologicalOrder) depth.set(id, 0);
    for (const a of assets) {
      if (!depth.has(a.assetId)) depth.set(a.assetId, 0);
    }

    for (const id of dag.topologicalOrder) {
      const d = depth.get(id) ?? 0;
      for (const e of relationships) {
        if (e.fromAssetId === id) {
          depth.set(e.toAssetId, Math.max(depth.get(e.toAssetId) ?? 0, d + 1));
        }
      }
    }

    const columns = new Map<number, AssetNode[]>();
    for (const a of assets) {
      const col = depth.get(a.assetId) ?? 0;
      const list = columns.get(col) ?? [];
      list.push(a);
      columns.set(col, list);
    }

    const maxCol = Math.max(0, ...Array.from(columns.keys()));
    const maxRows = Math.max(1, ...Array.from(columns.values()).map((c) => c.length));

    const nodes: PositionedNode[] = [];
    const posMap = new Map<string, PositionedNode>();
    for (let c = 0; c <= maxCol; c++) {
      const list = columns.get(c) ?? [];
      list.forEach((asset, rowIdx) => {
        const node: PositionedNode = {
          asset,
          layer: c,
          x: PAD + c * (NODE_W + COL_GAP),
          y: PAD + rowIdx * (NODE_H + ROW_GAP),
        };
        nodes.push(node);
        posMap.set(asset.assetId, node);
      });
    }

    const width = Math.max(420, PAD * 2 + (maxCol + 1) * NODE_W + maxCol * COL_GAP);
    const height = Math.max(140, PAD * 2 + maxRows * NODE_H + (maxRows - 1) * ROW_GAP);

    return { nodes, posMap, width, height };
  }, [assets, relationships, dag.topologicalOrder]);

  if (assets.length === 0) {
    return null;
  }

  return (
    <section
      aria-label={lang === 'ja' ? 'インタラクティブ資産関係グラフ' : 'Interactive Asset Relationship Graph'}
      className="flex flex-col gap-3 rounded-2xl border p-4 ga-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-[var(--ga-accent)]" />
          <h2 className="text-sm font-bold">
            {lang === 'ja' ? '関係グラフ可視化 (DAG)' : 'Relationship Graph Visualization (DAG)'}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            tone={dag.valid ? 'success' : 'error'}
            label={
              dag.valid
                ? lang === 'ja'
                  ? 'DAG 正常（循環なし）'
                  : 'Valid DAG (Acyclic)'
                : lang === 'ja'
                  ? 'グラフエラーあり'
                  : 'Graph Error'
            }
          />
          {dag.missingParentRefs.length > 0 && (
            <StatusBadge
              tone="warning"
              icon={<AlertTriangle className="h-3.5 w-3.5" />}
              label={
                lang === 'ja'
                  ? `外部/欠損親参照: ${dag.missingParentRefs.length}件`
                  : `Missing parent refs: ${dag.missingParentRefs.length}`
              }
            />
          )}
        </div>
      </div>

      {/* Interactive SVG DAG */}
      <div
        className="w-full overflow-x-auto rounded-xl border p-2"
        style={{ borderColor: 'var(--ga-border)', background: 'var(--ga-surface-solid)' }}
      >
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="img"
          aria-label={
            lang === 'ja'
              ? `${assets.length}個の資産と${relationships.length}本の関係線を含むDAGグラフ`
              : `DAG graph with ${assets.length} assets and ${relationships.length} relationships`
          }
          className="block"
        >
          <defs>
            <marker
              id="chm-dag-arrow"
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
            >
              <path d="M0,0 L8,4 L0,8 Z" fill="var(--ga-accent)" />
            </marker>
          </defs>

          {/* Directed Edges */}
          {relationships.map((edge, idx) => {
            const from = layout.posMap.get(edge.fromAssetId);
            const to = layout.posMap.get(edge.toAssetId);
            if (!from || !to) return null;
            const x1 = from.x + NODE_W;
            const y1 = from.y + NODE_H / 2;
            const x2 = to.x;
            const y2 = to.y + NODE_H / 2;
            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2;
            const path = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
            return (
              <g key={`${edge.fromAssetId}-${edge.toAssetId}-${idx}`}>
                <path
                  d={path}
                  fill="none"
                  stroke="var(--ga-accent)"
                  strokeWidth="2"
                  strokeOpacity="0.75"
                  markerEnd="url(#chm-dag-arrow)"
                />
                <text
                  x={midX}
                  y={midY - 6}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--ga-text-muted)"
                  fontFamily="ui-monospace, monospace"
                >
                  {edge.type}
                </text>
              </g>
            );
          })}

          {/* Asset Nodes */}
          {layout.nodes.map(({ asset, x, y }) => {
            const selected = asset.assetId === selectedAssetId;
            return (
              <g
                key={asset.assetId}
                transform={`translate(${x}, ${y})`}
                onClick={() => onSelectAsset(asset.assetId)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectAsset(asset.assetId);
                  }
                }}
                tabIndex={0}
                role="button"
                aria-label={`${asset.filename} (${asset.mediaKind})`}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx="12"
                  fill={selected ? 'var(--ga-accent-soft)' : 'var(--ga-bg-tint)'}
                  stroke={selected ? 'var(--ga-accent)' : 'var(--ga-border-strong)'}
                  strokeWidth={selected ? '2' : '1.25'}
                />
                <text
                  x="12"
                  y="23"
                  fontSize="12"
                  fontWeight="700"
                  fill="var(--ga-text)"
                >
                  {asset.filename.length > 22 ? `${asset.filename.slice(0, 20)}…` : asset.filename}
                </text>
                <text
                  x="12"
                  y="41"
                  fontSize="10"
                  fill="var(--ga-text-muted)"
                  fontFamily="ui-monospace, monospace"
                >
                  {asset.fileFormat || asset.mediaKind} • {asset.sha256.slice(0, 10)}…
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Accessible Structured List Representation (never rely on visual graph alone) */}
      <details className="text-xs">
        <summary className="cursor-pointer font-semibold ga-text-secondary">
          {lang === 'ja'
            ? 'アクセシブルな構造化リスト表示'
            : 'Accessible Structured List View'}
        </summary>
        <ul className="mt-2 space-y-1.5 pl-4 list-disc ga-text-secondary">
          {dag.topologicalOrder.map((id) => {
            const node = assets.find((a) => a.assetId === id);
            if (!node) return null;
            const outgoing = relationships.filter((e) => e.fromAssetId === id);
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => onSelectAsset(id)}
                  className="font-semibold underline hover:text-[var(--ga-accent)]"
                >
                  {node.filename}
                </button>{' '}
                <span className="font-mono text-[11px] ga-text-muted">({node.assetId})</span>
                {outgoing.length > 0 && (
                  <span>
                    {' → '}
                    {outgoing
                      .map((e) => {
                        const target = assets.find((a) => a.assetId === e.toAssetId)?.filename ?? e.toAssetId;
                        return `[${e.type}] ${target}`;
                      })
                      .join(', ')}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </details>
    </section>
  );
}
