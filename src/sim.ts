// Simule des parties entre bots : `npm run sim -- 1000`
// - solo : chaque persona joue N parties seul ;
// - tables : rush petites / rush quartiers / rush trophées (et glouton), places tournantes.
import { botTurn, PERSONA_NAME, PERSONAS, type Persona } from './engine/bot.ts';
import { Game } from './engine/game.ts';

const n = Number(process.argv[2] ?? 1000);
// `npm run sim -- 500 sans` : sans la règle « suivre » (bonus des actions de base pour les autres).
const suivre = process.argv[3] !== 'sans';
console.log(`Règle « suivre » : ${suivre ? 'oui' : 'non'}`);

interface Stats {
  games: number;
  wins: number;
  score: number[];
  monsters: number[];
  cost: number[];
  monsterPts: number[];
  trophies: number[];
  quartierPts: number[];
  captures: number[];
}
const newStats = (): Stats => ({
  games: 0,
  wins: 0,
  score: [],
  monsters: [],
  cost: [],
  monsterPts: [],
  trophies: [],
  quartierPts: [],
  captures: [],
});
const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0).toFixed(1);

function play(seed: number, personas: Persona[]): Game {
  const g = new Game(
    seed,
    personas.map((p) => PERSONA_NAME[p]),
    { suivre },
  );
  let guard = 0;
  while (!g.over && guard++ < 2000) botTurn(g, personas[g.current]);
  return g;
}

function record(s: Stats, g: Game, i: number, won: boolean) {
  const p = g.players[i];
  s.games++;
  if (won) s.wins++;
  s.score.push(g.scoreOf(i));
  s.monsters.push(p.tableau.length);
  if (p.tableau.length) s.cost.push(p.tableau.reduce((a, m) => a + m.card.cost.length, 0) / p.tableau.length);
  s.monsterPts.push(g.monsterScoreOf(i));
  s.trophies.push(p.trophies);
  s.quartierPts.push(g.quartierScoreOf(i));
  s.captures.push(g.quartiers.filter((q) => q.capturedBy?.player === i).length);
}

function table(title: string, rows: [string, Stats][], withWins: boolean) {
  console.log(`\n${title}`);
  console.log(
    `  ${'persona'.padEnd(22)}${withWins ? 'victoires  ' : ''}score  monstres (coût moy)  pts monstres  🏆    quartiers (pris)`,
  );
  for (const [name, s] of rows) {
    console.log(
      `  ${name.padEnd(22)}${withWins ? `${((s.wins / s.games) * 100).toFixed(0).padStart(4)} %     ` : ''}` +
        `${avg(s.score).padStart(5)}  ${avg(s.monsters).padStart(4)} (${avg(s.cost)})        ` +
        `${avg(s.monsterPts).padStart(5)}        ${avg(s.trophies).padStart(4)}  ${avg(s.quartierPts).padStart(5)} (${avg(s.captures)})`,
    );
  }
}

function ends(label: string, games: Game[]) {
  const reasons = new Map<string, number>();
  for (const g of games) reasons.set(g.endReason, (reasons.get(g.endReason) ?? 0) + 1);
  console.log(
    `  ${label} : ${avg(games.map((g) => g.round))} tours de table · fins : ` +
      [...reasons]
        .sort((a, b) => b[1] - a[1])
        .map(([r, c]) => `${r} ${((c / games.length) * 100).toFixed(0)} %`)
        .join(' · '),
  );
}

// ---------------------------------------------------------------- solo
const solo: [string, Stats][] = [];
const soloGames: Game[] = [];
for (const persona of PERSONAS) {
  const s = newStats();
  for (let seed = 1; seed <= n; seed++) {
    const g = play(seed, [persona]);
    record(s, g, 0, false);
    soloGames.push(g);
  }
  solo.push([PERSONA_NAME[persona], s]);
}
table(`${n} parties solo par persona`, solo, false);
ends('solo', soloGames);

// ---------------------------------------------------------------- tables
function versus(personas: Persona[]) {
  const stats = new Map<Persona, Stats>(personas.map((p) => [p, newStats()]));
  const games: Game[] = [];
  for (let seed = 1; seed <= n; seed++) {
    // Les places tournent pour neutraliser l'avantage du premier joueur.
    const r = seed % personas.length;
    const seats = [...personas.slice(r), ...personas.slice(0, r)];
    const g = play(seed, seats);
    games.push(g);
    const best = Math.max(...seats.map((_, i) => g.scoreOf(i)));
    const winners = seats.map((_, i) => i).filter((i) => g.scoreOf(i) === best);
    seats.forEach((p, i) => record(stats.get(p)!, g, i, winners.length === 1 && winners[0] === i));
  }
  table(
    `${n} parties à ${personas.length} : ${personas.map((p) => PERSONA_NAME[p]).join(' / ')}`,
    personas.map((p) => [PERSONA_NAME[p], stats.get(p)!]),
    true,
  );
  ends(`${personas.length} joueurs`, games);
}

versus(['petites', 'quartiers', 'trophees']);
versus(['petites', 'quartiers', 'trophees', 'glouton']);
versus(['petites', 'quartiers']);
versus(['petites', 'trophees']);
versus(['quartiers', 'trophees']);
