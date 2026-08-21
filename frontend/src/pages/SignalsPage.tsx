import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, Signal } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { SignalFormModal } from '../components/SignalFormModal';
import { Sparkline } from '../components/Sparkline';
import { rowFlashClass } from '../components/RowStatus';
import { LogoLoader } from '../components/LogoLoader';
import './DataPage.css';

const FLASH_MS = 1600;

function valueCount(signal: Signal) {
  return signal._count.dailyValues + signal._count.highFrequencyValues + signal._count.staticValues;
}

function aggregationLabel(level: Signal['aggregationLevel']) {
  return level === 'daily' ? 'Daily' : level === 'high_frequency' ? 'High frequency' : 'Static';
}

// Fetches its own recent values so each row's trend loads independently
// without complicating the page's main signals state.
function SignalTrend({ workspaceId, signal }: { workspaceId: string; signal: Signal }) {
  const { data } = useQuery({
    queryKey: ['signal-trend', workspaceId, signal.id],
    queryFn: () => api.getSignalTrend(workspaceId, signal.id, 30),
    enabled: signal.aggregationLevel !== 'static',
  });

  if (signal.aggregationLevel === 'static') {
    return <span style={{ color: 'var(--color-text-muted)' }}>—</span>;
  }
  if (!data) {
    return <span className="loading-pulse">…</span>;
  }
  return <Sparkline values={data.values} />;
}

export function SignalsPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [showModal, setShowModal] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editUnit, setEditUnit] = useState('');
  const [savingUnit, setSavingUnit] = useState(false);
  const [flashId, setFlashId] = useState<string | null>(null);

  const {
    data: signals = [],
    isLoading: loading,
    error: queryError,
  } = useQuery({
    queryKey: ['signals', workspaceId],
    queryFn: () => api.listSignals(workspaceId),
    enabled: !!workspaceId,
  });
  const [mutationError, setMutationError] = useState<string | null>(null);
  const error = mutationError ?? (queryError ? (queryError instanceof ApiError ? queryError.message : 'Could not load signals') : null);

  function invalidateSignals() {
    queryClient.invalidateQueries({ queryKey: ['signals', workspaceId] });
  }

  function startEditUnit(signal: Signal) {
    setEditingId(signal.id);
    setEditUnit(signal.unit ?? '');
  }

  function cancelEditUnit() {
    setEditingId(null);
    setEditUnit('');
  }

  async function saveEditUnit(signal: Signal) {
    setSavingUnit(true);
    setMutationError(null);
    try {
      await api.updateSignal(workspaceId, signal.id, { unit: editUnit || undefined });
      invalidateSignals();
      cancelEditUnit();
      showToast(`Updated unit for "${signal.name}".`, 'success');
      setFlashId(signal.id);
      setTimeout(() => setFlashId(null), FLASH_MS);
    } catch (err) {
      setMutationError(err instanceof ApiError ? err.message : 'Could not update unit');
    } finally {
      setSavingUnit(false);
    }
  }

  async function handleDelete(signal: Signal) {
    const count = valueCount(signal);
    const warning =
      count > 0
        ? `Delete signal "${signal.name}"? This will also delete ${count} recorded value(s) across all entities.`
        : `Delete signal "${signal.name}"?`;
    if (!confirm(warning)) return;
    await api.deleteSignal(workspaceId, signal.id);
    invalidateSignals();
    showToast(`Deleted signal "${signal.name}".`, 'success');
  }

  if (!currentWorkspace) {
    return null;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Signals</h1>
          <p className="page-subtitle">Named measures tracked across {currentWorkspace.name}.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          + New Signal
        </button>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      <div className="card connections-card">
        {loading ? (
          <LogoLoader label="Loading signals…" />
        ) : signals.length === 0 ? (
          <div className="empty-state">
            <p>No signals yet.</p>
            <button className="btn btn-primary" onClick={() => setShowModal(true)}>
              + New Signal
            </button>
          </div>
        ) : (
          <table className="connections-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Unit</th>
                <th>Aggregation level</th>
                <th>Values</th>
                <th>Trend (30d)</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {signals.map((signal) => (
                <tr key={signal.id} className={flashId === signal.id ? rowFlashClass('saved') : undefined}>
                  <td className="conn-name">{signal.name}</td>
                  <td>
                    {editingId === signal.id ? (
                      <input
                        value={editUnit}
                        onChange={(e) => setEditUnit(e.target.value)}
                        placeholder="e.g. USD"
                        style={{ width: 120 }}
                        autoFocus
                      />
                    ) : (
                      signal.unit ?? <span style={{ color: 'var(--color-text-muted)' }}>—</span>
                    )}
                  </td>
                  <td>{aggregationLabel(signal.aggregationLevel)}</td>
                  <td>{valueCount(signal)}</td>
                  <td>
                    <SignalTrend workspaceId={workspaceId} signal={signal} />
                  </td>
                  <td className="conn-actions">
                    {editingId === signal.id ? (
                      <>
                        <button
                          className="btn btn-secondary"
                          onClick={() => saveEditUnit(signal)}
                          disabled={savingUnit}
                        >
                          {savingUnit ? 'Saving…' : 'Save'}
                        </button>
                        <button className="btn btn-ghost" onClick={cancelEditUnit} disabled={savingUnit}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button className="btn btn-secondary" onClick={() => startEditUnit(signal)}>
                          Edit unit
                        </button>
                        <button className="btn btn-danger" onClick={() => handleDelete(signal)}>
                          Delete
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showModal && (
        <SignalFormModal
          workspaceId={workspaceId}
          onClose={() => setShowModal(false)}
          onCreated={() => {
            setShowModal(false);
            invalidateSignals();
            showToast('Signal created.', 'success');
          }}
        />
      )}
    </div>
  );
}
