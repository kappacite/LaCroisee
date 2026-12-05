# Zénith : course de montgolfières aux dés (design)

## Intention
Un jeu de dés et de cartes compétitif pour 2 à 6 amis, joué en ligne sur La Croisée (vocal à côté). Chacun cherche à se
débarrasser de tous ses dés le premier ; moins on en a, plus il est dur de faire les bons symboles. Les règles viennent de
l'utilisateur (docs/prochains/#1.txt, 2026-12-05). Le thème est original : une course de montgolfières à l'aube, les dés sont
des sacs de lest. Aucun nom, visuel ni texte d'un jeu existant.

## Objectifs, non-objectifs, anti-objectifs
- Objectifs : la règle de base appliquée par le jeu (24 dés, 36 cartes, 4 dés et 3 cartes au départ), l'interface des maquettes
  validées (canevas https://claude.ai/artifact/MBCzoBsnftX9v8BHJzVvtV, page « #1 Zénith »).
- Non-objectifs : les variantes (nombre de dés de départ, équipes, tournoi) — la plateforme n'a pas d'options de partie ; bots ;
  modification du moteur ou du serveur ; chrono.
- Anti-objectifs : une fuite d'information cachée (mains des autres, carte piochée à l'aveugle) dans la vue, les erreurs ou le
  journal ; un tour bloqué parce qu'un joueur visé doit choisir sans que l'interface le lui demande clairement ; une action
  refusée sans raison lisible.

## Vocabulaire (thème → règle)
| Thème | Règle |
|---|---|
| Ballon, sac de lest | Joueur, dé |
| Soleil (3 faces) | ★ : paie les cartes |
| Courrier (1 face) | ▢ : pioche 1 carte |
| Corde (1 face) | ➜ : donne ce dé |
| Nuage (1 face) | face vide |
| Atteindre le zénith | Gagner (plus aucun dé) |
| Carnet de bord | Journal |

Cartes (coût en Soleils, 3 exemplaires chacune) : Calme plat (0, passe ton tour), Vent tournant (0, rejoue et inverse),
Courrier express (1, pioche 3), Bourrasque (1, une seule carte), Larguer un sac (1, retire 1 dé), Grappin (1, vol de carte),
Troc (2, échange de mains), Tempête (2, deux cartes max), Alizé (2, tourner les cartes), Tourbillon (2, tourner les dés),
Abordage (3, échange de dés), Grand largage (3, retire 2 dés).

## Règles
### Mise en place
- Chaque joueur reçoit 4 dés et 3 cartes (pioche mélangée par `ctx.random`). Le reste forme la pioche ; défausse vide.
- Premier joueur : tout le monde lance ses dés automatiquement ; le plus de Soleils commence ; les ex æquo relancent entre eux
  jusqu'à départage. Le journal montre ces lancers. Sens horaire (ordre des sièges).

### Tour (dans cet ordre)
1. **Début** : si le joueur a des Calme plat posés devant lui, on en défausse un et il saute ce tour (journal).
2. **Lancer** (action du joueur) : tous ses dés ; les résultats sont publics.
3. **Piocher** : automatiquement, 1 carte par Courrier.
4. **Donner** : chaque Corde doit être donnée à un adversaire au choix (un choix par dé, répartition libre) ; obligatoire.
5. **Jouer une carte** (facultatif) : au plus 1 carte, coût ≤ Soleils de ce lancer (coût 0 toujours jouable). Effet immédiat,
   puis défausse face visible. Jouer une carte termine le tour ; sinon « Terminer le tour ».
- Victoire : dès qu'un joueur n'a plus de dés, à n'importe quel moment (y compris en donnant son dernier dé, ou pendant le tour
  d'un autre), il gagne immédiatement et la partie s'arrête. Si l'effet d'une carte en fait plusieurs à la fois, le joueur actif
  passe en premier, puis l'ordre du sens de jeu.

### Effets des cartes (précisions)
- Calme plat : posé devant un adversaire ; s'empile (un tour sauté par carte). Visible de tous.
- Vent tournant : le sens s'inverse, et le joueur rejoue un tour complet juste après (lancer, piocher, donner, jouer).
- Courrier express : pioche 3, en plus des Courriers.
- Bourrasque : vise un adversaire ayant au moins 2 cartes ; c'est lui qui choisit la carte qu'il garde, il défausse le reste.
  Injouable si aucun adversaire n'a 2 cartes.
- Larguer un sac : retire définitivement 1 de ses dés ; interdite si le lancer a donné au moins 2 Cordes.
- Grappin : prend une carte au hasard dans la main d'un adversaire choisi qui a des cartes ; si personne n'en a, pioche 1.
- Troc : échange toute sa main avec un adversaire choisi.
- Tempête : chaque autre joueur ayant plus de 2 cartes en garde 2 (à son choix, en même temps) et défausse le reste.
- Alizé : choisir un sens ; tous passent toute leur main au voisin de ce côté (simultané).
- Tourbillon : choisir un sens ; tous passent tous leurs dés au voisin de ce côté (simultané).
- Abordage : échange tous ses dés avec un adversaire choisi.
- Grand largage : retire 2 de ses dés (jusqu'à 2 s'il en a moins : il gagne alors).

### Cas particuliers
- Pas de limite de main.
- Pioche vide : la défausse est mélangée pour la reformer. Pioche et défausse vides : le joueur qui doit piocher choisit un
  adversaire et une position dans sa main (dos des cartes) et prend cette carte ; personne n'a de carte : il ne pioche rien.
- Un dé retiré ne revient jamais.
- Un choix demandé à un autre joueur (Bourrasque, Tempête) met la partie en attente de ce choix ; le journal et un bandeau
  disent qui doit choisir.

## Approches considérées
- **A. Règles appliquées par le jeu, choix des joueurs visés pendant le tour (retenue).** Fidèle au texte, comme Cordée et Caravane.
- B. Choix automatiques pour les joueurs visés (garder les cartes les plus chères) : plus fluide mais retire une décision au joueur.
- C. Variante « dés de départ » réglable : impossible sans options de partie dans la plateforme.

## Décisions de construction
- Plugin `plugins-src/zenith` (id `zenith`, nom « Zénith », 2 à 6 joueurs, ~20 min, tags des, cartes), même structure que
  Caravane : `src/core.ts` (pur : dés, pioche, effets), `src/rules.ts` (`defineGame`, une fonction de vérification unique pour
  `apply`, `legalActions` et les joueurs actifs), `ui/` (vanilla TS + CSS, polices Lilita One et Nunito en woff2), vignette originale.
- `playerView` : sa main ; pour chacun le nombre de dés, de cartes et de Calme plat posés ; le dernier lancer (public) ; pioche
  et défausse (nombre, dernière carte défaussée) ; sens ; joueur actif et étape du tour ; choix en attente (qui, quoi) ; journal.
  Jamais la main d'un autre, ni la carte prise au hasard par Grappin (seulement « une carte »).
- Actions refusées avec une raison en français (« Il te faut 2 Soleils pour jouer Troc. »).
- Interface : écrans du canevas (tour et dons, carte ciblée avec la vue du joueur visé) + lancer animé, Tempête, Alizé/Tourbillon
  (choix du sens), pioche à l'aveugle, bannière de victoire, dans la même direction artistique. Ballons distingués par couleur
  ET motif ; faces des dés par forme ET couleur.

## Laissé au constructeur
- Format interne de l'état et des actions, découpage des modules UI.
- Mise en page des écrans non dessinés, dans la DA du canevas ; animations.
- Formulation exacte des refus et du journal.
