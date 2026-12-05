// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
import { mount } from './main.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const NAMES: Record<string, string> = { a: 'Malo', b: '<img src=x>', c: 'Inès' };
const card = (id: number, p: View['hand'][number]['p'], house = 0) => ({ id, p, house, owner: 'a', masked: false, favor: 0 });

function view(over: Partial<View> = {}, pv: Partial<PV> = {}): PV {
  return {
    view: {
      seats: ['a', 'b', 'c'], me: 'a', houses: { a: [0], b: [1], c: [2] }, hand: [card(1, 'duelliste'), card(2, 'garde')], deckCounts: {},
      cortege: [], placed: [], scores: { a: 1, b: 1, c: 1 }, out: [], handCounts: { a: 2, b: 2, c: 2 }, round: 1, phase: 'placement', first: 'a', placer: 'a',
      current: null, waiting: { who: 'a', k: 'placer' }, options: [], whereOptions: [{ k: 'centre' }], winners: null, log: [],
      ...over,
    },
    me: 'a', active: ['a'], seq: 1,
    ...pv,
  } as PV;
}

function setup() {
  let cb: ((v: PV, me: string) => void) | undefined;
  let err: ((e: { message: string }) => void) | undefined;
  const client = {
    me: 'a',
    players: Object.entries(NAMES).map(([id, name]) => ({ id, name })),
    nameOf: (id: string) => NAMES[id] ?? id,
    onView: (f: (v: PV, me: string) => void) => ((cb = f), () => true),
    onError: (f: (e: { message: string }) => void) => ((err = f), () => true),
    act: vi.fn(),
  } as unknown as GameClient<View> & { act: ReturnType<typeof vi.fn> };
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  mount(root, client);
  return { root, client, show: (v: PV) => cb!(v, 'a'), fail: (m: string) => err!({ message: m }) };
}

