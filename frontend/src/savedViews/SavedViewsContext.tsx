import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
import { api, DataViewConfig, SavedView } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';

interface SavedViewsContextValue {
  savedViews: SavedView[];
  loading: boolean;
  createView: (name: string, config: DataViewConfig) => Promise<SavedView>;
  deleteView: (viewId: string) => Promise<void>;
}

const SavedViewsContext = createContext<SavedViewsContextValue | undefined>(undefined);

// Saved views live in the sidebar (under Data) as well as on the Data page
// itself, so this is a context rather than page-local state — both need the
// same workspace-scoped list, and it must refetch whenever the workspace switches.
export function SavedViewsProvider({ children }: { children: ReactNode }) {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? null;
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async (id: string | null) => {
    if (!id) {
      setSavedViews([]);
      return;
    }
    setLoading(true);
    try {
      const list = await api.listSavedViews(id);
      setSavedViews(list);
    } catch {
      // The sidebar tree just degrades to "no saved views" — not worth a page-level error banner.
      setSavedViews([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh(workspaceId);
  }, [workspaceId, refresh]);

  const createView = useCallback(
    async (name: string, config: DataViewConfig) => {
      if (!workspaceId) throw new Error('No workspace selected');
      const view = await api.createSavedView(workspaceId, name, config);
      setSavedViews((prev) => [...prev, view]);
      return view;
    },
    [workspaceId],
  );

  const deleteView = useCallback(
    async (viewId: string) => {
      if (!workspaceId) return;
      await api.deleteSavedView(workspaceId, viewId);
      setSavedViews((prev) => prev.filter((v) => v.id !== viewId));
    },
    [workspaceId],
  );

  return (
    <SavedViewsContext.Provider value={{ savedViews, loading, createView, deleteView }}>
      {children}
    </SavedViewsContext.Provider>
  );
}

export function useSavedViews() {
  const ctx = useContext(SavedViewsContext);
  if (!ctx) throw new Error('useSavedViews must be used within SavedViewsProvider');
  return ctx;
}
