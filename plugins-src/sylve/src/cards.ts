// Jeu de cartes de Sylve : les cartes sont des données, leurs effets un vocabulaire fermé (`Effect`) interprété par core.ts.
export type Type = 'apprenti' | 'apprentie' | 'bete';
export type Aff = 'aube' | 'crepuscule' | null;
export type What = 'bete' | 'apprenti' | 'apprentie' | 'humain' | 'aube' | 'crepuscule' | 'recrue';
export type Cond = { k: 'possede'; what: What; n: number } | { k: 'eclatsMax'; n: number } | { k: 'aucun'; what: What };
export type Effect =
  | { k: 'gain'; n: number; si?: Cond }
  | { k: 'parCarte'; what: What; max?: number }
  | { k: 'autresAvec'; what: What; n: number }
  | { k: 'vol'; n: number; si?: Cond }
  | { k: 'volChaquePlusRiche' }
  | { k: 'impot'; min: number }
  | { k: 'volRecrue'; min: number }
  | { k: 'volGardien'; min: number }
  | { k: 'defausseAdverse'; n: number; coutSoi?: boolean }
  | { k: 'sacrificePour'; what: What; gain?: number; vol?: number }
  | { k: 'clairiere'; cout: number; optionnel: boolean }
  | { k: 'cueillette' }
  | { k: 'rejoue' };
export type Aura =
  | 'sourceClaire' | 'saule' | 'tortue' | 'lanterne' | 'roiCorbeaux' | 'pierreLevee' | 'tisserande' | 'abeilles' | 'loupAlpha' | 'gel';
export interface Recrue { id: string; name: string; type: Type; aff: Aff; n: number; copies: number; effects: Effect[] }
export interface Gardien { id: string; name: string; n: number | null; effects: Effect[]; aura: Aura | null } // n null = passif
export interface Foyer { id: string; name: string; ns: [number, number]; effects: Effect[] }

const id = (name: string): string =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const gain = (n: number, si?: Cond): Effect => (si ? { k: 'gain', n, si } : { k: 'gain', n });
const par = (what: What, max?: number): Effect => (max === undefined ? { k: 'parCarte', what } : { k: 'parCarte', what, max });
const aube = (): Effect => ({ k: 'autresAvec', what: 'aube', n: 1 });

type R = [name: string, n: number, copies: number, ...effects: Effect[]];
const rows = (type: Type, aff: Aff, list: R[]): Recrue[] =>
  list.map(([name, n, copies, ...effects]) => ({ id: id(name), name, type, aff, n, copies, effects }));

export const RECRUES: Recrue[] = [
  ...rows('bete', null, [
    ['Renarde fidèle', 3, 4, gain(2, { k: 'possede', what: 'humain', n: 1 })],
    ['Lapin des fougères', 6, 5, gain(1)],
    ['Blaireau', 4, 3, gain(2, { k: 'eclatsMax', n: 3 })],
    ['Écureuil prévoyant', 8, 4, par('bete', 3)],
    ['Loup gris', 7, 3, { k: 'vol', n: 1, si: { k: 'possede', what: 'bete', n: 2 } }],
    ['Hérisson', 9, 3, gain(1)],
    ['Hibou querelleur', 10, 3, { k: 'defausseAdverse', n: 2, coutSoi: true }],
    ['Vieux sanglier', 11, 3, { k: 'sacrificePour', what: 'bete', gain: 6 }],
    ['Ourse', 2, 2, gain(5)],
    ['Corbeau', 12, 2, { k: 'clairiere', cout: 0, optionnel: false }],
  ]),
  ...rows('apprenti', 'aube', [
    ["Porteur d'aube", 5, 4, gain(1), aube()],
    ['Veilleur', 6, 4, gain(2, { k: 'possede', what: 'aube', n: 2 })],
    ['Guérisseur', 8, 4, gain(1), gain(1, { k: 'aucun', what: 'crepuscule' })],
  ]),
  ...rows('apprenti', 'crepuscule', [
    ['Rôdeur', 9, 3, { k: 'volRecrue', min: 3 }],
    ['Braconnier', 10, 3, { k: 'volChaquePlusRiche' }],
    ['Ombre du sentier', 5, 4, par('crepuscule', 3)],
    ['Larron des ombres', 11, 2, { k: 'volGardien', min: 2 }],
  ]),
  ...rows('apprenti', null, [
    ['Bûcheron', 6, 4, gain(1)],
    ['Jardinier', 4, 3, par('bete', 2)],
    ['Colporteur', 8, 3, { k: 'clairiere', cout: 2, optionnel: true }],
  ]),
  ...rows('apprentie', 'aube', [
    ["Fileuse d'aube", 8, 4, gain(1), aube()],
    ['Herboriste', 3, 4, gain(2)],
    ['Éclaireuse', 9, 4, gain(2, { k: 'possede', what: 'apprenti', n: 1 })],
  ]),
  ...rows('apprentie', 'crepuscule', [
    ['Chapardeuse', 7, 4, { k: 'vol', n: 1 }],
    ['Sorcière des ronces', 6, 3, { k: 'impot', min: 5 }],
    ["Tisseuse d'ombre", 4, 3, { k: 'sacrificePour', what: 'recrue', vol: 2 }],
    ['Envoûteuse', 10, 2, { k: 'defausseAdverse', n: 1 }],
  ]),
  ...rows('apprentie', null, [
    ['Cueilleuse', 4, 3, { k: 'cueillette' }],
    ['Meunière', 5, 4, gain(1)],
    ['Conteuse', 9, 3, par('apprentie', 3)],
  ]),
];

