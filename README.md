# Jeux — prototypes

En ligne : https://ezazhel.github.io/boardgame/ : la page « Jeux » renvoie vers chaque jeu.

| Jeu | Dossier | En ligne |
|---|---|---|
| Monstres | [games/monstres](games/monstres) | https://ezazhel.github.io/boardgame/monstres/ |
| Le Roi Taquin | [games/roi-taquin](games/roi-taquin) | https://ezazhel.github.io/boardgame/roi-taquin/ |

## Organisation

- `site/` : la page d'accueil « Jeux » (`site/index.html`), construite dans `dist/`.
- `games/<jeu>/` : un jeu = un workspace npm, avec son `package.json`, son Vite et ses tests ; il se construit dans `dist/<jeu>/`.
- Les outils communs (TypeScript, Vite, Vitest) sont à la racine.

## Lancer

```bash
npm install
npm run dev               # Monstres en local (npm run dev -w <jeu> pour un autre jeu)
npm test                  # tests de tous les jeux
npm run build             # dist/ : page Jeux + un dossier par jeu
npm run serve             # build puis aperçu du site complet
npm run sim -- 500        # simulateur de Monstres
npm run dev -w roi-taquin # Le Roi Taquin en local
npm run sim -w roi-taquin -- 500 3   # simulateur du Roi Taquin (parties, joueurs)
```

## Ajouter un jeu

1. Créer `games/<jeu>/` avec un `package.json` (`"name": "<jeu>"`, scripts `dev`, `build`, `test`)
   et un `vite.config.ts` en `base: './'` et `build.outDir: '../../dist/<jeu>'`.
2. Ajouter une carte dans `site/index.html` qui pointe vers `./<jeu>/`.
3. `npm install` pour enregistrer le workspace.
