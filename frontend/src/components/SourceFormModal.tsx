import { ChangeEvent, FormEvent, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  api,
  ApiError,
  Connection,
  CreateSourceInput,
  DataSource,
  SheetPreview,
  SignalColumnInput,
  UploadedFile,
} from '../api/client';
import './ConnectionFormModal.css';

interface Props {
  workspaceId: string;
  connections: Connection[];
  existingSource?: DataSource;
  // An already-uploaded file (e.g. from the Dashboard's drag-and-drop) to
  // start the create-new-source flow from, skipping the re-upload step.
  // Ignored when existingSource is set.
  prefilledFile?: UploadedFile;
  onClose: () => void;
  onSaved: () => void;
}

type SourceType = 'sql' | 'file' | 'formula';

const EMPTY_SIGNAL_COLUMN: SignalColumnInput = { column: '', signal: '', unit: '' };
// Formula sources always write to exactly one target signal — 'result' is a
// fixed internal column name, never shown to the user (there's no real query
// column to name it after, unlike sql/file sources).
const FORMULA_RESULT_COLUMN = 'result';

const selectStyle = {
  border: '1px solid var(--color-border)',
  borderRadius: 6,
  padding: '9px 11px',
  fontSize: 14,
  width: '100%',
} as const;

function emptyForm(connectionId: string): CreateSourceInput {
  return {
    name: '',
    type: 'sql',
    connectionId,
    query: '',
    queryStartMode: '',
    queryStartValue: '',
    queryEndMode: '',
    queryEndValue: '',
    entityColumn: '',
    entityType: '',
    timestampColumn: '',
    aggregationLevel: 'daily',
    signalColumns: [{ ...EMPTY_SIGNAL_COLUMN }],
  };
}

function emptyFormulaForm(): CreateSourceInput {
  return {
    name: '',
    type: 'formula',
    formula: '',
    entityType: '',
    // Only DailyValue lookups are supported today — signal() reads a date's
    // value, and high-frequency/static signals don't have one "the" value
    // per date the same way.
    aggregationLevel: 'daily',
    signalColumns: [{ column: FORMULA_RESULT_COLUMN, signal: '' }],
  };
}

// One bound (start or end) of the {{startDate}}/{{endDate}} query window —
// either a fixed date the user picks, or a raw SQL expression they write
// (e.g. "DATEADD(day, -7, GETDATE())") for a moving window. Unset until the
// user opts in, since most queries don't need this at all.
function QueryBoundField({
  label,
  placeholder,
  mode,
  value,
  onModeChange,
  onValueChange,
}: {
  label: string;
  placeholder: string;
  mode: 'date' | 'expression' | '' | undefined;
  value: string | undefined;
  onModeChange: (mode: 'date' | 'expression' | '') => void;
  onValueChange: (value: string) => void;
}) {
  if (!mode) {
    return (
      <button type="button" className="btn btn-ghost" onClick={() => onModeChange('date')} style={{ fontSize: 12.5 }}>
        + Set {label.toLowerCase()}
      </button>
    );
  }
  return (
    <div className="field">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <label style={{ margin: 0 }}>{label}</label>
        <button type="button" className="btn btn-ghost" onClick={() => onModeChange('')} style={{ fontSize: 12 }}>
          Remove
        </button>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
        <select
          value={mode}
          onChange={(e) => onModeChange(e.target.value as 'date' | 'expression')}
          style={{ ...selectStyle, width: 150 }}
        >
          <option value="date">Fixed date</option>
          <option value="expression">SQL expression</option>
        </select>
        {mode === 'date' ? (
          <input
            type="date"
            value={value ?? ''}
            onChange={(e) => onValueChange(e.target.value)}
            style={{ flex: 1 }}
          />
        ) : (
          <input
            value={value ?? ''}
            onChange={(e) => onValueChange(e.target.value)}
            placeholder={placeholder}
            style={{ flex: 1, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5 }}
          />
        )}
      </div>
    </div>
  );
}

function formFromUploadedFile(file: UploadedFile): CreateSourceInput {
  const firstSheet = file.sheets[0];
  return {
    // Strip the extension so it reads as a name, not a filename — the user
    // can still rename it before saving.
    name: file.filename.replace(/\.[^./\\]+$/, ''),
    type: 'file',
    fileId: file.id,
    sheetName: firstSheet?.name ?? '',
    headerRow: firstSheet?.headerRow ?? 0,
    entityColumn: '',
    entityType: '',
    timestampColumn: '',
    aggregationLevel: 'daily',
    signalColumns: [{ ...EMPTY_SIGNAL_COLUMN }],
  };
}

