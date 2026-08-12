import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, Unit, UnitConversionRate } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { rowFlashClass } from '../components/RowStatus';
import { LogoLoader } from '../components/LogoLoader';
import './DataPage.css';
import './UnitsPage.css';

const FLASH_MS = 1600;

const inputStyle = {
  border: '1px solid var(--color-border)',
  borderRadius: 6,
  padding: '9px 11px',
  fontSize: 14,
} as const;

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

export function UnitsPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [savingUnit, setSavingUnit] = useState(false);

  const [fromCode, setFromCode] = useState('');
  const [toCode, setToCode] = useState('');
  const [newRate, setNewRate] = useState('');
  const [newEffectiveFrom, setNewEffectiveFrom] = useState(todayIsoDate());
  const [savingRate, setSavingRate] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [flashUnitId, setFlashUnitId] = useState<string | null>(null);
  const [flashRateId, setFlashRateId] = useState<string | null>(null);

  const {
    data: units = [],
    isLoading: loadingUnits,
    error: unitsError,
  } = useQuery({
    queryKey: ['units', workspaceId],
    queryFn: () => api.listUnits(workspaceId),
    enabled: !!workspaceId,
  });

  useEffect(() => {
    if (units.length > 0 && !units.some((u) => u.code === fromCode)) setFromCode(units[0].code);
    if (units.length > 1 && !units.some((u) => u.code === toCode)) {
      setToCode(units.find((u) => u.code !== units[0].code)?.code ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units]);

  const {
    data: rates = [],
    isLoading: loadingRates,
    error: ratesError,
  } = useQuery({
    queryKey: ['unit-rates', workspaceId, fromCode, toCode],
    queryFn: () => api.listUnitRates(workspaceId, fromCode, toCode),
    enabled: !!workspaceId && !!fromCode && !!toCode,
  });

  const queryErr = unitsError ?? ratesError;
  const error =
    mutationError ?? (queryErr ? (queryErr instanceof ApiError ? queryErr.message : 'Could not load units') : null);

  function invalidateUnits() {
    queryClient.invalidateQueries({ queryKey: ['units', workspaceId] });
  }

  function invalidateRates() {
    queryClient.invalidateQueries({ queryKey: ['unit-rates', workspaceId] });
  }

  async function handleAddUnit(e: FormEvent) {
    e.preventDefault();
    if (!newCode.trim()) return;
    setSavingUnit(true);
    setMutationError(null);
    try {
      const created = await api.createUnit(workspaceId, {
        code: newCode.trim().toUpperCase(),
        name: newName.trim() || undefined,
      });
      setNewCode('');
      setNewName('');
      showToast(`Added unit "${created.code}".`, 'success');
      invalidateUnits();
      setFlashUnitId(created.id);
      setTimeout(() => setFlashUnitId(null), FLASH_MS);
    } catch (err) {
      setMutationError(err instanceof ApiError ? err.message : 'Could not add unit');
    } finally {
      setSavingUnit(false);
    }
  }

  async function handleDeleteUnit(unit: Unit) {
    if (!confirm(`Delete unit "${unit.code}"? Any conversion rates involving it will also be deleted.`)) return;
    await api.deleteUnit(workspaceId, unit.id);
    showToast(`Deleted unit "${unit.code}".`, 'success');
    invalidateUnits();
    invalidateRates();
  }

  async function handleAddRate(e: FormEvent) {
    e.preventDefault();
    const rateValue = Number(newRate);
    if (!fromCode || !toCode || fromCode === toCode || Number.isNaN(rateValue) || rateValue <= 0) return;
    setSavingRate(true);
    setMutationError(null);
    try {
      const created = await api.createUnitRate(workspaceId, {
        fromCode,
        toCode,
        rate: rateValue,
        effectiveFrom: newEffectiveFrom,
      });
      setNewRate('');
      showToast(`Added rate: 1 ${fromCode} = ${rateValue} ${toCode}, effective ${newEffectiveFrom}.`, 'success');
      invalidateRates();
      setFlashRateId(created.id);
      setTimeout(() => setFlashRateId(null), FLASH_MS);
    } catch (err) {
      setMutationError(err instanceof ApiError ? err.message : 'Could not add conversion rate');
    } finally {
      setSavingRate(false);
    }
  }

  async function handleDeleteRate(rate: UnitConversionRate) {
    if (!confirm('Delete this conversion rate?')) return;
    await api.deleteUnitRate(workspaceId, rate.id);
    showToast('Deleted conversion rate.', 'success');
    invalidateRates();
  }

  const otherUnits = useMemo(() => units.filter((u) => u.code !== fromCode), [units, fromCode]);

  if (!currentWorkspace) {
    return null;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Units</h1>
          <p className="page-subtitle">
            Currencies and units used in {currentWorkspace.name}, and the dated conversion rates between them.
          </p>
        </div>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      <div className="card connections-card">
        <h2 className="units-section-title">Units</h2>
        <form className="units-inline-form" onSubmit={handleAddUnit}>
          <input
            style={inputStyle}
            value={newCode}
            onChange={(e) => setNewCode(e.target.value)}
            placeholder="Code, e.g. LBP"
            maxLength={12}
          />
          <input
            style={inputStyle}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Name (optional), e.g. Lebanese Pound"
          />
          <button className="btn btn-primary" type="submit" disabled={savingUnit || !newCode.trim()}>
            {savingUnit ? 'Adding…' : '+ Add Unit'}
          </button>
        </form>

        {loadingUnits ? (
          <LogoLoader label="Loading units…" />
        ) : units.length === 0 ? (
          <div className="empty-state">
            <p>No units yet — add the currencies/units your signals use (e.g. LBP, USD).</p>
          </div>
        ) : (
          <table className="connections-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Created</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {units.map((unit) => (
                <tr key={unit.id} className={flashUnitId === unit.id ? rowFlashClass('saved') : undefined}>
                  <td className="conn-name">{unit.code}</td>
                  <td>{unit.name ?? <span style={{ color: 'var(--color-text-muted)' }}>—</span>}</td>
                  <td>{new Date(unit.createdAt).toLocaleDateString()}</td>
                  <td className="conn-actions">
                    <button className="btn btn-danger" onClick={() => handleDeleteUnit(unit)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card connections-card" style={{ marginTop: 16 }}>
        <h2 className="units-section-title">Conversion Rates</h2>

        {units.length < 2 ? (
          <div className="empty-state">
            <p>Add at least two units above to set up a conversion rate between them.</p>
          </div>
        ) : (
          <>
            <div className="units-pair-select">
              <select style={inputStyle} value={fromCode} onChange={(e) => setFromCode(e.target.value)}>
                {units.map((u) => (
                  <option key={u.id} value={u.code}>
                    {u.code}
                  </option>
                ))}
              </select>
              <span className="units-pair-arrow">→</span>
              <select style={inputStyle} value={toCode} onChange={(e) => setToCode(e.target.value)}>
                {otherUnits.map((u) => (
                  <option key={u.id} value={u.code}>
                    {u.code}
                  </option>
                ))}
              </select>
            </div>

            <form className="units-inline-form" onSubmit={handleAddRate}>
              <span className="units-rate-label">
                1 {fromCode} =
              </span>
              <input
                style={inputStyle}
                type="number"
                step="any"
                min="0"
                value={newRate}
                onChange={(e) => setNewRate(e.target.value)}
                placeholder={`Rate in ${toCode || '…'}`}
              />
              <span className="units-rate-label">{toCode}</span>
              <input
                style={inputStyle}
                type="date"
                value={newEffectiveFrom}
                onChange={(e) => setNewEffectiveFrom(e.target.value)}
              />
              <button className="btn btn-primary" type="submit" disabled={savingRate || !newRate}>
                {savingRate ? 'Adding…' : '+ Add Rate'}
              </button>
            </form>

            {loadingRates ? (
              <LogoLoader label="Loading rates…" />
            ) : rates.length === 0 ? (
              <div className="empty-state">
                <p>
                  No rate history for {fromCode} → {toCode} yet.
                </p>
              </div>
            ) : (
              <table className="connections-table">
                <thead>
                  <tr>
                    <th>Rate</th>
                    <th>Effective from</th>
                    <th>Added</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rates.map((rate) => (
                    <tr key={rate.id} className={flashRateId === rate.id ? rowFlashClass('saved') : undefined}>
                      <td className="conn-name">
                        1 {rate.fromUnit.code} = {rate.rate} {rate.toUnit.code}
                      </td>
                      <td>{new Date(rate.effectiveFrom).toLocaleDateString()}</td>
                      <td>{new Date(rate.createdAt).toLocaleDateString()}</td>
                      <td className="conn-actions">
                        <button className="btn btn-danger" onClick={() => handleDeleteRate(rate)}>
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </div>
  );
}
