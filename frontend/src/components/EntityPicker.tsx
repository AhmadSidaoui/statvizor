import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, HierarchyTreeNode } from '../api/client';
import './EntityPicker.css';
import './HierarchyManager.css';

// A hierarchy node the user picked to represent "this entity + everything
// under it" as one rolled-up series — memberNames is the flattened,
// pre-resolved set of leaf entity names it expands to (fetched once when
// picked), so the rest of the app just treats it as a named group of entities.
export interface HierarchySelection {
  hierarchyId: string;
  entityId: string;
  label: string;
  memberNames: string[];
}

interface Props {
  workspaceId: string;
  signalId: string;
  selected: string[];
  onChange: (names: string[]) => void;
  hierarchySelections: HierarchySelection[];
  onHierarchySelectionsChange: (selections: HierarchySelection[]) => void;
}

const SEARCH_DEBOUNCE_MS = 250;

function nestByParent(nodes: HierarchyTreeNode[]): Map<string | null, HierarchyTreeNode[]> {
  const map = new Map<string | null, HierarchyTreeNode[]>();
  for (const n of nodes) {
    const key = n.parentEntityId;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(n);
  }
  for (const list of map.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return map;
}

export function EntityPicker({
  workspaceId,
  signalId,
  selected,
  onChange,
  hierarchySelections,
  onHierarchySelectionsChange,
}: Props) {
  const [pickerMode, setPickerMode] = useState<'flat' | 'hierarchy'>('flat');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [hierarchyId, setHierarchyId] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loadingNodeId, setLoadingNodeId] = useState<string | null>(null);

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [search]);

  const { data: results = [], isLoading: loading } = useQuery({
    queryKey: ['top-entities', workspaceId, signalId, debouncedSearch, typeFilter],
    queryFn: () =>
      api.listEntities(workspaceId, signalId, { search: debouncedSearch || undefined, limit: 30, type: typeFilter || undefined }),
    enabled: !!workspaceId && !!signalId && pickerMode === 'flat',
  });

  // Candidates for the type filter — shares its cache with every other page
  // that lists entity types (Manual Entry, Entities, the Dashboard, ...).
  const { data: entityTypes = [] } = useQuery({
    queryKey: ['entity-types', workspaceId],
    queryFn: () => api.listEntityTypes(workspaceId),
    enabled: !!workspaceId,
  });

  const { data: hierarchies = [] } = useQuery({
    queryKey: ['hierarchies', workspaceId],
    queryFn: () => api.listHierarchies(workspaceId),
    enabled: !!workspaceId,
  });

  useEffect(() => {
    if (!hierarchyId && hierarchies.length > 0) setHierarchyId(hierarchies[0].id);
  }, [hierarchies, hierarchyId]);

  const { data: tree = [] } = useQuery({
    queryKey: ['hierarchy-tree', workspaceId, hierarchyId],
    queryFn: () => api.getHierarchyTree(workspaceId, hierarchyId),
    enabled: !!workspaceId && !!hierarchyId && pickerMode === 'hierarchy',
  });

  const childrenByParent = useMemo(() => nestByParent(tree), [tree]);
  const roots = childrenByParent.get(null) ?? [];

  function toggle(name: string) {
    onChange(selected.includes(name) ? selected.filter((n) => n !== name) : [...selected, name]);
  }

  function selectAllVisible() {
    const visibleNames = results.map((r) => r.entityName);
    onChange(Array.from(new Set([...selected, ...visibleNames])));
  }

  function clearAll() {
    onChange([]);
    onHierarchySelectionsChange([]);
  }

  function toggleExpand(entityId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(entityId)) next.delete(entityId);
      else next.add(entityId);
      return next;
    });
  }

  function isNodeSelected(entityId: string) {
    return hierarchySelections.some((h) => h.hierarchyId === hierarchyId && h.entityId === entityId);
  }

  async function toggleNode(node: HierarchyTreeNode) {
    const existing = hierarchySelections.find((h) => h.hierarchyId === hierarchyId && h.entityId === node.entityId);
    if (existing) {
      onHierarchySelectionsChange(hierarchySelections.filter((h) => h !== existing));
      return;
    }
    setLoadingNodeId(node.entityId);
    try {
      const rollup = await api.getHierarchyRollup(workspaceId, hierarchyId, node.entityId);
      onHierarchySelectionsChange([
        ...hierarchySelections,
        { hierarchyId, entityId: node.entityId, label: rollup.name, memberNames: rollup.members.map((m) => m.name) },
      ]);
    } finally {
      setLoadingNodeId(null);
    }
  }

  function removeHierarchySelection(sel: HierarchySelection) {
    onHierarchySelectionsChange(hierarchySelections.filter((h) => h !== sel));
  }

  const hasSelections = selected.length > 0 || hierarchySelections.length > 0;

  return (
    <div className="data-product-list card">
      <div className="data-product-list-title-row">
        <div className="data-product-list-title">Products</div>
        <div className="entity-bulk-actions">
          {pickerMode === 'flat' && (
            <button type="button" className="entity-bulk-btn" onClick={selectAllVisible} disabled={results.length === 0}>
              Select all
            </button>
          )}
          <button type="button" className="entity-bulk-btn" onClick={clearAll} disabled={!hasSelections}>
            Clear
          </button>
        </div>
      </div>

      {hierarchies.length > 0 && (
        <div className="entity-mode-toggle">
          <button
            type="button"
            className={`entity-mode-btn${pickerMode === 'flat' ? ' active' : ''}`}
            onClick={() => setPickerMode('flat')}
          >
            Flat
          </button>
          <button
            type="button"
            className={`entity-mode-btn${pickerMode === 'hierarchy' ? ' active' : ''}`}
            onClick={() => setPickerMode('hierarchy')}
          >
            By Hierarchy
          </button>
        </div>
      )}

      {hasSelections && (
        <div className="entity-chips">
          {selected.map((name) => (
            <span key={name} className="entity-chip">
              <span className="entity-chip-label">{name}</span>
              <button type="button" onClick={() => toggle(name)} aria-label={`Remove ${name}`}>
                ✕
              </button>
            </span>
          ))}
          {hierarchySelections.map((h) => (
            <span key={`${h.hierarchyId}:${h.entityId}`} className="entity-chip entity-chip-rollup">
              <span className="entity-chip-label">⑂ {h.label}</span>
              <button type="button" onClick={() => removeHierarchySelection(h)} aria-label={`Remove ${h.label}`}>
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      {pickerMode === 'flat' ? (
        <>
          <input
            className="entity-search"
            type="text"
            placeholder="Search products…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {entityTypes.length > 1 && (
            <select
              className="data-select entity-type-filter"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="">All types</option>
              {entityTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}
          <div className="entity-results">
            {loading ? (
              <div className="entity-loading">Searching…</div>
            ) : results.length === 0 ? (
              <div className="entity-loading">No matches</div>
            ) : (
              results.map((r) => (
                <label key={r.entityId} className="data-product-row">
                  <input type="checkbox" checked={selected.includes(r.entityName)} onChange={() => toggle(r.entityName)} />
                  <span className="data-product-name">{r.entityName}</span>
                </label>
              ))
            )}
          </div>
        </>
      ) : (
        <>
          {hierarchies.length > 1 && (
            <select className="data-select entity-hierarchy-select" value={hierarchyId} onChange={(e) => setHierarchyId(e.target.value)}>
              {hierarchies.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          )}
          <div className="entity-results entity-hierarchy-tree">
            {roots.length === 0 ? (
              <div className="entity-loading">No entities in this hierarchy yet.</div>
            ) : (
              roots.map((node) => (
                <HierarchyPickerNode
                  key={node.entityId}
                  node={node}
                  childrenByParent={childrenByParent}
                  expanded={expanded}
                  onToggleExpand={toggleExpand}
                  isSelected={isNodeSelected}
                  onToggleSelect={toggleNode}
                  loadingNodeId={loadingNodeId}
                  depth={0}
                />
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

function HierarchyPickerNode({
  node,
  childrenByParent,
  expanded,
  onToggleExpand,
  isSelected,
  onToggleSelect,
  loadingNodeId,
  depth,
}: {
  node: HierarchyTreeNode;
  childrenByParent: Map<string | null, HierarchyTreeNode[]>;
  expanded: Set<string>;
  onToggleExpand: (id: string) => void;
  isSelected: (id: string) => boolean;
  onToggleSelect: (node: HierarchyTreeNode) => void;
  loadingNodeId: string | null;
  depth: number;
}) {
  const children = childrenByParent.get(node.entityId) ?? [];
  const isExpanded = expanded.has(node.entityId);
  return (
    <div>
      <label className="data-product-row" style={{ paddingLeft: 8 + depth * 18 }}>
        {children.length > 0 ? (
          <button
            type="button"
            className="hierarchy-expand-btn"
            onClick={(e) => {
              e.preventDefault();
              onToggleExpand(node.entityId);
            }}
          >
            {isExpanded ? '▾' : '▸'}
          </button>
        ) : (
          <span className="hierarchy-expand-spacer" />
        )}
        <input
          type="checkbox"
          checked={isSelected(node.entityId)}
          disabled={loadingNodeId === node.entityId}
          onChange={() => onToggleSelect(node)}
        />
        <span className="data-product-name">{node.name}</span>
      </label>
      {isExpanded &&
        children.map((c) => (
          <HierarchyPickerNode
            key={c.entityId}
            node={c}
            childrenByParent={childrenByParent}
            expanded={expanded}
            onToggleExpand={onToggleExpand}
            isSelected={isSelected}
            onToggleSelect={onToggleSelect}
            loadingNodeId={loadingNodeId}
            depth={depth + 1}
          />
        ))}
    </div>
  );
}
