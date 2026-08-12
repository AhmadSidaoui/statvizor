import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../api/client';
import { downloadCsv } from '../utils/csvExport';
import { LogoLoader } from './LogoLoader';
import '../pages/DataPage.css';

interface Props {
  workspaceId: string;
  // Controlled by the parent (DataPage) so a saved view can capture and
  // restore which entity type was selected — this component only owns the
  // list of available types and the fetched data for the current one.
  entityType: string;
  onEntityTypeChange: (entityType: string) => void;
}

export function StaticDataView({ workspaceId, entityType, onEntityTypeChange }: Props) {
  const [displayUnit, setDisplayUnit] = useState<string | null>(null);

  const {
    data: entityTypes = [],
    isLoading: loadingTypes,
    error: typesError,
  } = useQuery({
    queryKey: ['static-entity-types', workspaceId],
    queryFn: () => api.listStaticEntityTypes(workspaceId),
    enabled: !!workspaceId,
  });

  // Only re-derive the default selection when the available types actually
  // change — not on every render — otherwise this would fight the user's own
  // selection.
  useEffect(() => {
    if (entityTypes.length > 0 && (!entityType || !entityTypes.includes(entityType))) {
      onEntityTypeChange(entityTypes[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityTypes]);

  useEffect(() => {
    setDisplayUnit(null);
  }, [entityType]);

  const {
    data,
    isLoading: loadingData,
    error: dataError,
  } = useQuery({
    queryKey: ['static-data', workspaceId, entityType, displayUnit],
    queryFn: () => api.getStaticData(workspaceId, entityType, displayUnit ?? undefined),
    enabled: !!workspaceId && !!entityType,
  });

  const loading = loadingTypes || loadingData;
  const queryErr = typesError ?? dataError;
  const error = queryErr ? (queryErr instanceof ApiError ? queryErr.message : 'Could not load static data') : null;

  // Which unit codes any of this entity type's columns could convert to —
  // union across every distinct unit currently present (works whether that's
  // the native unit or one already picked via the toggle, since convertible
  // lookups are symmetric).
  const columnUnitCodes = data ? Array.from(new Set(Object.values(data.columnUnits).filter((u): u is string => !!u))) : [];
  const { data: convertibleUnits = [] } = useQuery({
    queryKey: ['static-convertible-units', workspaceId, columnUnitCodes],
    queryFn: async () => {
      const results = await Promise.all(columnUnitCodes.map((u) => api.getConvertibleTargets(workspaceId, u)));
      const codes = new Set<string>();
      results.forEach((list) => list.forEach((c) => codes.add(c)));
      return Array.from(codes);
    },
    enabled: !!workspaceId && columnUnitCodes.length > 0,
  });

  function handleExport() {
    if (!data) return;
    const headers = ['Entity', ...data.columns];
    const rows = data.rows.map((r) => [r.entityName, ...data.columns.map((c) => r.values[c] ?? '')]);
    downloadCsv(`${entityType}-static-data.csv`, headers, rows);
  }

  if (entityTypes.length === 0 && !loading) {
    return (
      <div className="card empty-state">
        <p>No static data yet — run a static source on the Sources page.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="data-filters card">
        <select className="data-select" value={entityType} onChange={(e) => onEntityTypeChange(e.target.value)}>
          {entityTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        {convertibleUnits.length > 0 && (
          <div className="currency-toggle">
            <button
              className={`currency-toggle-btn${!displayUnit ? ' active' : ''}`}
              onClick={() => setDisplayUnit(null)}
            >
              Original
            </button>
            {convertibleUnits.map((code) => (
              <button
                key={code}
                className={`currency-toggle-btn${displayUnit === code ? ' active' : ''}`}
                onClick={() => setDisplayUnit(code)}
              >
                {code}
              </button>
            ))}
          </div>
        )}
        <button className="btn btn-secondary" onClick={handleExport} disabled={!data || data.rows.length === 0}>
          Export CSV
        </button>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      <div className="card connections-card">
        {loading ? (
          <LogoLoader />
        ) : !data || data.rows.length === 0 ? (
          <div className="empty-state">
            <p>No static data for this entity type.</p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="connections-table">
              <thead>
                <tr>
                  <th>Entity</th>
                  {data.columns.map((c) => (
                    <th key={c}>
                      {c}
                      {data.columnUnits[c] ? ` (${data.columnUnits[c]})` : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.entityId}>
                    <td className="conn-name">{row.entityName}</td>
                    {data.columns.map((c) => (
                      <td key={c}>{row.values[c] ?? <span style={{ color: 'var(--color-text-muted)' }}>—</span>}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