function formFromSource(source: DataSource): CreateSourceInput {
  return {
    name: source.name,
    // Manual-entry sources are a synthetic internal bookkeeping row, never
    // editable through this form — this modal only ever opens for sql/file/formula.
    type: source.type === 'sql' || source.type === 'formula' ? source.type : 'file',
    connectionId: source.connectionId ?? undefined,
    query: source.query ?? '',
    queryStartMode: source.queryStartMode ?? '',
    queryStartValue: source.queryStartValue ?? '',
    queryEndMode: source.queryEndMode ?? '',
    queryEndValue: source.queryEndValue ?? '',
    fileId: source.fileId ?? undefined,
    sheetName: source.sheetName ?? undefined,
    headerRow: source.headerRow,
    formula: source.formula ?? '',
    entityColumn: source.entityColumn,
    entityType: source.entityType,
    timestampColumn: source.timestampColumn ?? '',
    aggregationLevel: source.aggregationLevel,
    signalColumns: source.signalColumns.length > 0 ? source.signalColumns : [{ ...EMPTY_SIGNAL_COLUMN }],
    parentEntityColumn: source.parentEntityColumn ?? undefined,
    parentEntityType: source.parentEntityType ?? undefined,
    hierarchyId: source.hierarchyId ?? undefined,
  };
}

