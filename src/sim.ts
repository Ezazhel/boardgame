// Simule N parties solo jouées par un bot glouton : `npm run sim -- 2000`
import { botTurn } from './engine/bot.ts';
import { Game } from './engine/game.ts';

const n = Number(process.argv[2] ?? 1000);
const scores: number[] = [];
const turns: number[] = [];
const built: number[] = [];
const parts = { monstres: [] as number[], trophees: [] as number[], quartiers: [] as number[], captures: [] as number[] };
const reasons = new Map<string, number>();
const buildCount = new Map<string, number>();

for (let seed = 1; seed <= n; seed++) {
  const g = new Game(seed);
  let guard = 0;
  while (!g.over && guard++ < 1000) botTurn(g);
  scores.push(g.score);
  turns.push(g.turn - 1);
  built.push(g.tableau.length);
  parts.monstres.push(g.monsterScore);
  parts.trophees.push(g.trophies);
  parts.quartiers.push(g.quartierScore);
  parts.captures.push(g.quartiers.filter((q) => q.capturedBy !== undefined).length);
  reasons.set(g.endReason, (reasons.get(g.endReason) ?? 0) + 1);
  for (const m of g.tableau) buildCount.set(m.card.name, (buildCount.get(m.card.name) ?? 0) + 1);
}

const avg = (a: number[]) => (a.reduce((s, x) => s + x, 0) / a.length).toFixed(1);
const sorted = [...scores].sort((a, b) => a - b);
console.log(`${n} parties solo (bot glouton)`);
console.log(`  score moyen  : ${avg(scores)}  (min ${sorted[0]}, médiane ${sorted[n >> 1]}, max ${sorted[n - 1]})`);
console.log(`  tours moyens : ${avg(turns)}`);
console.log(`  monstres     : ${avg(built)} par partie`);
console.log(`  score détaillé : monstres ${avg(parts.monstres)} · 🏆 ${avg(parts.trophees)} · quartiers ${avg(parts.quartiers)} (${avg(parts.captures)} capturés)`);
console.log('  fins de partie :');
for (const [r, c] of [...reasons].sort((a, b) => b[1] - a[1])) console.log(`    ${r.padEnd(32)} ${((c / n) * 100).toFixed(0)} %`);
console.log('  monstres les plus créés :');
for (const [name, c] of [...buildCount].sort((a, b) => b[1] - a[1]).slice(0, 8))
  console.log(`    ${name.padEnd(22)} ${((c / n) * 100).toFixed(0)} %`);
