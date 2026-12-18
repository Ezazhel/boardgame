import { collectionScore, phobiaMet, type Game, type Side } from './game.ts';
import { findPayment, rulesFrom, type Payment } from './payment.ts';
import { FAMILY_ACTION, type ActionId, type Card, type Child, type Effect, type Family, type Material, type Monster } from './types.ts';

/**
 * Personas de bot, pour simuler des stratégies :
 * - glouton : de gros monstres effrayants, les enfants qui rapportent le plus ;
 * - petites : beaucoup de petits monstres pas chers, les enfants faciles ;
 * - effroi : effraie dès qu'il peut, peu importe le coût ;
 * - moteur : mise sur une famille (celle dont il a le plus de monstres) et prend les passifs ∞.
 */
export type Persona = 'glouton' | 'petites' | 'effroi' | 'moteur';
export const PERSONAS: Persona[] = ['glouton', 'petites', 'effroi', 'moteur'];
export const PERSONA_NAME: Record<Persona, string> = {
  glouton: 'Glouton',
  petites: 'Rush petites cartes',
  effroi: 'Rush enfants',
  moteur: 'Moteur',
};

/** La famille sur laquelle le bot « moteur » mise : celle dont il a le plus de monstres (tableau, puis main). */
export function engineFamily(game: Game): Family {
  const n: Record<Family, number> = { rond: 0.5, carre: 0.4, triangle: 0, croix: 0 };
  for (const m of game.tableau) n[m.card.family] += 2;
  for (const c of game.hand) n[c.family] += 0.3;
  return (Object.keys(n) as Family[]).reduce((a, b) => (n[b] > n[a] ? b : a));
}

/** Ce que rapporte l'effet (en gros) ; un passif ∞ sert à chaque fois, il vaut un peu plus. */
function powerValue(card: Card): number {
  const e = card.effect;
  let v = 0;
  switch (e.kind) {
    case 'envoyer':
      v = e.fear * 1.2 + (e.symbol ? 1 : 0) + (e.each ? 0.8 : 0);
      break;
    case 'piocher':
      v = e.cards + (e.plus ? 0.8 : 0);
      break;
    case 'ignore':
      v = 1.2 * (e.count ?? 1) + (e.material === '*' ? 0.5 : 0);
      break;
    case 'substitute':
    case 'buildDraw':
      v = 1.2;
      break;
    case 'rest':
      v = e.draw + (e.plus ? 0.8 : 0);
      break;
    case 'reactive':
      v = e.family ? 0.8 : 1.2;
      break;
  }
  return e.passive ? v * 1.4 : v;
}

/** Ce que vaut ce monstre pour ce persona (plus c'est haut, plus il le veut). */
function cardValue(game: Game, card: Card, persona: Persona): number {
  const n = card.cost.length;
  const crowd = Math.max(0, game.tableau.length - 7) * 0.8;
  const mine = game.monstersOf(game.current);
  const collection = collectionScore([...mine, card]) - collectionScore(mine);
  // Un monstre de la famille dont un enfant de la rivière a peur, quand on n'en a pas.
  const have = new Set(game.tableau.map((m) => m.card.family));
  const phobia = game.kidRiver.some((k) => k.phobia === card.family && !have.has(card.family)) ? 2 : 0;
  const base = card.fear * 2 + collection * 1.5 + powerValue(card) + phobia - crowd;
  switch (persona) {
    case 'glouton':
      return base * (3 / (n + 1)) + card.fear;
    case 'petites':
      return base + (n <= 2 ? 3 : n === 3 ? 0 : -2);
    case 'effroi':
      return base + card.fear;
    case 'moteur':
      return base * 0.8 + (card.family === engineFamily(game) ? 4 : 0) + (card.effect.passive ? 3 : 0) + (n <= 2 ? 1 : 0);
  }
}

/** Ce que coûte de sacrifier cette carte : le monstre qu'on ne créera pas (au moins un peu). */
function sacrificeCost(game: Game, card: Card, persona: Persona): number {
  return 1 + Math.max(0, cardValue(game, card, persona)) * 0.3;
}

