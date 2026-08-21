import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, DataViewConfig, Signal } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { TimeSeriesChart } from '../components/TimeSeriesChart';
import type { HighlightWindow } from '../components/TimeSeriesChart';
import { PivotGrid } from '../components/PivotGrid';
import { EntityPicker, HierarchySelection } from '../components/EntityPicker';
import { StaticDataView } from '../components/StaticDataView';
import { SaveViewModal } from '../components/SaveViewModal';
import { LogoLoader } from '../components/LogoLoader';
import { AggregationMethod, aggregateRecords, Period, pickDefaultPeriod } from '../utils/timeBuckets';
import { formatValue } from '../utils/format';
import { downloadCsv } from '../utils/csvExport';
import './DataPage.css';

type Preset = 'last30' | 'last90' | 'last365' | 'all';
type ViewMode = 'chart' | 'grid';
type DataMode = 'timeseries' | 'static';

const PRESETS: { key: Preset; label: string }[] = [
  { key: 'last30', label: 'Last 30 days' },
  { key: 'last90', label: 'Last 90 days' },
  { key: 'last365', label: 'Last 12 months' },
  { key: 'all', label: 'All time' },
];

const PERIODS: { key: Period; label: string }[] = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'quarter', label: 'Quarter' },
  { key: 'year', label: 'Year' },
];

const METHODS: { key: AggregationMethod; label: string }[] = [
  { key: 'sum', label: 'Sum' },
  { key: 'avg', label: 'Average' },
  { key: 'min', label: 'Min' },
  { key: 'max', label: 'Max' },
];

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const HIGHLIGHT_COLORS = ['#f59e0b', '#ef4444', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];

type HighlightMode = 'months' | 'weekdays';

