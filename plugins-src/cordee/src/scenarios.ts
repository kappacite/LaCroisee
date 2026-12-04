import type { Mod, Scenario } from './core.ts';

export const MOUNTAINS: string[] = ["Les Contreforts","Le Col des Sommes","Les Jumelles","Le Pic du Premier Pas","Le Glacier","Les Compagnons","Les Miroirs","La Descente","Le Brouillard","L'Éboulement","L'Arête","Le Sommet"];

// Transcrit du tableau « Campagne » de la spec ; paliers indexés depuis 0 (P1 = 0).
export const SCENARIOS: Scenario[] = [
  {"id":"1-1","mountain":1,"level":1,"constraints":[[],[],[],[],[],[]],"mods":[]},
  {"id":"1-2","mountain":1,"level":2,"constraints":[[{"k":"count","n":3}],[],[],[],[{"k":"hasColor","color":"blanc"}],[]],"mods":[]},
  {"id":"1-3","mountain":1,"level":3,"constraints":[[{"k":"countMin","n":3}],[{"k":"sum","min":4,"max":10}],[],[{"k":"color","color":"noir"}],[],[]],"mods":[]},
  {"id":"1-4","mountain":1,"level":4,"constraints":[[],[{"k":"colorMax","color":"blanc","n":1}],[],[{"k":"closest","v":12}],[],[{"k":"count","n":2}]],"mods":[{"k":"arete"}]},
  {"id":"2-1","mountain":2,"level":1,"constraints":[[{"k":"sum","min":10,"max":12}],[],[],[{"k":"count","n":2}],[],[]],"mods":[]},
  {"id":"2-2","mountain":2,"level":2,"constraints":[[],[{"k":"color","color":"noir"}],[{"k":"countMax","n":2}],[],[],[{"k":"sum","min":14,"max":16}]],"mods":[]},
  {"id":"2-3","mountain":2,"level":3,"constraints":[[{"k":"count","n":3},{"k":"closest","v":12}],[],[],[],[{"k":"hasColor","color":"blanc"}],[]],"mods":[]},
  {"id":"2-4","mountain":2,"level":4,"constraints":[[],[{"k":"sum","min":11,"max":13}],[],[{"k":"colorMax","color":"noir","n":1}],[{"k":"sum","min":18,"max":22}],[]],"mods":[{"k":"silence"}]},
  {"id":"3-1","mountain":3,"level":1,"constraints":[[],[],[],[],[{"k":"countMax","n":1}],[{"k":"color","color":"noir"}]],"mods":[]},
  {"id":"3-2","mountain":3,"level":2,"constraints":[[{"k":"hasColor","color":"noir"}],[{"k":"sum","min":12,"max":14}],[],[],[{"k":"color","color":"blanc"}],[]],"mods":[]},
  {"id":"3-3","mountain":3,"level":3,"constraints":[[{"k":"order","rank":1}],[],[{"k":"colorEven"}],[],[],[{"k":"color","color":"noir"}]],"mods":[]},
  {"id":"3-4","mountain":3,"level":4,"constraints":[[{"k":"color","color":"blanc"}],[],[],[{"k":"colorEven"}],[],[{"k":"closest","v":12},{"k":"colorMax","color":"blanc","n":1}]],"mods":[{"k":"vent"}]},
  {"id":"4-1","mountain":4,"level":1,"constraints":[[],[{"k":"color","color":"blanc"}],[],[{"k":"order","rank":1}],[],[]],"mods":[]},
  {"id":"4-2","mountain":4,"level":2,"constraints":[[{"k":"order","rank":12}],[],[{"k":"parity","parity":"even"}],[],[],[{"k":"count","n":2}]],"mods":[]},
  {"id":"4-3","mountain":4,"level":3,"constraints":[[],[{"k":"order","rank":6}],[],[{"k":"closest","v":15}],[],[{"k":"order","rank":1}]],"mods":[]},
  {"id":"4-4","mountain":4,"level":4,"constraints":[[{"k":"colorMax","color":"noir","n":1}],[],[{"k":"order","rank":1},{"k":"order","rank":2}],[],[{"k":"order","rank":12}],[]],"mods":[{"k":"vent"}]},
  {"id":"5-1","mountain":5,"level":1,"constraints":[[{"k":"holdsMax"}],[{"k":"parity","parity":"even"}],[],[],[],[]],"mods":[]},
  {"id":"5-2","mountain":5,"level":2,"constraints":[[{"k":"minValue","v":11}],[],[],[{"k":"parity","parity":"odd"}],[],[{"k":"holdsMin"}]],"mods":[]},
  {"id":"5-3","mountain":5,"level":3,"constraints":[[{"k":"maxValue","v":5},{"k":"double"}],[{"k":"order","rank":12}],[],[],[{"k":"parity","parity":"even"}],[]],"mods":[]},
  {"id":"5-4","mountain":5,"level":4,"constraints":[[],[],[{"k":"contains","v":12}],[{"k":"sumParity","parity":"odd"}],[],[{"k":"parity","parity":"odd"}]],"mods":[{"k":"rocher","palier":0}]},
  {"id":"6-1","mountain":6,"level":1,"constraints":[[{"k":"count","n":1}],[],[],[],[],[{"k":"everyPlayer"}]],"mods":[]},
  {"id":"6-2","mountain":6,"level":2,"constraints":[[{"k":"onePlayer"}],[],[{"k":"color","color":"noir"}],[{"k":"everyPlayer"}],[],[]],"mods":[]},
  {"id":"6-3","mountain":6,"level":3,"constraints":[[],[],[{"k":"closest","v":14}],[],[{"k":"everyPlayer"}],[{"k":"everyPlayer"}]],"mods":[]},
  {"id":"6-4","mountain":6,"level":4,"constraints":[[{"k":"order","rank":12}],[],[{"k":"onePlayer"}],[],[],[{"k":"everyPlayer"}]],"mods":[{"k":"bivouac"}]},
  {"id":"7-1","mountain":7,"level":1,"constraints":[[],[],[{"k":"samePrev"}],[],[],[{"k":"hasColor","color":"noir"}]],"mods":[]},
  {"id":"7-2","mountain":7,"level":2,"constraints":[[],[{"k":"sum","min":12,"max":13}],[],[{"k":"order","rank":1}],[{"k":"sameCount","palier":0}],[]],"mods":[]},
  {"id":"7-3","mountain":7,"level":3,"constraints":[[],[{"k":"samePrev"}],[],[{"k":"colorEven"}],[],[{"k":"samePrev"}]],"mods":[]},
  {"id":"7-4","mountain":7,"level":4,"constraints":[[{"k":"parity","parity":"odd"}],[],[],[{"k":"samePrev"}],[],[{"k":"sameCount","palier":1}]],"mods":[{"k":"brouillard","palier":3}]},
  {"id":"8-1","mountain":8,"level":1,"constraints":[[],[],[{"k":"count","n":2}],[],[],[]],"mods":[{"k":"descente"}]},
  {"id":"8-2","mountain":8,"level":2,"constraints":[[{"k":"hasColor","color":"blanc"}],[],[],[],[],[{"k":"count","n":1}]],"mods":[{"k":"descente"}]},
  {"id":"8-3","mountain":8,"level":3,"constraints":[[{"k":"order","rank":1}],[],[{"k":"closest","v":13}],[],[],[{"k":"sum","min":1,"max":4}]],"mods":[{"k":"descente"}]},
  {"id":"8-4","mountain":8,"level":4,"constraints":[[],[{"k":"color","color":"blanc"}],[{"k":"samePrev"}],[],[{"k":"everyPlayer"}],[]],"mods":[{"k":"descente"},{"k":"silence"}]},
  {"id":"9-1","mountain":9,"level":1,"constraints":[[],[],[{"k":"count","n":2}],[],[{"k":"color","color":"noir"}],[]],"mods":[{"k":"brouillard","palier":2}]},
  {"id":"9-2","mountain":9,"level":2,"constraints":[[],[{"k":"order","rank":1}],[],[],[{"k":"parity","parity":"odd"}],[]],"mods":[{"k":"brouillard","palier":4}]},
  {"id":"9-3","mountain":9,"level":3,"constraints":[[],[{"k":"order","rank":12}],[],[{"k":"closest","v":14}],[],[{"k":"color","color":"noir"}]],"mods":[{"k":"brouillard","palier":1}]},
  {"id":"9-4","mountain":9,"level":4,"constraints":[[{"k":"onePlayer"}],[],[],[{"k":"colorEven"}],[],[{"k":"holdsMax"}]],"mods":[{"k":"brouillard","palier":3},{"k":"vent"}]},
  {"id":"10-1","mountain":10,"level":1,"constraints":[[{"k":"count","n":1}],[],[],[],[]],"mods":[{"k":"eboulement"}]},
  {"id":"10-2","mountain":10,"level":2,"constraints":[[],[],[],[],[{"k":"count","n":2},{"k":"colorMax","color":"blanc","n":0}]],"mods":[{"k":"eboulement"}]},
  {"id":"10-3","mountain":10,"level":3,"constraints":[[{"k":"sum","min":1,"max":4}],[],[{"k":"everyPlayer"}],[],[{"k":"parity","parity":"even"}]],"mods":[{"k":"eboulement"}]},
  {"id":"10-4","mountain":10,"level":4,"constraints":[[],[{"k":"samePrev"}],[],[{"k":"double"}],[{"k":"order","rank":12}]],"mods":[{"k":"eboulement"},{"k":"rocher","palier":2}]},
  {"id":"11-1","mountain":11,"level":1,"constraints":[[],[{"k":"hasColor","color":"noir"}],[],[],[],[]],"mods":[{"k":"arete"}]},
  {"id":"11-2","mountain":11,"level":2,"constraints":[[{"k":"count","n":3}],[],[],[{"k":"parity","parity":"even"}],[],[{"k":"count","n":2}]],"mods":[{"k":"arete"}]},
  {"id":"11-3","mountain":11,"level":3,"constraints":[[],[{"k":"sum","min":13,"max":15},{"k":"holdsMax"}],[],[{"k":"order","rank":1}],[],[]],"mods":[{"k":"arete"}]},
  {"id":"11-4","mountain":11,"level":4,"constraints":[[{"k":"color","color":"noir"}],[{"k":"closest","v":14}],[],[],[],[{"k":"color","color":"blanc"}]],"mods":[{"k":"arete"},{"k":"bivouac"}]},
  {"id":"12-1","mountain":12,"level":1,"constraints":[[{"k":"order","rank":1}],[],[{"k":"colorEven"}],[],[{"k":"closest","v":18}],[{"k":"order","rank":12}]],"mods":[]},
  {"id":"12-2","mountain":12,"level":2,"constraints":[[],[{"k":"sum","min":5,"max":8}],[],[{"k":"double"}],[],[{"k":"colorMax","color":"noir","n":1}]],"mods":[{"k":"vent"}]},
  {"id":"12-3","mountain":12,"level":3,"constraints":[[{"k":"parity","parity":"even"}],[],[{"k":"samePrev"}],[],[{"k":"everyPlayer"}],[]],"mods":[{"k":"brouillard","palier":4},{"k":"silence"}]},
  {"id":"12-4","mountain":12,"level":4,"constraints":[[{"k":"count","n":1},{"k":"color","color":"noir"}],[{"k":"colorMax","color":"blanc","n":1},{"k":"sameCount","palier":0}],[],[],[],[]],"mods":[{"k":"arete"},{"k":"rocher","palier":0}]},
];

export const scenarioById = (id: string): Scenario | undefined => SCENARIOS.find((s) => s.id === id);

export function modLabel(m: Mod): string {
  switch (m.k) {
    case 'descente': return 'Descente : sommes décroissantes';
    case 'arete': return "Arête : pas d'égalité entre paliers voisins";
    case 'silence': return 'Silence : aucun indice';
    case 'vent': return 'Vent : on joue dans le sens antihoraire';
    case 'eboulement': return 'Éboulement : 5 paliers';
    case 'bivouac': return 'Bivouac : chacun montre une carte avant de jouer';
    case 'rocher': return `Rocher : une carte posée d'avance sur P${m.palier + 1}`;
    case 'brouillard': return `Brouillard : contrainte de P${m.palier + 1} cachée jusqu'à la 6e carte`;
  }
}
