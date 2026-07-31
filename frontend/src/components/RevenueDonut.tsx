import { useMemo, useState } from 'react';
import { colorSlotFor } from '../utils/colorAssignment';
import { formatValue } from '../utils/format';
// Pulled in for its .viz-root token definitions (--series-1..8, --surface-1,
// --text-primary, both themes) — the same categorical palette TimeSeriesChart
// uses, so a product gets the same color in both places.
import './TimeSeriesChart.css';
import './RevenueDonut.css';

interface DonutDatum {
  id: string;
  label: string;
  value: number;
}

interface Props {
  data: DonutDatum[];
  currency: string | null;
}

const SIZE = 160;
const CENTER = SIZE / 2;
const OUTER_R = 62;
const INNER_R = 36;
const MAX_SLICES = 5;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function donutSlicePath(startAngle: number, endAngle: number) {
  // A full-circle slice (a single product with 100% share) can't be drawn as
  // one arc (start === end), so nudge it a hair short of 360.
  const sweep = Math.min(endAngle - startAngle, 359.99);
  const end = startAngle + sweep;
  const largeArc = sweep > 180 ? 1 : 0;
  const startOuter = polarToCartesian(CENTER, CENTER, OUTER_R, startAngle);
  const endOuter = polarToCartesian(CENTER, CENTER, OUTER_R, end);
  const startInner = polarToCartesian(CENTER, CENTER, INNER_R, end);
  const endInner = polarToCartesian(CENTER, CENTER, INNER_R, startAngle);
  return [
    `M ${startOuter.x} ${startOuter.y}`,
    `A ${OUTER_R} ${OUTER_R} 0 ${largeArc} 1 ${endOuter.x} ${endOuter.y}`,
    `L ${startInner.x} ${startInner.y}`,
    `A ${INNER_R} ${INNER_R} 0 ${largeArc} 0 ${endInner.x} ${endInner.y}`,
    'Z',
  ].join(' ');
}

export function RevenueDonut({ data, currency }: Props) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const slices = useMemo(() => {
    const sorted = [...data].sort((a, b) => b.value - a.value);
    const top = sorted.slice(0, MAX_SLICES);
    const rest = sorted.slice(MAX_SLICES);
    const otherValue = rest.reduce((sum, d) => sum + d.value, 0);
    // Keyed by label (product name), matching TimeSeriesChart's colorSlotFor
    // usage — entityId would be a UUID, giving this chart its own arbitrary
    // colors instead of the same product reading as the same color everywhere.
    const withOther: (DonutDatum & { color: string })[] = top.map((d) => ({
      ...d,
      color: `var(--series-${colorSlotFor(d.label) + 1})`,
    }));
    if (otherValue > 0) {
      withOther.push({ id: '__other__', label: 'Other', value: otherValue, color: 'var(--baseline)' });
    }

    const total = withOther.reduce((sum, d) => sum + d.value, 0) || 1;
    let cursor = -90;
    return withOther.map((d) => {
      const fraction = d.value / total;
      const startAngle = cursor;
      const endAngle = cursor + fraction * 360;
      cursor = endAngle;
      return { ...d, fraction, startAngle, endAngle, path: donutSlicePath(startAngle, endAngle) };
    });
  }, [data]);

  const total = slices.reduce((sum, s) => sum + s.value, 0) || 1;
  const hovered = slices.find((s) => s.id === hoveredId) ?? null;

  return (
    <div className="viz-root donut-root">
      <div className="donut-chart-wrap">
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label="Revenue share by product">
          {slices.map((s) => (
            <path
              key={s.id}
              d={s.path}
              fill={s.color}
              stroke="var(--surface-1)"
              strokeWidth={2}
              className="donut-slice"
              style={{ opacity: hoveredId && hoveredId !== s.id ? 0.35 : 1 }}
              onMouseEnter={() => setHoveredId(s.id)}
              onMouseLeave={() => setHoveredId(null)}
            />
          ))}
        </svg>
        {hovered && (
          <div className="donut-tooltip">
            <div className="donut-tooltip-label">{hovered.label}</div>
            <div className="donut-tooltip-value">
              {formatValue(hovered.value)}
              {currency ? ` ${currency}` : ''} · {(hovered.fraction * 100).toFixed(1)}%
            </div>
          </div>
        )}
      </div>

      <div className="donut-legend">
        {slices.map((s) => (
          <div
            key={s.id}
            className={`donut-legend-row${hoveredId && hoveredId !== s.id ? ' dimmed' : ''}`}
            onMouseEnter={() => setHoveredId(s.id)}
            onMouseLeave={() => setHoveredId(null)}
          >
            <span className="donut-legend-swatch" style={{ background: s.color }} />
            <span className="donut-legend-label">{s.label}</span>
            <span className="donut-legend-pct">{((s.value / total) * 100).toFixed(0)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}
