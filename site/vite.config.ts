import { defineConfig } from 'vite';

// La page d'accueil « Jeux » : dist/index.html. Chaque jeu se construit ensuite dans dist/<jeu>/.
export default defineConfig({
  base: './',
  build: { outDir: '../dist', emptyOutDir: true },
});
