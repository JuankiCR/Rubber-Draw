import { useEffect, useState, type FormEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import type { Workspace, WorkspaceMember, WorkspaceRole } from '@rubber-draw/domain';
import { ApiError, workspaceApi } from '../lib/api';

interface WorkspaceMembersModalProps {
  workspace: Workspace;
  onClose: () => void;
  readOnly?: boolean;
}

function formatDisplayEmail(email?: string): string | null {
  if (!email) return null;
  if (email.endsWith('@sso.internal')) return null;
  return email;
}

export function WorkspaceMembersModal({ workspace, onClose, readOnly = false }: WorkspaceMembersModalProps) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<WorkspaceRole>('editor');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    try {
      const res = await workspaceApi.listMembers(workspace.id);
      setMembers(res.members);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudieron cargar los miembros');
    }
  };

  useEffect(() => {
    void load();
  }, [workspace.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setError(null);
    setLoading(true);
    try {
      await workspaceApi.addMember(workspace.id, email.trim(), role);
      setEmail('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo agregar al miembro');
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = async (userId: string, nextRole: WorkspaceRole) => {
    setError(null);
    try {
      await workspaceApi.updateMemberRole(workspace.id, userId, nextRole);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo actualizar el rol');
    }
  };

  const handleRemove = async (userId: string) => {
    setError(null);
    try {
      await workspaceApi.removeMember(workspace.id, userId);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo quitar al miembro');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Miembros de ${workspace.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>Miembros — {workspace.name}</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {readOnly ? (
          <div className="muted" style={{ fontSize: 13 }}>
            Miembros sincronizados desde BOFFICE. Gestiona el acceso desde la configuración del proyecto en BOFFICE.
          </div>
        ) : (
          <form className="row" onSubmit={(e) => void handleAdd(e)}>
            <input
              type="email"
              className="input"
              style={{ flex: 1 }}
              placeholder="usuario@organizacion.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <select
              className="select"
              value={role}
              onChange={(e) => setRole(e.target.value as WorkspaceRole)}
            >
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
              <option value="owner">Owner</option>
            </select>
            <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
              Agregar
            </button>
          </form>
        )}

        <div className="stack" style={{ gap: 6 }}>
          {members.map((m) => {
            const visibleEmail = formatDisplayEmail(m.email);
            return (
              <div className="list-row" key={m.userId}>
                <div className="member-identity">
                  <span className="member-name">{m.displayName || visibleEmail || m.userId}</span>
                  {visibleEmail && m.displayName && <span className="member-email">{visibleEmail}</span>}
                </div>
                <div className="row">
                  {readOnly ? (
                    <span className="badge">{m.role}</span>
                  ) : (
                    <>
                      <select
                        className="select"
                        style={{ height: 30, fontSize: 13 }}
                        value={m.role}
                        onChange={(e) => void handleRoleChange(m.userId, e.target.value as WorkspaceRole)}
                      >
                        <option value="owner">Owner</option>
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                      {m.userId !== workspace.ownerUserId && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          aria-label="Eliminar miembro"
                          onClick={() => void handleRemove(m.userId)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
