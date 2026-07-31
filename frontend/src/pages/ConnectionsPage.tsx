import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, TestResult } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { ConnectionFormModal } from '../components/ConnectionFormModal';
import './ConnectionsPage.css';

type TestState = { status: 'idle' } | { status: 'loading' } | { status: 'done'; result: TestResult };

export function ConnectionsPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [testStates, setTestStates] = useState<Record<string, TestState>>({});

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

  async function handleTest(id: string) {
    setTestStates((s) => ({ ...s, [id]: { status: 'loading' } }));
    try {
      const result = await api.testSavedConnection(workspaceId, id);
      setTestStates((s) => ({ ...s, [id]: { status: 'done', result } }));
    } catch (err) {
      setTestStates((s) => ({
        ...s,
        [id]: {
          status: 'done',
          result: { success: false, message: err instanceof ApiError ? err.message : 'Test failed' },
        },
      }));
    }
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm('Delete this connection?')) return;
    await api.deleteConnection(workspaceId, id);
    invalidateConnections();
    showToast(`Deleted connection "${name}".`, 'success');
  }

  function handleCreated() {
    setShowModal(false);
    invalidateConnections();
    showToast('Connection created.', 'success');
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
          <div className="empty-state loading-pulse">Loading connections…</div>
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
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {connections.map((conn) => {
                const testState = testStates[conn.id] ?? { status: 'idle' };
                return (
                  <tr key={conn.id}>
                    <td className="conn-name">{conn.name}</td>
                    <td>
                      {conn.host}:{conn.port}
                    </td>
                    <td>{conn.database}</td>
                    <td>{conn.username}</td>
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
                          {testState.result.success ? '✓ Connected' : '✕ Failed'}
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
                      <button className="btn btn-danger" onClick={() => handleDelete(conn.id, conn.name)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {showModal && (
        <ConnectionFormModal workspaceId={workspaceId} onClose={() => setShowModal(false)} onCreated={handleCreated} />
      )}
    </div>
  );
}
