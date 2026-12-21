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

> Règles à imprimer, avec l'index des effets : `docs/regles.pdf` (page `regles.html`, régénérée par `npm run pnp`).

Tu diriges une agence de monstres cousus main. But : **effrayer les enfants pas sages**.

**Main unique** : chaque carte est un monstre, et porte le **morceau ✂** (🫀 💀 🦶 ✋, parfois deux au choix) qu'elle donne
quand on la sacrifie. Pas de réserve de ressources : pour créer un monstre, on **sacrifie d'autres cartes de sa main**.
« J'ai besoin d'un ✋ : je sacrifie ma Goule ou mon Wendigo ? » **2 cartes quelconques** valent 1 morceau qui te manque.

**Coût en famille** : un monstre par famille, parmi les plus chers, demande aussi de **sacrifier une carte d'une famille précise**
(le symbole de famille dans le coût : Mille-Poches ● demande un ✚, le Nécrophage Ancien ▲ un ●, Béhémoth ■ un ▲, Morphée Cousu ✚ un ■).
Cette carte ne peut être ni convertie, ni remplacée par 2 cartes quelconques.

Mise en place : 80 cartes (20 par famille) en une pioche, **rivière de 3 monstres**, **6 cartes en main**, aucun monstre devant soi, cimetière vide.
36 enfants en une pile, **rivière de 4 enfants**.

Chaque monstre a une **Frayeur** (losange noir) : 1 (coût 1-2), 2 (coût 3), 3 (coût 4). Les monstres ne rapportent plus de points.
Répartition par famille : 6 cartes à 1, 7 à 2, 4 à 3, 3 à 4 — les chères sont rares et fortes.
Chaque enfant a une Frayeur à atteindre (1 à 4 : au-delà, plutôt que plus de Frayeur, l'enfant à 4 demande toujours une **famille dont il a peur**, l'équipe doit en compter un ; les autres en demandent parfois une),
parfois un **bonus immédiat ⚡** quand on l'effraie (pioche, regarde/garde, réactive un monstre, crée un monstre ; il passe avant
la suite de la rivière), et des points (sa Frayeur, +1 avec une peur, −1 avec un bonus ; un enfant à 4 vaut 7 points, 5 s'il donne un bonus immédiat).
Courbe lissée autour de 2-3 : Frayeur à atteindre 1 / 2 / 3 / 4 = 4 / 12 / 12 / 8 enfants. Les enfants viennent de **4 villes**, 9 par ville (1 / 3 / 3 / 2) :
🗼 Paris, 🏯 Tokyo, 🌴 Rio, 🍁 Québec.

**Tour de jeu** (façon Impulse) : la rivière de monstres est une **file d'actions commune**. Chaque carte donne l'action de sa famille.

1. **Pose une carte** de ta main **à droite** de la rivière (elle a alors 4 cartes). Main vide : on passe à la fin du tour. (Il n'y a plus d'action secondaire : ni repos simple, ni Effrayer sans poser.)
2. **La rangée**, façon Race for the Galaxy (sans le simultané) : une action par **couleur** présente dans la rivière, **dans l'ordre fixe** ● Pioche, ■ Créer, ▲ Effrayer, ✚ Repos, quel que soit l'ordre des cartes (avec tes passifs ∞). Plusieurs cartes d'une même couleur : l'action se fait **une fois**, avec **+1 par carte en plus** (● regarde 1 et garde 1 de plus ; ■ le morceau de chaque carte bleue est offert ; ▲ +1 Frayeur ; ✚ 1 pioche ou 1 redressement de plus). Ex. rivière ■ ● ● : ● Pioche renforcée, puis ■ Créer.
3. **Tes monstres**, posés en ligne dans l'ordre où tu les as créés : de gauche à droite, active chacun (l'action de sa famille avec son effet) ou passe, quelle que soit la rangée. Chaque monstre ne sert **qu'une fois par tour** : activé, ou dans une équipe qui effraie. Activer n'épuise pas ; seuls les monstres qui **effraient** sont épuisés, **pour un tour** : on les incline et on les retourne **face cachée**. Au début de ton tour suivant, ils se retournent face visible, toujours inclinés ; au début du tour d'après, ils se redressent. On voit ainsi ceux épuisés ce tour (face cachée) et ceux du tour d'avant (inclinés). Le ✚ de la rangée, un Dormeur ou un bonus d'enfant redresse un monstre incliné **face visible** (jamais face cachée).
4. **Fin du tour** : la carte **la plus à gauche** de la rivière va au cimetière (elle revient à 3, et tourne comme un tapis roulant). Puis le joueur **pioche 2 cartes**. S'il en manque (prises par des effets), on complète par la droite depuis la pioche. Si les 3 cartes sont toutes de la même famille, ou donnent toutes le même morceau, elles partent toutes au cimetière et on en retourne 3 nouvelles.
5. Redescends à **10 cartes** en main, puis **Fin de tour** : le joueur suivant reçoit « À vous ! ».

Le **bonus ⚡** d'un enfant se fait tout de suite, avant la suite (et avant tes monstres).

