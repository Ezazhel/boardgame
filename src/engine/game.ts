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
  type TrophyWhen,
} from './types.ts';

/** Valeurs de base des actions, avant les pouvoirs des monstres. */
export const BASE = {
  ramasserDraw: 3,
  ramasserKeep: 2,
  fouillerLook: 3,
  fouillerTake: 1,
  /** Repos : on prend cette quantité d'idées de monstre dans la rivière (pas de ressource). */
  reposIdeas: 1,
  /** Au repos, on redescend à ce nombre de cartes en main (ressources + idées). */
  handLimit: 6,
  /** Rivière de 6 : cases 1-3 remplies par la pioche gauche, 4-6 par la pioche droite. */
  riverHalf: 3,
} as const;

/** Pioche gauche (0) ou droite (1). */
export type Pile = 0 | 1;

/** Mise en place. */
export const SETUP = {
  /** Par joueur. */
  resources: 3,
  /** Par joueur. */
  hand: 2,
  /** Le cimetière commence vide : Fouiller le complète avec la pioche. */
  graveyard: 0,
  /** Quartiers révélés : 3 en solo, sinon nombre de joueurs + 1. */
  quartiers: (players: number) => (players === 1 ? 3 : players + 1),
  /** Un joueur atteint ce nombre de monstres : la partie s'arrête (Race for the Galaxy, Echoes of Time). */
  monstersToEnd: 12,
  /** Réserve de trophées 🏆 par joueur : vide, la partie s'arrête. */
  trophiesPerPlayer: 12,
  /** La partie s'arrête quand la pioche s'épuise pour la N-ième fois. */
} as const;

/** Partage un paquet en deux pioches de taille égale (à une carte près). */
function splitPiles(cards: Card[]): [Card[], Card[]] {
  const half = Math.ceil(cards.length / 2);
  return [cards.slice(0, half), cards.slice(half)];
}

