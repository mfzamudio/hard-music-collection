import { useMemo, useState } from 'react';
import type { RankedBucket } from '../../services/analyticsEngine';

export interface DonutSlice {
  label: string;
  count: number;
  pct: number;
  color: string;
}

const DEFAULT_PALETTE = [
  '#f59e0b', // amber-500
  '#38bdf8', // sky-400
  '#a78bfa', // violet-400
  '#34d399', // emerald-400
  '#fb7185', // rose-400
  '#fb923c', // orange-400
  '#94a3b8', // slate-400 (Other / tail)
];

/**
 * Aggregates buckets into at most `maxSlices` slices, collapsing any tail into `otherLabel`.
 */
export function buildDonutSlices(
  rows: RankedBucket[],
  options?: {
    maxSlices?: number;
    otherLabel?: string;
    palette?: string[];
  },
): DonutSlice[] {
  const maxSlices = options?.maxSlices ?? 6;
  const otherLabel = options?.otherLabel ?? 'Other';
  const palette = options?.palette ?? DEFAULT_PALETTE;

  const positive = rows.filter((r) => r.count > 0);
  if (positive.length === 0) return [];

  const total = positive.reduce((sum, r) => sum + r.count, 0);
  if (total <= 0) return [];

  let grouped: Array<{ label: string; count: number }>;
  if (positive.length > maxSlices) {
    const head = positive.slice(0, maxSlices - 1);
    const tailCount = positive.slice(maxSlices - 1).reduce((sum, r) => sum + r.count, 0);
    grouped = [...head.map((r) => ({ label: r.label, count: r.count })), { label: otherLabel, count: tailCount }];
  } else {
    grouped = positive.map((r) => ({ label: r.label, count: r.count }));
  }

  return grouped.map((entry, idx) => ({
    label: entry.label,
    count: entry.count,
    pct: Math.round((entry.count / total) * 1000) / 10,
    color: palette[idx % palette.length],
  }));
}

function polarToCartesian(cx: number, cy: number, radius: number, angleInDegrees: number) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(angleInRadians),
    y: cy + radius * Math.sin(angleInRadians),
  };
}

/**
 * Generates an SVG annular sector path between `startAngle` and `endAngle` (degrees, 0 = top).
 */
export function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = endAngle - startAngle;
  if (sweep >= 359.99) {
    // Full ring composed of two 180-degree arcs to avoid degenerate SVG arc endpoints
    const topOuter = polarToCartesian(cx, cy, outerR, 0);
    const bottomOuter = polarToCartesian(cx, cy, outerR, 180);
    const topInner = polarToCartesian(cx, cy, innerR, 0);
    const bottomInner = polarToCartesian(cx, cy, innerR, 180);
    return [
      `M ${topOuter.x.toFixed(2)} ${topOuter.y.toFixed(2)}`,
      `A ${outerR} ${outerR} 0 1 1 ${bottomOuter.x.toFixed(2)} ${bottomOuter.y.toFixed(2)}`,
      `A ${outerR} ${outerR} 0 1 1 ${topOuter.x.toFixed(2)} ${topOuter.y.toFixed(2)}`,
      `M ${topInner.x.toFixed(2)} ${topInner.y.toFixed(2)}`,
      `A ${innerR} ${innerR} 0 1 0 ${bottomInner.x.toFixed(2)} ${bottomInner.y.toFixed(2)}`,
      `A ${innerR} ${innerR} 0 1 0 ${topInner.x.toFixed(2)} ${topInner.y.toFixed(2)}`,
      'Z',
    ].join(' ');
  }

  const startOuter = polarToCartesian(cx, cy, outerR, endAngle);
  const endOuter = polarToCartesian(cx, cy, outerR, startAngle);
  const startInner = polarToCartesian(cx, cy, innerR, endAngle);
  const endInner = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArcFlag = sweep > 180 ? 1 : 0;

  return [
    `M ${startOuter.x.toFixed(2)} ${startOuter.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArcFlag} 0 ${endOuter.x.toFixed(2)} ${endOuter.y.toFixed(2)}`,
    `L ${endInner.x.toFixed(2)} ${endInner.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArcFlag} 1 ${startInner.x.toFixed(2)} ${startInner.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

interface DonutChartProps {
  slices: DonutSlice[];
  centerTotalLabel: string;
  emptyText: string;
  ariaLabel: string;
}

export function DonutChart({ slices, centerTotalLabel, emptyText, ariaLabel }: DonutChartProps) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const total = useMemo(() => slices.reduce((sum, s) => sum + s.count, 0), [slices]);

  const arcs = useMemo(() => {
    if (total <= 0) return [];
    let currentAngle = 0;
    return slices.map((slice) => {
      const sweep = (slice.count / total) * 360;
      const start = currentAngle;
      const end = currentAngle + sweep;
      currentAngle = end;
      return {
        slice,
        start,
        end,
      };
    });
  }, [slices, total]);

  if (slices.length === 0 || total <= 0) {
    return <p className="py-6 text-center text-xs text-zinc-500">{emptyText}</p>;
  }

  const safeSelected =
    selectedIndex !== null && selectedIndex < slices.length ? slices[selectedIndex] : null;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4">
      {/* Interactive SVG Donut */}
      <div className="relative h-44 w-44 shrink-0">
        <svg
          viewBox="0 0 180 180"
          role="img"
          aria-label={ariaLabel}
          className="h-full w-full overflow-visible"
        >
          {arcs.map((arc, idx) => {
            const isSelected = selectedIndex === idx;
            const outerR = isSelected ? 82 : 76;
            const innerR = 48;
            const path = describeDonutArc(90, 90, outerR, innerR, arc.start, arc.end);
            return (
              <path
                key={arc.slice.label}
                d={path}
                fill={arc.slice.color}
                stroke="var(--color-zinc-900)"
                strokeWidth={slices.length > 1 ? 2 : 0}
                opacity={selectedIndex === null || isSelected ? 1 : 0.45}
                className="cursor-pointer transition-all duration-200"
                onClick={() => setSelectedIndex((prev) => (prev === idx ? null : idx))}
              >
                <title>{`${arc.slice.label}: ${arc.slice.count} (${arc.slice.pct}%)`}</title>
              </path>
            );
          })}
        </svg>

        {/* Center Metric Readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          {safeSelected ? (
            <>
              <span className="text-lg font-bold text-zinc-100 leading-none">
                {safeSelected.pct}%
              </span>
              <span className="mt-1 max-w-[82px] truncate text-[11px] font-semibold text-zinc-300">
                {safeSelected.label}
              </span>
              <span className="font-mono text-[10px] text-zinc-400">n={safeSelected.count}</span>
            </>
          ) : (
            <>
              <span className="text-2xl font-bold text-zinc-100 leading-none">{total}</span>
              <span className="mt-1 text-[11px] text-zinc-400">{centerTotalLabel}</span>
            </>
          )}
        </div>
      </div>

      {/* Interactive Legend */}
      <div className="w-full flex-1 space-y-1.5">
        {slices.map((slice, idx) => {
          const isSelected = selectedIndex === idx;
          return (
            <button
              key={slice.label}
              type="button"
              onClick={() => setSelectedIndex((prev) => (prev === idx ? null : idx))}
              className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs transition ${
                isSelected
                  ? 'border-amber-500/60 bg-amber-500/10'
                  : 'border-transparent hover:bg-zinc-950/60'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="truncate font-medium text-zinc-200">{slice.label}</span>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                {slice.count} <span className="text-zinc-500">({slice.pct}%)</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
