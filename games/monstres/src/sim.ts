// Simule des parties entre bots : `npm run sim -- 1000`
// - solo : chaque persona joue N parties seul ;
// - tables : personas face à face, places tournantes.
import { botTurn, PERSONA_NAME, PERSONAS, type Persona } from './engine/bot.ts';
import { Game } from './engine/game.ts';

const n = Number(process.argv[2] ?? 1000);

interface Stats {
  games: number;
  wins: number;
  score: number[];
  monsters: number[];
  cost: number[];
  kids: number[];
  kidPts: number[];
  coll: number[];
  /** Choix de tour : poser une carte dans la rivière, repos simple, Effrayer sans poser. */
  turns: { play: number; rest: number; scare: number };
}
const newStats = (): Stats => ({
  games: 0,
  wins: 0,
  score: [],
  monsters: [],
  cost: [],
  kids: [],
  kidPts: [],
  coll: [],
  turns: { play: 0, rest: 0, scare: 0 },
});
/** Choix de tour de chaque joueur, partie par partie. */
const choices = new WeakMap<Game, Stats['turns'][]>();
const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0).toFixed(1);

function play(seed: number, personas: Persona[]): Game {
  const g = new Game(
    seed,
    personas.map((p) => PERSONA_NAME[p]),
  );
  const turns = personas.map(() => ({ play: 0, rest: 0, scare: 0 }));
  choices.set(g, turns);
  const [play, pass, scare] = [g.play.bind(g), g.pass.bind(g), g.scare.bind(g)];
  g.play = (id) => (turns[g.current].play++, play(id));
  g.pass = () => (turns[g.current].rest++, pass());
  g.scare = () => (turns[g.current].scare++, scare());
  let guard = 0;
  while (!g.over && guard++ < 2000) botTurn(g, personas[g.current]);
  return g;
}

function record(s: Stats, g: Game, i: number, won: boolean) {
  const p = g.players[i];
  s.games++;
  if (won) s.wins++;
  s.score.push(g.scoreOf(i));
  const made = g.monstersOf(i);
  s.monsters.push(made.length);
  if (made.length) s.cost.push(made.reduce((a, c) => a + c.cost.length, 0) / made.length);
  s.kids.push(p.children.length);
  s.kidPts.push(g.childScoreOf(i));
  s.coll.push(g.collectionOf(i));
  const t = choices.get(g)![i];
  s.turns.play += t.play;
  s.turns.rest += t.rest;
  s.turns.scare += t.scare;
}

/** Part des tours : repos sans poser, Effrayer sans poser. */
function pct(t: Stats['turns'], k: keyof Stats['turns']): string {
  const all = t.play + t.rest + t.scare;
  return `${(all ? (t[k] / all) * 100 : 0).toFixed(0).padStart(3)} %`;
}

function table(title: string, rows: [string, Stats][], withWins: boolean) {
  console.log(`\n${title}`);
  console.log(
    `  ${'persona'.padEnd(22)}${withWins ? 'victoires  ' : ''}score  monstres (coût moy)  enfants (pts)  collec  repos  effraie (tours sans poser)`,
  );
  for (const [name, s] of rows) {
    console.log(
      `  ${name.padEnd(22)}${withWins ? `${((s.wins / s.games) * 100).toFixed(0).padStart(4)} %     ` : ''}` +
        `${avg(s.score).padStart(5)}  ${avg(s.monsters).padStart(4)} (${avg(s.cost)})       ` +
        `${avg(s.kids).padStart(5)} (${avg(s.kidPts)})   ${avg(s.coll).padStart(4)}   ${pct(s.turns, 'rest')}  ${pct(s.turns, 'scare')}`,
    );
  }
}

function ends(label: string, games: Game[]) {
  const reasons = new Map<string, number>();
  const short = (r: string) =>
    r.includes('séries complètes') ? 'séries complètes' : r.includes(' enfants ') ? 'même sorte' : r;
  for (const g of games) reasons.set(short(g.endReason), (reasons.get(short(g.endReason)) ?? 0) + 1);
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

versus(['petites', 'effroi', 'glouton']);
versus(['petites', 'effroi']);
versus(['petites', 'glouton']);
versus(['effroi', 'glouton']);
versus(['moteur', 'effroi']);
versus(['moteur', 'petites']);
