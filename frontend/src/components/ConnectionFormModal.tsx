import { FormEvent, useState } from 'react';
import { api, ApiError, Connection, ConnectionInput, TestResult } from '../api/client';
import './ConnectionFormModal.css';

interface Props {
  workspaceId: string;
  existingConnection?: Connection;
  onClose: () => void;
  onSaved: () => void;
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
  executionMode: 'direct',
};

// Password is left blank — it's never sent back by the API, so editing
// doesn't force re-entering (and re-transmitting) the existing secret.
function formFromConnection(connection: Connection): ConnectionInput {
  return {
    name: connection.name,
    host: connection.host,
    port: connection.port,
    database: connection.database,
    username: connection.username,
    password: '',
    encrypt: connection.encryptOption,
    trustServerCertificate: connection.trustServerCertificate,
    executionMode: connection.executionMode,
  };
}

export function ConnectionFormModal({ workspaceId, existingConnection, onClose, onSaved }: Props) {
  const [form, setForm] = useState<ConnectionInput>(
    existingConnection ? formFromConnection(existingConnection) : EMPTY_FORM,
  );
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set once, right after a save that generated a token — the modal
  // switches to a one-time reveal screen instead of closing immediately,
  // since this is the only moment that token is ever visible again.
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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
      // An untouched password field means "keep the existing one" — omit it
      // entirely rather than overwriting a real secret with an empty string.
      const payload = existingConnection && !form.password ? { ...form, password: undefined } : form;
      const saved = existingConnection
        ? await api.updateConnection(workspaceId, existingConnection.id, payload)
        : await api.createConnection(workspaceId, form);
      if (saved.agentToken) {
        setRevealedToken(saved.agentToken);
      } else {
        onSaved();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save connection');
    } finally {
      setSaving(false);
    }
  }

  function handleCopyToken() {
    if (!revealedToken) return;
    navigator.clipboard.writeText(revealedToken).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  if (revealedToken) {
    return (
      <div className="modal-backdrop" onClick={onSaved}>
        <div className="modal card" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h2>Agent token</h2>
            <button className="modal-close" onClick={onSaved} aria-label="Close">
              ✕
            </button>
          </div>
          <p style={{ fontSize: 13.5, color: 'var(--color-text-muted)', marginTop: 0 }}>
            Copy this into the agent's config on the machine that has network access to{' '}
            <strong>{form.host}</strong> — it won't be shown again. If you lose it, come back here and regenerate a
            new one.
          </p>
          <div className="agent-token-box">
            <code>{revealedToken}</code>
            <button type="button" className="btn btn-secondary" onClick={handleCopyToken}>
              {copied ? 'Copied ✓' : 'Copy'}
            </button>
          </div>
          <div className="modal-actions">
            <div />
            <div className="modal-actions-right">
              <button type="button" className="btn btn-primary" onClick={onSaved}>
                Done
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{existingConnection ? 'Edit Connection' : 'New SQL Server Connection'}</h2>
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
                required={!existingConnection}
                value={form.password}
                onChange={(e) => update('password', e.target.value)}
                placeholder={existingConnection ? 'Leave blank to keep unchanged' : undefined}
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

          <div className="field">
            <label>Run mode</label>
            <div className="run-mode-options">
              <label className="run-mode-option">
                <input
                  type="radio"
                  name="execution-mode"
                  checked={form.executionMode !== 'agent'}
                  onChange={() => update('executionMode', 'direct')}
                />
                <div>
                  <div className="run-mode-title">Direct</div>
                  <div className="run-mode-sub">The backend connects to this database itself.</div>
                </div>
              </label>
              <label className="run-mode-option">
                <input
                  type="radio"
                  name="execution-mode"
                  checked={form.executionMode === 'agent'}
                  onChange={() => update('executionMode', 'agent')}
                />
                <div>
                  <div className="run-mode-title">Agent</div>
                  <div className="run-mode-sub">
                    A local agent on this database's network runs queries and reports results back — use this when
                    the backend can't reach the database directly (e.g. an on-prem server behind a firewall).
                  </div>
                </div>
              </label>
            </div>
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
                {saving ? 'Saving…' : existingConnection ? 'Save Changes' : 'Save Connection'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
