import { useEffect, useState } from 'react';

export type Route =
  | { name: 'dashboard' }
  | { name: 'editor'; diagramId: string }
  | { name: 'public_share'; token: string }
  | { name: 'admin' };

export function parseRoute(pathname: string): Route {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/admin') {
    return { name: 'admin' };
  }
  const diagramMatch = clean.match(/^\/diagram\/([^/]+)$/);
  if (diagramMatch?.[1]) {
    return { name: 'editor', diagramId: decodeURIComponent(diagramMatch[1]) };
  }
  const shareMatch = clean.match(/^\/share\/([^/]+)$/);
  if (shareMatch?.[1]) {
    return { name: 'public_share', token: decodeURIComponent(shareMatch[1]) };
  }
  return { name: 'dashboard' };
}

export function navigate(to: string): void {
  if (window.location.pathname === to) return;
  window.history.pushState({}, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  return route;
}
