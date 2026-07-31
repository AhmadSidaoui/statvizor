import './Sparkline.css';

interface Props {
  values: number[];
  width?: number;
  height?: number;
}

export function Sparkline({ values, width = 90, height = 24 }: Props) {
  if (values.length < 2) {
    return <span className="sparkline-empty">—</span>;
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const stepX = width / (values.length - 1);
  const points = values.map((v, i) => `${i * stepX},${height - ((v - min) / range) * height}`).join(' ');
  const trendUp = values[values.length - 1] >= values[0];

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="sparkline">
      <polyline points={points} className={`sparkline-line ${trendUp ? 'up' : 'down'}`} />
    </svg>
  );
}
