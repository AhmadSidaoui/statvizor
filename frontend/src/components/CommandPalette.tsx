import { KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import './CommandPalette.css';

interface Props {
  open: boolean;
  onClose: () => void;
}

const PAGES = [
  { label: 'Dashboard', to: '/dashboard', icon: '📊' },
  { label: 'Connections', to: '/connections', icon: '🔌' },
  { label: 'Sources', to: '/sources', icon: '📥' },
  { label: 'Signals', to: '/signals', icon: '📶' },
  { label: 'Entities', to: '/entities', icon: '🏷️' },
  { label: 'Units', to: '/units', icon: '💱' },
  { label: 'Data', to: '/data', icon: '🗄️' },
  { label: 'Settings', to: '/settings', icon: '🛠️' },
];

interface ResultItem {
  kind: 'page' | 'entity' | 'signal';
  label: string;
  to: string;
  icon: string;
}

const SEARCH_DEBOUNCE_MS = 200;

export function CommandPalette({ open, onClose }: Props) {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedQuery(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [query]);

  const { data: signals = [] } = useQuery({
    queryKey: ['signals', workspaceId],
    queryFn: () => api.listSignals(workspaceId),
    enabled: open && !!workspaceId,
  });

  const { data: entityResults = [] } = useQuery({
    queryKey: ['entities', workspaceId, debouncedQuery],
    queryFn: () => api.listAllEntities(workspaceId, debouncedQuery),
    enabled: open && !!workspaceId && !!debouncedQuery,
  });
  const entities = useMemo(() => entityResults.slice(0, 8), [entityResults]);

  const results = useMemo<ResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const pageResults: ResultItem[] = PAGES.filter((p) => !q || p.label.toLowerCase().includes(q)).map((p) => ({
      kind: 'page',
      label: p.label,
      to: p.to,
      icon: p.icon,
    }));
    const signalResults: ResultItem[] = q
      ? signals
          .filter((s) => s.name.toLowerCase().includes(q))
          .slice(0, 8)
          .map((s) => ({ kind: 'signal' as const, label: s.name, to: '/signals', icon: '📶' }))
      : [];
    const entityResults: ResultItem[] = entities.map((e) => ({
      kind: 'entity' as const,
      label: e.name,
      to: '/entities',
      icon: '🏷️',
    }));
    return [...pageResults, ...signalResults, ...entityResults];
  }, [query, signals, entities]);

  function go(item: ResultItem) {
    navigate(item.to);
    onClose();
  }

  function handleKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (results[selectedIndex]) go(results[selectedIndex]);
    } else if (e.key === 'Escape') {
      onClose();
    }
  }

  if (!open) return null;

  return (
    <div className="command-palette-backdrop" onClick={onClose}>
      <div className="command-palette" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="command-palette-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search pages, entities, signals…"
        />
        <div className="command-palette-results">
          {results.length === 0 ? (
            <div className="command-palette-empty">No matches</div>
          ) : (
            results.map((item, i) => (
              <div
                key={`${item.kind}-${item.label}-${i}`}
                className={`command-palette-item${i === selectedIndex ? ' active' : ''}`}
                onMouseEnter={() => setSelectedIndex(i)}
                onClick={() => go(item)}
              >
                <span className="command-palette-item-icon">{item.icon}</span>
                <span className="command-palette-item-label">{item.label}</span>
                <span className="command-palette-item-kind">{item.kind}</span>
              </div>
            ))
          )}
        </div>
        <div className="command-palette-hint">
          <span>↑↓ navigate</span>
          <span>↵ select</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}
