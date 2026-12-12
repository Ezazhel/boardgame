import { buildDeck } from './cards.ts';
import { findPayment, rulesFrom, type Payment } from './payment.ts';
import { makeRng, shuffle } from './rng.ts';
import {
  ACTION_FAMILY,
  FAMILY_ACTION,
  type ActionId,
  type Card,
  type DrawSource,
  type Effect,
  GRID,
  type Condition,
  type Monster,
  type TrophyWhen,
} from './types.ts';

/** Valeurs de base des actions, avant les pouvoirs des monstres. */
export const BASE = {
  ramasserDraw: 3,
  ramasserKeep: 2,
  fouillerLook: 3,
  fouillerTake: 1,
  /** Repos : on prend cette quantité de monstres de la rivière en main. */
  reposIdeas: 1,
  /** Au repos, on redescend à ce nombre de cartes en main. */
  handLimit: 6,
  /** Rivière de 4 cartes, remplie par la pioche. */
  river: 4,
} as const;

/** Mise en place. */
export const SETUP = {
  /** Cartes en main par joueur. Chaque carte est un monstre… et le morceau qu'on obtient en la sacrifiant. */
  hand: 5,
  /** Le cimetière commence vide : Fouiller le complète avec la pioche. */
  graveyard: 0,
  /** Un joueur remplit sa grille 3 × 3 : la partie s'arrête. */
  monstersToEnd: GRID * GRID,
  /** Réserve de trophées 🏆 par joueur : vide, la partie s'arrête. */
  trophiesPerPlayer: 12,
} as const;

/** Nombre d'occurrences d'une condition dans une grille. */
export function conditionCount(cond: Condition, cards: Card[]): number {
  return cond.kind === 'family'
    ? cards.filter((c) => c.family === cond.family).length
    : cards.filter((c) => c.cost.includes(cond.material)).length;
}

/** Une paire qui marque : le voisin de droite lit la condition de celui de gauche. */
export interface Link {
  left: Monster;
  right: Monster;
  count: number;
  points: number;
}

/**
 * Score de grille (façon Journey - Horizon) : dans chaque ligne, les paires
 * gauche + milieu et milieu + droite. Le monstre de droite marque
 * « ses points × occurrences de la condition de son voisin de gauche » dans toute la grille.
 * Seuls les monstres du milieu et de droite marquent : 6 cartes au plus.
 */
export function gridLinks(grid: Monster[]): Link[] {
  const at = new Map(grid.map((m) => [m.slot, m]));
  const cards = grid.map((m) => m.card);
  const out: Link[] = [];
  for (let r = 0; r < GRID; r++)
    for (let c = 1; c < GRID; c++) {
      const left = at.get(r * GRID + c - 1);
      const right = at.get(r * GRID + c);
      if (!left || !right) continue;
      const count = conditionCount(left.card.condition, cards);
      out.push({ left, right, count, points: count * right.card.points });
    }
  return out;
}

export function gridScore(grid: Monster[]): number {
  return gridLinks(grid).reduce((s, l) => s + l.points, 0);
}

/** Ce déclencheur de trophées se produit-il ? */
export function trophyFires(when: TrophyWhen, built?: Card, kept: Card[] = []): boolean {
  switch (when.on) {
    case 'buildFamily':
      return built?.family === when.family;
    case 'buildMaterial':
      return !!built?.cost.includes(when.material);
    case 'keep':
      return kept.some((c) => c.back.includes(when.material));
  }
}

export type Pending =
  | { type: 'ramasser'; drawn: Card[]; keep: number; monsterId?: number }
  | { type: 'fouiller'; looked: Card[]; take: number; monsterId?: number }
  | { type: 'creer'; monsterId?: number }
  /** Repos : choisir une idée de monstre dans la rivière. */
  | { type: 'repos'; monsterId?: number; log: string }
  /** Repos : défausser jusqu'à la limite de main. */
  | { type: 'defausse'; count: number; log: string };

