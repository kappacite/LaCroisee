# Sylve : éveiller les gardiens du bosquet (design)

## Intention
Un jeu de cartes et de dés compétitif pour 2 à 5 amis, joué en ligne sur La Croisée (vocal à côté). Chacun bâtit un moteur de
recrues qui s'éveillent sur les lancers de dés, gagne des Éclats, recrute, puis sacrifie des recrues pour éveiller des Gardiens.
Les règles viennent de l'utilisateur (docs/prochains/#3.txt, 2026-12-05) ; elles ne donnent que des exemples d'effets, le jeu
complet de cartes ci-dessous est composé pour ce projet à partir de ces exemples. Le thème est original : un bosquet enchanté.
Aucun nom, visuel ni texte d'un jeu existant.

## Objectifs, non-objectifs, anti-objectifs
- Objectifs : les règles appliquées par le jeu, le jeu de cartes complet (5 Foyers, 20 Gardiens, 100 recrues) en données,
  l'interface des maquettes validées (canevas https://claude.ai/artifact/MBCzoBsnftX9v8BHJzVvtV, page « #3 Sylve »).
- Non-objectifs : variantes « départ rapide » et « équipes » ; équilibrage fin par simulation (une simulation vérifie seulement
  que les parties se terminent) ; bots ; modification du moteur ou du serveur.
- Anti-objectifs : une fuite d'information cachée (Gardiens en main des autres, pioches) ; une carte qui s'éveille sans que le
  journal dise ce qu'elle a fait ; une partie bloquée sur un choix que l'interface ne demande pas clairement.

## Vocabulaire (thème → règle)
| Thème | Règle |
|---|---|
| Éclats d'ambre | Éclats (ressource, stock commun illimité) |
| Foyer | Carte de départ |
| Apprenti / Apprentie / Bête | Garçon / Fille / Animal |
| de l'Aube / du Crépuscule / sans affinité | Lumineux / Sombre / neutre |
| Gardien actif / passif (aura) | idem |
| Éveiller un Gardien | Invoquer |
| La clairière | Le Marché (5 cartes visibles) |
| Chronique | Journal |

## Règles
### Mise en place
- Chaque joueur : 5 Éclats, 1 Foyer tiré au hasard (à 2 joueurs : 2 Foyers différents), 3 Gardiens en main (cachés).
- La pioche des 100 recrues est mélangée ; 5 cartes forment la clairière. Pioche des Gardiens mélangée. Premier joueur au hasard.

### Tour
Le joueur actif fait chacune de ces actions au plus une fois, dans l'ordre de son choix ; le lancer est obligatoire avant de finir :
- **Lancer** : 2 dés, seul le total compte. Toutes les cartes en jeu dont le numéro est le total s'éveillent (Foyers et recrues de
  tous les joueurs ; Gardiens actifs seulement sur le lancer de leur propriétaire ; jamais la clairière). Ordre : le joueur actif
  d'abord, puis les autres dans le sens horaire ; pour un joueur : Foyer(s), Gardiens actifs, puis recrues dans l'ordre
  d'acquisition (décision de construction : pas de choix d'ordre). La liste des cartes éveillées est figée au lancer : une carte
  gagnée pendant la résolution ne s'éveille pas.
