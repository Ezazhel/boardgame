import type { Game } from './game.ts';
import type { ActionId } from './types.ts';

/**
 * Une décision de joueur. Le moteur est déterministe (graine) : rejouer la même
 * liste de commandes donne la même partie chez tous les joueurs.
 */
export type Command =
  | { t: 'play'; action: ActionId; monster?: number }
  | { t: 'keep'; ids: number[] }
  | { t: 'take'; ids: number[] }
  | { t: 'build'; id: number; slot?: number; pay?: number[] }
  | { t: 'idea'; id: number }
  | { t: 'discard'; ids: number[] }
  | { t: 'cancel' };

export function apply(game: Game, cmd: Command): void {
  switch (cmd.t) {
    case 'play':
      return game.play(cmd.action, cmd.monster);
    case 'keep':
      return game.keep(cmd.ids);
    case 'take':
      return game.take(cmd.ids);
    case 'build':
      return game.build(cmd.id, cmd.slot, cmd.pay);
    case 'idea':
      return game.idea(cmd.id);
    case 'discard':
      return game.discard(cmd.ids);
    case 'cancel':
      return game.cancel();
  }
}
