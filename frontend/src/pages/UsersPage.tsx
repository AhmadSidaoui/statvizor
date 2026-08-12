import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/ToastContext';
import { rowFlashClass } from '../components/RowStatus';
import { LogoLoader } from '../components/LogoLoader';

const FLASH_MS = 1600;

export function UsersPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [grantingFor, setGrantingFor] = useState<string | null>(null);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState('');
  const [flashId, setFlashId] = useState<string | null>(null);

  function flashRow(id: string) {
    setFlashId(id);
    setTimeout(() => setFlashId(null), FLASH_MS);
  }

  const {
    data: users = [],
    isLoading,
    error: usersError,
  } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api.listAllUsers(),
    enabled: !!user?.isAdmin,
  });

  const { data: workspaces = [] } = useQuery({
    queryKey: ['admin-workspaces'],
    queryFn: () => api.listAllWorkspaces(),
    enabled: !!user?.isAdmin,
  });

  const error = usersError ? (usersError instanceof ApiError ? usersError.message : 'Could not load users') : null;

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['admin-users'] });
  }

  async function handleApprove(id: string, email: string) {
    try {
      await api.approveUser(id);
      invalidate();
      showToast(`Approved ${email}.`, 'success');
      flashRow(id);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not approve user', 'error');
    }
  }

  async function handleReject(id: string, email: string) {
    if (!confirm(`Reject ${email}'s access request?`)) return;
    try {
      await api.rejectUser(id);
      invalidate();
      showToast(`Rejected ${email}.`, 'success');
      flashRow(id);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not reject user', 'error');
    }
  }

  async function handleStatusChange(id: string, email: string, status: 'pending' | 'approved' | 'rejected') {
    try {
      await api.setUserStatus(id, status);
      invalidate();
      showToast(`Set ${email}'s status to ${status}.`, 'success');
      flashRow(id);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not update status', 'error');
    }
  }

  async function handleEmailVerifiedChange(id: string, email: string, emailVerified: boolean) {
    try {
      await api.setUserEmailVerified(id, emailVerified);
      invalidate();
      showToast(emailVerified ? `Marked ${email}'s email as verified.` : `Marked ${email}'s email as unverified.`, 'success');
      flashRow(id);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not update email verification', 'error');
    }
  }

  async function handleDelete(id: string, email: string) {
    if (!confirm(`Delete ${email}'s account? This also removes their workspace access.`)) return;
    try {
      await api.deleteUser(id);
      invalidate();
      showToast(`Deleted ${email}.`, 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not delete user', 'error');
    }
  }

  async function handleGrant(id: string) {
    if (!selectedWorkspaceId) return;
    try {
      await api.grantWorkspaceAccess(id, selectedWorkspaceId);
      invalidate();
      showToast('Access granted.', 'success');
      setGrantingFor(null);
      setSelectedWorkspaceId('');
      flashRow(id);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not grant access', 'error');
    }
  }

  async function handleRevoke(id: string, workspaceId: string, email: string, workspaceName: string) {
    if (!confirm(`Remove ${email}'s access to "${workspaceName}"?`)) return;
    try {
      await api.revokeWorkspaceAccess(id, workspaceId);
      invalidate();
      showToast('Access revoked.', 'success');
      flashRow(id);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not revoke access', 'error');
    }
  }

  if (!user?.isAdmin) {
    return (
      <div className="card" style={{ padding: 24 }}>
        <p>Only admins can access User Management.</p>
      </div>
    );
  }

  const pending = users.filter((u) => u.emailVerified && u.status === 'pending');

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">User Management</h1>
          <p className="page-subtitle">Approve access requests and grant workspace access.</p>
        </div>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      {pending.length > 0 && (
        <>
          <h2 style={{ fontSize: 15, margin: '0 0 10px' }}>Pending requests</h2>
          <div className="card connections-card" style={{ marginBottom: 24 }}>
            <table className="connections-table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Requested</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {pending.map((u) => (
                  <tr key={u.id}>
                    <td className="conn-name">{u.email}</td>
                    <td>{new Date(u.createdAt).toLocaleString()}</td>
                    <td className="conn-actions">
                      <button className="btn btn-primary" onClick={() => handleApprove(u.id, u.email)}>
                        Approve
                      </button>
                      <button className="btn btn-danger" onClick={() => handleReject(u.id, u.email)}>
                        Reject
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2 style={{ fontSize: 15, margin: '0 0 10px' }}>All users</h2>
      <div className="card connections-card">
        {isLoading ? (
          <LogoLoader label="Loading users…" />
        ) : (
          <table className="connections-table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Workspace access</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = u.id === user.id;
                return (
                  <tr key={u.id} className={flashId === u.id ? rowFlashClass('saved') : undefined}>
                    <td className="conn-name">{u.email}</td>
                    <td>
                      <span className={`badge ${u.isAdmin ? 'badge-success' : 'badge-neutral'}`}>
                        {u.isAdmin ? 'Admin' : 'Member'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span
                          className={`badge ${
                            u.status === 'approved' ? 'badge-success' : u.status === 'rejected' ? 'badge-error' : 'badge-neutral'
                          }`}
                        >
                          {u.status}
                        </span>
                        {isSelf ? (
                          !u.emailVerified && <span className="badge badge-neutral">unverified</span>
                        ) : (
                          <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13 }}>
                            <input
                              type="checkbox"
                              checked={u.emailVerified}
                              onChange={(e) => handleEmailVerifiedChange(u.id, u.email, e.target.checked)}
                            />
                            Email verified
                          </label>
                        )}
                        {!isSelf && (
                          <select
                            aria-label={`Change status for ${u.email}`}
                            value={u.status}
                            onChange={(e) =>
                              handleStatusChange(u.id, u.email, e.target.value as 'pending' | 'approved' | 'rejected')
                            }
                          >
                            <option value="pending">Pending</option>
                            <option value="approved">Approved</option>
                            <option value="rejected">Rejected</option>
                          </select>
                        )}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                        {u.workspaces.map((w) => (
                          <span key={w.workspaceId} className="badge badge-neutral">
                            {w.workspaceName}
                            {w.role !== 'owner' && (
                              <button
                                type="button"
                                onClick={() => handleRevoke(u.id, w.workspaceId, u.email, w.workspaceName)}
                                aria-label={`Revoke access to ${w.workspaceName}`}
                                style={{
                                  marginLeft: 6,
                                  background: 'none',
                                  border: 'none',
                                  cursor: 'pointer',
                                  color: 'inherit',
                                  font: 'inherit',
                                }}
                              >
                                ✕
                              </button>
                            )}
                          </span>
                        ))}
                        {!u.isAdmin &&
                          (grantingFor === u.id ? (
                            <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                              <select value={selectedWorkspaceId} onChange={(e) => setSelectedWorkspaceId(e.target.value)}>
                                <option value="">Choose…</option>
                                {workspaces
                                  .filter((w) => !u.workspaces.some((uw) => uw.workspaceId === w.id))
                                  .map((w) => (
                                    <option key={w.id} value={w.id}>
                                      {w.name}
                                    </option>
                                  ))}
                              </select>
                              <button className="btn btn-secondary" onClick={() => handleGrant(u.id)}>
                                Add
                              </button>
                              <button
                                className="btn btn-ghost"
                                onClick={() => {
                                  setGrantingFor(null);
                                  setSelectedWorkspaceId('');
                                }}
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button className="btn btn-secondary" onClick={() => setGrantingFor(u.id)}>
                              + Grant access
                            </button>
                          ))}
                      </div>
                    </td>
                    <td className="conn-actions">
                      {!isSelf && !u.isAdmin && (
                        <button className="btn btn-danger" onClick={() => handleDelete(u.id, u.email)}>
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
