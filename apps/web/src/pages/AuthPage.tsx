import { useState, type FormEvent } from 'react';
import { PencilRuler } from 'lucide-react';
import type { User } from '@rubber-draw/domain';
import { ApiError, authApi } from '../lib/api';
import { ThemeToggle } from '../components/ThemeToggle';
import { PasswordInput } from '../components/PasswordInput';

interface AuthPageProps {
  allowSelfSignup: boolean;
  onAuthenticated: (user: User) => void;
}

export function AuthPage({ allowSelfSignup, onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await authApi.login(email.trim(), password);
        onAuthenticated(res.user);
      } else {
        const res = await authApi.register(displayName.trim(), email.trim(), password);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Ocurrió un error al autenticar');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="center-screen">
      <div className="card auth-card">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <span className="brand-mark">
            <span className="brand-dot">
              <PencilRuler size={15} strokeWidth={1.75} />
            </span>
            Rubber-Draw
          </span>
          <ThemeToggle />
        </div>

        <p className="muted" style={{ margin: '0 0 18px', fontSize: 14 }}>
          Diagramas colaborativos self-hosted con estilo Excalidraw.
        </p>

        {allowSelfSignup && (
          <div className="tabs">
            <button
              type="button"
              className={`tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              className={`tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
            >
              Solicitar acceso
            </button>
          </div>
        )}

        <form className="stack" onSubmit={(e) => void handleSubmit(e)}>
          {error && <div className="alert alert-error">{error}</div>}

          {mode === 'register' && (
            <>
              <div className="alert alert-info">
                Las cuentas registradas manualmente quedan pendientes de aprobación por un administrador.
              </div>
              <div className="field">
                <label htmlFor="auth-name">Nombre</label>
                <input
                  id="auth-name"
                  name="name"
                  autoComplete="name"
                  className="input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Tu nombre"
                  required
                />
              </div>
            </>
          )}

          <div className="field">
            <label htmlFor="auth-email">Correo electrónico</label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nombre@organizacion.com"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="auth-password">Contraseña</label>
            <PasswordInput
              id="auth-password"
              name="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'Mínimo 8 caracteres' : '••••••••'}
              minLength={mode === 'register' ? 8 : 1}
              required
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={submitting} style={{ marginTop: 4 }}>
            {submitting
              ? 'Procesando...'
              : mode === 'login'
                ? 'Entrar'
                : 'Crear solicitud de cuenta'}
          </button>
        </form>
      </div>
    </div>
  );
}