- **Recruter** : payer 3 Éclats pour prendre une carte de la clairière.
- **Éveiller** : défausser 3 de ses recrues (n'importe quels types), mettre en jeu un Gardien de sa main.
- Fin du tour : la clairière est complétée à 5 cartes depuis la pioche.

### Règles générales
- « Tu peux » : optionnel, l'interface le demande ; sinon obligatoire. Un choix de cible est demandé au propriétaire de la carte,
  même pendant le tour d'un autre ; s'il n'y a qu'une possibilité, elle s'applique seule.
- Voler un Éclat : à un joueur ou au stock, au choix. Voler une carte : seulement à un autre joueur, jamais à la clairière ; elle
  appartient au voleur. Les Foyers ne peuvent jamais être volés, défaussés ni sacrifiés.
- Défausses face visible ; une pioche épuisée est reformée en mélangeant sa défausse.
- Un joueur qui perd un Gardien éveillé en pioche un nouveau dans sa main.
- Précisions (décisions de conception) :
  - Chêne ancien : le tour en cours se termine (clairière complétée), puis le même joueur joue un tour complet de plus (auras de
    début de tour comprises, enchaînement possible). Pendant ce tour, les cartes des autres ne s'éveillent pas, mais leurs auras
    passives (Pierre levée, Roi des corbeaux…) s'appliquent.
  - La liste figée au lancer est une liste (carte, propriétaire) : avant d'éveiller une carte, on vérifie qu'elle est toujours en
    jeu chez ce propriétaire, sinon elle est sautée.
  - Les conditions « tu possèdes… » comptent la carte elle-même et sont évaluées avant son propre gain ; Braconnier choisit ses
    victimes au début de son effet.
  - Voler à un joueur suppose qu'il en ait : un joueur à 0 Éclat n'est pas proposé (le stock l'est toujours). Loup alpha : +1
    pris à la même source, par victime.
  - Source claire bloque tout ce que les autres lui prennent ou lui font perdre : vols d'Éclats, de recrues et de Gardiens, la
    Sorcière des ronces, et les défausses (Hibou, Envoûteuse).
  - Seule l'action Recruter compte comme « recruter » (Lanterne des fées, Roi des corbeaux) ; Colporteur coûte toujours 2.
  - Pioche des Gardiens vide : un joueur qui devrait en piocher un n'en reçoit pas (cas rare, à 5 joueurs avec des Larrons).
- Victoire immédiate, vérifiée après chaque effet, même pendant le tour d'un autre : 3 Gardiens éveillés ou plus et 10 Éclats ou
  plus. Si deux joueurs y arrivent par le même effet, le joueur actif passe en premier, puis le sens horaire.

## Le jeu de cartes (composé pour ce projet)
### Foyers (5)
| Nom | Numéros | Effet |
|---|---|---|
| Foyer des Cendres | 6, 8 | +1 |
| Foyer de la Source | 5, 9 | +1 ; +1 de plus si tu as 3 Éclats ou moins |
| Foyer des Ronces | 4, 10 | +2 |
| Foyer du Vallon | 3, 11 | +2 |
| Foyer des Étoiles | 7, 12 | +1 |

### Recrues (100)
Bêtes (32, sans affinité) :
| Nom | N° | Ex. | Effet |
|---|---|---|---|
| Renarde fidèle | 3 | 4 | +2 si tu as au moins 1 Apprenti ou Apprentie |
| Lapin des fougères | 6 | 5 | +1 |
| Blaireau | 4 | 3 | +2 si tu as 3 Éclats ou moins |
| Écureuil prévoyant | 8 | 4 | +1 par Bête que tu possèdes (3 au plus) |
| Loup gris | 7 | 3 | vole 1 Éclat si tu possèdes au moins 2 Bêtes |
| Hérisson | 9 | 3 | +1 |
| Hibou querelleur | 10 | 3 | tu peux défausser cette carte pour défausser jusqu'à 2 recrues adverses |
| Vieux sanglier | 11 | 3 | tu peux défausser une de tes Bêtes pour gagner 6 |
| Ourse | 2 | 2 | +5 |
| Corbeau | 12 | 2 | prends gratuitement une carte de la clairière |

Apprentis (34) — Aube 12, Crépuscule 12, sans affinité 10 :
| Nom | Affinité | N° | Ex. | Effet |
|---|---|---|---|---|
| Porteur d'aube | Aube | 5 | 4 | +1 ; chaque autre joueur qui a une recrue de l'Aube gagne 1 |
| Veilleur | Aube | 6 | 4 | +2 si tu as au moins 2 recrues de l'Aube |
| Guérisseur | Aube | 8 | 4 | +1 ; +1 de plus si tu n'as aucune recrue du Crépuscule |
| Rôdeur | Crépuscule | 9 | 3 | vole une recrue à un joueur qui en a au moins 3 |
| Braconnier | Crépuscule | 10 | 3 | vole 1 Éclat à chaque joueur qui en a plus que toi |
| Ombre du sentier | Crépuscule | 5 | 4 | +1 par recrue du Crépuscule que tu possèdes (3 au plus) |
| Larron des ombres | Crépuscule | 11 | 2 | vole un Gardien éveillé à un joueur qui en a au moins 2 |
| Bûcheron | — | 6 | 4 | +1 |
| Jardinier | — | 4 | 3 | +1 par Bête que tu possèdes (2 au plus) |
| Colporteur | — | 8 | 3 | tu peux payer 2 Éclats pour prendre une carte de la clairière |

Apprenties (34) — Aube 12, Crépuscule 12, sans affinité 10 :
| Nom | Affinité | N° | Ex. | Effet |
|---|---|---|---|---|
| Fileuse d'aube | Aube | 8 | 4 | +1 ; chaque autre joueur qui a une recrue de l'Aube gagne 1 |
| Herboriste | Aube | 3 | 4 | +2 |
| Éclaireuse | Aube | 9 | 4 | +2 si tu as au moins 1 Apprenti |
| Chapardeuse | Crépuscule | 7 | 4 | vole 1 Éclat à un joueur de ton choix |
| Sorcière des ronces | Crépuscule | 6 | 3 | chaque autre joueur qui a au moins 5 Éclats t'en donne 1 |
| Tisseuse d'ombre | Crépuscule | 4 | 3 | tu peux défausser une de tes recrues pour voler 2 Éclats |
| Envoûteuse | Crépuscule | 10 | 2 | défausse une recrue d'un joueur de ton choix |
| Cueilleuse | — | 4 | 3 | révèle la 1re carte de la pioche ; si c'est une Bête, prends-la (sinon elle y reste, visible) |
| Meunière | — | 5 | 4 | +1 |
| Conteuse | — | 9 | 3 | +1 par Apprentie que tu possèdes (3 au plus) |

### Gardiens (20)
Actifs (sur le lancer de leur propriétaire) :
| Nom | N° | Effet |
|---|---|---|
| Chêne ancien | 12 | rejoue un tour complet ; pendant ce tour, seules tes cartes s'éveillent |
| Grand cerf | 8 | +1 par Bête que tu possèdes |
| Ours des cavernes | 2 | +6 |
| Dame du lac | 6 | +1 par Apprentie que tu possèdes |
| Faucon solaire | 5 | +1 par recrue de l'Aube que tu possèdes |
| Chouette des brumes | 9 | +1 par recrue du Crépuscule que tu possèdes |
| Lynx d'argent | 7 | vole 2 Éclats (un vol de 2) |
| Gardienne des sources | 4 | prends gratuitement une carte de la clairière |
| Héron cendré | 10 | +3 |
| Serpent de mousse | 3 | vole une recrue à un joueur de ton choix |

Passifs (aura permanente, à chaque tour de tous) :
| Nom | Effet |
|---|---|
| Source claire | les autres ne peuvent ni te voler ni te faire défausser |
| Saule pleureur | les autres doivent sacrifier 4 recrues au lieu de 3 pour éveiller |
| Vieille tortue | tu éveilles un Gardien en sacrifiant 2 recrues au lieu de 3 |
| Lanterne des fées | recruter te coûte 2 Éclats au lieu de 3 |
| Roi des corbeaux | quand un autre joueur recrute, tu gagnes 1 Éclat |
| Pierre levée | à chaque lancer de 7, de n'importe quel joueur, tu gagnes 1 Éclat |
| Tisserande d'étoiles | au début de ton tour, tu gagnes 1 Éclat |
| Mère des abeilles | chaque fois que ton Foyer s'éveille, +1 de plus |
| Loup alpha | quand tu voles des Éclats, tu en voles 1 de plus |
| Gel des cimes | les Foyers des autres rapportent 1 Éclat de moins |
Cumul : Saule pleureur et Vieille tortue s'ajoutent (4 − 1 = 3, jamais moins de 1) ; les auras s'appliquent dans l'ordre du texte.

## Approches considérées
- **A. Jeu complet en données + moteur d'effets à vocabulaire fermé (retenue).** Chaque effet est une petite structure (gain,
  condition, vol, défausse, prise à la clairière…) : testable, et l'UI peut décrire chaque effet.
- B. Une fonction par carte : plus libre mais difficile à décrire dans l'interface et à tester systématiquement.
- C. Seulement les cartes d'exemple : trop peu pour un vrai moteur de jeu.

## Décisions de construction
- Plugin `plugins-src/sylve` (id `sylve`, nom « Sylve », 2 à 5 joueurs, ~40 min, tags des, cartes, moteur), même structure que
  Caravane : `src/cards.ts` (les cartes en données), `src/core.ts` (pur : lancer, éveil, effets, auras), `src/rules.ts`
  (`defineGame`, vérification unique pour `apply`, `legalActions`, actifs), `ui/` (vanilla TS + CSS, polices Fraunces et Figtree
  en woff2), vignette originale.
- `playerView` : sa main de Gardiens ; pour chacun Éclats, Foyer(s), recrues en jeu, Gardiens éveillés, nombre de Gardiens en main ;
  clairière, tailles des pioches, défausses ; dernier lancer ; file des éveils en cours et choix en attente (qui) ; journal.
- Simulation de test : des parties aléatoires de 2 à 5 joueurs se terminent toutes (victoire ou limite de tours de sécurité
  signalée comme échec du test).
- Interface : écrans du canevas (tour, éveil d'un Gardien) + choix de cible, résolution pas à pas des éveils, fin de partie, dans
  la même direction artistique. Type par icône, affinité par couleur ET astre.

## Laissé au constructeur
- Format interne de l'état, des effets et des actions ; découpage des modules UI.
- Illustrations simples au trait des cartes (une par nom), mise en page des écrans non dessinés.
- Formulation exacte des refus et du journal.
