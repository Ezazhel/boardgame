import type { Game } from './game.ts';
import { ACTION_FAMILY, type ActionId, type Card, type Material } from './types.ts';

/** Monstres prêts de la famille qui correspond à cette action. */
function readyFor(game: Game, action: ActionId): (number | undefined)[] {
  const ids: (number | undefined)[] = [undefined];
  for (const m of game.tableau) if (!m.exhausted && m.card.family === ACTION_FAMILY[action]) ids.push(m.card.id);
  return ids;
}

/** Matériaux qui manquent pour les monstres visibles (main + rivière). */
function neededMaterials(game: Game): Map<Material, number> {
  const need = new Map<Material, number>();
  const have = new Map<Material, number>();
  for (const r of game.resources) for (const m of r.back) have.set(m, (have.get(m) ?? 0) + 1 / r.back.length);
  for (const c of [...game.hand, ...game.river])
    for (const m of c.cost) need.set(m, (need.get(m) ?? 0) + 1);
  for (const [m, n] of need) need.set(m, Math.max(0, n - (have.get(m) ?? 0)));
  return need;
}

function resourceValue(card: Card, need: Map<Material, number>): number {
  return Math.max(...card.back.map((m) => need.get(m) ?? 0)) + (card.back.length > 1 ? 0.5 : 0);
}

/** Un joueur glouton simple, pour simuler des parties et équilibrer les cartes. */
export function botTurn(game: Game): void {
  if (game.over) return;
  if (game.pending?.type === 'defausser') {
    const need = neededMaterials(game);
    const zone = game.pending.zone === 'hand' ? game.hand : game.resources;
    const value = (c: Card) =>
      game.pending?.type === 'defausser' && game.pending.zone === 'hand'
        ? (game.scoreWith(c) - game.score) / c.cost.length
        : resourceValue(c, need);
    const sorted = [...zone].sort((a, b) => value(a) - value(b));
    game.discard(sorted.slice(0, game.pending.count).map((c) => c.id));
    return;
  }

  // 1. Créer le meilleur monstre possible.
  if (game.canPlay('creer')) {
    let best: { monsterId?: number; cardId: number; score: number } | null = null;
    for (const mid of readyFor(game, 'creer')) {
      for (const o of game.buildOptions(mid)) {
        const gain = game.scoreWith(o.card) - game.score;
        const score = 10 + gain * 10 - o.payment.used.length - (mid === undefined ? 0 : 1);
        if (!best || score > best.score) best = { monsterId: mid, cardId: o.card.id, score };
      }
    }
    if (best) {
      game.play('creer', best.monsterId);
      game.build(best.cardId);
      return;
    }
  }

  // 2. Ramasser des morceaux, avec le meilleur charognard prêt.
  if (game.canPlay('ramasser')) {
    const mid = bestBy(readyFor(game, 'ramasser'), (id) => {
      const s = game.ramasserStats(id);
      return s.keep * 2 + s.draw;
    });
    game.play('ramasser', mid);
    const p = game.pending;
    if (p?.type === 'ramasser') {
      const need = neededMaterials(game);
      const sorted = [...p.drawn].sort((a, b) => resourceValue(b, need) - resourceValue(a, need));
      game.keep(sorted.slice(0, p.keep).map((c) => c.id));
    }
    return;
  }

  // 3. Fouiller le cimetière si la main est maigre.
  if (game.canPlay('fouiller') && game.hand.length < 4) {
    const mid = bestBy(readyFor(game, 'fouiller'), (id) => {
      const s = game.fouillerStats(id);
      return s.take * 2 + s.look;
    });
    game.play('fouiller', mid);
    const p = game.pending;
    if (p?.type === 'fouiller') {
      const value = (c: Card) => (game.scoreWith(c) - game.score) / c.cost.length;
      const sorted = [...p.looked].sort((a, b) => value(b) - value(a));
      game.take(sorted.slice(0, p.take).map((c) => c.id));
    }
    return;
  }

  // 4. Se reposer.
  const mid = bestBy(readyFor(game, 'repos'), (id) => {
    const s = game.reposStats(id);
    return s.draw + s.trophies * 3;
  });
  game.play('repos', mid);
}

function bestBy<T>(items: T[], score: (t: T) => number): T {
  return items.reduce((a, b) => (score(b) > score(a) ? b : a));
}
