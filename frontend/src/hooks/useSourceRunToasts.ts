import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DataSource } from '../api/client';
import { useToast } from '../components/ToastContext';

// Toasts on a running -> success/failed transition, tracked by diffing
// against the previous poll's data (React Query gives a fresh array each
// fetch, so identity alone can't tell us what changed). Shared by any page
// that renders live source-run state (SourcesPage, the Dashboard's quick
// drag-and-drop ingest) so the behavior — and the signals/entities cache
// invalidation that goes with it — stays identical everywhere.
export function useSourceRunToasts(sources: DataSource[], workspaceId: string) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const prevSourcesRef = useRef<DataSource[]>([]);

  useEffect(() => {
    const previous = prevSourcesRef.current;
    for (const s of sources) {
      const prev = previous.find((p) => p.id === s.id);
      if (prev?.lastRunStatus === 'running' && s.lastRunStatus !== 'running') {
        if (s.lastRunStatus === 'success') {
          showToast(`"${s.name}" ran successfully — ${s.lastRunMessage ?? 'done'}.`, 'success');
          // A run can create brand-new signals/entities (resolveEntityIds/
          // resolveSignalIds auto-create on first sight) — without this,
          // the Data/Signals/Entities pages could serve stale cached lists
          // missing them for up to staleTime, or until their own next visit.
          queryClient.invalidateQueries({ queryKey: ['signals', workspaceId] });
          queryClient.invalidateQueries({ queryKey: ['entities', workspaceId] });
          queryClient.invalidateQueries({ queryKey: ['static-entity-types', workspaceId] });
        } else if (s.lastRunStatus === 'failed') {
          showToast(`"${s.name}" failed to run: ${s.lastRunMessage ?? 'Unknown error'}`, 'error');
        }
      }
    }
    prevSourcesRef.current = sources;
  }, [sources, showToast, queryClient, workspaceId]);
}
