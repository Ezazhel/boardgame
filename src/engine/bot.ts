import type { Game, Pile } from './game.ts';
import { progress } from './quartiers.ts';
import { type ActionId, type Card, type Effect, type Material } from './types.ts';

/**
 * Personas de bot, pour simuler des stratégies :
 * - glouton : le plus de points par matériau dépensé ;
 * - petites : fonce sur les monstres à 1-2 matériaux et les pouvoirs qui aident à créer ;
 * - quartiers : construit pour remplir les conditions des quartiers et les capturer ;
 * - trophees : cherche les déclencheurs de 🏆 et les Dormeurs qui en donnent.
 */
export type Persona = 'glouton' | 'petites' | 'quartiers' | 'trophees';
export const PERSONAS: Persona[] = ['glouton', 'petites', 'quartiers', 'trophees'];
export const PERSONA_NAME: Record<Persona, string> = {
  glouton: 'Glouton',
  petites: 'Rush petites cartes',
  quartiers: 'Rush quartiers',
  trophees: 'Rush trophées',
};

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

/** Monstres que ce bot vise : ceux de la main et de la rivière qu'il valorise. */
function wanted(game: Game, persona: Persona): Card[] {
  return [...game.hand, ...game.river].filter((c) => cardValue(game, c, persona) > 2);
}

/** Matériaux qui manquent pour les monstres visés. */
function neededMaterials(game: Game, persona: Persona): Map<Material, number> {
  const need = new Map<Material, number>();
  const have = new Map<Material, number>();
  for (const r of game.resources) for (const m of r.back) have.set(m, (have.get(m) ?? 0) + 1 / r.back.length);
  for (const c of wanted(game, persona))
    for (const m of c.cost) if (m !== 'any') need.set(m, (need.get(m) ?? 0) + 1);
  for (const [m, n] of need) need.set(m, Math.max(0, n - (have.get(m) ?? 0)));
  return need;
}

function resourceValue(card: Card, need: Map<Material, number>): number {
  return Math.max(...card.back.map((m) => need.get(m) ?? 0)) + (card.back.length > 1 ? 0.5 : 0);
}

const effectsOf = (c: Card): Effect[] => (c.passive ? [c.passive, c.active] : [c.active]);

/** Avance vers les quartiers non capturés si on ajoutait ce monstre. */
function quartierGain(game: Game, card: Card): number {
  let gain = 0;
  for (const slot of game.quartiers) {
    if (slot.capturedBy) continue;
    const [have, need] = progress(slot.quartier.condition, game.cards);
    const [after] = progress(slot.quartier.condition, [...game.cards, card]);
    gain += (Math.min(after, need) - Math.min(have, need)) / need;
  }
  return gain;
}

/** 🏆 que ce monstre devrait rapporter sur la partie (estimation). */
function trophyPotential(card: Card): number {
  let t = 0;
  for (const e of effectsOf(card)) {
    if (e.kind === 'trophy') t += e.points * (e.when.on === 'buildFamily' ? 2 : 2.5);
    if (e.kind === 'rest') t += e.trophies * 3;
  }
  return t;
}

/** Ce que vaut ce monstre pour ce persona (plus c'est haut, plus il le veut). */
function cardValue(game: Game, card: Card, persona: Persona): number {
  const gain = game.scoreWith(card) - game.score;
  const n = card.cost.length;
  switch (persona) {
    case 'glouton':
      return (gain + 1) * (4 / n);
    case 'petites': {
      const helps = effectsOf(card).some((e) => e.kind === 'ignore' || e.kind === 'substitute' || e.kind === 'buildDraw');
      return gain + (n <= 2 ? 4 : n === 3 ? 0 : -3) + (n === 1 ? 2 : 0) + (helps ? 2 : 0);
    }
    case 'quartiers':
      return gain * 0.5 + quartierGain(game, card) * 8;
    case 'trophees':
      return gain * 0.7 + trophyPotential(card) + (card.cost.includes('any') ? 0.5 : 0);
  }
}

/** Préférer la carte action (on garde le passif du monstre), sinon le meilleur monstre. */
function pick(ids: (number | undefined)[], score: (id: number | undefined) => number): number | undefined {
  return ids.reduce((a, b) => (score(b) > score(a) ? b : a));
}

