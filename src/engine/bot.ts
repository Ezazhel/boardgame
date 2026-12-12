import type { Game } from './game.ts';
import { type ActionId, type Card, type Material } from './types.ts';

/**
 * Qui peut faire cette action : la carte action (undefined) si elle est dispo,
 * puis les monstres prêts de la bonne famille.
 */
function actors(game: Game, action: ActionId): (number | undefined)[] {
  const out: (number | undefined)[] = [];
  if (game.canPlay(action)) out.push(undefined);
  for (const m of game.tableau) if (game.canPlay(action, m.card.id)) out.push(m.card.id);
  return out;
}

/** Matériaux qui manquent pour les monstres visibles (main + rivière). */
function neededMaterials(game: Game): Map<Material, number> {
  const need = new Map<Material, number>();
  const have = new Map<Material, number>();
  for (const r of game.resources) for (const m of r.back) have.set(m, (have.get(m) ?? 0) + 1 / r.back.length);
  for (const c of [...game.hand, ...game.river]) for (const m of c.cost) if (m !== 'any') need.set(m, (need.get(m) ?? 0) + 1);
  for (const [m, n] of need) need.set(m, Math.max(0, n - (have.get(m) ?? 0)));
  return need;
}

function resourceValue(card: Card, need: Map<Material, number>): number {
  return Math.max(...card.back.map((m) => need.get(m) ?? 0)) + (card.back.length > 1 ? 0.5 : 0);
}

/** Préférer la carte action (on garde le passif du monstre), sinon le meilleur monstre. */
function pick(ids: (number | undefined)[], score: (id: number | undefined) => number): number | undefined {
  return ids.reduce((a, b) => (score(b) > score(a) ? b : a));
}

/** Un joueur glouton simple, pour simuler des parties et équilibrer les cartes. */
export function botTurn(game: Game): void {
  if (game.over) return;

  // 1. Capturer un quartier avec le monstre prêt le moins utile.
  for (let i = 0; i < game.quartiers.length; i++) {
    const ready = game.tableau.filter((m) => game.whyNotCapture(i, m.card.id) === null);
    if (ready.length) {
      const m = ready.reduce((a, b) => (a.card.cost.length <= b.card.cost.length ? a : b));
      game.capture(i, m.card.id);
      return;
    }
  }

  // 2. Créer le meilleur monstre possible.
  let best: { by?: number; cardId: number; score: number } | null = null;
  for (const by of actors(game, 'creer')) {
    for (const o of game.buildOptions(by)) {
      const gain = game.scoreWith(o.card) - game.score;
      const score = 10 + gain * 10 - o.payment.used.length - (by === undefined ? 0 : 1);
      if (!best || score > best.score) best = { by, cardId: o.card.id, score };
    }
  }
  if (best) {
    game.play('creer', best.by);
    game.build(best.cardId);
    return;
  }

  // 3. Ramasser des morceaux.
  const ramasseurs = actors(game, 'ramasser');
  if (ramasseurs.length) {
    const by = pick(ramasseurs, (id) => (id === undefined ? 0.5 : 0) + game.ramasserStats(id).keep * 2);
    game.play('ramasser', by);
    const p = game.pending;
    if (p?.type === 'ramasser') {
      const need = neededMaterials(game);
      const sorted = [...p.drawn].sort((a, b) => resourceValue(b, need) - resourceValue(a, need));
      game.keep(sorted.slice(0, p.keep).map((c) => c.id));
    }
    return;
  }

  // 4. Fouiller le cimetière si la main est maigre.
  const fouilleurs = actors(game, 'fouiller');
  if (fouilleurs.length && game.hand.length < 4) {
    const by = pick(fouilleurs, (id) => (id === undefined ? 0.5 : 0) + game.fouillerStats(id).take * 2);
    game.play('fouiller', by);
    const p = game.pending;
    if (p?.type === 'fouiller') {
      const value = (c: Card) => (game.scoreWith(c) - game.score) / c.cost.length;
      const sorted = [...p.looked].sort((a, b) => value(b) - value(a));
      game.take(sorted.slice(0, p.take).map((c) => c.id));
    }
    return;
  }

  // 5. Se reposer, avec le meilleur Dormeur s'il y en a un.
  const by = pick(actors(game, 'repos'), (id) => {
    const s = game.reposStats(id);
    return s.draw + s.trophies * 3;
  });
  game.play('repos', by);
}
