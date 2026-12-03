// Plain-DOM UI. Not part of the typechecked set (needs DOM lib).
import '@webgames/sdk/theme.css';
import { connect } from '@webgames/sdk/client';

type Cell = string | null;
interface View { cells: Cell[] }

const client = connect<View>();
const app = document.getElementById('app')!;
app.style.cssText = 'display:grid;gap:12px;justify-items:center;padding:16px';
const status = document.createElement('p');
status.setAttribute('role', 'status');
status.style.fontWeight = '700';
const board = document.createElement('div');
board.className = 'wg-card';
board.style.cssText = 'display:grid;grid-template-columns:repeat(3,72px);gap:8px;padding:12px';
app.append(status, board);

client.onView((v, me) => {
  const myTurn = v.active.includes(me);
  const over = v.result !== undefined;
  board.replaceChildren(
    ...v.view.cells.map((c, i) => {
      const b = document.createElement('button');
      b.className = 'wg-btn wg-btn--ghost';
      b.style.cssText = 'height:72px;font-size:28px';
      b.textContent = c === null ? '' : c === me ? 'X' : 'O';
      b.setAttribute('aria-label', `Case ${i + 1}, ${c === null ? 'vide' : c === me ? 'à toi' : 'adversaire'}`);
      b.disabled = over || !myTurn || c !== null;
      b.onclick = () => client.act('place', { cell: i });
      return b;
    }),
  );
  status.textContent = over
    ? v.result!.winners.includes(me) ? 'Tu as gagné' : v.result!.winners.length ? 'Tu as perdu' : 'Match nul'
    : myTurn ? 'À toi de jouer' : "Au tour de l'adversaire";
});

client.onError((e) => {
  const t = document.createElement('div');
  t.className = 'wg-toast';
  t.setAttribute('role', 'alert');
  t.textContent = e.message;
  app.append(t);
  setTimeout(() => t.remove(), 3000);
});
