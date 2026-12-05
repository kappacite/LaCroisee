import { describe, expect, it } from 'vitest';
import { MISSIONS, REGIONS, regionOf, ruleLabel } from './missions.ts';

const m = (n: number) => MISSIONS[n - 1]!;
const kinds = (n: number) => m(n).rules.map((r) => r.k);

describe('missions', () => {
  it('50 étapes numérotées, sceaux <= contrats', () => {
    expect(MISSIONS).toHaveLength(50);
    MISSIONS.forEach((x, i) => {
      expect(x.n).toBe(i + 1);
      expect(x.tokens.length).toBeLessThanOrEqual(x.contracts);
    });
  });
  it('régions', () => {
    expect(REGIONS).toHaveLength(5);
    expect(regionOf(1)).toBe(REGIONS[0]);
    expect(regionOf(10)).toBe(REGIONS[0]);
    expect(regionOf(11)).toBe(REGIONS[1]);
    expect(regionOf(50)).toBe(REGIONS[4]);
  });
  it('table de contrôle', () => {
    expect(m(3)).toMatchObject({ contracts: 2, tokens: ['1', '2'], rules: [] });
    expect(m(6)).toMatchObject({ contracts: 2, rules: [{ k: 'souffrant' }] });
    expect(m(16).rules).toEqual([{ k: 'pasGagnant', cards: [
      { s: 'safran', v: 9 }, { s: 'indigo', v: 9 }, { s: 'the', v: 9 }, { s: 'sel', v: 9 }] }]);
    expect(m(24)).toMatchObject({ contracts: 1, rules: [{ k: 'premierEtDernier' }] });
    expect(m(32).rules).toEqual([{ k: 'chefDecide' }, { k: 'silenceAvant', n: 2 }]);
    expect(m(38).rules).toEqual([{ k: 'pasGagnant', cards: [{ s: 'etoile', v: 1 }, { s: 'etoile', v: 2 }] }]);
    expect(m(45)).toMatchObject({ contracts: 6, tokens: ['Ω'], rules: [{ k: 'aucuneLivraisonAvant', n: 2 }] });
    expect(m(46).tokens).toEqual(['›', '››', '›››', '››››', 'Ω']);
    expect(m(50)).toMatchObject({ contracts: 10, tokens: ['1', 'Ω'] });
    expect(kinds(50)).toEqual(['ventDeSable', 'sansFeu']);
  });
  it('ruleLabel non vide pour toute règle', () => {
    for (const x of MISSIONS) for (const r of x.rules) expect(ruleLabel(r)).toMatch(/\S.*\.$/);
    expect(ruleLabel({ k: 'silenceAvant', n: 3 })).toBe('Aucune lanterne avant le 3e pli.');
    expect(ruleLabel({ k: 'chefExactement', n: 2 })).toBe('Le chef doit remporter exactement 2 plis.');
    expect(ruleLabel({ k: 'chacunUnPli' })).toBe('Chaque voyageur (voyageur fantôme compris) doit remporter au moins un pli.');
  });
});
