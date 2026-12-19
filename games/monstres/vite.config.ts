import { defineConfig } from 'vite';

// Chemins relatifs : le jeu marche aussi bien en local que sur GitHub Pages (/boardgame/monstres/).
// Le build va dans le dist commun du dépôt, sous le dossier du jeu.
export default defineConfig({
  base: './',
  build: {
    outDir: '../../dist/monstres',
    emptyOutDir: true,
    // print.html : les planches du print-and-play ; regles.html : les règles. Imprimables depuis le navigateur.
    rollupOptions: { input: { main: 'index.html', print: 'print.html', regles: 'regles.html' } },
  },
});
