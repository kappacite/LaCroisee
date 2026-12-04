# Cordée : jeu coopératif à cartes cachées (design)

## Intention
Un jeu coopératif pour 2 à 4 amis, joué en ligne sur La Croisée (vocal à côté). Plaisir recherché : **le suspense de la révélation**,
savoir si on a réussi. Jeu original (thème montagne, contraintes et campagne inventées), inspiré d'un genre (pose coopérative sous
contraintes, communication restreinte) ; aucun nom, visuel, plateau ou scénario d'un jeu existant.
Second objectif : **pouvoir simuler** pour mesurer la faisabilité des scénarios et le taux de victoire « très bien joué »,
et exporter des données pour entraîner une IA.

## Objectifs, non-objectifs, anti-objectifs
- Objectifs : les règles ci-dessous, une campagne de 48 scénarios (12 montagnes × 4 niveaux), une révélation palier par palier,
  un outil d'analyse (plafond omniscient + bots équitables) et un export JSONL des manches.
- Non-objectifs : chrono / temps réel (le moteur n'a pas d'horloge), IA entraînée elle-même (on fournit les données et l'outil de mesure),
  modification du moteur ou du serveur.
- Anti-objectifs : un échec dû à une règle illisible plutôt qu'à un pari raté ; un scénario impossible ou trivial sans qu'on le sache ;
  une interface qui fait fuiter les valeurs cachées (vue joueur, logs, export pendant la partie).

## Règles d'une manche
- 24 cartes : valeurs 1 à 12, en **noir** et en **blanc**. On mélange et on distribue **12 cartes** (2 joueurs : 6 chacun ; 3 : 4 ; 4 : 3).
  Les 12 autres restent cachées, hors jeu.
- Plateau : **6 paliers** de montagne, P1 (pied) à P6 (sommet).
- **N'importe quel joueur** pose la première carte ; ensuite on joue dans le **sens horaire**, **sans passer**, jusqu'aux 12 cartes posées.
- Poser = choisir une carte de sa main et un palier ; la carte est posée **face cachée** (tout le monde voit qu'une carte y est, son rang
  de pose et qui l'a posée, pas sa valeur ni sa couleur).
- **Indice** : poser la carte **face visible** à la place, coûte 1 indice. 4 indices au début d'un scénario, +1 à chaque défaite sur ce
  scénario, maximum 7. Revenir sur un scénario déjà gagné ou passer au suivant remet à 4.
- Fin de pose → **révélation** palier par palier, du pied au sommet, carte par carte. Victoire si :
  1. chaque palier a au moins 1 carte ;
  2. les **sommes** des paliers sont **croissantes au sens large** de P1 à P6 (égalité permise, sauf modificateur) ;
  3. toutes les contraintes du scénario sont respectées.
- Les indices sont un **budget par manche** (nombre maximal de cartes posées face visible dans la manche), pas un stock consommé.
- Après la révélation, retour au choix du scénario. Défaite → +1 au budget si l'on rejoue ce scénario (proposé en premier).
  Victoire → scénario suivant débloqué. « Terminer la campagne » clôt le salon (nécessaire aussi pour exporter les parties humaines,
  `export` ne lisant que les salons terminés).
- La règle « on ne dit pas ses valeurs » repose sur l'honneur (vocal).

## Contraintes de palier (catalogue)
| Code | Sens |
|---|---|
| `count n` / `countMin n` / `countMax n` | exactement / au moins / au plus n cartes |
| `sum a..b` | somme entre a et b inclus |
| `order k` | contient la k-ième carte posée (1 = première, 12 = dernière) |
| `color black|white` | uniquement des cartes de cette couleur |
| `hasColor black|white` | au moins une carte de cette couleur |
| `colorEven` | autant de noires que de blanches (≥ 2 cartes) |
| `parity even|odd` | uniquement des valeurs paires / impaires |
| `maxValue v` / `minValue v` | aucune carte au-dessus / en dessous de v |
| `contains v` | contient une carte de valeur v |
| `double` | contient deux cartes de même valeur |
| `everyPlayer` | au moins une carte de chaque joueur |
| `onePlayer` | toutes les cartes posées par le même joueur |
| `samePrev` | somme égale à celle du palier précédent |
| `sameCount Pk` | autant de cartes que le palier Pk |
| `colorMax black|white n` | au plus n cartes de cette couleur |
| `closest v` | aucun autre palier n'a une somme strictement plus proche de v |
| `holdsMax` / `holdsMin` | contient une carte égale à la plus haute / plus basse valeur posée sur le plateau |
| `sumParity even|odd` | la somme du palier est paire / impaire |

## Modificateurs de montagne
| Code | Effet |
|---|---|
| `descente` | sommes décroissantes (au sens large) de P1 à P6 |
| `arete` | aucune égalité de somme entre paliers voisins (strict) |
| `silence` | 0 indice pour ce scénario (les défaites n'en donnent pas) |
| `vent` | sens antihoraire |
| `rocher` | avant la donne, une carte des 12 hors jeu est posée face visible sur le palier indiqué ; elle compte dans les sommes |
| `brouillard` | la contrainte du palier indiqué est cachée jusqu'à la 6e carte posée |
| `eboulement` | 5 paliers seulement |
| `bivouac` | phase avant la pose : chaque joueur choisit une carte de sa main et la montre à tous (elle reste en main) |

## Campagne (calibrée)
Chaque montagne a une **famille vedette** (introduite ou approfondie), mais **chaque niveau mêle plusieurs familles** :
2 contraintes au niveau 1, 3 aux niveaux 2-3, 3-4 au niveau 4, qui ajoute en plus un modificateur. Les familles déjà vues reviennent
en appui dans les montagnes suivantes.
Valeurs calibrées au plafond omniscient (voir `docs/cordee-analyse.md`) : chaque scénario ≥ 20 % à 2, 3 et 4 joueurs, et au sein
d'une montagne le plafond moyen ne remonte jamais de plus de 10 points d'un niveau au suivant. Le plafond mesure la faisabilité
cartes visibles, pas la difficulté due à l'information cachée : les scénarios d'ordre, de couleurs, de parité, de joueurs ou à
brouillard/silence/bivouac peuvent rester à ~100 % de plafond. Seules les familles pilotées par les valeurs (sommes, proximité,
extrêmes) ont été resserrées.
Remplacement structurel : 12-4, `P3 samePrev` (contradictoire avec `arete`) devient `P2 sameCount P1`, le `rocher` passe de P4 à P1
et `color black` de P6 à P1. 10-2 et 11-2 (impossibles : un seul palier d'une carte au sommet plafonne les sommes) ne changent que
des valeurs (`count` 1 → 2 au sommet, ou `count` déplacé).

| # | Montagne (vedette) | Niv. 1 | Niv. 2 | Niv. 3 | Niv. 4 |
|---|---|---|---|---|---|
| 1 | Les Contreforts (bases, nombre) | aucune | P1 count 3 ; P5 hasColor white | P1 countMin 3 ; P2 sum 4..10 ; P4 color black | P2 colorMax white 1 ; P4 closest 12 ; P6 count 2 ; `arete` |
| 2 | Le Col des Sommes (sommes, proximité) | P1 sum 10..12 ; P4 count 2 | P2 color black ; P3 countMax 2 ; P6 sum 14..16 | P1 count 3 ; P1 closest 12 ; P5 hasColor white | P2 sum 11..13 ; P4 colorMax black 1 ; P5 sum 18..22 ; `silence` |
| 3 | Les Jumelles (couleurs) | P5 countMax 1 ; P6 color black | P1 hasColor black ; P2 sum 12..14 ; P5 color white | P1 order 1 ; P3 colorEven ; P6 color black | P1 color white ; P4 colorEven ; P6 closest 12 ; P6 colorMax white 1 ; `vent` |
| 4 | Le Pic du Premier Pas (ordre) | P2 color white ; P4 order 1 | P1 order 12 ; P3 parity even ; P6 count 2 | P2 order 6 ; P4 closest 15 ; P6 order 1 | P1 colorMax black 1 ; P3 order 1 ; P3 order 2 ; P5 order 12 ; `vent` |
| 5 | Le Glacier (valeurs, extrêmes) | P1 holdsMax ; P2 parity even | P1 minValue 11 ; P4 parity odd ; P6 holdsMin | P1 maxValue 5 ; P1 double ; P2 order 12 ; P5 parity even | P3 contains 12 ; P4 sumParity odd ; P6 parity odd ; `rocher` P1 |
| 6 | Les Compagnons (joueurs) | P1 count 1 ; P6 everyPlayer | P1 onePlayer ; P3 color black ; P4 everyPlayer | P3 closest 14 ; P5 everyPlayer ; P6 everyPlayer | P1 order 12 ; P3 onePlayer ; P6 everyPlayer ; `bivouac` |
| 7 | Les Miroirs (relations) | P3 samePrev ; P6 hasColor black | P2 sum 12..13 ; P4 order 1 ; P5 sameCount P1 | P2 samePrev ; P4 colorEven ; P6 samePrev | P1 parity odd ; P4 samePrev ; P6 sameCount P2 ; `brouillard` P4 |
| 8 | La Descente | P3 count 2 ; `descente` | P1 hasColor white ; P6 count 1 ; `descente` | P1 order 1 ; P3 closest 13 ; P6 sum 1..4 ; `descente` | P2 color white ; P3 samePrev ; P5 everyPlayer ; `descente` ; `silence` |
| 9 | Le Brouillard | P3 count 2 ; P5 color black ; `brouillard` P3 | P2 order 1 ; P5 parity odd ; `brouillard` P5 | P2 order 12 ; P4 closest 14 ; P6 color black ; `brouillard` P2 | P1 onePlayer ; P4 colorEven ; P6 holdsMax ; `brouillard` P4 ; `vent` |
| 10 | L'Éboulement | P1 count 1 ; `eboulement` | P5 count 2 ; P5 colorMax white 0 ; `eboulement` | P1 sum 1..4 ; P3 everyPlayer ; P5 parity even ; `eboulement` | P2 samePrev ; P4 double ; P5 order 12 ; `eboulement` ; `rocher` P3 |
| 11 | L'Arête | P2 hasColor black ; `arete` | P1 count 3 ; P4 parity even ; P6 count 2 ; `arete` | P2 sum 13..15 ; P2 holdsMax ; P4 order 1 ; `arete` | P1 color black ; P2 closest 14 ; P6 color white ; `arete` ; `bivouac` |
| 12 | Le Sommet | P1 order 1 ; P3 colorEven ; P5 closest 18 ; P6 order 12 | P2 sum 5..8 ; P4 double ; P6 colorMax black 1 ; `vent` | P1 parity even ; P3 samePrev ; P5 everyPlayer ; `brouillard` P5 ; `silence` | P1 count 1 ; P1 color black ; P2 colorMax white 1 ; P2 sameCount P1 ; `arete` ; `rocher` P1 |

Avec `eboulement`, les références de palier s'appliquent aux paliers P1 à P5.

## Approches considérées
- **A. Un salon = la campagne entière (retenue).** La progression (scénarios gagnés, scénario en cours, indices) vit dans l'état du jeu ;
  entre deux manches, on choisit un scénario débloqué (ou déjà gagné). Le salon vit tant qu'on y joue au moins tous les
  `PURGE_AFTER_DAYS` (7 par défaut, réglable). Seule option avec une vraie campagne sans toucher à la plateforme.
- B. Un salon = une manche, scénario choisi au lancement : plus simple, mais pas de progression.
- C. Options de partie et sauvegarde de campagne dans la plateforme : le plus propre, mais un chantier moteur/serveur à part.

## Décisions de construction
- Plugin `plugins-src/cordee` (id `cordee`, nom « Cordée », 2 à 4 joueurs), même structure que Ricochet et Murmures,
  vignette originale.
- **Logique d'une manche isolée** dans un module pur (donne, pose, vérification, révélation), réutilisé par `rules.ts` et par l'analyse.
  Les scénarios sont des **données** (un fichier), pas du code.
- Phases de l'état : `choix` (choisir le scénario) → `bivouac` si besoin → `pose` → `revelation` (les joueurs avancent la révélation
  par une action « suivant », pour que le suspense soit partagé) → `choix`.
- `playerView` : sa propre main ; pour les autres, le nombre de cartes ; sur le plateau, rang, poseur et faces visibles seulement ;
  la contrainte en `brouillard` masquée tant qu'elle l'est. Les 12 cartes hors jeu ne sont jamais envoyées.
- Une pose est **refusée** (avec sa raison) seulement si elle rend la manche perdue d'après les informations publiques :
  dépasser un `count`/`countMax`, laisser plus de paliers vides que de cartes restantes, casser un `order`/`onePlayer` déjà visible,
  jouer un indice sans indice. Tout ce qui dépend des valeurs cachées reste un pari : c'est la révélation qui tranche.
- `endIf` : seulement via « Terminer la campagne » ; gagnants = tous les joueurs si les 48 scénarios sont gagnés, sinon aucun (on peut continuer à rejouer après 48/48).
- `legalActions` exhaustif dans toutes les phases.

## Analyse et données pour l'IA
- **Plafond omniscient** : un solveur qui voit toutes les mains cherche, pour une donne et un scénario, s'il existe une suite de poses
  gagnante respectant l'ordre de jeu (choix du premier joueur inclus) et les contraintes. Indices et brouillard sans effet sur le plafond.
- **Bots équitables** : ils ne lisent que leur vue (main, plateau public, indices), jamais l'état complet que `simulate` leur transmet.
  Au moins une heuristique raisonnable ; d'autres pourront s'y ajouter.
- **Script d'analyse** (dans le plugin) : pour chaque scénario et chaque nombre de joueurs, N donnes seedées → tableau
  `scénario | joueurs | plafond % | bot % | écart`. Déterministe à seed égale.
- **Export** : une ligne JSONL par manche simulée (scénario, joueurs, seed, mains, poses, résultat), pour l'entraînement.
  Les parties humaines restent exportables par `export` du serveur (enregistrements rejouables de la campagne).
- Le calibrage de la campagne utilise ce script ; le tableau final des 48 scénarios est figé une fois les cibles atteintes.

## Laissé au constructeur
- Algorithme du solveur et de l'heuristique de bot, tant qu'ils sont corrects et assez rapides pour quelques milliers de donnes par scénario.
- Mise en page de l'UI (plateau vertical, pied en bas ; carte de campagne ; animation de révélation), en suivant `creer-un-jeu.md`
  (variables de thème, accessibilité, pas d'information portée par la couleur seule : noir/blanc aussi indiqués par un symbole).
- Choix du format exact de l'export JSONL.
