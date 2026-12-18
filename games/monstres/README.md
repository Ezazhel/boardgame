# Monstres — prototype

Jouer en ligne : https://ezazhel.github.io/boardgame/monstres/ (solo, 1 contre 1 contre l’automate, ou salle pair-à-pair entre amis).
Print-and-play : https://ezazhel.github.io/boardgame/monstres/print.html (à imprimer depuis le navigateur, A4, sans marges).

Jeu de cartes engine-building : on assemble des monstres à partir de morceaux, puis on les envoie effrayer des enfants.
Chaque carte est un monstre, et donne un morceau quand on la sacrifie (Corps, Tête, Main ou Pied : un seul par carte).

## Lancer

```bash
npm install
npm run dev      # jouer dans le navigateur (http://localhost:5173), depuis la racine du dépôt
npm test         # tests du moteur
npm run sim -- 500    # parties de bots : solo par persona, puis tables rush petites / rush trophées / glouton
```

## Règles du prototype

> L'extrait en PDF (`docs/regles.pdf`) décrit une version plus ancienne (grille, fouille du cimetière).

Tu diriges une agence de monstres cousus main. But : **effrayer les enfants pas sages**.

**Main unique** : chaque carte est un monstre, et porte le **morceau ✂** (🫀 💀 🦶 ✋, parfois deux au choix) qu'elle donne
quand on la sacrifie. Pas de réserve de ressources : pour créer un monstre, on **sacrifie d'autres cartes de sa main**.
« J'ai besoin d'un ✋ : je sacrifie ma Goule ou mon Wendigo ? » **2 cartes quelconques** valent 1 morceau qui te manque.

**Coût en enfants** (façon œufs de Wingspan) : un monstre par famille, parmi les plus chers, demande aussi de **rendre un enfant**
effrayé (jeton rose dans le coût). On rend celui qui rapporte le moins : il quitte la partie (ses points et sa sorte aussi).

Mise en place : 80 cartes (20 par famille) en une pioche, **rivière de 3 monstres**, **6 cartes en main**, aucun monstre devant soi, cimetière vide.
36 enfants en une pile, **rivière de 4 enfants**.

