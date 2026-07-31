import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, EntityRecord } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import './DataPage.css';

const SEARCH_DEBOUNCE_MS = 250;

export function EntitiesPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [search]);

  const {
    data: entities = [],
    isLoading: loading,
    error: queryError,
  } = useQuery({
    queryKey: ['entities', workspaceId, debouncedSearch],
    queryFn: () => api.listAllEntities(workspaceId, debouncedSearch || undefined),
    enabled: !!workspaceId,
  });
  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Could not load entities') : null;

  async function handleDelete(entity: EntityRecord) {
    const warning =
      entity.valueCount > 0
        ? `Delete entity "${entity.name}"? This will also delete ${entity.valueCount} recorded value(s) across all signals.`
        : `Delete entity "${entity.name}"?`;
    if (!confirm(warning)) return;
    await api.deleteEntity(workspaceId, entity.id);
    queryClient.invalidateQueries({ queryKey: ['entities', workspaceId] });
    showToast(`Deleted entity "${entity.name}".`, 'success');
  }

  if (!currentWorkspace) {
    return null;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Entities</h1>
          <p className="page-subtitle">Things data is tracked about in {currentWorkspace.name}.</p>
        </div>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      <div className="card connections-card">
        <div style={{ marginBottom: 12 }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search entities…"
            style={{
              border: '1px solid var(--color-border)',
              borderRadius: 6,
              padding: '9px 11px',
              fontSize: 14,
              width: 280,
            }}
          />
        </div>

        {loading ? (
          <div className="empty-state loading-pulse">Loading entities…</div>
        ) : entities.length === 0 ? (
          <div className="empty-state">
            <p>{search ? 'No entities match your search.' : 'No entities yet.'}</p>
          </div>
        ) : (
          <table className="connections-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Values</th>
                <th>Created</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {entities.map((entity) => (
                <tr key={entity.id}>
                  <td className="conn-name">{entity.name}</td>
                  <td>{entity.type}</td>
                  <td>{entity.valueCount}</td>
                  <td>{new Date(entity.createdAt).toLocaleDateString()}</td>
                  <td className="conn-actions">
                    <button className="btn btn-danger" onClick={() => handleDelete(entity)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