const click = (e: Element) => e.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const button = (root: HTMLElement, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
const pile = (house: number, o: Partial<View['cortege'][number]> = {}): View['cortege'][number] =>
  ({ house, owner: 'b', masked: true, p: null, favor: 0, height: 1, resolved: false, ...o });

describe('ui masques', () => {
  it('à mon tour : choisir une carte puis « Poser ici » envoie poser {card, where:{k:"droite"}}', () => {
    const { root, client, show } = setup();
    show(view({ cortege: [pile(1)], whereOptions: [{ k: 'gauche' }, { k: 'droite' }] }));
    expect(button(root, 'Poser ici')).toBeUndefined(); // rien tant qu'aucune carte n'est choisie
    click(root.querySelector('[data-card="2"]')!);
    expect(root.querySelectorAll('[data-where]').length).toBe(2);
    click(root.querySelector('[data-where="droite"]')!);
    expect(client.act).toHaveBeenCalledWith('poser', { card: 2, where: { k: 'droite' } });
  });

  it('mes piles sont proposées dès la manche 2 seulement, et seulement pour la maison de la carte', () => {
    const { root, show } = setup();
    show(view({ cortege: [pile(1), pile(0, { owner: 'a', p: 'garde' })], whereOptions: [{ k: 'gauche' }, { k: 'droite' }] }));
    click(root.querySelector('[data-card="1"]')!);
    expect(root.querySelector('[data-where="pile-1"]')).toBeNull();
    show(view({ round: 2, cortege: [pile(1), pile(0, { owner: 'a', p: 'garde' }), pile(2)], whereOptions: [{ k: 'gauche' }, { k: 'droite' }, { k: 'pile', i: 1 }, { k: 'pile', i: 2 }] }));
    expect(root.querySelector('[data-where="pile-1"]')).not.toBeNull();
    expect(root.querySelector('[data-where="pile-2"]')).toBeNull(); // maison Rubis ≠ maison de ma carte
  });

  it('un invité masqué d un autre s affiche en dos, sans nom', () => {
    const { root, show } = setup();
    show(view({ cortege: [pile(1), pile(0, { owner: 'a', p: 'garde' }), pile(2, { masked: false, p: 'poison', owner: 'c' })] }));
    const piles = root.querySelectorAll('.mq-pile');
    expect(piles[0]!.querySelector('.mq-dos')).not.toBeNull();
    expect(piles[0]!.textContent).not.toMatch(/Duelliste|Garde|Poison|Comtesse/);
    expect(piles[0]!.getAttribute('aria-label')).toBe('Invité masqué, maison Saphir');
    expect(piles[1]!.getAttribute('aria-label')).toContain('Garde'); // le mien : je le connais
    expect(piles[2]!.querySelector('.mq-face')!.textContent).toContain('Poison');
  });

  it('pseudos par textContent ; maisons avec emblème et aria-label', () => {
    const { root, show } = setup();
    show(view({ log: ['@{b} pose un invité.'] }));
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('<img src=x> pose un invité.');
    const m = root.querySelector('[aria-label="Maison Saphir"]')!;
    expect(m.querySelector('svg')).not.toBeNull();
    expect(root.querySelector('[role="log"]')!.getAttribute('aria-live')).toBe('polite');
  });

  it('à 2 joueurs, une maison déjà posée n est plus jouable', () => {
    const { root, show } = setup();
    const hand = [card(1, 'duelliste', 0), card(2, 'garde', 2)];
    const v = { seats: ['a', 'b'], houses: { a: [0, 2], b: [1, 3] }, scores: { a: 1, b: 1 }, handCounts: { a: 2, b: 2 }, hand, whereOptions: [{ k: 'gauche' }, { k: 'droite' }] } as Partial<View>;
    show(view({ ...v, cortege: [pile(1)] }));
    click(root.querySelector('[data-card="1"]')!);
    click(root.querySelector('[data-where="gauche"]')!);
    show(view({ ...v, placed: [0], hand: [hand[1]!, card(1, 'duelliste', 0)], cortege: [pile(0, { owner: 'a', p: 'duelliste' }), pile(1)] }));
    expect((root.querySelector('[data-card="2"]') as HTMLButtonElement).disabled).toBe(false);
    expect((root.querySelector('[data-card="1"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('résolution : lecture seule, halo sur la pile courante et ligne d attente', () => {
    const { root, show } = setup();
    show(view({ phase: 'resolution', placer: null, current: 1, waiting: { who: 'b', k: 'masque' }, whereOptions: [], cortege: [pile(1), pile(2), pile(0)] }, { active: ['b'] }));
    expect(root.querySelectorAll('.mq-pile--halo').length).toBe(1);
    expect(root.querySelectorAll('.mq-pile')[1]!.classList.contains('mq-pile--halo')).toBe(true);
    expect(root.querySelector('[data-where]')).toBeNull();
    expect(root.querySelector('.mq-attente')!.textContent).toContain('<img src=x>');
    expect((root.querySelector('[data-card="1"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('une erreur s affiche dans un toast role=alert', () => {
    const { root, show, fail } = setup();
    show(view());
    fail('Tu ne peux pas poser ici.');
    expect(root.querySelector('.wg-toast[role="alert"]')!.textContent).toBe('Tu ne peux pas poser ici.');
  });

  const res = (over: Partial<View> = {}) => view({ phase: 'resolution', placer: null, whereOptions: [], ...over });

  it('mon invité masqué en cours : Démasquer envoie masque {garder:false}, Laisser masqué {garder:true}', () => {
    const { root, client, show } = setup();
    show(res({ current: 0, waiting: { who: 'a', k: 'masque' }, cortege: [pile(0, { owner: 'a', p: 'complot', favor: 2 })] }));
    expect(root.querySelector('.mq-decision')!.textContent).toContain('Ton Complot, masqué');
    expect(root.querySelector('.mq-decision')!.textContent).toContain('gain annoncé : 4');
    expect(root.querySelector('.mq-main')).toBeNull(); // la main ne recouvre pas le panneau
    click(button(root, 'Démasquer')!);
    expect(client.act).toHaveBeenCalledWith('masque', { garder: false });
    click(button(root, 'Laisser masqué')!);
    expect(client.act).toHaveBeenCalledWith('masque', { garder: true });
  });

  it('choix de cible : seules les options sont cliquables ; clic envoie cible {choice}', () => {
    const { root, client, show } = setup();
    show(res({ current: 1, waiting: { who: 'a', k: 'cible' }, options: [{ target: 0 }, { target: 2 }],
      cortege: [pile(1), pile(0, { owner: 'a', p: 'duelliste', masked: false }), pile(2)] }));
    expect(root.querySelectorAll('button.mq-pile').length).toBe(2);
    click(root.querySelector('[data-focus="pile-2"]')!);
    expect(client.act).toHaveBeenCalledWith('cible', { choice: { target: 2 } });
  });

  it('Décret : choisir la carte puis l emplacement', () => {
    const { root, client, show } = setup();
    show(res({ current: 0, waiting: { who: 'a', k: 'cible' }, cortege: [pile(0, { owner: 'a', p: 'decret', masked: false }), pile(1), pile(2)],
      options: [{ target: 1, to: 0 }, { target: 1, to: 1 }, { target: 1, to: 2 }, { target: 2, to: 0 }, { target: 2, to: 1 }, { target: 2, to: 2 }] }));
    click(root.querySelector('[data-focus="pile-2"]')!);
    expect(client.act).not.toHaveBeenCalled();
    click(root.querySelector('[data-focus="to-1"]')!);
    expect(client.act).toHaveBeenCalledWith('cible', { choice: { target: 2, to: 1 } });
  });

  it('Comédien : copie d abord, puis la cible', () => {
    const { root, client, show } = setup();
    show(res({ current: 1, waiting: { who: 'a', k: 'cible' }, cortege: [pile(1), pile(0, { owner: 'a', p: 'comedien', masked: false }), pile(2)],
      options: [{ copy: 0, target: 2 }, { copy: 2, target: 0 }] }));
    click(root.querySelector('[data-focus="pile-0"]')!);
    expect(client.act).toHaveBeenCalledWith('cible', { choice: { copy: 0, target: 2 } });
  });

  it('les autres voient « X décide… »', () => {
    const { root, show } = setup();
    show(res({ current: 0, waiting: { who: 'b', k: 'cible' }, cortege: [pile(1)] }, { active: ['b'] }));
    expect(root.querySelector('.mq-aide')!.textContent).toBe('<img src=x> décide…');
  });

  it('fin : classement avec les pseudos', () => {
    const { root, show } = setup();
    show(view({ phase: 'fin', waiting: null, whereOptions: [], scores: { a: 3, b: 7, c: 3 }, winners: ['b'] }));
    const lignes = [...root.querySelectorAll('.mq-fin li')].map((l) => l.textContent);
    expect(lignes[0]).toContain('<img src=x>');
    expect(lignes[0]).toContain('7');
    expect(root.querySelector('.mq-fin')!.textContent).toContain('égalité');
    expect(root.querySelector('img')).toBeNull();
  });

  it('gazette en aria-live', () => {
    const { root, show } = setup();
    show(view());
    expect(root.querySelector('.mq-gazette [aria-live="polite"]')).not.toBeNull();
  });
  it('Décret : cible unique (jamais demandée), les repères ne comptent pas la carte déplacée', () => {
    const { root, client, show } = setup();
    show(res({ current: 0, waiting: { who: 'a', k: 'cible' }, cortege: [pile(0, { owner: 'a', p: 'decret', masked: false }), pile(1), pile(2)],
      options: [{ target: 1, to: 0 }, { target: 1, to: 1 }, { target: 1, to: 2 }] }));
    const ordre = [...root.querySelectorAll('.mq-rang > *')].map((e) => (e as HTMLElement).dataset.focus ?? 'pile');
    expect(ordre).toEqual(['to-0', 'pile', 'pile', 'to-1', 'pile', 'to-2']);
    click(root.querySelector('[data-focus="to-1"]')!);
    expect(client.act).toHaveBeenCalledWith('cible', { choice: { target: 1, to: 1 } });
  });

  it('panneau masque : Traquenard annonce 1, Comtesse « Ta », focus sur le bouton', () => {
    const { root, show } = setup();
    show(res({ current: 0, waiting: { who: 'a', k: 'masque' }, cortege: [pile(0, { owner: 'a', p: 'traquenard', favor: 3 })] }));
    expect(root.querySelector('.mq-decision')!.textContent).toContain('gain annoncé : 1 Faveur');
    expect(document.activeElement).toBe(root.querySelector('.mq-decision button'));
    show(res({ current: 0, waiting: { who: 'a', k: 'masque' }, cortege: [pile(0, { owner: 'a', p: 'comtesse' })], seq: 2 } as Partial<View>));
    expect(root.querySelector('.mq-dec-titre')!.textContent).toBe('Ta Comtesse, masqué');
  });

  it('Comédien : après la copie, l action copiée est rappelée', () => {
    const { root, show } = setup();
    const v = res({ current: 1, waiting: { who: 'a', k: 'cible' }, cortege: [pile(1, { masked: false, p: 'garde' }), pile(0, { owner: 'a', p: 'comedien', masked: false }), pile(2, { masked: false, p: 'duelliste' })],
      options: [{ copy: 0, target: 2 }, { copy: 0, target: 1 }, { copy: 2, target: 0 }] });
    show(v);
    click(root.querySelector('[data-focus="pile-0"]')!);
    expect(root.querySelector('.mq-copie')!.textContent).toBe('Copie : Garde — élimine un invité voisin');
  });

  it('poser : emplacements nommés, mention des piles seulement si une pile est possible', () => {
    const { root, show } = setup();
    show(view({ cortege: [pile(1)], whereOptions: [{ k: 'gauche' }, { k: 'droite' }] }));
    click(root.querySelector('[data-card="2"]')!);
    expect(root.querySelector('[data-where="gauche"]')!.getAttribute('aria-label')).toBe('Poser à gauche du cortège');
    expect(root.querySelector('[data-where="droite"]')!.getAttribute('aria-label')).toBe('Poser à droite du cortège');
    expect(root.querySelector('.mq-aide')!.textContent).not.toContain('par-dessus');
  });

  it('mon invité masqué : face estompée avec badge ; celui d un autre reste un dos', () => {
    const { root, show } = setup();
    show(view({ cortege: [pile(1), pile(0, { owner: 'a', p: 'garde' })] }));
    const piles = root.querySelectorAll('.mq-pile');
    expect(piles[1]!.querySelector('.mq-face--masque')).not.toBeNull();
    expect(piles[1]!.querySelector('.mq-badge')).not.toBeNull();
    expect(piles[0]!.querySelector('.mq-badge')).toBeNull();
  });

  it('fin : le vainqueur est en tête', () => {
    const { root, show } = setup();
    show(view({ phase: 'fin', waiting: null, whereOptions: [], scores: { a: 5, b: 5, c: 3 }, winners: ['b'] }));
    expect(root.querySelector('.mq-fin li')!.textContent).toContain('vainqueur');
  });
});
