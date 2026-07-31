import { ChangeEvent, FormEvent, useState } from 'react';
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
  onClose: () => void;
  onSaved: () => void;
}

type SourceType = 'sql' | 'file';

const EMPTY_SIGNAL_COLUMN: SignalColumnInput = { column: '', signal: '', unit: '' };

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
    // editable through this form — this modal only ever opens for sql/file.
    type: source.type === 'sql' ? 'sql' : 'file',
    connectionId: source.connectionId ?? undefined,
    query: source.query ?? '',
    fileId: source.fileId ?? undefined,
    sheetName: source.sheetName ?? undefined,
    entityColumn: source.entityColumn,
    entityType: source.entityType,
    timestampColumn: source.timestampColumn ?? '',
    aggregationLevel: source.aggregationLevel,
    signalColumns: source.signalColumns.length > 0 ? source.signalColumns : [{ ...EMPTY_SIGNAL_COLUMN }],
  };
}

export function SourceFormModal({ workspaceId, connections, existingSource, onClose, onSaved }: Props) {
  const [sourceType, setSourceType] = useState<SourceType>(
    existingSource?.type === 'sql' ? 'sql' : existingSource ? 'file' : 'sql',
  );
  const [form, setForm] = useState<CreateSourceInput>(() =>
    existingSource ? formFromSource(existingSource) : emptyForm(connections[0]?.id ?? ''),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(null);
  const [uploading, setUploading] = useState(false);
  const [selectedSheetName, setSelectedSheetName] = useState<string>('');

  const selectedSheet: SheetPreview | undefined = uploadedFile?.sheets.find((s) => s.name === selectedSheetName);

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
    update('type', type);
  }

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const result = await api.uploadFile(workspaceId, file);
      setUploadedFile(result);
      const firstSheet = result.sheets[0];
      setSelectedSheetName(firstSheet?.name ?? '');
      update('fileId', result.id);
      update('sheetName', firstSheet?.name ?? '');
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
    update('sheetName', name);
    update('entityColumn', '');
    update('timestampColumn', '');
    update('signalColumns', [{ ...EMPTY_SIGNAL_COLUMN }]);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const cleanedSignalColumns = form.signalColumns
        .filter((sc) => sc.column && sc.signal)
        .map((sc) => ({ ...sc, unit: sc.unit || undefined }));
      const payload = { ...form, signalColumns: cleanedSignalColumns };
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
  const canSubmit =
    sourceType === 'sql'
      ? Boolean(form.query)
      : Boolean(uploadedFile && selectedSheetName) || Boolean(existingSource && form.fileId && form.sheetName);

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
            </div>
          ) : (
            <div className="field">
              <label htmlFor="source-file">Excel file (.xlsx)</label>
              <input id="source-file" type="file" accept=".xlsx,.xls" onChange={handleFileSelected} />
              {uploading && <div style={{ fontSize: 12.5, color: 'var(--color-text-muted)', marginTop: 6 }}>Reading file…</div>}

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
            <div className="field">
              <label htmlFor="entity-type">Entity type</label>
              <input
                id="entity-type"
                required
                value={form.entityType}
                onChange={(e) => update('entityType', e.target.value)}
                placeholder="e.g. Product"
              />
            </div>
          </div>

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
                <option value="high_frequency">High-frequency (sub-day)</option>
                <option value="static">Static (no time dimension)</option>
              </select>
            </div>
          </div>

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
