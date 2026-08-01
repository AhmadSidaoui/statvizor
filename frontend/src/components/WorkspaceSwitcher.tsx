import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { NewWorkspaceModal } from './NewWorkspaceModal';
import './WorkspaceSwitcher.css';

export function WorkspaceSwitcher() {
  const { user } = useAuth();
  const { workspaces, currentWorkspace, switchWorkspace } = useWorkspace();
  const [showModal, setShowModal] = useState(false);

  function handleChange(value: string) {
    if (value === '__new__') {
      setShowModal(true);
      return;
    }
    switchWorkspace(value);
  }

  return (
    <div className="workspace-switcher">
      <select
        className="workspace-select"
        value={currentWorkspace?.id ?? ''}
        onChange={(e) => handleChange(e.target.value)}
        aria-label="Current workspace"
      >
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
        {user?.isAdmin && <option value="__new__">+ New workspace…</option>}
      </select>

      {showModal && <NewWorkspaceModal onClose={() => setShowModal(false)} />}
    </div>
  );
}
