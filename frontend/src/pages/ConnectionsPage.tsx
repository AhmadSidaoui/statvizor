import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, Connection, TestResult } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { ConnectionFormModal } from '../components/ConnectionFormModal';
import { RowStatusIcon, rowFlashClass } from '../components/RowStatus';
import { LogoLoader } from '../components/LogoLoader';
import './ConnectionsPage.css';
import '../components/ConnectionFormModal.css';

type TestState = { status: 'idle' } | { status: 'loading' } | { status: 'done'; result: TestResult };

const FLASH_MS = 1600;

export function ConnectionsPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [editingConnection, setEditingConnection] = useState<Connection | null>(null);
  const [testStates, setTestStates] = useState<Record<string, TestState>>({});
  const [flashById, setFlashById] = useState<Record<string, 'saved' | 'error'>>({});
  const [revealedToken, setRevealedToken] = useState<{ name: string; host: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [regenerating, setRegenerating] = useState<string | null>(null);

  const {
    data: connections = [],
    isLoading: loading,
    error: queryError,
  } = useQuery({
    queryKey: ['connections', workspaceId],
    queryFn: () => api.listConnections(workspaceId),
    enabled: !!workspaceId,
  });
  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Could not load connections') : null;

  function invalidateConnections() {
    queryClient.invalidateQueries({ queryKey: ['connections', workspaceId] });
  }

  function flashRow(id: string, kind: 'saved' | 'error') {
    setFlashById((f) => ({ ...f, [id]: kind }));
    setTimeout(() => setFlashById((f) => ({ ...f, [id]: undefined as never })), FLASH_MS);
  }

  async function handleTest(id: string) {
    setTestStates((s) => ({ ...s, [id]: { status: 'loading' } }));
    try {
      const result = await api.testSavedConnection(workspaceId, id);
      setTestStates((s) => ({ ...s, [id]: { status: 'done', result } }));
      flashRow(id, result.success ? 'saved' : 'error');
    } catch (err) {
      setTestStates((s) => ({
        ...s,
        [id]: {
          status: 'done',
          result: { success: false, message: err instanceof ApiError ? err.message : 'Test failed' },
        },
      }));
      flashRow(id, 'error');
    }
  }

  async function handleRegenerateToken(id: string, name: string, host: string) {
    setRegenerating(id);
    try {
      const { agentToken } = await api.regenerateAgentToken(workspaceId, id);
      setRevealedToken({ name, host, token: agentToken });
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not regenerate token', 'error');
    } finally {
      setRegenerating(null);
    }
  }

  function handleCopyToken() {
    if (!revealedToken) return;
    navigator.clipboard.writeText(revealedToken.token).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm('Delete this connection?')) return;
    await api.deleteConnection(workspaceId, id);
    invalidateConnections();
    showToast(`Deleted connection "${name}".`, 'success');
  }

  function handleSaved() {
    const wasEditing = Boolean(editingConnection);
    setShowModal(false);
    setEditingConnection(null);
    invalidateConnections();
    showToast(wasEditing ? 'Connection updated.' : 'Connection created.', 'success');
  }

  if (!currentWorkspace) {
    return null;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">SQL Server Connections</h1>
          <p className="page-subtitle">
            Manage the customer databases {currentWorkspace.name} connects to.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          + New Connection
        </button>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      <div className="card connections-card">
        {loading ? (
          <LogoLoader label="Loading connections…" />
        ) : connections.length === 0 ? (
          <div className="empty-state">
            <p>No connections yet.</p>
            <button className="btn btn-primary" onClick={() => setShowModal(true)}>
              + New Connection
            </button>
          </div>
        ) : (
          <table className="connections-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Host</th>
                <th>Database</th>
                <th>Username</th>
                <th>Run mode</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {connections.map((conn) => {
                const testState = testStates[conn.id] ?? { status: 'idle' };
                const flash = flashById[conn.id];
                return (
                  <tr key={conn.id} className={flash ? rowFlashClass(flash) : undefined}>
                    <td className="conn-name">{conn.name}</td>
                    <td>
                      {conn.host}:{conn.port}
                    </td>
                    <td>{conn.database}</td>
                    <td>{conn.username}</td>
                    <td>
                      <span className={`badge ${conn.executionMode === 'agent' ? 'badge-neutral' : 'badge-success'}`}>
                        {conn.executionMode === 'agent' ? 'Agent' : 'Direct'}
                      </span>
                    </td>
                    <td>
                      {testState.status === 'idle' && <span className="badge badge-neutral">Not tested</span>}
                      {testState.status === 'loading' && (
                        <span className="badge badge-neutral">
                          <span className="status-dot pulsing" /> Testing…
                        </span>
                      )}
                      {testState.status === 'done' && (
                        <span
                          className={`badge ${testState.result.success ? 'badge-success' : 'badge-error'}`}
                          title={testState.result.message}
                        >
                          {flash ? (
                            <RowStatusIcon status={flash} />
                          ) : (
                            <>{testState.result.success ? '✓' : '✕'} </>
                          )}
                          {testState.result.success ? 'Connected' : 'Failed'}
                        </span>
                      )}
                    </td>
                    <td className="conn-actions">
                      <button
                        className="btn btn-secondary"
                        onClick={() => handleTest(conn.id)}
                        disabled={testState.status === 'loading'}
                      >
                        Test
                      </button>
                      {conn.executionMode === 'agent' && (
                        <button
                          className="btn btn-secondary"
                          onClick={() => handleRegenerateToken(conn.id, conn.name, conn.host)}
                          disabled={regenerating === conn.id}
                        >
                          {regenerating === conn.id ? 'Generating…' : 'Regenerate token'}
                        </button>
                      )}
                      <button className="btn btn-secondary" onClick={() => setEditingConnection(conn)}>
                        Edit
                      </button>
                      {currentWorkspace?.role === 'owner' && (
                        <button className="btn btn-danger" onClick={() => handleDelete(conn.id, conn.name)}>
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {(showModal || editingConnection) && (
        <ConnectionFormModal
          workspaceId={workspaceId}
          existingConnection={editingConnection ?? undefined}
          onClose={() => {
            setShowModal(false);
            setEditingConnection(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {revealedToken && (
        <div className="modal-backdrop" onClick={() => setRevealedToken(null)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>New agent token for "{revealedToken.name}"</h2>
              <button className="modal-close" onClick={() => setRevealedToken(null)} aria-label="Close">
                ✕
              </button>
            </div>
            <p style={{ fontSize: 13.5, color: 'var(--color-text-muted)', marginTop: 0 }}>
              The previous token stops working the moment you copy this one in. Update the agent's config on the
              machine with network access to <strong>{revealedToken.host}</strong> — it won't be shown again.
            </p>
            <div className="agent-token-box">
              <code>{revealedToken.token}</code>
              <button type="button" className="btn btn-secondary" onClick={handleCopyToken}>
                {copied ? 'Copied ✓' : 'Copy'}
              </button>
            </div>
            <div className="modal-actions">
              <div />
              <div className="modal-actions-right">
                <button type="button" className="btn btn-primary" onClick={() => setRevealedToken(null)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
