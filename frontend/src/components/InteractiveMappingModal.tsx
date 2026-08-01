import { DragEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, CreateSourceInput, SignalColumnInput, UploadedFile } from '../api/client';
import './InteractiveMappingModal.css';

interface SignalSlot {
  id: number;
  column: string | null;
  name: string;
  unit: string;
}

type FieldKey = 'entity' | 'timestamp' | { signalId: number };

const SIGNAL_COLORS = ['#17915a', '#d97706', '#0891b2', '#db2777', '#65a30d', '#9333ea'];
const ENTITY_COLOR = '#2f6fed';
const TIMESTAMP_COLOR = '#6f5cf0';

function fieldKeyId(key: FieldKey): string {
  return typeof key === 'string' ? key : `signal-${key.signalId}`;
}

interface Props {
  workspaceId: string;
  file: UploadedFile;
  onClose: () => void;
  onCreated: () => void;
}

let nextSignalId = 1;

export function InteractiveMappingModal({ workspaceId, file, onClose, onCreated }: Props) {
  const [sheetName, setSheetName] = useState(file.sheets[0]?.name ?? '');
  const sheet = file.sheets.find((s) => s.name === sheetName) ?? file.sheets[0];

  const [sourceName, setSourceName] = useState(file.filename.replace(/\.(xlsx|xls)$/i, ''));
  const [entityType, setEntityType] = useState('');
  const [aggregationLevel, setAggregationLevel] = useState<'daily' | 'high_frequency' | 'static'>('daily');

  const [entityColumn, setEntityColumn] = useState<string | null>(null);
  const [timestampColumn, setTimestampColumn] = useState<string | null>(null);
  const [signals, setSignals] = useState<SignalSlot[]>(() => [{ id: nextSignalId++, column: null, name: '', unit: '' }]);

  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);
  const [hoveredColumn, setHoveredColumn] = useState<string | null>(null);
  const [dragColumn, setDragColumn] = useState<string | null>(null);
  const [dragOverField, setDragOverField] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const slotRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [lines, setLines] = useState<{ id: string; x1: number; y1: number; x2: number; y2: number; color: string }[]>([]);

  function resetMappingState() {
    setEntityColumn(null);
    setTimestampColumn(null);
    setSignals([{ id: nextSignalId++, column: null, name: '', unit: '' }]);
    setSelectedColumn(null);
  }

  function handleSheetChange(name: string) {
    setSheetName(name);
    resetMappingState();
  }

  // Which field (if any) a column is currently connected to — a column can
  // only feed one field at a time, so connecting it elsewhere clears the old spot.
  function clearColumnFromAllFields(column: string) {
    if (entityColumn === column) setEntityColumn(null);
    if (timestampColumn === column) setTimestampColumn(null);
    setSignals((prev) => prev.map((s) => (s.column === column ? { ...s, column: null } : s)));
  }

  function connect(column: string, key: FieldKey) {
    clearColumnFromAllFields(column);
    if (key === 'entity') setEntityColumn(column);
    else if (key === 'timestamp') setTimestampColumn(column);
    else setSignals((prev) => prev.map((s) => (s.id === key.signalId ? { ...s, column } : s)));
    setSelectedColumn(null);
  }

  function disconnectField(key: FieldKey) {
    if (key === 'entity') setEntityColumn(null);
    else if (key === 'timestamp') setTimestampColumn(null);
    else setSignals((prev) => prev.map((s) => (s.id === key.signalId ? { ...s, column: null } : s)));
  }

  function handleChipClick(column: string) {
    setSelectedColumn((prev) => (prev === column ? null : column));
  }

  function handleFieldClick(key: FieldKey) {
    const id = fieldKeyId(key);
    const current = id === 'entity' ? entityColumn : id === 'timestamp' ? timestampColumn : signals.find((s) => `signal-${s.id}` === id)?.column ?? null;
    if (selectedColumn) {
      connect(selectedColumn, key);
    } else if (current) {
      disconnectField(key);
    }
  }

  function handleDragStart(column: string) {
    return (e: DragEvent<HTMLButtonElement>) => {
      e.dataTransfer.setData('text/plain', column);
      e.dataTransfer.effectAllowed = 'copy';
      setDragColumn(column);
    };
  }

  function handleFieldDrop(key: FieldKey) {
    return (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const column = e.dataTransfer.getData('text/plain');
      if (column) connect(column, key);
      setDragOverField(null);
      setDragColumn(null);
    };
  }

  function addSignalSlot() {
    setSignals((prev) => [...prev, { id: nextSignalId++, column: null, name: '', unit: '' }]);
  }

  function removeSignalSlot(id: number) {
    setSignals((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== id) : prev));
  }

  function updateSignal(id: number, patch: Partial<SignalSlot>) {
    setSignals((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  // Recompute the SVG connector lines from live DOM positions whenever a
  // mapping changes, the sheet switches, or the modal resizes.
  useLayoutEffect(() => {
    function recompute() {
      const container = containerRef.current;
      if (!container) return;
      const cRect = container.getBoundingClientRect();
      const next: typeof lines = [];
      function addLine(id: string, column: string | null, key: FieldKey, color: string) {
        if (!column) return;
        const chip = chipRefs.current.get(column);
        const slot = slotRefs.current.get(fieldKeyId(key));
        if (!chip || !slot) return;
        const cr = chip.getBoundingClientRect();
        const sr = slot.getBoundingClientRect();
        next.push({
          id,
          x1: cr.right - cRect.left,
          y1: cr.top + cr.height / 2 - cRect.top,
          x2: sr.left - cRect.left,
          y2: sr.top + sr.height / 2 - cRect.top,
          color,
        });
      }
      addLine('entity', entityColumn, 'entity', ENTITY_COLOR);
      addLine('timestamp', timestampColumn, 'timestamp', TIMESTAMP_COLOR);
      signals.forEach((s, i) => addLine(`signal-${s.id}`, s.column, { signalId: s.id }, SIGNAL_COLORS[i % SIGNAL_COLORS.length]));
      setLines(next);
    }
    recompute();
    const ro = new ResizeObserver(recompute);
    if (containerRef.current) ro.observe(containerRef.current);
    window.addEventListener('resize', recompute);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recompute);
    };
  }, [entityColumn, timestampColumn, signals, sheetName]);

  const columns = sheet?.columns ?? [];
  const columnFieldColor = useMemo(() => {
    const map = new Map<string, string>();
    if (entityColumn) map.set(entityColumn, ENTITY_COLOR);
    if (timestampColumn) map.set(timestampColumn, TIMESTAMP_COLOR);
    signals.forEach((s, i) => {
      if (s.column) map.set(s.column, SIGNAL_COLORS[i % SIGNAL_COLORS.length]);
    });
    return map;
  }, [entityColumn, timestampColumn, signals]);

  const validSignals = signals.filter((s) => s.column && s.name.trim());
  const canSubmit =
    Boolean(sourceName.trim()) &&
    Boolean(entityColumn) &&
    Boolean(entityType.trim()) &&
    (aggregationLevel === 'static' || Boolean(timestampColumn)) &&
    validSignals.length > 0;

  async function handleSubmit(runAfter: boolean) {
    if (!canSubmit || !sheet) return;
    setSaving(true);
    setError(null);
    try {
      const signalColumns: SignalColumnInput[] = validSignals.map((s) => ({
        column: s.column as string,
        signal: s.name.trim(),
        unit: s.unit.trim() || undefined,
      }));
      const payload: CreateSourceInput = {
        name: sourceName.trim(),
        type: 'file',
        fileId: file.id,
        sheetName: sheet.name,
        // Without this the backend defaults to row 0 regardless of what was
        // actually detected/shown here — silently misaligning every column
        // the moment the source runs, for any sheet whose real header isn't
        // on the very first row (e.g. a title banner above it).
        headerRow: sheet.headerRow,
        entityColumn: entityColumn as string,
        entityType: entityType.trim(),
        timestampColumn: aggregationLevel === 'static' ? undefined : (timestampColumn as string),
        aggregationLevel,
        signalColumns,
      };
      const created = await api.createSource(workspaceId, payload);
      if (runAfter) {
        await api.runSource(workspaceId, created.id, 'full');
      }
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create source');
    } finally {
      setSaving(false);
    }
  }

  function sampleValue(row: Record<string, unknown>, col: string): string {
    const v = row[col];
    return v === null || v === undefined ? '' : String(v);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card mapping-modal-shell" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Map "{file.filename}"</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        {file.sheets.length > 1 && (
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="mapping-sheet">Sheet</label>
            <select id="mapping-sheet" className="data-select" value={sheetName} onChange={(e) => handleSheetChange(e.target.value)}>
              {file.sheets.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} ({s.rowCount} rows)
                </option>
              ))}
            </select>
          </div>
        )}

        <p className="mapping-hint">
          Drag a column onto a field — or tap a column, then tap the field it belongs to. Tap a filled field to
          unmap it.
        </p>

        <div className="mapping-board" ref={containerRef}>
          <svg className="mapping-svg" aria-hidden="true">
            {lines.map((l) => {
              const midX = (l.x1 + l.x2) / 2;
              return (
                <path
                  key={l.id}
                  d={`M ${l.x1} ${l.y1} C ${midX} ${l.y1}, ${midX} ${l.y2}, ${l.x2} ${l.y2}`}
                  stroke={l.color}
                  strokeWidth={2.5}
                  fill="none"
                />
              );
            })}
          </svg>

          <div className="mapping-columns">
            <div className="mapping-column-title">Your columns</div>
            {columns.map((col) => {
              const color = columnFieldColor.get(col);
              return (
                <button
                  type="button"
                  key={col}
                  ref={(el) => {
                    if (el) chipRefs.current.set(col, el);
                    else chipRefs.current.delete(col);
                  }}
                  draggable
                  onDragStart={handleDragStart(col)}
                  onDragEnd={() => setDragColumn(null)}
                  onClick={() => handleChipClick(col)}
                  onMouseEnter={() => setHoveredColumn(col)}
                  onMouseLeave={() => setHoveredColumn(null)}
                  className={`mapping-chip${selectedColumn === col ? ' selected' : ''}${dragColumn === col ? ' dragging' : ''}${color ? ' connected' : ''}`}
                  style={color ? { borderColor: color, boxShadow: `0 0 0 1px ${color}` } : undefined}
                >
                  <span className="mapping-chip-name">{col}</span>
                  {sheet && sheet.sampleRows[0] && (
                    <span className="mapping-chip-sample">{sampleValue(sheet.sampleRows[0], col)}</span>
                  )}
                  {color && <span className="mapping-chip-dot" style={{ background: color }} />}
                </button>
              );
            })}
          </div>

          <div className="mapping-fields">
            <div className="mapping-column-title">Data fields</div>

            <div
              ref={(el) => {
                if (el) slotRefs.current.set('entity', el);
                else slotRefs.current.delete('entity');
              }}
              className={`mapping-slot required${entityColumn ? ' filled' : ''}${dragOverField === 'entity' ? ' drag-over' : ''}`}
              style={entityColumn ? { borderColor: ENTITY_COLOR } : undefined}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverField('entity');
              }}
              onDragLeave={() => setDragOverField(null)}
              onDrop={handleFieldDrop('entity')}
              onClick={() => handleFieldClick('entity')}
            >
              <div className="mapping-slot-label">Entity <span className="mapping-slot-req">required</span></div>
              <div className="mapping-slot-value">{entityColumn ?? 'Drop a column here'}</div>
            </div>

            {aggregationLevel !== 'static' && (
              <div
                ref={(el) => {
                  if (el) slotRefs.current.set('timestamp', el);
                  else slotRefs.current.delete('timestamp');
                }}
                className={`mapping-slot required${timestampColumn ? ' filled' : ''}${dragOverField === 'timestamp' ? ' drag-over' : ''}`}
                style={timestampColumn ? { borderColor: TIMESTAMP_COLOR } : undefined}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverField('timestamp');
                }}
                onDragLeave={() => setDragOverField(null)}
                onDrop={handleFieldDrop('timestamp')}
                onClick={() => handleFieldClick('timestamp')}
              >
                <div className="mapping-slot-label">Timestamp <span className="mapping-slot-req">required</span></div>
                <div className="mapping-slot-value">{timestampColumn ?? 'Drop a column here'}</div>
              </div>
            )}

            <div className="mapping-signals-title">Signals (values to store)</div>
            {signals.map((s, i) => {
              const color = SIGNAL_COLORS[i % SIGNAL_COLORS.length];
              return (
                <div className="mapping-signal-card" key={s.id}>
                  <div
                    ref={(el) => {
                      if (el) slotRefs.current.set(`signal-${s.id}`, el);
                      else slotRefs.current.delete(`signal-${s.id}`);
                    }}
                    className={`mapping-slot${s.column ? ' filled' : ''}${dragOverField === `signal-${s.id}` ? ' drag-over' : ''}`}
                    style={s.column ? { borderColor: color } : undefined}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverField(`signal-${s.id}`);
                    }}
                    onDragLeave={() => setDragOverField(null)}
                    onDrop={handleFieldDrop({ signalId: s.id })}
                    onClick={() => handleFieldClick({ signalId: s.id })}
                  >
                    <div className="mapping-slot-label">Signal {i + 1}</div>
                    <div className="mapping-slot-value">{s.column ?? 'Drop a column here'}</div>
                  </div>
                  <input
                    className="mapping-signal-input"
                    placeholder="Signal name (e.g. Revenue)"
                    value={s.name}
                    onChange={(e) => updateSignal(s.id, { name: e.target.value })}
                  />
                  <input
                    className="mapping-signal-input"
                    placeholder="Unit (optional)"
                    value={s.unit}
                    onChange={(e) => updateSignal(s.id, { unit: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => removeSignalSlot(s.id)}
                    disabled={signals.length === 1}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
            <button type="button" className="btn btn-secondary" onClick={addSignalSlot}>
              + Add signal
            </button>
          </div>
        </div>

        {sheet && sheet.sampleRows.length > 0 && (
          <div className="mapping-preview-wrap">
            <div className="mapping-column-title">Sample data</div>
            <div className="mapping-preview-scroll">
              <table className="connections-table mapping-preview-table">
                <thead>
                  <tr>
                    {columns.map((c) => (
                      <th key={c} className={hoveredColumn === c || selectedColumn === c ? 'mapping-col-highlight' : ''}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sheet.sampleRows.map((row, i) => (
                    <tr key={i}>
                      {columns.map((c) => (
                        <td key={c} className={hoveredColumn === c || selectedColumn === c ? 'mapping-col-highlight' : ''}>
                          {sampleValue(row, c)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="modal-grid" style={{ marginTop: 16 }}>
          <div className="field">
            <label htmlFor="mapping-source-name">Source name</label>
            <input id="mapping-source-name" value={sourceName} onChange={(e) => setSourceName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="mapping-entity-type">Entity type</label>
            <input
              id="mapping-entity-type"
              value={entityType}
              onChange={(e) => setEntityType(e.target.value)}
              placeholder="e.g. Product"
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="mapping-aggregation">Aggregation level</label>
          <select
            id="mapping-aggregation"
            className="data-select"
            value={aggregationLevel}
            onChange={(e) => setAggregationLevel(e.target.value as 'daily' | 'high_frequency' | 'static')}
          >
            <option value="daily">Daily (or coarser)</option>
            <option value="high_frequency">High-frequency (sub-day)</option>
            <option value="static">Static (no time dimension)</option>
          </select>
        </div>

        <div className="modal-actions">
          <div />
          <div className="modal-actions-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-secondary" disabled={!canSubmit || saving} onClick={() => handleSubmit(false)}>
              {saving ? 'Saving…' : 'Create Source'}
            </button>
            <button type="button" className="btn btn-primary" disabled={!canSubmit || saving} onClick={() => handleSubmit(true)}>
              {saving ? 'Saving…' : 'Create & Run Now'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