/** Matériaux qui manquent pour les monstres visés (ceux de la main qu'il valorise). */
function neededMaterials(game: Game, persona: Persona): Map<Material, number> {
  const need = new Map<Material, number>();
  const have = new Map<Material, number>();
  for (const r of game.hand) for (const m of r.back) have.set(m, (have.get(m) ?? 0) + 1 / r.back.length);
  for (const c of game.hand.filter((c) => cardValue(game, c, persona) > 4))
    for (const m of c.cost) if (m !== 'any') need.set(m, (need.get(m) ?? 0) + 1);
  for (const [m, n] of need) need.set(m, Math.max(0, n - (have.get(m) ?? 0)));
  return need;
}

/** Une carte en main vaut comme monstre à créer, ou comme morceau à sacrifier. */
function keepValue(game: Game, card: Card, persona: Persona, need = neededMaterials(game, persona)): number {
  const part = Math.max(...card.back.map((m) => need.get(m) ?? 0));
  return Math.max(cardValue(game, card, persona) / 3, part, 0.8);
}

// ------------------------------------------------------------------ créer

/** Créer le monstre que ce persona préfère, avec ces effets en plus (null si rien n'est constructible). */
function bestBuild(game: Game, persona: Persona, extra: Effect[] = []) {
  const rules = rulesFrom([...game.stepEffects(), ...extra]);
  let best: { card: Card; pay: Payment; score: number } | null = null;
  for (const card of game.hand) {
    if ((card.kids ?? 0) > game.me.children.length) continue;
    const others = game.hand.filter((c) => c.id !== card.id);
    const pay = findPayment(card.cost, others, rules, (c) => sacrificeCost(game, c, persona));
    if (!pay) continue;
    const kidLoss = game.kidsToSpend(card).reduce((s, k) => s + k.points, 0) * 2;
    const pain = pay.used.reduce((s, c) => s + sacrificeCost(game, c, persona), 0) + kidLoss;
    const score = cardValue(game, card, persona) * 2 - pain;
    if (!best || score > best.score) best = { card, pay, score };
  }
  return best;
}

// ------------------------------------------------------------------ effrayer

interface Mission {
  child: Child;
  ids: number[];
  score: number;
}

/** Ce qu'on perd en épuisant ce monstre (il ne s'activera plus avant un repos). */
const tireLoss = (card: Card) => (card.effect.passive ? 0.3 : 0.4 + powerValue(card) * 0.3);

/** L'équipe la plus économe pour cet enfant, avec ces effets de Goule (activées et passifs). */
function teamFor(game: Game, child: Child, effects: Effect[], exclude: number[]): number[] | null {
  const pool = game.ready.filter((m) => !exclude.includes(m.card.id));
  const symbols = effects.flatMap((e) => (e.kind === 'envoyer' && e.symbol ? [e.symbol] : []));
  const fearOf = (t: Monster[]) =>
    t.reduce((s, m) => s + m.card.fear, 0) +
    effects.reduce((s, e) => s + (e.kind === 'envoyer' ? e.fear + (e.each ? t.filter((m) => m.card.family === e.each).length : 0) : 0), 0);
  const ok = (t: Monster[]) => phobiaMet(child, t.map((m) => m.card), symbols);
  const team: Monster[] = [];
  if (!ok(team)) {
    const fit = pool.filter((m) => phobiaMet(child, [m.card])).sort((a, b) => tireLoss(a.card) - tireLoss(b.card))[0];
    if (!fit) return null;
    team.push(fit);
  }
  const rest = pool.filter((m) => !team.includes(m)).sort((a, b) => b.card.fear / tireLoss(b.card) - a.card.fear / tireLoss(a.card));
  while ((fearOf(team) < child.fear || !team.length) && rest.length) team.push(rest.shift()!);
  if (fearOf(team) < child.fear || !team.length) return null;
  for (const m of [...team].sort((a, b) => tireLoss(b.card) - tireLoss(a.card))) {
    const without = team.filter((x) => x !== m);
    if (without.length && fearOf(without) >= child.fear && ok(without)) team.splice(team.indexOf(m), 1);
  }
  return team.map((m) => m.card.id);
}

function bestMission(game: Game, persona: Persona, effects: Effect[], exclude: number[] = []): Mission | null {
  let best: Mission | null = null;
  for (const child of game.kidRiver) {
    const ids = teamFor(game, child, effects, exclude);
    if (!ids) continue;
    const loss = ids.reduce((s, id) => s + tireLoss(game.monster(id)!.card), 0);
    const gain = child.points + (child.bonus ? 1.5 : 0);
    const worth = persona === 'petites' ? gain * 2 + 3 : persona === 'effroi' ? gain * 3 + 3 : gain * 3;
    const score = worth - loss;
    if (!best || score > best.score) best = { child, ids, score };
  }
  return best;
}

