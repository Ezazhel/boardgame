/**
 * Simulation de scores du mode Influence de famille, règle de base et variantes.
 *   npm run sim -w hotel -- [parties par configuration, 200 par défaut] [passions|classement|adjacent]
 */
import { botCommand, type BotLevel } from './engine/bot.ts';
import { apply } from './engine/commands.ts';
import { Game, type Variants } from './engine/game.ts';
import { makeRng } from './engine/rng.ts';
import { FAMILIES, moodValue } from './engine/tiles.ts';

const N = Number(process.argv[2] ?? 200);

const SETS: Record<string, [string, Partial<Variants>][]> = {
  adjacent: [
    ['base', {}],
    ['adjacent', { poseAdjacente: true }],
    ['nuit+mains', { nuitMecontent: true, mainsJusquauBout: true }],
    ['adj+n+m', { poseAdjacente: true, nuitMecontent: true, mainsJusquauBout: true }],
    ['adj+passions', { poseAdjacente: true, passions: true }],
  ],
  classement: [
    ['cercle fam', {}],
    ['cercle pass', { passions: true }],
    ['class. fam', { classement: true }],
    ['class. pass', { classement: true, passions: true }],
    ['cl.pass+n+m', { classement: true, passions: true, nuitMecontent: true, mainsJusquauBout: true }],
  ],
  passions: [
    ['base', {}],
    ['passions', { passions: true }],
    ['nuit+mains', { nuitMecontent: true, mainsJusquauBout: true }],
    ['pass+n+m', { passions: true, nuitMecontent: true, mainsJusquauBout: true }],
  ],
};
const CONFIGS: [string, Partial<Variants>][] = SETS[process.argv[3] ?? ''] ?? [
  ['base', {}],
  ['sabotage', { sabotage: true }],
  ['nuit méc.', { nuitMecontent: true }],
  ['mains', { mainsJusquauBout: true }],
  ['nuit+mains', { nuitMecontent: true, mainsJusquauBout: true }],
  ['les 3', { sabotage: true, nuitMecontent: true, mainsJusquauBout: true }],
];

function play(seed: number, levels: BotLevel[], rules: Partial<Variants>) {
  const g = new Game(seed, levels.map((_, i) => `J${i}`), rules);
  const rng = makeRng(seed * 7919 + 1);
  let steps = 0;
  while (!g.over && steps++ < 5000) apply(g, botCommand(g, rng, levels[g.current]));
  if (!g.over) throw new Error('partie bloquée');
  return g;
}

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const share = (a: boolean[]) => `${Math.round((100 * a.filter(Boolean).length) / (a.length || 1))} %`;
const f1 = (x: number) => x.toFixed(1);

/** Une ligne par mesure, une colonne par configuration. */
function table(title: string, rows: [string, (string | number)[]][]) {
  const w = 11;
  console.log(`\n${title}`);
  console.log(''.padEnd(34) + CONFIGS.map(([n]) => n.padStart(w)).join(''));
  for (const [label, cells] of rows) console.log(label.padEnd(34) + cells.map((c) => String(c).padStart(w)).join(''));
}

console.log(`L’Hôtel — mode Influence de famille — ${N} parties par configuration et par nombre de joueurs`);

for (const n of [2, 3, 4]) {
  const malins = CONFIGS.map(([, rules]) => Array.from({ length: N }, (_, k) => play(1000 * n + k, Array(n).fill('malin'), rules)));
  const hasards = CONFIGS.map(([, rules]) => Array.from({ length: N }, (_, k) => play(9000 * n + k, Array(n).fill('hasard'), rules)));
  const skill = CONFIGS.map(([, rules]) =>
    Array.from({ length: N }, (_, k) => play(50_000 + 1000 * n + k, ['malin', ...Array(n - 1).fill('hasard')], rules)),
  );
  const col = <T,>(f: (games: Game[], i: number) => T) => malins.map(f) as unknown as (string | number)[];
  table(`=== ${n} joueurs (automates malins, sauf dernière ligne) ===`, [
    ['Manches', col((gs) => f1(mean(gs.map((g) => g.round))))],
    ['Clients posés / refusés', col((gs) => `${f1(mean(gs.map((g) => g.stats.placements)))}/${f1(mean(gs.map((g) => g.discard.length)))}`)],
    ['Égalité pour la victoire', col((gs) => share(gs.map((g) => g.winners().length > 1)))],
    ['Score du gagnant (moyenne)', col((gs) => f1(mean(gs.map((g) => Math.max(...g.scores().map((s) => s.total))))))],
    ['Écart gagnant – dernier', col((gs) => f1(mean(gs.map((g) => { const t = g.scores().map((s) => s.total); return Math.max(...t) - Math.min(...t); }))))],
    ['Joueurs à score négatif', col((gs) => share(gs.flatMap((g) => g.scores().map((s) => s.total < 0))))],
    ['Pistes à +4 en fin', col((gs) => share(gs.flatMap((g) => FAMILIES.map((f) => moodValue(g.moods[f]) === 4))))],
    ['Pistes négatives en fin', col((gs) => share(gs.flatMap((g) => FAMILIES.map((f) => moodValue(g.moods[f]) < 0))))],
    ['Majorités partagées / partie', col((gs) => f1(mean(gs.map((g) => FAMILIES.filter((f) => g.leaders(f).length > 1).length))))],
    ['Poses qui retournent (malin)', col((gs) => share(gs.flatMap((g) => Array.from({ length: g.stats.placements }, (_, i) => i < g.stats.flippingPlacements))))],
    ['Poses qui retournent (hasard)', hasards.map((gs) => share(gs.flatMap((g) => Array.from({ length: g.stats.placements }, (_, i) => i < g.stats.flippingPlacements))))],
    ['Clients retournés / partie (malin)', col((gs) => f1(mean(gs.map((g) => g.stats.relationFlips + g.stats.rotations))))],
    ['Sauvetages / partie (malin)', col((gs) => f1(mean(gs.map((g) => g.stats.rescues))))],
    ['Sauvetages / partie (hasard)', hasards.map((gs) => f1(mean(gs.map((g) => g.stats.rescues))))],
    ['Attaques / partie (malin)', col((gs) => f1(mean(gs.map((g) => g.stats.attacks))))],
    ['1 malin vs hasard : victoires', skill.map((gs) => share(gs.map((g) => g.winners().includes(0))))],
  ]);
}
console.log(`\n(1 malin contre des joueurs au hasard : le hasard seul gagnerait 50 % / 33 % / 25 %.)`);
