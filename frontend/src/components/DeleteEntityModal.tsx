import { useState } from 'react';
import { api, ApiError, EntityDescendant, EntityRecord } from '../api/client';
import './ConnectionFormModal.css';
import './HierarchyManager.css';

interface Props {
  workspaceId: string;
  entity: EntityRecord;
  descendants: EntityDescendant[];
  onClose: () => void;
  onDeleted: (result: { descendantsDeleted: number }) => void;
  onError: (message: string) => void;
}

export function DeleteEntityModal({ workspaceId, entity, descendants, onClose, onDeleted, onError }: Props) {
  const [deleting, setDeleting] = useState<'cascade' | 'detach' | null>(null);

  const byHierarchy = new Map<string, EntityDescendant[]>();
  for (const d of descendants) {
    if (!byHierarchy.has(d.hierarchyName)) byHierarchy.set(d.hierarchyName, []);
    byHierarchy.get(d.hierarchyName)!.push(d);
  }

  async function handleDelete(cascade: boolean) {
    setDeleting(cascade ? 'cascade' : 'detach');
    try {
      const result = await api.deleteEntity(workspaceId, entity.id, cascade);
      onDeleted(result);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Could not delete entity');
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Delete "{entity.name}"?</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <p style={{ fontSize: 13.5, color: 'var(--color-text-muted)', lineHeight: 1.5, marginTop: 0 }}>
          This entity is a parent of {descendants.length} other {descendants.length === 1 ? 'entity' : 'entities'} across
          your hierarchies. Delete those descendants (and every value recorded against them) too, or just remove this
          entity — its children move up to take its place instead.
        </p>

        <div className="hierarchy-descendant-list">
          {Array.from(byHierarchy.entries()).map(([hierarchyName, items]) => (
            <div key={hierarchyName} className="hierarchy-descendant-group-wrap">
              <div className="hierarchy-descendant-group">{hierarchyName}</div>
              {items.map((d) => (
                <div key={`${hierarchyName}:${d.entityId}`} className="hierarchy-descendant-item">
                  {d.name}
                  <span className="hierarchy-node-type">{d.type}</span>
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="modal-actions">
          <div />
          <div className="modal-actions-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => handleDelete(false)}
              disabled={deleting !== null}
            >
              {deleting === 'detach' ? 'Removing…' : 'Just detach them'}
            </button>
            <button type="button" className="btn btn-danger" onClick={() => handleDelete(true)} disabled={deleting !== null}>
              {deleting === 'cascade' ? 'Deleting…' : `Delete all ${descendants.length}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
