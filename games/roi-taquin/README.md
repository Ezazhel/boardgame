# Le Roi Taquin

2 à 4 joueurs · 15 minutes. Chaque joueur a une grille 3×3 : 8 cartes et son Roi. On prend une carte
de la rivière pour remplacer une carte à côté de son Roi, puis on applique son effet (Botte : le Roi
glisse d'une case ; Échange : deux cartes du tableau permutent, n'importe où). Tant qu'il reste au moins 2 cartes
cachées, un Roi qui bouge entraîne ceux des autres sur la même case.

Règles complètes : [public/regles.pdf](public/regles.pdf) (aussi dans le jeu, bouton « Règles »).

## Choix d'interprétation

- **Blé** : chaque ligne et chaque colonne rapporte 1, 4 ou 9 pt pour 1, 2 ou 3 Blés (un Blé seul vaut donc 2).
- **Effets** obligatoires.
- **Échange** : deux cartes n'importe où sur le tableau, jamais le Roi ; une carte cachée peut être déplacée et reste cachée.
- **Mise en place** : chacun retourne ses 2 cartes à son tour, dans l'ordre de jeu (nécessaire pour le jeu en ligne).
- Le premier joueur (l'étoile) est tiré au hasard. Égalité : victoire partagée.

## Code

- `src/engine/` : règles (`game.ts`), cartes (`cards.ts`, motifs des Boucliers relevés sur les visuels),
  commandes rejouables (`commands.ts`), automate glouton (`bot.ts`), tests.
- `src/main.ts` : l'interface ; `src/net.ts` : le jeu en ligne (pair-à-pair, même principe que Monstres).
- `public/cards/` : `c0`–`c8` Boucliers, `c9`–`c17` Tavernes (clients Bouclier, Couronne, Blé), `c18`–`c26` Blés, `c27`–`c35` Couronnes, `roi.jpg`.

```bash
npm run dev -w roi-taquin
npm test -w roi-taquin
npm run sim -w roi-taquin -- 500 3
```
