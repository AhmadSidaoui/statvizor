import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, HierarchyTreeNode } from '../api/client';
import { useToast } from './ToastContext';
import { AddToHierarchyModal } from './AddToHierarchyModal';
import './HierarchyManager.css';

interface Props {
  workspaceId: string;
}

interface AddTarget {
  parentEntityId: string | null;
}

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

function TreeNode({
  node,
  childrenByParent,
  expanded,
  onToggle,
  onAddChild,
  onRemove,
  depth,
}: {
  node: HierarchyTreeNode;
  childrenByParent: Map<string | null, HierarchyTreeNode[]>;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onAddChild: (id: string) => void;
  onRemove: (id: string, name: string) => void;
  depth: number;
}) {
  const children = childrenByParent.get(node.entityId) ?? [];
  const isExpanded = expanded.has(node.entityId);
  return (
    <div className="hierarchy-node">
      <div className="hierarchy-node-row" style={{ paddingLeft: depth * 22 }}>
        {children.length > 0 ? (
          <button type="button" className="hierarchy-expand-btn" onClick={() => onToggle(node.entityId)}>
            {isExpanded ? '▾' : '▸'}
          </button>
        ) : (
          <span className="hierarchy-expand-spacer" />
        )}
        <span className="hierarchy-node-name">{node.name}</span>
        <span className="hierarchy-node-type">{node.type}</span>
        <div className="hierarchy-node-actions">
          <button type="button" className="entity-bulk-btn" onClick={() => onAddChild(node.entityId)}>
            + Add child
          </button>
          <button
            type="button"
            className="entity-bulk-btn hierarchy-remove-btn"
            onClick={() => onRemove(node.entityId, node.name)}
          >
            Remove
          </button>
        </div>
      </div>
      {isExpanded &&
        children.map((c) => (
          <TreeNode
            key={c.entityId}
            node={c}
            childrenByParent={childrenByParent}
            expanded={expanded}
            onToggle={onToggle}
            onAddChild={onAddChild}
            onRemove={onRemove}
            depth={depth + 1}
          />
        ))}
    </div>
  );
}

