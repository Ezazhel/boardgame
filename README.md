# Monstres — prototype solo

Jeu de cartes engine-building : on assemble des monstres à partir de morceaux.
Chaque carte a deux faces : **recto** = un monstre, **verso** = une ressource (🫀 Corps, 💀 Tête, 🦶 Pied, ✋ Main, ou un dos double « X / Y »).

## Lancer

```bash
npm install
npm run dev      # jouer dans le navigateur (http://localhost:5173)
npm test         # tests du moteur
npm run sim -- 2000 7   # 2000 parties d'un bot glouton, objectif 7 monstres
```

## Règles du prototype solo

Mise en place : 48 cartes mélangées, rivière de 4 monstres, 3 ressources, 2 idées en main, 3 cartes au cimetière.

À ton tour, joue **une** carte action disponible :

| Action | Famille | Effet de base |
|---|---|---|
| Ramasser des morceaux | ● Charognard | pioche 3, garde 2 comme ressources, le reste au cimetière |
| Fouiller le cimetière | ▲ Goule | regarde les 3 du dessus, prends-en 1 en main |
| Créer un monstre | ■ Golem | construis un monstre de ta main ou de la rivière ; les ressources payées vont au cimetière |
| Se reposer | ✚ Dormeur | récupère toutes les actions, réveille les monstres, pioche 1 ressource ; la plus vieille carte de la rivière part au cimetière |

Une carte action utilisée ne revient qu'avec **Se reposer**.
Fin de tour : au-delà de 8 ressources ou de 5 idées en main, on défausse l'excédent au cimetière.
Si la pioche est vide, le cimetière est remélangé.

**Monstres** : coût de 2 à 4 matériaux, un score, un **actif** et un **passif**.
- **Actif** : pose l'action de sa famille sur le monstre pour ajouter son actif à l'action.
- **Passif** : toujours lié à une *autre* action que celle de sa famille (lien croisé).
- Un monstre activé est **épuisé** jusqu'au repos suivant : il perd aussi son passif. Le dilemme : activer, ou garder le passif ?
- Les ✚ Dormeurs n'ont pas de passif, mais un actif plus fort, et ne s'épuisent jamais.

**Les 6 pouvoirs** : Ramasser +pioche/+garde · Fouiller +regard/+prise · Créer : substitution · Créer : ignorer un matériau · Créer, puis pioche 1 (ressource, monstre ou cimetière) · Repos +ressources / +🏆.

**Score** :
- points fixes, ou multiplicateurs façon Concordia : 1 pt par matériau donné dans le coût de tes monstres (×💀…), par monstre d'une famille (×●…), ou par 2 ressources gardées (×🎒, comme Vesta) ;
- façon Wild Space : +3 par série complète des 4 familles ;
- + les 🏆 gagnés au repos.

**Fin** : dès que tu possèdes 7 monstres (5, 6 ou 12 au choix).

## Code

- `src/engine/` : moteur pur, sans DOM (`cards.ts` = les 48 cartes, `game.ts` = règles, `payment.ts` = calcul du paiement, `bot.ts` = joueur automatique).
- `src/main.ts`, `src/ui/`, `src/style.css` : interface web.
