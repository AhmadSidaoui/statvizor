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
  onSaved: (summary?: string) => void;
}

type Mode = 'search' | 'byType' | 'create';

const SEARCH_DEBOUNCE_MS = 250;

export function AddToHierarchyModal({ workspaceId, hierarchyId, initialParentEntityId, tree, onClose, onSaved }: Props) {
  const [mode, setMode] = useState<Mode>('search');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedEntities, setSelectedEntities] = useState<EntityRecord[]>([]);
  const [selectedType, setSelectedType] = useState('');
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

  const { data: entityTypes = [] } = useQuery({
    queryKey: ['entity-types', workspaceId],
    queryFn: () => api.listEntityTypes(workspaceId),
    enabled: !!workspaceId && mode === 'byType',
  });

  const { data: typeMatches = [], isLoading: typeMatchesLoading } = useQuery({
    queryKey: ['entities-by-type', workspaceId, selectedType],
    queryFn: () => api.listAllEntities(workspaceId, undefined, selectedType),
    enabled: !!workspaceId && mode === 'byType' && !!selectedType,
  });

  // Root option plus every existing node, indented by depth — excludes every
  // entity currently selected and its own descendants (already in this tree)
  // so the picker itself can't offer a choice the server would reject as a cycle.
  const parentOptions = useMemo(() => {
    const childrenByParent = new Map<string | null, HierarchyTreeNode[]>();
    for (const n of tree) {
      const key = n.parentEntityId;
      if (!childrenByParent.has(key)) childrenByParent.set(key, []);
      childrenByParent.get(key)!.push(n);
    }
    const excludeIds = new Set<string>();
    const queue = selectedEntities.map((e) => e.id);
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (excludeIds.has(current)) continue;
      excludeIds.add(current);
      for (const c of childrenByParent.get(current) ?? []) queue.push(c.entityId);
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
  }, [tree, selectedEntities]);

  function toggleEntity(entity: EntityRecord) {
    setSelectedEntities((prev) =>
      prev.some((e) => e.id === entity.id) ? prev.filter((e) => e.id !== entity.id) : [...prev, entity],
    );
  }

  function removeSelected(id: string) {
    setSelectedEntities((prev) => prev.filter((e) => e.id !== id));
  }

  function summarizeResult(result: { added: number; skipped: { entityId: string; reason: string }[] }): string {
    if (result.skipped.length === 0) {
      return `Added ${result.added} entit${result.added === 1 ? 'y' : 'ies'} to the hierarchy.`;
    }
    return `Added ${result.added}, skipped ${result.skipped.length} (would have created a cycle or wasn't found).`;
  }

  async function handleSave() {
    setError(null);

    if (mode === 'create') {
      if (!newName.trim() || !newType.trim()) {
        setError('Name and type are required');
        return;
      }
      setSaving(true);
      try {
        const created = await api.createEntity(workspaceId, { name: newName.trim(), type: newType.trim() });
        await api.upsertHierarchyNode(workspaceId, hierarchyId, created.id, parentEntityId);
        onSaved();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Could not save');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (mode === 'search') {
      if (selectedEntities.length === 0) {
        setError('Pick at least one entity');
        return;
      }
      setSaving(true);
      try {
        const result = await api.bulkUpsertHierarchyNodes(
          workspaceId,
          hierarchyId,
          selectedEntities.map((e) => e.id),
          parentEntityId,
        );
        onSaved(summarizeResult(result));
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Could not save');
      } finally {
        setSaving(false);
      }
      return;
    }

    // byType
    if (!selectedType) {
      setError('Pick a type');
      return;
    }
    if (typeMatches.length === 0) {
      setError(`No entities of type "${selectedType}" found`);
      return;
    }
    setSaving(true);
    try {
      const result = await api.bulkUpsertHierarchyNodes(
        workspaceId,
        hierarchyId,
        typeMatches.map((e) => e.id),
        parentEntityId,
      );
      onSaved(summarizeResult(result));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  }

  const canSave =
    mode === 'create'
      ? !!newName.trim() && !!newType.trim()
      : mode === 'search'
        ? selectedEntities.length > 0
        : !!selectedType && typeMatches.length > 0;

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
            Existing entities
          </button>
          <button
            type="button"
            className={`data-preset-btn${mode === 'byType' ? ' active' : ''}`}
            onClick={() => setMode('byType')}
          >
            By type
          </button>
          <button
            type="button"
            className={`data-preset-btn${mode === 'create' ? ' active' : ''}`}
            onClick={() => setMode('create')}
          >
            New entity
          </button>
        </div>

        {mode === 'search' && (
          <div className="field">
            <label htmlFor="hierarchy-add-search">Entities</label>
            <input
              id="hierarchy-add-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search entities…"
              autoFocus
            />
            {selectedEntities.length > 0 && (
              <div className="entity-chips" style={{ marginTop: 8, marginBottom: 0, paddingBottom: 0, border: 'none' }}>
                {selectedEntities.map((e) => (
                  <span key={e.id} className="entity-chip">
                    <span className="entity-chip-label">{e.name}</span>
                    <button type="button" onClick={() => removeSelected(e.id)} aria-label={`Remove ${e.name}`}>
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
            {results.length > 0 && (
              <div className="hierarchy-search-results">
                {results.map((r) => (
                  <label key={r.id} className="hierarchy-search-result hierarchy-search-result-checkbox">
                    <input
                      type="checkbox"
                      checked={selectedEntities.some((e) => e.id === r.id)}
                      onChange={() => toggleEntity(r)}
                    />
                    {r.name}
                    <span className="hierarchy-node-type">{r.type}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {mode === 'byType' && (
          <div className="field">
            <label htmlFor="hierarchy-add-type">Entity type</label>
            <select
              id="hierarchy-add-type"
              className="data-select"
              style={{ width: '100%' }}
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
            >
              <option value="">Choose a type…</option>
              {entityTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            {selectedType && (
              <p className="hierarchy-bytype-hint">
                {typeMatchesLoading
                  ? 'Loading…'
                  : typeMatches.length === 0
                    ? `No entities of type "${selectedType}" found.`
                    : `Will add all ${typeMatches.length} "${selectedType}" entit${typeMatches.length === 1 ? 'y' : 'ies'}: ${typeMatches
                        .slice(0, 6)
                        .map((e) => e.name)
                        .join(', ')}${typeMatches.length > 6 ? ', …' : ''}`}
              </p>
            )}
          </div>
        )}

        {mode === 'create' && (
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
            <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving || !canSave}>
              {saving ? 'Saving…' : 'Add'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
