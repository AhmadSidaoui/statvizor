import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, InventoryItem, Signal } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { InfoTooltip } from '../components/InfoTooltip';
import { RevenueDonut } from '../components/RevenueDonut';
import { KpiTile } from '../components/KpiTile';
import { LogoLoader } from '../components/LogoLoader';
import './DashboardPage.css';
import './InventoryDashboard.css';

// A single inline-editable stock figure — click in, type, blur/Enter to save.
// Saves straight through the same manual-value upsert Manual Entry uses, so
// a static signal edited here or there stays consistent everywhere it shows up.
function EditableQty({
  value,
  onSave,
  placeholder = '—',
}: {
  value: number | null;
  onSave: (next: string) => Promise<void>;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'error'>('idle');
  const editing = draft !== null;

  async function commit() {
    if (draft === null) return;
    const next = draft.trim();
    setDraft(null);
    if (next === (value !== null ? String(value) : '')) return;
    setStatus('saving');
    try {
      await onSave(next);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  return (
    <input
      className={`inventory-qty-input${status === 'error' ? ' error' : ''}${status === 'saving' ? ' saving' : ''}`}
      value={editing ? draft : (value !== null ? String(value) : '')}
      placeholder={placeholder}
      onFocus={() => setDraft(value !== null ? String(value) : '')}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

function SignalOverridePicker({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  options: Signal[];
  onChange: (signalId: string) => void;
  disabled: boolean;
}) {
  return (
    <label className="dashboard-signal-picker">
      <span className="dashboard-signal-picker-label">{label}</span>
      <select className="data-select" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not tracked</option>
        {options.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
            {s.unit ? ` (${s.unit})` : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

export function InventoryDashboard() {
  const { currentWorkspace, refresh: refreshWorkspaces } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [rowFilter, setRowFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [savingOverride, setSavingOverride] = useState<string | null>(null);

  const { data: signals = [] } = useQuery({
    queryKey: ['signals', workspaceId],
    queryFn: () => api.listSignals(workspaceId),
    enabled: !!workspaceId,
  });
  const staticSignals = useMemo(() => signals.filter((s) => s.aggregationLevel === 'static'), [signals]);

  const {
    data: summary,
    isLoading,
    error: queryError,
  } = useQuery({
    queryKey: ['inventory-summary', workspaceId],
    queryFn: () => api.getInventorySummary(workspaceId),
    enabled: !!workspaceId,
  });
  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Could not load inventory') : null;

  async function handleOverrideChange(
    field: 'stockUnitsSignalId' | 'stockWeightSignalId' | 'reorderThresholdSignalId',
    updateFn: (workspaceId: string, signalId: string | null) => Promise<unknown>,
    signalId: string,
  ) {
    setSavingOverride(field);
    try {
      await updateFn(workspaceId, signalId || null);
      await refreshWorkspaces();
      queryClient.invalidateQueries({ queryKey: ['inventory-summary', workspaceId] });
      showToast('Inventory tracking updated.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not update inventory tracking', 'error');
    } finally {
      setSavingOverride(null);
    }
  }

  async function handleQtySave(item: InventoryItem, signalId: string | null, next: string) {
    if (!signalId) return;
    await api.upsertManualValue(workspaceId, { entityId: item.entityId, signalId, value: next });
    queryClient.invalidateQueries({ queryKey: ['inventory-summary', workspaceId] });
  }

  const items = summary?.items ?? [];
  const visibleItems = useMemo(
    () =>
      items
        .filter((i) => !rowFilter || i.entityName.toLowerCase().includes(rowFilter.toLowerCase()))
        .filter((i) => !typeFilter || i.entityType === typeFilter),
    [items, rowFilter, typeFilter],
  );
  const lowStockItems = useMemo(() => items.filter((i) => i.isLow), [items]);

  if (!currentWorkspace) return null;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Inventory</h1>
          <p className="page-subtitle">Stock levels for {currentWorkspace.name}.</p>
        </div>
        <div className="dashboard-header-controls">
          <SignalOverridePicker
            label="Stock units"
            value={currentWorkspace.stockUnitsSignalId ?? ''}
            options={staticSignals}
            disabled={savingOverride === 'stockUnitsSignalId'}
            onChange={(id) => handleOverrideChange('stockUnitsSignalId', api.updateWorkspaceStockUnitsSignal, id)}
          />
          <SignalOverridePicker
            label="Stock weight"
            value={currentWorkspace.stockWeightSignalId ?? ''}
            options={staticSignals}
            disabled={savingOverride === 'stockWeightSignalId'}
            onChange={(id) => handleOverrideChange('stockWeightSignalId', api.updateWorkspaceStockWeightSignal, id)}
          />
          <SignalOverridePicker
            label="Reorder threshold"
            value={currentWorkspace.reorderThresholdSignalId ?? ''}
            options={staticSignals}
            disabled={savingOverride === 'reorderThresholdSignalId'}
            onChange={(id) => handleOverrideChange('reorderThresholdSignalId', api.updateWorkspaceReorderThresholdSignal, id)}
          />
        </div>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      {isLoading ? (
        <div className="card">
          <LogoLoader />
        </div>
      ) : !summary?.available ? (
        <div className="card inventory-setup-card">
          <div className="empty-state">
            <p>
              Pick a <strong>Stock units</strong> or <strong>Stock weight</strong> signal above to start tracking
              inventory. If you don't have one yet, add stock levels as a static signal on the{' '}
              <Link to="/manual-entry">Manual Entry</Link> page, then come back and select it here.
            </p>
            {staticSignals.length === 0 && (
              <p className="inventory-setup-hint">
                No static signals exist yet in this workspace — static signals hold a current snapshot value per
                item (like stock on hand), rather than a daily history.
              </p>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="kpi-strip">
            <KpiTile
              label="SKUs Tracked"
              value={summary.totalSkusTracked}
              icon="🏷️"
              info="Distinct items with at least one recorded stock level."
            />
            {summary.totalUnitsInStock !== null && (
              <KpiTile
                label="Units In Stock"
                value={summary.totalUnitsInStock}
                unit={summary.unitsUnit}
                icon="📦"
                info={`Total on hand quantity across all items tracked by ${summary.stockUnitsSignalName}.`}
              />
            )}
            {summary.totalWeightInStock !== null && (
              <KpiTile
                label="Weight In Stock"
                value={summary.totalWeightInStock}
                unit={summary.weightUnit}
                icon="⚖️"
                info={`Total on hand weight across all items tracked by ${summary.stockWeightSignalName}.`}
              />
            )}
            <KpiTile
              label="Low Stock"
              value={summary.lowStockCount}
              icon="⚠️"
              info="Items currently below their own reorder threshold. Set a Reorder threshold signal above to enable this."
            />
            <KpiTile
              label="Needs Recount"
              value={summary.staleCount}
              icon="🕓"
              info="Items whose stock figure hasn't been updated in 30+ days — likely due for a physical recount."
            />
          </div>

          <div className="dashboard-grid">
            <div className="dashboard-col">
              <div className="card panel">
                <InfoTooltip title="Stock by Category">
                  How many tracked SKUs fall into each item type, by count — not weighted by quantity or value.
                </InfoTooltip>
                <div className="panel-head">
                  <h2>Stock by Category</h2>
                  <span className="panel-sub">By SKU count</span>
                </div>
                {summary.byType.length === 0 ? (
                  <div className="empty-state">No tracked items yet.</div>
                ) : (
                  <RevenueDonut
                    data={summary.byType.map((t) => ({ id: t.type, label: t.type, value: t.skuCount }))}
                    currency={null}
                  />
                )}
              </div>
            </div>

            <div className="dashboard-col">
              <div className="card panel">
                <InfoTooltip title="Low Stock">
                  Items currently below their reorder threshold, lowest margin to threshold first.
                </InfoTooltip>
                <div className="panel-head">
                  <h2>Low Stock</h2>
                  <span className="panel-sub">{lowStockItems.length} item{lowStockItems.length === 1 ? '' : 's'}</span>
                </div>
                {lowStockItems.length === 0 ? (
                  <div className="empty-state">
                    {summary.byType.length === 0
                      ? 'No tracked items yet.'
                      : "Nothing's below its reorder threshold right now."}
                  </div>
                ) : (
                  <div className="top-products-table-scroll">
                    <table className="connections-table">
                      <thead>
                        <tr>
                          <th>Item</th>
                          <th>On hand</th>
                          <th>Threshold</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lowStockItems.map((i) => (
                          <tr key={i.entityId}>
                            <td className="conn-name">{i.entityName}</td>
                            <td>{i.unitsQty ?? i.weightQty}</td>
                            <td>{i.reorderThreshold}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="card inventory-table-card">
            <div className="panel-head">
              <h2>Stock Levels</h2>
              <div className="inventory-table-filters">
                {summary.byType.length > 1 && (
                  <select className="data-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                    <option value="">All types</option>
                    {summary.byType.map((t) => (
                      <option key={t.type} value={t.type}>
                        {t.type}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  className="inventory-filter-input"
                  placeholder="Filter items…"
                  value={rowFilter}
                  onChange={(e) => setRowFilter(e.target.value)}
                />
              </div>
            </div>
            {visibleItems.length === 0 ? (
              <div className="empty-state">No items match.</div>
            ) : (
              <div className="top-products-table-scroll">
                <table className="connections-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Type</th>
                      {summary.stockUnitsSignalName && <th>Units{summary.unitsUnit ? ` (${summary.unitsUnit})` : ''}</th>}
                      {summary.stockWeightSignalName && <th>Weight{summary.weightUnit ? ` (${summary.weightUnit})` : ''}</th>}
                      <th>Reorder at</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleItems.map((i) => (
                      <tr key={i.entityId}>
                        <td className="conn-name">{i.entityName}</td>
                        <td>{i.entityType}</td>
                        {summary.stockUnitsSignalName && (
                          <td>
                            <EditableQty
                              value={i.unitsQty}
                              onSave={(next) => handleQtySave(i, currentWorkspace.stockUnitsSignalId, next)}
                            />
                          </td>
                        )}
                        {summary.stockWeightSignalName && (
                          <td>
                            <EditableQty
                              value={i.weightQty}
                              onSave={(next) => handleQtySave(i, currentWorkspace.stockWeightSignalId, next)}
                            />
                          </td>
                        )}
                        <td>
                          <EditableQty
                            value={i.reorderThreshold}
                            onSave={(next) => handleQtySave(i, currentWorkspace.reorderThresholdSignalId, next)}
                          />
                        </td>
                        <td>
                          {i.isLow && <span className="badge badge-error">Low</span>}
                          {i.isStale && <span className="badge badge-neutral">Stale</span>}
                          {!i.isLow && !i.isStale && <span className="badge badge-success">OK</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
