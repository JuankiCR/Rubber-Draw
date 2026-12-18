import { useEffect, useState } from 'react';
import type { User } from '@rubber-draw/domain';
import { authApi } from './lib/api';
import { navigate, useRoute } from './lib/router';
import { getAppName, loadRuntimeConfig } from './lib/runtime-config';
import { AdminPage } from './pages/AdminPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { EditorPage } from './pages/EditorPage';
import { PendingApprovalPage } from './pages/PendingApprovalPage';
import { PublicSharePage } from './pages/PublicSharePage';

export function App() {
  const route = useRoute();
  const [user, setUser] = useState<User | null>(null);
  const [allowSelfSignup, setAllowSelfSignup] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    document.title = getAppName();
    void loadRuntimeConfig().then(({ appName }) => {
      if (route.name !== 'editor' && route.name !== 'public_share') {
        document.title = appName;
      }
    });
  }, [route.name]);

  useEffect(() => {
    if (route.name === 'public_share') {
      setLoading(false);
      return;
    }

    let cancelled = false;
    void authApi
      .me()
      .then((res) => {
        if (cancelled) return;
        setUser(res.user);
        setAllowSelfSignup(res.allowSelfSignup);
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [route.name === 'public_share']);

  if (route.name === 'public_share') {
    return <PublicSharePage token={route.token} />;
  }

  if (loading) {
    return (
      <div className="center-screen">
        <div className="spinner" aria-label="Cargando sesión" />
      </div>
    );
  }

  if (!user) {
    return <AuthPage allowSelfSignup={allowSelfSignup} onAuthenticated={setUser} />;
  }

  if (user.status !== 'active') {
    return <PendingApprovalPage user={user} onUserUpdated={setUser} />;
  }

  if (route.name === 'admin') {
    if (user.role !== 'admin') {
      navigate('/');
      return null;
    }
    return <AdminPage currentUser={user} />;
  }

  if (route.name === 'editor') {
    return <EditorPage diagramId={route.diagramId} />;
  }

  return (
    <DashboardPage
      user={user}
      onLogout={() => {
        setUser(null);
        navigate('/');
      }}
    />
  );
}
