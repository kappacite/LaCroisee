# Caravane : jeu de plis coopératif (design)

## Intention
Un jeu de plis coopératif pour 2 à 5 amis, joué en ligne sur La Croisée (vocal à côté). Tout le monde gagne ou perd ensemble :
il ne s'agit pas de faire des plis, mais de faire remporter à chacun les cartes qu'il s'est engagé à livrer, en parlant le moins
possible. Les règles et la campagne de 50 missions viennent de l'utilisateur (texte de référence du 2026-12-05). Le thème est
original : une caravane qui traverse le désert de nuit. Aucun nom, visuel ni texte d'un jeu existant.

## Objectifs, non-objectifs, anti-objectifs
- Objectifs : les règles ci-dessous appliquées par le jeu, la campagne de 50 étapes avec compteur de tentatives, l'interface
  des maquettes validées (canevas https://claude.ai/artifact/HF127gyHbB13R1Jn324PFY).
- Non-objectifs : bots, solveur, outil d'analyse ou export spécifique (la campagne n'est pas à calibrer ; les parties restent
  exportables par le serveur) ; modification du moteur ou du serveur ; chrono.
- Anti-objectifs : une fuite d'information cachée (mains des autres, cartes cachées du voyageur fantôme, dans la vue, les
  erreurs ou les libellés) ; une étape perdue pour une règle que l'interface n'a pas rendue visible ; une action refusée sans
  raison lisible.

## Vocabulaire (thème → règle)
| Thème | Règle |
|---|---|
| Étape 1 à 50, 5 régions de 10 | Mission |
| Safran, Indigo, Thé, Sel (1 à 9) | Couleurs A, B, C, D |
| Étoile 1 à 4 | Atout |
| Chef de caravane | Chef (tient l'Étoile 4) |
| Contrat | Tâche |
| Sceau de cire 1–5, de cuivre › à ››››, de nuit Ω | Jetons d'ordre absolu, relatif, dernière |
| Lanterne (haut / milieu / bas) | Jeton de communication (plus forte / seule / plus faible) |
| Vent de sable (lanterne voilée) | Zone morte |
| Feu de détresse | Signal de détresse |
| Voyageur souffrant | Joueur indisposé |
| Voyageur fantôme | Joueur virtuel (2 joueurs) |

Régions : I Les Portes du Désert (1–10), II Les Puits de Sel (11–20), III La Mer de Dunes (21–30), IV Le Plateau des Vents
(31–40), V L'Oasis d'Ambre (41–50). Les mots « pli », « couleur demandée », « couper », « défausser » restent ceux des jeux de cartes.

## Règles d'une étape
### Mise en place
- 40 cartes : 4 marchandises × 1–9, 4 étoiles 1–4. Mélange seedé (`ctx.random`), distribution dans l'ordre des sièges en
  partant d'un siège tiré au hasard :
  - 3 joueurs : 13 chacun, le premier servi en reçoit 14 (il gardera une carte non jouée ; 13 plis) ;
  - 4 joueurs : 10 chacun (10 plis) ; 5 joueurs : 8 chacun (8 plis) ;
  - 2 joueurs : 13 chacun ; les 14 autres forment le voyageur fantôme, 7 piles de 2 (dessous caché, dessus visible). 13 plis.
- Ordre de jeu = ordre des sièges du salon (sens horaire). À 2 joueurs, le fantôme joue après le second humain.
- Chef = qui tient l'Étoile 4. Si le fantôme la tient (carte visible ou cachée), un des deux humains est tiré au hasard.
- Les contrats de l'étape sont tirés au hasard parmi les 36 (une par carte de marchandise), puis les sceaux de l'étape leur sont
  posés dans l'ordre du tirage (1er contrat tiré → 1er sceau listé, etc.).

### Phases (dans l'ordre)
1. **Désignation** (si la règle l'exige) : le chef désigne le voyageur souffrant (n'importe quel joueur sauf lui, fantôme compris)
   et/ou, à l'étape 24, le voyageur qui doit remporter le premier et le dernier pli (n'importe qui, lui et le fantôme compris).
2. **Répartition** :
   - libre : le chef choisit un contrat, puis chacun à son tour dans le sens horaire, jusqu'à épuisement. Personne ne passe.
     Le voyageur souffrant et, à l'étape 19, le chef sont sautés. Le chef choisit à la place du fantôme quand c'est son tour.
   - décision du chef : pour chaque contrat, le chef le désigne, chaque autre joueur humain répond oui ou non (« je peux le
     prendre »), réponses visibles de tous, puis le chef l'attribue à qui il veut (souffrant exclu ; à l'étape 19 pas à lui).
3. **Avant le premier pli** (fenêtre ouverte) : feu de détresse possible (voir plus bas) et lanternes possibles.
4. **Plis** : le chef entame le premier pli, le gagnant entame le suivant.
5. **Fin d'étape** : réussite ou échec, avec la raison ; puis retour à la route.

