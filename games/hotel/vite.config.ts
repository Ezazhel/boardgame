import { defineConfig } from 'vite';

// Chemins relatifs : le jeu marche en local comme sur GitHub Pages (/boardgame/hotel/).
export default defineConfig({
  base: './',
  build: { outDir: '../../dist/hotel', emptyOutDir: true },
});
