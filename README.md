# Jeux — prototypes

En ligne : https://ezazhel.github.io/monsters/ : la page « Jeux » renvoie vers chaque jeu.

| Jeu | Dossier | En ligne |
|---|---|---|
| Monstres | [games/monstres](games/monstres) | https://ezazhel.github.io/monsters/monstres/ |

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
```

## Ajouter un jeu

1. Créer `games/<jeu>/` avec un `package.json` (`"name": "<jeu>"`, scripts `dev`, `build`, `test`)
   et un `vite.config.ts` en `base: './'` et `build.outDir: '../../dist/<jeu>'`.
2. Ajouter une carte dans `site/index.html` qui pointe vers `./<jeu>/`.
3. `npm install` pour enregistrer le workspace.
