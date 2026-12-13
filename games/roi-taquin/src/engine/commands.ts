import type { Game } from './game.ts';

/**
 * Une décision du joueur actif. Le moteur est déterministe (graine) : rejouer la même
 * liste de commandes donne la même partie chez tous les joueurs.
 */
export type Command =
  | { t: 'reveal'; pos: number }
  | { t: 'place'; card: number; pos: number }
  | { t: 'flip'; pos: number }
  | { t: 'move'; pos: number }
  | { t: 'swap'; a: number; b: number };

export function apply(game: Game, cmd: Command): void {
  switch (cmd.t) {
    case 'reveal':
      return game.reveal(cmd.pos);
    case 'place':
      return game.place(cmd.card, cmd.pos);
    case 'flip':
      return game.flip(cmd.pos);
    case 'move':
      return game.move(cmd.pos);
    case 'swap':
      return game.swap(cmd.a, cmd.b);
  }
}
