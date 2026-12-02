import React, { useState } from 'react';
import type { MitigationProgressPoint } from '../types/grc.ts';

interface MitigationProgressSparklineProps {
  history: MitigationProgressPoint[];
  currentAvgProgress: number;
}

export const MitigationProgressSparkline: React.FC<MitigationProgressSparklineProps> = ({
  history,
  currentAvgProgress,
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const normalizedPoints: MitigationProgressPoint[] =
    history.length >= 2
      ? history
      : history.length === 1
        ? [history[0], history[0]]
        : [
            {
              recorded_at: new Date().toISOString(),
              avg_progress_pct: currentAvgProgress,
              completed_tasks: 0,
              total_tasks: 0,
            },
            {
              recorded_at: new Date().toISOString(),
              avg_progress_pct: currentAvgProgress,
              completed_tasks: 0,
              total_tasks: 0,
            },
          ];

  const width = 240;
  const height = 44;
  const padX = 6;
  const padY = 6;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = normalizedPoints.map((pt, idx) => {
    const x =
      normalizedPoints.length === 1
        ? padX + innerW / 2
        : padX + (idx / (normalizedPoints.length - 1)) * innerW;
    const clampedPct = Math.min(100, Math.max(0, pt.avg_progress_pct));
    const y = padY + innerH - (clampedPct / 100) * innerH;
    return { x, y, pt };
  });

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const firstX = coords[0].x.toFixed(1);
  const lastX = coords[coords.length - 1].x.toFixed(1);
  const baselineY = (padY + innerH).toFixed(1);
  const areaPoints = `${firstX},${baselineY} ${linePoints} ${lastX},${baselineY}`;

  const activeIndex = hoveredIndex !== null ? hoveredIndex : coords.length - 1;
  const activePoint = coords[activeIndex]?.pt;
  const startPct = normalizedPoints[0].avg_progress_pct;
  const endPct = normalizedPoints[normalizedPoints.length - 1].avg_progress_pct;
  const delta = endPct - startPct;

  function formatShortDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  return (
    <div className="bg-slate-50/80 border border-slate-200 rounded-md px-3 py-2 space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-slate-600">
          Completion Progress Trend
        </span>
        {activePoint && (
          <span className="font-mono tabular-nums text-slate-700">
            {hoveredIndex !== null ? (
              <>
                {formatShortDate(activePoint.recorded_at)} · {activePoint.avg_progress_pct}% (
                {activePoint.completed_tasks}/{activePoint.total_tasks} done)
              </>
            ) : (
              <>
                {startPct}% → {endPct}%{' '}
                <span className={delta >= 0 ? 'text-[#0F766E]' : 'text-amber-700'}>
                  ({delta >= 0 ? `+${delta}%` : `${delta}%`})
                </span>
              </>
            )}
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-11 overflow-visible"
        role="img"
        aria-label={`Mitigation task completion trendline ending at ${endPct}%`}
        onMouseLeave={() => setHoveredIndex(null)}
      >
        {/* 100% target line & 0% baseline */}
        <line
          x1={padX}
          y1={padY}
          x2={width - padX}
          y2={padY}
          stroke="#CBD5E1"
          strokeWidth="0.75"
          strokeDasharray="2 2"
        />
        <line
          x1={padX}
          y1={padY + innerH}
          x2={width - padX}
          y2={padY + innerH}
          stroke="#CBD5E1"
          strokeWidth="0.75"
        />

        {/* Soft teal fill under sparkline */}
        <polygon points={areaPoints} fill="rgba(15, 118, 110, 0.12)" />

        {/* Sparkline path */}
        <polyline
          fill="none"
          stroke="#0F766E"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={linePoints}
        />

        {/* Interactive nodes */}
        {coords.map((c, idx) => {
          const isHovered = hoveredIndex === idx;
          const isLast = idx === coords.length - 1;
          return (
            <g key={`${c.pt.recorded_at}-${idx}`}>
              <circle
                cx={c.x}
                cy={c.y}
                r={isHovered ? 4 : isLast ? 3 : 2}
                fill={isHovered || isLast ? '#0F766E' : '#FFFFFF'}
                stroke="#0F766E"
                strokeWidth="1.5"
              />
              <circle
                cx={c.x}
                cy={c.y}
                r={8}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIndex(idx)}
                onFocus={() => setHoveredIndex(idx)}
              >
                <title>
                  {`${formatShortDate(c.pt.recorded_at)}: ${c.pt.avg_progress_pct}% (${c.pt.completed_tasks}/${c.pt.total_tasks} completed)`}
                </title>
              </circle>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