Chaque monstre a une **Frayeur** (losange noir) : 1 (coût 1-2), 2 (coût 3), 3 (coût 4). Les monstres ne rapportent plus de points.
Répartition par famille : 6 cartes à 1, 7 à 2, 4 à 3, 3 à 4 — les chères sont rares et fortes.
Chaque enfant a une Frayeur à atteindre (1 à 4 : au-delà, plutôt que plus de Frayeur, l'enfant à 4 demande toujours une **famille dont il a peur**, l'équipe doit en compter un ; les autres en demandent parfois une),
parfois un **bonus immédiat ⚡** quand on l'effraie (pioche, regarde/garde, réactive un monstre, crée un monstre ; il passe avant
la suite de la rivière), et des points (sa Frayeur, +1 avec une peur, −1 avec un bonus ; un enfant à 4 vaut 7 points, 5 s'il donne un bonus immédiat). Il y a **4 sortes** d'enfants, 9 de chaque :
🍭 Gourmand, 🤥 Menteur, 😤 Capricieux, 🖍️ Vandale.

**Tour de jeu** (façon Impulse) : la rivière de monstres est une **file d'actions commune**. Chaque carte donne l'action de sa famille.

1. **Pose une carte** de ta main au **début** ou à la **fin** de la rivière (elle a alors 4 cartes). Ou **repos simple** : tous tes monstres redeviennent prêts, et tu pioches 1 carte.
2. **La rangée** : fais l'action de base de chaque carte, **de gauche à droite** (avec tes passifs ∞).
3. **Tes monstres** : active, un par un, tes monstres prêts dont la famille a une action dans la rangée. Chacun fait l'action de sa famille avec son effet, puis il est **épuisé** (il ne s'active plus et n'effraie plus), et ne s'active qu'**une fois par tour**.
4. **Reprends 1 carte** de la rivière (obligatoire, pas celle que tu viens de poser) : elle revient à 3. S'il en manque (prises par des effets), on décale vers la gauche et on complète par la droite depuis la pioche. Les cartes neuves n'entrent que par la pioche des actions, ou quand des cartes ont quitté la rivière.
5. Redescends à **10 cartes** en main.

Le **bonus ⚡** d'un enfant se fait tout de suite, avant la suite (et avant tes monstres).

| Action | Famille | Action de base (rangée) | Monstre activé |
|---|---|---|---|
| Pioche | ● Charognard | 1 carte (dessus de la pioche ou du cimetière) | 1 carte, ou 1 carte visible (rivière, dessus du cimetière) qui donne un morceau précis |
| Créer | ■ Golem | un monstre de ta main, payé en sacrifiant d'autres cartes de ta main (2 cartes quelconques = 1 morceau manquant) | crée encore un monstre, en ignorant un morceau ou avec un morceau qui sert de joker |
| Effrayer | ▲ Goule | des monstres prêts effraient un enfant (Frayeur + famille dont il a peur) ; ils sont **épuisés** (ils ne restent pas sous l'enfant) | effraie encore, avec +Frayeur ou un symbole de famille ; la Goule ne part pas (elle est épuisée) |
| Repos | ✚ Dormeur | réactive 1 monstre | réactive un autre monstre (d'une famille, ou n'importe lequel), ou 1 carte |

- **Actifs et passifs** : 70 % des monstres ont un effet **actif** (on l'active, il s'épuise) ; 30 % un **passif ∞** (6 par famille, sur des cartes à 2 et 3), qui ne s'active pas et s'ajoute à chaque fois que l'action a lieu. Coût faible, effet faible : précis à 1-2, plus large à 3-4. **Un effet ne pioche jamais plus d'une carte** (on pioche plus en ayant plusieurs monstres).
- **Fin** (façon Zenith) quand un joueur a effrayé **3 enfants d'une même sorte** ou **un de chaque sorte**, ou que la pile d'enfants est vide.
  On finit alors le tour de table : chaque joueur après celui qui a déclenché la fin joue encore une fois (personne ne rejoue si c'est le dernier joueur).
- **Collection de monstres** créés : dans une même famille, le 3e monstre et chacun des suivants
  rapportent **+1** ; chaque **série complète** (● ▲ ■ ✚) rapporte **+3**, et elles se cumulent.
- **Score** = enfants effrayés + collection de monstres. Aucun effet ne donne de trophée.
- **Joker** (?) : exactement un dans le coût des cartes à 3 ou 4 (enfant compris), aucun sur les cartes à 1 ou 2.
- **Coûts** de 1 à 4 morceaux, en colonne à gauche de la carte, toujours dans l'ordre C · T · M · P · ? (? = n'importe quel morceau).
- **Cartes** (gabarit « Coins ») : carré de famille et coût en colonne à gauche (enfants d'abord), nom en étiquette, Frayeur en losange, effet en bas (bloc plein = actif, tirets ∞ = passif), morceau du sacrifice dans le coin. Morceaux en forme + couleur : Corps hexagone rouge, Tête rond os, Main carré jaune, Pied triangle brun. Icônes dans `src/ui/cardSvg.ts`.
- **Print-and-play** : `npm run pnp` produit `print/monstres-pnp.pdf` (monstres en planches 3 × 3 au format poker 63 × 88 mm, enfants en planches 4 × 4 au format mini-euro 44 × 68 mm, traits de coupe) et une image par carte dans `print/cartes/`.

## Code

- `src/engine/` : moteur pur, sans DOM (`cards.ts` = les 80 cartes, `game.ts` = règles, `payment.ts` = calcul du paiement, `bot.ts` = joueur automatique).
- `src/main.ts`, `src/ui/`, `src/style.css` : interface web.
- `src/engine/commands.ts` + `src/net.ts` : multijoueur. Le moteur est déterministe (graine) : l'hôte envoie la graine,
  puis chaque joueur diffuse ses commandes, que tous rejouent dans le même ordre. Connexion WebRTC via
  [Trystero](https://github.com/dmotz/trystero) (signalisation par relais Nostr publics, aucun serveur à héberger).
- Déploiement : `.github/workflows/deploy.yml` publie sur GitHub Pages à chaque push sur `main`.

## Crédits

Icônes des morceaux : [game-icons.net](https://game-icons.net), licence [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) — Delapouite (Muscular torso), Lorc (Skull crack, Hand, Footprint).