export function SourceFormModal({ workspaceId, connections, existingSource, prefilledFile, onClose, onSaved }: Props) {
  const [sourceType, setSourceType] = useState<SourceType>(
    existingSource?.type === 'sql' || existingSource?.type === 'formula'
      ? existingSource.type
      : existingSource || prefilledFile
        ? 'file'
        : 'sql',
  );
  const [form, setForm] = useState<CreateSourceInput>(() => {
    if (existingSource) return formFromSource(existingSource);
    if (prefilledFile) return formFromUploadedFile(prefilledFile);
    return emptyForm(connections[0]?.id ?? '');
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(prefilledFile ?? null);
  const [uploading, setUploading] = useState(false);
  const [selectedSheetName, setSelectedSheetName] = useState<string>(prefilledFile?.sheets[0]?.name ?? '');
  // Overrides uploadedFile's auto-detected preview once the user adjusts the
  // header row — re-fetched from the stored bytes, no re-upload needed.
  const [headerRowOverride, setHeaderRowOverride] = useState<SheetPreview | null>(null);
  const [reparsing, setReparsing] = useState(false);

  const [hierarchyMappingOn, setHierarchyMappingOn] = useState(Boolean(existingSource?.hierarchyId));
  const [creatingHierarchy, setCreatingHierarchy] = useState(false);
  const [newHierarchyName, setNewHierarchyName] = useState('');
  const queryClient = useQueryClient();
  const { data: hierarchies = [] } = useQuery({
    queryKey: ['hierarchies', workspaceId],
    queryFn: () => api.listHierarchies(workspaceId),
    enabled: !!workspaceId,
  });

  async function handleCreateHierarchyInline() {
    const name = newHierarchyName.trim();
    if (!name) return;
    try {
      const h = await api.createHierarchy(workspaceId, name);
      queryClient.invalidateQueries({ queryKey: ['hierarchies', workspaceId] });
      update('hierarchyId', h.id);
      setNewHierarchyName('');
      setCreatingHierarchy(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create hierarchy');
    }
  }

  const selectedSheet: SheetPreview | undefined =
    headerRowOverride ?? uploadedFile?.sheets.find((s) => s.name === selectedSheetName);

  function update<K extends keyof CreateSourceInput>(key: K, value: CreateSourceInput[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function updateSignalColumn(index: number, patch: Partial<SignalColumnInput>) {
    setForm((f) => ({
      ...f,
      signalColumns: f.signalColumns.map((sc, i) => (i === index ? { ...sc, ...patch } : sc)),
    }));
  }

  function addSignalColumn() {
    setForm((f) => ({ ...f, signalColumns: [...f.signalColumns, { ...EMPTY_SIGNAL_COLUMN }] }));
  }

  function removeSignalColumn(index: number) {
    setForm((f) => ({ ...f, signalColumns: f.signalColumns.filter((_, i) => i !== index) }));
  }

  function switchType(type: SourceType) {
    setSourceType(type);
    if (type === 'formula') {
      // Formula and sql/file forms share little beyond name/entityType —
      // swap in a clean formula form rather than dragging along stale
      // query/file/column state a formula source never uses.
      setForm((f) => ({ ...emptyFormulaForm(), name: f.name, entityType: f.entityType }));
    } else if (sourceType === 'formula') {
      setForm((f) => ({ ...emptyForm(connections[0]?.id ?? ''), type, name: f.name, entityType: f.entityType }));
    } else {
      update('type', type);
    }
  }

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const result = await api.uploadFile(workspaceId, file);
      setUploadedFile(result);
      setHeaderRowOverride(null);
      const firstSheet = result.sheets[0];
      setSelectedSheetName(firstSheet?.name ?? '');
      update('fileId', result.id);
      update('sheetName', firstSheet?.name ?? '');
      update('headerRow', firstSheet?.headerRow ?? 0);
      // Column names are known up front for files, so clear any stale free-text mapping.
      update('entityColumn', '');
      update('timestampColumn', '');
      update('signalColumns', [{ ...EMPTY_SIGNAL_COLUMN }]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not read that file');
    } finally {
      setUploading(false);
    }
  }

  function handleSheetChange(name: string) {
    setSelectedSheetName(name);
    setHeaderRowOverride(null);
    update('sheetName', name);
    update('headerRow', uploadedFile?.sheets.find((s) => s.name === name)?.headerRow ?? 0);
    update('entityColumn', '');
    update('timestampColumn', '');
    update('signalColumns', [{ ...EMPTY_SIGNAL_COLUMN }]);
  }

  // Only meaningful for a freshly-uploaded file, where the raw bytes are
  // already sitting on the server (uploadedFile.id) and can be re-parsed
  // on demand. In edit mode the header row is still editable below, just
  // without a live sample-row preview refresh.
  async function handleHeaderRowChange(oneIndexedRow: number) {
    const zeroIndexed = Math.max(0, oneIndexedRow - 1);
    update('headerRow', zeroIndexed);
    update('entityColumn', '');
    update('timestampColumn', '');
    update('signalColumns', [{ ...EMPTY_SIGNAL_COLUMN }]);
    if (!uploadedFile || !selectedSheetName) return;
    setReparsing(true);
    setError(null);
    try {
      const preview = await api.previewSheet(workspaceId, uploadedFile.id, selectedSheetName, zeroIndexed);
      setHeaderRowOverride(preview);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not re read that header row');
    } finally {
      setReparsing(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const cleanedSignalColumns = form.signalColumns
        .filter((sc) => sc.column && sc.signal)
        .map((sc) => ({ ...sc, unit: sc.unit || undefined }));
      const payload: CreateSourceInput = { ...form, signalColumns: cleanedSignalColumns };
      // CreateSourceDto only accepts 'date'/'expression' (unlike update, ''
      // isn't valid there — nothing to "clear" on a brand-new source), so an
      // unset bound must be omitted rather than sent as ''.
      if (!existingSource) {
        if (!payload.queryStartMode) {
          delete payload.queryStartMode;
          delete payload.queryStartValue;
        }
        if (!payload.queryEndMode) {
          delete payload.queryEndMode;
          delete payload.queryEndValue;
        }
      }
      if (existingSource) {
        await api.updateSource(workspaceId, existingSource.id, payload);
      } else {
        await api.createSource(workspaceId, payload);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save source');
    } finally {
      setSaving(false);
    }
  }

  function updateAggregationLevel(level: 'daily' | 'high_frequency' | 'static') {
    setForm((f) => ({
      ...f,
      aggregationLevel: level,
      // No time dimension for static sources — clear any stale mapping.
      timestampColumn: level === 'static' ? '' : f.timestampColumn,
    }));
  }

  const fileColumns = selectedSheet?.columns ?? [];
  const hierarchyMappingComplete =
    !hierarchyMappingOn ||
    Boolean(form.parentEntityColumn?.trim() && form.parentEntityType?.trim() && form.hierarchyId);
  const canSubmit =
    (sourceType === 'sql'
      ? Boolean(form.query)
      : sourceType === 'formula'
        ? Boolean(form.formula && form.entityType && form.signalColumns[0]?.signal)
        : Boolean(uploadedFile && selectedSheetName) || Boolean(existingSource && form.fileId && form.sheetName)) &&
    hierarchyMappingComplete;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" style={{ width: 660 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{existingSource ? 'Edit Data Source' : 'New Data Source'}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        <div className="modal-actions" style={{ marginTop: 0, paddingTop: 0, borderTop: 'none', marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className={sourceType === 'sql' ? 'btn btn-primary' : 'btn btn-secondary'}
              onClick={() => switchType('sql')}
            >
              SQL Query
            </button>
            <button
              type="button"
              className={sourceType === 'file' ? 'btn btn-primary' : 'btn btn-secondary'}
              onClick={() => switchType('file')}
            >
              Excel Upload
            </button>
            <button
              type="button"
              className={sourceType === 'formula' ? 'btn btn-primary' : 'btn btn-secondary'}
              onClick={() => switchType('formula')}
            >
              Formula
            </button>
          </div>
          <div />
        </div>

        <form onSubmit={handleSave}>
          <div className="modal-grid">
            <div className="field">
              <label htmlFor="source-name">Source name</label>
              <input
                id="source-name"
                required
                value={form.name}
                onChange={(e) => update('name', e.target.value)}
                placeholder="e.g. Sales"
              />
            </div>
            {sourceType === 'sql' && (
              <div className="field">
                <label htmlFor="source-connection">Connection</label>
                <select
                  id="source-connection"
                  value={form.connectionId}
                  onChange={(e) => update('connectionId', e.target.value)}
                  style={selectStyle}
                >
                  {connections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {sourceType === 'sql' ? (
            <div className="field">
              <label htmlFor="source-query">SQL query</label>
              <textarea
                id="source-query"
                required
                rows={7}
                value={form.query}
                onChange={(e) => update('query', e.target.value)}
                placeholder="SELECT ..."
                style={{
                  width: '100%',
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  fontSize: 12.5,
                  border: '1px solid var(--color-border)',
                  borderRadius: 6,
                  padding: '9px 11px',
                  resize: 'vertical',
                }}
              />
              <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 4 }}>
                Optional: write <code>{'{{startDate}}'}</code> and/or <code>{'{{endDate}}'}</code> anywhere in the
                query above (e.g. in a <code>WHERE</code> clause), and set what they resolve to below — re-rendered
                fresh every run, so a moving window doesn't need to be hardcoded into the SQL text.
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
                <QueryBoundField
                  label="Start date"
                  placeholder="e.g. DATEADD(day, -7, GETDATE())"
                  mode={form.queryStartMode}
                  value={form.queryStartValue}
                  onModeChange={(m) => update('queryStartMode', m)}
                  onValueChange={(v) => update('queryStartValue', v)}
                />
                <QueryBoundField
                  label="End date"
                  placeholder="e.g. GETDATE()"
                  mode={form.queryEndMode}
                  value={form.queryEndValue}
                  onModeChange={(m) => update('queryEndMode', m)}
                  onValueChange={(v) => update('queryEndValue', v)}
                />
              </div>
            </div>
          ) : sourceType === 'formula' ? (
            <div className="field">
              <label htmlFor="source-formula">Formula</label>
              <textarea
                id="source-formula"
                required
                rows={4}
                value={form.formula ?? ''}
                onChange={(e) => update('formula', e.target.value)}
                placeholder="signal('quantity') * signal('unit_price')"
                style={{
                  width: '100%',
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  fontSize: 12.5,
                  border: '1px solid var(--color-border)',
                  borderRadius: 6,
                  padding: '9px 11px',
                  resize: 'vertical',
                }}
              />
              <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 4 }}>
                Reference other signals with <code>signal('code')</code> — evaluated once per entity, on every date
                where <em>all</em> referenced signals have a value. An entity/date missing one is skipped, not
                errored. Basic arithmetic only: <code>+ - * / ( )</code> and <code>Math</code>.
              </div>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="source-file">Excel file (.xlsx)</label>
              <input id="source-file" type="file" accept=".xlsx,.xls" onChange={handleFileSelected} />
              {uploading && <div style={{ fontSize: 12.5, color: 'var(--color-text-muted)', marginTop: 6 }}>Reading file…</div>}

              {(uploadedFile || (existingSource && form.type === 'file')) && (
                <div className="field" style={{ marginTop: 12 }}>
                  <label htmlFor="header-row">Header row</label>
                  <input
                    id="header-row"
                    type="number"
                    min={1}
                    value={(form.headerRow ?? 0) + 1}
                    onChange={(e) => handleHeaderRowChange(Number(e.target.value))}
                    style={{ width: 100 }}
                    disabled={reparsing}
                  />
                  <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 4 }}>
                    Which row of the sheet has your column names — rows above it (e.g. a title) are ignored.
                    {reparsing && ' Re reading…'}
                  </div>
                </div>
              )}

              {uploadedFile && (
                <>
                  <div style={{ marginTop: 12 }}>
                    <label htmlFor="source-sheet">Sheet</label>
                    <select
                      id="source-sheet"
                      value={selectedSheetName}
                      onChange={(e) => handleSheetChange(e.target.value)}
                      style={selectStyle}
                    >
                      {uploadedFile.sheets.map((s) => (
                        <option key={s.name} value={s.name}>
                          {s.name} ({s.rowCount} rows)
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedSheet && selectedSheet.sampleRows.length > 0 && (
                    <div style={{ overflowX: 'auto', marginTop: 12 }}>
                      <table className="connections-table" style={{ fontSize: 12 }}>
                        <thead>
                          <tr>
                            {selectedSheet.columns.map((c) => (
                              <th key={c}>{c}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {selectedSheet.sampleRows.map((row, i) => (
                            <tr key={i}>
                              {selectedSheet.columns.map((c) => (
                                <td key={c}>{String(row[c] ?? '')}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="modal-grid">
            {sourceType !== 'formula' && (
              <div className="field">
                <label htmlFor="entity-column">Entity column</label>
                {sourceType === 'file' && fileColumns.length > 0 ? (
                  <select
                    id="entity-column"
                    required
                    value={form.entityColumn}
                    onChange={(e) => update('entityColumn', e.target.value)}
                    style={selectStyle}
                  >
                    <option value="" disabled>
                      Choose a column…
                    </option>
                    {fileColumns.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="entity-column"
                    required
                    value={form.entityColumn}
                    onChange={(e) => update('entityColumn', e.target.value)}
                    placeholder="e.g. item"
                  />
                )}
              </div>
            )}
            <div className="field">
              <label htmlFor="entity-type">Entity type</label>
              <input
                id="entity-type"
                required
                value={form.entityType}
                onChange={(e) => update('entityType', e.target.value)}
                placeholder="e.g. Product"
              />
              {sourceType === 'formula' && (
                <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 4 }}>
                  Only entities of this type are considered when evaluating the formula.
                </div>
              )}
            </div>
          </div>

          {sourceType !== 'formula' && (
            <div className="modal-grid">
              {form.aggregationLevel === 'static' ? (
                <div />
              ) : (
                <div className="field">
                  <label htmlFor="timestamp-column">Timestamp column</label>
                  {sourceType === 'file' && fileColumns.length > 0 ? (
                    <select
                      id="timestamp-column"
                      required
                      value={form.timestampColumn}
                      onChange={(e) => update('timestampColumn', e.target.value)}
                      style={selectStyle}
                    >
                      <option value="" disabled>
                        Choose a column…
                      </option>
                      {fileColumns.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="timestamp-column"
                      required
                      value={form.timestampColumn ?? ''}
                      onChange={(e) => update('timestampColumn', e.target.value)}
                      placeholder="e.g. sales_date"
                    />
                  )}
                </div>
              )}
              <div className="field">
                <label htmlFor="aggregation-level">Aggregation level</label>
                <select
                  id="aggregation-level"
                  value={form.aggregationLevel}
                  onChange={(e) => updateAggregationLevel(e.target.value as 'daily' | 'high_frequency' | 'static')}
                  style={selectStyle}
                >
                  <option value="daily">Daily (or coarser)</option>
                  <option value="high_frequency">High frequency (sub day)</option>
                  <option value="static">Static (no time dimension)</option>
                </select>
              </div>
            </div>
          )}

          {sourceType === 'formula' ? (
            <div className="field">
              <label htmlFor="target-signal">Target signal (overwritten with the formula's result)</label>
              <input
                id="target-signal"
                required
                value={form.signalColumns[0]?.signal ?? ''}
                onChange={(e) => updateSignalColumn(0, { column: FORMULA_RESULT_COLUMN, signal: e.target.value })}
                placeholder="e.g. sales_amount"
              />
            </div>
          ) : (
          <div className="field">
            <label>Signal columns (value columns to store)</label>
            {form.signalColumns.map((sc, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                {sourceType === 'file' && fileColumns.length > 0 ? (
                  <select
                    value={sc.column}
                    onChange={(e) => updateSignalColumn(i, { column: e.target.value })}
                    style={{ ...selectStyle, flex: 1 }}
                  >
                    <option value="" disabled>
                      Choose a column…
                    </option>
                    {fileColumns.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={sc.column}
                    onChange={(e) => updateSignalColumn(i, { column: e.target.value })}
                    placeholder="Query column"
                    style={{ flex: 1 }}
                  />
                )}
                <input
                  value={sc.signal}
                  onChange={(e) => updateSignalColumn(i, { signal: e.target.value })}
                  placeholder="Signal name"
                  style={{ flex: 1 }}
                />
                <input
                  value={sc.unit ?? ''}
                  onChange={(e) => updateSignalColumn(i, { unit: e.target.value })}
                  placeholder="Unit (optional)"
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => removeSignalColumn(i)}
                  disabled={form.signalColumns.length === 1}
                >
                  ✕
                </button>
              </div>
            ))}
            <button type="button" className="btn btn-secondary" onClick={addSignalColumn}>
              + Add signal column
            </button>
          </div>
          )}

          {sourceType !== 'formula' && (
          <div className="field">
            {!hierarchyMappingOn ? (
              <button type="button" className="btn btn-ghost" onClick={() => setHierarchyMappingOn(true)}>
                + Add hierarchy mapping (optional)
              </button>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <label style={{ margin: 0 }}>Hierarchy mapping</label>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setHierarchyMappingOn(false);
                      update('parentEntityColumn', '');
                      update('parentEntityType', '');
                      update('hierarchyId', '');
                    }}
                  >
                    Remove
                  </button>
                </div>
                <p style={{ fontSize: 12, color: 'var(--color-text-muted)', margin: '2px 0 10px' }}>
                  Every row's entity also gets a parent from this column, linked into the hierarchy you pick — e.g.
                  map a "category" column so products land under their category automatically.
                </p>
                <div className="modal-grid">
                  <div className="field">
                    <label htmlFor="parent-entity-column">Parent entity column</label>
                    {sourceType === 'file' && fileColumns.length > 0 ? (
                      <select
                        id="parent-entity-column"
                        value={form.parentEntityColumn ?? ''}
                        onChange={(e) => update('parentEntityColumn', e.target.value)}
                        style={selectStyle}
                      >
                        <option value="" disabled>
                          Choose a column…
                        </option>
                        {fileColumns.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id="parent-entity-column"
                        value={form.parentEntityColumn ?? ''}
                        onChange={(e) => update('parentEntityColumn', e.target.value)}
                        placeholder="e.g. category"
                      />
                    )}
                  </div>
                  <div className="field">
                    <label htmlFor="parent-entity-type">Parent entity type</label>
                    <input
                      id="parent-entity-type"
                      value={form.parentEntityType ?? ''}
                      onChange={(e) => update('parentEntityType', e.target.value)}
                      placeholder="e.g. Category"
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="hierarchy-select">Hierarchy</label>
                  {!creatingHierarchy ? (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <select
                        id="hierarchy-select"
                        value={form.hierarchyId ?? ''}
                        onChange={(e) => update('hierarchyId', e.target.value)}
                        style={selectStyle}
                      >
                        <option value="" disabled>
                          Choose a hierarchy…
                        </option>
                        {hierarchies.map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name}
                          </option>
                        ))}
                      </select>
                      <button type="button" className="btn btn-secondary" onClick={() => setCreatingHierarchy(true)}>
                        + New
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        autoFocus
                        value={newHierarchyName}
                        onChange={(e) => setNewHierarchyName(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleCreateHierarchyInline()}
                        placeholder="e.g. Product Hierarchy"
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={handleCreateHierarchyInline}
                        disabled={!newHierarchyName.trim()}
                      >
                        Create
                      </button>
                      <button type="button" className="btn btn-ghost" onClick={() => setCreatingHierarchy(false)}>
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
          )}

          <div className="modal-actions">
            <div />
            <div className="modal-actions-right">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving || !canSubmit}>
                {saving ? 'Saving…' : existingSource ? 'Save Changes' : 'Save Source'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
