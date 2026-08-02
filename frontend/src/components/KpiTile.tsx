import { ReactNode, useEffect, useRef, useState } from 'react';
import { InfoTooltip } from './InfoTooltip';
import { DeltaBadge } from './DeltaBadge';
import { formatValue } from '../utils/format';

function useCountUp(target: number, durationMs = 700) {
  const [value, setValue] = useState(0);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    startRef.current = null;
    let frame: number;
    function tick(timestamp: number) {
      if (startRef.current === null) startRef.current = timestamp;
      const progress = Math.min(1, (timestamp - startRef.current) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(eased * target);
      if (progress < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);

  return value;
}

interface Props {
  label: string;
  value: number;
  unit?: string | null;
  delta?: number | null;
  icon: string;
  info: ReactNode;
  onClick?: () => void;
  // Overrides the default K/M-abbreviated formatValue — e.g. a percentage
  // tile (margin) wants one decimal place, not formatValue's count-style rounding.
  format?: (value: number) => string;
}

// Shared between the Financial and Inventory dashboards — same "count up on
// mount, show a period delta if there is one" tile, just fed different data.
export function KpiTile({ label, value, unit, delta = null, icon, info, onClick, format = formatValue }: Props) {
  const animated = useCountUp(value);
  return (
    <div
      className={`card kpi-tile${onClick ? ' kpi-tile-clickable' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <InfoTooltip title={label}>{info}</InfoTooltip>
      <div className="kpi-tile-icon">{icon}</div>
      <div className="kpi-tile-label">{label}</div>
      <div className="kpi-tile-value">
        {format(animated)}
        {unit && <span className="kpi-tile-unit">{unit}</span>}
      </div>
      <DeltaBadge pct={delta} />
    </div>
  );
}
