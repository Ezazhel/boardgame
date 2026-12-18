import type { DrawFrom, Game, Side } from './game.ts';

/**
 * Une décision de joueur. Le moteur est déterministe (graine) : rejouer la même
 * liste de commandes donne la même partie chez tous les joueurs.
 */
export type Command =
  /** Pose une carte de la main au début ou à la fin de la rivière. */
  | { t: 'play'; id: number; side?: Side }
  /** Repos simple : tous ses monstres redeviennent prêts, et pioche 1. */
  | { t: 'pass' }
  /** Après la rangée : active ce monstre (il fait l'action de sa famille avec son effet). */
  | { t: 'activate'; id: number }
  | { t: 'draw'; from: DrawFrom; id?: number }
  | { t: 'send'; child: number; ids: number[] }
  | { t: 'build'; id: number; pay?: number[] }
  | { t: 'discard'; ids: number[] }
  | { t: 'keep'; ids: number[] }
  | { t: 'reactivate'; id: number }
  /** Après la rivière : prend cette carte de la rivière. */
  | { t: 'take'; id: number }
  /** Renonce à la suite de l'action en cours, ou termine la phase de ses monstres. */
  | { t: 'skip' };

export function apply(game: Game, cmd: Command): void {
  switch (cmd.t) {
    case 'play':
      return game.play(cmd.id, cmd.side);
    case 'pass':
      return game.pass();
    case 'activate':
      return game.activate(cmd.id);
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
    case 'take':
      return game.take(cmd.id);
    case 'skip':
      return game.skip();
  }
}
