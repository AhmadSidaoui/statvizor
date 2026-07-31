import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, ApiError, DataSource } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { WorkflowPipelineModal } from '../components/WorkflowPipelineModal';
import { ScheduleModal } from '../components/ScheduleModal';
import { formatSchedule, formatRelativeTime } from '../utils/schedule';
import './WorkflowsPage.css';

const POLL_MS = 1500;

function StatusBadge({ source }: { source: DataSource }) {
  if (source.lastRunStatus === 'running') {
    return (
      <span className="badge badge-running">
        <span className="btn-spinner" /> Running
      </span>
    );
  }
  if (source.lastRunStatus === 'success') return <span className="badge badge-success">✓ Success</span>;
  if (source.lastRunStatus === 'failed') return <span className="badge badge-error">✕ Failed</span>;
  return <span className="badge">Never run</span>;
}

export function WorkflowsPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? '';
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [graphSourceId, setGraphSourceId] = useState<string | null>(null);
  const [scheduleSourceId, setScheduleSourceId] = useState<string | null>(null);

  const {
    data: sources = [],
    isLoading: loading,
    error: sourcesError,
  } = useQuery({
    queryKey: ['sources', workspaceId],
    queryFn: () => api.listSources(workspaceId),
    enabled: !!workspaceId,
    refetchInterval: (query) => (query.state.data?.some((s) => s.lastRunStatus === 'running') ? POLL_MS : false),
    refetchIntervalInBackground: true,
    // The synthetic manual-entry source has nothing to run/schedule — it's
    // internal bookkeeping, not a workflow.
    select: (data) => data.filter((s) => s.type !== 'manual'),
  });
  const error = sourcesError ? (sourcesError instanceof ApiError ? sourcesError.message : 'Could not load workflows') : null;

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

  const graphSource = sources.find((s) => s.id === graphSourceId) ?? null;
  const scheduleSource = sources.find((s) => s.id === scheduleSourceId) ?? null;

  async function handleRun(source: DataSource) {
    try {
      await api.runSource(workspaceId, source.id, 'full');
      queryClient.invalidateQueries({ queryKey: ['sources', workspaceId] });
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Run failed to start';
      showToast(`Could not start "${source.name}": ${message}`, 'error');
    }
  }

  if (!currentWorkspace) return null;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Workflows</h1>
          <p className="page-subtitle">
            The ingestion pipeline for each source in {currentWorkspace.name} — run it on demand or put it on a
            recurring schedule.
          </p>
        </div>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      {loading ? (
        <div className="card empty-state loading-pulse">Loading…</div>
      ) : sources.length === 0 ? (
        <div className="card empty-state">
          <p>No sources yet — create one on the Sources page first, then it shows up here as a workflow.</p>
          <Link to="/sources" className="btn btn-primary">
            Go to Sources
          </Link>
        </div>
      ) : (
        <div className="workflow-list">
          {sources.map((source) => (
            <div className="card workflow-row" key={source.id}>
              <div className="workflow-row-main">
                <div className="workflow-row-name">
                  <span className={`workflow-type-icon workflow-type-${source.type}`}>
                    {source.type === 'sql' ? '🗄️' : '📄'}
                  </span>
                  <div>
                    <div className="workflow-row-title">{source.name}</div>
                    <div className="workflow-row-schedule">
                      {formatSchedule(source)}
                      {source.nextRunAt && ` — next ${formatRelativeTime(source.nextRunAt)}`}
                    </div>
                  </div>
                </div>
                <StatusBadge source={source} />
              </div>

              <div className="workflow-row-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setGraphSourceId(source.id)}>
                  View Pipeline
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setScheduleSourceId(source.id)}>
                  Schedule
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleRun(source)}
                  disabled={source.lastRunStatus === 'running'}
                >
                  Run Now
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {graphSource && <WorkflowPipelineModal source={graphSource} onClose={() => setGraphSourceId(null)} />}

      {scheduleSource && (
        <ScheduleModal
          workspaceId={workspaceId}
          source={scheduleSource}
          onClose={() => setScheduleSourceId(null)}
          onSaved={(updated) => {
            queryClient.setQueryData<DataSource[]>(['sources', workspaceId], (prev) =>
              prev ? prev.map((s) => (s.id === updated.id ? updated : s)) : prev,
            );
            showToast(
              updated.scheduleFrequency ? `Schedule saved for "${updated.name}".` : `Schedule cleared for "${updated.name}".`,
              'success',
            );
          }}
        />
      )}
    </div>
  );
}
