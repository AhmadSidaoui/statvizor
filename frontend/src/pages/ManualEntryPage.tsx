import { FocusEvent, KeyboardEvent, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, EntityRecord, Signal } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { SignalFormModal } from '../components/SignalFormModal';
import './DataPage.css';
import './ManualEntryPage.css';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + month + delta;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

type CellStatus = 'idle' | 'saving' | 'saved' | 'error';

export function ManualEntryPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [signalId, setSignalId] = useState('');
  const [signalModalOpen, setSignalModalOpen] = useState(false);

  const [entityType, setEntityType] = useState('');
  const [typingNewType, setTypingNewType] = useState(false);
  const [newTypeDraft, setNewTypeDraft] = useState('');

  const [rowFilter, setRowFilter] = useState('');
  const [newEntityName, setNewEntityName] = useState('');
  const [addingEntity, setAddingEntity] = useState(false);

  const now = new Date();
  const [year, setYear] = useState(now.getUTCFullYear());
  const [month, setMonth] = useState(now.getUTCMonth());

  const [dailyMatrix, setDailyMatrix] = useState<Map<string, Map<string, string>>>(new Map());
  const [staticMatrix, setStaticMatrix] = useState<Map<string, string>>(new Map());
  const [cellStatus, setCellStatus] = useState<Map<string, CellStatus>>(new Map());

  const { data: signals = [] } = useQuery({
    queryKey: ['signals', workspaceId],
    queryFn: () => api.listSignals(workspaceId),
    enabled: !!workspaceId,
  });
  // High-frequency (sub-day) signals don't fit a simple date grid — out of
  // scope for manual entry, same reasoning as the Data page's signal picker.
  const editableSignals = useMemo(() => signals.filter((s) => s.aggregationLevel !== 'high_frequency'), [signals]);
  const selectedSignal: Signal | undefined = editableSignals.find((s) => s.id === signalId);

  useEffect(() => {
    if (!signalId && editableSignals.length > 0) setSignalId(editableSignals[0].id);
  }, [editableSignals, signalId]);

  const { data: entityTypes = [] } = useQuery({
    queryKey: ['entity-types', workspaceId],
    queryFn: () => api.listEntityTypes(workspaceId),
    enabled: !!workspaceId,
  });

  useEffect(() => {
    if (!entityType && entityTypes.length > 0) setEntityType(entityTypes[0]);
    if (!entityType && entityTypes.length === 0) setTypingNewType(true);
  }, [entityTypes, entityType]);

  const { data: entities = [], isLoading: entitiesLoading } = useQuery({
    queryKey: ['manual-entities', workspaceId, entityType],
    queryFn: () => api.listAllEntities(workspaceId, undefined, entityType),
    enabled: !!workspaceId && !!entityType,
  });

  const visibleEntities = useMemo(
    () => (rowFilter ? entities.filter((e) => e.name.toLowerCase().includes(rowFilter.toLowerCase())) : entities),
    [entities, rowFilter],
  );

  const isStatic = selectedSignal?.aggregationLevel === 'static';
  const entityNames = useMemo(() => entities.map((e) => e.name), [entities]);
  const monthLastDay = daysInMonth(year, month);
  const monthDays = useMemo(() => Array.from({ length: monthLastDay }, (_, i) => i + 1), [monthLastDay]);

  const { data: dailyValues = [] } = useQuery({
    queryKey: ['manual-values-daily', workspaceId, signalId, year, month, entityNames.join('|')],
    queryFn: () =>
      api.listValues(workspaceId, signalId, {
        from: isoDate(year, month, 1),
        to: isoDate(year, month, monthLastDay),
        entityIds: entityNames,
      }),
    enabled: !!workspaceId && !!signalId && !isStatic && entityNames.length > 0,
  });

  const { data: staticData } = useQuery({
    queryKey: ['manual-values-static', workspaceId, entityType],
    queryFn: () => api.getStaticData(workspaceId, entityType),
    enabled: !!workspaceId && !!entityType && isStatic,
  });

  useEffect(() => {
    const m = new Map<string, Map<string, string>>();
    for (const v of dailyValues) {
      const day = v.timestamp.slice(8, 10);
      if (!m.has(v.entityId)) m.set(v.entityId, new Map());
      m.get(v.entityId)!.set(day, String(v.value));
    }
    setDailyMatrix(m);
    setCellStatus(new Map());
  }, [dailyValues]);

  useEffect(() => {
    if (!selectedSignal) return;
    const m = new Map<string, string>();
    for (const row of staticData?.rows ?? []) {
      const v = row.values[selectedSignal.name];
      if (v !== undefined) m.set(row.entityId, v);
    }
    setStaticMatrix(m);
    setCellStatus(new Map());
  }, [staticData, selectedSignal]);

  function setStatus(key: string, status: CellStatus) {
    setCellStatus((prev) => {
      const next = new Map(prev);
      if (status === 'idle') next.delete(key);
      else next.set(key, status);
      return next;
    });
  }

  async function saveCell(entity: EntityRecord, day: number | null, rawValue: string) {
    if (!selectedSignal) return;
    const trimmed = rawValue.trim();
    const key = day !== null ? `${entity.id}:${day}` : entity.id;
    const dateIso = day !== null ? isoDate(year, month, day) : undefined;

    setStatus(key, 'saving');
    try {
      await api.upsertManualValue(workspaceId, { entityId: entity.id, signalId: selectedSignal.id, date: dateIso, value: trimmed });
      if (day !== null) {
        setDailyMatrix((prev) => {
          const next = new Map(prev);
          const row = new Map(next.get(entity.id) ?? []);
          if (trimmed === '') row.delete(pad2(day));
          else row.set(pad2(day), trimmed);
          next.set(entity.id, row);
          return next;
        });
      } else {
        setStaticMatrix((prev) => {
          const next = new Map(prev);
          if (trimmed === '') next.delete(entity.id);
          else next.set(entity.id, trimmed);
          return next;
        });
      }
      setStatus(key, 'saved');
      setTimeout(() => setStatus(key, 'idle'), 1200);
    } catch (err) {
      setStatus(key, 'error');
      showToast(err instanceof ApiError ? err.message : 'Could not save value', 'error');
      setTimeout(() => setStatus(key, 'idle'), 2000);
    }
  }

  function handleCellBlur(entity: EntityRecord, day: number | null, original: string, e: FocusEvent<HTMLInputElement>) {
    const value = e.target.value;
    if (value.trim() === original.trim()) return;
    saveCell(entity, day, value);
  }

  function handleCellKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') e.currentTarget.blur();
  }

  async function handleAddEntity() {
    const name = newEntityName.trim();
    if (!name || !entityType) return;
    try {
      await api.createEntity(workspaceId, { name, type: entityType });
      setNewEntityName('');
      setAddingEntity(false);
      queryClient.invalidateQueries({ queryKey: ['manual-entities', workspaceId, entityType] });
      queryClient.invalidateQueries({ queryKey: ['entity-types', workspaceId] });
      showToast(`Added "${name}".`, 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not add entity', 'error');
    }
  }

  function confirmNewType() {
    const t = newTypeDraft.trim();
    if (!t) return;
    setEntityType(t);
    setTypingNewType(false);
    setNewTypeDraft('');
  }

  function rowTotal(entityId: string): number {
    const row = dailyMatrix.get(entityId);
    if (!row) return 0;
    let sum = 0;
    for (const v of row.values()) {
      const n = Number(v);
      if (!Number.isNaN(n)) sum += n;
    }
    return sum;
  }

  if (!currentWorkspace) {
    return null;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Manual Entry</h1>
          <p className="page-subtitle">
            Type sales, costs, or any other data straight into {currentWorkspace.name} — a spreadsheet, right in the
            platform.
          </p>
        </div>
      </div>

      <div className="card manual-controls">
        <div className="manual-controls-row">
          <div className="data-control-group">
            <span className="data-control-label">Signal</span>
            <div className="data-control-inline">
              {editableSignals.length > 0 && (
                <select className="data-select" value={signalId} onChange={(e) => setSignalId(e.target.value)}>
                  {editableSignals.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.unit ? ` (${s.unit})` : ''} · {s.aggregationLevel === 'static' ? 'static' : 'daily'}
                    </option>
                  ))}
                </select>
              )}
              <button type="button" className="btn btn-secondary" onClick={() => setSignalModalOpen(true)}>
                + New signal
              </button>
            </div>
          </div>

          <div className="data-control-group">
            <span className="data-control-label">Entity type</span>
            <div className="data-control-inline">
              {!typingNewType ? (
                <>
                  {entityTypes.length > 0 && (
                    <select className="data-select" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
                      {entityTypes.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  )}
                  <button type="button" className="btn btn-ghost" onClick={() => setTypingNewType(true)}>
                    + New type
                  </button>
                </>
              ) : (
                <>
                  <input
                    className="manual-inline-input"
                    autoFocus
                    value={newTypeDraft}
                    onChange={(e) => setNewTypeDraft(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && confirmNewType()}
                    placeholder="e.g. Product, Store, Employee"
                  />
                  <button type="button" className="btn btn-secondary" onClick={confirmNewType} disabled={!newTypeDraft.trim()}>
                    Use
                  </button>
                  {entityTypes.length > 0 && (
                    <button type="button" className="btn btn-ghost" onClick={() => setTypingNewType(false)}>
                      Cancel
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {!selectedSignal ? (
        <div className="card empty-state">
          <p>No editable signal yet — create one to start entering data by hand.</p>
          <button type="button" className="btn btn-primary" onClick={() => setSignalModalOpen(true)}>
            + New signal
          </button>
        </div>
      ) : !entityType ? (
        <div className="card empty-state">
          <p>Give this data an entity type (e.g. "Product") to start adding rows.</p>
        </div>
      ) : (
        <>
          <div className="card manual-row-controls">
            <input
              className="manual-inline-input"
              value={rowFilter}
              onChange={(e) => setRowFilter(e.target.value)}
              placeholder={`Filter ${entityType.toLowerCase()}s…`}
            />
            {addingEntity ? (
              <div className="manual-add-entity">
                <input
                  className="manual-inline-input"
                  autoFocus
                  value={newEntityName}
                  onChange={(e) => setNewEntityName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddEntity()}
                  placeholder={`New ${entityType.toLowerCase()} name`}
                />
                <button type="button" className="btn btn-primary" onClick={handleAddEntity} disabled={!newEntityName.trim()}>
                  Add
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setAddingEntity(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-secondary" onClick={() => setAddingEntity(true)}>
                + Add {entityType.toLowerCase()}
              </button>
            )}
          </div>

          {isStatic ? (
            <div className="card manual-grid-wrap">
              {entitiesLoading ? (
                <div className="empty-state loading-pulse">Loading…</div>
              ) : visibleEntities.length === 0 ? (
                <div className="empty-state">
                  <p>No {entityType.toLowerCase()}s yet — add one above.</p>
                </div>
              ) : (
                <table className="manual-grid manual-grid-static">
                  <thead>
                    <tr>
                      <th className="manual-grid-sticky-col">{entityType}</th>
                      <th>
                        {selectedSignal.name}
                        {selectedSignal.unit ? ` (${selectedSignal.unit})` : ''}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEntities.map((entity) => {
                      const status = cellStatus.get(entity.id) ?? 'idle';
                      const value = staticMatrix.get(entity.id) ?? '';
                      return (
                        <tr key={entity.id}>
                          <td className="manual-grid-sticky-col manual-grid-entity-name">{entity.name}</td>
                          <td className={`manual-grid-cell manual-grid-cell-${status}`}>
                            <input
                              key={value}
                              className="manual-cell-input"
                              type="text"
                              defaultValue={value}
                              onBlur={(e) => handleCellBlur(entity, null, value, e)}
                              onKeyDown={handleCellKeyDown}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          ) : (
            <>
              <div className="manual-month-nav">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    const p = addMonths(year, month, -1);
                    setYear(p.year);
                    setMonth(p.month);
                  }}
                >
                  ← Prev
                </button>
                <span className="manual-month-label">
                  {MONTH_NAMES[month]} {year}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    const n = addMonths(year, month, 1);
                    setYear(n.year);
                    setMonth(n.month);
                  }}
                >
                  Next →
                </button>
              </div>

              <div className="card manual-grid-wrap">
                {entitiesLoading ? (
                  <div className="empty-state loading-pulse">Loading…</div>
                ) : visibleEntities.length === 0 ? (
                  <div className="empty-state">
                    <p>No {entityType.toLowerCase()}s yet — add one above.</p>
                  </div>
                ) : (
                  <div className="manual-grid-scroll">
                    <table className="manual-grid">
                      <thead>
                        <tr>
                          <th className="manual-grid-sticky-col">{entityType}</th>
                          {monthDays.map((d) => (
                            <th key={d}>{d}</th>
                          ))}
                          <th className="manual-grid-total-col">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleEntities.map((entity) => (
                          <tr key={entity.id}>
                            <td className="manual-grid-sticky-col manual-grid-entity-name">{entity.name}</td>
                            {monthDays.map((d) => {
                              const key = `${entity.id}:${d}`;
                              const status = cellStatus.get(key) ?? 'idle';
                              const value = dailyMatrix.get(entity.id)?.get(pad2(d)) ?? '';
                              return (
                                <td key={d} className={`manual-grid-cell manual-grid-cell-${status}`}>
                                  <input
                                    key={value}
                                    className="manual-cell-input"
                                    type="number"
                                    inputMode="decimal"
                                    defaultValue={value}
                                    onBlur={(e) => handleCellBlur(entity, d, value, e)}
                                    onKeyDown={handleCellKeyDown}
                                  />
                                </td>
                              );
                            })}
                            <td className="manual-grid-total-col manual-grid-total-value">
                              {rowTotal(entity.id) !== 0 ? rowTotal(entity.id).toLocaleString() : '—'}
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
        </>
      )}

      {signalModalOpen && (
        <SignalFormModal
          workspaceId={workspaceId}
          onClose={() => setSignalModalOpen(false)}
          onCreated={() => {
            setSignalModalOpen(false);
            queryClient.invalidateQueries({ queryKey: ['signals', workspaceId] });
            showToast('Signal created.', 'success');
          }}
        />
      )}
    </div>
  );
}