const g = (name: string, n: number, ...effects: Effect[]): Gardien => ({ id: id(name), name, n, effects, aura: null });
const p = (name: string, aura: Aura): Gardien => ({ id: id(name), name, n: null, effects: [], aura });

export const GARDIENS: Gardien[] = [
  g('Chêne ancien', 12, { k: 'rejoue' }),
  g('Grand cerf', 8, par('bete')),
  g('Ours des cavernes', 2, gain(6)),
  g('Dame du lac', 6, par('apprentie')),
  g('Faucon solaire', 5, par('aube')),
  g('Chouette des brumes', 9, par('crepuscule')),
  g("Lynx d'argent", 7, { k: 'vol', n: 2 }),
  g('Gardienne des sources', 4, { k: 'clairiere', cout: 0, optionnel: false }),
  g('Héron cendré', 10, gain(3)),
  g('Serpent de mousse', 3, { k: 'volRecrue', min: 1 }),
  p('Source claire', 'sourceClaire'),
  p('Saule pleureur', 'saule'),
  p('Vieille tortue', 'tortue'),
  p('Lanterne des fées', 'lanterne'),
  p('Roi des corbeaux', 'roiCorbeaux'),
  p('Pierre levée', 'pierreLevee'),
  p("Tisserande d'étoiles", 'tisserande'),
  p('Mère des abeilles', 'abeilles'),
  p('Loup alpha', 'loupAlpha'),
  p('Gel des cimes', 'gel'),
];

const f = (name: string, ns: [number, number], ...effects: Effect[]): Foyer => ({ id: id(name), name, ns, effects });
export const FOYERS: Foyer[] = [
  f('Foyer des Cendres', [6, 8], gain(1)),
  f('Foyer de la Source', [5, 9], gain(1), gain(1, { k: 'eclatsMax', n: 3 })),
  f('Foyer des Ronces', [4, 10], gain(2)),
  f('Foyer du Vallon', [3, 11], gain(2)),
  f('Foyer des Étoiles', [7, 12], gain(1)),
];

/** Les 100 ids de recrues, exemplaires dépliés, dans l'ordre fixe des tables. */
export function recruitDeck(): string[] {
  return RECRUES.flatMap((r) => Array<string>(r.copies).fill(r.id));
}

const PLUR: Record<What, string> = {
  bete: 'Bête', apprenti: 'Apprenti', apprentie: 'Apprentie', humain: 'Apprenti ou Apprentie',
  aube: 'recrue de l’Aube', crepuscule: 'recrue du Crépuscule', recrue: 'recrue',
};
const MANY: Record<What, string> = {
  bete: 'Bêtes', apprenti: 'Apprentis', apprentie: 'Apprenties', humain: 'Apprentis ou Apprenties',
  aube: 'recrues de l’Aube', crepuscule: 'recrues du Crépuscule', recrue: 'recrues',
};
const eclats = (n: number): string => `${n} Éclat${n > 1 ? 's' : ''}`;
const cond = (c: Cond): string =>
  c.k === 'possede' ? `si tu as au moins ${c.n} ${(c.n > 1 ? MANY : PLUR)[c.what]}`
    : c.k === 'eclatsMax' ? `si tu as ${eclats(c.n)} ou moins`
    : `si tu n’as aucune ${PLUR[c.what]}`;

/** Texte français d'un effet (carte, chronique). */
export function describe(e: Effect): string {
  switch (e.k) {
    case 'gain': return e.si ? `+${e.n} ${cond(e.si)}` : `+${e.n}`;
    case 'parCarte': return `+1 par ${PLUR[e.what]} que tu possèdes${e.max ? ` (${e.max} au plus)` : ''}`;
    case 'autresAvec': return `chaque autre joueur qui a une ${PLUR[e.what]} gagne ${e.n}`;
    case 'vol': return e.si ? `vole ${eclats(e.n)} ${cond(e.si)}` : `vole ${eclats(e.n)}`;
    case 'volChaquePlusRiche': return 'vole 1 Éclat à chaque joueur qui en a plus que toi';
    case 'impot': return `chaque autre joueur qui a au moins ${e.min} Éclats t’en donne 1`;
    case 'volRecrue': return e.min > 1 ? `vole une recrue à un joueur qui en a au moins ${e.min}` : 'vole une recrue à un joueur de ton choix';
    case 'volGardien': return `vole un Gardien éveillé à un joueur qui en a au moins ${e.min}`;
    case 'defausseAdverse':
      return e.coutSoi
        ? `tu peux défausser cette carte pour défausser jusqu’à ${e.n} recrues adverses`
        : `défausse ${e.n === 1 ? 'une recrue' : `${e.n} recrues`} d’un joueur de ton choix`;
    case 'sacrificePour':
      return e.gain
        ? `tu peux défausser une de tes ${MANY[e.what]} pour gagner ${e.gain}`
        : `tu peux défausser une de tes recrues pour voler ${eclats(e.vol ?? 0)}`;
    case 'clairiere': return e.cout ? `tu peux payer ${eclats(e.cout)} pour prendre une carte de la clairière` : 'prends gratuitement une carte de la clairière';
    case 'cueillette': return 'révèle la 1re carte de la pioche ; si c’est une Bête, prends-la (sinon elle y reste, visible)';
    case 'rejoue': return 'rejoue un tour complet ; pendant ce tour, seules tes cartes s’éveillent';
  }
}
