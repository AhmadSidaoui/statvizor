import { ReactNode, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { formatValue } from '../utils/format';
import { InfoTooltip } from '../components/InfoTooltip';
import { RevenueDonut } from '../components/RevenueDonut';
import { DeltaBadge } from '../components/DeltaBadge';
import { KpiTile } from '../components/KpiTile';
import { ActiveProductsModal } from '../components/ActiveProductsModal';
import { TrendComparisonPanel } from '../components/TrendComparisonPanel';
import { DashboardImportDropzone } from '../components/DashboardImportDropzone';
import { LogoLoader } from '../components/LogoLoader';
import { useToast } from '../components/ToastContext';
import { useSourceRunToasts } from '../hooks/useSourceRunToasts';
import './DashboardPage.css';

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type ScopeType = 'year' | 'month' | 'week' | 'day';
type DashboardTab = 'overview' | 'sales' | 'costs';

interface FinancialSummaryAvailable {
  totalRevenue: number;
  currency: string | null;
  revenueChangePct: number | null;
  totalUnits: number | null;
  unitsChangePct: number | null;
  avgPricePerUnit: number | null;
  activeProducts: number;
  costAvailable: boolean;
  grossProfit: number | null;
  grossProfitChangePct: number | null;
  grossMarginPct: number | null;
}

const formatPercent = (v: number) => `${v.toFixed(1)}%`;

// Rendered on the Overview, Sales, and Costs tabs — the same snapshot
// numbers are useful whichever one you're looking at, not just the landing tab.
function KpiStrip({
  summary,
  scopeLabel,
  onActiveProductsClick,
}: {
  summary: FinancialSummaryAvailable;
  scopeLabel: string;
  onActiveProductsClick: () => void;
}) {
  return (
    <div className="kpi-strip">
      <KpiTile
        label="Revenue"
        value={summary.totalRevenue}
        unit={summary.currency}
        delta={summary.revenueChangePct}
        icon="💵"
        info={`Total revenue recorded across all products for ${scopeLabel}. The percentage compares this period to the one right before it.`}
      />
      {summary.totalUnits !== null && (
        <KpiTile
          label="Units Sold"
          value={summary.totalUnits}
          delta={summary.unitsChangePct}
          icon="📦"
          info={`Total units sold across all products for ${scopeLabel}, compared to the prior period of the same length.`}
        />
      )}
      {summary.avgPricePerUnit !== null && (
        <KpiTile
          label="Avg Price / Unit"
          value={summary.avgPricePerUnit}
          unit={summary.currency}
          delta={null}
          icon="🏷️"
          info="Revenue divided by units sold — the average amount charged per unit, blended across every product in this window."
        />
      )}
      <KpiTile
        label="Active Products"
        value={summary.activeProducts}
        delta={null}
        icon="📶"
        info={`The number of distinct products with at least one recorded sale in ${scopeLabel}. Click to see the full list.`}
        onClick={onActiveProductsClick}
      />
      {summary.costAvailable && summary.grossMarginPct !== null ? (
        <KpiTile
          label="Gross Margin"
          value={summary.grossMarginPct}
          delta={null}
          icon="📊"
          format={formatPercent}
          info="Revenue minus cost of goods, as a percentage of revenue, for this period. See the Costs tab for the full breakdown."
        />
      ) : (
        <LockedKpiTile
          label="Gross Margin"
          icon="📊"
          info="Revenue minus cost of goods, as a percentage. Locked until a cost signal is connected — click this tile to add one on the Sources page, or see the Costs tab."
        />
      )}
      {summary.costAvailable && summary.grossProfit !== null && (
        <KpiTile
          label="Net Profit"
          value={summary.grossProfit}
          unit={summary.currency}
          delta={summary.grossProfitChangePct}
          icon="💰"
          info={`Revenue minus cost of goods for ${scopeLabel}. The percentage compares this period to the one right before it.`}
        />
      )}
    </div>
  );
}

// A two-bar "this period vs previous period" comparison for one metric —
// makes the size of the swing visible, not just the percentage already
// shown in the KPI strip's delta badge.
function PeriodCompareMetric({
  label,
  current,
  previous,
  unit,
  deltaPct,
}: {
  label: string;
  current: number;
  previous: number | null;
  unit: string | null;
  deltaPct: number | null;
}) {
  const max = Math.max(1, current, previous ?? 0);
  return (
    <div className="period-compare-metric">
      <div className="period-compare-metric-head">
        <span className="period-compare-label">{label}</span>
        <DeltaBadge pct={deltaPct} />
      </div>
      <div className="period-compare-row">
        <span className="period-compare-row-label">This period</span>
        <div className="mini-bar-track">
          <div className="mini-bar-fill" style={{ width: `${(current / max) * 100}%` }} />
        </div>
        <span className="period-compare-row-value">
          {formatValue(current)}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
      <div className="period-compare-row">
        <span className="period-compare-row-label">Previous</span>
        <div className="mini-bar-track">
          <div
            className="mini-bar-fill period-compare-fill-muted"
            style={{ width: previous !== null ? `${(previous / max) * 100}%` : '0%' }}
          />
        </div>
        <span className="period-compare-row-value">
          {previous !== null ? `${formatValue(previous)}${unit ? ` ${unit}` : ''}` : '—'}
        </span>
      </div>
    </div>
  );
}

function LockedKpiTile({ label, icon, info }: { label: string; icon: string; info: ReactNode }) {
  return (
    <Link to="/sources" className="card kpi-tile kpi-tile-locked">
      <InfoTooltip title={label}>{info}</InfoTooltip>
      <div className="kpi-tile-icon">{icon}</div>
      <div className="kpi-tile-label">{label}</div>
      <div className="kpi-tile-value locked">🔒</div>
      <div className="kpi-tile-cta">Add cost data →</div>
    </Link>
  );
}

function monthLabel(year: number, month: number): string {
  return new Date(Date.UTC(year, month, 1)).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

// Same "cap at 4, fold the trailing days into week 4" split used by the
// Trend Comparison panel, so a week picked here means the same date range there.
function weekRange(year: number, month: number, week: number): { from: Date; to: Date } {
  const monthEnd = new Date(Date.UTC(year, month + 1, 0));
  const startDay = (week - 1) * 7 + 1;
  const endDay = week >= 4 ? monthEnd.getUTCDate() : startDay + 6;
  return {
    from: new Date(Date.UTC(year, month, startDay)),
    to: new Date(Date.UTC(year, month, Math.min(endDay, monthEnd.getUTCDate()), 23, 59, 59, 999)),
  };
}

function computeScopeRange(
  scopeType: ScopeType,
  year: number,
  month: number,
  week: number,
  day: number,
  now: Date,
): { from: Date; to: Date; label: string } {
  let from: Date;
  let to: Date;
  let label: string;
  if (scopeType === 'year') {
    from = new Date(Date.UTC(year, 0, 1));
    to = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));
    label = String(year);
  } else if (scopeType === 'month') {
    from = new Date(Date.UTC(year, month, 1));
    const monthEnd = new Date(Date.UTC(year, month + 1, 0));
    to = new Date(Date.UTC(year, month, monthEnd.getUTCDate(), 23, 59, 59, 999));
    label = monthLabel(year, month);
  } else if (scopeType === 'week') {
    const range = weekRange(year, month, week);
    from = range.from;
    to = range.to;
    label = `Week ${week} of ${monthLabel(year, month)}`;
  } else {
    from = new Date(Date.UTC(year, month, day));
    to = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));
    label = from.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }
  // Never query a window that hasn't happened yet.
  if (from > now) from = now;
  if (to > now) to = now;
  return { from, to, label };
}

