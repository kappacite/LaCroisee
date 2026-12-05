import { describe as suite, expect, it } from 'vitest';
import { describe, FOYERS, GARDIENS, RECRUES, recruitDeck, type Effect } from './cards.ts';

// Tables de la spec, recopiées à la main (indépendantes de cards.ts) : nom → [type, affinité, numéro, exemplaires].
type Row = [string, 'apprenti' | 'apprentie' | 'bete', 'aube' | 'crepuscule' | null, number, number];
const SPEC: Row[] = [
  ['Renarde fidèle', 'bete', null, 3, 4], ['Lapin des fougères', 'bete', null, 6, 5], ['Blaireau', 'bete', null, 4, 3],
  ['Écureuil prévoyant', 'bete', null, 8, 4], ['Loup gris', 'bete', null, 7, 3], ['Hérisson', 'bete', null, 9, 3],
  ['Hibou querelleur', 'bete', null, 10, 3], ['Vieux sanglier', 'bete', null, 11, 3], ['Ourse', 'bete', null, 2, 2],
  ['Corbeau', 'bete', null, 12, 2],
  ["Porteur d'aube", 'apprenti', 'aube', 5, 4], ['Veilleur', 'apprenti', 'aube', 6, 4], ['Guérisseur', 'apprenti', 'aube', 8, 4],
  ['Rôdeur', 'apprenti', 'crepuscule', 9, 3], ['Braconnier', 'apprenti', 'crepuscule', 10, 3],
  ['Ombre du sentier', 'apprenti', 'crepuscule', 5, 4], ['Larron des ombres', 'apprenti', 'crepuscule', 11, 2],
  ['Bûcheron', 'apprenti', null, 6, 4], ['Jardinier', 'apprenti', null, 4, 3], ['Colporteur', 'apprenti', null, 8, 3],
  ["Fileuse d'aube", 'apprentie', 'aube', 8, 4], ['Herboriste', 'apprentie', 'aube', 3, 4], ['Éclaireuse', 'apprentie', 'aube', 9, 4],
  ['Chapardeuse', 'apprentie', 'crepuscule', 7, 4], ['Sorcière des ronces', 'apprentie', 'crepuscule', 6, 3],
  ["Tisseuse d'ombre", 'apprentie', 'crepuscule', 4, 3], ['Envoûteuse', 'apprentie', 'crepuscule', 10, 2],
  ['Cueilleuse', 'apprentie', null, 4, 3], ['Meunière', 'apprentie', null, 5, 4], ['Conteuse', 'apprentie', null, 9, 3],
];
const FOYERS_SPEC: [string, number, number][] = [
  ['Foyer des Cendres', 6, 8], ['Foyer de la Source', 5, 9], ['Foyer des Ronces', 4, 10], ['Foyer du Vallon', 3, 11], ["Foyer des Étoiles", 7, 12],
];
const ACTIFS: [string, number][] = [
  ['Chêne ancien', 12], ['Grand cerf', 8], ['Ours des cavernes', 2], ['Dame du lac', 6], ['Faucon solaire', 5],
  ['Chouette des brumes', 9], ["Lynx d'argent", 7], ['Gardienne des sources', 4], ['Héron cendré', 10], ['Serpent de mousse', 3],
];
const PASSIFS: [string, string][] = [
  ['Source claire', 'sourceClaire'], ['Saule pleureur', 'saule'], ['Vieille tortue', 'tortue'], ['Lanterne des fées', 'lanterne'],
  ['Roi des corbeaux', 'roiCorbeaux'], ['Pierre levée', 'pierreLevee'], ["Tisserande d'étoiles", 'tisserande'],
  ['Mère des abeilles', 'abeilles'], ['Loup alpha', 'loupAlpha'], ['Gel des cimes', 'gel'],
];

suite('cartes de Sylve', () => {
  it('100 recrues : 32 Bêtes ; Apprentis et Apprenties 12 Aube, 12 Crépuscule, 10 sans affinité', () => {
    const count = (t: string, a: string | null): number =>
      RECRUES.filter((r) => r.type === t && r.aff === a).reduce((s, r) => s + r.copies, 0);
    expect(recruitDeck()).toHaveLength(100);
    expect(RECRUES.filter((r) => r.type === 'bete').reduce((s, r) => s + r.copies, 0)).toBe(32);
    for (const t of ['apprenti', 'apprentie']) {
      expect([count(t, 'aube'), count(t, 'crepuscule'), count(t, null)]).toEqual([12, 12, 10]);
    }
    expect(new Set(recruitDeck().filter((id) => !RECRUES.some((r) => r.id === id))).size).toBe(0);
    expect(new Set(RECRUES.map((r) => r.id)).size).toBe(RECRUES.length);
  });

  it('les Bêtes n’ont jamais d’affinité ; numéros entre 2 et 12', () => {
    for (const r of RECRUES) {
      if (r.type === 'bete') expect(r.aff).toBeNull();
      expect(r.n).toBeGreaterThanOrEqual(2);
      expect(r.n).toBeLessThanOrEqual(12);
      expect(r.effects.length).toBeGreaterThan(0);
    }
  });

  it('20 Gardiens : 10 actifs avec numéro, 10 passifs avec une aura distincte', () => {
    expect(GARDIENS).toHaveLength(20);
    const actifs = GARDIENS.filter((g) => g.n !== null);
    const passifs = GARDIENS.filter((g) => g.n === null);
    expect(actifs).toHaveLength(10);
    expect(passifs).toHaveLength(10);
    expect(actifs.every((g) => g.aura === null && g.effects.length > 0)).toBe(true);
    expect(passifs.every((g) => g.aura !== null && g.effects.length === 0)).toBe(true);
    expect(new Set(passifs.map((g) => g.aura)).size).toBe(10);
    expect(new Set(GARDIENS.map((g) => g.id)).size).toBe(20);
  });

  it('5 Foyers aux paires de numéros de la spec', () => {
    expect(FOYERS.map((f) => [f.name, ...f.ns])).toEqual(FOYERS_SPEC);
    expect(FOYERS.every((f) => f.effects.length > 0)).toBe(true);
  });

  it('chaque carte des tables de la spec est présente avec son nom exact et son nombre d’exemplaires', () => {
    expect(RECRUES.map((r) => [r.name, r.type, r.aff, r.n, r.copies])).toEqual(SPEC);
    expect(GARDIENS.filter((g) => g.n !== null).map((g) => [g.name, g.n])).toEqual(ACTIFS);
    expect(GARDIENS.filter((g) => g.n === null).map((g) => [g.name, g.aura])).toEqual(PASSIFS);
  });

  it('describe donne un texte français non vide pour chaque effet', () => {
    const all: Effect[] = [...FOYERS, ...RECRUES, ...GARDIENS].flatMap((c) => c.effects);
    expect(all.length).toBeGreaterThan(40);
    for (const e of all) expect(describe(e).length).toBeGreaterThan(1);
  });
});
