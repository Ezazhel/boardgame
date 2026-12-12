import { buildDeck } from './cards.ts';
import { findPayment, rulesFrom, type Payment } from './payment.ts';
import { conditionMet, QUARTIERS, type Quartier } from './quartiers.ts';
import { makeRng, shuffle } from './rng.ts';
import {
  ACTION_FAMILY,
  ACTIONS,
  FAMILY_ACTION,
  type ActionId,
  type Card,
  type DrawSource,
  type Effect,
  type Monster,
  type Score,
} from './types.ts';

/** Valeurs de base des actions, avant les pouvoirs des monstres. */
export const BASE = {
  ramasserDraw: 3,
  ramasserKeep: 2,
  fouillerLook: 3,
  fouillerTake: 1,
  reposDraw: 1,
  /** Repos façon tribun de Concordia : +1 ressource par carte récupérée au-delà de ce nombre. */
  reposThreshold: 4,
  riverSize: 4,
} as const;

/** Mise en place solo. */
export const SETUP = {
  resources: 3,
  hand: 2,
  graveyard: 3,
  /** Quartiers révélés (nombre de joueurs + 1 en multi). */
  quartiers: 3,
  /** Réserve de trophées 🏆 : vide, la partie s'arrête. */
  trophyPool: 6,
  /** La partie s'arrête quand la pioche s'épuise pour la N-ième fois. */
  deckExhaustions: 2,
} as const;

/** Points rapportés par un monstre, selon tous les monstres possédés (lui compris). */
export function monsterPoints(score: Score, cards: Card[]): number {
  switch (score.kind) {
    case 'fixed':
      return score.points;
    case 'perMaterial':
      return score.points * cards.reduce((n, c) => n + c.cost.filter((m) => m === score.material).length, 0);
    case 'perFamily':
      return score.points * cards.filter((c) => c.family === score.family).length;
  }
}

export type Pending =
  | { type: 'ramasser'; drawn: Card[]; keep: number }
  | { type: 'fouiller'; looked: Card[]; take: number }
  | { type: 'creer'; monsterId?: number };

export interface BuildOption {
  card: Card;
  from: 'hand' | 'river';
  payment: Payment;
}

export interface QuartierSlot {
  quartier: Quartier;
  /** Monstre qui l'a capturé. */
  capturedBy?: number;
}

export class Game {
  readonly seed: number;
  private readonly rng: () => number;
  /** Le dessus de la pioche est le dernier élément. */
  deck: Card[];
  river: Card[] = [];
  /** Le dessus du cimetière est le dernier élément. */
  graveyard: Card[] = [];
  /** Idées de monstres (cartes côté recto). */
  hand: Card[] = [];
  /** Morceaux de monstres (cartes côté verso). */
  resources: Card[] = [];
  tableau: Monster[] = [];
  quartiers: QuartierSlot[];
  available: Record<ActionId, boolean> = { ramasser: true, fouiller: true, creer: true, repos: true };
  trophies = 0;
  trophyPool: number = SETUP.trophyPool;
  deckExhausted = 0;
  turn = 1;
  pending: Pending | null = null;
  over = false;
  endReason = '';
  log: string[] = [];

