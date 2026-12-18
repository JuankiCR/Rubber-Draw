import { useState } from 'react';
import { Clock, LogOut, RefreshCw } from 'lucide-react';
import type { User } from '@rubber-draw/domain';
import { authApi } from '../lib/api';
import { ThemeToggle } from '../components/ThemeToggle';

interface PendingApprovalPageProps {
  user: User;
  onUserUpdated: (user: User | null) => void;
}

export function PendingApprovalPage({ user, onUserUpdated }: PendingApprovalPageProps) {
  const [checking, setChecking] = useState(false);

  const handleCheck = async () => {
    setChecking(true);
    try {
      const res = await authApi.me();
      onUserUpdated(res.user);
    } finally {
      setChecking(false);
    }
  };

  const handleLogout = async () => {
    await authApi.logout();
    onUserUpdated(null);
  };

  return (
    <div className="center-screen">
      <div className="card auth-card stack" style={{ textAlign: 'center', alignItems: 'center', position: 'relative' }}>
        <div style={{ position: 'absolute', top: 14, right: 14 }}>
          <ThemeToggle />
        </div>
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: '50%',
            background: 'var(--warn-soft)',
            border: '1px solid var(--warn-border)',
            color: 'var(--warn)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Clock size={22} strokeWidth={1.75} />
        </div>
        <h1 style={{ margin: 0, fontSize: 20 }}>Cuenta pendiente de aprobación</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Hola <strong>{user.displayName}</strong> ({user.email}). Un administrador debe activar tu
          cuenta antes de que puedas acceder a los workspaces y diagramas.
        </p>
        <div className="row" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={checking}
            onClick={() => void handleCheck()}
          >
            <RefreshCw size={15} /> {checking ? 'Verificando...' : 'Verificar aprobación'}
          </button>
          <button type="button" className="btn" onClick={() => void handleLogout()}>
            <LogOut size={15} /> Cerrar sesión
          </button>
        </div>
      </div>
    </div>
  );
}
