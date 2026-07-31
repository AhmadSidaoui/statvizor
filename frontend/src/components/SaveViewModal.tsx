import { FormEvent, useState } from 'react';
import { DataViewConfig } from '../api/client';
import { useSavedViews } from '../savedViews/SavedViewsContext';
import './ConnectionFormModal.css';

interface Props {
  config: DataViewConfig;
  onClose: () => void;
  onSaved: (viewId: string) => void;
}

export function SaveViewModal({ config, onClose, onSaved }: Props) {
  const { createView } = useSavedViews();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const view = await createView(name, config);
      onSaved(view.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save view');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" style={{ width: 380 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Save View</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="view-name">View name</label>
            <input
              id="view-name"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Weekend Sales, Last Quarter"
            />
          </div>

          <div className="modal-actions">
            <div />
            <div className="modal-actions-right">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save View'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