export interface BuildOption {
  card: Card;
  from: 'hand' | 'river';
  payment: Payment;
}

export interface Player {
  name: string;
  /**
   * Main unique : chaque carte est un monstre à créer, ou un morceau à sacrifier
   * (son matériau) pour payer la création d'un autre.
   */
  hand: Card[];
  tableau: Monster[];
  trophies: number;
}

export class Game {
  readonly seed: number;
  private readonly rng: () => number;
  players: Player[];
  /** Index du joueur dont c'est le tour. */
  current = 0;
  /** La pioche ; le dessus est le dernier élément. */
  deck: Card[];
  /** Rivière de 4 ; la plus vieille carte est à gauche. */
  river: Card[] = [];
  /** Le dessus du cimetière est le dernier élément. */
  graveyard: Card[] = [];
  trophyPool: number;
  deckExhausted = 0;
  /** Nombre de tours joués au total. */
  turn = 1;
  round = 1;
  pending: Pending | null = null;
  over = false;
  endReason = '';
  log: string[] = [];

  constructor(seed: number, names: string[] = ['Solo']) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.deck = shuffle(buildDeck(), this.rng);
    this.trophyPool = SETUP.trophiesPerPlayer * names.length;
    this.players = names.map((name) => ({
      name,
      hand: [],
      tableau: [],
      trophies: 0,
    }));
    this.refillRiver();
    for (const p of this.players) {
      p.hand.push(...this.drawMany(SETUP.hand));
    }
    this.graveyard.push(...this.drawMany(SETUP.graveyard));
    this.say(`Nouvelle partie (graine ${seed}), ${names.length} joueur(s).`);
  }



  get me(): Player {
    return this.players[this.current];
  }
  get hand(): Card[] {
    return this.me.hand;
  }
  get tableau(): Monster[] {
    return this.me.tableau;
  }
  set tableau(t: Monster[]) {
    this.me.tableau = t;
  }
  // ------------------------------------------------- pioche et rivière (voir deck, river)

  get trophies(): number {
    return this.me.trophies;
  }
  get cards(): Card[] {
    return this.tableau.map((m) => m.card);
  }

  // ---------------------------------------------------------------- score

  monsterScoreOf(i: number): number {
    return gridScore(this.players[i].tableau);
  }

  scoreOf(i: number): number {
    return this.monsterScoreOf(i) + this.players[i].trophies;
  }

  get monsterScore(): number {
    return this.monsterScoreOf(this.current);
  }
  get score(): number {
    return this.scoreOf(this.current);
  }

  /** Cases libres de la grille du joueur courant. */
  get freeSlots(): number[] {
    const used = new Set(this.tableau.map((m) => m.slot));
    return [...Array(GRID * GRID).keys()].filter((i) => !used.has(i));
  }

  /** Score du joueur courant si l'on posait cette carte sur cette case. */
  scoreWith(card: Card, slot: number): number {
    return gridScore([...this.tableau, { card, slot, exhausted: false }]) + this.trophies;
  }

  /** Meilleure case pour cette carte (gain immédiat de score). */
  bestSlot(card: Card): { slot: number; gain: number } | null {
    let best: { slot: number; gain: number } | null = null;
    for (const slot of this.freeSlots) {
      const gain = this.scoreWith(card, slot) - this.score;
      if (!best || gain > best.gain) best = { slot, gain };
    }
    return best;
  }

  /** Points que marque un monstre posé (en tant que voisin de droite). */
  pointsOf(card: Card, player = this.current): number {
    return gridLinks(this.players[player].tableau)
      .filter((l) => l.right.card.id === card.id)
      .reduce((s, l) => s + l.points, 0);
  }

  get totalCards(): number {
    return (
      this.deck.length +
      this.river.length +
      this.graveyard.length +
      this.players.reduce((n, p) => n + p.hand.length + p.tableau.length, 0) +
      (this.pending?.type === 'ramasser' ? this.pending.drawn.length : 0)
    );
  }

  // ---------------------------------------------------------------- règles

  monster(id: number): Monster | undefined {
    return this.tableau.find((m) => m.card.id === id);
  }

  /** Un monstre peut-il travailler (jouer une action) ? */
  isReady(m: Monster): boolean {
    return !m.exhausted;
  }

  /** Passifs des monstres prêts + actif du monstre joué. */
  effects(monsterId?: number): Effect[] {
    const list: Effect[] = [];
    for (const m of this.tableau) if (this.isReady(m) && m.card.passive) list.push(m.card.passive);
    const m = monsterId === undefined ? undefined : this.monster(monsterId);
    if (m) list.push(m.card.active);
    return list;
  }

  ramasserStats(monsterId?: number) {
    let draw = BASE.ramasserDraw;
    let keep = BASE.ramasserKeep;
    for (const e of this.effects(monsterId)) {
      if (e.kind === 'ramasser') {
        draw += e.draw;
        keep += e.keep;
      }
    }
    return { draw, keep: Math.min(keep, draw) };
  }

  fouillerStats(monsterId?: number) {
    let look = BASE.fouillerLook;
    let take = BASE.fouillerTake;
    for (const e of this.effects(monsterId)) {
      if (e.kind === 'fouiller') {
        look += e.look;
        take += e.take;
      }
    }
    return { look, take: Math.min(take, look) };
  }

  /** Les « Créer, puis pioche 1 » qui s'appliqueront. */
  buildDraws(monsterId?: number): DrawSource[] {
    return this.effects(monsterId).flatMap((e) => (e.kind === 'buildDraw' ? [e.from] : []));
  }

  /** Bonus du repos : ressources et 🏆 donnés par les passifs et l'actif du Dormeur joué. */
  reposStats(monsterId?: number) {
    let draw = 0;
    let trophies = 0;
    for (const e of this.effects(monsterId)) {
      if (e.kind === 'rest') {
        draw += e.draw;
        trophies += e.trophies;
      }
    }
    return { draw, trophies };
  }

  /**
   * Pourquoi on ne peut pas jouer cette action (ou null si c'est possible).
   * Sans monstre : on joue la carte action. Avec un monstre : il fait l'action de sa famille.
   */
  whyNot(action: ActionId, monsterId?: number): string | null {
    if (this.over) return 'La partie est finie.';
    if (this.pending) return 'Termine d’abord le choix en cours.';
    // Sans monstre : action par défaut, toujours disponible. Avec : « activer un monstre ».
    if (monsterId !== undefined) {
      const m = this.monster(monsterId);
      if (!m) return 'Monstre inconnu.';
      if (m.card.family !== ACTION_FAMILY[action]) return 'Ce monstre ne fait pas cette action.';
      if (m.exhausted) return 'Ce monstre est épuisé jusqu’au repos.';
    }
    if (action === 'ramasser' && this.deck.length + this.graveyard.length === 0) return 'Plus aucune carte à piocher.';
    if (action === 'fouiller' && this.graveyard.length + this.deck.length === 0) return 'Plus rien à fouiller.';
    return null;
  }

  canPlay(action: ActionId, monsterId?: number): boolean {
    return this.whyNot(action, monsterId) === null;
  }

  /** L'action que fait un monstre. */
  actionOf(m: Monster): ActionId {
    return FAMILY_ACTION[m.card.family];
  }

  /** Les monstres constructibles depuis la main et la rivière. */
  buildOptions(monsterId?: number): BuildOption[] {
    const rules = rulesFrom(this.effects(monsterId));
    const out: BuildOption[] = [];
    if (this.freeSlots.length === 0) return out;
    for (const [from, cards] of [
      ['hand', this.hand],
      ['river', this.river],
    ] as const) {
      for (const card of cards) {
        // On paie avec les AUTRES cartes de la main ; par défaut on propose
        // de sacrifier les petits monstres et de garder les doubles morceaux.
        const payment = findPayment(
          card.cost,
          this.hand.filter((c) => c.id !== card.id),
          rules,
          (c) => 1 + c.cost.length / 10 + (c.back.length - 1) / 20,
        );
        if (payment) out.push({ card, from, payment });
      }
    }
    return out;
  }

  /** Ces cartes de la main paient-elles exactement ce monstre (sans carte en trop) ? */
  payWith(card: Card, ids: number[], monsterId?: number): Payment | null {
    const chosen = this.hand.filter((c) => ids.includes(c.id) && c.id !== card.id);
    if (chosen.length !== new Set(ids).size) return null;
    const pay = findPayment(card.cost, chosen, rulesFrom(this.effects(monsterId)));
    return pay && pay.used.length === chosen.length ? pay : null;
  }

  // ---------------------------------------------------------------- actions

  /** Joue une carte action, ou un monstre prêt qui fait l'action de sa famille. */
  play(action: ActionId, monsterId?: number): void {
    const why = this.whyNot(action, monsterId);
    if (why) throw new Error(why);
    const by = monsterId === undefined ? '' : ` (${this.monster(monsterId)!.card.name})`;

    switch (action) {
      case 'ramasser': {
        const { draw, keep } = this.ramasserStats(monsterId);
        this.use(monsterId);
        const drawn = this.drawMany(draw);
        this.say(`Ramasser${by} : ${drawn.length} carte(s) piochée(s), à garder : ${Math.min(keep, drawn.length)}.`);
        this.pending = { type: 'ramasser', drawn, keep: Math.min(keep, drawn.length), monsterId };
        return;
      }
      case 'fouiller': {
        const { look, take } = this.fouillerStats(monsterId);
        this.use(monsterId);
        // Pas assez de cartes au cimetière : on y retourne le dessus de la pioche pour compléter.
        let dug = 0;
        while (this.graveyard.length < look && this.deck.length > 0) {
          this.graveyard.push(this.deck.pop()!);
          dug++;
        }
        if (dug) this.say(`${dug} carte(s) de la pioche retournée(s) au cimetière pour compléter.`);
        const looked = this.graveyard.slice(-look).reverse();
        this.say(`Fouiller${by} : ${looked.length} carte(s) regardée(s), à prendre : ${Math.min(take, looked.length)}.`);
        this.pending = { type: 'fouiller', looked, take: Math.min(take, looked.length), monsterId };
        return;
      }
      case 'creer':
        // La carte (ou le monstre) n'est dépensée qu'au moment où on crée vraiment.
        this.pending = { type: 'creer', monsterId };
        return;
      case 'repos': {
        const { draw, trophies } = this.reposStats(monsterId);
        // Les Dormeurs ne s'épuisent pas : on peut en jouer un à chaque repos.
        for (const m of this.tableau) m.exhausted = false;
        const drawn = this.drawMany(draw);
        this.hand.push(...drawn);
        const won = this.takeTrophies(trophies);
        const log =
          `Repos${by} : tout est récupéré` +
          (drawn.length ? `, +${drawn.length} carte(s)` : '') +
          (won ? `, +${won} 🏆` : '');
        // Puis on prend une idée de monstre dans la rivière.
        if (this.river.length) this.pending = { type: 'repos', monsterId, log };
        else this.afterIdea(log);
        return;
      }
    }
  }

  /** Ramasser : on choisit les cartes gardées en main ; le reste va au cimetière. */
  keep(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'ramasser') throw new Error('Rien à garder.');
    if (new Set(ids).size !== p.keep || ids.some((id) => !p.drawn.some((c) => c.id === id)))
      throw new Error(`Choisis exactement ${p.keep} carte(s).`);
    const kept = p.drawn.filter((c) => ids.includes(c.id));
    for (const c of p.drawn) (ids.includes(c.id) ? this.hand : this.graveyard).push(c);
    this.fireTrophies(this.effects(p.monsterId), undefined, kept);
    this.endTurn();
  }

  /** Fouiller : on prend jusqu'à N idées de monstres du cimetière. */
  take(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'fouiller') throw new Error('Rien à prendre.');
    if (new Set(ids).size > p.take || ids.some((id) => !p.looked.some((c) => c.id === id)))
      throw new Error(`Prends au plus ${p.take} carte(s).`);
    const taken: Card[] = [];
    for (const id of ids) {
      const i = this.graveyard.findIndex((c) => c.id === id);
      taken.push(...this.graveyard.splice(i, 1));
    }
    this.hand.push(...taken);
    this.say(`Idée(s) récupérée(s) : ${ids.length}.`);
    this.endTurn();
  }

  /**
   * Créer : construit un monstre de la main ou de la rivière, payé en sacrifiant
   * des cartes de la main (`pay` : celles choisies ; sinon le paiement le plus simple),
   * et le pose sur une case libre de la grille.
   */
  build(cardId: number, slot?: number, pay?: number[]): void {
    const p = this.pending;
    if (p?.type !== 'creer') throw new Error('Choisis d’abord l’action Créer.');
    const opt = this.buildOptions(p.monsterId).find((o) => o.card.id === cardId);
    if (!opt) throw new Error('Pas assez de morceaux en main pour ce monstre.');
    if (pay) {
      const custom = this.payWith(opt.card, pay, p.monsterId);
      if (!custom) throw new Error('Ces cartes ne paient pas exactement ce monstre.');
      opt.payment = custom;
    }
    const free = this.freeSlots;
    const where = slot ?? free[0];
    if (!free.includes(where)) throw new Error('Cette case de la grille est déjà prise.');
    // Pouvoirs en jeu au moment de créer (le nouveau monstre ne compte pas pour sa propre création).
    const effects = this.effects(p.monsterId);
    const draws = this.buildDraws(p.monsterId);

    this.use(p.monsterId);
    const src = opt.from === 'hand' ? this.hand : this.river;
    src.splice(
      src.findIndex((c) => c.id === cardId),
      1,
    );
    for (const used of opt.payment.used) {
      this.hand.splice(
        this.hand.findIndex((c) => c.id === used.id),
        1,
      );
      this.graveyard.push(used);
    }
    this.tableau.push({ card: opt.card, slot: where, exhausted: false });
    if (opt.from === 'river') this.refillRiver();
    this.say(
      `Créé : ${opt.card.name}, en sacrifiant ${opt.payment.used.map((c) => c.name).join(', ') || 'rien'}` +
        (opt.payment.ignored.length ? `, ${opt.payment.ignored.length} matériau(x) ignoré(s).` : '.'),
    );
    // Créer, puis pioche 1 (après paiement : le cimetière contient les cartes sacrifiées).
    for (const from of draws) {
      const c = from === 'cimetiere' ? this.graveyard.pop() : this.drawOne();
      if (!c) continue;
      this.hand.push(c);
      this.say(`Puis pioche ${c.name} ${from === 'cimetiere' ? 'du cimetière' : 'de la pioche'}.`);
    }
    this.fireTrophies(effects, opt.card);
    this.endTurn();
  }

  /** Repos : prend une idée de monstre dans la rivière (en main). */
  idea(cardId: number): void {
    const p = this.pending;
    if (p?.type !== 'repos') throw new Error('Pas de repos en cours.');
    const at = this.river.findIndex((c) => c.id === cardId);
    if (at < 0) throw new Error('Cette carte n’est pas dans la rivière.');
    const card = this.river.splice(at, 1)[0];
    this.hand.push(card);
    this.afterIdea(`${p.log}, prend l’idée ${card.name}`);
  }

  /** Repos : défausse des cartes pour revenir à la limite de main. */
  discard(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'defausse') throw new Error('Rien à défausser.');
    if (new Set(ids).size !== p.count || ids.some((id) => !this.hand.some((c) => c.id === id)))
      throw new Error(`Défausse exactement ${p.count} carte(s).`);
    for (let i = this.hand.length - 1; i >= 0; i--) if (ids.includes(this.hand[i].id)) this.graveyard.push(...this.hand.splice(i, 1));
    this.finishRest(`${p.log}, défausse ${p.count} carte(s)`);
  }

  /** Nombre de cartes en main. */
  get handSize(): number {
    return this.hand.length;
  }

  private afterIdea(log: string) {
    const excess = this.handSize - BASE.handLimit;
    if (excess > 0) this.pending = { type: 'defausse', count: excess, log };
    else this.finishRest(log);
  }

  private finishRest(log: string) {
    // La rivière n'est pas vidée : on comble seulement la case de l'idée prise.
    this.refillRiver();
    this.say(log + '.');
    this.endTurn();
  }

  /** Annule l'action Créer tant qu'aucun monstre n'a été construit. */
  cancel(): void {
    if (this.pending?.type === 'creer') {
      this.pending = null;
    }
  }

  // ---------------------------------------------------------------- interne

  /** Activer un monstre l’épuise (sauf un Dormeur) ; une action par défaut ne coûte rien. */
  private use(monsterId?: number) {
    if (monsterId === undefined) return;
    if (this.monster(monsterId)!.card.family !== 'croix') this.monster(monsterId)!.exhausted = true;
  }

  private fireTrophies(effects: Effect[], built?: Card, kept: Card[] = []) {
    let won = 0;
    for (const e of effects)
      if (e.kind === 'trophy' && trophyFires(e.when, built, kept)) won += this.takeTrophies(e.points);
    if (won) this.say(`+${won} 🏆 (déclencheur).`);
  }

  private takeTrophies(n: number): number {
    const won = Math.min(n, this.trophyPool);
    this.trophyPool -= won;
    this.me.trophies += won;
    return won;
  }

  /** Pioche n cartes. */
  private drawMany(n: number): Card[] {
    const out: Card[] = [];
    for (let i = 0; i < n; i++) {
      const c = this.drawOne();
      if (!c) break;
      out.push(c);
    }
    return out;
  }

  /** Pioche une carte ; une pioche vide est rechargée avec le cimetière remélangé. */
  private drawOne(): Card | undefined {
    if (this.deck.length === 0 && this.graveyard.length > 0 && this.pending?.type !== 'fouiller') {
      this.deckExhausted++;
      this.deck = shuffle(this.graveyard, this.rng);
      this.graveyard = [];
      this.say(`La pioche est épuisée (${this.deckExhausted}e fois) : le cimetière est remélangé.`);
    }
    return this.deck.pop();
  }

  private refillRiver() {
    while (this.river.length < BASE.river) {
      const c = this.drawOne();
      if (!c) break;
      this.river.push(c);
    }
  }

  private endTurn() {
    this.pending = null;
    this.advance();
  }

  private advance() {
    this.turn++;
    if (!this.endReason) {
      const big = this.players.find((p) => p.tableau.length >= SETUP.monstersToEnd);
      if (big)
        this.endReason = `${this.players.length > 1 ? `${big.name} a rempli sa grille` : 'ta grille est pleine'}`;
      else if (this.trophyPool === 0) this.endReason = 'la réserve de 🏆 est vide';
      else if (this.deck.length + this.graveyard.length === 0) this.endReason = 'plus aucune carte à piocher';
      if (this.endReason && this.players.length > 1)
        this.say(`Fin déclenchée : ${this.endReason}. On finit le tour de table.`);
    }
    this.current = (this.current + 1) % this.players.length;
    if (this.current === 0) {
      if (this.endReason) {
        this.over = true;
        const scores = this.players.map((p, i) => `${p.name} ${this.scoreOf(i)}`).join(', ');
        this.say(`Fin de partie : ${this.endReason}. Scores : ${scores}.`);
        return;
      }
      this.round++;
    }
  }

  private say(msg: string) {
    const who = this.players?.length > 1 ? `${this.me.name} · ` : '';
    this.log.unshift(`[T${this.turn}] ${who}${msg}`);
  }
}
