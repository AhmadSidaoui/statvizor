import { useMemo, useState, useRef } from 'react';
import { ValueRecord } from '../api/client';
import { colorSlotFor } from '../utils/colorAssignment';
import {
  AggregationMethod,
  aggregateRecords,
  computeMonthWindowBands,
  computeWeekdayBands,
  Period,
} from '../utils/timeBuckets';
import { formatValue } from '../utils/format';
import './TimeSeriesChart.css';

export interface HighlightWindow {
  mode: 'months' | 'weekdays';
  startMonth: number; // 0 = Jan
  endMonth: number; // 0 = Jan
  weekdays: number[]; // 0 = Sun ... 6 = Sat
  color: string;
}

interface Props {
  records: ValueRecord[];
  selectedEntities: string[];
  chartType: 'line' | 'bar';
  period: Period;
  method: AggregationMethod;
  cumulative: boolean;
  groupByEntity: boolean;
  highlightWindow?: HighlightWindow | null;
}

const CHART_WIDTH = 900;
const CHART_HEIGHT = 320;
const MARGIN = { top: 16, right: 16, bottom: 32, left: 56 };

export function TimeSeriesChart({
  records,
  selectedEntities,
  chartType,
  period,
  method,
  cumulative,
  groupByEntity,
  highlightWindow,
}: Props) {
  const [showTable, setShowTable] = useState(false);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [hoveredSeries, setHoveredSeries] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const unit = records[0]?.unit ?? '';

  const { buckets, seriesNames, matrix, maxValue } = useMemo(() => {
    const data = aggregateRecords(records, selectedEntities, period, method, cumulative, groupByEntity);
    let max = 0;
    for (const b of data.buckets) {
      for (const series of data.seriesNames) {
        max = Math.max(max, data.matrix.get(series)?.get(b.key) ?? 0);
      }
    }
    return { buckets: data.buckets, seriesNames: data.seriesNames, matrix: data.matrix, maxValue: max };
  }, [records, selectedEntities, period, method, cumulative, groupByEntity]);

  const highlightBands = useMemo(() => {
    if (!highlightWindow) return [];
    return highlightWindow.mode === 'weekdays'
      ? computeWeekdayBands(buckets, highlightWindow.weekdays, period)
      : computeMonthWindowBands(buckets, highlightWindow.startMonth, highlightWindow.endMonth, period);
  }, [buckets, highlightWindow, period]);

  function valueAt(series: string, bucketKey: string): number {
    return matrix.get(series)?.get(bucketKey) ?? 0;
  }

  if (records.length === 0 || selectedEntities.length === 0) {
    return (
      <div className="viz-root">
        <div className="viz-empty">No data to show — try widening the date range or selecting a product.</div>
      </div>
    );
  }

  const plotWidth = CHART_WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = CHART_HEIGHT - MARGIN.top - MARGIN.bottom;
  const niceMax = maxValue === 0 ? 1 : maxValue * 1.1;

  const xFor = (i: number) => (buckets.length === 1 ? plotWidth / 2 : (i / (buckets.length - 1)) * plotWidth);
  const yFor = (v: number) => plotHeight - (v / niceMax) * plotHeight;

  const gridLines = 4;
  const gridValues = Array.from({ length: gridLines + 1 }, (_, i) => (niceMax / gridLines) * i);

  // Show at most ~10 x-axis labels to avoid overlap.
  const labelStride = Math.max(1, Math.ceil(buckets.length / 10));

  function handlePointerMove(e: React.PointerEvent<SVGRectElement>) {
    if (!svgRef.current || buckets.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = CHART_WIDTH / rect.width;
    const px = (e.clientX - rect.left) * scaleX - MARGIN.left;
    const ratio = buckets.length === 1 ? 0 : px / plotWidth;
    const idx = Math.round(ratio * (buckets.length - 1));
    setHoverIndex(Math.min(buckets.length - 1, Math.max(0, idx)));
  }

  const hoverBucket = hoverIndex !== null ? buckets[hoverIndex] : null;
  const tooltipRows = hoverBucket
    ? seriesNames
        .map((series) => ({ series, value: valueAt(series, hoverBucket.key), slot: colorSlotFor(series) }))
        .sort((a, b) => b.value - a.value)
    : [];

  const barGroupWidth = plotWidth / buckets.length;
  const barWidth = Math.max(2, (barGroupWidth * 0.7) / seriesNames.length);

  return (
    <div className="viz-root">
      <div style={{ position: 'relative' }}>
        <svg
          ref={svgRef}
          className="viz-chart-svg"
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          role="img"
          aria-label={`Values over time, by ${period}`}
        >
          <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
            {highlightBands.map((band) => {
              const halfStep = buckets.length > 1 ? plotWidth / (buckets.length - 1) / 2 : plotWidth / 2;
              const x1 = Math.max(0, xFor(band.startIdx) - halfStep);
              const x2 = Math.min(plotWidth, xFor(band.endIdx) + halfStep);
              return (
                <g key={band.key}>
                  <rect
                    x={x1}
                    y={0}
                    width={Math.max(0, x2 - x1)}
                    height={plotHeight}
                    fill={highlightWindow!.color}
                    className="viz-highlight-band"
                  />
                  {band.label && (
                    <text x={(x1 + x2) / 2} y={12} textAnchor="middle" className="viz-highlight-label">
                      {band.label}
                    </text>
                  )}
                </g>
              );
            })}

            {gridValues.map((v, i) => (
              <g key={i}>
                <line
                  x1={0}
                  x2={plotWidth}
                  y1={yFor(v)}
                  y2={yFor(v)}
                  className={i === 0 ? 'viz-baseline' : 'viz-gridline'}
                />
                <text x={-8} y={yFor(v)} textAnchor="end" dominantBaseline="middle" className="viz-axis-label">
                  {formatValue(v)}
                </text>
              </g>
            ))}

            {buckets.map((b, i) =>
              i % labelStride === 0 ? (
                <text key={b.key} x={xFor(i)} y={plotHeight + 20} textAnchor="middle" className="viz-axis-label">
                  {b.label}
                </text>
              ) : null,
            )}

            {chartType === 'line'
              ? seriesNames.map((series) => {
                  const slot = colorSlotFor(series);
                  const d = buckets
                    .map((b, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i)} ${yFor(valueAt(series, b.key))}`)
                    .join(' ');
                  const dimmed = hoveredSeries !== null && hoveredSeries !== series;
                  return (
                    <path
                      key={series}
                      d={d}
                      className="viz-series-line"
                      stroke={`var(--series-${slot + 1})`}
                      style={{ opacity: dimmed ? 0.2 : 1 }}
                    />
                  );
                })
              : buckets.map((b, bi) =>
                  seriesNames.map((series, ii) => {
                    const slot = colorSlotFor(series);
                    const v = valueAt(series, b.key);
                    const x = xFor(bi) - (barGroupWidth * 0.7) / 2 + ii * barWidth;
                    const h = plotHeight - yFor(v);
                    const dimmed = hoveredSeries !== null && hoveredSeries !== series;
                    return (
                      <rect
                        key={`${b.key}-${series}`}
                        x={x}
                        y={yFor(v)}
                        width={Math.max(1, barWidth - 1)}
                        height={Math.max(0, h)}
                        fill={`var(--series-${slot + 1})`}
                        className="viz-series-bar"
                        style={{ opacity: dimmed ? 0.2 : 1, animationDelay: `${ii * 30}ms` }}
                      />
                    );
                  }),
                )}

            {hoverIndex !== null && (
              <line x1={xFor(hoverIndex)} x2={xFor(hoverIndex)} y1={0} y2={plotHeight} className="viz-crosshair" />
            )}

            <rect
              x={0}
              y={0}
              width={plotWidth}
              height={plotHeight}
              className="viz-hit-layer"
              onPointerMove={handlePointerMove}
              onPointerLeave={() => setHoverIndex(null)}
            />
          </g>
        </svg>

        {hoverBucket && (
          <div
            className="viz-tooltip"
            style={{
              left: `min(${((MARGIN.left + xFor(hoverIndex!)) / CHART_WIDTH) * 100}%, calc(100% - 180px))`,
              top: 12,
            }}
          >
            <div className="viz-tooltip-date">{hoverBucket.label}</div>
            {tooltipRows.map((row) => (
              <div key={row.series} className="viz-tooltip-row">
                <div className="viz-tooltip-row-left">
                  <span className="viz-tooltip-key" style={{ background: `var(--series-${row.slot + 1})` }} />
                  <span className="viz-tooltip-name">{row.series}</span>
                </div>
                <span className="viz-tooltip-value">
                  {formatValue(row.value)} {unit}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {seriesNames.length > 1 && (
        <div className="viz-legend">
          {seriesNames.map((series) => {
            const slot = colorSlotFor(series);
            const dimmed = hoveredSeries !== null && hoveredSeries !== series;
            return (
              <div
                key={series}
                className={`viz-legend-item${dimmed ? ' dimmed' : ''}`}
                onMouseEnter={() => setHoveredSeries(series)}
                onMouseLeave={() => setHoveredSeries(null)}
              >
                <span
                  className={`viz-legend-swatch ${chartType === 'line' ? 'line' : ''}`}
                  style={{ background: `var(--series-${slot + 1})` }}
                />
                {series}
              </div>
            );
          })}
        </div>
      )}

      <div style={{ padding: '0 16px 12px' }}>
        <button type="button" className="btn btn-ghost" onClick={() => setShowTable((v) => !v)}>
          {showTable ? 'Hide table' : 'View as table'}
        </button>
      </div>

      {showTable && (
        <div style={{ overflowX: 'auto', padding: '0 16px 16px' }}>
          <table className="connections-table">
            <thead>
              <tr>
                <th>Period</th>
                {seriesNames.map((series) => (
                  <th key={series}>{series}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {buckets.map((b) => (
                <tr key={b.key}>
                  <td>{b.label}</td>
                  {seriesNames.map((series) => (
                    <td key={series} style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatValue(valueAt(series, b.key))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
