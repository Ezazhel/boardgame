import { buildDeck } from './cards.ts';
import { findPayment, rulesFrom, type Payment } from './payment.ts';
import { makeRng, shuffle } from './rng.ts';
import { ACTION_FAMILY, ACTIONS, FAMILIES, type ActionId, type Card, type Effect, type DrawSource, type Monster, type Score } from './types.ts';

/** Valeurs de base des actions, avant les pouvoirs des monstres. */
export const BASE = {
  ramasserDraw: 3,
  ramasserKeep: 2,
  fouillerLook: 3,
  fouillerTake: 1,
  reposDraw: 1,
  riverSize: 4,
  /** Au-delà, on défausse des ressources à la fin du tour. */
  resourceLimit: 8,
  /** Au-delà, on défausse des idées de monstres à la fin du tour. */
  handLimit: 5,
} as const;

/** Façon Wild Space : chaque série complète des 4 familles rapporte ce bonus. */
export const SET_BONUS = 3;

/** Mise en place solo. */
export const SETUP = { resources: 3, hand: 2, graveyard: 3 } as const;

/** La partie s'arrête dès qu'on possède ce nombre de monstres. */
export const DEFAULT_GOAL = 7;

/** Points rapportés par un monstre, selon les monstres possédés (lui compris) et les ressources gardées. */
export function monsterPoints(score: Score, cards: Card[], resources = 0): number {
  switch (score.kind) {
    case 'fixed':
      return score.points;
    case 'perMaterial':
      return score.points * cards.reduce((n, c) => n + c.cost.filter((m) => m === score.material).length, 0);
    case 'perFamily':
      return score.points * cards.filter((c) => c.family === score.family).length;
    case 'perResources':
      return score.points * Math.floor(resources / 2);
  }
}

/** Nombre de séries complètes des 4 familles. */
export function completeSets(cards: Card[]): number {
  return Math.min(...FAMILIES.map((f) => cards.filter((c) => c.family === f).length));
}

export type Pending =
  | { type: 'ramasser'; drawn: Card[]; keep: number }
  | { type: 'fouiller'; looked: Card[]; take: number }
  | { type: 'creer'; monsterId?: number }
  | { type: 'defausser'; zone: 'resources' | 'hand'; count: number };

export interface BuildOption {
  card: Card;
  from: 'hand' | 'river';
  payment: Payment;
}

export class Game {
  readonly seed: number;
  readonly goal: number;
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
  available: Record<ActionId, boolean> = { ramasser: true, fouiller: true, creer: true, repos: true };
  trophies = 0;
  turn = 1;
  pending: Pending | null = null;
  over = false;
  log: string[] = [];

  constructor(seed: number, goal = DEFAULT_GOAL) {
    this.seed = seed;
    this.goal = goal;
    this.rng = makeRng(seed);
    this.deck = shuffle(buildDeck(), this.rng);
    this.refillRiver();
    this.resources.push(...this.drawMany(SETUP.resources));
    this.hand.push(...this.drawMany(SETUP.hand));
    this.graveyard.push(...this.drawMany(SETUP.graveyard));
    this.say(`Nouvelle partie (graine ${seed}) : objectif ${goal} monstres.`);
  }

  // ---------------------------------------------------------------- lecture

  get score(): number {
    return this.scoreWith();
  }

  /** Score si l'on ajoutait ces cartes à ses monstres (pour prévoir un gain). */
  scoreWith(...extra: Card[]): number {
    const cards = [...this.tableau.map((m) => m.card), ...extra];
    const res = this.resources.length;
    return (
      cards.reduce((s, c) => s + monsterPoints(c.score, cards, res), 0) +
      SET_BONUS * completeSets(cards) +
      this.trophies
    );
  }

  /** Points actuels d'un monstre posé. */
  pointsOf(card: Card): number {
    return monsterPoints(
      card.score,
      this.tableau.map((m) => m.card),
      this.resources.length,
    );
  }