// year*12+month arithmetic so month/week neighbors roll correctly across year boundaries.
function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + month + delta;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

// Relies on Date.UTC's own overflow/underflow (day 0 -> last day of the
// previous month, day 32 -> a day into the next) instead of hand-rolled
// month-boundary branching, so it rolls correctly with no special-casing.
function addDays(year: number, month: number, day: number, delta: number): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month, day + delta));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
}

interface ScopeSelection {
  type: ScopeType;
  year: number;
  month: number;
  week: number;
  day: number;
}

// The scope selections a user is most likely to click next — one step back
// and one step forward along whichever axis is currently selected, rolling
// over month/year boundaries correctly. Prefetched in the background so
// stepping through periods (e.g. July -> June) feels instant instead of
// re-triggering the full round trip every time.
function neighborScopes(current: ScopeSelection): ScopeSelection[] {
  const { type, year, month, week, day } = current;
  if (type === 'year') {
    return [
      { type, year: year - 1, month, week, day },
      { type, year: year + 1, month, week, day },
    ];
  }
  if (type === 'month') {
    const prev = addMonths(year, month, -1);
    const next = addMonths(year, month, 1);
    return [
      { type, year: prev.year, month: prev.month, week, day },
      { type, year: next.year, month: next.month, week, day },
    ];
  }
  if (type === 'day') {
    const prev = addDays(year, month, day, -1);
    const next = addDays(year, month, day, 1);
    return [
      { type, year: prev.year, month: prev.month, week, day: prev.day },
      { type, year: next.year, month: next.month, week, day: next.day },
    ];
  }
  const prevWeek =
    week > 1
      ? { type, year, month, week: week - 1, day }
      : (() => {
          const p = addMonths(year, month, -1);
          return { type, year: p.year, month: p.month, week: 4, day };
        })();
  const nextWeek =
    week < 4
      ? { type, year, month, week: week + 1, day }
      : (() => {
          const n = addMonths(year, month, 1);
          return { type, year: n.year, month: n.month, week: 1, day };
        })();
  return [prevWeek, nextWeek];
}

