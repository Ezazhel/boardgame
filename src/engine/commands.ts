import type { DrawFrom, Game } from './game.ts';
import type { ActionId } from './types.ts';

/**
 * Une décision de joueur. Le moteur est déterministe (graine) : rejouer la même
 * liste de commandes donne la même partie chez tous les joueurs.
 */
export type Command =
  | { t: 'play'; action: ActionId; monster?: number }
  | { t: 'draw'; from: DrawFrom; id?: number }
  | { t: 'send'; child: number; ids: number[] }
  | { t: 'build'; id: number; pay?: number[] }
  | { t: 'discard'; ids: number[] }
  | { t: 'keep'; ids: number[] }
  | { t: 'reactivate'; id: number }
  | { t: 'cancel' };

export function apply(game: Game, cmd: Command): void {
  switch (cmd.t) {
    case 'play':
      return game.play(cmd.action, cmd.monster);
    case 'draw':
      return game.draw(cmd.from, cmd.id);
    case 'send':
      return game.send(cmd.child, cmd.ids);
    case 'build':
      return game.build(cmd.id, cmd.pay);
    case 'discard':
      return game.discard(cmd.ids);
    case 'keep':
      return game.keep(cmd.ids);
    case 'reactivate':
      return game.reactivate(cmd.id);
    case 'cancel':
      return game.cancel();
  }
}
