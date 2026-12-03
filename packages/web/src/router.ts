import { useSyncExternalStore } from 'react';
import { normalizeCode } from './session';

export type Route = { name: 'catalog' } | { name: 'room'; code: string } | { name: 'admin' } | { name: 'notFound' };

export function parseRoute(pathname: string): Route {
  if (pathname === '/') return { name: 'catalog' };
  if (pathname === '/admin') return { name: 'admin' };
  const m = /^\/r\/([^/]+)$/.exec(pathname);
  if (m?.[1]) {
    try {
      return { name: 'room', code: normalizeCode(decodeURIComponent(m[1])) };
    } catch {
      return { name: 'notFound' }; // URI malformée
    }
  }
  return { name: 'notFound' };
}

const EVENT = 'wg:navigate';

export function navigate(path: string): void {
  history.pushState(null, '', path);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void): () => void {
  window.addEventListener('popstate', cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener('popstate', cb);
    window.removeEventListener(EVENT, cb);
  };
}

// Snapshot = pathname (string): stable between renders, parsed on use.
export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => location.pathname));
}
