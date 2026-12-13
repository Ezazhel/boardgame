# L’Hôtel

Les joueurs gèrent ensemble un hôtel. Chacun a 3 clients en main (tirés d’un sac) ;
à son tour, il en installe un dans une chambre libre, ce qui retourne les voisins de la
famille qu’il n’aime pas (content ↔ pas content), puis l’effet du client s’applique.
Quand chacun a joué, les clients de la nuit en cours partent ; la nuit avance (1 → 2 → 3 → 1).
La partie s’arrête à la fin de la manche où le sac se vide.

- `src/engine/tiles.ts` : les 36 clients recto-verso (recto content, verso mécontent : `public/clients/c<id>-recto.png` / `-verso.png`), la piste d’humeur (`MOOD_VALUES`) et le texte des effets. Le cercle des relations est tiré au hasard à chaque partie.

Effets (cadre blanc) :
- ↔ Relations (arrivée) : deux familles échangent leur place dans le cercle des relations.
- ↺ Rotation (arrivée) : retourne un client voisin, même si la relation ne le permet pas.
- ♪ Musique (arrivée) : seul effet immédiat sur les pistes — chaque client voisin fait avancer la piste de sa famille comme s’il partait, mais reste.
- 💣 Bombe (départ) : la chambre est bloquée pendant la nuit suivante.

Pistes d’humeur (à la Red Outpost), une par famille : cases −3 −2 −1 0 1 2 2 4, départ à 0. Les clients qui partent la font bouger (et la Musique, tout de suite), d’une case par visage (vers la joie s’ils sont contents).
- `src/engine/game.ts` : le plan de l’hôtel (`LAYOUT`) et les règles.

Mode Influence de famille : chaque client posé donne 1 influence dans sa famille au joueur qui le pose.
En fin de partie, dans chaque famille, le ou les joueurs les plus influents gagnent la valeur de la case
de la piste de la famille (ou la perdent si elle est négative). Le plus haut total gagne.

- `src/engine/bot.ts` : automate « malin » (essaie chaque coup sur une copie de la partie et compare
  son score projeté à celui du meilleur adversaire) et automate « hasard ».
- `src/sim.ts` : simulation de scores, règle de base et variantes (`npm run sim -w hotel -- 200`, ou `-- 200 passions`).

Variantes à l’essai (`Variants` dans `game.ts`) :
- `sabotage` : retourner un client donne 1 influence dans sa famille à celui qui le retourne ;
- `nuitMecontent` : un client posé la nuit même de sa sortie arrive mécontent ;
- `mainsJusquauBout` : sac vide, on joue les mains jusqu’au bout (les 36 clients sont posés) ;
- `poseAdjacente` (**activée par défaut**, décochable à l’accueil) : comme à Rolit, on pose à côté d’un client ou de la porte ;
- `passions` : la relation porte sur une passion (Gourmand, Sportif, Fêtard, Rêveur) qui traverse les familles.

```bash
npm run dev -w hotel
npm test -w hotel
```
