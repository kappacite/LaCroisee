# Masques : bluff et placement au bal du palais (design)

## Intention
Un jeu de cartes de bluff et de placement pour 2 à 5 amis, joué en ligne sur La Croisée (vocal à côté). Chacun mène une maison
noble et pose ses invités masqués dans un cortège commun ; laisser un invité masqué lui fait gagner de la Faveur, le démasquer
l'encaisse et déclenche son action. Les règles viennent de l'utilisateur (docs/prochains/#2.txt, 2026-12-05). Le thème est
original : un bal masqué au palais. Aucun nom, visuel ni texte d'un jeu existant.

## Objectifs, non-objectifs, anti-objectifs
- Objectifs : les règles appliquées par le jeu (6 manches, 10 personnages, variante à 2 joueurs), l'interface des maquettes
  validées (canevas https://claude.ai/artifact/MBCzoBsnftX9v8BHJzVvtV, page « #2 Masques »).
- Non-objectifs : bots ; modification du moteur ou du serveur ; chrono.
- Anti-objectifs : une fuite d'information cachée (identité d'un invité masqué, main, cartes laissées au vestiaire) dans la vue,
  les erreurs, le journal ou les cibles proposées ; une résolution bloquée sans que l'interface dise qui doit décider ; une action
  refusée sans raison lisible.

## Vocabulaire (thème → règle)
| Thème | Règle |
|---|---|
| Maison (Émeraude, Saphir, Rubis, Ambre, Améthyste) | Famille (couleur) |
| Invité masqué / démasqué | Carte face cachée / révélée |
| Cortège | File |
| Faveur | Prestige |
| Quitter le bal | Se défausser |
| Vestiaire | Les 3 cartes retirées au départ |
| Gazette du bal | Journal |

Personnages : Duelliste (Tireur), Garde, Espionne (Informateur), Prétendant, Comtesse (Noble), Comédien (Imitateur),
Poison (Exécution), Décret (Édit), Traquenard (Piège), Complot (Machination).

## Règles
### Mise en place
- Chaque maison a ses 10 invités ; 3 sont tirés au hasard (`ctx.random`) et mis au vestiaire, invisibles de tous, y compris du
  propriétaire ; les 7 autres en main. Chaque joueur commence avec 1 Faveur. Premier joueur tiré au hasard.

### Manche (6 manches)
**Placement** : à partir du premier joueur, dans le sens horaire, chacun pose 1 invité masqué :
- la toute première carte de la partie va au centre ; ensuite à l'un des deux bouts du cortège, jamais entre deux cartes ;
- dès la manche 2, on peut aussi poser par-dessus un de ses propres invités du cortège (masqué ou non) : cela forme une pile.
- Dans une pile seule la carte du dessus existe : les cartes recouvertes ne peuvent être ni ciblées, ni révélées, ni recevoir de
  Faveur, et ne déclenchent rien ; leur Faveur reste dessus ; elles redeviennent actives quand le dessus quitte le cortège.

**Résolution** : on parcourt le cortège de gauche à droite ; pour chaque carte du dessus :
- masquée : son propriétaire choisit « laisser masqué » (+1 Faveur posée dessus) ou « démasquer » (il prend la Faveur posée
  dessus, sauf exceptions, puis applique obligatoirement l'action) ;
- déjà démasquée (manche précédente) : son action s'applique de nouveau, obligatoirement.
- Les actions sont obligatoires : une élimination élimine, même si la seule cible est de sa maison, voire elle-même.
- Éliminer rapporte 1 Faveur à celui qui élimine ; la carte éliminée part face visible devant son propriétaire, sa Faveur perdue.
- Une carte qui quitte le cortège avant son tour n'est pas résolue. Une carte est résolue au plus une fois par manche. Prochaine
  carte résolue : la carte du dessus la plus à gauche, non encore résolue cette manche, dont la position est au moins celle de la
  dernière carte résolue (positions mesurées après son action). Ainsi une carte découverte à la place de la carte qui vient de
  partir est résolue juste après ; une carte déplacée derrière le curseur ne l'est pas cette manche, devant elle l'est.
- Fin de résolution : le marqueur de premier joueur passe au joueur de gauche (suivant dans l'ordre des sièges).

### Personnages (précisions)
- Duelliste : élimine la première ou la dernière carte (du dessus) du cortège, au choix (lui-même compris s'il est à un bout).
- S'éliminer soi-même rapporte quand même 1 Faveur (texte source : éliminer rapporte 1).
- Garde : élimine une carte voisine.
- Espionne : vole 1 Faveur (devant lui) au propriétaire d'une carte voisine, au choix parmi les voisins.
- Prétendant : +2 s'il n'y a aucune autre carte démasquée nommée Prétendant dans le cortège (dessus des piles).
- Comtesse : +1, plus 1 par carte voisine de sa propre maison.
- Comédien : copie l'action (pas le nom) d'une carte démasquée voisine, au choix, jamais celle d'un autre Comédien ; aucune :
  rien. L'action copiée s'applique depuis la place, les voisins et la maison du Comédien. Il copie tout le texte de
  l'action (« puis quitte le bal » compris) ; copier le Complot lui rapporte une seconde fois la Faveur qu'il vient d'encaisser,
  puis il part ; copier le Traquenard : +1 puis il part ; copier le Prétendant : la condition porte sur les Comédiens.
- Poison : élimine n'importe quelle carte du dessus, elle-même comprise (texte source), puis quitte le bal.
- Décret : déplace une autre carte du dessus (seule, sans sa pile) n'importe où dans le cortège (bouts ou entre deux cartes),
  puis quitte le bal.
- Traquenard : éliminé alors qu'il est masqué → la carte qui l'a ciblé quitte le bal, son propriétaire à lui gagne 4, le
  Traquenard part aussi ; l'éliminateur ne gagne rien. Vaut aussi si l'éliminateur est de la même maison (à 3 joueurs et plus)
  et si c'est un Comédien ou un Poison (qui part de toute façon). Démasqué par son propriétaire → +1, sa Faveur est perdue, il part.
- Complot : démasqué → rapporte le double de la Faveur posée dessus (2× au total), puis part.

### Fin de partie
- Après la 6e manche (chacun a posé 6 cartes ; la 7e en main n'est jamais jouée), le plus de Faveur (devant soi) gagne.
  Égalité : le plus de cartes dans le cortège (piles comprises) ; encore égalité : victoire partagée.

### Variante à 2 joueurs (appliquée automatiquement à 2)
- Chaque joueur mène deux maisons. Interprétation retenue du texte : pour chaque maison, 3 cartes au vestiaire, les 7 autres
  forment une pioche personnelle face cachée ; main de départ 2 cartes de chaque maison ; à chaque placement on pose une carte de
  chaque maison ; après chaque résolution on pioche 1 carte de chaque maison (soit 2). Ainsi 6 cartes posées par maison et la 7e
  jamais jouée, comme à plusieurs.
- Une pile ne mélange jamais deux maisons. La Faveur est au joueur, pas à la maison.
- Les deux maisons d'un même joueur sont adverses l'une pour l'autre (la Comtesse ne compte que sa maison ; l'Espionne qui vise
  sa propre autre maison ne vole rien), sauf pour le Traquenard : éliminé par l'autre maison de son joueur, il part sans aucun
  effet et l'éliminateur ne gagne rien.

## Approches considérées
- **A. Règles appliquées par le jeu, décisions demandées au propriétaire de chaque carte (retenue).**
- B. Résolution entièrement automatique pour les cartes démasquées sans choix : retenue en complément (aucune question quand il
  n'y a qu'une cible possible), pas comme approche entière.
- C. Jouer à 3–5 seulement : plus simple mais perd la variante à 2 demandée.

## Décisions de construction
- Plugin `plugins-src/masques` (id `masques`, nom « Masques », 2 à 5 joueurs, ~30 min, tags bluff, cartes), même structure que
  Caravane : `src/core.ts` (pur : cortège, piles, actions des personnages), `src/rules.ts` (`defineGame`, vérification unique pour
  `apply`, `legalActions` et actifs), `ui/` (vanilla TS + CSS, polices Cinzel et Manrope en woff2), vignette originale.
- `playerView` : sa main (et à 2 ses pioches : nombres) ; le cortège avec, pour chaque carte du dessus, maison, masquée ou non,
  nom seulement si démasquée (ou si c'est la sienne), Faveur posée, hauteur de pile ; Faveur de chacun ; cartes éliminées
  (visibles) ; manche, phase, premier joueur, curseur de résolution ; décision en attente (qui) ; journal. Jamais l'identité d'un
  invité masqué d'un autre, ni le vestiaire.
- Une décision n'est demandée que s'il y a un vrai choix ; sinon elle s'applique seule et le journal la raconte.
- Interface : écrans du canevas (placement, résolution) + choix de cible (cartes visables cerclées d'or), fin de partie,
  dans la même direction artistique. Maisons distinguées par couleur ET emblème.

## Laissé au constructeur
- Format interne de l'état et des actions, découpage des modules UI.
- Défilement du cortège quand il dépasse la largeur, mise en page des écrans non dessinés.
- Formulation exacte des refus et du journal.
