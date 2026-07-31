export function DeltaBadge({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="delta neutral">—</span>;
  const up = pct >= 0;
  return (
    <span className={`delta ${up ? 'up' : 'down'}`}>
      {up ? '▲' : '▼'} {Math.abs(pct).toFixed(1)}%
    </span>
  );
}
