import { FormEvent, useState } from 'react';
import { api, ApiError, ConnectionInput, TestResult } from '../api/client';
import './ConnectionFormModal.css';

interface Props {
  workspaceId: string;
  onClose: () => void;
  onCreated: () => void;
}

const EMPTY_FORM: ConnectionInput = {
  name: '',
  host: '',
  port: 1433,
  database: '',
  username: '',
  password: '',
  encrypt: true,
  trustServerCertificate: false,
};

export function ConnectionFormModal({ workspaceId, onClose, onCreated }: Props) {
  const [form, setForm] = useState<ConnectionInput>(EMPTY_FORM);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof ConnectionInput>(key: K, value: ConnectionInput[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setTestResult(null);
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    setError(null);
    try {
      const result = await api.testAdHocConnection(workspaceId, form);
      setTestResult(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Test failed unexpectedly');
    } finally {
      setTesting(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.createConnection(workspaceId, form);
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save connection');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>New SQL Server Connection</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        <form onSubmit={handleSave}>
          <div className="field">
            <label htmlFor="conn-name">Connection name</label>
            <input
              id="conn-name"
              required
              value={form.name}
              onChange={(e) => update('name', e.target.value)}
              placeholder="e.g. Production SQL Server"
            />
          </div>

          <div className="modal-grid">
            <div className="field" style={{ gridColumn: 'span 2' }}>
              <label htmlFor="conn-host">Host</label>
              <input
                id="conn-host"
                required
                value={form.host}
                onChange={(e) => update('host', e.target.value)}
                placeholder="e.g. localhost or db.company.com"
              />
            </div>
            <div className="field">
              <label htmlFor="conn-port">Port</label>
              <input
                id="conn-port"
                type="number"
                required
                value={form.port}
                onChange={(e) => update('port', Number(e.target.value))}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="conn-database">Database</label>
            <input
              id="conn-database"
              required
              value={form.database}
              onChange={(e) => update('database', e.target.value)}
            />
          </div>

          <div className="modal-grid">
            <div className="field">
              <label htmlFor="conn-username">Username</label>
              <input
                id="conn-username"
                required
                value={form.username}
                onChange={(e) => update('username', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="conn-password">Password</label>
              <input
                id="conn-password"
                type="password"
                required
                value={form.password}
                onChange={(e) => update('password', e.target.value)}
              />
            </div>
          </div>

          <div className="field field-checkbox">
            <input
              id="conn-encrypt"
              type="checkbox"
              checked={form.encrypt}
              onChange={(e) => update('encrypt', e.target.checked)}
            />
            <label htmlFor="conn-encrypt">Encrypt connection</label>
          </div>
          <div className="field field-checkbox">
            <input
              id="conn-trust"
              type="checkbox"
              checked={form.trustServerCertificate}
              onChange={(e) => update('trustServerCertificate', e.target.checked)}
            />
            <label htmlFor="conn-trust">Trust server certificate</label>
          </div>

          {testResult && (
            <div className={`banner ${testResult.success ? 'banner-success' : 'banner-error'}`}>
              {testResult.success ? '✓ ' : '✕ '}
              {testResult.message}
              {testResult.serverVersion ? ` — ${testResult.serverVersion.split('\n')[0]}` : ''}
            </div>
          )}

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleTest}
              disabled={testing || !form.host || !form.database || !form.username}
            >
              {testing ? 'Testing…' : 'Test Connection'}
            </button>
            <div className="modal-actions-right">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save Connection'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
