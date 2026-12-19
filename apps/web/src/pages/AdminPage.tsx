import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Shield, UserPlus } from 'lucide-react';
import type { User, UserRole, UserStatus } from '@rubber-draw/domain';
import { adminApi, ApiError } from '../lib/api';
import { navigate } from '../lib/router';
import { ThemeToggle } from '../components/ThemeToggle';
import { PasswordInput } from '../components/PasswordInput';

interface AdminPageProps {
  currentUser: User;
}

function statusBadge(status: UserStatus): string {
  if (status === 'active') return 'badge-success';
  if (status === 'pending') return 'badge-warn';
  return 'badge-danger';
}

export function AdminPage({ currentUser }: AdminPageProps) {
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('member');
  const [creating, setCreating] = useState(false);

  const load = async () => {
    try {
      const res = await adminApi.listUsers();
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudieron cargar los usuarios');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      await adminApi.createUser({
        displayName: displayName.trim(),
        email: email.trim(),
        password,
        role,
        status: 'active',
      });
      setDisplayName('');
      setEmail('');
      setPassword('');
      setRole('member');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo crear la cuenta');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateStatus = async (userId: string, status: UserStatus) => {
    setError(null);
    try {
      await adminApi.updateUser(userId, { status });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo actualizar el estado');
    }
  };

  const handleUpdateRole = async (userId: string, nextRole: UserRole) => {
    setError(null);
    try {
      await adminApi.updateUser(userId, { role: nextRole });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo actualizar el rol');
    }
  };

  return (
    <div style={{ maxWidth: 1020, margin: '0 auto', padding: '28px 20px' }} className="stack">
      <div className="row-between">
        <div className="row">
          <button type="button" className="btn btn-sm" onClick={() => navigate('/')}>
            <ArrowLeft size={15} strokeWidth={1.75} /> Volver
          </button>
          <h1 style={{ margin: 0, fontSize: 22 }} className="row">
            <Shield size={20} strokeWidth={1.75} /> Administración de usuarios
          </h1>
        </div>
        <ThemeToggle />
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <form className="card stack" onSubmit={(e) => void handleCreateUser(e)}>
        <strong className="row" style={{ fontSize: 15 }}>
          <UserPlus size={16} /> Crear cuenta activa
        </strong>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ flex: '1 1 180px' }}
            placeholder="Nombre"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />
          <input
            type="email"
            className="input"
            style={{ flex: '1 1 210px' }}
            placeholder="correo@organizacion.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <PasswordInput
            wrapperStyle={{ flex: '1 1 160px' }}
            name="new-user-password"
            autoComplete="new-password"
            aria-label="Contraseña"
            placeholder="Contraseña (min 8)"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <select
            className="select"
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
          >
            <option value="member">Miembro</option>
            <option value="admin">Admin</option>
          </select>
          <button type="submit" className="btn btn-primary btn-sm" disabled={creating}>
            {creating ? 'Creando...' : 'Crear usuario'}
          </button>
        </div>
      </form>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Correo</th>
              <th>Rol</th>
              <th>Estado</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.displayName}</td>
                <td className="muted">{u.email}</td>
                <td>
                  <select
                    className="select"
                    style={{ height: 30, fontSize: 13 }}
                    value={u.role}
                    disabled={u.id === currentUser.id}
                    onChange={(e) => void handleUpdateRole(u.id, e.target.value as UserRole)}
                  >
                    <option value="member">member</option>
                    <option value="admin">admin</option>
                  </select>
                </td>
                <td>
                  <span className={`badge ${statusBadge(u.status)}`}>{u.status}</span>
                </td>
                <td>
                  <div className="row">
                    {u.status === 'pending' && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void handleUpdateStatus(u.id, 'active')}
                      >
                        Aprobar
                      </button>
                    )}
                    {u.status === 'active' && u.id !== currentUser.id && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void handleUpdateStatus(u.id, 'disabled')}
                      >
                        Desactivar
                      </button>
                    )}
                    {u.status === 'disabled' && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void handleUpdateStatus(u.id, 'active')}
                      >
                        Reactivar
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
