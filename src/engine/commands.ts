import type { Game, Pile } from './game.ts';
import type { ActionId } from './types.ts';

/**
 * Une décision de joueur. Le moteur est déterministe (graine) : rejouer la même
 * liste de commandes donne la même partie chez tous les joueurs.
 */
export type Command =
  | { t: 'play'; action: ActionId; monster?: number; pile?: Pile }
  | { t: 'keep'; ids: number[] }
  | { t: 'take'; ids: number[] }
  | { t: 'build'; id: number }
  | { t: 'capture'; quartier: number; monster: number }
  | { t: 'idea'; id: number }
  | { t: 'discard'; ids: number[] }
  | { t: 'follow'; id: number | null }
  | { t: 'cancel' };

export function apply(game: Game, cmd: Command): void {
  switch (cmd.t) {
    case 'play':
      return game.play(cmd.action, cmd.monster, cmd.pile);
    case 'keep':
      return game.keep(cmd.ids);
    case 'take':
      return game.take(cmd.ids);
    case 'build':
      return game.build(cmd.id);
    case 'capture':
      return game.capture(cmd.quartier, cmd.monster);
    case 'idea':
      return game.idea(cmd.id);
    case 'discard':
      return game.discard(cmd.ids);
    case 'follow':
      return game.follow(cmd.id);
    case 'cancel':
      return game.cancel();
  }
}
