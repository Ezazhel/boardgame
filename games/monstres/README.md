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
effrayé (jeton rose dans le coût). On rend celui qui rapporte le moins : il quitte la partie (ses points et sa sorte aussi),
et son équipe part **en retraite** : ses monstres comptent toujours.

Mise en place : 80 cartes (20 par famille) en une pioche, rivière de 4 monstres, 5 cartes en main, cimetière vide.
36 enfants en une pile, **rivière de 4 enfants**.

Chaque monstre a une **Frayeur** (losange noir) : 1 (coût 1-2), 2 (coût 3), 3 (coût 4). Les monstres ne rapportent plus de points.
Répartition par famille : 6 cartes à 1, 7 à 2, 4 à 3, 3 à 4 — les chères sont rares et fortes.
Chaque enfant a une Frayeur à atteindre (1 à 4 : au-delà, plutôt que plus de Frayeur, l'enfant à 4 demande toujours une **famille dont il a peur**, l'équipe doit en compter un ; les autres en demandent parfois une),
parfois un **bonus immédiat ⚡** quand on l'effraie (pioche, regarde/garde, réactive un monstre, crée un monstre : une 2e action
dans le tour), et des points (sa Frayeur, +1 avec une peur, −1 avec un bonus ; un enfant à 4 vaut 7 points, 5 s'il donne un bonus immédiat). Il y a **4 sortes** d'enfants, 9 de chaque :
🍭 Gourmand, 🤥 Menteur, 😤 Capricieux, 🖍️ Vandale.

Chacun commence avec **deux monstres de départ** (façon Century) : un ● Charognard (Pioche 1) et un ■ Golem (Créer).
Chaque monstre créé donne une action de plus. À ton tour, fais **une** action :

| Action | Comment | Effet |
|---|---|---|
| Piocher | activer un ● Charognard | **Pioche 1** : 1 carte, du dessus de la pioche, de la rivière ou du dessus du cimetière ; certains prennent plutôt 1 carte visible qui donne un morceau précis |
| Créer | activer un ■ Golem | crée un monstre de ta main (jamais de la rivière : il faut le piocher d'abord) en sacrifiant des cartes de ta main (2 cartes quelconques = 1 morceau manquant) ; les Golems renforcés ignorent ou remplacent un morceau, ou piochent ensuite |
| Envoyer en mission | sans monstre, ou en activant une ▲ Goule | des monstres prêts effraient un enfant ; ils **restent sous lui** (perdus, comme les cubes de Century, mais leurs points comptent). Une Goule s'active d'abord : son bonus (Frayeur, famille) s'ajoute, puis l'équipe part sans elle. Les monstres de départ ne partent pas |
| Se reposer | sans monstre, ou en activant un ✚ Dormeur | tes monstres redeviennent prêts, prends 1 carte (1 de plus avec un Dormeur), puis redescends à **10 cartes** |

- Un monstre activé est **grisé** jusqu'au repos. Chaque monstre a un seul effet, simple, lié à l'action de sa famille : **un effet ne pioche jamais plus d'une carte** (on pioche plus en ayant plusieurs monstres). Charognard : pioche 1 carte qui donne un morceau, ou n'importe quelle carte ; Goule : un symbole de famille, +1 ou +2 Frayeur ; Golem : un morceau de moins, un morceau qui compte comme joker, ou n'importe quel morceau de moins ; Dormeur : au repos, pioche (1 carte qui donne un morceau, ou n'importe quelle carte sur les plus chers) ou réactive un monstre (d'une famille précise, ou n'importe lequel sur les plus chers) — la réactivation prendra son sens avec la nouvelle boucle de jeu, puisque le repos remet encore tous les monstres prêts. Un effet fort (moins de contrainte) est porté par un monstre plus cher.
- **Fin** (façon Zenith) quand un joueur a effrayé **3 enfants d'une même sorte** ou **un de chaque sorte**, ou que la pile d'enfants est vide.
  On finit alors le tour de table : chaque joueur après celui qui a déclenché la fin joue encore une fois (personne ne rejoue si c'est le dernier joueur).
- **Collection de monstres** (créés ou bloqués sous les enfants) : dans une même famille, le 3e monstre et chacun des suivants
  rapportent **+1** ; chaque **série complète** (● ▲ ■ ✚) rapporte **+3**, et elles se cumulent.
- **Score** = enfants effrayés + collection de monstres (bloqués compris). Aucun effet ne donne de trophée.
- **Joker** (?) : exactement un dans le coût des cartes à 3 ou 4 (enfant compris), aucun sur les cartes à 1 ou 2.
- **Coûts** de 1 à 4 morceaux, en colonne à gauche de la carte, toujours dans l'ordre C · T · M · P · ? (? = n'importe quel morceau).
- **Cartes** (gabarit « Coins ») : carré de famille et coût en colonne à gauche (enfants d'abord), nom en étiquette, Frayeur en losange, effet en bas (bloc plein = actif, tirets ∞ = passif), morceau du sacrifice dans le coin. Morceaux en forme + couleur : Corps hexagone rouge, Tête rond os, Main carré jaune, Pied triangle brun. Icônes dans `src/ui/cardSvg.ts`.
- **Print-and-play** : `npm run pnp` produit `print/monstres-pnp.pdf` (planches 3 × 3, 63 × 88 mm, traits de coupe) et une image par carte dans `print/cartes/`.

## Code

- `src/engine/` : moteur pur, sans DOM (`cards.ts` = les 80 cartes, `game.ts` = règles, `payment.ts` = calcul du paiement, `bot.ts` = joueur automatique).
- `src/main.ts`, `src/ui/`, `src/style.css` : interface web.
- `src/engine/commands.ts` + `src/net.ts` : multijoueur. Le moteur est déterministe (graine) : l'hôte envoie la graine,
  puis chaque joueur diffuse ses commandes, que tous rejouent dans le même ordre. Connexion WebRTC via
  [Trystero](https://github.com/dmotz/trystero) (signalisation par relais Nostr publics, aucun serveur à héberger).
- Déploiement : `.github/workflows/deploy.yml` publie sur GitHub Pages à chaque push sur `main`.

## Crédits

Icônes des morceaux : [game-icons.net](https://game-icons.net), licence [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) — Delapouite (Muscular torso), Lorc (Skull crack, Hand, Footprint).
