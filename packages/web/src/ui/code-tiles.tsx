/** Code de salon en tuiles de jeu (4 + 4). Décoratif : le vrai texte est ailleurs (input, bouton…). */
export function CodeTiles({ code, big }: { code: string; big?: boolean }) {
  const chars = [...code.slice(0, 8).padEnd(8, '·')];
  const tile = (c: string, i: number) => (
    <span key={i} className={`code-tile${c === '·' ? ' code-tile--empty' : ''}`}>
      {c === '·' ? '' : c}
    </span>
  );
  return (
    <span className={`code-tiles${big ? ' code-tiles--big' : ''}`} aria-hidden="true">
      <span className="code-tiles__group">{chars.slice(0, 4).map(tile)}</span>
      <span className="code-tiles__group">{chars.slice(4).map((c, i) => tile(c, i + 4))}</span>
    </span>
  );
}