| Action | Famille | Action de base (rangée) | Monstre activé |
|---|---|---|---|
| Pioche | ● Charognard | regarde 2 cartes de la pioche, garde 1 (l'autre au cimetière) ; un passif Charognard en fait regarder et garder 1 de plus | 1 carte, ou 1 carte visible (rivière, dessus du cimetière) qui donne un morceau précis  ; 3 Charognards ont un passif ∞ **gagner 1 morceau** (comme les Golems) |
| Créer −1 | ■ Golem | un monstre de ta main, payé en sacrifiant d'autres cartes de ta main (2 cartes quelconques = 1 morceau manquant) ; le morceau du coin de la carte Golem de la rivière est **offert** | passif ∞ **gagner 1 morceau** à chaque création (précis à 1-2, au choix à 3-4 ; une réduction permanente, une fois par création) ; un morceau précis paie aussi un joker |
| Effrayer | ▲ Goule | des monstres prêts effraient un enfant (Frayeur + famille dont il a peur) ; ils sont **épuisés** (ils ne restent pas sous l'enfant) | effraie encore, avec un symbole de famille en plus ; la Goule ne part pas. Pas de bonus de Frayeur actif : 4 petites Goules sans effet (+1), et 3 grandes au passif ∞ « tes monstres de cette famille ont +1 Frayeur » |
| Pioche ou Repos | ✚ Dormeur | pioche 1, **ou** redresse 1 monstre incliné face visible | réactive un autre monstre (d'une famille, ou n'importe lequel), ou 1 carte |

- **Actifs, passifs et sans effet** : la plupart des monstres ont un effet **actif** (on l'active, une fois par tour). Les autres ont un **passif ∞**, qui ne s'active pas :
  - 12 **convertisseurs** (façon Gizmos, coût 2) : à **chaque Créer**, quelle que soit leur famille, 1 carte qui donne ce morceau paie **1 morceau au choix**. Chaque convertisseur sert **une fois par création** ; on peut en cumuler plusieurs ;
  - 7 Goules : **tes monstres de cette famille ont +1 Frayeur** quand ils effraient (la Goule n'a pas besoin d'être dans l'équipe) ;
  - 2 Golems : **après chaque création, pioche 1 carte** ;
  - 14 « gagner 1 morceau » (Golems et 3 Charognards) : à **chaque Créer**, 1 morceau gratuit (une fois par création).
- **Sans effet** : 21 monstres (au moins un par famille à 2, 3 et 4) n'ont pas d'effet mais sont **costauds : +1 Frayeur**. Ils ne s'activent pas, ils effraient.
- Coût faible, effet faible : précis à 1-2, plus large à 3-4. **Un effet ne pioche jamais plus d'une carte** (on pioche plus en ayant plusieurs monstres).
- **Fin** quand un joueur a **10 monstres** dans son équipe, ou **un enfant de chaque ville** (🗼 🏯 🌴 🍁), ou que la pile d'enfants est vide. On finit la manche (le tour de table).
  On finit alors le tour de table : chaque joueur après celui qui a déclenché la fin joue encore une fois (personne ne rejoue si c'est le dernier joueur).
- **Collection de monstres** créés : dans une même famille, le 3e monstre et chacun des suivants
  rapportent **+1** ; chaque **série complète** (● ▲ ■ ✚) rapporte **+3**, et elles se cumulent.
- **Score** = enfants effrayés + **points des monstres** créés (hexagone doré sous la Frayeur, façon Race for the Galaxy) + collection de monstres.
- **Points des monstres** (barème, calculé dans `pointsOf`, `src/engine/cards.ts`) :
  - **+1 par morceau** du coût ;
  - **−1** s'il a un **passif ∞** ;
  - **+1** s'il n'a **pas d'effet** ;
  - **+2** s'il demande une **carte d'une famille précise**.

  Une carte à 1 morceau vaut donc 1 point (0 si elle a un passif) : jouer petit n'est pas pénalisé.
- **Joker** (?) : exactement un dans le coût des cartes à 3 ou 4 (enfant compris), aucun sur les cartes à 1 ou 2.
- **Coûts** de 1 à 4 morceaux, en colonne à gauche de la carte, toujours dans l'ordre C · T · M · P · ? (? = n'importe quel morceau).
- **Cartes** (gabarit « Coins ») : carré de famille et coût en colonne à gauche (enfants d'abord), nom en étiquette, Frayeur en losange, effet en bas (bloc plein = actif, tirets ∞ = passif), morceau du sacrifice dans le coin. Morceaux en forme + couleur : Corps hexagone rouge, Tête rond os, Main carré jaune, Pied triangle brun. Icônes dans `src/ui/cardSvg.ts`.
- **Print-and-play** : `npm run pnp` produit `docs/regles.pdf`, `print/monstres-pnp.pdf` (monstres en planches 3 × 3 au format poker 63 × 88 mm, enfants en planches 4 × 4 au format mini-euro 44 × 68 mm, traits de coupe) et une image par carte dans `print/cartes/`.

## Code

- `src/engine/` : moteur pur, sans DOM (`cards.ts` = les 80 cartes, `game.ts` = règles, `payment.ts` = calcul du paiement, `bot.ts` = joueur automatique).
- `src/main.ts`, `src/ui/`, `src/style.css` : interface web.
- `src/engine/commands.ts` + `src/net.ts` : multijoueur. Le moteur est déterministe (graine) : l'hôte envoie la graine,
  puis chaque joueur diffuse ses commandes, que tous rejouent dans le même ordre. Connexion WebRTC via
  [Trystero](https://github.com/dmotz/trystero) (signalisation par relais Nostr publics, aucun serveur à héberger).
- Déploiement : `.github/workflows/deploy.yml` publie sur GitHub Pages à chaque push sur `main`.

## Crédits

Icônes des morceaux : [game-icons.net](https://game-icons.net), licence [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) — Delapouite (Muscular torso), Lorc (Skull crack, Hand, Footprint).