// ------------------------------------------------------------------ valeur d'une action

/** Ce que rapporterait cette action maintenant (estimation, pour choisir où poser sa carte). */
function actionValue(game: Game, persona: Persona, action: ActionId): number {
  const mine = game.ready.filter((m) => FAMILY_ACTION[m.card.family] === action && !m.card.effect.passive).map((m) => m.card.effect);
  const all = [...mine, ...game.passives(action)];
  switch (action) {
    case 'piocher':
      // Main presque vide : piocher devient vital (sinon on ne crée plus rien).
      return game.hand.length >= 9 ? 0.2 : (game.hand.length <= 3 ? 4 : 1.6) + all.length * 1.2;
    case 'creer': {
      // La rangée crée avec les passifs ; un Golem activé ensuite crée encore, avec son effet.
      const row = bestBuild(game, persona, game.passives('creer'));
      const golem = Math.max(0, ...mine.map((e) => bestBuild(game, persona, [e, ...game.passives('creer')])?.score ?? 0)) * 0.6;
      return (row && row.score > 0 ? row.score * 0.6 + 1 : 0) + (golem > 0.3 ? golem : 0);
    }
    case 'envoyer': {
      const m = bestMission(game, persona, game.passives('envoyer'));
      return m ? Math.max(0, m.score) : 0;
    }
    case 'repos': {
      const tired = game.tableau.filter((m) => m.exhausted).length;
      return Math.min(tired, 1 + mine.filter((e) => e.kind === 'reactive').length) * 1.5 + mine.filter((e) => e.kind === 'rest').length;
    }
  }
}

// ------------------------------------------------------------------ choix par étape

/** Ce que le bot a vu au début de ses derniers tours : s'il tourne en rond (même main, mêmes monstres), il se repose. */
const seen = new WeakMap<Game, Map<number, string[]>>();
function looping(game: Game): boolean {
  const sig = [game.hand.map((c) => c.id).sort().join(','), game.tableau.map((m) => m.card.id + (m.exhausted ? '*' : '')).join(','), game.me.children.length].join('|');
  const byPlayer = seen.get(game) ?? new Map<number, string[]>();
  seen.set(game, byPlayer);
  const past = byPlayer.get(game.current) ?? [];
  byPlayer.set(game.current, [...past.slice(-3), sig]);
  return past.includes(sig);
}

/** Pose une carte (ou repos simple) : la rangée qui rapporte le plus, moins ce que coûte la carte posée. */
function choosePlay(game: Game, persona: Persona) {
  const tired = game.tableau.filter((m) => m.exhausted).length;
  if (!game.hand.length || looping(game)) return game.pass();
  const value: Record<ActionId, number> = {
    piocher: actionValue(game, persona, 'piocher'),
    creer: actionValue(game, persona, 'creer'),
    envoyer: actionValue(game, persona, 'envoyer'),
    repos: actionValue(game, persona, 'repos'),
  };
  // Une action déjà faite dans la rangée rapporte moins la 2e fois.
  const queueValue = (cards: Card[]) => {
    const seen = new Map<ActionId, number>();
    return cards.reduce((s, c) => {
      const a = FAMILY_ACTION[c.family];
      const k = seen.get(a) ?? 0;
      seen.set(a, k + 1);
      return s + value[a] / (1 + k);
    }, 0);
  };
  const need = neededMaterials(game, persona);
  let best: { id: number; side: Side; score: number } | null = null;
  for (const c of game.hand)
    for (const side of ['gauche', 'droite'] as Side[]) {
      const queue = side === 'gauche' ? [c, ...game.river] : [...game.river, c];
      const score = queueValue(queue) - keepValue(game, c, persona, need) * 0.8;
      if (!best || score > best.score) best = { id: c.id, side, score };
    }
  const rest = tired * 1.3 + (game.hand.length <= 3 ? 2 : 0.8);
  if (rest > best!.score + 1) return game.pass();
  game.play(best!.id, best!.side);
}

