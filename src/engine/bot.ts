import { collectionScore, traitMet, type DrawFrom, type Game } from './game.ts';
import { findPayment, rulesFrom, type Payment } from './payment.ts';
import { type ActionId, type Card, type Child, type Effect, type Material, type Monster } from './types.ts';

/**
 * Personas de bot, pour simuler des stratégies :
 * - glouton : de gros monstres effrayants, les enfants qui rapportent le plus ;
 * - petites : beaucoup de petits monstres pas chers, les enfants faciles ;
 * - trophees : cherche les déclencheurs de 🏆 et les Dormeurs qui en donnent.
 */
export type Persona = 'glouton' | 'petites' | 'trophees';
export const PERSONAS: Persona[] = ['glouton', 'petites', 'trophees'];
export const PERSONA_NAME: Record<Persona, string> = {
  glouton: 'Glouton',
  petites: 'Rush petites cartes',
  trophees: 'Rush trophées',
};

/** Qui peut faire cette action : l'action par défaut (undefined), puis les monstres prêts de la bonne famille. */
function actors(game: Game, action: ActionId): (number | undefined)[] {
  const out: (number | undefined)[] = [];
  if (game.canPlay(action)) out.push(undefined);
  for (const m of game.tableau) if (game.canPlay(action, m.card.id)) out.push(m.card.id);
  return out;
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

/** Ce que rapportent ses pouvoirs (en gros). */
function powerValue(card: Card): number {
  let v = 0;
  for (const e of effectsOf(card)) {
    if (e.kind === 'envoyer') v += e.fear * 1.2 + (e.symbol ? 1.2 : 0);
    if (e.kind === 'piocher') v += e.cards;
    if (e.kind === 'substitute' || e.kind === 'ignore' || e.kind === 'buildDraw') v += 0.8;
    if (e.kind === 'rest') v += e.draw * 0.5;
  }
  return v;
}

/** Ce que vaut ce monstre pour ce persona (plus c'est haut, plus il le veut). */
function cardValue(game: Game, card: Card, persona: Persona): number {
  const n = card.cost.length;
  // Au-delà de 7 ouvriers, un de plus sert moins.
  const crowd = Math.max(0, game.tableau.length - 6) * 0.8;
  const mine = game.monstersOf(game.current);
  const collection = collectionScore([...mine, card]) - collectionScore(mine);
  const base = card.fear * 2 + card.points * 1.5 + collection * 1.5 + powerValue(card) - crowd;
  switch (persona) {
    case 'glouton':
      return base * (3 / (n + 1)) + card.fear;
    case 'petites':
      return base + (n <= 2 ? 3 : n === 3 ? 0 : -2);
    case 'trophees':
      return base * 0.6 + trophyPotential(card) + (card.cost.includes('any') ? 0.5 : 0);
  }
}

/** Ce que coûte de sacrifier cette carte : le monstre qu'on ne créera pas (au moins un peu). */
function sacrificeCost(game: Game, card: Card, persona: Persona): number {
  return 1 + Math.max(0, cardValue(game, card, persona)) * 0.3;
}

/** Le paiement qui sacrifie les cartes les moins désirées. */
export function cheapestPayment(game: Game, card: Card, persona: Persona, by?: number): Payment | null {
  const others = game.hand.filter((c) => c.id !== card.id);
  return findPayment(card.cost, others, rulesFrom(game.effects(by)), (c) => sacrificeCost(game, c, persona));
}

/** Monstres que ce bot vise : ceux de la main et de la rivière qu'il valorise. */
function wanted(game: Game, persona: Persona): Card[] {
  return [...game.hand, ...game.river].filter((c) => cardValue(game, c, persona) > 4);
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

function partValue(card: Card, need: Map<Material, number>): number {
  return Math.max(...card.back.map((m) => need.get(m) ?? 0)) + (card.back.length > 1 ? 0.5 : 0);
}

/** Une carte en main vaut comme monstre à créer, ou comme morceau à sacrifier. */
function keepValue(game: Game, card: Card, persona: Persona, need: Map<Material, number>): number {
  return Math.max(cardValue(game, card, persona) / 3, partValue(card, need));
}

/** Préférer l'action par défaut (on garde le passif du monstre), sinon le meilleur monstre. */
function pick(ids: (number | undefined)[], score: (id: number | undefined) => number): number | undefined {
  return ids.reduce((a, b) => (score(b) > score(a) ? b : a));
}

// ------------------------------------------------------------------ missions

interface Mission {
  by?: number;
  child: Child;
  ids: number[];
  score: number;
}

/** Ce qu'on perd en envoyant ce monstre : il ne revient pas (ses points restent, ses pouvoirs partent). */
const lossOf = (card: Card) => powerValue(card) + 0.5;

/**
 * L'équipe la plus économe pour cet enfant : on prend d'abord un monstre qui remplit la phobie
 * (si la Goule activée ne la donne pas), puis les plus rentables (Frayeur / perte),
 * puis on retire ceux qui ne servent à rien. La Goule activée reste en retrait.
 */
function teamFor(game: Game, child: Child, by?: number): number[] | null {
  const pool = game.ready.filter((m) => m.card.id !== by);
  const bonus = game.envoyerBonus(by);
  const symbols = game.envoyerSymbols(by);
  const team: Monster[] = [];
  const fearOf = (t: Monster[]) => t.reduce((s, m) => s + m.card.fear, 0) + bonus;
  const ok = (t: Monster[]) => traitMet(child, t.map((m) => m.card), symbols);
  if (!ok(team)) {
    const fit = pool.filter((m) => traitMet(child, [m.card])).sort((a, b) => lossOf(a.card) - lossOf(b.card))[0];
    if (!fit) return null;
    team.push(fit);
  }
  const rest = pool
    .filter((m) => !team.includes(m))
    .sort((a, b) => b.card.fear / lossOf(b.card) - a.card.fear / lossOf(a.card));
  while ((fearOf(team) < child.fear || team.length === 0) && rest.length) team.push(rest.shift()!);
  if (fearOf(team) < child.fear || !team.length) return null;
  for (const m of [...team].sort((a, b) => lossOf(b.card) - lossOf(a.card))) {
    const without = team.filter((x) => x !== m);
    if (without.length && fearOf(without) >= child.fear && ok(without)) team.splice(team.indexOf(m), 1);
  }
  return team.map((m) => m.card.id);
}

function bestMission(game: Game, persona: Persona): Mission | null {
  let best: Mission | null = null;
  for (const by of actors(game, 'envoyer')) {
    for (const child of game.kidRiver) {
      const ids = teamFor(game, child, by);
      if (!ids) continue;
      const loss = ids.reduce((s, id) => s + lossOf(game.monster(id)!.card), 0);
      const gain = child.points + child.trophies;
      const worth = persona === 'petites' ? gain * 2 + 3 : gain * 3;
      const score = worth - loss * 1.2 - (by === undefined ? 0 : 0.5);
      if (!best || score > best.score) best = { by, child, ids, score };
    }
  }
  return best;
}

// ------------------------------------------------------------------ pioche

/** Prend les cartes une à une : la rivière ou le cimetière si ça vaut le coup, sinon la pioche. */
function drawAll(game: Game, persona: Persona) {
  while (game.pending?.type === 'piocher') {
    const need = neededMaterials(game, persona);
    const v = (c: Card) => keepValue(game, c, persona, need);
    let from: DrawFrom = 'pioche';
    let id: number | undefined;
    let bestV = 2.2; // une carte cachée vaut ça, en moyenne
    for (const c of game.river)
      if (v(c) > bestV) {
        bestV = v(c);
        from = 'riviere';
        id = c.id;
      }
    const top = game.graveyard[game.graveyard.length - 1];
    if (top && v(top) > bestV) {
      from = 'cimetiere';
      id = undefined;
    }
    if (from === 'pioche' && game.deck.length + game.graveyard.length === 0) {
      if (game.river.length) game.draw('riviere', game.river[0].id);
      else return;
    } else game.draw(from, id);
  }
}

// ------------------------------------------------------------------ tour

/** Nombre de monstres épuisés à partir duquel le bot se repose. */
const REST_WHEN_EXHAUSTED = 3;

/** Joue un tour complet pour le joueur courant. */
export function botTurn(game: Game, persona: Persona = 'glouton'): void {
  if (game.over) return;

  // 1. Effrayer un enfant, si une équipe prête le peut.
  const mission = bestMission(game, persona);
  if (mission && mission.score > 2) {
    game.play('envoyer', mission.by);
    game.send(mission.child.id, mission.ids);
    return;
  }

  // 2. Créer le monstre que ce persona préfère, en sacrifiant les cartes qu'il regrette le moins.
  let best: { by?: number; card: Card; pay: Payment; score: number } | null = null;
  for (const by of actors(game, 'creer')) {
    for (const o of game.buildOptions(by)) {
      const pay = cheapestPayment(game, o.card, persona, by);
      if (!pay) continue;
      const pain = pay.used.reduce((s, c) => s + sacrificeCost(game, c, persona), 0);
      const score = cardValue(game, o.card, persona) * 2 - pain - (by === undefined ? 0 : 1);
      if (!best || score > best.score) best = { by, card: o.card, pay, score };
    }
  }
  if (best && best.score > 0) {
    game.play('creer', best.by);
    game.build(best.card.id, best.pay.used.map((c) => c.id));
    return;
  }

  // 3. Se reposer quand plusieurs monstres sont épuisés : ils redeviennent prêts.
  const tired = game.tableau.filter((m) => m.exhausted).length;
  if (tired >= REST_WHEN_EXHAUSTED || (tired > 0 && game.ready.length === 0 && game.hand.length >= 5))
    return rest(game, persona);

  // 4. Piocher.
  const piocheurs = actors(game, 'piocher');
  if (piocheurs.length) {
    const by = pick(piocheurs, (id) => (id === undefined ? 0.5 : 0) + game.piocherStats(id) * 2);
    game.play('piocher', by);
    drawAll(game, persona);
    return;
  }

  rest(game, persona);
}

/** Se reposer, avec le meilleur Dormeur s'il y en a un. */
function rest(game: Game, persona: Persona) {
  const by = pick(actors(game, 'repos'), (id) => {
    const s = game.reposStats(id);
    return s.draw + s.trophies * (persona === 'trophees' ? 5 : 3);
  });
  game.play('repos', by);
  drawAll(game, persona);
  const p = game.pending;
  if (p?.type === 'defausse') {
    const need = neededMaterials(game, persona);
    const sorted = [...game.hand].sort((x, y) => keepValue(game, x, persona, need) - keepValue(game, y, persona, need));
    game.discard(sorted.slice(0, p.count).map((c) => c.id));
  }
}
