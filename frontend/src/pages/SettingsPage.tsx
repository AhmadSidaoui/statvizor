import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, UploadedFile } from '../api/client';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useToast } from '../components/ToastContext';
import { formatBytes } from '../utils/format';
import './DataPage.css';
import './SettingsPage.css';

function StorageSection({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { data: files = [], isLoading: filesLoading } = useQuery({
    queryKey: ['files', workspaceId],
    queryFn: () => api.listFiles(workspaceId),
    enabled: !!workspaceId,
  });

  const { data: sources = [] } = useQuery({
    queryKey: ['sources', workspaceId],
    queryFn: () => api.listSources(workspaceId),
    enabled: !!workspaceId,
  });

  const sourcesByFileId = new Map<string, string[]>();
  for (const s of sources) {
    if (!s.fileId) continue;
    sourcesByFileId.set(s.fileId, [...(sourcesByFileId.get(s.fileId) ?? []), s.name]);
  }

  const totalBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);

  async function handleDelete(file: UploadedFile) {
    const usedBy = sourcesByFileId.get(file.id) ?? [];
    const warning =
      usedBy.length > 0
        ? `"${file.filename}" is used by ${usedBy.length > 1 ? 'sources' : 'source'} ${usedBy.join(', ')}. Delete anyway?`
        : `Delete "${file.filename}"? This can't be undone.`;
    if (!confirm(warning)) return;
    setDeletingId(file.id);
    try {
      await api.deleteFile(workspaceId, file.id);
      queryClient.setQueryData<UploadedFile[]>(['files', workspaceId], (prev) =>
        prev ? prev.filter((f) => f.id !== file.id) : prev,
      );
      showToast(`Deleted "${file.filename}".`, 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not delete file', 'error');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="card storage-card">
      <div className="storage-card-head">
        <div>
          <h2 style={{ fontSize: 16, margin: 0 }}>Storage</h2>
          <p style={{ fontSize: 13.5, color: 'var(--color-text-muted)', margin: '4px 0 0', lineHeight: 1.5 }}>
            Excel files uploaded for ingestion. Sources keep re-reading these bytes on every run, so deleting a file
            that's still in use is blocked until you delete or repoint the source(s) using it.
          </p>
        </div>
        {files.length > 0 && <span className="storage-total">{formatBytes(totalBytes)} total</span>}
      </div>

      {filesLoading ? (
        <div className="empty-state loading-pulse">Loading…</div>
      ) : files.length === 0 ? (
        <div className="empty-state">
          <p>No files uploaded yet — upload one when creating an Excel-backed source.</p>
        </div>
      ) : (
        <div className="storage-list">
          {files.map((file) => {
            const usedBy = sourcesByFileId.get(file.id) ?? [];
            return (
              <div className="storage-row" key={file.id}>
                <div className="storage-row-icon">📄</div>
                <div className="storage-row-main">
                  <div className="storage-row-name">{file.filename}</div>
                  <div className="storage-row-meta">
                    {formatBytes(file.sizeBytes)} · {file.sheets.length} sheet{file.sheets.length === 1 ? '' : 's'} ·
                    uploaded {new Date(file.createdAt).toLocaleDateString()}
                    {usedBy.length > 0 && (
                      <>
                        {' '}
                        · <span className="storage-row-used-by">used by {usedBy.join(', ')}</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => handleDelete(file)}
                  disabled={deletingId === file.id}
                >
                  {deletingId === file.id ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function WipeConfirmModal({
  workspaceName,
  onClose,
  onConfirmed,
}: {
  workspaceName: string;
  onClose: () => void;
  onConfirmed: () => void;
}) {
  const [confirmText, setConfirmText] = useState('');
  const [wiping, setWiping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { currentWorkspace } = useWorkspace();
  const { showToast } = useToast();
  const canConfirm = confirmText === workspaceName;

  async function handleConfirm() {
    if (!currentWorkspace || !canConfirm) return;
    setWiping(true);
    setError(null);
    try {
      await api.wipeWorkspaceData(currentWorkspace.id);
      showToast(`Wiped all data from "${workspaceName}".`, 'success');
      onConfirmed();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not wipe workspace data');
    } finally {
      setWiping(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Wipe Workspace Data</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        <p style={{ fontSize: 13.5, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>
          This permanently deletes every entity, signal, and value that's been ingested into{' '}
          <strong>{workspaceName}</strong> — this cannot be undone. Connections, sources, and uploaded files are kept,
          so you can re-run your sources afterward to repopulate the data.
        </p>

        <div className="field">
          <label htmlFor="confirm-workspace-name">
            Type <strong>{workspaceName}</strong> to confirm
          </label>
          <input
            id="confirm-workspace-name"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={workspaceName}
            autoFocus
          />
        </div>

        <div className="modal-actions">
          <div />
          <div className="modal-actions-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-danger" disabled={!canConfirm || wiping} onClick={handleConfirm}>
              {wiping ? 'Wiping…' : 'Wipe Workspace Data'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const { currentWorkspace } = useWorkspace();
  const [showWipeModal, setShowWipeModal] = useState(false);
  const [wipedAt, setWipedAt] = useState<Date | null>(null);

  if (!currentWorkspace) {
    return null;
  }

  const isOwner = currentWorkspace.role === 'owner';

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">Workspace-level settings for {currentWorkspace.name}.</p>
        </div>
      </div>

      {!isOwner ? (
        <div className="card">
          <div className="empty-state">
            <p>Only the workspace owner can access settings.</p>
          </div>
        </div>
      ) : (
        <>
          {wipedAt && (
            <div className="banner banner-success">
              Workspace data wiped at {wipedAt.toLocaleTimeString()}. Head to Sources and hit "Run" to repopulate it.
            </div>
          )}

          <StorageSection workspaceId={currentWorkspace.id} />

          <div className="card danger-zone-card">
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Danger Zone</h2>
            <p style={{ fontSize: 13.5, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>
              Permanently delete every entity, signal, and value ingested into this workspace. Connections and
              sources are kept, so they can be re-run afterward.
            </p>
            <button className="btn btn-danger" onClick={() => setShowWipeModal(true)}>
              Wipe Workspace Data
            </button>
          </div>
        </>
      )}

      {showWipeModal && (
        <WipeConfirmModal
          workspaceName={currentWorkspace.name}
          onClose={() => setShowWipeModal(false)}
          onConfirmed={() => {
            setShowWipeModal(false);
            setWipedAt(new Date());
          }}
        />
      )}
    </div>
  );
}
