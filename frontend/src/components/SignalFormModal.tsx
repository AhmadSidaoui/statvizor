import { FormEvent, useState } from 'react';
import { api, ApiError, CreateSignalInput } from '../api/client';
import './ConnectionFormModal.css';

interface Props {
  workspaceId: string;
  onClose: () => void;
  onCreated: () => void;
}

const EMPTY_FORM: CreateSignalInput = { name: '', unit: '', aggregationLevel: 'daily' };

const selectStyle = {
  border: '1px solid var(--color-border)',
  borderRadius: 6,
  padding: '9px 11px',
  fontSize: 14,
  width: '100%',
} as const;

export function SignalFormModal({ workspaceId, onClose, onCreated }: Props) {
  const [form, setForm] = useState<CreateSignalInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof CreateSignalInput>(key: K, value: CreateSignalInput[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.createSignal(workspaceId, { ...form, unit: form.unit || undefined });
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save signal');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>New Signal</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        <form onSubmit={handleSave}>
          <div className="field">
            <label htmlFor="signal-name">Signal name</label>
            <input
              id="signal-name"
              required
              value={form.name}
              onChange={(e) => update('name', e.target.value)}
              placeholder="e.g. sales_amount"
            />
          </div>

          <div className="modal-grid">
            <div className="field">
              <label htmlFor="signal-unit">Unit (optional)</label>
              <input
                id="signal-unit"
                value={form.unit ?? ''}
                onChange={(e) => update('unit', e.target.value)}
                placeholder="e.g. USD, kg, °C"
              />
            </div>
            <div className="field">
              <label htmlFor="signal-aggregation">Aggregation level</label>
              <select
                id="signal-aggregation"
                value={form.aggregationLevel}
                onChange={(e) => update('aggregationLevel', e.target.value as CreateSignalInput['aggregationLevel'])}
                style={selectStyle}
              >
                <option value="daily">Daily (or coarser)</option>
                <option value="high_frequency">High frequency (sub day)</option>
                <option value="static">Static (no time dimension)</option>
              </select>
            </div>
          </div>

          <div className="modal-actions">
            <div />
            <div className="modal-actions-right">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving || !form.name}>
                {saving ? 'Saving…' : 'Save Signal'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
