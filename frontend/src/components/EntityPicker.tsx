import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import './EntityPicker.css';

interface Props {
  workspaceId: string;
  signalId: string;
  selected: string[];
  onChange: (names: string[]) => void;
}

const SEARCH_DEBOUNCE_MS = 250;

export function EntityPicker({ workspaceId, signalId, selected, onChange }: Props) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [search]);

  const { data: results = [], isLoading: loading } = useQuery({
    queryKey: ['top-entities', workspaceId, signalId, debouncedSearch],
    queryFn: () => api.listEntities(workspaceId, signalId, { search: debouncedSearch || undefined, limit: 30 }),
    enabled: !!workspaceId && !!signalId,
  });

  function toggle(name: string) {
    onChange(selected.includes(name) ? selected.filter((n) => n !== name) : [...selected, name]);
  }

  function selectAllVisible() {
    const visibleNames = results.map((r) => r.entityName);
    onChange(Array.from(new Set([...selected, ...visibleNames])));
  }

  return (
    <div className="data-product-list card">
      <div className="data-product-list-title-row">
        <div className="data-product-list-title">Products</div>
        <div className="entity-bulk-actions">
          <button type="button" className="entity-bulk-btn" onClick={selectAllVisible} disabled={results.length === 0}>
            Select all
          </button>
          <button type="button" className="entity-bulk-btn" onClick={() => onChange([])} disabled={selected.length === 0}>
            Clear
          </button>
        </div>
      </div>
      <input
        className="entity-search"
        type="text"
        placeholder="Search products…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {selected.length > 0 && (
        <div className="entity-chips">
          {selected.map((name) => (
            <span key={name} className="entity-chip">
              <span className="entity-chip-label">{name}</span>
              <button type="button" onClick={() => toggle(name)} aria-label={`Remove ${name}`}>
                ✕
              </button>
            </span>
          ))}
        </div>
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
    </div>
  );
}
