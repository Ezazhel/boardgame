import type { Game } from './game.ts';
import type { Trait } from './tiles.ts';

/** Une décision du joueur actif. Le moteur est déterministe (graine) : rejouer les commandes rejoue la partie. */
export type Command =
  | { t: 'place'; hand: number; pos: number }
  | { t: 'refuse'; hand: number }
  | { t: 'rotate'; pos: number }
  | { t: 'family'; f: Trait };

export function apply(game: Game, cmd: Command): void {
  switch (cmd.t) {
    case 'place':
      return game.place(cmd.hand, cmd.pos);
    case 'refuse':
      return game.refuse(cmd.hand);
    case 'rotate':
      return game.rotate(cmd.pos);
    case 'family':
      return game.pickFamily(cmd.f);
  }
}