  constructor(seed: number) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.deck = shuffle(buildDeck(), this.rng);
    this.quartiers = shuffle(QUARTIERS, this.rng)
      .slice(0, SETUP.quartiers)
      .map((quartier) => ({ quartier }));
    this.refillRiver();
    this.resources.push(...this.drawMany(SETUP.resources));
    this.hand.push(...this.drawMany(SETUP.hand));
    this.graveyard.push(...this.drawMany(SETUP.graveyard));
    this.say(`Nouvelle partie (graine ${seed}).`);
  }

  // ---------------------------------------------------------------- lecture

  get cards(): Card[] {
    return this.tableau.map((m) => m.card);
  }

  get monsterScore(): number {
    const cards = this.cards;
    return cards.reduce((s, c) => s + monsterPoints(c.score, cards), 0);
  }

  get quartierScore(): number {
    return this.quartiers.reduce((s, q) => s + (q.capturedBy === undefined ? 0 : q.quartier.points), 0);
  }

  get score(): number {
    return this.monsterScore + this.trophies + this.quartierScore;
  }

  /** Points de monstres si l'on ajoutait ces cartes (pour prévoir un gain). */
  scoreWith(...extra: Card[]): number {
    const cards = [...this.cards, ...extra];
    return cards.reduce((s, c) => s + monsterPoints(c.score, cards), 0) + this.trophies + this.quartierScore;
  }

  /** Points actuels d'un monstre posé. */
  pointsOf(card: Card): number {
    return monsterPoints(card.score, this.cards);
  }

  get totalCards(): number {
    return (
      this.deck.length +
      this.river.length +
      this.graveyard.length +
      this.hand.length +
      this.resources.length +
      this.tableau.length +
      (this.pending?.type === 'ramasser' ? this.pending.drawn.length : 0)
    );
  }

  monster(id: number): Monster | undefined {
    return this.tableau.find((m) => m.card.id === id);
  }

  /** Un monstre peut-il travailler (jouer une action ou capturer) ? */
  isReady(m: Monster): boolean {
    return !m.exhausted && m.quartier === undefined;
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

  /** Les « Créer, puis… » qui s'appliqueront. */
  buildDraws(monsterId?: number): DrawSource[] {
    return this.effects(monsterId).flatMap((e) => (e.kind === 'buildDraw' ? [e.from] : []));
  }

  /** Cartes récupérées par un repos maintenant : actions utilisées + monstres épuisés. */
  get recoverable(): number {
    return ACTIONS.filter((a) => !this.available[a]).length + this.tableau.filter((m) => m.exhausted).length;
  }

  reposStats(monsterId?: number) {
    // La carte Repos jouée (sans dormeur) compte parmi les cartes récupérées.
    const recovered = this.recoverable + (monsterId === undefined ? 1 : 0);
    const bonus = Math.max(0, recovered - BASE.reposThreshold);
    let draw = BASE.reposDraw + bonus;
    let trophies = 0;
    for (const e of this.effects(monsterId)) {
      if (e.kind === 'rest') {
        draw += e.draw;
        trophies += e.trophies;
      }
    }
    return { draw, trophies, bonus };
  }

  /**
   * Pourquoi on ne peut pas jouer cette action (ou null si c'est possible).
   * Sans monstre : on joue la carte action. Avec un monstre : il fait l'action de sa famille.
   */
  whyNot(action: ActionId, monsterId?: number): string | null {
    if (this.over) return 'La partie est finie.';
    if (this.pending) return 'Termine d’abord le choix en cours.';
    if (monsterId === undefined) {
      if (!this.available[action]) return 'Carte action déjà utilisée : repose-toi pour la récupérer.';
    } else {
      const m = this.monster(monsterId);
      if (!m) return 'Monstre inconnu.';
      if (m.card.family !== ACTION_FAMILY[action]) return 'Ce monstre ne fait pas cette action.';
      if (m.quartier !== undefined) return 'Ce monstre garde un quartier.';
      if (m.exhausted) return 'Ce monstre est épuisé jusqu’au repos.';
    }
    if (action === 'ramasser' && this.deck.length + this.graveyard.length === 0) return 'Plus aucune carte à piocher.';
    if (action === 'fouiller' && this.graveyard.length === 0) return 'Le cimetière est vide.';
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
    for (const [from, cards] of [
      ['hand', this.hand],
      ['river', this.river],
    ] as const) {
      for (const card of cards) {
        const payment = findPayment(card.cost, this.resources, rules);
        if (payment) out.push({ card, from, payment });
      }
    }
    return out;
  }

  whyNotCapture(index: number, monsterId: number): string | null {
    if (this.over) return 'La partie est finie.';
    if (this.pending) return 'Termine d’abord le choix en cours.';
    const slot = this.quartiers[index];
    if (!slot) return 'Quartier inconnu.';
    if (slot.capturedBy !== undefined) return 'Quartier déjà capturé.';
    const m = this.monster(monsterId);
    if (!m) return 'Monstre inconnu.';
    if (!this.isReady(m)) return 'Il faut un monstre prêt.';
    if (!conditionMet(slot.quartier.condition, this.cards)) return 'Condition non remplie.';
    return null;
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
        this.use(action, monsterId);
        const drawn = this.drawMany(draw);
        this.say(`Ramasser${by} : ${drawn.length} carte(s) piochée(s), à garder : ${Math.min(keep, drawn.length)}.`);
        this.pending = { type: 'ramasser', drawn, keep: Math.min(keep, drawn.length) };
        return;
      }
      case 'fouiller': {
        const { look, take } = this.fouillerStats(monsterId);
        this.use(action, monsterId);
        const looked = this.graveyard.slice(-look).reverse();
        this.say(`Fouiller${by} : ${looked.length} carte(s) regardée(s), à prendre : ${Math.min(take, looked.length)}.`);
        this.pending = { type: 'fouiller', looked, take: Math.min(take, looked.length) };
        return;
      }
      case 'creer':
        // La carte (ou le monstre) n'est dépensée qu'au moment où on crée vraiment.
        this.pending = { type: 'creer', monsterId };
        return;
      case 'repos': {
        const { draw, trophies, bonus } = this.reposStats(monsterId);
        for (const a of ACTIONS) this.available[a] = true;
        // Les Dormeurs ne s'épuisent pas : on peut en jouer un à chaque repos.
        for (const m of this.tableau) m.exhausted = false;
        const drawn = this.drawMany(draw);
        this.resources.push(...drawn);
        const won = this.takeTrophies(trophies);
        // Entretien solo : la plus vieille carte de la rivière part au cimetière.
        const old = this.river.shift();
        if (old) this.graveyard.push(old);
        this.refillRiver();
        this.say(
          `Repos${by} : tout est récupéré, +${drawn.length} ressource(s)` +
            (bonus ? ` (dont ${bonus} de bonus de cycle)` : '') +
            (won ? `, +${won} 🏆` : '') +
            (old ? `. ${old.name} quitte la rivière.` : '.'),
        );
        this.endTurn();
        return;
      }
    }
  }

  /** Ramasser : on choisit les cartes gardées comme ressources ; le reste va au cimetière. */
  keep(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'ramasser') throw new Error('Rien à garder.');
    if (new Set(ids).size !== p.keep || ids.some((id) => !p.drawn.some((c) => c.id === id)))
      throw new Error(`Choisis exactement ${p.keep} carte(s).`);
    for (const c of p.drawn) (ids.includes(c.id) ? this.resources : this.graveyard).push(c);
    this.endTurn();
  }

  /** Fouiller : on prend jusqu'à N idées de monstres du cimetière. */
  take(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'fouiller') throw new Error('Rien à prendre.');
    if (new Set(ids).size > p.take || ids.some((id) => !p.looked.some((c) => c.id === id)))
      throw new Error(`Prends au plus ${p.take} carte(s).`);
    for (const id of ids) {
      const i = this.graveyard.findIndex((c) => c.id === id);
      this.hand.push(...this.graveyard.splice(i, 1));
    }
    this.say(`Idée(s) récupérée(s) : ${ids.length}.`);
    this.endTurn();
  }

  /** Créer : construit un monstre de la main ou de la rivière. */
  build(cardId: number): void {
    const p = this.pending;
    if (p?.type !== 'creer') throw new Error('Choisis d’abord l’action Créer.');
    const opt = this.buildOptions(p.monsterId).find((o) => o.card.id === cardId);
    if (!opt) throw new Error('Pas assez de matériaux pour ce monstre.');
    const draws = this.buildDraws(p.monsterId);

    this.use('creer', p.monsterId);
    const src = opt.from === 'hand' ? this.hand : this.river;
    src.splice(
      src.findIndex((c) => c.id === cardId),
      1,
    );
    for (const used of opt.payment.used) {
      this.resources.splice(
        this.resources.findIndex((c) => c.id === used.id),
        1,
      );
      this.graveyard.push(used);
    }
    this.tableau.push({ card: opt.card, exhausted: false });
    if (opt.from === 'river') this.refillRiver();
    this.say(
      `Créé : ${opt.card.name} avec ${opt.payment.used.length} ressource(s)` +
        (opt.payment.ignored.length ? `, ${opt.payment.ignored.length} matériau(x) ignoré(s).` : '.'),
    );
    // Créer, puis… (après paiement : le cimetière contient les ressources payées).
    for (const from of draws) {
      if (from === 'trophee') {
        if (opt.card.cost.length >= 4 && this.takeTrophies(1)) this.say('Puis +1 🏆 (monstre à 4 matériaux).');
        continue;
      }
      const c = from === 'cimetiere' ? this.graveyard.pop() : this.drawOne();
      if (!c) continue;
      (from === 'ressource' ? this.resources : this.hand).push(c);
      this.say(
        from === 'ressource'
          ? 'Puis pioche 1 ressource.'
          : `Puis pioche ${c.name} ${from === 'cimetiere' ? 'du cimetière' : 'de la pioche'} en main.`,
      );
    }
    this.endTurn();
  }

  /** Envoie un monstre prêt capturer un quartier dont on remplit la condition. */
  capture(index: number, monsterId: number): void {
    const why = this.whyNotCapture(index, monsterId);
    if (why) throw new Error(why);
    const slot = this.quartiers[index];
    const m = this.monster(monsterId)!;
    slot.capturedBy = monsterId;
    m.quartier = slot.quartier.id;
    this.say(`${m.card.name} capture ${slot.quartier.name} (+${slot.quartier.points}). Il ne travaillera plus.`);
    this.endTurn();
  }

  /** Annule l'action Créer tant qu'aucun monstre n'a été construit. */
  cancel(): void {
    if (this.pending?.type === 'creer') this.pending = null;
  }

  // ---------------------------------------------------------------- interne

  private use(action: ActionId, monsterId?: number) {
    if (monsterId === undefined) this.available[action] = false;
    else if (this.monster(monsterId)!.card.family !== 'croix') this.monster(monsterId)!.exhausted = true;
  }

  private takeTrophies(n: number): number {
    const won = Math.min(n, this.trophyPool);
    this.trophyPool -= won;
    this.trophies += won;
    return won;
  }

  /** Pioche n cartes ; si la pioche est vide, on remélange le cimetière. */
  private drawMany(n: number): Card[] {
    const out: Card[] = [];
    for (let i = 0; i < n; i++) {
      const c = this.drawOne();
      if (!c) break;
      out.push(c);
    }
    return out;
  }

  private drawOne(): Card | undefined {
    if (this.deck.length === 0 && this.graveyard.length > 0 && this.pending?.type !== 'fouiller') {
      this.deckExhausted++;
      this.deck = shuffle(this.graveyard, this.rng);
      this.graveyard = [];
      this.say(`La pioche est épuisée (${this.deckExhausted}/${SETUP.deckExhaustions}) : le cimetière est remélangé.`);
    }
    return this.deck.pop();
  }

  private refillRiver() {
    while (this.river.length < BASE.riverSize) {
      const c = this.drawOne();
      if (!c) break;
      this.river.push(c);
    }
  }

  private endTurn() {
    this.pending = null;
    this.turn++;
    if (this.quartiers.every((q) => q.capturedBy !== undefined)) this.endReason = 'tous les quartiers sont capturés';
    else if (this.trophyPool === 0) this.endReason = 'la réserve de 🏆 est vide';
    else if (this.deckExhausted >= SETUP.deckExhaustions)
      this.endReason = `la pioche s’est épuisée ${SETUP.deckExhaustions} fois`;
    else if (this.deck.length + this.graveyard.length === 0) this.endReason = 'plus aucune carte à piocher';
    if (this.endReason) {
      this.over = true;
      this.say(`Fin de partie : ${this.endReason}. Score : ${this.score} en ${this.turn - 1} tours.`);
    }
  }

  private say(msg: string) {
    this.log.unshift(`[T${this.turn}] ${msg}`);
  }
}
