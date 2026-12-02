import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';

export interface D3BarDatum {
  label: string;
  value: number;
  color?: string;
  secondaryValue?: number;
  secondaryColor?: string;
  hint?: string;
}

interface D3BarChartProps {
  title: string;
  subtitle: string;
  data: D3BarDatum[];
  primaryLegend?: string;
  primaryColor?: string;
  secondaryLegend?: string;
  secondaryColor?: string;
  unit?: string;
  maxValue?: number;
  emptyMessage?: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface TooltipState {
  x: number;
  y: number;
  title: string;
  valueText: string;
  hint?: string;
}

export const D3BarChart: React.FC<D3BarChartProps> = ({
  title,
  subtitle,
  data,
  primaryLegend,
  primaryColor = '#0F766E',
  secondaryLegend,
  secondaryColor = '#94A3B8',
  unit = '',
  maxValue,
  emptyMessage = 'No role metrics available.',
  actionLabel,
  onAction,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [width, setWidth] = useState(520);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const next = Math.max(280, Math.floor(el.clientWidth));
      setWidth(next);
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const hasSecondary = data.some((d) => typeof d.secondaryValue === 'number');

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || data.length === 0) return;

    const height = 256;
    const margin = { top: 20, right: 16, bottom: 48, left: 40 };
    const innerWidth = Math.max(120, width - margin.left - margin.right);
    const innerHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const x0 = d3
      .scaleBand<string>()
      .domain(data.map((d) => d.label))
      .range([0, innerWidth])
      .paddingInner(0.28)
      .paddingOuter(0.14);

    const x1 = d3
      .scaleBand<string>()
      .domain(hasSecondary ? ['primary', 'secondary'] : ['primary'])
      .range([0, x0.bandwidth()])
      .padding(0.12);

    const computedMax =
      maxValue ??
      Math.max(
        1,
        d3.max(data, (d) => Math.max(d.value, d.secondaryValue ?? 0)) ?? 1
      );

    const y = d3.scaleLinear().domain([0, computedMax]).nice().range([innerHeight, 0]);

    // Dashed horizontal gridlines
    const yTicks = y.ticks(5);
    g.append('g')
      .selectAll('line')
      .data(yTicks)
      .join('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', (d) => y(d))
      .attr('y2', (d) => y(d))
      .attr('stroke', '#E2E8F0')
      .attr('stroke-dasharray', '3,3');

    // Y Axis
    const yAxis = d3.axisLeft(y).ticks(5).tickSize(0).tickPadding(8);
    const yAxisG = g.append('g').call(yAxis);
    yAxisG.select('.domain').remove();
    yAxisG
      .selectAll('text')
      .attr('fill', '#64748B')
      .attr('font-size', '11px')
      .attr('font-family', 'JetBrains Mono, ui-monospace, monospace');

    // X Axis
    const xAxis = d3.axisBottom(x0).tickSize(0).tickPadding(10);
    const xAxisG = g
      .append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(xAxis);
    xAxisG.select('.domain').attr('stroke', '#CBD5E1');
    xAxisG
      .selectAll('text')
      .attr('fill', '#334155')
      .attr('font-size', '11px')
      .each(function () {
        const textNode = d3.select(this);
        const raw = textNode.text();
        if (raw.length > 14 && x0.bandwidth() < 85) {
          textNode.text(`${raw.slice(0, 12)}…`);
        }
      });

    // Groups per datum
    const barGroups = g
      .selectAll('g.bar-group')
      .data(data)
      .join('g')
      .attr('class', 'bar-group')
      .attr('transform', (d) => `translate(${x0(d.label) ?? 0},0)`);

    // Primary bars
    barGroups
      .append('rect')
      .attr('x', () => (hasSecondary ? (x1('primary') ?? 0) : 0))
      .attr('width', () => (hasSecondary ? x1.bandwidth() : x0.bandwidth()))
      .attr('y', innerHeight)
      .attr('height', 0)
      .attr('rx', 3)
      .attr('fill', (d) => d.color || primaryColor)
      .style('cursor', 'pointer')
      .on('mouseenter', function (_event, d) {
        d3.select(this).attr('opacity', 0.85);
        const xPos = (x0(d.label) ?? 0) + margin.left + x0.bandwidth() / 2;
        const yPos = y(d.value) + margin.top;
        setTooltip({
          x: Math.min(width - 170, Math.max(12, xPos - 75)),
          y: Math.max(4, yPos - 44),
          title: d.label,
          valueText: `${primaryLegend ? `${primaryLegend}: ` : ''}${d.value}${unit}`,
          hint: d.hint,
        });
      })
      .on('mouseleave', function () {
        d3.select(this).attr('opacity', 1);
        setTooltip(null);
      })
      .transition()
      .duration(350)
      .attr('y', (d) => y(d.value))
      .attr('height', (d) => Math.max(0, innerHeight - y(d.value)));

    // Primary value labels
    barGroups
      .append('text')
      .attr('x', () => (hasSecondary ? (x1('primary') ?? 0) + x1.bandwidth() / 2 : x0.bandwidth() / 2))
      .attr('y', (d) => Math.max(10, y(d.value) - 5))
      .attr('text-anchor', 'middle')
      .attr('fill', '#0F172A')
      .attr('font-size', '11px')
      .attr('font-weight', '600')
      .attr('font-family', 'JetBrains Mono, ui-monospace, monospace')
      .text((d) => `${d.value}${unit}`);

    // Optional secondary grouped bars
    if (hasSecondary) {
      barGroups
        .append('rect')
        .attr('x', () => x1('secondary') ?? 0)
        .attr('width', () => x1.bandwidth())
        .attr('y', innerHeight)
        .attr('height', 0)
        .attr('rx', 3)
        .attr('fill', (d) => d.secondaryColor || secondaryColor)
        .style('cursor', 'pointer')
        .on('mouseenter', function (_event, d) {
          d3.select(this).attr('opacity', 0.85);
          const val = d.secondaryValue ?? 0;
          const xPos = (x0(d.label) ?? 0) + margin.left + x0.bandwidth() / 2;
          const yPos = y(val) + margin.top;
          setTooltip({
            x: Math.min(width - 170, Math.max(12, xPos - 75)),
            y: Math.max(4, yPos - 44),
            title: d.label,
            valueText: `${secondaryLegend ? `${secondaryLegend}: ` : ''}${val}${unit}`,
            hint: d.hint,
          });
        })
        .on('mouseleave', function () {
          d3.select(this).attr('opacity', 1);
          setTooltip(null);
        })
        .transition()
        .duration(350)
        .attr('y', (d) => y(d.secondaryValue ?? 0))
        .attr('height', (d) => Math.max(0, innerHeight - y(d.secondaryValue ?? 0)));

      barGroups
        .append('text')
        .attr('x', () => (x1('secondary') ?? 0) + x1.bandwidth() / 2)
        .attr('y', (d) => Math.max(10, y(d.secondaryValue ?? 0) - 5))
        .attr('text-anchor', 'middle')
        .attr('fill', '#475569')
        .attr('font-size', '10px')
        .attr('font-weight', '600')
        .attr('font-family', 'JetBrains Mono, ui-monospace, monospace')
        .text((d) => `${d.secondaryValue ?? 0}${unit}`);
    }
  }, [data, width, hasSecondary, primaryColor, secondaryColor, primaryLegend, secondaryLegend, unit, maxValue]);

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3.5 mb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
          >
            {actionLabel}
          </button>
        )}
      </div>

      {(primaryLegend || secondaryLegend) && (
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 mb-2">
          {primaryLegend && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: primaryColor }} />
              <span>{primaryLegend}</span>
            </span>
          )}
          {secondaryLegend && hasSecondary && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: secondaryColor }} />
              <span>{secondaryLegend}</span>
            </span>
          )}
        </div>
      )}

      <div ref={containerRef} className="relative w-full flex-1">
        {data.length === 0 ? (
          <div className="h-64 flex items-center justify-center text-xs text-slate-500">
            {emptyMessage}
          </div>
        ) : (
          <>
            <svg ref={svgRef} className="w-full h-64 block overflow-visible" />
            {tooltip && (
              <div
                className="pointer-events-none absolute z-10 bg-slate-900 text-white rounded-md px-2.5 py-1.5 shadow-md text-[11px] max-w-[200px]"
                style={{ left: tooltip.x, top: tooltip.y }}
              >
                <p className="font-semibold truncate">{tooltip.title}</p>
                <p className="font-mono text-[#2DD4BF] mt-0.5">{tooltip.valueText}</p>
                {tooltip.hint && <p className="text-slate-300 mt-0.5 leading-tight">{tooltip.hint}</p>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export interface D3DonutDatum {
  label: string;
  value: number;
  color: string;
}

interface D3DonutChartProps {
  title: string;
  subtitle: string;
  data: D3DonutDatum[];
  centerValue: string;
  centerLabel: string;
  emptyMessage?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const D3DonutChart: React.FC<D3DonutChartProps> = ({
  title,
  subtitle,
  data,
  centerValue,
  centerLabel,
  emptyMessage = 'No breakdown data available.',
  actionLabel,
  onAction,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);

  const nonZeroData = data.filter((d) => d.value > 0);
  const total = nonZeroData.reduce((sum, d) => sum + d.value, 0);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || nonZeroData.length === 0) return;

    const size = 188;
    const radius = size / 2;
    const innerRadius = 54;
    const outerRadius = 82;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${size} ${size}`).attr('width', size).attr('height', size);

    const g = svg.append('g').attr('transform', `translate(${radius},${radius})`);

    const pie = d3
      .pie<D3DonutDatum>()
      .value((d) => d.value)
      .sort(null)
      .padAngle(0.025);

    const arc = d3
      .arc<d3.PieArcDatum<D3DonutDatum>>()
      .innerRadius(innerRadius)
      .outerRadius(outerRadius)
      .cornerRadius(3);

    const arcHover = d3
      .arc<d3.PieArcDatum<D3DonutDatum>>()
      .innerRadius(innerRadius)
      .outerRadius(outerRadius + 5)
      .cornerRadius(3);

    g.selectAll('path')
      .data(pie(nonZeroData))
      .join('path')
      .attr('fill', (d) => d.data.color)
      .attr('d', arc)
      .style('cursor', 'pointer')
      .on('mouseenter', function (_event, d) {
        d3.select(this).transition().duration(140).attr('d', arcHover(d) || '');
        setHoveredLabel(d.data.label);
      })
      .on('mouseleave', function (_event, d) {
        d3.select(this).transition().duration(140).attr('d', arc(d) || '');
        setHoveredLabel(null);
      });

    g.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '-0.1em')
      .attr('fill', '#0F172A')
      .attr('font-size', '22px')
      .attr('font-weight', '600')
      .attr('font-family', 'JetBrains Mono, ui-monospace, monospace')
      .text(centerValue);

    g.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '1.35em')
      .attr('fill', '#64748B')
      .attr('font-size', '10px')
      .text(centerLabel);
  }, [nonZeroData, centerValue, centerLabel]);

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3.5 mb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
          >
            {actionLabel}
          </button>
        )}
      </div>

      {nonZeroData.length === 0 ? (
        <div className="h-56 flex items-center justify-center text-xs text-slate-500">
          {emptyMessage}
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-6 flex-1 justify-center">
          <svg ref={svgRef} className="w-[188px] h-[188px] shrink-0" />
          <div className="flex-1 w-full space-y-2.5">
            {data.map((item) => {
              const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
              const isHighlighted = hoveredLabel === item.label;
              return (
                <div
                  key={item.label}
                  className={`flex items-center justify-between text-xs px-2.5 py-1.5 rounded-md transition-colors ${
                    isHighlighted ? 'bg-slate-100' : 'bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-slate-700 truncate font-medium">{item.label}</span>
                  </div>
                  <span className="font-mono tabular-nums text-slate-900 shrink-0 ml-2">
                    {item.value} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
