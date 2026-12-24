import { useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  FolderKanban,
  LogOut,
  PencilRuler,
  Plus,
  Share2,
  Shield,
  Trash2,
  User as UserIcon,
  Users,
} from 'lucide-react';
import type { DiagramMetadata, Project, User, Workspace } from '@rubber-draw/domain';
import { ApiError, authApi, blobApi, diagramApi, projectApi, workspaceApi } from '../lib/api';
import { navigate } from '../lib/router';
import { ShareModal } from '../components/ShareModal';
import { ThemeToggle } from '../components/ThemeToggle';
import { WorkspaceMembersModal } from '../components/WorkspaceMembersModal';

interface DashboardPageProps {
  user: User;
  onLogout: () => void;
}

function visibilityLabel(v: DiagramMetadata['visibility']): string {
  switch (v) {
    case 'private':
      return 'Privado';
    case 'workspace':
      return 'Workspace';
    case 'public_link':
      return 'Enlace público';
  }
}

export function DashboardPage({ user, onLogout }: DashboardPageProps) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [selectedWsId, setSelectedWsId] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjId, setSelectedProjId] = useState<string | null>(null);
  const [diagrams, setDiagrams] = useState<DiagramMetadata[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [shareTarget, setShareTarget] = useState<DiagramMetadata | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});

  const [creatingWs, setCreatingWs] = useState(false);
  const [wsName, setWsName] = useState('');
  const [wsKind, setWsKind] = useState<'organization' | 'personal'>('organization');

  const [creatingProj, setCreatingProj] = useState(false);
  const [projName, setProjName] = useState('');

  const [creatingDiag, setCreatingDiag] = useState(false);
  const [diagTitle, setDiagTitle] = useState('');
  const [diagVisibility, setDiagVisibility] = useState<'workspace' | 'private'>('workspace');

  const selectedWs = workspaces.find((w) => w.id === selectedWsId) ?? null;
  const isBofficeUser = Boolean(user.externalRef?.startsWith('boffice:'));
  const isManagedWorkspace = Boolean(selectedWs?.externalRef?.startsWith('boffice:'));

  const loadWorkspaces = async () => {
    try {
      const res = await workspaceApi.list();
      setWorkspaces(res.workspaces);
      const targetWs = new URLSearchParams(window.location.search).get('workspace');
      if (targetWs && res.workspaces.some((w) => w.id === targetWs)) {
        setSelectedWsId(targetWs);
      } else if (res.workspaces.length > 0 && !res.workspaces.some((w) => w.id === selectedWsId)) {
        setSelectedWsId(res.workspaces[0]!.id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error cargando workspaces');
    }
  };

  useEffect(() => {
    void loadWorkspaces();
  }, []);

  useEffect(() => {
    if (!selectedWsId) {
      setProjects([]);
      setSelectedProjId(null);
      return;
    }
    void projectApi
      .list(selectedWsId)
      .then((res) => {
        setProjects(res.projects);
        setSelectedProjId((curr) =>
          res.projects.some((p) => p.id === curr) ? curr : res.projects[0]?.id ?? null,
        );
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Error cargando proyectos');
      });
  }, [selectedWsId]);

  useEffect(() => {
    if (!selectedProjId) {
      setDiagrams([]);
      return;
    }
    void diagramApi
      .list(selectedProjId)
      .then((res) => setDiagrams(res.diagrams))
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Error cargando diagramas');
      });
  }, [selectedProjId]);

  const handleCreateWorkspace = async (e: FormEvent) => {
    e.preventDefault();
    if (!wsName.trim()) return;
    setError(null);
    try {
      const res = await workspaceApi.create(wsName.trim(), wsKind);
      setWorkspaces((prev) => [...prev, res.workspace]);
      setSelectedWsId(res.workspace.id);
      setWsName('');
      setCreatingWs(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo crear el workspace');
    }
  };

  const handleCreateProject = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedWsId || !projName.trim()) return;
    setError(null);
    try {
      const res = await projectApi.create(selectedWsId, projName.trim());
      setProjects((prev) => [...prev, res.project]);
      setSelectedProjId(res.project.id);
      setProjName('');
      setCreatingProj(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo crear el proyecto');
    }
  };

  const handleCreateDiagram = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedProjId || !diagTitle.trim()) return;
    setError(null);
    try {
      const res = await diagramApi.create(selectedProjId, diagTitle.trim(), diagVisibility);
      setDiagrams((prev) => [res.diagram, ...prev]);
      setDiagTitle('');
      setCreatingDiag(false);
      navigate(`/diagram/${encodeURIComponent(res.diagram.id)}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo crear el diagrama');
    }
  };

  const handleDeleteDiagram = async (diagram: DiagramMetadata) => {
    if (!window.confirm(`¿Eliminar el diagrama “${diagram.title}”?`)) return;
    setError(null);
    try {
      await diagramApi.delete(diagram.id);
      setDiagrams((prev) => prev.filter((d) => d.id !== diagram.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo eliminar el diagrama');
    }
  };

  const handleLogout = async () => {
    setError(null);
    try {
      await authApi.logout();
      onLogout();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo cerrar sesión');
    }
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="row-between">
          <span className="brand-mark">
            <span className="brand-dot">
              <PencilRuler size={15} strokeWidth={1.75} />
            </span>
            Rubber-Draw
          </span>
          <ThemeToggle />
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <div className="row-between">
            <span className="sidebar-section-title">Workspaces</span>
            {!isBofficeUser && (
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Nuevo workspace"
                onClick={() => setCreatingWs((v) => !v)}
              >
                <Plus size={15} />
              </button>
            )}
          </div>

          {!isBofficeUser && creatingWs && (
            <form className="card stack rd-reveal" style={{ padding: 12, gap: 8 }} onSubmit={(e) => void handleCreateWorkspace(e)}>
              <input
                className="input"
                placeholder="Nombre del espacio"
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                required
              />
              <select
                className="select"
                value={wsKind}
                onChange={(e) => setWsKind(e.target.value as 'organization' | 'personal')}
              >
                <option value="organization">Organización</option>
                <option value="personal">Personal</option>
              </select>
              <div className="row">
                <button type="submit" className="btn btn-primary btn-sm" style={{ flex: 1 }}>
                  Crear
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setCreatingWs(false)}>
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {workspaces.map((ws) => (
            <button
              key={ws.id}
              type="button"
              className={`nav-item ${ws.id === selectedWsId ? 'active' : ''}`}
              onClick={() => setSelectedWsId(ws.id)}
            >
              <span className="row" style={{ minWidth: 0 }}>
                {ws.kind === 'organization' ? <Building2 size={15} /> : <UserIcon size={15} />}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {ws.name}
                </span>
              </span>
            </button>
          ))}
        </div>

        <div className="sidebar-footer">
          {user.role === 'admin' && (
            <button type="button" className="nav-item" onClick={() => navigate('/admin')}>
              <span className="row">
                <Shield size={15} /> Panel Admin
              </span>
            </button>
          )}
          <div style={{ padding: '0 8px' }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{user.displayName}</div>
            {isBofficeUser ? (
              <span className="badge badge-accent" style={{ marginTop: 4 }}>
                BOFFICE
              </span>
            ) : (
              <div className="muted" style={{ fontSize: 12 }}>
                {user.email}
              </div>
            )}
          </div>
          <button type="button" className="btn btn-sm" onClick={() => void handleLogout()}>
            <LogOut size={14} /> Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="main-pane">
        {error && <div className="alert alert-error">{error}</div>}

        {!selectedWs ? (
          <div className="empty-state">
            <p>
              {isBofficeUser
                ? 'Aún no tienes workspaces de proyectos habilitados desde BOFFICE.'
                : 'Crea tu primer workspace para comenzar a organizar proyectos y diagramas.'}
            </p>
          </div>
        ) : (
          <>
            <div className="row-between" style={{ flexWrap: 'wrap' }}>
              <div>
                <h1 style={{ margin: 0, fontSize: 22 }}>{selectedWs.name}</h1>
                <span className="muted" style={{ fontSize: 13 }}>
                  {selectedWs.kind === 'organization' ? 'Workspace de organización' : 'Workspace personal'}
                </span>
              </div>
              <div className="row">
                <button type="button" className="btn btn-sm" onClick={() => setMembersOpen(true)}>
                  <Users size={15} /> Miembros
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setCreatingProj((v) => !v)}>
                  <Plus size={15} /> Nuevo proyecto
                </button>
              </div>
            </div>

            {creatingProj && (
              <form className="card row rd-reveal" style={{ padding: 14 }} onSubmit={(e) => void handleCreateProject(e)}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Nombre del proyecto"
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  required
                />
                <button type="submit" className="btn btn-primary btn-sm">
                  Crear proyecto
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setCreatingProj(false)}>
                  Cancelar
                </button>
              </form>
            )}

            <div className="project-pills">
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`project-pill ${p.id === selectedProjId ? 'active' : ''}`}
                  onClick={() => setSelectedProjId(p.id)}
                >
                  <FolderKanban size={14} />
                  {p.name}
                </button>
              ))}
            </div>

            {!selectedProjId ? (
              <div className="empty-state">
                <p>Crea un proyecto en <strong>{selectedWs.name}</strong> para guardar diagramas.</p>
              </div>
            ) : (
              <>
                <div className="row-between">
                  <h2 style={{ margin: 0, fontSize: 16 }}>Diagramas</h2>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setCreatingDiag((v) => !v)}
                  >
                    <Plus size={15} /> Nuevo diagrama
                  </button>
                </div>

                {creatingDiag && (
                  <form className="card row rd-reveal" style={{ padding: 14, flexWrap: 'wrap' }} onSubmit={(e) => void handleCreateDiagram(e)}>
                    <input
                      className="input"
                      style={{ flex: 1, minWidth: 200 }}
                      placeholder="Título del diagrama"
                      value={diagTitle}
                      onChange={(e) => setDiagTitle(e.target.value)}
                      required
                    />
                    <select
                      className="select"
                      value={diagVisibility}
                      onChange={(e) => setDiagVisibility(e.target.value as 'workspace' | 'private')}
                    >
                      <option value="workspace">Visible en workspace</option>
                      <option value="private">Privado</option>
                    </select>
                    <button type="submit" className="btn btn-primary btn-sm">
                      Crear y abrir
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setCreatingDiag(false)}>
                      Cancelar
                    </button>
                  </form>
                )}

                {diagrams.length === 0 ? (
                  <div className="empty-state">
                    <p>Este proyecto todavía no tiene diagramas. Crea el primero arriba.</p>
                  </div>
                ) : (
                  <div className="diagrams-grid">
                    {diagrams.map((d) => (
                      <div className="diagram-card" key={d.id}>
                        {d.thumbnailBlobId && !failedThumbs[d.id] ? (
                          <div
                            className="diagram-preview"
                            onClick={() => navigate(`/diagram/${encodeURIComponent(d.id)}`)}
                          >
                            <img
                              className="diagram-thumb"
                              src={`${blobApi.assetUrl(d.thumbnailBlobId)}?v=${encodeURIComponent(d.updatedAt)}`}
                              alt={`Miniatura de ${d.title}`}
                              loading="lazy"
                              onError={() =>
                                setFailedThumbs((prev) => ({ ...prev, [d.id]: true }))
                              }
                            />
                          </div>
                        ) : (
                          <div
                            className="diagram-preview-placeholder"
                            onClick={() => navigate(`/diagram/${encodeURIComponent(d.id)}`)}
                          >
                            <PencilRuler size={22} strokeWidth={1.5} />
                          </div>
                        )}
                        <div className="diagram-card-body">
                          <div className="stack" style={{ gap: 6 }}>
                            <div className="row-between">
                              <strong
                                style={{
                                  fontSize: 15,
                                  cursor: 'pointer',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                onClick={() => navigate(`/diagram/${encodeURIComponent(d.id)}`)}
                              >
                                {d.title}
                              </strong>
                              <span className={`badge ${d.visibility === 'private' ? 'badge-warn' : ''}`}>
                                {visibilityLabel(d.visibility)}
                              </span>
                            </div>
                            <span className="muted tabular-nums" style={{ fontSize: 12 }}>
                              rev {d.revision} · {new Date(d.updatedAt).toLocaleString()}
                            </span>
                          </div>
                          <div className="row-between" style={{ marginTop: 'auto' }}>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => navigate(`/diagram/${encodeURIComponent(d.id)}`)}
                            >
                              Abrir
                            </button>
                            <div className="row">
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setShareTarget(d)}
                              >
                                <Share2 size={14} strokeWidth={1.75} /> Compartir
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                aria-label="Eliminar diagrama"
                                onClick={() => void handleDeleteDiagram(d)}
                              >
                                <Trash2 size={14} strokeWidth={1.75} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </main>

      {shareTarget && (
        <ShareModal
          diagram={shareTarget}
          onClose={() => setShareTarget(null)}
          onUpdated={(updated) => {
            setDiagrams((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
            setShareTarget(updated);
          }}
        />
      )}

      {membersOpen && selectedWs && (
        <WorkspaceMembersModal
          workspace={selectedWs}
          readOnly={isManagedWorkspace}
          onClose={() => setMembersOpen(false)}
        />
      )}
    </div>
  );
}
