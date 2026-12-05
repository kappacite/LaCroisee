import { useEffect, useState } from 'react';
import type { PluginRecord } from '@webgames/server';
import { api, ApiError } from '../api';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { errorMessage, useToast } from '../ui/toast';

const KEY = 'wg:admin';
const MAX_BYTES = 10 * 1024 * 1024;
const fmtDate = (t: number) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const shortHash = (h: string) => `${h.slice(0, 4)}…${h.slice(-4)}`;

const cmpVersion = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true });
function sorted(list: PluginRecord[]) {
  return [...list].sort((a, b) => a.id.localeCompare(b.id) || cmpVersion(a.version, b.version));
}

function Login({ message, onToken }: { message: string | null; onToken: (t: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <Card className="admin-login">
      <h1>Administration</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value) onToken(value);
        }}
      >
        <div className="field">
          <label htmlFor="admin-token">Jeton admin</label>
          <input id="admin-token" type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        {message && <p role="alert">{message}</p>}
        <Button type="submit">Entrer</Button>
      </form>
    </Card>
  );
}

function Panel({ token, onLogout, onDenied }: { token: string; onLogout: () => void; onDenied: (e: unknown) => void }) {
  const [plugins, setPlugins] = useState<PluginRecord[] | null>(null);
  const [error, setError] = useState<{ message: string; errors?: string[] } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, say] = useToast();

  function fail(e: unknown) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 429)) onDenied(e);
    else setError({ message: errorMessage(e), errors: e instanceof ApiError ? e.errors : undefined });
  }
  const refresh = () => api.admin.list(token).then((l) => setPlugins(l), fail);
  useEffect(() => void refresh(), []);

  async function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > MAX_BYTES) return setError({ message: 'Fichier trop lourd (10 Mo maximum)' });
    setUploading(true);
    try {
      const r = await api.admin.upload(token, file);
      say(`${r.manifest.name} ${r.version} installé`);
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      setUploading(false);
    }
  }

  async function toggle(p: PluginRecord) {
    const status = p.status === 'active' ? 'disabled' : 'active';
    setBusy(true);
    try {
      await api.admin.setStatus(token, p.id, p.version, status);
      setPlugins((l) => l && l.map((x) => (x.id === p.id && x.version === p.version ? { ...x, status } : x)));
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 429)) onDenied(e);
      else say(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: PluginRecord) {
    const what = `${p.manifest.name} ${p.version}`;
    if (!window.confirm(`Supprimer définitivement ${what} ? Ses fichiers sont effacés et ses parties en cours sont fermées.`)) return;
    setBusy(true);
    try {
      const { closedRooms } = await api.admin.remove(token, p.id, p.version);
      setPlugins((l) => l && l.filter((x) => !(x.id === p.id && x.version === p.version)));
      say(`${what} supprimé${closedRooms ? ` · ${closedRooms} partie${closedRooms > 1 ? 's' : ''} en cours fermée${closedRooms > 1 ? 's' : ''}` : ''}`);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 429)) onDenied(e);
      else say(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="admin-head">
        <h1>Administration</h1>
        <Button type="button" variant="ghost" onClick={onLogout}>
          Se déconnecter
        </Button>
      </div>
      <label
        className="admin-drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!uploading) void upload(e.dataTransfer.files[0]);
        }}
      >
        <span>{uploading ? 'Installation…' : 'Dépose un plugin .zip ici, ou choisis un fichier'}</span>
        <input
          type="file"
          accept=".zip,application/zip"
          disabled={uploading}
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
      {error && (
        <Card className="admin-error" role="alert">
          <p>{error.message}</p>
          {error.errors && error.errors.length > 0 && (
            <ul className="admin-errors">
              {error.errors.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
        </Card>
      )}
      <h2>Jeux installés</h2>
      {plugins === null ? (
        error ? null : <p className="muted">Chargement…</p>
      ) : plugins.length === 0 ? (
        <p className="muted">Aucun plugin installé.</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Jeu</th>
                <th>Version</th>
                <th>Installé le</th>
                <th>SHA-256</th>
                <th>Statut</th>
                <th>
                  <span className="visually-hidden">Supprimer</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted(plugins).map((p) => (
                <tr key={`${p.id}/${p.version}`}>
                  <td>{p.manifest.name}</td>
                  <td>{p.version}</td>
                  <td>{fmtDate(p.installedAt)}</td>
                  <td>
                    <code>{shortHash(p.sha256)}</code>
                  </td>
                  <td>
                    <label className="admin-toggle">
                      <input type="checkbox" checked={p.status === 'active'} disabled={busy} onChange={() => void toggle(p)} />
                      {p.status === 'active' ? 'Actif' : 'Désactivé'}
                    </label>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="admin-remove"
                      disabled={busy}
                      aria-label={`Supprimer ${p.manifest.name} ${p.version}`}
                      title="Supprimer ce jeu"
                      onClick={() => void remove(p)}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {toast}
    </>
  );
}

export function AdminPage() {
  const [token, setToken] = useState(() => sessionStorage.getItem(KEY));
  const [message, setMessage] = useState<string | null>(null);
  const set = (t: string | null) => {
    if (t) sessionStorage.setItem(KEY, t);
    else sessionStorage.removeItem(KEY);
    setToken(t);
  };
  function denied(e: unknown) {
    if (e instanceof ApiError && e.status === 401) {
      set(null);
      setMessage('Jeton refusé');
    } else if (e instanceof ApiError && e.status === 429) {
      set(null);
      setMessage('Trop de tentatives, réessaie dans une minute');
    } else {
      setMessage(errorMessage(e));
    }
  }
  if (!token) return <Login message={message} onToken={(t) => (setMessage(null), set(t))} />;
  return <Panel key={token} token={token} onLogout={() => (setMessage(null), set(null))} onDenied={denied} />;
}
