# Monstres — prototype

Jouer en ligne : https://ezazhel.github.io/monsters/ (solo, ou salle pair-à-pair entre amis).

Jeu de cartes engine-building : on assemble des monstres à partir de morceaux, puis on les envoie effrayer des enfants.
Chaque carte est un monstre, et donne un morceau quand on la sacrifie (🫀 Corps, 💀 Tête, 🦶 Pied, ✋ Main, ou un double « X / Y »).

## Lancer

```bash
npm install
npm run dev      # jouer dans le navigateur (http://localhost:5173)
npm test         # tests du moteur
npm run sim -- 500    # parties de bots : solo par persona, puis tables rush petites / rush trophées / glouton
```

## Règles du prototype

> L'extrait en PDF (`docs/regles.pdf`) décrit une version plus ancienne (grille, fouille du cimetière).

Tu diriges une agence de monstres cousus main. But : **effrayer les enfants pas sages**.

**Main unique** : chaque carte est un monstre, et porte le **morceau ✂** (🫀 💀 🦶 ✋, parfois deux au choix) qu'elle donne
quand on la sacrifie. Pas de réserve de ressources : pour créer un monstre, on **sacrifie d'autres cartes de sa main**.
« J'ai besoin d'un ✋ : je sacrifie ma Goule ou mon Wendigo ? » **2 cartes quelconques** valent 1 morceau qui te manque.

Mise en place : 80 cartes (20 par famille) en une pioche, rivière de 4 monstres, 5 cartes en main, cimetière vide.
36 enfants en une pile, **rivière de 4 enfants**. Réserve de 12 🏆 par joueur.

Chaque monstre a une **Frayeur 😱** : 1 (coût 1-2), 2 (coût 3), 3 (coût 4), et rapporte des points en fin de partie (coût − 1 : 0 à 3).
Chaque enfant a une Frayeur à atteindre (1 à 6), parfois une **phobie** (une famille ou un morceau que l'équipe doit avoir), et des points
(sa Frayeur, +1 s'il a une phobie). Il y a **4 sortes** d'enfants, 9 de chaque : 🍭 Gourmand, 🤥 Menteur, 😤 Capricieux, 🖍️ Vandale.

À chaque tour de table, l'enfant qui attend depuis le plus longtemps (le plus à gauche) prend **1 🏆** (3 au plus, hors réserve) :
celui qui l'effraie les gagne. Façon Century, ça évite qu'un enfant difficile bloque la rivière.

À ton tour, fais **une** action, ou **active un monstre prêt** : il fait l'action de sa famille avec son actif en plus.

| Action | Famille | Effet |
|---|---|---|
| Piocher | ● Charognard | prends 2 cartes, une à une : la pioche (cachée), la rivière de monstres, ou le dessus du cimetière |
| Envoyer en mission | ▲ Goule | choisis une équipe de monstres prêts ; si sa Frayeur atteint celle d'un enfant de la rivière (et qu'elle a sa phobie), tu le prends. L'équipe **ne revient pas** : elle reste bloquée sous l'enfant (ses points comptent en fin de partie). Une Goule activée **reste en retrait** (épuisée) et donne un symbole pour la phobie ou de la Frayeur : de quoi économiser tes monstres |
| Créer un monstre | ■ Golem | crée un monstre de ta main ou de la rivière en sacrifiant des cartes de ta main ; elles vont au cimetière, face visible |
| Se reposer | ✚ Dormeur | tes monstres redeviennent prêts, prends 1 carte (même choix que Piocher), puis redescends à 6 cartes |

- Un monstre épuisé (activé) perd son **passif** jusqu'au repos.
- Les ✚ Dormeurs n'ont pas de passif, un actif plus fort, et ne s'épuisent pas quand on les active pour se reposer.
- **Fin** (façon Zenith) quand un joueur a effrayé **3 enfants d'une même sorte** ou **un de chaque sorte**, que la pile d'enfants est vide,
  ou que la réserve de 🏆 est vide. En multijoueur, on finit le tour de table.
- **Collection de monstres** (créés ou bloqués sous les enfants) : dans une même famille, le 3e monstre et chacun des suivants
  rapportent **+1** ; chaque **série complète** (● ▲ ■ ✚) rapporte **+3**, et elles se cumulent.
- **Score** = enfants effrayés + monstres (bloqués compris) + collection de monstres + 🏆.
- **🏆 déclencheurs** (passifs) : « quand tu crées un ▲ », « quand tu crées un monstre avec 🫀 », « quand tu pioches un 💀 »… Les Dormeurs en gagnent aussi au repos.
- **Coûts** de 1 à 4 morceaux. ❔ = n'importe quel morceau. Pouvoirs : Piocher +N · Mission +N 😱 · Substitution · Ignorer · Créer, puis pioche 1 · Repos +cartes / +🏆 · Déclencheurs de 🏆.

## Code

- `src/engine/` : moteur pur, sans DOM (`cards.ts` = les 80 cartes, `game.ts` = règles, `payment.ts` = calcul du paiement, `bot.ts` = joueur automatique).
- `src/main.ts`, `src/ui/`, `src/style.css` : interface web.
- `src/engine/commands.ts` + `src/net.ts` : multijoueur. Le moteur est déterministe (graine) : l'hôte envoie la graine,
  puis chaque joueur diffuse ses commandes, que tous rejouent dans le même ordre. Connexion WebRTC via
  [Trystero](https://github.com/dmotz/trystero) (signalisation par relais Nostr publics, aucun serveur à héberger).
- Déploiement : `.github/workflows/deploy.yml` publie sur GitHub Pages à chaque push sur `main`.