/** Après la rangée : active le monstre qui rapporte le plus, tant que ça vaut le coup. */
function chooseMonster(game: Game, persona: Persona) {
  let best: { id: number; score: number } | null = null;
  const tired = (f?: Family) => game.tableau.filter((m) => m.exhausted && (!f || m.card.family === f)).length;
  for (const m of game.activable()) {
    const e = m.card.effect;
    let score = -Infinity;
    switch (e.kind) {
      case 'piocher':
      case 'rest': {
        const vis = e.plus ? game.visibleWith(e.plus).length > 0 : true;
        score = vis && game.hand.length < 9 ? (game.hand.length <= 4 ? 2.5 : 1.4) : -Infinity;
        break;
      }
      case 'envoyer': {
        const mission = bestMission(game, persona, [e, ...game.passives('envoyer')], [m.card.id]);
        score = mission ? mission.score - 0.5 : -Infinity;
        break;
      }
      case 'substitute':
      case 'ignore':
      case 'buildDraw': {
        const b = bestBuild(game, persona, [e, ...game.passives('creer')]);
        score = b ? b.score * 0.6 : -Infinity;
        break;
      }
      case 'reactive':
        score = tired(e.family) > 0 ? 1.2 : -Infinity;
        break;
    }
    if (score > 0.3 && (!best || score > best.score)) best = { id: m.card.id, score };
  }
  if (best) game.activate(best.id);
  else game.skip();
}

/** Prend les cartes une à une : une carte visible si elle vaut le coup, sinon la pioche. */
function chooseDraw(game: Game, persona: Persona) {
  const p = game.pending;
  if (p?.type !== 'piocher') return;
  const v = (c: Card) => keepValue(game, c, persona);
  const top = game.graveyard[game.graveyard.length - 1];
  const precise = p.needs.flatMap((m) => game.visibleWith(m)).sort((a, b) => v(b) - v(a))[0];
  if (precise && (p.left === 0 || v(precise) > 2)) {
    if (precise === top) game.draw('cimetiere');
    else game.draw('riviere', precise.id);
    return;
  }
  if (p.left > 0 && top && v(top) > 2.2) return game.draw('cimetiere');
  if (p.left > 0 && game.deck.length + game.graveyard.length > 0) return game.draw('pioche');
  game.skip();
}

/** Joue un tour complet pour le joueur courant. */
export function botTurn(game: Game, persona: Persona = 'glouton'): void {
  const start = game.turn;
  for (let guard = 0; !game.over && game.turn === start && guard < 200; guard++) {
    const p = game.pending!;
    const kv = (c: Card) => keepValue(game, c, persona);
    switch (p.type) {
      case 'jouer':
        choosePlay(game, persona);
        break;
      case 'monstres':
        chooseMonster(game, persona);
        break;
      case 'piocher':
        chooseDraw(game, persona);
        break;
      case 'creer': {
        const b = bestBuild(game, persona);
        if (b && (b.score > -1 || game.hand.length >= 9)) game.build(b.card.id, b.pay.used.map((c) => c.id));
        else game.skip();
        break;
      }
      case 'envoyer': {
        const m = bestMission(game, persona, game.stepEffects(), game.boost ? [game.boost.card.id] : []);
        if (m && m.score > 0) game.send(m.child.id, m.ids);
        else game.skip();
        break;
      }
      case 'reactive': {
        const score = (m: Monster) => (m.card.effect.passive ? 0 : powerValue(m.card)) + m.card.fear;
        const tired = game.tableau.filter((m) => game.canReactivate(m.card.id)).sort((a, b) => score(b) - score(a));
        game.reactivate(tired[0].card.id);
        break;
      }
      case 'regard':
        game.keep([...p.cards].sort((a, b) => kv(b) - kv(a)).slice(0, p.keep).map((c) => c.id));
        break;
      case 'prendre': {
        // Une carte vaut aussi par l'action qu'elle donnera une fois posée dans la rivière.
        const act = (c: Card) => kv(c) + Math.min(4, actionValue(game, persona, FAMILY_ACTION[c.family])) * 0.6;
        const best = game.river.filter((c) => c.id !== game.played).sort((a, b) => act(b) - act(a))[0];
        game.take(best.id);
        break;
      }
      case 'defausse':
        game.discard([...game.hand].sort((x, y) => kv(x) - kv(y)).slice(0, p.count).map((c) => c.id));
        break;
    }
  }
}
