import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, DataSource } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { SourceFormModal } from '../components/SourceFormModal';
import './DataPage.css';

type RunMode = 'full' | 'incremental';

const STAGES: { key: DataSource['runStage']; label: string }[] = [
  { key: 'connecting', label: 'Connecting' },
  { key: 'fetching', label: 'Fetching' },
  { key: 'mapping', label: 'Mapping' },
  { key: 'writing', label: 'Writing' },
];

const POLL_MS = 1500;

function useElapsedSeconds(startedAt: string | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!startedAt) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  if (!startedAt) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
}

function RunProgress({ source }: { source: DataSource }) {
  const elapsed = useElapsedSeconds(source.runStartedAt);
  const activeIndex = STAGES.findIndex((s) => s.key === source.runStage);
  return (
    <div className="run-stepper" title={`Running for ${elapsed}s`}>
      {STAGES.map((stage, i) => (
        <div
          key={stage.key}
          className={`run-step ${i < activeIndex ? 'done' : i === activeIndex ? 'active' : 'pending'}`}
        >
          <span className="run-step-dot" />
          <span className="run-step-label">{stage.label}</span>
        </div>
      ))}
      <span className="run-elapsed">{elapsed}s</span>
    </div>
  );
}

function RunButton({
  source,
  mode,
  onModeChange,
  onRun,
}: {
  source: DataSource;
  mode: RunMode;
  onModeChange: (mode: RunMode) => void;
  onRun: (mode: RunMode) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const running = source.lastRunStatus === 'running';

  if (source.aggregationLevel === 'static') {
    return (
      <button className="btn btn-secondary" onClick={() => onRun('full')} disabled={running}>
        Run
      </button>
    );
  }

  const modeLabel = mode === 'incremental' ? 'Since last run' : 'Full history (overwrite)';

  return (
    <div className="run-split-btn" ref={ref}>
      <button
        className="btn btn-secondary run-split-main"
        title={`Run — ${modeLabel}`}
        onClick={() => onRun(mode)}
        disabled={running}
      >
        Run
      </button>
      <button
        className="btn btn-secondary run-split-caret"
        aria-label="Choose run mode"
        onClick={() => setMenuOpen((v) => !v)}
        disabled={running}
      >
        ▾
      </button>
      {menuOpen && (
        <div className="run-split-menu">
          <button
            className="run-split-menu-item"
            onClick={() => {
              setMenuOpen(false);
              onModeChange('incremental');
              onRun('incremental');
            }}
          >
            <div className="run-split-menu-title">Since last run</div>
            <div className="run-split-menu-sub">
              {source.lastRunAt ? 'Only refresh recent data' : 'No prior run — will import full history'}
            </div>
          </button>
          <button
            className="run-split-menu-item"
            onClick={() => {
              setMenuOpen(false);
              onModeChange('full');
              onRun('full');
            }}
          >
            <div className="run-split-menu-title">Full history (overwrite)</div>
            <div className="run-split-menu-sub">Re-import everything from scratch</div>
          </button>
        </div>
      )}
    </div>
  );
}

export function SourcesPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [editingSource, setEditingSource] = useState<DataSource | null>(null);
  const [runModes, setRunModes] = useState<Record<string, RunMode>>({});

  const { data: connections = [], error: connectionsError } = useQuery({
    queryKey: ['connections', workspaceId],
    queryFn: () => api.listConnections(workspaceId),
    enabled: !!workspaceId,
  });

  const { data: files = [] } = useQuery({
    queryKey: ['files', workspaceId],
    queryFn: () => api.listFiles(workspaceId),
    enabled: !!workspaceId,
  });

  const {
    data: sources = [],
    isLoading: loading,
    error: sourcesError,
  } = useQuery({
    queryKey: ['sources', workspaceId],
    queryFn: () => api.listSources(workspaceId),
    enabled: !!workspaceId,
    // The old hand-rolled setInterval polled regardless of tab focus; React
    // Query's refetchInterval pauses in background tabs by default, so this
    // opts back in — otherwise a user who tabs away mid-run sees a stale
    // progress bar until they refocus.
    refetchInterval: (query) => (query.state.data?.some((s) => s.lastRunStatus === 'running') ? POLL_MS : false),
    refetchIntervalInBackground: true,
    // The synthetic manual-entry source is internal bookkeeping (satisfies a
    // DB constraint for hand-typed values) — nothing here to run/edit/delete.
    select: (data) => data.filter((s) => s.type !== 'manual'),
  });

  const queryErr = sourcesError ?? connectionsError;
  const error = queryErr ? (queryErr instanceof ApiError ? queryErr.message : 'Could not load sources') : null;

  // Toast on a running -> success/failed transition, tracked by diffing
  // against the previous poll's data (React Query gives a fresh array each
  // fetch, so identity alone can't tell us what changed).
  const prevSourcesRef = useRef<DataSource[]>([]);
  useEffect(() => {
    const previous = prevSourcesRef.current;
    for (const s of sources) {
      const prev = previous.find((p) => p.id === s.id);
      if (prev?.lastRunStatus === 'running' && s.lastRunStatus !== 'running') {
        if (s.lastRunStatus === 'success') {
          showToast(`"${s.name}" ran successfully — ${s.lastRunMessage ?? 'done'}.`, 'success');
        } else if (s.lastRunStatus === 'failed') {
          showToast(`"${s.name}" failed to run: ${s.lastRunMessage ?? 'Unknown error'}`, 'error');
        }
      }
    }
    prevSourcesRef.current = sources;
  }, [sources, showToast]);

  async function handleRun(source: DataSource, mode: RunMode) {
    try {
      await api.runSource(workspaceId, source.id, mode);
      queryClient.invalidateQueries({ queryKey: ['sources', workspaceId] });
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Run failed to start';
      showToast(`Could not start "${source.name}": ${message}`, 'error');
    }
  }

  async function handleDelete(sourceId: string, sourceName: string) {
    if (!confirm('Delete this source? Its stored data will remain unless you also clear it separately.')) return;
    await api.deleteSource(workspaceId, sourceId);
    queryClient.invalidateQueries({ queryKey: ['sources', workspaceId] });
    showToast(`Deleted source "${sourceName}".`, 'success');
  }

  function sourceOrigin(source: DataSource) {
    if (source.type === 'sql') {
      return connections.find((c) => c.id === source.connectionId)?.name ?? '—';
    }
    const file = files.find((f) => f.id === source.fileId);
    return file ? `${file.filename} › ${source.sheetName}` : (source.sheetName ?? '—');
  }

  function modeFor(source: DataSource): RunMode {
    return runModes[source.id] ?? (source.lastRunAt ? 'incremental' : 'full');
  }

  if (!currentWorkspace) {
    return null;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Sources</h1>
          <p className="page-subtitle">Pull/upload jobs that populate {currentWorkspace.name}'s data.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          + New Source
        </button>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      <div className="card connections-card">
        {loading ? (
          <div className="empty-state loading-pulse">Loading sources…</div>
        ) : sources.length === 0 ? (
          <div className="empty-state">
            <p>No sources yet.</p>
            <button className="btn btn-primary" onClick={() => setShowModal(true)}>
              + New Source
            </button>
          </div>
        ) : (
          <table className="connections-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Origin</th>
                <th>Entity type</th>
                <th>Level</th>
                <th>Last run</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {sources.map((source) => (
                <tr key={source.id}>
                  <td className="conn-name">{source.name}</td>
                  <td>{source.type === 'sql' ? 'SQL' : 'Excel'}</td>
                  <td>{sourceOrigin(source)}</td>
                  <td>{source.entityType}</td>
                  <td>
                    {source.aggregationLevel === 'daily'
                      ? 'Daily'
                      : source.aggregationLevel === 'high_frequency'
                        ? 'High-frequency'
                        : 'Static'}
                  </td>
                  <td>
                    {source.lastRunStatus === 'running' ? (
                      <RunProgress source={source} />
                    ) : source.lastRunAt ? (
                      <span
                        className={`badge ${source.lastRunStatus === 'success' ? 'badge-success' : 'badge-error'}`}
                        title={source.lastRunMessage ?? ''}
                      >
                        {source.lastRunStatus === 'success' ? '✓' : '✕'} {new Date(source.lastRunAt).toLocaleString()}
                        {source.lastRunMode === 'incremental' ? ' · incremental' : ''}
                      </span>
                    ) : (
                      <span className="badge badge-neutral">Never run</span>
                    )}
                  </td>
                  <td className="conn-actions">
                    <RunButton
                      source={source}
                      mode={modeFor(source)}
                      onModeChange={(mode) => setRunModes((m) => ({ ...m, [source.id]: mode }))}
                      onRun={(mode) => handleRun(source, mode)}
                    />
                    <button className="btn btn-secondary" onClick={() => setEditingSource(source)}>
                      Edit
                    </button>
                    <button className="btn btn-danger" onClick={() => handleDelete(source.id, source.name)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {(showModal || editingSource) && (
        <SourceFormModal
          workspaceId={workspaceId}
          connections={connections}
          existingSource={editingSource ?? undefined}
          onClose={() => {
            setShowModal(false);
            setEditingSource(null);
          }}
          onSaved={() => {
            setShowModal(false);
            setEditingSource(null);
            queryClient.invalidateQueries({ queryKey: ['sources', workspaceId] });
            queryClient.invalidateQueries({ queryKey: ['files', workspaceId] });
          }}
        />
      )}
    </div>
  );
}
