import { collectionScore, phobiaMet, type DrawFrom, type Game } from './game.ts';
import { findPayment, type Payment } from './payment.ts';
import { FAMILY_ACTION, VARIANT, type ActionId, type Card, type Child, type Family, type Material, type Monster } from './types.ts';

/**
 * Personas de bot, pour simuler des stratégies :
 * - glouton : de gros monstres effrayants, les enfants qui rapportent le plus ;
 * - petites : beaucoup de petits monstres pas chers, les enfants faciles ;
 * - trophees : cherche les Dormeurs qui donnent des 🏆 ;
 * - moteur : mise sur une famille (celle dont il a le plus de monstres), garde ses monstres prêts
 *   (il ne les envoie pas en mission) et prend les passifs ∞.
 */
export type Persona = 'glouton' | 'petites' | 'trophees' | 'moteur';
export const PERSONAS: Persona[] = ['glouton', 'petites', 'trophees', 'moteur'];
export const PERSONA_NAME: Record<Persona, string> = {
  glouton: 'Glouton',
  petites: 'Rush petites cartes',
  trophees: 'Rush trophées',
  moteur: 'Moteur',
};

/** La famille sur laquelle le bot « moteur » mise : celle dont il a le plus de monstres (tableau, puis main). */
export function engineFamily(game: Game): Family {
  const n: Record<Family, number> = { rond: 0.5, carre: 0.4, triangle: 0, croix: 0 };
  for (const m of game.tableau) if (!m.card.starter) n[m.card.family] += 2;
  for (const c of game.hand) n[c.family] += 0.3;
  return (Object.keys(n) as Family[]).reduce((a, b) => (n[b] > n[a] ? b : a));
}

/** Qui peut faire cette action : sans monstre (Envoyer, Repos), puis les monstres prêts de la bonne famille. */
function actors(game: Game, action: ActionId): (number | undefined)[] {
  const out: (number | undefined)[] = [];
  if (game.canPlay(action)) out.push(undefined);
  for (const m of game.tableau) if (game.canPlay(action, m.card.id)) out.push(m.card.id);
  return out;
}

/** 🏆 que ce monstre devrait rapporter sur la partie (estimation). */
function trophyPotential(card: Card): number {
  return (card.effect.trophies ?? 0) * 3;
}

/** Ce que rapporte son pouvoir (en gros). */
function powerValue(card: Card): number {
  const e = card.effect;
  return corePower(e) + (e.kind === 'rest' ? 0 : (e.trophies ?? 0));
}

function corePower(e: Card['effect']): number {
  switch (e.kind) {
    case 'envoyer':
      return e.fear * 1.2 + (e.symbol ? 1.2 : 0);
    case 'piocher':
      return e.cards - 1 + (e.plus ? 0.8 : 0);
    case 'regard':
      return e.keep - 0.6 + e.look * 0.15;
    case 'ignore':
      return 1.2 * (e.count ?? 1);
    case 'substitute':
    case 'buildDraw':
      return 1.2;
    case 'rest':
      return e.draw * 0.5 + e.trophies + (e.plus ? 0.4 : 0);
    case 'reactive':
      return e.family ? 0.4 : 0.6;
    case 'passive':
      // Toujours actif, sans prendre d'action : vaut un peu plus qu'un bonus à activer.
      return (e.ignore ? 1.6 : 0) + (e.draw ?? 0) * 1.2 + (e.fear ?? 0) * 1.6 + (e.rest ?? 0) * 0.8;
    case 'creer':
      return 1;
  }
}