/** Points rapportés par un monstre, selon tous les monstres possédés (lui compris). */
export function monsterPoints(score: Score, cards: Card[]): number {
  switch (score.kind) {
    case 'fixed':
      return score.points;
    case 'perMaterial':
      return score.points * cards.reduce((n, c) => n + c.cost.filter((m) => m === score.material).length, 0);
    case 'perFamily':
      return score.points * cards.filter((c) => c.family === score.family).length;
    case 'perMonster':
      return score.points * cards.length;
  }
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
  | { type: 'defausse'; count: number; log: string }
  /** Bonus Créer des autres joueurs : le joueur courant peut créer un petit monstre de sa main, ou passer. */
  | { type: 'suivre'; active: number; queue: number[] };

/** Bonus mineur offert aux autres joueurs quand le joueur actif joue une carte action de base. */
export const FOLLOW = {
  /** Créer : les autres peuvent créer un monstre de leur main coûtant au plus ce nombre. */
  creerMaxCost: 2,
} as const;

export interface GameOptions {
  /** Les cartes action de base donnent un bonus aux autres joueurs (façon Earth). Oui par défaut. */
  suivre?: boolean;
}

export interface BuildOption {
  card: Card;
  from: 'hand' | 'river';
  payment: Payment;
}

export interface QuartierSlot {
  quartier: Quartier;
  /** Joueur et monstre qui l'ont capturé. */
  capturedBy?: { player: number; monster: number };
}

export interface Player {
  name: string;
  /** Idées de monstres (cartes côté recto). */
  hand: Card[];
  /** Morceaux de monstres (cartes côté verso). */
  resources: Card[];
  tableau: Monster[];
  available: Record<ActionId, boolean>;
  trophies: number;
}

export class Game {
  readonly seed: number;
  private readonly rng: () => number;
  players: Player[];
  /** Index du joueur dont c'est le tour. */
  current = 0;
  /** Deux pioches (gauche, droite) ; le dessus est le dernier élément. */
  piles: [Card[], Card[]];
  /** Rivière en deux moitiés de 3 ; la plus vieille carte de chaque moitié est à gauche. */
  rivers: [Card[], Card[]] = [[], []];
  /** Le dessus du cimetière est le dernier élément. */
  graveyard: Card[] = [];
  quartiers: QuartierSlot[];
  trophyPool: number;
  deckExhausted = 0;
  /** Nombre de tours joués au total. */
  turn = 1;
  round = 1;
  pending: Pending | null = null;
  over = false;
  endReason = '';
  log: string[] = [];

  /** Règle « suivre » : les actions de base profitent aussi aux autres joueurs. */
  readonly suivre: boolean;
  /** Action de base jouée ce tour (pour le bonus des autres), ou null si c'est un monstre. */
  private baseAction: ActionId | null = null;

  constructor(seed: number, names: string[] = ['Solo'], options: GameOptions = {}) {
    this.suivre = options.suivre ?? true;
    this.seed = seed;
    this.rng = makeRng(seed);
    this.piles = splitPiles(shuffle(buildDeck(), this.rng));
    this.quartiers = shuffle(QUARTIERS, this.rng)
      .slice(0, SETUP.quartiers(names.length))
      .map((quartier) => ({ quartier }));
    this.trophyPool = SETUP.trophiesPerPlayer * names.length;
    this.players = names.map((name) => ({
      name,
      hand: [],
      resources: [],
      tableau: [],
      available: { ramasser: true, fouiller: true, creer: true, repos: true },
      trophies: 0,
    }));
    this.refillRiver();
    for (const p of this.players) {
      p.resources.push(...this.drawMany(SETUP.resources));
      p.hand.push(...this.drawMany(SETUP.hand));
    }
    this.graveyard.push(...this.drawMany(SETUP.graveyard));
    this.say(`Nouvelle partie (graine ${seed}), ${names.length} joueur(s).`);
  }

  // ------------------------------------------------- pioches et rivière

  /** Toutes les cartes des deux pioches. */
  get deck(): Card[] {
    return [...this.piles[0], ...this.piles[1]];
  }
  /** La rivière entière, cases 1 à 6. */
  get river(): Card[] {
    return [...this.rivers[0], ...this.rivers[1]];
  }
  /** La pioche la plus fournie (pour les pioches sans choix). */
  get fullerPile(): Pile {
    return this.piles[1].length > this.piles[0].length ? 1 : 0;
  }

  // ------------------------------------------------- joueur dont c'est le tour

  get me(): Player {
    return this.players[this.current];
  }
  get hand(): Card[] {
    return this.me.hand;
  }
  get resources(): Card[] {
    return this.me.resources;
  }
  get tableau(): Monster[] {
    return this.me.tableau;
  }
  set tableau(t: Monster[]) {
    this.me.tableau = t;
  }
  get available(): Record<ActionId, boolean> {
    return this.me.available;
  }
  set available(a: Record<ActionId, boolean>) {
    this.me.available = a;
  }
  get trophies(): number {
    return this.me.trophies;
  }
  get cards(): Card[] {
    return this.tableau.map((m) => m.card);
  }

  // ---------------------------------------------------------------- score

  monsterScoreOf(i: number): number {
    const cards = this.players[i].tableau.map((m) => m.card);
    return cards.reduce((s, c) => s + monsterPoints(c.score, cards), 0);
  }

  quartierScoreOf(i: number): number {
    return this.quartiers.reduce((s, q) => s + (q.capturedBy?.player === i ? q.quartier.points : 0), 0);
  }

  scoreOf(i: number): number {
    return this.monsterScoreOf(i) + this.players[i].trophies + this.quartierScoreOf(i);
  }

  get monsterScore(): number {
    return this.monsterScoreOf(this.current);
  }
  get quartierScore(): number {
    return this.quartierScoreOf(this.current);
  }
  get score(): number {
    return this.scoreOf(this.current);
  }

  /** Score du joueur courant si l'on ajoutait ces cartes (pour prévoir un gain). */
  scoreWith(...extra: Card[]): number {
    const cards = [...this.cards, ...extra];
    return cards.reduce((s, c) => s + monsterPoints(c.score, cards), 0) + this.trophies + this.quartierScore;
  }

  /** Points actuels d'un monstre posé chez ce joueur. */
  pointsOf(card: Card, player = this.current): number {
    return monsterPoints(
      card.score,
      this.players[player].tableau.map((m) => m.card),
    );
  }

  get totalCards(): number {
    return (
      this.deck.length +
      this.river.length +
      this.graveyard.length +
      this.players.reduce((n, p) => n + p.hand.length + p.resources.length + p.tableau.length, 0) +
      (this.pending?.type === 'ramasser' ? this.pending.drawn.length : 0)
    );
  }

  // ---------------------------------------------------------------- règles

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

  /** Les « Créer, puis pioche 1 » qui s'appliqueront. */
  buildDraws(monsterId?: number): DrawSource[] {
    return this.effects(monsterId).flatMap((e) => (e.kind === 'buildDraw' ? [e.from] : []));
  }

  /** Cartes récupérées par un repos maintenant : actions utilisées + monstres épuisés. */
  get recoverable(): number {
    return ACTIONS.filter((a) => !this.available[a]).length + this.tableau.filter((m) => m.exhausted).length;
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
  play(action: ActionId, monsterId?: number, pile?: Pile): void {
    const why = this.whyNot(action, monsterId);
    if (why) throw new Error(why);
    const by = monsterId === undefined ? '' : ` (${this.monster(monsterId)!.card.name})`;
    this.baseAction = monsterId === undefined ? action : null;

    switch (action) {
      case 'ramasser': {
        const { draw, keep } = this.ramasserStats(monsterId);
        this.use(action, monsterId);
        const from = pile ?? this.fullerPile;
        const drawn = this.drawMany(draw, from);
        this.say(
          `Ramasser${by} (pioche ${from === 0 ? 'gauche' : 'droite'}) : ${drawn.length} carte(s) piochée(s), à garder : ${Math.min(keep, drawn.length)}.`,
        );
        this.pending = { type: 'ramasser', drawn, keep: Math.min(keep, drawn.length), monsterId };
        return;
      }
      case 'fouiller': {
        const { look, take } = this.fouillerStats(monsterId);
        this.use(action, monsterId);
        // Pas assez de cartes au cimetière : on y retourne le dessus de la pioche pour compléter.
        let dug = 0;
        while (this.graveyard.length < look && this.deck.length > 0) {
          this.graveyard.push(this.piles[this.fullerPile].pop()!);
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
        for (const a of ACTIONS) this.available[a] = true;
        // Les Dormeurs ne s'épuisent pas : on peut en jouer un à chaque repos.
        for (const m of this.tableau) m.exhausted = false;
        const drawn = this.drawMany(draw);
        this.resources.push(...drawn);
        const won = this.takeTrophies(trophies);
        const log =
          `Repos${by} : tout est récupéré` +
          (drawn.length ? `, +${drawn.length} ressource(s)` : '') +
          (won ? `, +${won} 🏆` : '');
        // Puis on prend une idée de monstre dans la rivière.
        if (this.river.length) this.pending = { type: 'repos', monsterId, log };
        else this.afterIdea(log);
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
    const kept = p.drawn.filter((c) => ids.includes(c.id));
    for (const c of p.drawn) (ids.includes(c.id) ? this.resources : this.graveyard).push(c);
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

  /** Créer : construit un monstre de la main ou de la rivière. */
  build(cardId: number): void {
    const p = this.pending;
    if (p?.type !== 'creer') throw new Error('Choisis d’abord l’action Créer.');
    const opt = this.buildOptions(p.monsterId).find((o) => o.card.id === cardId);
    if (!opt) throw new Error('Pas assez de matériaux pour ce monstre.');
    // Pouvoirs en jeu au moment de créer (le nouveau monstre ne compte pas pour sa propre création).
    const effects = this.effects(p.monsterId);
    const draws = this.buildDraws(p.monsterId);

    this.use('creer', p.monsterId);
    const src = opt.from === 'hand' ? this.hand : this.rivers.find((h) => h.some((c) => c.id === cardId))!;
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
    this.fireTrophies(effects, opt.card);
    this.endTurn();
  }

  /** Envoie un monstre prêt capturer un quartier dont on remplit la condition. */
  capture(index: number, monsterId: number): void {
    const why = this.whyNotCapture(index, monsterId);
    if (why) throw new Error(why);
    const slot = this.quartiers[index];
    const m = this.monster(monsterId)!;
    slot.capturedBy = { player: this.current, monster: monsterId };
    m.quartier = slot.quartier.id;
    this.say(`${m.card.name} capture ${slot.quartier.name} (+${slot.quartier.points}). Il ne travaillera plus.`);
    this.endTurn();
  }

  /** Repos : prend une idée de monstre dans la rivière (en main). */
  idea(cardId: number): void {
    const p = this.pending;
    if (p?.type !== 'repos') throw new Error('Pas de repos en cours.');
    const half = this.rivers.find((h) => h.some((c) => c.id === cardId));
    if (!half) throw new Error('Cette carte n’est pas dans la rivière.');
    const card = half.splice(
      half.findIndex((c) => c.id === cardId),
      1,
    )[0];
    this.hand.push(card);
    this.afterIdea(`${p.log}, prend l’idée ${card.name}`);
  }

  /** Repos : défausse des ressources ou des idées pour revenir à la limite de main. */
  discard(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'defausse') throw new Error('Rien à défausser.');
    const mine = [...this.hand, ...this.resources];
    if (new Set(ids).size !== p.count || ids.some((id) => !mine.some((c) => c.id === id)))
      throw new Error(`Défausse exactement ${p.count} carte(s).`);
    for (const list of [this.hand, this.resources])
      for (let i = list.length - 1; i >= 0; i--) if (ids.includes(list[i].id)) this.graveyard.push(...list.splice(i, 1));
    this.finishRest(`${p.log}, défausse ${p.count} carte(s)`);
  }

  /** Nombre de cartes en main (ressources + idées). */
  get handSize(): number {
    return this.hand.length + this.resources.length;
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
      this.baseAction = null;
    }
  }

  // ---------------------------------------------------------------- interne

  private use(action: ActionId, monsterId?: number) {
    if (monsterId === undefined) this.available[action] = false;
    else if (this.monster(monsterId)!.card.family !== 'croix') this.monster(monsterId)!.exhausted = true;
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

  /** Pioche n cartes (de préférence dans cette pioche). */
  private drawMany(n: number, pile?: Pile): Card[] {
    const out: Card[] = [];
    for (let i = 0; i < n; i++) {
      const c = this.drawOne(pile);
      if (!c) break;
      out.push(c);
    }
    return out;
  }

  /**
   * Pioche une carte dans la pioche demandée, sinon dans l'autre. Quand les deux
   * sont vides, le cimetière est remélangé et partagé en deux pioches.
   */
  private drawOne(pile: Pile = this.fullerPile): Card | undefined {
    if (this.deck.length === 0 && this.graveyard.length > 0 && this.pending?.type !== 'fouiller') {
      this.deckExhausted++;
      this.piles = splitPiles(shuffle(this.graveyard, this.rng));
      this.graveyard = [];
      this.say(`Les pioches sont épuisées (${this.deckExhausted}e fois) : le cimetière est remélangé.`);
    }
    return this.piles[pile].pop() ?? this.piles[1 - pile].pop();
  }

  private refillRiver() {
    for (const h of [0, 1] as const) {
      while (this.rivers[h].length < BASE.riverHalf) {
        const c = this.drawOne(h);
        if (!c) break;
        this.rivers[h].push(c);
      }
    }
  }

  /** Les créations possibles en bonus « suivre » pour le joueur courant. */
  followOptions(): BuildOption[] {
    if (this.pending?.type !== 'suivre') return [];
    return this.buildOptions().filter((o) => o.from === 'hand' && o.card.cost.length <= FOLLOW.creerMaxCost);
  }

  /** Bonus Créer d'un autre joueur : crée ce petit monstre de sa main, ou passe (null). */
  follow(cardId: number | null): void {
    const p = this.pending;
    if (p?.type !== 'suivre') throw new Error('Pas de bonus en cours.');
    if (cardId !== null) {
      const opt = this.followOptions().find((o) => o.card.id === cardId);
      if (!opt) throw new Error(`Il faut un monstre de ta main coûtant au plus ${FOLLOW.creerMaxCost}.`);
      const effects = this.effects();
      this.hand.splice(
        this.hand.findIndex((c) => c.id === cardId),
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
      this.say(`Bonus Créer : ${opt.card.name}.`);
      this.fireTrophies(effects, opt.card);
    }
    this.nextFollower(p.active, p.queue);
  }

  private nextFollower(active: number, queue: number[]) {
    const next = queue.find((i) => {
      this.current = i;
      this.pending = { type: 'suivre', active, queue: [] };
      return this.followOptions().length > 0;
    });
    if (next === undefined) {
      this.current = active;
      this.pending = null;
      this.advance();
      return;
    }
    this.current = next;
    this.pending = { type: 'suivre', active, queue: queue.slice(queue.indexOf(next) + 1) };
  }

  /** Bonus mineurs des autres joueurs après une action de base. */
  private giveFollowBonus(action: ActionId): boolean {
    if (!this.suivre || this.players.length === 1) return false;
    const active = this.current;
    const others = this.players.map((_, k) => (active + k) % this.players.length).slice(1);
    if (action === 'creer') {
      this.nextFollower(active, others);
      return this.pending?.type === 'suivre';
    }
    for (const i of others) {
      const p = this.players[i];
      if (action === 'ramasser') {
        const c = this.drawOne();
        if (c) p.resources.push(c);
      } else if (action === 'fouiller') {
        const c = this.graveyard.pop();
        if (c) p.hand.push(c);
      } else {
        const c = this.drawOne();
        if (c) p.hand.push(c);
      }
    }
    const what = { ramasser: '+1 ressource', fouiller: '+1 idée du cimetière', repos: '+1 idée de la pioche', creer: '' }[action];
    this.say(`Les autres joueurs : ${what}.`);
    return false;
  }

  private endTurn() {
    this.pending = null;
    const action = this.baseAction;
    this.baseAction = null;
    if (action && this.giveFollowBonus(action)) return;
    this.advance();
  }

  private advance() {
    this.turn++;
    if (!this.endReason) {
      const big = this.players.find((p) => p.tableau.length >= SETUP.monstersToEnd);
      if (big)
        this.endReason = `${this.players.length > 1 ? `${big.name} a` : 'tu as'} ${SETUP.monstersToEnd} monstres`;
      else if (this.quartiers.every((q) => q.capturedBy !== undefined)) this.endReason = 'tous les quartiers sont capturés';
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
