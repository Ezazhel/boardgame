import { apply, type Command } from './commands.ts';
import type { Game } from './game.ts';
import { FAMILIES, MOOD_MIN, MOOD_TOP, client, moodValue, type Family } from './tiles.ts';

/** malin : joue pour gagner (essaie chaque coup) ; hasard : coups légaux au hasard (pour les simulations). */
export type BotLevel = 'malin' | 'hasard';

/** Tous les coups légaux du joueur actif. */
export function legalCommands(g: Game): Command[] {
  const pend = g.pending;
  if (pend.type === 'rotation') return g.targets().map((pos) => ({ t: 'rotate', pos }));
  if (pend.type === 'relations') return g.circle.filter((f) => f !== pend.first).map((f) => ({ t: 'family', f }));
  const hand = g.player.hand;
  if (g.hotelFull()) return hand.map((_, h) => ({ t: 'refuse', hand: h }));
  return hand.flatMap((_, h) => g.placeable().map((pos): Command => ({ t: 'place', hand: h, pos })));
}

export function botCommand(g: Game, rng: () => number = Math.random, level: BotLevel = 'malin'): Command {
  const moves = legalCommands(g);
  if (level === 'hasard') return moves[Math.floor(rng() * moves.length)];
  const me = g.current;
  return pickBest(moves, (cmd) => valueAfter(g, cmd, me), rng);
}

/** Valeur de la position après ce coup, en résolvant au mieux l'effet qu'il déclenche. */
function valueAfter(g: Game, cmd: Command, me: number): number {
  const next = g.clone();
  apply(next, cmd);
  if (!next.over && next.current === me && next.pending.type !== 'place') {
    return Math.max(...legalCommands(next).map((c) => valueAfter(next, c, me)));
  }
  return evaluate(next, me);
}

/**
 * Où en serait chaque famille si tous ses clients présents partaient dans leur humeur actuelle ;
 * puis mon score projeté moins celui du meilleur adversaire. L'influence compte un peu en soi
 * (avoir une avance d'influence protège une majorité).
 */
export function evaluate(g: Game, me: number): number {
  const projected = projectedTracks(g);
  const scores = g.players.map(() => 0);
  for (const f of FAMILIES) {
    const v = moodValue(projected[f]);
    for (const i of g.leaders(f)) scores[i] += v;
  }
  const others = scores.filter((_, i) => i !== me);
  const margin = FAMILIES.reduce((s, f) => {
    const mine = g.players[me].influence[f];
    const best = Math.max(...g.players.filter((_, i) => i !== me).map((p) => p.influence[f]));
    return s + Math.sign(mine - best) * Math.sign(moodValue(projected[f]) || 0.5);
  }, 0);
  return scores[me] - Math.max(...others, -Infinity) + 0.25 * margin;
}

export function projectedTracks(g: Game): Record<Family, number> {
  const out = { ...g.moods };
  for (const p of g.occupied()) {
    const guest = g.rooms[p]!;
    const f = client(guest.client).family;
    out[f] = Math.max(MOOD_MIN, Math.min(MOOD_TOP, out[f] + guest.mood));
  }
  return out;
}

function pickBest<T>(items: T[], value: (x: T) => number, rng: () => number): T {
  let best: T[] = [];
  let top = -Infinity;
  for (const x of items) {
    const v = value(x);
    if (v > top + 1e-9) [best, top] = [[x], v];
    else if (Math.abs(v - top) <= 1e-9) best.push(x);
  }
  return best[Math.floor(rng() * best.length)];
}
