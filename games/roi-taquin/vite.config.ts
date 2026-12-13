import { defineConfig } from 'vite';

// Chemins relatifs : le jeu marche en local comme sur GitHub Pages (/monsters/roi-taquin/).
export default defineConfig({
  base: './',
  build: { outDir: '../../dist/roi-taquin', emptyOutDir: true },
});