export function HierarchyManager({ workspaceId }: Props) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [hierarchyId, setHierarchyId] = useState('');
  const [creatingHierarchy, setCreatingHierarchy] = useState(false);
  const [newHierarchyName, setNewHierarchyName] = useState('');
  const [addTarget, setAddTarget] = useState<AddTarget | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const { data: hierarchies = [] } = useQuery({
    queryKey: ['hierarchies', workspaceId],
    queryFn: () => api.listHierarchies(workspaceId),
    enabled: !!workspaceId,
  });

  useEffect(() => {
    if (!hierarchyId && hierarchies.length > 0) setHierarchyId(hierarchies[0].id);
    if (hierarchyId && !hierarchies.some((h) => h.id === hierarchyId)) setHierarchyId('');
  }, [hierarchies, hierarchyId]);

  const { data: tree = [] } = useQuery({
    queryKey: ['hierarchy-tree', workspaceId, hierarchyId],
    queryFn: () => api.getHierarchyTree(workspaceId, hierarchyId),
    enabled: !!workspaceId && !!hierarchyId,
  });

  const childrenByParent = useMemo(() => nestByParent(tree), [tree]);
  const roots = childrenByParent.get(null) ?? [];

  function invalidateTree() {
    queryClient.invalidateQueries({ queryKey: ['hierarchy-tree', workspaceId] });
    queryClient.invalidateQueries({ queryKey: ['hierarchies', workspaceId] });
  }

  async function handleCreateHierarchy() {
    const name = newHierarchyName.trim();
    if (!name) return;
    try {
      const h = await api.createHierarchy(workspaceId, name);
      setNewHierarchyName('');
      setCreatingHierarchy(false);
      queryClient.invalidateQueries({ queryKey: ['hierarchies', workspaceId] });
      setHierarchyId(h.id);
      showToast(`Created hierarchy "${name}".`, 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not create hierarchy', 'error');
    }
  }

  async function handleDeleteHierarchy() {
    const h = hierarchies.find((x) => x.id === hierarchyId);
    if (!h) return;
    if (!confirm(`Delete hierarchy "${h.name}"? This only removes the structure — entities and their data are untouched.`)) {
      return;
    }
    await api.deleteHierarchy(workspaceId, hierarchyId);
    queryClient.invalidateQueries({ queryKey: ['hierarchies', workspaceId] });
    setHierarchyId('');
    showToast(`Deleted hierarchy "${h.name}".`, 'success');
  }

  async function handleRemoveNode(entityId: string, name: string) {
    if (!confirm(`Remove "${name}" from this hierarchy? Its children (if any) move up to take its place.`)) return;
    await api.removeHierarchyNode(workspaceId, hierarchyId, entityId);
    invalidateTree();
    showToast(`Removed "${name}" from the hierarchy.`, 'success');
  }

  function toggleExpand(entityId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(entityId)) next.delete(entityId);
      else next.add(entityId);
      return next;
    });
  }

  return (
    <div className="card hierarchy-card">
      <div className="dashboard-section-title" style={{ padding: '0 0 10px' }}>
        Hierarchies
      </div>
      <p className="hierarchy-intro">
        Organize entities into parent/child trees (e.g. group products under a category) — selecting a parent
        elsewhere in the app rolls up everything underneath it into one total.
      </p>

      <div className="hierarchy-controls">
        {hierarchies.length > 0 && !creatingHierarchy && (
          <select className="data-select" value={hierarchyId} onChange={(e) => setHierarchyId(e.target.value)}>
            {hierarchies.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} ({h.nodeCount})
              </option>
            ))}
          </select>
        )}

        {!creatingHierarchy ? (
          <button type="button" className="btn btn-secondary" onClick={() => setCreatingHierarchy(true)}>
            + New hierarchy
          </button>
        ) : (
          <>
            <input
              className="manual-inline-input"
              autoFocus
              value={newHierarchyName}
              onChange={(e) => setNewHierarchyName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreateHierarchy()}
              placeholder="e.g. Product Hierarchy"
            />
            <button type="button" className="btn btn-primary" onClick={handleCreateHierarchy} disabled={!newHierarchyName.trim()}>
              Create
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setCreatingHierarchy(false)}>
              Cancel
            </button>
          </>
        )}

        {hierarchyId && !creatingHierarchy && (
          <button type="button" className="btn btn-ghost hierarchy-remove-btn" onClick={handleDeleteHierarchy}>
            Delete hierarchy
          </button>
        )}
      </div>

      {hierarchyId && (
        <>
          <div className="hierarchy-tree">
            {roots.length === 0 ? (
              <div className="empty-state">
                <p>No entities in this hierarchy yet.</p>
              </div>
            ) : (
              roots.map((node) => (
                <TreeNode
                  key={node.entityId}
                  node={node}
                  childrenByParent={childrenByParent}
                  expanded={expanded}
                  onToggle={toggleExpand}
                  onAddChild={(id) => setAddTarget({ parentEntityId: id })}
                  onRemove={handleRemoveNode}
                  depth={0}
                />
              ))
            )}
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => setAddTarget({ parentEntityId: null })}>
            + Add root entity
          </button>
        </>
      )}

      {addTarget && hierarchyId && (
        <AddToHierarchyModal
          workspaceId={workspaceId}
          hierarchyId={hierarchyId}
          initialParentEntityId={addTarget.parentEntityId}
          tree={tree}
          onClose={() => setAddTarget(null)}
          onSaved={(summary) => {
            setAddTarget(null);
            invalidateTree();
            showToast(summary ?? 'Added to hierarchy.', 'success');
          }}
        />
      )}
    </div>
  );
}