/** Le dos du dessus des pioches est visible : on ramasse là où il y a ce qu'on cherche. */
function choosePile(game: Game, need: Map<Material, number>): Pile {
  const top = (p: Pile) => game.piles[p][game.piles[p].length - 1];
  const v = (p: Pile) => (top(p) ? resourceValue(top(p), need) : -1);
  return v(1) > v(0) ? 1 : 0;
}

/** Joue un tour complet pour le joueur courant. */
export function botTurn(game: Game, persona: Persona = 'glouton'): void {
  if (game.over) return;

  // 0. Bonus Créer offert par un autre joueur : le meilleur petit monstre, s'il vaut le coup.
  if (game.pending?.type === 'suivre') {
    const opts = game.followOptions().filter((o) => cardValue(game, o.card, persona) > 0);
    const best = opts.sort((a, b) => cardValue(game, b.card, persona) - cardValue(game, a.card, persona))[0];
    game.follow(best ? best.card.id : null);
    return;
  }

  // 1. Capturer un quartier avec le monstre prêt le moins utile.
  for (let i = 0; i < game.quartiers.length; i++) {
    const ready = game.tableau.filter((m) => game.whyNotCapture(i, m.card.id) === null);
    if (ready.length) {
      const m = ready.reduce((a, b) => (a.card.cost.length <= b.card.cost.length ? a : b));
      game.capture(i, m.card.id);
      return;
    }
  }

  // 2. Créer le monstre que ce persona préfère.
  let best: { by?: number; cardId: number; score: number } | null = null;
  for (const by of actors(game, 'creer')) {
    for (const o of game.buildOptions(by)) {
      const score = 10 + cardValue(game, o.card, persona) * 3 - o.payment.used.length * 0.5 - (by === undefined ? 0 : 1);
      if (!best || score > best.score) best = { by, cardId: o.card.id, score };
    }
  }
  if (best) {
    game.play('creer', best.by);
    game.build(best.cardId);
    return;
  }

  // 3. Fouiller si rien d'intéressant en vue.
  const fouilleurs = actors(game, 'fouiller');
  if (fouilleurs.length && wanted(game, persona).length < 2) {
    const by = pick(fouilleurs, (id) => (id === undefined ? 0.5 : 0) + game.fouillerStats(id).take * 2);
    game.play('fouiller', by);
    const p = game.pending;
    if (p?.type === 'fouiller') {
      const sorted = [...p.looked].sort((a, b) => cardValue(game, b, persona) - cardValue(game, a, persona));
      game.take(sorted.slice(0, p.take).map((c) => c.id));
    }
    return;
  }

  // 4. Ramasser des morceaux, dans la pioche dont le dessus est utile.
  const ramasseurs = actors(game, 'ramasser');
  if (ramasseurs.length) {
    const by = pick(ramasseurs, (id) => (id === undefined ? 0.5 : 0) + game.ramasserStats(id).keep * 2);
    const need = neededMaterials(game, persona);
    game.play('ramasser', by, choosePile(game, need));
    const p = game.pending;
    if (p?.type === 'ramasser') {
      const sorted = [...p.drawn].sort((a, b) => resourceValue(b, need) - resourceValue(a, need));
      game.keep(sorted.slice(0, p.keep).map((c) => c.id));
    }
    return;
  }

  // 5. Se reposer, avec le meilleur Dormeur s'il y en a un.
  const by = pick(actors(game, 'repos'), (id) => {
    const s = game.reposStats(id);
    return s.draw + s.trophies * (persona === 'trophees' ? 5 : 3);
  });
  game.play('repos', by);
  finishRest(game, persona);
}

/** Termine un repos : choisir l'idée de la rivière, puis défausser jusqu'à la limite. */
function finishRest(game: Game, persona: Persona) {
  if (game.pending?.type === 'repos') {
    const best = game.river.reduce((a, b) => (cardValue(game, b, persona) > cardValue(game, a, persona) ? b : a));
    game.idea(best.id);
  }
  const p = game.pending;
  if (p?.type === 'defausse') {
    // On garde ce qui sert : idées les plus désirées, ressources les plus utiles pour elles.
    const need = neededMaterials(game, persona);
    const keepValue = (c: Card) =>
      game.hand.includes(c) ? cardValue(game, c, persona) / 2 : resourceValue(c, need) + 0.25;
    const sorted = [...game.hand, ...game.resources].sort((x, y) => keepValue(x) - keepValue(y));
    game.discard(sorted.slice(0, p.count).map((c) => c.id));
  }
}
