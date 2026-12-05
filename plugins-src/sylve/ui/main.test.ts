// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
import { mount } from './main.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];
type P = View['players'][string];

const NAMES: Record<string, string> = { a: 'Malo', b: '<img src=x>', c: 'Inès' };
let uid = 100;
const own = (...cards: string[]) => cards.map((card) => ({ uid: uid++, card }));
const pl = (o: Partial<P> = {}): P => ({ eclats: 5, foyers: own('foyer-des-cendres'), recrues: [], gardiens: [], mainCount: 3, ...o });

function view(over: Partial<View> = {}, pv: Partial<PV> = {}): PV {
  return {
    view: {
      seats: ['a', 'b', 'c'], me: 'a', turn: 'a', rolled: false, recruited: false, awoke: false, dice: null,
      players: { a: pl(), b: pl(), c: pl() }, main: ['grand-cerf', 'saule-pleureur', 'chene-ancien'],
      clairiere: ['vieux-sanglier', 'porteur-d-aube', 'rodeur', 'cueilleuse', 'hibou-querelleur'],
      deckCount: 71, deckTop: null, discard: [], discardCount: 0, gDeckCount: 11, queue: [], pending: null,
      recruitCost: 3, sacrificeCost: 3, replays: 0, onlyActive: false, winners: null, log: [],
      ...over,
    },
    me: 'a', active: ['a'], seq: 1,
    ...pv,
  } as PV;
}

function setup() {
  let cb: ((v: PV, me: string) => void) | undefined;
  const client = {
    me: 'a',
    players: Object.entries(NAMES).map(([id, name]) => ({ id, name })),
    nameOf: (id: string) => NAMES[id] ?? id,
    onView: (f: (v: PV, me: string) => void) => ((cb = f), () => true),
    onError: () => () => true,
    act: vi.fn(),
  } as unknown as GameClient<View> & { act: ReturnType<typeof vi.fn> };
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  mount(root, client);
  return { root, client, show: (v: PV) => cb!(v, 'a') };
}

const click = (e: Element) => e.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const button = (root: HTMLElement, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(text));