function presetRange(preset: Preset): { from?: string; to?: string } {
  if (preset === 'all') return {};
  const days = preset === 'last30' ? 30 : preset === 'last90' ? 90 : 365;
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

const DEFAULT_ENTITY_COUNT = 5;

export function DataPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const { viewId } = useParams<{ viewId?: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<DataMode>('timeseries');
  const [signals, setSignals] = useState<Signal[]>([]);
  const [signalId, setSignalId] = useState<string>('');
  const [preset, setPreset] = useState<Preset>('last365');
  const [period, setPeriod] = useState<Period>('month');
  const [method, setMethod] = useState<AggregationMethod>('sum');
  const [cumulative, setCumulative] = useState(false);
  const [groupByEntity, setGroupByEntity] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>('chart');
  const [chartType, setChartType] = useState<'line' | 'bar'>('line');
  const [selectedEntities, setSelectedEntities] = useState<string[]>([]);
  const [hierarchySelections, setHierarchySelections] = useState<HierarchySelection[]>([]);
  const [highlightOn, setHighlightOn] = useState(false);
  const [highlightMode, setHighlightMode] = useState<HighlightMode>('months');
  const [highlightStartMonth, setHighlightStartMonth] = useState(7); // Aug
  const [highlightEndMonth, setHighlightEndMonth] = useState(8); // Sep
  const [highlightWeekdays, setHighlightWeekdays] = useState<number[]>([0, 6]); // Sun + Sat
  const [highlightColor, setHighlightColor] = useState(HIGHLIGHT_COLORS[0]);
  const [staticEntityType, setStaticEntityType] = useState('');
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [displayUnit, setDisplayUnit] = useState<string | null>(null);

  // Two other effects (below) re-derive state from signalId/preset changes —
  // when a saved view sets those explicitly, these flags skip that one
  // derivation so the view's own choices aren't immediately overwritten.
  const suppressAutoEntitiesRef = useRef(false);
  const suppressPeriodFromPresetRef = useRef(false);

  function applyConfig(config: DataViewConfig, timeSeriesSignals: Signal[]) {
    setMode(config.mode);

    if (config.mode === 'static') {
      if (config.staticEntityType) setStaticEntityType(config.staticEntityType);
      return;
    }

    const resolvedSignalId =
      config.signalId && timeSeriesSignals.some((s) => s.id === config.signalId)
        ? config.signalId
        : (timeSeriesSignals.find((s) => s.name === 'sales_amount') ?? timeSeriesSignals[0])?.id ?? '';
    if (resolvedSignalId !== signalId) suppressAutoEntitiesRef.current = true;
    setSignalId(resolvedSignalId);

    if (config.selectedEntities) setSelectedEntities(config.selectedEntities);
    if (config.hierarchySelections) setHierarchySelections(config.hierarchySelections);

    if (config.preset) {
      if (config.preset !== preset) suppressPeriodFromPresetRef.current = true;
      setPreset(config.preset as Preset);
    }
    if (config.period) setPeriod(config.period as Period);
    if (config.method) setMethod(config.method as AggregationMethod);
    if (config.cumulative !== undefined) setCumulative(config.cumulative);
    if (config.groupByEntity !== undefined) setGroupByEntity(config.groupByEntity);
    if (config.viewMode) setViewMode(config.viewMode as ViewMode);
    if (config.chartType) setChartType(config.chartType as 'line' | 'bar');
    if (config.highlightOn !== undefined) setHighlightOn(config.highlightOn);
    if (config.highlightMode) setHighlightMode(config.highlightMode as HighlightMode);
    if (config.highlightStartMonth !== undefined) setHighlightStartMonth(config.highlightStartMonth);
    if (config.highlightEndMonth !== undefined) setHighlightEndMonth(config.highlightEndMonth);
    if (config.highlightWeekdays) setHighlightWeekdays(config.highlightWeekdays);
    if (config.highlightColor) setHighlightColor(config.highlightColor);
  }

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;

    async function load() {
      try {
        const sigs = await queryClient.fetchQuery({
          queryKey: ['signals', workspaceId],
          queryFn: () => api.listSignals(workspaceId),
        });
        if (cancelled) return;
        // Static signals have no time dimension — they don't belong in this
        // picker at all (only StaticDataView, via a separate endpoint).
        const timeSeriesSignals = sigs.filter((s) => s.aggregationLevel !== 'static');
        setSignals(timeSeriesSignals);

        if (viewId) {
          try {
            const view = await api.getSavedView(workspaceId, viewId);
            if (cancelled) return;
            applyConfig(view.config, timeSeriesSignals);
            return;
          } catch (err) {
            if (cancelled) return;
            setError(err instanceof ApiError ? err.message : 'Could not load saved view');
            navigate('/data', { replace: true });
          }
        }

        const preferred = timeSeriesSignals.find((s) => s.name === 'sales_amount') ?? timeSeriesSignals[0];
        setSignalId(preferred?.id ?? '');
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Could not load signals');
      }
    }

    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, viewId]);

  useEffect(() => {
    if (!workspaceId || !signalId) return;
    if (suppressAutoEntitiesRef.current) {
      suppressAutoEntitiesRef.current = false;
      return;
    }
    setHierarchySelections([]);
    api
      .listEntities(workspaceId, signalId, { limit: DEFAULT_ENTITY_COUNT })
      .then((entities) => setSelectedEntities(entities.map((e) => e.entityName)))
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load products'));
  }, [workspaceId, signalId]);

  useEffect(() => {
    if (suppressPeriodFromPresetRef.current) {
      suppressPeriodFromPresetRef.current = false;
      return;
    }
    // Re-suggest a sensible aggregation period whenever the date window changes —
    // the user can still override it afterward via the Period selector.
    const { from, to } = presetRange(preset);
    if (from && to) {
      setPeriod(pickDefaultPeriod(new Date(from), new Date(to)));
    } else {
      setPeriod('quarter');
    }
  }, [preset]);

  // Every leaf entity name actually needed from the server — plain picks
  // plus every hierarchy selection's already-resolved member list, deduped
  // (a leaf picked both directly and via a rolled-up ancestor should only be
  // fetched once).
  const queryEntityNames = useMemo(() => {
    const names = new Set(selectedEntities);
    for (const h of hierarchySelections) for (const n of h.memberNames) names.add(n);
    return Array.from(names);
  }, [selectedEntities, hierarchySelections]);

  // Debounced so a rapid burst of selection changes (search + check several
  // boxes, or "Select all") doesn't fire a request per click.
  const [debouncedEntities, setDebouncedEntities] = useState<string[]>(queryEntityNames);
  useEffect(() => {
    const handle = setTimeout(() => setDebouncedEntities(queryEntityNames), 250);
    return () => clearTimeout(handle);
  }, [queryEntityNames]);

  const {
    data: records = [],
    isLoading: loading,
    error: valuesQueryError,
  } = useQuery({
    queryKey: ['values', workspaceId, signalId, preset, debouncedEntities, displayUnit],
    queryFn: () => {
      const { from, to } = presetRange(preset);
      return api.listValues(workspaceId, signalId, {
        from,
        to,
        entityIds: debouncedEntities,
        displayUnit: displayUnit ?? undefined,
      });
    },
    enabled: !!workspaceId && !!signalId && debouncedEntities.length > 0,
  });

  const selectedSignal = useMemo(() => signals.find((s) => s.id === signalId), [signals, signalId]);

  // Reset to native unit whenever the selected signal (and thus its native
  // unit) changes; convertible targets are then re-derived via useQuery below.
  useEffect(() => {
    setDisplayUnit(null);
  }, [selectedSignal?.unit]);

  const { data: convertibleUnits = [] } = useQuery({
    queryKey: ['unit-targets', workspaceId, selectedSignal?.unit],
    queryFn: () => api.getConvertibleTargets(workspaceId, selectedSignal!.unit!),
    enabled: !!workspaceId && !!selectedSignal?.unit,
  });

  const highlightWindow: HighlightWindow | null = useMemo(
    () =>
      highlightOn
        ? {
            mode: highlightMode,
            startMonth: highlightStartMonth,
            endMonth: highlightEndMonth,
            weekdays: highlightWeekdays,
            color: highlightColor,
          }
        : null,
    [highlightOn, highlightMode, highlightStartMonth, highlightEndMonth, highlightWeekdays, highlightColor],
  );

  function toggleHighlightWeekday(day: number) {
    setHighlightWeekdays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()));
  }

  const currentConfig: DataViewConfig = useMemo(
    () =>
      mode === 'static'
        ? { mode: 'static', staticEntityType }
        : {
            mode: 'timeseries',
            signalId,
            preset,
            period,
            method,
            cumulative,
            groupByEntity,
            viewMode,
            chartType,
            selectedEntities,
            hierarchySelections,
            highlightOn,
            highlightMode,
            highlightStartMonth,
            highlightEndMonth,
            highlightWeekdays,
            highlightColor,
          },
    [
      mode,
      staticEntityType,
      signalId,
      preset,
      period,
      method,
      cumulative,
      groupByEntity,
      viewMode,
      chartType,
      selectedEntities,
      hierarchySelections,
      highlightOn,
      highlightMode,
      highlightStartMonth,
      highlightEndMonth,
      highlightWeekdays,
      highlightColor,
    ],
  );

  // Every leaf entity name that's part of a rolled-up hierarchy pick, mapped
  // to that pick's display label — a leaf never belongs to more than one
  // hierarchy selection at once in practice (the picker only lets you check
  // one node at a time per hierarchy), so last-wins here is a non-issue.
  const rollupLabelByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of hierarchySelections) for (const n of h.memberNames) map.set(n, h.label);
    return map;
  }, [hierarchySelections]);

  // The full set of series/rows the chart, grid, and CSV export should show —
  // plain picks by their own name, plus one entry per rolled-up hierarchy
  // selection (by its label, not its members' names).
  const effectiveSelectedEntities = useMemo(
    () => [...selectedEntities, ...hierarchySelections.map((h) => h.label)],
    [selectedEntities, hierarchySelections],
  );

  // Relabel each fetched record from its raw entity name to whichever
  // rolled-up selection it belongs to (if any) *before* filtering — multiple
  // raw records sharing the same relabeled name naturally sum together in
  // the existing per-bucket aggregation, which is what makes a parent
  // selection read as one summed series with no changes needed downstream.
  const displayRecords = useMemo(
    () => records.map((r) => ({ ...r, entityName: rollupLabelByName.get(r.entityName) ?? r.entityName })),
    [records, rollupLabelByName],
  );

  // The server now only ever returns the selected entities' rows — this is
  // just a safety net against a stale response landing after the selection
  // changed again mid-flight, not the primary filter.
  const filteredRecords = useMemo(
    () => displayRecords.filter((r) => effectiveSelectedEntities.includes(r.entityName)),
    [displayRecords, effectiveSelectedEntities],
  );

  function handleExport() {
    const data = aggregateRecords(filteredRecords, effectiveSelectedEntities, period, method, cumulative, groupByEntity);
    const headers = [groupByEntity ? 'Product' : 'Total', ...data.buckets.map((b) => b.label)];
    const rows = data.seriesNames.map((series) => [
      series,
      ...data.buckets.map((b) => {
        const v = data.matrix.get(series)?.get(b.key);
        return v === undefined ? '' : formatValue(v);
      }),
    ]);
    const suffix = cumulative ? '-cumulative' : '';
    downloadCsv(`${selectedSignal?.name ?? 'data'}-${period}-${method}${suffix}.csv`, headers, rows);
  }

  if (!currentWorkspace) {
    return null;
  }

  const displayError =
    error ?? (valuesQueryError ? (valuesQueryError instanceof ApiError ? valuesQueryError.message : 'Could not load data') : null);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Data</h1>
          <p className="page-subtitle">
            {mode === 'static'
              ? `Static attributes in ${currentWorkspace.name}.`
              : signals.length === 0
                ? `Data pulled into ${currentWorkspace.name}.`
                : `${selectedSignal?.name} ${groupByEntity ? 'by product' : '(total)'} in ${currentWorkspace.name}.`}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary" onClick={() => setSaveModalOpen(true)}>
            Save View
          </button>
          {mode === 'timeseries' && signals.length > 0 && (
            <button className="btn btn-secondary" onClick={handleExport} disabled={filteredRecords.length === 0}>
              Export CSV
            </button>
          )}
        </div>
      </div>

      {displayError && <div className="banner banner-error">{displayError}</div>}

      <div className="data-mode-toggle">
        <button
          type="button"
          className={`data-preset-btn${mode === 'timeseries' ? ' active' : ''}`}
          onClick={() => setMode('timeseries')}
        >
          Time Series
        </button>
        <button
          type="button"
          className={`data-preset-btn${mode === 'static' ? ' active' : ''}`}
          onClick={() => setMode('static')}
        >
          Static
        </button>
      </div>

      {mode === 'static' ? (
        <StaticDataView workspaceId={workspaceId} entityType={staticEntityType} onEntityTypeChange={setStaticEntityType} />
      ) : signals.length === 0 ? (
        <div className="card empty-state">
          <p>No time series data yet — set up and run a source on the Sources page first.</p>
        </div>
      ) : (
        <>
      <div className="data-controls card">
        <div className="data-controls-row">
          {(signals.length > 1 || (selectedSignal?.unit && convertibleUnits.length > 0)) && (
            <div className="data-control-group">
              <span className="data-control-label">Signal</span>
              <div className="data-control-inline">
                {signals.length > 1 && (
                  <select className="data-select" value={signalId} onChange={(e) => setSignalId(e.target.value)}>
                    {signals.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.unit ? ` (${s.unit})` : ''}
                      </option>
                    ))}
                  </select>
                )}

                {selectedSignal?.unit && convertibleUnits.length > 0 && (
                  <div className="currency-toggle">
                    <button
                      className={`currency-toggle-btn${!displayUnit ? ' active' : ''}`}
                      onClick={() => setDisplayUnit(null)}
                    >
                      {selectedSignal.unit}
                    </button>
                    {convertibleUnits.map((code) => (
                      <button
                        key={code}
                        className={`currency-toggle-btn${displayUnit === code ? ' active' : ''}`}
                        onClick={() => setDisplayUnit(code)}
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="data-control-group">
            <span className="data-control-label">Date range</span>
            <div className="data-presets">
              {PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  className={`data-preset-btn${preset === p.key ? ' active' : ''}`}
                  onClick={() => setPreset(p.key)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="data-control-group data-control-group-end">
            <span className="data-control-label">View</span>
            <div className="data-chart-toggle" style={{ marginLeft: 0 }}>
              <button
                type="button"
                className={`data-preset-btn${viewMode === 'chart' ? ' active' : ''}`}
                onClick={() => setViewMode('chart')}
              >
                Chart
              </button>
              <button
                type="button"
                className={`data-preset-btn${viewMode === 'grid' ? ' active' : ''}`}
                onClick={() => setViewMode('grid')}
              >
                Grid
              </button>
            </div>
          </div>
        </div>

        <div className="data-controls-divider" />

        <div className="data-controls-row">
          <div className="data-control-group">
            <span className="data-control-label">Aggregation</span>
            <div className="data-control-inline">
              <select className="data-select" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
                {PERIODS.map((p) => (
                  <option key={p.key} value={p.key}>
                    By {p.label}
                  </option>
                ))}
              </select>
              <select className="data-select" value={method} onChange={(e) => setMethod(e.target.value as AggregationMethod)}>
                {METHODS.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
              </select>
              <div className="data-chart-toggle" style={{ marginLeft: 0 }}>
                <button
                  type="button"
                  className={`data-preset-btn${!cumulative ? ' active' : ''}`}
                  onClick={() => setCumulative(false)}
                >
                  Per Period
                </button>
                <button
                  type="button"
                  className={`data-preset-btn${cumulative ? ' active' : ''}`}
                  onClick={() => setCumulative(true)}
                >
                  Cumulative
                </button>
              </div>
            </div>
          </div>

          <div className="data-control-group">
            <span className="data-control-label">Breakdown</span>
            <div className="data-chart-toggle" style={{ marginLeft: 0 }}>
              <button
                type="button"
                className={`data-preset-btn${groupByEntity ? ' active' : ''}`}
                onClick={() => setGroupByEntity(true)}
              >
                By Product
              </button>
              <button
                type="button"
                className={`data-preset-btn${!groupByEntity ? ' active' : ''}`}
                onClick={() => setGroupByEntity(false)}
              >
                Total
              </button>
            </div>
          </div>

          {viewMode === 'chart' && (
            <div className="data-control-group">
              <span className="data-control-label">Chart type</span>
              <div className="data-chart-toggle" style={{ marginLeft: 0 }}>
                <button
                  type="button"
                  className={`data-preset-btn${chartType === 'line' ? ' active' : ''}`}
                  onClick={() => setChartType('line')}
                >
                  Line
                </button>
                <button
                  type="button"
                  className={`data-preset-btn${chartType === 'bar' ? ' active' : ''}`}
                  onClick={() => setChartType('bar')}
                >
                  Bar
                </button>
              </div>
            </div>
          )}

          {viewMode === 'chart' && (
            <div className="data-control-group data-control-group-end">
              <span className="data-control-label">Highlight</span>
              <div className="data-chart-toggle" style={{ marginLeft: 0 }}>
                <button
                  type="button"
                  className={`data-preset-btn${highlightOn ? ' active' : ''}`}
                  onClick={() => setHighlightOn((v) => !v)}
                >
                  ✦ Highlight window
                </button>
              </div>
            </div>
          )}
        </div>

        {viewMode === 'chart' && highlightOn && (
          <div className="data-highlight-panel">
            <div className="data-chart-toggle" style={{ marginLeft: 0 }}>
              <button
                type="button"
                className={`data-preset-btn${highlightMode === 'months' ? ' active' : ''}`}
                onClick={() => setHighlightMode('months')}
              >
                Month Window
              </button>
              <button
                type="button"
                className={`data-preset-btn${highlightMode === 'weekdays' ? ' active' : ''}`}
                onClick={() => setHighlightMode('weekdays')}
              >
                Days of Week
              </button>
            </div>

            {highlightMode === 'months' ? (
              <>
                <select
                  className="data-select"
                  value={highlightStartMonth}
                  onChange={(e) => setHighlightStartMonth(Number(e.target.value))}
                >
                  {MONTH_NAMES.map((m, i) => (
                    <option key={m} value={i}>
                      {m}
                    </option>
                  ))}
                </select>
                <span className="data-highlight-connector">to</span>
                <select
                  className="data-select"
                  value={highlightEndMonth}
                  onChange={(e) => setHighlightEndMonth(Number(e.target.value))}
                >
                  {MONTH_NAMES.map((m, i) => (
                    <option key={m} value={i}>
                      {m}
                    </option>
                  ))}
                </select>
                <span className="data-highlight-connector">in every year</span>
              </>
            ) : (
              <>
                <div className="highlight-weekday-chips">
                  {WEEKDAY_NAMES.map((name, i) => (
                    <button
                      key={name}
                      type="button"
                      className={`highlight-weekday-chip${highlightWeekdays.includes(i) ? ' active' : ''}`}
                      onClick={() => toggleHighlightWeekday(i)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                {period !== 'day' && (
                  <span className="data-highlight-connector">Switch to "By Day" to see these highlighted</span>
                )}
              </>
            )}

            <div className="highlight-swatches">
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`highlight-swatch${highlightColor === c ? ' active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setHighlightColor(c)}
                  aria-label={`Use highlight color ${c}`}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="data-body">
        <EntityPicker
          workspaceId={workspaceId}
          signalId={signalId}
          selected={selectedEntities}
          onChange={setSelectedEntities}
          hierarchySelections={hierarchySelections}
          onHierarchySelectionsChange={setHierarchySelections}
        />

        <div className="data-chart-area" style={{ position: 'relative' }}>
          {loading && records.length === 0 ? (
            <LogoLoader />
          ) : (
            <>
              {/* Keep the existing chart/grid visible while a refetch is in flight
                  (e.g. changing the product selection or date range) — swapping it
                  for a blank loading state on every interaction reads as much
                  slower than it actually is. */}
              {loading && (
                <div className="data-refreshing-badge">
                  <span className="btn-spinner" /> Updating…
                </div>
              )}
              {viewMode === 'chart' ? (
                <TimeSeriesChart
                  records={filteredRecords}
                  selectedEntities={effectiveSelectedEntities}
                  chartType={chartType}
                  period={period}
                  method={method}
                  cumulative={cumulative}
                  groupByEntity={groupByEntity}
                  highlightWindow={highlightWindow}
                />
              ) : (
                <PivotGrid
                  records={filteredRecords}
                  selectedEntities={effectiveSelectedEntities}
                  period={period}
                  method={method}
                  cumulative={cumulative}
                  groupByEntity={groupByEntity}
                />
              )}
            </>
          )}
        </div>
      </div>
        </>
      )}

      {saveModalOpen && (
        <SaveViewModal
          config={currentConfig}
          onClose={() => setSaveModalOpen(false)}
          onSaved={(id) => {
            showToast('View saved', 'success');
            navigate(`/data/${id}`, { replace: true });
          }}
        />
      )}
    </div>
  );
}
