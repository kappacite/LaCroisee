// Placeholder UI (Task 8 rewrites it): shows the phase as text.
import '@webgames/sdk/theme.css';
import { connect, type GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.js';

export function mount(root: HTMLElement, client: GameClient<View>): void {
  const p = document.createElement('p');
  root.replaceChildren(p);
  client.onView((pv) => { p.textContent = `Cordée : ${pv.view.phase}`; });
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) mount(app, connect<View>());
