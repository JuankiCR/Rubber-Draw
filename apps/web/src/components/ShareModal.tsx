import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Link2, Trash2, X } from 'lucide-react';
import type {
  DiagramGrant,
  DiagramMetadata,
  DiagramPermission,
  DiagramVisibility,
} from '@rubber-draw/domain';
import { ApiError, diagramApi } from '../lib/api';

interface ShareModalProps {
  diagram: DiagramMetadata;
  onClose: () => void;
  onUpdated: (metadata: DiagramMetadata) => void;
}

export function ShareModal({ diagram, onClose, onUpdated }: ShareModalProps) {
  const [meta, setMeta] = useState<DiagramMetadata>(diagram);
  const [grants, setGrants] = useState<DiagramGrant[]>([]);
  const [email, setEmail] = useState('');
  const [permission, setPermission] = useState<DiagramPermission>('write');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void diagramApi
      .listGrants(diagram.id)
      .then((res) => setGrants(res.grants))
      .catch(() => {});
  }, [diagram.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const shareUrl = meta.shareToken
    ? `${window.location.origin}/share/${encodeURIComponent(meta.shareToken)}`
    : null;

  const handleVisibilityChange = async (visibility: DiagramVisibility) => {
    setError(null);
    setLoading(true);
    try {
      const res = await diagramApi.update(meta.id, { visibility });
      setMeta(res.metadata);
      onUpdated(res.metadata);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo actualizar la visibilidad');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateShareLink = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await diagramApi.createShareLink(meta.id);
      setMeta(res.metadata);
      onUpdated(res.metadata);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo generar el enlace');
    } finally {
      setLoading(false);
    }
  };

  const handleRevokeShareLink = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await diagramApi.revokeShareLink(meta.id);
      setMeta(res.metadata);
      onUpdated(res.metadata);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo revocar el enlace');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleAddGrant = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const res = await diagramApi.upsertGrant(meta.id, email.trim(), permission);
      setGrants((prev) => {
        const rest = prev.filter((g) => g.userId !== res.grant.userId);
        return [...rest, res.grant];
      });
      setEmail('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo asignar el permiso');
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveGrant = async (userId: string) => {
    setError(null);
    try {
      await diagramApi.removeGrant(meta.id, userId);
      setGrants((prev) => prev.filter((g) => g.userId !== userId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo quitar el permiso');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Compartir ${meta.title}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>Compartir “{meta.title}”</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <div className="field">
          <label htmlFor="diagram-visibility">Visibilidad en el workspace</label>
          <select
            id="diagram-visibility"
            className="select"
            value={meta.visibility}
            disabled={loading}
            onChange={(e) => void handleVisibilityChange(e.target.value as DiagramVisibility)}
          >
            <option value="private">Privado (solo creador y permisos explícitos)</option>
            <option value="workspace">Workspace (miembros del espacio)</option>
            <option value="public_link">Enlace público habilitado</option>
          </select>
        </div>

        <div className="stack" style={{ gap: 8 }}>
          <div className="row-between">
            <span style={{ fontSize: 13, fontWeight: 500 }}>Enlace público de solo lectura</span>
            {shareUrl ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={loading}
                onClick={() => void handleRevokeShareLink()}
              >
                Revocar enlace
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={loading}
                onClick={() => void handleCreateShareLink()}
              >
                <Link2 size={14} /> Generar enlace
              </button>
            )}
          </div>
          {shareUrl ? (
            <div className="row">
              <input className="input" style={{ flex: 1 }} readOnly value={shareUrl} />
              <button type="button" className="btn btn-sm" onClick={() => void handleCopy()}>
                <span className="rd-icon-swap" aria-hidden="true">
                  <span className={`rd-icon-slot ${copied ? 'is-visible' : 'is-hidden'}`}>
                    <Check size={14} strokeWidth={2} />
                  </span>
                  <span className={`rd-icon-slot ${copied ? 'is-hidden' : 'is-visible'}`}>
                    <Copy size={14} strokeWidth={1.75} />
                  </span>
                </span>
                {copied ? 'Copiado' : 'Copiar'}
              </button>
            </div>
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Aún no hay un enlace público activo para este diagrama.
            </p>
          )}
        </div>

        <div className="stack" style={{ gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 500 }}>Permisos individuales (por correo)</span>
          <form className="row" onSubmit={(e) => void handleAddGrant(e)}>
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
              value={permission}
              onChange={(e) => setPermission(e.target.value as DiagramPermission)}
            >
              <option value="read">Lectura</option>
              <option value="write">Escritura</option>
            </select>
            <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
              Asignar
            </button>
          </form>

          {grants.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Sin concesiones individuales configuradas.
            </p>
          ) : (
            <div className="stack" style={{ gap: 6 }}>
              {grants.map((g) => (
                <div className="list-row" key={g.userId}>
                  <div className="member-identity">
                    <span className="member-name">{g.displayName || g.email || g.userId}</span>
                    {g.email && g.displayName && <span className="member-email">{g.email}</span>}
                  </div>
                  <div className="row">
                    <span className={`badge ${g.permission === 'write' ? 'badge-accent' : ''}`}>
                      {g.permission === 'write' ? 'Escritura' : 'Lectura'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label="Quitar permiso"
                      onClick={() => void handleRemoveGrant(g.userId)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
