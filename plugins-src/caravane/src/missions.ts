import type { Card } from './core.ts';
import { cardName } from './core.ts';

export type Token = '1' | '2' | '3' | '4' | '5' | '›' | '››' | '›››' | '››››' | 'Ω';
export type Rule =
  | { k: 'souffrant' | 'ventDeSable' | 'chefDecide' | 'chacunUnPli' | 'chefAuPlusUn' | 'premierParEtoile'
       | 'chefSansRien' | 'equilibre' | 'premierEtDernier' | 'sansFeu' }
  | { k: 'silenceAvant' | 'aucuneLivraisonAvant' | 'chefExactement'; n: number }
  | { k: 'pasGagnant'; cards: Card[] };
export interface Mission { n: number; contracts: number; tokens: Token[]; rules: Rule[] }

export const REGIONS: string[] = [
  'Les Portes du Désert', 'Les Puits de Sel', 'La Mer de Dunes', 'Le Plateau des Vents', 'L’Oasis d’Ambre',
];
export const regionOf = (n: number): string => REGIONS[Math.floor((n - 1) / 10)]!;

const N: Token[] = ['1', '2', '3', '4', '5'];
const A: Token[] = ['›', '››', '›››', '››››'];
const nines: Card[] = (['safran', 'indigo', 'the', 'sel'] as const).map((s) => ({ s, v: 9 }));
const etoiles12: Card[] = [{ s: 'etoile', v: 1 }, { s: 'etoile', v: 2 }];
const R = (k: Exclude<Rule, { n: number } | { cards: Card[] }>['k']): Rule => ({ k });
const sil = (n: number): Rule => ({ k: 'silenceAvant', n });
const liv = (n: number): Rule => ({ k: 'aucuneLivraisonAvant', n });

// [contrats, sceaux, règles] pour les étapes 1..50
const DATA: [number, Token[], Rule[]][] = [
  [1, [], []], [2, [], []], [2, ['1', '2'], []], [3, [], []], [3, ['›', '››'], []],
  [2, [], [R('souffrant')]], [3, ['Ω'], []], [3, [], [sil(3)]], [4, [], []], [3, [], [R('chacunUnPli')]],
  [4, N.slice(0, 3), []], [4, [], [R('chefDecide')]], [3, [], [R('premierParEtoile')]], [4, A.slice(0, 3), []],
  [4, [], [R('ventDeSable')]], [2, [], [{ k: 'pasGagnant', cards: nines }]], [4, ['1', 'Ω'], []], [5, [], []],
  [3, [], [R('chefSansRien')]], [4, ['1', '2', '›', '››'], []],
  [5, ['1', '2'], []], [4, [], [R('equilibre')]], [5, A, []], [1, [], [R('premierEtDernier')]], [5, [], [sil(4)]],
  [4, N.slice(0, 4), []], [5, [], [R('ventDeSable')]],
  [4, [], [liv(3)]], [6, [], []], [5, ['1', '2', '3', 'Ω'], []],
  [6, A, []], [5, [], [R('chefDecide'), sil(2)]], [4, [], [R('chacunUnPli'), R('chefAuPlusUn')]],
  [6, ['1', '2'], []], [3, [], [R('souffrant'), R('ventDeSable')]],
  [6, ['Ω'], []], [7, [], []], [5, [], [{ k: 'pasGagnant', cards: etoiles12 }]], [6, N, []],
  [6, [], [R('ventDeSable'), R('chefDecide')]],
  [7, ['1', '2', '›', '››'], []], [5, [], [{ k: 'chefExactement', n: 2 }]], [7, [], [sil(3)]], [8, [], []],
  [6, ['Ω'], [liv(2)]], [7, [...A, 'Ω'], []], [8, ['1', '2', '3'], []],
  [7, [], [R('souffrant'), R('ventDeSable')]], [9, [], []], [10, ['1', 'Ω'], [R('ventDeSable'), R('sansFeu')]],
];

export const MISSIONS: Mission[] = DATA.map(([contracts, tokens, rules], i) => ({ n: i + 1, contracts, tokens, rules }));

export function ruleLabel(r: Rule): string {
  switch (r.k) {
    case 'souffrant': return 'Voyageur souffrant : désigné par le chef, il ne prend aucun contrat et ne doit remporter aucun pli.';
    case 'ventDeSable': return 'Vent de sable : la lanterne est voilée.';
    case 'chefDecide': return 'Le chef répartit tous les contrats lui-même, après un simple oui ou non de chacun.';
    case 'chacunUnPli': return 'Chaque voyageur (voyageur fantôme compris) doit remporter au moins un pli.';
    case 'chefAuPlusUn': return 'Le chef doit remporter au plus un pli.';
    case 'premierParEtoile': return 'Le premier pli doit être remporté par une étoile.';
    case 'chefSansRien': return 'Le chef ne prend aucun contrat et ne doit remporter aucun pli.';
    case 'equilibre': return 'Répartition équilibrée : pas plus d’un contrat d’écart entre voyageurs.';
    case 'premierEtDernier': return 'Le chef désigne un voyageur qui doit remporter le premier et le dernier pli.';
    case 'sansFeu': return 'Feu de détresse interdit.';
    case 'silenceAvant': return `Aucune lanterne avant le ${r.n}e pli.`;
    case 'aucuneLivraisonAvant': return `Aucun contrat ne peut être livré pendant les ${r.n} premiers plis.`;
    case 'chefExactement': return `Le chef doit remporter exactement ${r.n} plis.`;
    case 'pasGagnant': {
      const l = r.cards.map(cardName);
      return `Aucun pli ne doit être remporté par ${l.slice(0, -1).join(', ')} ou ${l.at(-1)}.`;
    }
  }
}
