import { card } from './cards.ts';
import { apply, type Command } from './commands.ts';
import type { Game } from './game.ts';

/**
 * L'automate : glouton sur un tour. Il ne regarde jamais ses cartes cachées (elles
 * comptent 0 dans ses calculs) et estime qu'une carte retournée vaut en moyenne FLIP_VALUE.
 */
const FLIP_VALUE = 2;
/** Poids des points perdus par les adversaires quand son Roi entraîne les leurs. */
const HARM = 0.5;

function value(g: Game, me: number): number {
  const mine = g.score(me).total;
  const others = g.players.map((_, i) => (i === me ? 0 : g.score(i).total)).reduce((a, b) => a + b, 0);
  return mine - (HARM * others) / Math.max(1, g.players.length - 1);
}

/** Les commandes d'effet possibles (Botte ou Échange) au moment présent. */
function effectCommands(g: Game): Command[] {
  if (g.pending.type === 'move') return g.moveTargets().map((pos) => ({ t: 'move', pos }));
  if (g.pending.type === 'swap') return g.swapPairs().map(([a, b]) => ({ t: 'swap', a, b }));
  return [];
}

function best<T>(options: T[], score: (o: T) => number, rng: () => number): T {
  let top = options[0];
  let topScore = -Infinity;
  for (const o of options) {
    const s = score(o) + rng() * 0.01; // départage au hasard
    if (s > topScore) [top, topScore] = [o, s];
  }
  return top;
}

/** Le meilleur effet à jouer, et ce qu'il rapporte. */
function bestEffect(g: Game, me: number, rng: () => number): { cmd: Command; v: number } {
  const after = (c: Command) => {
    const sim = g.clone();
    apply(sim, c);
    return value(sim, me);
  };
  const cmd = best(effectCommands(g), after, rng);
  return { cmd, v: after(cmd) };
}

/** La prochaine commande de l'automate qui a la main. */
export function botCommand(g: Game, rng: () => number = Math.random): Command {
  const me = g.current;
  const pick = <T>(xs: T[]) => xs[Math.floor(rng() * xs.length)];
  switch (g.pending.type) {
    case 'setup':
    case 'flip': {
      // Une carte cachée en vaut une autre : il garde plutôt cachées celles qu'il pourra remplacer.
      const king = g.kingPos();
      const hidden = g.hiddenOf();
      const far = hidden.filter((p) => !g.placeTargets().includes(p) && p !== king);
      const pos = pick(far.length ? far : hidden);
      return { t: g.pending.type === 'setup' ? 'reveal' : 'flip', pos };
    }
    case 'move':
    case 'swap':
      return bestEffect(g, me, rng).cmd;
    case 'place': {
      const options: Command[] = g.river.flatMap((id) => g.placeTargets().map((pos): Command => ({ t: 'place', card: id, pos })));
      return best(
        options,
        (c) => {
          const sim = g.clone();
          apply(sim, c);
          let bonus = 0;
          if (sim.pending.type === 'flip') {
            // Il ne sait pas ce qu'il retournera : on passe directement à l'effet.
            bonus = FLIP_VALUE;
            sim.pending = { type: card((c as { card: number }).card).effect === 'botte' ? 'move' : 'swap' };
          }
          return bestEffect(sim, me, rng).v + bonus;
        },
        rng,
      );
    }
  }
}
