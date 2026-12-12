import { conditionCount, type Game } from './game.ts';
import { findPayment, rulesFrom, type Payment } from './payment.ts';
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

/** Ce que coûte de sacrifier cette carte : le monstre qu'on ne créera pas (au moins un peu). */
function sacrificeCost(game: Game, card: Card, persona: Persona): number {
  return 1 + Math.max(0, cardValue(game, card, persona)) * 0.5;
}

/** Le paiement qui sacrifie les cartes les moins désirées. */
export function cheapestPayment(game: Game, card: Card, persona: Persona, by?: number): Payment | null {
  const others = game.hand.filter((c) => c.id !== card.id);
  return findPayment(card.cost, others, rulesFrom(game.effects(by)), (c) => sacrificeCost(game, c, persona));
}

/** Matériaux qui manquent pour les monstres visés. */
function neededMaterials(game: Game, persona: Persona): Map<Material, number> {
  const need = new Map<Material, number>();
  const have = new Map<Material, number>();
  for (const r of game.hand) for (const m of r.back) have.set(m, (have.get(m) ?? 0) + 1 / r.back.length);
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
  // On paie en sacrifiant les cartes de la main qu'on regrette le moins.
  let best: { by?: number; card: Card; pay: Payment; score: number } | null = null;
  for (const by of actors(game, 'creer')) {
    for (const o of game.buildOptions(by)) {
      const pay = cheapestPayment(game, o.card, persona, by);
      if (!pay) continue;
      const pain = pay.used.reduce((s, c) => s + sacrificeCost(game, c, persona), 0);
      const score = 10 + cardValue(game, o.card, persona) * 3 - pain - (by === undefined ? 0 : 1);
      if (!best || score > best.score) best = { by, card: o.card, pay, score };
    }
  }
  if (best) {
    game.play('creer', best.by);
    game.build(best.card.id, game.bestSlot(best.card)!.slot, best.pay.used.map((c) => c.id));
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

  // 4. Ramasser (piocher des cartes).
  const ramasseurs = actors(game, 'ramasser');
  if (ramasseurs.length) {
    const by = pick(ramasseurs, (id) => (id === undefined ? 0.5 : 0) + game.ramasserStats(id).keep * 2);
    const need = neededMaterials(game, persona);
    game.play('ramasser', by);
    const p = game.pending;
    if (p?.type === 'ramasser') {
      // Une carte gardée vaut comme morceau, ou comme monstre à créer.
      const v = (c: Card) => Math.max(resourceValue(c, need), cardValue(game, c, persona) / 2);
      const sorted = [...p.drawn].sort((a, b) => v(b) - v(a));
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
    // On garde ce qui sert : monstres les plus désirés, ou morceaux les plus utiles.
    const need = neededMaterials(game, persona);
    const keepValue = (c: Card) => Math.max(cardValue(game, c, persona) / 2, resourceValue(c, need));
    const sorted = [...game.hand].sort((x, y) => keepValue(x) - keepValue(y));
    game.discard(sorted.slice(0, p.count).map((c) => c.id));
  }
}
