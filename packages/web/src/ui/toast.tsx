import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api';

export function Toast({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="wg-toast">
      {children}
    </div>
  );
}

/** Un seul toast à la fois, effacé après quelques secondes. */
export function useToast(): [React.ReactNode, (msg: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (msg === null) return;
    const t = setTimeout(() => setMsg(null), 4000);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg !== null && (
    <div className="toast-area">
      <Toast>{msg}</Toast>
    </div>
  );
  return [node, useCallback((m: string) => setMsg(m), [])];
}

/** Le serveur envoie des messages en français : on les affiche tels quels. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    return e.code === 'NETWORK' ? 'Impossible de joindre le serveur. Vérifie ta connexion.' : e.message;
  }
  return 'Erreur inattendue.';
}