/** Ce que vaut ce monstre pour ce persona (plus c'est haut, plus il le veut). */
function cardValue(game: Game, card: Card, persona: Persona): number {
  const n = card.cost.length;
  // Au-delà de 7 ouvriers, un de plus sert moins.
  const crowd = Math.max(0, game.tableau.length - 6) * 0.8;
  const mine = game.monstersOf(game.current);
  const collection = collectionScore([...mine, card]) - collectionScore(mine);
  // Un monstre de la famille dont un enfant de la rivière a peur, quand on n'en a pas de prêt.
  const have = new Set(game.senders().map((m) => m.card.family));
  const phobia = game.kidRiver.some((k) => k.phobia === card.family && !have.has(card.family)) ? 3 : 0;
  const base = card.fear * 2 + card.points * 1.5 + collection * 1.5 + powerValue(card) + phobia - crowd;
  switch (persona) {
    case 'glouton':
      return base * (3 / (n + 1)) + card.fear;
    case 'petites':
      return base + (n <= 2 ? 3 : n === 3 ? 0 : -2);
    case 'trophees':
      return base * 0.6 + trophyPotential(card) + (card.cost.includes('any') ? 0.5 : 0);
    case 'moteur': {
      // Chaque monstre de plus dans la famille du moteur ajoute un bonus à chaque activation (variante).
      const f = engineFamily(game);
      const own = card.family === f ? 4 + (VARIANT.ramp ? 2 : 0) : 0;
      const passive = card.effect.kind === 'passive' ? 3 : 0;
      return base * 0.8 + own + passive + (n <= 2 ? 1 : 0);
    }
  }
}

/** Ce que coûte de sacrifier cette carte : le monstre qu'on ne créera pas (au moins un peu). */
function sacrificeCost(game: Game, card: Card, persona: Persona): number {
  return 1 + Math.max(0, cardValue(game, card, persona)) * 0.3;
}

