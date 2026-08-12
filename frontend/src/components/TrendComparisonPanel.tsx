import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { formatValue } from '../utils/format';
import { InfoTooltip } from './InfoTooltip';
import { DeltaBadge } from './DeltaBadge';
import { LogoLoader } from './LogoLoader';
import './TrendComparisonPanel.css';

type Level = 'week' | 'month' | 'year';

interface Bucket {
  key: string;
  label: string;
  value: number;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function bucketByYear(history: { date: string; value: number }[]): Bucket[] {
  const sums = new Map<number, number>();
  for (const h of history) {
    const year = Number(h.date.slice(0, 4));
    sums.set(year, (sums.get(year) ?? 0) + h.value);
  }
  return Array.from(sums.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([year, value]) => ({ key: String(year), label: String(year), value }));
}

function bucketByMonth(history: { date: string; value: number }[], year: number): Bucket[] {
  const sums = Array(12).fill(0);
  for (const h of history) {
    if (Number(h.date.slice(0, 4)) !== year) continue;
    sums[Number(h.date.slice(5, 7)) - 1] += h.value;
  }
  return sums.map((value, i) => ({ key: String(i), label: MONTH_SHORT[i], value }));
}

// Weeks-of-month are calendar-day ranges (1-7, 8-14, ...), not Mon-Sun weeks —
// that keeps every week fully inside the chosen month instead of bleeding
// into the one before/after, which is what "week within this month" means.
// Capped at 4 buckets: a 29-31 day month would otherwise leave a lopsided
// 1-3 day "Week 5" — those trailing days fold into Week 4 instead, so every
// month compares consistently as 4 weeks.
function bucketByWeek(history: { date: string; value: number }[], monthKey: string): Bucket[] {
  const sums = new Map<number, number>();
  let hasData = false;
  for (const h of history) {
    if (!h.date.startsWith(monthKey)) continue;
    hasData = true;
    const day = Number(h.date.slice(8, 10));
    const week = Math.min(4, Math.floor((day - 1) / 7) + 1);
    sums.set(week, (sums.get(week) ?? 0) + h.value);
  }
  if (!hasData) return [];
  return [1, 2, 3, 4].map((w) => ({
    key: String(w),
    label: `Week ${w}`,
    value: sums.get(w) ?? 0,
  }));
}

interface Props {
  workspaceId: string;
  displayUnit: string | null;
}

export function TrendComparisonPanel({ workspaceId, displayUnit }: Props) {
  const [level, setLevel] = useState<Level>('month');
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['revenue-history', workspaceId, displayUnit],
    queryFn: () => api.getRevenueHistory(workspaceId, displayUnit ?? undefined),
    enabled: !!workspaceId,
  });

  const history = data?.history ?? [];

  const availableYears = useMemo(
    () => Array.from(new Set(history.map((h) => Number(h.date.slice(0, 4))))).sort((a, b) => b - a),
    [history],
  );
  const availableMonths = useMemo(
    () => Array.from(new Set(history.map((h) => h.date.slice(0, 7)))).sort().reverse(),
    [history],
  );

  const year = selectedYear !== null && availableYears.includes(selectedYear) ? selectedYear : availableYears[0];
  const month = selectedMonth !== null && availableMonths.includes(selectedMonth) ? selectedMonth : availableMonths[0];

  const buckets = useMemo(() => {
    if (history.length === 0) return [];
    if (level === 'year') return bucketByYear(history);
    if (level === 'month' && year !== undefined) return bucketByMonth(history, year);
    if (level === 'week' && month !== undefined) return bucketByWeek(history, month);
    return [];
  }, [level, history, year, month]);

  const maxValue = Math.max(1, ...buckets.map((b) => b.value));

  return (
    <div className="card panel comparison-panel">
      <InfoTooltip title="Trend Comparison">
        Compare revenue across a chosen scope: week-by-week within a month, month-by-month within a year, or
        year-by-year across your whole history. Each bar's badge shows the change versus the period right before it.
      </InfoTooltip>
      <div className="panel-head">
        <h2>Trend Comparison</h2>
        <div className="data-chart-toggle comparison-level-toggle">
          <button type="button" className={`data-preset-btn${level === 'week' ? ' active' : ''}`} onClick={() => setLevel('week')}>
            Week
          </button>
          <button type="button" className={`data-preset-btn${level === 'month' ? ' active' : ''}`} onClick={() => setLevel('month')}>
            Month
          </button>
          <button type="button" className={`data-preset-btn${level === 'year' ? ' active' : ''}`} onClick={() => setLevel('year')}>
            Year
          </button>
        </div>
      </div>

      {level === 'week' && availableMonths.length > 0 && (
        <select className="data-select comparison-scope-select" value={month} onChange={(e) => setSelectedMonth(e.target.value)}>
          {availableMonths.map((m) => (
            <option key={m} value={m}>
              {formatMonthLabel(m)}
            </option>
          ))}
        </select>
      )}
      {level === 'month' && availableYears.length > 0 && (
        <select
          className="data-select comparison-scope-select"
          value={year}
          onChange={(e) => setSelectedYear(Number(e.target.value))}
        >
          {availableYears.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      )}

      {isLoading ? (
        <LogoLoader />
      ) : buckets.length === 0 ? (
        <div className="empty-state">Not enough data for this comparison yet.</div>
      ) : (
        <div className="comparison-chart">
          {buckets.map((b, i) => {
            const prevValue = i > 0 ? buckets[i - 1].value : null;
            const deltaPct = prevValue !== null && prevValue > 0 ? ((b.value - prevValue) / prevValue) * 100 : null;
            return (
              <div className="comparison-col" key={b.key}>
                <div className="comparison-delta">{i > 0 ? <DeltaBadge pct={deltaPct} /> : null}</div>
                <div
                  className={`comparison-bar${b.value === maxValue ? ' peak' : ''}`}
                  style={{ height: `${Math.max(4, (b.value / maxValue) * 100)}%` }}
                  title={formatValue(b.value)}
                />
                <span className="comparison-label">{b.label}</span>
                <span className="comparison-value">{formatValue(b.value)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
