import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
import { api, Workspace } from '../api/client';
import { useAuth } from '../auth/AuthContext';

interface WorkspaceContextValue {
  workspaces: Workspace[];
  currentWorkspace: Workspace | null;
  loading: boolean;
  error: string | null;
  switchWorkspace: (workspaceId: string) => void;
  createWorkspace: (name: string) => Promise<Workspace>;
  refresh: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(undefined);

const STORED_WORKSPACE_KEY = 'currentWorkspaceId';

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [currentWorkspaceId, setCurrentWorkspaceId] = useState<string | null>(() =>
    localStorage.getItem(STORED_WORKSPACE_KEY),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listWorkspaces();
      setWorkspaces(list);
      setCurrentWorkspaceId((prev) => {
        if (prev && list.some((w) => w.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load workspaces');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      refresh();
    } else {
      setWorkspaces([]);
      setCurrentWorkspaceId(null);
    }
  }, [isAuthenticated, refresh]);

  const switchWorkspace = useCallback((workspaceId: string) => {
    setCurrentWorkspaceId(workspaceId);
    localStorage.setItem(STORED_WORKSPACE_KEY, workspaceId);
  }, []);

  const createWorkspace = useCallback(
    async (name: string) => {
      const workspace = await api.createWorkspace(name);
      await refresh();
      switchWorkspace(workspace.id);
      return workspace;
    },
    [refresh, switchWorkspace],
  );

  const currentWorkspace = workspaces.find((w) => w.id === currentWorkspaceId) ?? null;

  return (
    <WorkspaceContext.Provider
      value={{ workspaces, currentWorkspace, loading, error, switchWorkspace, createWorkspace, refresh }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
