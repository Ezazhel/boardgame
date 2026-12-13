/**
 * Simulateur : des automates jouent N parties. `npm run sim -- 500 3` (parties, joueurs).
 * Affiche les scores moyens par famille et l'avantage du premier joueur.
 */
import { botCommand } from './engine/bot.ts';
import { apply } from './engine/commands.ts';
import { Game } from './engine/game.ts';
import { makeRng } from './engine/rng.ts';

const games = Number(process.argv[2] ?? 300);
const players = Number(process.argv[3] ?? 3);
const sum = { couronne: 0, ble: 0, bouclier: 0, taverne: 0, total: 0 };
const winsBySeat = Array(players).fill(0);
let spread = 0;

for (let s = 0; s < games; s++) {
  const g = new Game(s, Array.from({ length: players }, (_, i) => `Bot ${i}`));
  const rng = makeRng(s + 1_000_000);
  while (!g.over) apply(g, botCommand(g, rng));
  const scores = g.players.map((_, i) => g.score(i));
  for (const sc of scores) for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += sc[k];
  const totals = scores.map((x) => x.total);
  const best = Math.max(...totals);
  totals.forEach((t, i) => {
    if (t === best) winsBySeat[(i - g.first + players) % players]++;
  });
  spread += best - Math.min(...totals);
}

const n = games * players;
console.log(`${games} parties à ${players} joueurs`);
console.log('Score moyen par joueur :', Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, +(v / n).toFixed(1)])));
console.log('Victoires selon l’ordre de jeu (1er, 2e…) :', winsBySeat.map((w) => `${((100 * w) / games).toFixed(0)} %`).join(' · '));
console.log('Écart moyen premier–dernier :', (spread / games).toFixed(1));
