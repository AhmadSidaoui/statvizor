import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, EntityDescendant, EntityRecord } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { HierarchyManager } from '../components/HierarchyManager';
import { DeleteEntityModal } from '../components/DeleteEntityModal';
import { rowFlashClass } from '../components/RowStatus';
import { LogoLoader } from '../components/LogoLoader';
import './DataPage.css';

const SEARCH_DEBOUNCE_MS = 250;
// A row marked "removing" fades/tints out before the delete actually
// resolves and the list refetches, instead of the row just vanishing the
// instant the request settles.
const REMOVE_TRANSITION_MS = 320;

export function EntitiesPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ entity: EntityRecord; descendants: EntityDescendant[] } | null>(
    null,
  );
  const [checkingDelete, setCheckingDelete] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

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

  function invalidateAfterDelete() {
    queryClient.invalidateQueries({ queryKey: ['entities', workspaceId] });
    queryClient.invalidateQueries({ queryKey: ['hierarchies', workspaceId] });
    queryClient.invalidateQueries({ queryKey: ['hierarchy-tree', workspaceId] });
  }

  async function handleDeleteClick(entity: EntityRecord) {
    setCheckingDelete(entity.id);
    try {
      const { descendants } = await api.getEntityDescendants(workspaceId, entity.id);
      if (descendants.length === 0) {
        const warning =
          entity.valueCount > 0
            ? `Delete entity "${entity.name}"? This will also delete ${entity.valueCount} recorded value(s) across all signals.`
            : `Delete entity "${entity.name}"?`;
        if (!confirm(warning)) return;
        await api.deleteEntity(workspaceId, entity.id, false);
        showToast(`Deleted entity "${entity.name}".`, 'success');
        setRemovingId(entity.id);
        setTimeout(() => {
          invalidateAfterDelete();
          setRemovingId(null);
        }, REMOVE_TRANSITION_MS);
        return;
      }
      setDeleteTarget({ entity, descendants });
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not check this entity', 'error');
    } finally {
      setCheckingDelete(null);
    }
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

      <HierarchyManager workspaceId={workspaceId} />

      <div className="card connections-card">
        <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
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
          {search !== debouncedSearch && (
            <span className="status-dot pulsing" style={{ color: 'var(--color-text-muted)' }} title="Searching…" />
          )}
          {!loading && (
            <span style={{ fontSize: 12.5, color: 'var(--color-text-muted)' }}>
              {entities.length} {entities.length === 1 ? 'entity' : 'entities'}
            </span>
          )}
        </div>

        {loading ? (
          <LogoLoader label="Loading entities…" />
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
                <tr
                  key={entity.id}
                  className={removingId === entity.id ? rowFlashClass('error') : undefined}
                  style={removingId === entity.id ? { opacity: 0.4, transition: 'opacity 300ms ease' } : undefined}
                >
                  <td className="conn-name">{entity.name}</td>
                  <td>{entity.type}</td>
                  <td>{entity.valueCount}</td>
                  <td>{new Date(entity.createdAt).toLocaleDateString()}</td>
                  <td className="conn-actions">
                    <button
                      className="btn btn-danger"
                      onClick={() => handleDeleteClick(entity)}
                      disabled={checkingDelete === entity.id}
                    >
                      {checkingDelete === entity.id ? 'Checking…' : 'Delete'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {deleteTarget && (
        <DeleteEntityModal
          workspaceId={workspaceId}
          entity={deleteTarget.entity}
          descendants={deleteTarget.descendants}
          onClose={() => setDeleteTarget(null)}
          onDeleted={(result) => {
            const name = deleteTarget.entity.name;
            setDeleteTarget(null);
            invalidateAfterDelete();
            showToast(
              result.descendantsDeleted > 0
                ? `Deleted "${name}" and ${result.descendantsDeleted} descendant(s).`
                : `Deleted "${name}".`,
              'success',
            );
          }}
          onError={(message) => showToast(message, 'error')}
        />
      )}
    </div>
  );
}