export function FinancialDashboard() {
  const { currentWorkspace, refresh: refreshWorkspaces } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [displayUnit, setDisplayUnit] = useState<string | null>(null);
  const [activeProductsOpen, setActiveProductsOpen] = useState(false);
  const [tab, setTab] = useState<DashboardTab>('overview');
  const [savingRevenueSignal, setSavingRevenueSignal] = useState(false);
  const [savingCostSignal, setSavingCostSignal] = useState(false);
  const [entityTypeFilter, setEntityTypeFilter] = useState('');

  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth();

  const [scopeType, setScopeType] = useState<ScopeType>('month');
  const [scopeYear, setScopeYear] = useState(currentYear);
  const [scopeMonth, setScopeMonth] = useState(currentMonth);
  const [scopeWeek, setScopeWeek] = useState(1);
  const [scopeDay, setScopeDay] = useState(now.getUTCDate());

  useEffect(() => {
    setDisplayUnit(null);
    setActiveProductsOpen(false);
    setTab('overview');
    setEntityTypeFilter('');
  }, [workspaceId]);

  // Switching to a shorter month (e.g. from the 31st to February) would
  // otherwise leave scopeDay pointing past that month's end — Date.UTC
  // silently overflows into the next month rather than clamping, so this
  // catches it explicitly.
  useEffect(() => {
    const daysInSelectedMonth = new Date(Date.UTC(scopeYear, scopeMonth + 1, 0)).getUTCDate();
    if (scopeDay > daysInSelectedMonth) setScopeDay(daysInSelectedMonth);
  }, [scopeYear, scopeMonth, scopeDay]);

  const yearOptions = useMemo(() => Array.from({ length: 5 }, (_, i) => currentYear - i), [currentYear]);

  const { data: sources = [] } = useQuery({
    queryKey: ['sources', workspaceId],
    queryFn: () => api.listSources(workspaceId),
    enabled: !!workspaceId,
    // Manual-entry writes touch the synthetic manual source's lastRunAt on
    // every cell save, which would otherwise monopolize "Recent source
    // activity" the moment someone starts typing data in by hand.
    select: (data) => data.filter((s) => s.type !== 'manual'),
    // Mirrors SourcesPage's polling — the drag-and-drop "reuse mapping" quick
    // ingest can be triggered right here, so its progress needs to be live on
    // this page too, not just after navigating to Sources.
    refetchInterval: (query) => (query.state.data?.some((s) => s.lastRunStatus === 'running') ? 1500 : false),
    refetchIntervalInBackground: true,
  });

  useSourceRunToasts(sources, workspaceId);

  // Candidates for the "sales signal" picker — only daily signals can back
  // the Dashboard's revenue figures (DataService.getFinancialSummary reads
  // from DailyValue). Shares its cache with the Signals page's own query.
  const { data: signals = [] } = useQuery({
    queryKey: ['signals', workspaceId],
    queryFn: () => api.listSignals(workspaceId),
    enabled: !!workspaceId,
  });
  const dailySignals = useMemo(() => signals.filter((s) => s.aggregationLevel === 'daily'), [signals]);

  // Candidates for the entity-type filter — shares its cache with every
  // other page that lists entity types (Manual Entry, Entities, ...).
  const { data: entityTypes = [] } = useQuery({
    queryKey: ['entity-types', workspaceId],
    queryFn: () => api.listEntityTypes(workspaceId),
    enabled: !!workspaceId,
  });


  async function handleRevenueSignalChange(signalId: string) {
    setSavingRevenueSignal(true);
    try {
      await api.updateWorkspaceRevenueSignal(workspaceId, signalId || null);
      await refreshWorkspaces();
      queryClient.invalidateQueries({ queryKey: ['financial-summary', workspaceId] });
      queryClient.invalidateQueries({ queryKey: ['revenue-history', workspaceId] });
      showToast('Sales signal updated.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not update the sales signal', 'error');
    } finally {
      setSavingRevenueSignal(false);
    }
  }

  async function handleCostSignalChange(signalId: string) {
    setSavingCostSignal(true);
    try {
      await api.updateWorkspaceCostSignal(workspaceId, signalId || null);
      await refreshWorkspaces();
      queryClient.invalidateQueries({ queryKey: ['financial-summary', workspaceId] });
      showToast('Cost signal updated.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not update the cost signal', 'error');
    } finally {
      setSavingCostSignal(false);
    }
  }

  const { from, to, label: scopeLabel } = useMemo(
    () => computeScopeRange(scopeType, scopeYear, scopeMonth, scopeWeek, scopeDay, now),
    // `now` deliberately excluded — only the picked scope should retrigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scopeType, scopeYear, scopeMonth, scopeWeek, scopeDay],
  );

  const fromKey = from.toISOString().slice(0, 10);
  const toKey = to.toISOString().slice(0, 10);

  const {
    data: summary,
    isLoading: loading,
    isFetching,
    error: queryError,
  } = useQuery({
    queryKey: ['financial-summary', workspaceId, fromKey, toKey, displayUnit, entityTypeFilter],
    queryFn: () => api.getFinancialSummary(workspaceId, fromKey, toKey, displayUnit ?? undefined, entityTypeFilter || undefined),
    enabled: !!workspaceId,
    // Keep the outgoing period's data on screen while the next one loads —
    // switching periods never flashes to a blank loading state.
    placeholderData: keepPreviousData,
  });
  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Could not load dashboard') : null;

  // Warm the cache for the periods a user is likely to click next (one step
  // back/forward along the current axis) so that step usually resolves from
  // cache instantly instead of waiting on a fresh round trip.
  useEffect(() => {
    if (!workspaceId) return;
    const neighbors = neighborScopes({ type: scopeType, year: scopeYear, month: scopeMonth, week: scopeWeek, day: scopeDay });
    for (const n of neighbors) {
      const range = computeScopeRange(n.type, n.year, n.month, n.week, n.day, new Date());
      if (range.from >= range.to) continue; // entirely in the future, nothing to prefetch
      const fk = range.from.toISOString().slice(0, 10);
      const tk = range.to.toISOString().slice(0, 10);
      queryClient.prefetchQuery({
        queryKey: ['financial-summary', workspaceId, fk, tk, displayUnit, entityTypeFilter],
        queryFn: () => api.getFinancialSummary(workspaceId, fk, tk, displayUnit ?? undefined, entityTypeFilter || undefined),
      });
    }
  }, [workspaceId, scopeType, scopeYear, scopeMonth, scopeWeek, scopeDay, displayUnit, entityTypeFilter, queryClient]);

  const maxWeekday = useMemo(
    () => Math.max(1, ...(summary?.salesByWeekday.map((d) => d.value) ?? [1])),
    [summary],
  );

  const maxTopProductRevenue = useMemo(
    () => Math.max(1, ...(summary?.topProducts.map((p) => p.revenue) ?? [1])),
    [summary],
  );

  const maxCostWeekday = useMemo(
    () => Math.max(1, ...(summary?.costByWeekday.map((d) => d.value) ?? [1])),
    [summary],
  );

  const maxTopCostDriver = useMemo(
    () => Math.max(1, ...(summary?.topCostDrivers.map((c) => c.cost) ?? [1])),
    [summary],
  );

  function handleImported() {
    queryClient.invalidateQueries({ queryKey: ['sources', workspaceId] });
    queryClient.invalidateQueries({ queryKey: ['financial-summary', workspaceId] });
    queryClient.invalidateQueries({ queryKey: ['revenue-history', workspaceId] });
    showToast('Source created — it may take a moment to finish running.', 'success');
  }

  if (!currentWorkspace) {
    return null;
  }

  const recentSources = [...sources]
    .filter((s) => s.lastRunAt)
    .sort((a, b) => new Date(b.lastRunAt!).getTime() - new Date(a.lastRunAt!).getTime())
    .slice(0, 5);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">Financial overview of {currentWorkspace.name} — {scopeLabel}.</p>
        </div>
        <div className="dashboard-header-controls">
          {dailySignals.length > 0 && (
            <label className="dashboard-signal-picker">
              <span className="dashboard-signal-picker-label">Sales signal</span>
              <select
                className="data-select"
                value={currentWorkspace.revenueSignalId ?? ''}
                disabled={savingRevenueSignal}
                onChange={(e) => handleRevenueSignalChange(e.target.value)}
              >
                <option value="">
                  Auto{summary?.revenueSignalName ? ` — ${summary.revenueSignalName}` : ''}
                </option>
                {dailySignals.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {dailySignals.length > 0 && (
            <label className="dashboard-signal-picker">
              <span className="dashboard-signal-picker-label">Cost signal</span>
              <select
                className="data-select"
                value={currentWorkspace.costSignalId ?? ''}
                disabled={savingCostSignal}
                onChange={(e) => handleCostSignalChange(e.target.value)}
              >
                <option value="">
                  Not set{summary?.costSignalName ? ` — ${summary.costSignalName}` : ''}
                </option>
                {dailySignals.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {entityTypes.length > 1 && (
            <label className="dashboard-signal-picker">
              <span className="dashboard-signal-picker-label">Entity type</span>
              <select className="data-select" value={entityTypeFilter} onChange={(e) => setEntityTypeFilter(e.target.value)}>
                <option value="">All types</option>
                {entityTypes.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          )}
          {summary?.available && summary.availableCurrencies.length > 1 && (
            <div className="currency-toggle">
              {summary.availableCurrencies.map((code) => (
                <button
                  key={code}
                  className={`currency-toggle-btn${(displayUnit ?? summary.currency) === code ? ' active' : ''}`}
                  onClick={() => setDisplayUnit(code)}
                >
                  {code}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card dashboard-scope-bar">
        <div className="data-chart-toggle" style={{ marginLeft: 0 }}>
          <button
            type="button"
            className={`data-preset-btn${scopeType === 'year' ? ' active' : ''}`}
            onClick={() => setScopeType('year')}
          >
            Year
          </button>
          <button
            type="button"
            className={`data-preset-btn${scopeType === 'month' ? ' active' : ''}`}
            onClick={() => setScopeType('month')}
          >
            Month
          </button>
          <button
            type="button"
            className={`data-preset-btn${scopeType === 'week' ? ' active' : ''}`}
            onClick={() => setScopeType('week')}
          >
            Week
          </button>
          <button
            type="button"
            className={`data-preset-btn${scopeType === 'day' ? ' active' : ''}`}
            onClick={() => setScopeType('day')}
          >
            Day
          </button>
        </div>

        <select className="data-select" value={scopeYear} onChange={(e) => setScopeYear(Number(e.target.value))}>
          {yearOptions.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>

        {(scopeType === 'month' || scopeType === 'week' || scopeType === 'day') && (
          <select className="data-select" value={scopeMonth} onChange={(e) => setScopeMonth(Number(e.target.value))}>
            {MONTH_NAMES.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
        )}

        {scopeType === 'week' && (
          <select className="data-select" value={scopeWeek} onChange={(e) => setScopeWeek(Number(e.target.value))}>
            {[1, 2, 3, 4].map((w) => (
              <option key={w} value={w}>
                Week {w}
              </option>
            ))}
          </select>
        )}

        {scopeType === 'day' && (
          <select className="data-select" value={scopeDay} onChange={(e) => setScopeDay(Number(e.target.value))}>
            {Array.from(
              { length: new Date(Date.UTC(scopeYear, scopeMonth + 1, 0)).getUTCDate() },
              (_, i) => i + 1,
            ).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        )}

        {isFetching && !loading && (
          <span className="dashboard-scope-updating">
            <span className="btn-spinner" /> Updating…
          </span>
        )}
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      {loading ? (
        <div className="card">
          <LogoLoader />
        </div>
      ) : !summary?.available ? (
        <div className="dashboard-empty-import">
          <DashboardImportDropzone workspaceId={workspaceId} sources={sources} onImported={handleImported} />
          <div className="dashboard-empty-import-or">or</div>
          <Link to="/sources" className="btn btn-secondary">
            Set up a SQL source instead →
          </Link>
        </div>
      ) : (
        <>
          <div className="dashboard-tabs">
            <button
              type="button"
              className={`data-preset-btn${tab === 'overview' ? ' active' : ''}`}
              onClick={() => setTab('overview')}
            >
              Overview
            </button>
            <button
              type="button"
              className={`data-preset-btn${tab === 'sales' ? ' active' : ''}`}
              onClick={() => setTab('sales')}
            >
              Sales
            </button>
            <button
              type="button"
              className={`data-preset-btn${tab === 'costs' ? ' active' : ''}`}
              onClick={() => setTab('costs')}
            >
              Costs
            </button>
          </div>

          {tab === 'overview' && (
            <>
              <DashboardImportDropzone workspaceId={workspaceId} sources={sources} onImported={handleImported} compact />

              <KpiStrip summary={summary} scopeLabel={scopeLabel} onActiveProductsClick={() => setActiveProductsOpen(true)} />

              <div className="dashboard-grid">
                <div className="dashboard-col">
                  <div className="card panel">
                    <InfoTooltip title="Period Comparison">
                      How {scopeLabel} compares to the period right before it — same length, immediately prior. Bar
                      length shows the actual size of the swing, not just the percentage.
                    </InfoTooltip>
                    <div className="panel-head">
                      <h2>Period Comparison</h2>
                      <span className="panel-sub">Vs. previous period</span>
                    </div>
                    <PeriodCompareMetric
                      label="Revenue"
                      current={summary.totalRevenue}
                      previous={summary.previousRevenue}
                      unit={summary.currency}
                      deltaPct={summary.revenueChangePct}
                    />
                    {summary.totalUnits !== null && (
                      <PeriodCompareMetric
                        label="Units Sold"
                        current={summary.totalUnits}
                        previous={summary.previousUnits}
                        unit={null}
                        deltaPct={summary.unitsChangePct}
                      />
                    )}
                  </div>
                </div>

                <div className="dashboard-col">
                  <div className="card">
                    <div className="dashboard-section-title">Recent source activity</div>
                    {recentSources.length === 0 ? (
                      <div className="empty-state">
                        <p>No sources have been run yet.</p>
                        <Link to="/sources" className="btn btn-primary">
                          Go to Sources
                        </Link>
                      </div>
                    ) : (
                      <table className="connections-table">
                        <thead>
                          <tr>
                            <th>Source</th>
                            <th>Status</th>
                            <th>Last run</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recentSources.map((source) => (
                            <tr key={source.id}>
                              <td className="conn-name">{source.name}</td>
                              <td>
                                <span
                                  className={`badge ${source.lastRunStatus === 'success' ? 'badge-success' : 'badge-error'}`}
                                  title={source.lastRunMessage ?? ''}
                                >
                                  {source.lastRunStatus === 'success' ? '✓ Success' : '✕ Failed'}
                                </span>
                              </td>
                              <td>{new Date(source.lastRunAt!).toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'sales' && (
            <>
              <KpiStrip summary={summary} scopeLabel={scopeLabel} onActiveProductsClick={() => setActiveProductsOpen(true)} />

              <TrendComparisonPanel workspaceId={workspaceId} displayUnit={displayUnit} />

              <div className="dashboard-grid">
                <div className="dashboard-col">
                  <div className="card panel">
                    <InfoTooltip title="Top Products">
                      How revenue splits across your best selling products for {scopeLabel}. The ring shows each
                      product's share of total revenue — the top 5 are broken out and everything else is grouped
                      into "Other". The table below gives exact figures.
                    </InfoTooltip>
                    <div className="panel-head">
                      <h2>Top Products</h2>
                      <span className="panel-sub">By revenue</span>
                    </div>
                    {summary.topProducts.length === 0 ? (
                      <div className="empty-state">No product sales in this window.</div>
                    ) : (
                      <>
                        <RevenueDonut
                          data={summary.topProducts.map((p) => ({ id: p.entityId, label: p.entityName, value: p.revenue }))}
                          currency={summary.currency}
                        />
                        <div className="top-products-table-scroll">
                          <table className="connections-table">
                            <thead>
                              <tr>
                                <th>Item</th>
                                {summary.totalUnits !== null && <th>Units</th>}
                                <th>Revenue</th>
                                <th></th>
                              </tr>
                            </thead>
                            <tbody>
                              {summary.topProducts.map((p) => (
                                <tr key={p.entityId}>
                                  <td className="conn-name">{p.entityName}</td>
                                  {summary.totalUnits !== null && <td>{p.units?.toLocaleString() ?? '—'}</td>}
                                  <td>
                                    {formatValue(p.revenue)}
                                    {summary.currency ? ` ${summary.currency}` : ''}
                                  </td>
                                  <td className="bar-cell">
                                    <div className="mini-bar-track">
                                      <div
                                        className="mini-bar-fill"
                                        style={{ width: `${(p.revenue / maxTopProductRevenue) * 100}%` }}
                                      />
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="dashboard-col">
                  <div className="card panel">
                    <InfoTooltip title="Sales by Weekday">
                      Total revenue for each day of the week, summed across {scopeLabel}. The highlighted bar is
                      your best performing day of the week — useful for staffing and promotions.
                    </InfoTooltip>
                    <div className="panel-head">
                      <h2>Sales by Weekday</h2>
                      <span className="panel-sub">Revenue share</span>
                    </div>
                    <div className="weekday-chart">
                      {summary.salesByWeekday.map((d) => (
                        <div className="weekday-col" key={d.weekday}>
                          <div
                            className={`weekday-bar${d.value === maxWeekday ? ' peak' : ''}`}
                            style={{ height: `${Math.max(4, (d.value / maxWeekday) * 100)}%` }}
                          />
                          <span className="weekday-label">{WEEKDAY_NAMES[d.weekday]}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'costs' &&
            (!summary.costAvailable ? (
              <Link to="/sources" className="card panel panel-locked dashboard-costs-panel">
                <InfoTooltip title="Cost Breakdown">
                  Once a cost signal is connected (e.g. from a purchase or expense source), this will break down
                  spend by category and show true profit margin per product, next to the revenue you already see on
                  the Sales tab.
                </InfoTooltip>
                <div className="panel-head">
                  <h2>Cost Breakdown</h2>
                  <span className="panel-sub">🔒 Locked</span>
                </div>
                <p className="panel-locked-copy">
                  No cost data yet for {scopeLabel}. Add a cost signal (e.g. from a purchase source) to see cost by
                  category and true margins here.
                </p>
                <span className="btn btn-secondary">Add cost data</span>
              </Link>
            ) : (
              <>
                <KpiStrip summary={summary} scopeLabel={scopeLabel} onActiveProductsClick={() => setActiveProductsOpen(true)} />

                <div className="card panel">
                  <InfoTooltip title="Cost vs. Revenue">
                    How {scopeLabel} compares to the period right before it, for both cost and the profit it leaves
                    behind.
                  </InfoTooltip>
                  <div className="panel-head">
                    <h2>Cost vs. Revenue</h2>
                    <span className="panel-sub">Vs. previous period</span>
                  </div>
                  <PeriodCompareMetric
                    label="Cost"
                    current={summary.totalCost}
                    previous={summary.previousCost}
                    unit={summary.currency}
                    deltaPct={summary.costChangePct}
                  />
                  {summary.grossProfit !== null && (
                    <PeriodCompareMetric
                      label="Net Profit"
                      current={summary.grossProfit}
                      previous={summary.previousGrossProfit}
                      unit={summary.currency}
                      deltaPct={summary.grossProfitChangePct}
                    />
                  )}
                </div>

                <div className="dashboard-grid">
                  <div className="dashboard-col">
                    <div className="card panel">
                      <InfoTooltip title="Top Cost Drivers">
                        Which items accounted for the most cost in {scopeLabel}. The ring shows each item's share of
                        total cost — the top 5 are broken out and everything else is grouped into "Other".
                      </InfoTooltip>
                      <div className="panel-head">
                        <h2>Top Cost Drivers</h2>
                        <span className="panel-sub">By cost</span>
                      </div>
                      {summary.topCostDrivers.length === 0 ? (
                        <div className="empty-state">No cost data in this window.</div>
                      ) : (
                        <>
                          <RevenueDonut
                            data={summary.topCostDrivers.map((c) => ({ id: c.entityId, label: c.entityName, value: c.cost }))}
                            currency={summary.currency}
                          />
                          <div className="top-products-table-scroll">
                            <table className="connections-table">
                              <thead>
                                <tr>
                                  <th>Item</th>
                                  <th>Cost</th>
                                  <th></th>
                                </tr>
                              </thead>
                              <tbody>
                                {summary.topCostDrivers.map((c) => (
                                  <tr key={c.entityId}>
                                    <td className="conn-name">{c.entityName}</td>
                                    <td>
                                      {formatValue(c.cost)}
                                      {summary.currency ? ` ${summary.currency}` : ''}
                                    </td>
                                    <td className="bar-cell">
                                      <div className="mini-bar-track">
                                        <div
                                          className="mini-bar-fill"
                                          style={{ width: `${(c.cost / maxTopCostDriver) * 100}%` }}
                                        />
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="dashboard-col">
                    <div className="card panel">
                      <InfoTooltip title="Cost by Weekday">
                        Total cost for each day of the week, summed across {scopeLabel} — useful for spotting which
                        days drive the most spend.
                      </InfoTooltip>
                      <div className="panel-head">
                        <h2>Cost by Weekday</h2>
                        <span className="panel-sub">Cost share</span>
                      </div>
                      <div className="weekday-chart">
                        {summary.costByWeekday.map((d) => (
                          <div className="weekday-col" key={d.weekday}>
                            <div
                              className={`weekday-bar${d.value === maxCostWeekday ? ' peak' : ''}`}
                              style={{ height: `${Math.max(4, (d.value / maxCostWeekday) * 100)}%` }}
                            />
                            <span className="weekday-label">{WEEKDAY_NAMES[d.weekday]}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="card panel">
                  <InfoTooltip title="Profitability by Product">
                    Revenue, cost, and profit for every item that had both in {scopeLabel} — empty if cost is tracked
                    some other way (e.g. per ingredient rather than per product).
                  </InfoTooltip>
                  <div className="panel-head">
                    <h2>Profitability by Product</h2>
                    <span className="panel-sub">Highest profit first</span>
                  </div>
                  {summary.productProfitability.length === 0 ? (
                    <div className="empty-state">
                      No product has both revenue and cost recorded in this window yet.
                    </div>
                  ) : (
                    <div className="top-products-table-scroll">
                      <table className="connections-table">
                        <thead>
                          <tr>
                            <th>Item</th>
                            <th>Revenue</th>
                            <th>Cost</th>
                            <th>Profit</th>
                            <th>Margin</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.productProfitability.map((p) => (
                            <tr key={p.entityId}>
                              <td className="conn-name">{p.entityName}</td>
                              <td>
                                {formatValue(p.revenue)}
                                {summary.currency ? ` ${summary.currency}` : ''}
                              </td>
                              <td>
                                {formatValue(p.cost)}
                                {summary.currency ? ` ${summary.currency}` : ''}
                              </td>
                              <td>
                                {formatValue(p.profit)}
                                {summary.currency ? ` ${summary.currency}` : ''}
                              </td>
                              <td>{p.marginPct !== null ? `${p.marginPct.toFixed(1)}%` : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            ))}
        </>
      )}

      {activeProductsOpen && summary?.available && (
        <ActiveProductsModal
          products={summary.activeProductsList}
          currency={summary.currency}
          onClose={() => setActiveProductsOpen(false)}
        />
      )}
    </div>
  );
}