/** Le paiement qui sacrifie les cartes les moins désirées. */
export function cheapestPayment(game: Game, card: Card, persona: Persona, by?: number): Payment | null {
  const others = game.hand.filter((c) => c.id !== card.id);
  return findPayment(card.cost, others, game.payRules(by), (c) => sacrificeCost(game, c, persona));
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

/** Le meilleur acteur selon ce score. */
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
const baseLoss = (card: Card) => powerValue(card) + 0.5;

/**
 * L'équipe la plus économe pour cet enfant : on prend d'abord un monstre qui remplit la phobie
 * (si la Goule activée ne la donne pas), puis les plus rentables (Frayeur / perte),
 * puis on retire ceux qui ne servent à rien. La Goule activée reste en retrait.
 */
function teamFor(game: Game, child: Child, by?: number, keep?: Family): number[] | null {
  // Le moteur garde sa famille : il ne l'envoie qu'en dernier recours.
  const lossOf = (c: Card) => baseLoss(c) + (keep && c.family === keep ? 6 : 0) + (c.effect.kind === 'passive' ? 4 : 0);
  const pool = game.senders(by);
  const bonus = game.envoyerBonus(by);
  const symbols = game.envoyerSymbols(by);
  const team: Monster[] = [];
  const fearOf = (t: Monster[]) => t.reduce((s, m) => s + m.card.fear, 0) + bonus;
  const ok = (t: Monster[]) => phobiaMet(child, t.map((m) => m.card), symbols);
  if (!ok(team)) {
    const fit = pool.filter((m) => phobiaMet(child, [m.card])).sort((a, b) => lossOf(a.card) - lossOf(b.card))[0];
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
  const keep = persona === 'moteur' ? engineFamily(game) : undefined;
  // Variante : seul le plus effrayant reste sous l'enfant, les autres reviennent.
  const lost = (ids: number[]) => {
    const cards = ids.map((id) => game.monster(id)!.card);
    const stays = VARIANT.ramp && !VARIANT.flow ? [...cards].sort((a, b) => b.fear - a.fear).slice(0, 1) : cards;
    return stays.reduce((s, c) => s + baseLoss(c) + (keep && c.family === keep ? 6 : 0), 0);
  };
  for (const by of actors(game, 'envoyer')) {
    for (const child of game.kidRiver) {
      const ids = teamFor(game, child, by, keep);
      if (!ids) continue;
      const loss = lost(ids);
      const gain = child.points + (child.bonus ? 1.5 : 0);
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
    const p = game.pending;
    const need = neededMaterials(game, persona);
    const v = (c: Card) => keepValue(game, c, persona, need);
    const top = game.graveyard[game.graveyard.length - 1];
    // Dernière carte : une carte visible qui donne le morceau demandé.
    if (p.left === 0 && p.need) {
      const opts = game.visibleWith(p.need).sort((a, b) => v(b) - v(a));
      if (opts[0] === top) game.draw('cimetiere');
      else game.draw('riviere', opts[0].id);
      continue;
    }
    let from: DrawFrom = 'pioche';
    let id: number | undefined;
    let bestV = 2.2; // une carte cachée vaut ça, en moyenne
    for (const c of game.river)
      if (v(c) > bestV) {
        bestV = v(c);
        from = 'riviere';
        id = c.id;
      }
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

/** Créer le monstre que ce persona préfère (null si rien ne vaut le coup). */
function bestBuild(game: Game, persona: Persona, by?: number) {
  let best: { card: Card; pay: Payment; score: number } | null = null;
  for (const o of game.buildOptions(by)) {
    const pay = cheapestPayment(game, o.card, persona, by);
    if (!pay) continue;
    // Un enfant rendu : ses points sont perdus (son équipe, elle, compte toujours).
    const kidLoss = game.kidsToSpend(o.card).reduce((s, k) => s + k.points, 0) * 2;
    const pain = pay.used.reduce((s, c) => s + sacrificeCost(game, c, persona), 0) + kidLoss;
    const score = cardValue(game, o.card, persona) * 2 - pain;
    if (!best || score > best.score) best = { card: o.card, pay, score };
  }
  return best;
}

/** Termine les choix en cours : pioches, Regarde/garde, bonus des enfants, défausse. */
function resolve(game: Game, persona: Persona) {
  for (let guard = 0; game.pending && guard < 20; guard++) {
    const p = game.pending;
    const need = neededMaterials(game, persona);
    const kv = (c: Card) => keepValue(game, c, persona, need);
    switch (p.type) {
      case 'piocher':
        drawAll(game, persona);
        break;
      case 'regard':
        game.keep([...p.cards].sort((a, b) => kv(b) - kv(a)).slice(0, p.keep).map((c) => c.id));
        break;
      case 'reactive': {
        const tired = game.tableau.filter((m) => m.exhausted).sort((a, b) => powerValue(b.card) - powerValue(a.card));
        game.reactivate(tired[0].card.id);
        break;
      }
      case 'creer': {
        const b = bestBuild(game, persona, p.monsterId);
        if (b && b.score > -1) game.build(b.card.id, b.pay.used.map((c) => c.id));
        else game.cancel();
        break;
      }
      case 'defausse': {
        const sorted = [...game.hand].sort((x, y) => kv(x) - kv(y));
        game.discard(sorted.slice(0, p.count).map((c) => c.id));
        break;
      }
      case 'envoyer':
        game.cancel();
        break;
    }
  }
}

// ------------------------------------------------------------------ tour

/** Main presque pleine : le bot crée plutôt que de se reposer. */
const BASE_HAND_FULL = 9;
/** Nombre de monstres épuisés à partir duquel le bot se repose. */
const REST_WHEN_EXHAUSTED = 3;

/** Joue un tour complet pour le joueur courant. */
export function botTurn(game: Game, persona: Persona = 'glouton'): void {
  if (game.over) return;

  // 0. Moteur : faire tourner sa famille quand plusieurs de ses monstres sont prêts.
  if (persona === 'moteur' && engineTurn(game)) return resolve(game, persona);

  // 1. Effrayer un enfant, si une équipe prête le peut.
  const mission = bestMission(game, persona);
  if (mission && mission.score > 2) {
    game.play('envoyer', mission.by);
    game.send(mission.child.id, mission.ids);
    return resolve(game, persona);
  }

  // 2. Créer le monstre que ce persona préfère, en sacrifiant les cartes qu'il regrette le moins.
  let best: { by?: number; card: Card; pay: Payment; score: number } | null = null;
  for (const by of actors(game, 'creer')) {
    const b = bestBuild(game, persona, by);
    if (b && (!best || b.score > best.score)) best = { by, ...b };
  }
  // Main pleine : mieux vaut créer quelque chose que se reposer en boucle.
  if (best && (best.score > 0 || game.hand.length >= BASE_HAND_FULL)) {
    game.play('creer', best.by);
    game.build(best.card.id, best.pay.used.map((c) => c.id));
    return resolve(game, persona);
  }

  // 2b. Variante sans épuisement : des vacances qui valent le coup passent avant la pioche.
  if (VARIANT.flow && vacancesTurn(game, persona)) return resolve(game, persona);

  // 3. Piocher avec un Charognard prêt (le plus fort).
  const piocheurs = actors(game, 'piocher');
  const tired = game.tableau.filter((m) => m.exhausted).length;
  if (piocheurs.length && game.hand.length < 9 && tired < REST_WHEN_EXHAUSTED + 1) {
    const by = pick(piocheurs, (id) => powerValue(game.monster(id!)!.card));
    game.play('piocher', by);
    return resolve(game, persona);
  }

  // 4. Se reposer : les monstres redeviennent prêts.
  rest(game, persona);
}

/**
 * Le moteur active sa famille quand au moins 2 de ses monstres sont prêts (l'activé + un bonus),
 * en activant le plus fort. Renvoie vrai s'il a joué.
 */
function engineTurn(game: Game): boolean {
  const f = engineFamily(game);
  const action = FAMILY_ACTION[f];
  const ready = game.tableau.filter((m) => !m.exhausted && m.card.family === f && m.card.effect.kind !== 'passive');
  if (ready.length < 2) return false;
  const by = ready.sort((a, b) => powerValue(b.card) - powerValue(a.card))[0].card.id;
  if (!game.canPlay(action, by)) return false;
  switch (action) {
    case 'piocher':
      if (game.hand.length >= 9) return false;
      game.play('piocher', by);
      return true;
    case 'creer': {
      const b = bestBuild(game, 'moteur', by);
      if (!b || b.score <= -1) return false;
      game.play('creer', by);
      game.build(b.card.id, b.pay.used.map((c) => c.id));
      return true;
    }
    case 'envoyer': {
      const m = bestMission(game, 'moteur');
      if (!m || m.score <= 0) return false;
      game.play('envoyer', m.by);
      game.send(m.child.id, m.ids);
      return true;
    }
    case 'repos':
      return false;
  }
}

/** Variante sans épuisement : part en vacances si ça rapporte assez. Renvoie vrai s'il a joué. */
function vacancesTurn(game: Game, persona: Persona): boolean {
  const pool = game.trophyPool;
  const keen = persona === 'trophees' ? 0.8 : 0;
  if (VARIANT.flow === 'A') {
    const won = Math.min(pool, game.vacanceTrophies());
    if (won >= 2 - keen) {
      game.play('repos');
      return true;
    }
    return false;
  }
  // B : le meilleur monstre à envoyer en vacances (gain de l'effet − ce qu'on perd).
  const keep = persona === 'moteur' ? engineFamily(game) : undefined;
  let best: { id: number; score: number } | null = null;
  for (const m of game.tableau) {
    if (!game.canPlay('repos', m.card.id)) continue;
    const c = m.card;
    let gain = 0;
    switch (c.family) {
      case 'rond':
        gain = game.hand.length <= 5 ? 3 : 1;
        break;
      case 'carre': {
        game.vacIgnore = 2;
        const b = bestBuild(game, persona);
        game.vacIgnore = 0;
        gain = b ? Math.max(0, b.score) * 0.5 + 1 : 0;
        break;
      }
      case 'triangle':
        gain = Math.min(pool, c.fear) * (1 + keen * 0.5);
        break;
      case 'croix':
        gain = Math.min(pool, 3 + (c.effect.kind === 'rest' ? c.effect.trophies : 0)) * (1 + keen * 0.5);
        break;
    }
    // Ses points comptent toujours (et sa place dans la collection) : on ne perd que son bonus.
    const loss = baseLoss(c) * 1.5 + (keep && c.family === keep ? 4 : 0);
    const score = gain - loss;
    if (!best || score > best.score) best = { id: c.id, score };
  }
  if (best && best.score > 1) {
    game.play('repos', best.id);
    return true;
  }
  return false;
}

/** Se reposer, avec le meilleur Dormeur s'il y en a un. */
function rest(game: Game, persona: Persona) {
  if (VARIANT.flow) {
    game.play('repos');
    return resolve(game, persona);
  }
  const by = pick(actors(game, 'repos'), (id) => {
    const s = game.reposStats(id);
    return s.draw + s.trophies * (persona === 'trophees' ? 5 : 3);
  });
  game.play('repos', by);
  resolve(game, persona);
}
