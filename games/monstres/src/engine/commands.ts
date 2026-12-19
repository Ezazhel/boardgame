import type { DrawFrom, Game } from './game.ts';

/**
 * Une décision de joueur. Le moteur est déterministe (graine) : rejouer la même
 * liste de commandes donne la même partie chez tous les joueurs.
 */
export type Command =
  /** Pose une carte de la main à droite de la rivière. */
  | { t: 'play'; id: number }
  /** Repos simple : tous ses monstres redeviennent prêts, et pioche 2. */
  | { t: 'pass' }
  /** Effrayer, au lieu de poser une carte : une équipe effraie un enfant (elle s'épuise). */
  | { t: 'scare' }
  /** Dans la ligne de ses monstres : active le monstre en cours (il fait l'action de sa famille avec son effet). */
  | { t: 'activate'; id: number }
  | { t: 'draw'; from: DrawFrom; id?: number }
  | { t: 'send'; child: number; ids: number[] }
  | { t: 'build'; id: number; pay?: number[] }
  | { t: 'discard'; ids: number[] }
  | { t: 'keep'; ids: number[] }
  | { t: 'reactivate'; id: number }
  /** Renonce à la suite de l'action en cours ; dans la ligne de ses monstres, passe ce monstre (`all` : tous). */
  | { t: 'skip'; all?: boolean }
  /** « Fin de tour » : passe la main. */
  | { t: 'end' };

export function apply(game: Game, cmd: Command): void {
  switch (cmd.t) {
    case 'play':
      return game.play(cmd.id);
    case 'pass':
      return game.pass();
    case 'scare':
      return game.scare();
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
    case 'skip':
      return game.skip(cmd.all);
    case 'end':
      return game.endTurn();
  }
}