  get setBonus(): number {
    return SET_BONUS * completeSets(this.tableau.map((m) => m.card));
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

  /** Passifs des monstres prêts (un monstre épuisé perd son passif) + actif du monstre activé. */
  effects(monsterId?: number): Effect[] {
    const list: Effect[] = [];
    for (const m of this.tableau) if (!m.exhausted && m.card.passive) list.push(m.card.passive);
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

  reposStats(monsterId?: number) {
    let draw = BASE.reposDraw;
    let trophies = 0;
    for (const e of this.effects(monsterId)) {
      if (e.kind === 'rest') {
        draw += e.draw;
        trophies += e.trophies;
      }
    }
    return { draw, trophies };
  }

  /** Pourquoi on ne peut pas jouer cette action (ou null si c'est possible). */
  whyNot(action: ActionId, monsterId?: number): string | null {
    if (this.over) return 'La partie est finie.';
    if (this.pending) return 'Termine d’abord le choix en cours.';
    if (!this.available[action]) return 'Carte action déjà utilisée : repose-toi pour la récupérer.';
    if (monsterId !== undefined) {
      const m = this.monster(monsterId);
      if (!m) return 'Monstre inconnu.';
      if (m.card.family !== ACTION_FAMILY[action]) return 'Ce monstre n’est pas de la bonne famille.';
      if (m.exhausted) return 'Ce monstre a déjà servi.';
    }
    if (action === 'ramasser' && this.deck.length + this.graveyard.length === 0) return 'Plus aucune carte à piocher.';
    if (action === 'fouiller' && this.graveyard.length === 0) return 'Le cimetière est vide.';
    return null;
  }

  canPlay(action: ActionId, monsterId?: number): boolean {
    return this.whyNot(action, monsterId) === null;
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

  // ---------------------------------------------------------------- actions

  /** Joue une carte action, seule ou posée sur un monstre de la bonne famille. */
  play(action: ActionId, monsterId?: number): void {
    const why = this.whyNot(action, monsterId);
    if (why) throw new Error(why);
    const on = monsterId === undefined ? '' : ` sur ${this.monster(monsterId)!.card.name}`;

    switch (action) {
      case 'ramasser': {
        this.use(action, monsterId);
        const { draw, keep } = this.ramasserStats(monsterId);
        const drawn = this.drawMany(draw);
        this.say(`Ramasser${on} : ${drawn.length} carte(s) piochée(s), à garder : ${Math.min(keep, drawn.length)}.`);
        this.pending = { type: 'ramasser', drawn, keep: Math.min(keep, drawn.length) };
        return;
      }
      case 'fouiller': {
        this.use(action, monsterId);
        const { look, take } = this.fouillerStats(monsterId);
        const looked = this.graveyard.slice(-look).reverse();
        this.say(`Fouiller${on} : ${looked.length} carte(s) regardée(s), à prendre : ${Math.min(take, looked.length)}.`);
        this.pending = { type: 'fouiller', looked, take: Math.min(take, looked.length) };
        return;
      }
      case 'creer':
        // La carte action n'est dépensée qu'au moment où on crée vraiment.
        this.pending = { type: 'creer', monsterId };
        return;
      case 'repos': {
        const { draw, trophies } = this.reposStats(monsterId);
        for (const a of ACTIONS) this.available[a] = true;
        // Les Dormeurs ne s'épuisent pas : on peut en activer un à chaque repos.
        for (const m of this.tableau) m.exhausted = false;
        const drawn = this.drawMany(draw);
        this.resources.push(...drawn);
        this.trophies += trophies;
        // Entretien solo : la plus vieille carte de la rivière part au cimetière.
        const old = this.river.shift();
        if (old) this.graveyard.push(old);
        this.refillRiver();
        this.say(
          `Repos${on} : actions récupérées, +${drawn.length} ressource(s)` +
            (trophies ? `, +${trophies} 🏆` : '') +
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
    this.pending = null;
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
    this.pending = null;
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
    // Créer, puis pioche 1 (après paiement : le cimetière contient les ressources payées).
    for (const from of draws) {
      const c = from === 'cimetiere' ? this.graveyard.pop() : this.drawOne();
      if (!c) continue;
      (from === 'ressource' ? this.resources : this.hand).push(c);
      this.say(
        from === 'ressource'
          ? 'Puis pioche 1 ressource.'
          : `Puis pioche ${c.name} ${from === 'cimetiere' ? 'du cimetière' : 'de la pioche'} en main.`,
      );
    }
    this.pending = null;
    this.endTurn();
  }

  /** Fin de tour : défausse les ressources en trop au cimetière. */
  discard(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'defausser') throw new Error('Rien à défausser.');
    const zone = p.zone === 'hand' ? this.hand : this.resources;
    if (new Set(ids).size !== p.count || ids.some((id) => !zone.some((c) => c.id === id)))
      throw new Error(`Défausse exactement ${p.count} carte(s).`);
    for (const id of ids)
      this.graveyard.push(
        ...zone.splice(
          zone.findIndex((c) => c.id === id),
          1,
        ),
      );
    this.say(`${ids.length} ${p.zone === 'hand' ? 'idée(s)' : 'ressource(s)'} défaussée(s).`);
    this.pending = null;
    this.endTurn();
  }

  /** Annule l'action Créer tant qu'aucun monstre n'a été construit. */
  cancel(): void {
    if (this.pending?.type === 'creer') this.pending = null;
  }

  // ---------------------------------------------------------------- interne

  private use(action: ActionId, monsterId?: number) {
    this.available[action] = false;
    if (monsterId !== undefined) this.monster(monsterId)!.exhausted = true;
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
      this.deck = shuffle(this.graveyard, this.rng);
      this.graveyard = [];
      this.say(`La pioche est vide : le cimetière est remélangé (${this.deck.length} cartes).`);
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
    if (this.tableau.length < this.goal) {
      if (this.resources.length > BASE.resourceLimit) {
        this.pending = { type: 'defausser', zone: 'resources', count: this.resources.length - BASE.resourceLimit };
        return;
      }
      if (this.hand.length > BASE.handLimit) {
        this.pending = { type: 'defausser', zone: 'hand', count: this.hand.length - BASE.handLimit };
        return;
      }
    }
    this.turn++;
    if (this.tableau.length >= this.goal) {
      this.over = true;
      this.say(`Fin de partie : ${this.tableau.length} monstres ! Score : ${this.score} en ${this.turn - 1} tours.`);
    } else if (this.deck.length === 0 && this.graveyard.length === 0) {
      this.over = true;
      this.say(`Fin de partie : plus aucune carte à piocher. Score : ${this.score}.`);
    }
  }

  private say(msg: string) {
    this.log.unshift(`[T${this.turn}] ${msg}`);
  }
}
