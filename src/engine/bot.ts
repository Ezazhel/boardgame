import { conditionCount, type Game } from './game.ts';
import { type ActionId, type Card, type Effect, type Material } from './types.ts';

/**
 * Personas de bot, pour simuler des stratégies :
 * - glouton : le plus de points par matériau dépensé ;
 * - petites : fonce sur les monstres à 1-2 matériaux et les pouvoirs qui aident à créer ;
 * - trophees : cherche les déclencheurs de 🏆 et les Dormeurs qui en donnent.
 */
export type Persona = 'glouton' | 'petites' | 'trophees';
export const PERSONAS: Persona[] = ['glouton', 'petites', 'trophees'];
export const PERSONA_NAME: Record<Persona, string> = {
  glouton: 'Glouton',
  petites: 'Rush petites cartes',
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

/** 🏆 que ce monstre devrait rapporter sur la partie (estimation). */
function trophyPotential(card: Card): number {
  let t = 0;
  for (const e of effectsOf(card)) {
    if (e.kind === 'trophy') t += e.points * (e.when.on === 'buildFamily' ? 2 : 2.5);
    if (e.kind === 'rest') t += e.trophies * 3;
  }
  return t;
}

/**
 * Gain de grille : gain immédiat sur la meilleure case, plus un peu de potentiel
 * (sa condition déjà fréquente dans la grille, ses points à lire plus tard).
 */
function gridGain(game: Game, card: Card): number {
  const best = game.bestSlot(card);
  if (!best) return -99;
  const cards = [...game.cards, card];
  const empty = game.freeSlots.length - 1;
  const potential = empty > 0 ? (conditionCount(card.condition, cards) * 0.6 + card.points) * Math.min(1, empty / 4) : 0;
  return best.gain + potential;
}

/** Ce que vaut ce monstre pour ce persona (plus c'est haut, plus il le veut). */
function cardValue(game: Game, card: Card, persona: Persona): number {
  const gain = gridGain(game, card);
  const n = card.cost.length;
  switch (persona) {
    case 'glouton':
      return (gain + 1) * (4 / n);
    case 'petites': {
      const helps = effectsOf(card).some((e) => e.kind === 'ignore' || e.kind === 'substitute' || e.kind === 'buildDraw');
      return gain + (n <= 2 ? 4 : n === 3 ? 0 : -3) + (n === 1 ? 2 : 0) + (helps ? 2 : 0);
    }
    case 'trophees':
      return gain * 0.7 + trophyPotential(card) + (card.cost.includes('any') ? 0.5 : 0);
  }
}

/** Préférer la carte action (on garde le passif du monstre), sinon le meilleur monstre. */
function pick(ids: (number | undefined)[], score: (id: number | undefined) => number): number | undefined {
  return ids.reduce((a, b) => (score(b) > score(a) ? b : a));
}

/** Joue un tour complet pour le joueur courant. */
export function botTurn(game: Game, persona: Persona = 'glouton'): void {
  if (game.over) return;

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
    const card = game.buildOptions(best.by).find((o) => o.card.id === best!.cardId)!.card;
    game.build(best.cardId, game.bestSlot(card)!.slot);
    return;
  }

  // 2 bis. Se reposer quand plusieurs monstres sont épuisés : ils redeviennent prêts (et retrouvent leur passif).
  if (game.tableau.filter((m) => m.exhausted).length >= REST_WHEN_EXHAUSTED) return rest(game, persona);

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

  // 4. Ramasser des morceaux.
  const ramasseurs = actors(game, 'ramasser');
  if (ramasseurs.length) {
    const by = pick(ramasseurs, (id) => (id === undefined ? 0.5 : 0) + game.ramasserStats(id).keep * 2);
    const need = neededMaterials(game, persona);
    game.play('ramasser', by);
    const p = game.pending;
    if (p?.type === 'ramasser') {
      const sorted = [...p.drawn].sort((a, b) => resourceValue(b, need) - resourceValue(a, need));
      game.keep(sorted.slice(0, p.keep).map((c) => c.id));
    }
    return;
  }

  rest(game, persona);
}

/** Nombre de monstres épuisés à partir duquel le bot se repose. */
const REST_WHEN_EXHAUSTED = 2;

/** Se reposer, avec le meilleur Dormeur s'il y en a un. */
function rest(game: Game, persona: Persona) {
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