describe('ui sylve', () => {
  it('Lancer envoie lancer ; Recruter (carte choisie) envoie recruter {slot}', () => {
    const { root, client, show } = setup();
    show(view());
    click(button(root, 'Lancer les dés')!);
    expect(client.act).toHaveBeenCalledWith('lancer', {});
    show(view({ rolled: true, dice: [2, 2] }));
    expect((button(root, 'Recruter') as HTMLButtonElement).disabled).toBe(true); // aucune carte choisie
    click(root.querySelector('[data-slot="2"]')!);
    const r = button(root, 'Recruter')!;
    expect(r.textContent).toContain('Rôdeur');
    click(r);
    expect(client.act).toHaveBeenCalledWith('recruter', { slot: 2 });
  });

  it('Recruter désactivé sans assez d Éclats', () => {
    const { root, show } = setup();
    show(view({ players: { a: pl({ eclats: 2 }), b: pl(), c: pl() } }));
    const slot = root.querySelector<HTMLButtonElement>('[data-slot="0"]')!;
    expect(slot.disabled).toBe(true);
    const r = button(root, 'Recruter')!;
    expect(r.disabled).toBe(true);
    expect(r.title).toBe('Il te faut 3 Éclats pour recruter.');
  });

  it('mon bosquet est rangé par numéro ; les cartes du total sont soulignées', () => {
    const { root, show } = setup();
    const a = pl({ foyers: own('foyer-des-etoiles'), recrues: own('chapardeuse', 'renarde-fidele', 'rodeur', 'chapardeuse'), gardiens: own('grand-cerf', 'source-claire') });
    show(view({ rolled: true, dice: [3, 4], players: { a, b: pl({ recrues: own('chapardeuse') }), c: pl() } }));
    const cols = [...root.querySelectorAll<HTMLElement>('.sy-bosquet [data-n]')];
    expect(cols.map((c) => c.dataset.n)).toEqual(['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
    const noms = (n: string) => [...cols.find((c) => c.dataset.n === n)!.querySelectorAll('.sy-mini')].map((m) => m.getAttribute('aria-label')!.split(',')[0]);
    expect(noms('3')).toEqual(['Renarde fidèle']);
    expect(noms('7')).toEqual(['Foyer des Étoiles', 'Chapardeuse', 'Chapardeuse']);
    expect(noms('12')).toEqual(['Foyer des Étoiles']);
    expect(noms('8')).toEqual(['Grand cerf']);
    const eveil = [...root.querySelectorAll('.sy-bosquet .sy-eveil')];
    expect(eveil.length).toBe(3);
    expect(cols.find((c) => c.dataset.n === '12')!.querySelector('.sy-eveil')).toBeNull();
    expect(root.querySelector('.sy-des')!.textContent).toContain('Le 7 s’éveille');
    expect(root.querySelector('.sy-des')!.textContent).toContain('<img src=x>'); // la Chapardeuse adverse s'éveille aussi
  });

  it('sur le lancer d un autre ou son tour bonus, mon Gardien actif au total n est pas souligné', () => {
    const { root, show } = setup();
    const a = pl({ foyers: [], recrues: own('herisson'), gardiens: own('chouette-des-brumes') }); // 9 et 9
    show(view({ turn: 'b', rolled: true, dice: [4, 5], players: { a, b: pl(), c: pl() } }, { active: ['b'] }));
    const col9 = root.querySelector('.sy-bosquet [data-n="9"]')!;
    expect(col9.querySelector('.sy-mini[aria-label^="Chouette"]')!.classList.contains('sy-eveil')).toBe(false);
    expect(col9.querySelector('.sy-mini[aria-label^="Hérisson"]')!.classList.contains('sy-eveil')).toBe(true);
    show(view({ turn: 'b', rolled: true, dice: [4, 5], onlyActive: true, players: { a, b: pl(), c: pl() } }, { active: ['b'] }));
    expect(root.querySelectorAll('.sy-bosquet .sy-eveil').length).toBe(0);
  });

  it('pseudos par textContent ; type et affinité ont un aria-label', () => {
    const { root, show } = setup();
    show(view({ turn: 'b', log: ['@{b} lance les dés : 3 + 4 = 7.'], players: { a: pl({ recrues: own('chapardeuse') }), b: pl({ mainCount: 2 }), c: pl() } }, { active: ['b'] }));
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('[role="log"]')!.textContent).toContain('<img src=x> lance les dés');
    expect(root.querySelector('.sy-bar')!.textContent).toContain('Tour de <img src=x>');
    const carte = root.querySelector('.sy-bosquet .sy-mini[aria-label^="Chapardeuse"]')!;
    expect(carte.querySelector('[aria-label="Apprentie"] svg')).not.toBeNull();
    expect(carte.querySelector('[aria-label="du Crépuscule"] svg')).not.toBeNull();
    expect(root.querySelector('.sy-adv')!.textContent).toContain('2 en main'); // seulement le nombre
    expect(root.querySelector('.sy-adv-ligne')!.textContent).toBe('Numéros : 6, 8'); // les Foyers comptent
    expect(button(root, 'Lancer les dés')).toBeUndefined(); // pas mon tour : aucune action
    expect(root.querySelector('.sy-attente')!.textContent).toBe('<img src=x> joue…');
  });

  it('la carte révélée par la Cueilleuse est visible sur la pioche', () => {
    const { root, show } = setup();
    show(view({ deckTop: 'chapardeuse' }));
    expect(root.querySelector('.sy-pioche')!.getAttribute('aria-label')).toContain('Chapardeuse');
  });

  it('choix d un joueur en attente : un bouton par option, envoie choisir', () => {
    const { root, client, show } = setup();
    const w = { owner: 'a', uid: 5, card: 'chapardeuse' };
    show(view({ rolled: true, dice: [3, 4], queue: [w], pending: { who: 'a', need: { k: 'joueur', options: ['b', 'stock'] } } }));
    expect((button(root, 'Finir le tour') as HTMLButtonElement | undefined)?.disabled ?? true).toBe(true);
    click(button(root, '<img src=x>')!);
    expect(client.act).toHaveBeenCalledWith('choisir', { choice: 'b' });
  });

  it('éveil : il faut exactement le nombre requis de recrues ; Éveiller envoie eveiller {gardien, sacrifices}', () => {
    const { root, client, show } = setup();
    const rec = own('chapardeuse', 'rodeur', 'herisson', 'renarde-fidele');
    const v = view({ rolled: true, dice: [3, 4], sacrificeCost: 2, players: { a: pl({ recrues: rec }), b: pl(), c: pl() } });
    show(v);
    click(button(root, 'Éveiller un Gardien')!);
    const dlg = () => root.querySelector<HTMLElement>('[role="dialog"]')!;
    const ok = () => [...dlg().querySelectorAll('button')].find((b) => b.textContent === 'Éveiller')!;
    expect(dlg().textContent).toContain('Sacrifie 2 recrues');
    click(dlg().querySelector('[data-gardien="grand-cerf"]')!);
    click(dlg().querySelector(`[data-uid="${rec[0]!.uid}"]`)!);
    expect(ok().disabled).toBe(true);
    expect(ok().title).toContain('exactement 2 recrues');
    click(dlg().querySelector(`[data-uid="${rec[1]!.uid}"]`)!);
    expect(ok().disabled).toBe(false);
    expect(dlg().textContent).toContain('Sacrifier Chapardeuse et Rôdeur pour éveiller Grand cerf');
    click(dlg().querySelector(`[data-uid="${rec[2]!.uid}"]`)!);
    expect(ok().disabled).toBe(true); // 3 au lieu de 2
    click(dlg().querySelector(`[data-uid="${rec[2]!.uid}"]`)!);
    click(ok());
    expect(client.act).toHaveBeenCalledWith('eveiller', { gardien: 'grand-cerf', sacrifices: [rec[0]!.uid, rec[1]!.uid] });
  });

  it('choix de vol : joueurs à 0 Éclat absents, stock présent ; clic envoie choisir', () => {
    const { root, client, show } = setup();
    const w = { owner: 'a', uid: 5, card: 'chapardeuse' };
    show(view({ rolled: true, dice: [3, 4], queue: [w], players: { a: pl(), b: pl({ eclats: 0 }), c: pl({ eclats: 4 }) }, pending: { who: 'a', need: { k: 'joueur', options: ['c', 'stock'] } } }));
    const choix = root.querySelector<HTMLElement>('.sy-choix')!;
    expect(choix.textContent).not.toContain('<img src=x>');
    expect(button(choix, 'Le stock')).toBeDefined();
    const ines = button(choix, 'Inès')!;
    expect(ines.textContent).toContain('4 Éclats');
    click(ines);
    expect(client.act).toHaveBeenCalledWith('choisir', { choice: 'c' });
  });

  it('défausse adverse : sélection de 1 à n recrues puis Valider envoie choisir [uids]', () => {
    const { root, client, show } = setup();
    const rb = own('chapardeuse', 'rodeur'), rc = own('herisson');
    const w = { owner: 'a', uid: 5, card: 'hibou-querelleur' };
    show(view({ rolled: true, dice: [5, 5], queue: [w], players: { a: pl(), b: pl({ recrues: rb }), c: pl({ recrues: rc }) }, pending: { who: 'a', need: { k: 'recrues', of: ['b', 'c'], n: 2 } } }));
    const dlg = () => root.querySelector<HTMLElement>('[role="dialog"]')!;
    const ok = () => button(dlg(), 'Valider')!;
    expect(dlg().textContent).toContain('Inès');
    expect(ok().disabled).toBe(true);
    click(dlg().querySelector(`[data-uid="${rb[1]!.uid}"]`)!);
    click(dlg().querySelector(`[data-uid="${rc[0]!.uid}"]`)!);
    click(ok());
    expect(client.act).toHaveBeenCalledWith('choisir', { choice: [rb[1]!.uid, rc[0]!.uid] });
  });

  it('attente d un autre joueur : bandeau « X choisit… »', () => {
    const { root, show } = setup();
    const w = { owner: 'b', uid: 5, card: 'chapardeuse' };
    show(view({ rolled: true, dice: [3, 4], queue: [w], pending: { who: 'b', need: { k: 'joueur', options: ['a', 'stock'] } } }, { active: ['b'] }));
    expect(root.querySelector('.sy-attente')!.textContent).toContain('<img src=x> choisit…');
    expect(root.querySelector('.sy-choix')).toBeNull();
  });

  it('fin : vainqueur affiché par pseudo', () => {
    const { root, show } = setup();
    const c = pl({ eclats: 11, gardiens: own('grand-cerf', 'saule-pleureur', 'chene-ancien') });
    show(view({ winners: ['c'], players: { a: pl(), b: pl(), c } }));
    const fin = root.querySelector<HTMLElement>('.sy-fin')!;
    expect(fin.textContent).toContain('Victoire de Inès');
    expect(fin.textContent).toContain('Saule pleureur');
    expect(fin.textContent).toContain('11 Éclats');
    expect(fin.textContent).toContain('<img src=x>');
  });

  it('chronique en aria-live', () => {
    const { root, show } = setup();
    show(view({ log: ['@{c} recrute Rôdeur.'] }));
    const log = root.querySelector('[aria-live="polite"]')!;
    expect(log.textContent).toContain('Inès recrute Rôdeur.');
  });

  it('libellés : « Ton tour », « Tu as gagné ! », « 1 Éclat sur 10 », « une recrue adverse »', () => {
    const { root, show } = setup();
    show(view());
    expect(root.querySelector('.sy-bar')!.textContent).toContain('Ton tour');
    const rec = own('chapardeuse', 'rodeur', 'herisson');
    show(view({ rolled: true, dice: [3, 4], players: { a: pl({ eclats: 1, recrues: rec }), b: pl(), c: pl() } }));
    click(button(root, 'Éveiller un Gardien')!);
    click(root.querySelector('[data-gardien="grand-cerf"]')!);
    for (const c of rec) click(root.querySelector(`[data-uid="${c.uid}"]`)!);
    expect(root.querySelector('[role="dialog"]')!.textContent).toContain('et 1 Éclat sur 10');
    const w = { owner: 'a', uid: 5, card: 'rodeur' };
    show(view({ rolled: true, dice: [5, 4], queue: [w], players: { a: pl(), b: pl({ recrues: own('chapardeuse', 'rodeur') }), c: pl() }, pending: { who: 'a', need: { k: 'recrues', of: ['b'], n: 1 } } }));
    expect(root.querySelector('[role="dialog"]')!.textContent).toContain('Choisis une recrue adverse.');
    show(view({ winners: ['a'] }));
    expect(root.querySelector('.sy-fin')!.textContent).toContain('Tu as gagné !');
  });

  it('écran plein ouvert : le plateau derrière est inerte', () => {
    const { root, show } = setup();
    show(view({ rolled: true, dice: [3, 4], players: { a: pl({ recrues: own('chapardeuse', 'rodeur', 'herisson') }), b: pl(), c: pl() } }));
    expect(root.querySelector('[inert]')).toBeNull();
    click(button(root, 'Éveiller un Gardien')!);
    expect(root.querySelector('.sy-tour')!.hasAttribute('inert')).toBe(true);
    expect(root.querySelector('[role="dialog"]')!.hasAttribute('inert')).toBe(false);
  });

  it('fin : modale, « Voir le plateau » la masque, « Résultats » la rouvre', () => {
    const { root, show } = setup();
    show(view({ winners: ['c'] }));
    expect(root.querySelector('.sy-fin')!.getAttribute('aria-modal')).toBe('true');
    click(button(root, 'Voir le plateau')!);
    expect(root.querySelector('.sy-fin')).toBeNull();
    expect(root.querySelector('[inert]')).toBeNull();
    click(button(root, 'Résultats')!);
    expect(root.querySelector('.sy-fin')).not.toBeNull();
  });
});
