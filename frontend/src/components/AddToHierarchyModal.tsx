import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError, EntityRecord, HierarchyTreeNode } from '../api/client';
import './ConnectionFormModal.css';
import './HierarchyManager.css';

interface Props {
  workspaceId: string;
  hierarchyId: string;
  initialParentEntityId: string | null;
  tree: HierarchyTreeNode[];
  onClose: () => void;
  onSaved: () => void;
}

const SEARCH_DEBOUNCE_MS = 250;

export function AddToHierarchyModal({ workspaceId, hierarchyId, initialParentEntityId, tree, onClose, onSaved }: Props) {
  const [mode, setMode] = useState<'search' | 'create'>('search');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedEntity, setSelectedEntity] = useState<EntityRecord | null>(null);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState('');
  const [parentEntityId, setParentEntityId] = useState<string | null>(initialParentEntityId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [search]);

  const { data: results = [] } = useQuery({
    queryKey: ['entity-search', workspaceId, debouncedSearch],
    queryFn: () => api.listAllEntities(workspaceId, debouncedSearch),
    enabled: !!workspaceId && mode === 'search' && debouncedSearch.trim().length > 0,
  });

  // Root option plus every existing node, indented by depth — excludes the
  // entity being placed and its own descendants (already in this tree) so
  // the picker itself can't offer a choice the server would reject as a cycle.
  const parentOptions = useMemo(() => {
    const childrenByParent = new Map<string | null, HierarchyTreeNode[]>();
    for (const n of tree) {
      const key = n.parentEntityId;
      if (!childrenByParent.has(key)) childrenByParent.set(key, []);
      childrenByParent.get(key)!.push(n);
    }
    const excludeIds = new Set<string>();
    if (selectedEntity) {
      const queue = [selectedEntity.id];
      while (queue.length > 0) {
        const current = queue.shift()!;
        excludeIds.add(current);
        for (const c of childrenByParent.get(current) ?? []) queue.push(c.entityId);
      }
    }
    const opts: { id: string | null; label: string }[] = [{ id: null, label: '— Root (top level) —' }];
    function walk(parentId: string | null, depth: number) {
      for (const n of childrenByParent.get(parentId) ?? []) {
        if (!excludeIds.has(n.entityId)) opts.push({ id: n.entityId, label: `${'—'.repeat(depth)} ${n.name}` });
        walk(n.entityId, depth + 1);
      }
    }
    walk(null, 0);
    return opts;
  }, [tree, selectedEntity]);

  async function handleSave() {
    setError(null);
    let entityId: string;
    if (mode === 'create') {
      if (!newName.trim() || !newType.trim()) {
        setError('Name and type are required');
        return;
      }
    } else if (!selectedEntity) {
      setError('Pick an entity first');
      return;
    }
    setSaving(true);
    try {
      if (mode === 'create') {
        const created = await api.createEntity(workspaceId, { name: newName.trim(), type: newType.trim() });
        entityId = created.id;
      } else {
        entityId = selectedEntity!.id;
      }
      await api.upsertHierarchyNode(workspaceId, hierarchyId, entityId, parentEntityId);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Add to hierarchy</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        <div className="data-mode-toggle" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={`data-preset-btn${mode === 'search' ? ' active' : ''}`}
            onClick={() => setMode('search')}
          >
            Existing entity
          </button>
          <button
            type="button"
            className={`data-preset-btn${mode === 'create' ? ' active' : ''}`}
            onClick={() => setMode('create')}
          >
            New entity
          </button>
        </div>

        {mode === 'search' ? (
          <div className="field">
            <label htmlFor="hierarchy-add-search">Entity</label>
            <input
              id="hierarchy-add-search"
              value={selectedEntity ? selectedEntity.name : search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSelectedEntity(null);
              }}
              placeholder="Search entities…"
              autoFocus
            />
            {!selectedEntity && results.length > 0 && (
              <div className="hierarchy-search-results">
                {results.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className="hierarchy-search-result"
                    onClick={() => {
                      setSelectedEntity(r);
                      setSearch('');
                    }}
                  >
                    {r.name}
                    <span className="hierarchy-node-type">{r.type}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="modal-grid">
            <div className="field">
              <label htmlFor="hierarchy-new-name">Name</label>
              <input id="hierarchy-new-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Beverages" autoFocus />
            </div>
            <div className="field">
              <label htmlFor="hierarchy-new-type">Type</label>
              <input id="hierarchy-new-type" value={newType} onChange={(e) => setNewType(e.target.value)} placeholder="e.g. Category" />
            </div>
          </div>
        )}

        <div className="field">
          <label htmlFor="hierarchy-parent-select">Parent</label>
          <select
            id="hierarchy-parent-select"
            className="data-select"
            style={{ width: '100%' }}
            value={parentEntityId ?? ''}
            onChange={(e) => setParentEntityId(e.target.value || null)}
          >
            {parentOptions.map((o) => (
              <option key={o.id ?? 'root'} value={o.id ?? ''}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div className="modal-actions">
          <div />
          <div className="modal-actions-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Add'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