### Un pli
- Celui qui entame joue n'importe quelle carte. Ensuite chacun doit fournir la couleur demandée s'il le peut (étoile demandée →
  étoile obligatoire si on en a), sinon il joue ce qu'il veut. Le jeu refuse une carte qui ne respecte pas cette obligation.
- Gagnant : la plus forte étoile s'il y en a, sinon la plus forte de la couleur demandée.
- Le pli est ramassé face cachée ; seul le dernier pli ramassé reste consultable par tous.
- Fantôme : le chef joue à sa place ; seules ses cartes visibles sont jouables (l'obligation de fournir ne porte que sur elles) ;
  la carte cachée dessous se retourne quand on joue celle du dessus.

### Contrats, réussite, échec
- Un contrat est livré quand son propriétaire remporte le pli qui contient sa carte, quel que soit celui qui l'a jouée.
- Échec immédiat, avec raison affichée, si à la fin d'un pli :
  - un joueur remporte la carte du contrat d'un autre ;
  - un sceau est contredit : cire n livré autrement qu'en n-ième livraison ; cuivre livré avant un cuivre de rang inférieur ;
    nuit livré alors qu'un autre contrat reste à livrer, ou un autre contrat livré après lui ; deux sceaux contradictoires livrés
    dans le même pli (ex. 1 et 2) ;
  - une règle spéciale est violée (catalogue ci-dessous) ;
  - un échec certain est détecté : plus assez de plis pour une règle de plis (« au moins un pli chacun », « exactement 2 »…), ou un
    contrat dont la carte ne peut plus être remportée par son propriétaire (cas sûrs uniquement : carte déjà dans un pli).
- Réussite dès que tous les contrats sont livrés **et** que toutes les règles de plis sont déjà satisfaites ; sinon on continue
  (ex. étape 24 : jusqu'au dernier pli ; « au moins un pli chacun » : jusqu'à ce que chacun en ait un). Les plis restants ne sont
  pas joués.
- Si la dernière main est jouée sans réussite : échec (« plis épuisés »).

### Lanterne (communication)
- Une par joueur humain et par étape ; le fantôme n'en a pas.
- Fenêtre : entre la fin de la répartition et la première carte du premier pli, puis entre deux plis, tant que la première carte
  du pli suivant n'est pas posée. Le joueur qui doit entamer peut jouer quand il veut : poser sa carte ferme la fenêtre.
- On montre une carte de marchandise de sa main (jamais une étoile) avec une position vraie à cet instant : haut = sa plus forte
  de cette couleur, bas = sa plus faible, milieu = sa seule. Si la carte est la seule de sa couleur, seule « milieu » est
  proposée et acceptée (choix de conception : haut/bas seraient vrais mais trompeurs).
- Vent de sable : la carte est montrée sans position.
- Communication retardée « aucune lanterne avant le pli N » : lanterne permise seulement quand le prochain pli est le N-ième ou après.
- La carte reste en main, exposée à tous, jusqu'à ce qu'elle soit jouée.

### Feu de détresse
- Possible après la répartition, avant toute lanterne et avant la première carte ; interdit à l'étape 50.
- Un joueur le propose avec un sens (gauche ou droite) ; tous les humains doivent accepter (un refus l'annule ; on peut reproposer).
- Accepté : chaque humain choisit secrètement une carte non-étoile de sa main ; quand tous ont choisi, chacun reçoit celle de son
  voisin dans le sens choisi. Le fantôme ne participe pas (à 2 joueurs, les deux humains s'échangent une carte). Une seule fois
  par étape. Compte une tentative de plus.

### Règles spéciales (catalogue, données de la campagne)
| Code | Sens | Contrôle |
|---|---|---|
| `souffrant` | le chef désigne un voyageur qui ne prend aucun contrat et ne remporte aucun pli | pli remporté par lui → échec |
| `silenceAvant n` | aucune lanterne avant le pli n | lanterne refusée |
| `ventDeSable` | lanterne sans position | — |
| `chefDecide` | répartition par décision du chef | phase dédiée |
| `chacunUnPli` | chaque joueur (fantôme compris) remporte au moins un pli | échec si impossible ; réussite seulement une fois satisfaite |
| `chefAuPlusUn` | le chef remporte au plus un pli | 2e pli du chef → échec |
| `premierParEtoile` | le premier pli est remporté par une étoile | échec sinon |
| `pasGagnant v…` | aucun pli remporté par une carte listée (tous les 9 ; Étoile 1 et 2) | échec |
| `chefSansRien` | le chef ne prend aucun contrat et ne remporte aucun pli | sauté à la répartition ; pli → échec |
| `equilibre` | écart ≤ 1 contrat entre joueurs | garanti par la répartition à tour de rôle ; vérifié en fin de répartition |
| `premierEtDernier` | un voyageur désigné par le chef remporte le premier et le dernier pli | échec sinon ; joué jusqu'au dernier pli |
| `aucuneLivraisonAvant n` | aucun contrat livré pendant les n premiers plis | carte de contrat dans un de ces plis → échec |
| `chefExactement n` | le chef remporte exactement n plis | échec si dépassé ou plus atteignable ; réussite seulement à n |
| `sansFeu` | feu de détresse interdit | action refusée |

### Campagne
Les 50 étapes du texte de référence, codées en données (`nb contrats`, `sceaux`, `règles`) :
1: 1 · 2: 2 · 3: 2 [1,2] · 4: 3 · 5: 3 [›,››] · 6: 2 souffrant · 7: 3 [Ω] · 8: 3 silenceAvant 3 · 9: 4 · 10: 3 chacunUnPli ·
11: 4 [1,2,3] · 12: 4 chefDecide · 13: 3 premierParEtoile · 14: 4 [›,››,›››] · 15: 4 ventDeSable · 16: 2 pasGagnant tous les 9 ·
17: 4 [1,Ω] · 18: 5 · 19: 3 chefSansRien · 20: 4 [1,2,›,››] ·
21: 5 [1,2] · 22: 4 equilibre · 23: 5 [›…››››] · 24: 1 premierEtDernier · 25: 5 silenceAvant 4 · 26: 4 [1,2,3,4] · 27: 5 ventDeSable ·
28: 4 aucuneLivraisonAvant 3 · 29: 6 · 30: 5 [1,2,3,Ω] ·
31: 6 [›…››››] · 32: 5 chefDecide, silenceAvant 2 · 33: 4 chacunUnPli, chefAuPlusUn · 34: 6 [1,2] · 35: 3 souffrant, ventDeSable ·
36: 6 [Ω] · 37: 7 · 38: 5 pasGagnant Étoile 1 et 2 · 39: 6 [1…5] · 40: 6 ventDeSable, chefDecide ·
41: 7 [1,2,›,››] · 42: 5 chefExactement 2 · 43: 7 silenceAvant 3 · 44: 8 · 45: 6 [Ω] aucuneLivraisonAvant 2 ·
46: 7 [›…››››,Ω] · 47: 8 [1,2,3] · 48: 7 souffrant, ventDeSable · 49: 9 · 50: 10 [1,Ω] ventDeSable, sansFeu.

- Un salon = toute la campagne (approche retenue pour Cordée). Étape n+1 débloquée quand n est gagnée ; une étape gagnée se rejoue.
- Tentatives par étape : +1 à chaque lancement, +1 si le feu de détresse est allumé. Affichées sur la route et en fin d'étape.
- « Terminer la campagne » clôt le salon (`endIf`) ; gagnants = tous si les 50 étapes sont gagnées, sinon aucun.

## Approches considérées
- **A. Un salon = la campagne, règles appliquées par le jeu (retenue).** Comme Cordée : progression dans l'état, aucune
  modification de la plateforme.
- B. Un salon = une étape choisie au lancement : pas de progression ni de tentatives.
- C. Règles à l'honneur (le jeu ne vérifie que le pli) : plus simple, mais les échecs « règle oubliée » deviennent possibles,
  contraire aux anti-objectifs.

## Décisions de construction
- Plugin `plugins-src/caravane` (id `caravane`, nom « Caravane », 2 à 5 joueurs, ~30 min), même structure que Cordée :
  `src/core.ts` (pur : donne, pli, vérifications, lanterne), `src/missions.ts` (les 50 étapes en données), `src/rules.ts`
  (`defineGame`, phases, `playerView`, `legalActions` exhaustif), `ui/` (vanilla TS + CSS, polices woff2 embarquées), vignette originale.
- `playerView` : sa main ; pour les autres, le nombre de cartes et la carte exposée par lanterne ; fantôme : cartes visibles et
  nombre de piles, jamais les cartes cachées ; contrats et sceaux de tous ; pli en cours ; dernier pli ramassé ; plis gagnés par
  joueur ; journal ; votes du feu (sans les cartes choisies) ; raison d'échec. Aucune carte cachée dans les messages d'erreur.
- Actions refusées avec une raison en français (« Tu dois fournir Indigo. »).
- Interface : écrans du canevas (route, répartition, pli, lanterne, réussite, échec) + désignation, décision du chef, feu de
  détresse et voyageur fantôme dessinés dans la même direction artistique. Pas d'information portée par la couleur seule
  (symbole par marchandise, forme par voyageur).

## Laissé au constructeur
- Format interne de l'état et des actions, découpage fin des modules UI.
- Mise en page exacte de la désignation, de la décision du chef, du feu de détresse et du fantôme, dans la DA du canevas.
- Formulation exacte des raisons d'échec et des refus.
