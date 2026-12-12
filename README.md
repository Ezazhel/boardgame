# Monstres — prototype

Jouer en ligne : https://ezazhel.github.io/monsters/ (solo, ou salle pair-à-pair entre amis).

Jeu de cartes engine-building : on assemble des monstres à partir de morceaux.
Chaque carte a deux faces : **recto** = un monstre, **verso** = une ressource (🫀 Corps, 💀 Tête, 🦶 Pied, ✋ Main, ou un dos double « X / Y »).

## Lancer

```bash
npm install
npm run dev      # jouer dans le navigateur (http://localhost:5173)
npm test         # tests du moteur
npm run sim -- 500    # parties de bots : solo par persona, puis tables rush petites / rush trophées / glouton
```

## Règles du prototype

> L'extrait en PDF (`docs/regles.pdf`) décrit la version précédente (actif posé sur un monstre, fin à 7 monstres).

**Main unique** : chaque carte est un monstre, et porte le **morceau ✂** (🫀 💀 🦶 ✋, parfois deux au choix) qu'elle donne
quand on la sacrifie. Pas de réserve de ressources : pour créer un monstre, on **sacrifie d'autres cartes de sa main**.
« J'ai besoin d'un ✋ : je sacrifie ma Goule ou mon Wendigo ? »

Mise en place : 80 cartes (20 par famille) mélangées en une pioche, rivière de 4 monstres, 5 cartes en main,
cimetière vide, réserve de 12 🏆 par joueur. Chaque joueur a une **grille 3 × 3** vide.

À ton tour, fais **une** action : une des 4 **actions par défaut** (toujours disponibles), **ou active un monstre prêt** :
il fait l'action de sa famille avec son actif en plus (version plus forte).

| Action par défaut | Famille | Effet |
|---|---|---|
| Piocher | ● Charognard | pioche 3, garde 2 en main, le reste au cimetière |
| Fouiller le cimetière | ▲ Goule | regarde les 3 du dessus (complété par la pioche s'il en manque), prends-en 1 en main |
| Créer un monstre | ■ Golem | crée un monstre de ta main ou de la rivière en sacrifiant des cartes de ta main (tu choisis lesquelles), et pose-le sur une case libre de ta grille ; les sacrifiées vont au cimetière, face visible |
| Se reposer | ✚ Dormeur | tes monstres épuisés redeviennent prêts, prends 1 monstre de la rivière en main, puis redescends à 6 cartes |

- Un monstre activé est **épuisé** jusqu'au repos et perd son **passif** (qui sert toujours une autre action).
- Les ✚ Dormeurs n'ont pas de passif, un actif plus fort, et ne s'épuisent jamais.
- **Fin** quand un joueur a rempli sa grille (9 monstres), **ou** la réserve de 🏆 est vide. La pioche vide est rechargée avec le cimetière remélangé : elle ne termine pas la partie.
  En multijoueur, on finit le tour de table.
- **Coûts** de 1 à 4 matériaux. ❔ = n'importe quel matériau (monstres plus faciles, mais plus faibles).
- **Score de grille** (façon Journey - Horizon) : chaque carte a des **points à gauche** (◀ 1 pt pour un coût 1-2, 2 pts pour 3-4)
  et une **condition à droite** (▶ un matériau pour les petits monstres, une famille pour les gros). Dans chaque ligne, les paires
  gauche + milieu et milieu + droite : le monstre de droite marque **ses points × le nombre de monstres de la grille qui remplissent
  la condition de son voisin de gauche** (famille, ou matériau dans le coût). Seules 6 cartes marquent (colonnes du milieu et de droite) ;
  la colonne de gauche ne sert qu'à donner des conditions.
- **Score** = grille + 🏆. Les ✚ Dormeurs coûtent 3-4, sans passif.
- **🏆 déclencheurs** (passifs) : « quand tu crées un ▲ » (+1 ou +2), « quand tu crées un monstre avec 🫀 », « quand tu ramasses et gardes un 💀 »… Les Dormeurs en gagnent aussi au repos.
- Limite de main : 6 cartes, appliquée au repos. Les 6 pouvoirs : Ramasser · Fouiller · Substitution · Ignorer · Créer, puis… (ressource,
  monstre ou cimetière) · Repos +ressources / +🏆 · Déclencheurs de 🏆.

## Code

- `src/engine/` : moteur pur, sans DOM (`cards.ts` = les 80 cartes, `game.ts` = règles, `payment.ts` = calcul du paiement, `bot.ts` = joueur automatique).
- `src/main.ts`, `src/ui/`, `src/style.css` : interface web.
- `src/engine/commands.ts` + `src/net.ts` : multijoueur. Le moteur est déterministe (graine) : l'hôte envoie la graine,
  puis chaque joueur diffuse ses commandes, que tous rejouent dans le même ordre. Connexion WebRTC via
  [Trystero](https://github.com/dmotz/trystero) (signalisation par relais Nostr publics, aucun serveur à héberger).
- Déploiement : `.github/workflows/deploy.yml` publie sur GitHub Pages à chaque push sur `main`.
