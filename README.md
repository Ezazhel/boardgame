# Monstres — prototype

Jouer en ligne : https://ezazhel.github.io/monsters/ (solo, ou salle pair-à-pair entre amis).

Jeu de cartes engine-building : on assemble des monstres à partir de morceaux.
Chaque carte a deux faces : **recto** = un monstre, **verso** = une ressource (🫀 Corps, 💀 Tête, 🦶 Pied, ✋ Main, ou un dos double « X / Y »).

## Lancer

```bash
npm install
npm run dev      # jouer dans le navigateur (http://localhost:5173)
npm test         # tests du moteur
npm run sim -- 500    # parties de bots : solo par persona, puis tables rush petites / quartiers / trophées
```

## Règles du prototype

> L'extrait en PDF (`docs/regles.pdf`) décrit la version précédente (actif posé sur un monstre, fin à 7 monstres).

Mise en place : 80 cartes (20 par famille) mélangées en 2 pioches, rivière de 6 monstres (cases 1-3 remplies par la pioche gauche,
4-6 par la droite), 3 ressources et 2 idées en main, cimetière vide,
quartiers révélés (3 en solo, joueurs + 1 sinon), réserve de 12 🏆 par joueur.

À ton tour, joue **une** carte : une de tes 4 cartes action, **ou un monstre prêt** (ton ouvrier), qui fait l'action
de sa famille avec son actif en plus. Ou bien **capture un quartier**.

| Action | Famille | Effet de base |
|---|---|---|
| Ramasser des morceaux | ● Charognard | dans la pioche gauche ou droite (dos du dessus visible) : pioche 3, garde 2, le reste au cimetière |
| Fouiller le cimetière | ▲ Goule | regarde les 3 du dessus (complété par la pioche s'il en manque), prends-en 1 en main |
| Créer un monstre | ■ Golem | crée un monstre de ta main ou de la rivière ; les ressources payées vont au cimetière |
| Se reposer | ✚ Dormeur | récupère tout, prends 1 idée de monstre dans la rivière (pas de ressource), puis redescends à 6 cartes (ressources + idées) |

- **Bonus pour les autres** (à plusieurs, façon Earth) : une **carte action de base** profite aussi aux autres joueurs —
  Ramasser +1 ressource · Fouiller +1 idée du cimetière · Créer : un monstre de leur main coûtant 2 ou moins · Repos +1 idée
  de la pioche. Un **monstre** joué ne profite qu'à son joueur. (`npm run sim -- 500 sans` pour comparer sans la règle.)
- Un monstre joué est **épuisé** jusqu'au repos et perd son **passif** (qui sert toujours une autre action).
- Les ✚ Dormeurs n'ont pas de passif, un actif plus fort, et ne s'épuisent jamais.
- **Capturer** : envoie un monstre prêt sur un quartier dont tu remplis la condition (3 Goules, une série des 4 familles,
  6 💀 dans tes coûts…). Il ne travaillera plus, mais compte toujours.
- **Fin** quand un joueur a 12 monstres, **ou** tous les quartiers sont capturés, **ou** la réserve de 🏆 est vide. Les pioches vides sont rechargées avec le cimetière remélangé : elles ne terminent pas la partie.
  En multijoueur, on finit le tour de table.
- **Coûts** de 1 à 4 matériaux. ❔ = n'importe quel matériau (monstres plus faciles, mais plus faibles).
- **Score** = points fixes des monstres + 🏆 + quartiers capturés. Les ✚ Dormeurs coûtent 3-4, valent 2-4 points, sans passif.
- **🏆 déclencheurs** (passifs) : « quand tu crées un ▲ » (+1 ou +2), « quand tu crées un monstre avec 🫀 », « quand tu ramasses et gardes un 💀 »… Les Dormeurs en gagnent aussi au repos.
- Limite de main : 6 cartes (ressources + idées), appliquée au repos. Les 6 pouvoirs : Ramasser · Fouiller · Substitution · Ignorer · Créer, puis… (ressource,
  monstre ou cimetière) · Repos +ressources / +🏆 · Déclencheurs de 🏆.

## Code

- `src/engine/` : moteur pur, sans DOM (`cards.ts` = les 80 cartes, `quartiers.ts` = les quartiers, `game.ts` = règles, `payment.ts` = calcul du paiement, `bot.ts` = joueur automatique).
- `src/main.ts`, `src/ui/`, `src/style.css` : interface web.
- `src/engine/commands.ts` + `src/net.ts` : multijoueur. Le moteur est déterministe (graine) : l'hôte envoie la graine,
  puis chaque joueur diffuse ses commandes, que tous rejouent dans le même ordre. Connexion WebRTC via
  [Trystero](https://github.com/dmotz/trystero) (signalisation par relais Nostr publics, aucun serveur à héberger).
- Déploiement : `.github/workflows/deploy.yml` publie sur GitHub Pages à chaque push sur `main`.
