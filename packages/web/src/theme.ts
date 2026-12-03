import type { Theme } from '@webgames/sdk/bridge';

const KEY = 'wg:theme';
const dark = () => matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<(t: Theme) => void>();

export function currentTheme(): Theme {
  const t = document.documentElement.dataset.theme;
  if (t === 'light' || t === 'dark') return t;
  return dark().matches ? 'dark' : 'light';
}

export function setThemePreference(t: Theme | 'system'): void {
  if (t === 'system') {
    delete document.documentElement.dataset.theme;
    localStorage.removeItem(KEY);
  } else {
    document.documentElement.dataset.theme = t;
    localStorage.setItem(KEY, t);
  }
  const cur = currentTheme();
  listeners.forEach((cb) => cb(cur));
}

/** Applique la préférence enregistrée (appelé au démarrage). */
export function applyStoredTheme(): void {
  const t = localStorage.getItem(KEY);
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
}

export function onThemeChange(cb: (t: Theme) => void): () => void {
  listeners.add(cb);
  const mq = dark();
  const onMq = () => {
    if (!document.documentElement.dataset.theme) cb(currentTheme());
  };
  mq.addEventListener('change', onMq);
  return () => {
    listeners.delete(cb);
    mq.removeEventListener('change', onMq);
  };
}
