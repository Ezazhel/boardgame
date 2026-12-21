import { buildChildren, buildDeck } from './cards.ts';
import { findPayment, rulesFrom, type PayRules, type Payment } from './payment.ts';
import { makeRng, shuffle } from './rng.ts';
import {
  CHILD_KINDS,
  FAMILIES,
  FAMILY_ACTION,
  effectAction,
  type ActionId,
  type Card,
  type Child,
  type ChildBonus,
  type ChildKind,
  type Effect,
  type Family,
  type Material,
  type Monster,
} from './types.ts';

/** Valeurs de base. */
export const BASE = {
  /** Action Pioche (●) : regarde 2 cartes de la pioche, en garde 1. */
  drawLook: 2,
  drawKeep: 1,
  /** Fin de tour : chaque joueur pioche ce nombre de cartes. */
  endDraw: 2,
  /** Action Repos (✚) : pioche 1, ou réactive 1 monstre. */
  restDraw: 1,
  /** En fin de tour, on redescend à ce nombre de cartes en main. */
  handLimit: 10,
  /** La rivière de monstres, file d'actions commune : 3 cartes, 4 pendant un tour (la carte posée), puis on en reprend une. */
  river: 3,
  /** Rivière d'enfants à effrayer. */
  children: 4,
} as const;

const MAT_NAME: Record<Material, string> = { tete: 'Tête', corps: 'Corps', main: 'Main', pied: 'Pied' };

/** Mise en place. */
export const SETUP = {
  /** Cartes en main par joueur (pas de monstre devant soi au départ). */
  hand: 6,
  /** Un joueur a effrayé ce nombre d'enfants de la même ville (ou un de chaque ville) : la fin est déclenchée. */
  sameKindToEnd: 3,
} as const;

/**
 * Collection des monstres créés, façon Wild Space :
 * - série identique : dans une même famille, le 3e monstre et chacun des suivants rapportent `same` ;
 * - série complète : chaque série d'un monstre de chaque famille (● ▲ ■ ✚) rapporte `set` (cumulable).
 */
export const COLLECTION = { sameFrom: 3, same: 1, set: 3 };

/** Nombre de monstres de chaque famille. */
export const familyCounts = (cards: Card[]): number[] => FAMILIES.map((f) => cards.filter((c) => c.family === f).length);
/** Séries complètes (un monstre de chaque famille). */
export const setsOf = (cards: Card[]): number => Math.min(...familyCounts(cards));
/** Points de collection de ces monstres. */
export function collectionScore(cards: Card[]): number {
  const same = familyCounts(cards).reduce((s, n) => s + Math.max(0, n - COLLECTION.sameFrom + 1), 0);
  return same * COLLECTION.same + setsOf(cards) * COLLECTION.set;
}
const KIND_PLURAL: Record<ChildKind, string> = {
  paris: 'de Paris',
  tokyo: 'de Tokyo',
  rio: 'de Rio',
  quebec: 'de Québec',
};

/** L'équipe (ou le symbole donné par une Goule) contient-elle la famille dont l'enfant a peur ? */
export function phobiaMet(child: Child, team: Card[], symbols: Family[] = []): boolean {
  const f = child.phobia;
  return !f || symbols.includes(f) || team.some((c) => c.family === f);
}

/** D'où l'on pioche : le dessus de la pioche (caché), une carte de la rivière, le dessus du cimetière. */
export type DrawFrom = 'pioche' | 'riviere' | 'cimetiere';

/** Une étape de la file : l'action d'une carte de la rivière (figée quand on a posé sa carte). */
export interface Step {
  /** La première carte de cette couleur dans la rivière. */
  cardId: number;
  /** Toutes les cartes de cette couleur : l'action se fait une fois, +1 par carte en plus. */
  cardIds: number[];
  family: Family;
  action: ActionId;
}

/** L'ordre des phases de la rangée, façon Race for the Galaxy : ● Pioche, ■ Créer, ▲ Effrayer, ✚ Repos. */
export const PHASES: readonly Family[] = ['rond', 'carre', 'triangle', 'croix'];

/** Les places précises d'abord, pour que « n'importe lequel » serve au reste. */
const sortSlots = (slots: (Family | null)[]) => [...slots].sort((a, b) => (a === null ? 1 : 0) - (b === null ? 1 : 0));

export type Pending =
  /** Début du tour : pose une carte à droite de la rivière (`play`) ; main vide : passe (`pass`). */
  | { type: 'jouer' }
  /** Après la rangée : tes monstres en ligne, de gauche à droite ; ce monstre-ci s'active, ou on passe au suivant. */
  | { type: 'monstre'; id: number }
  /**
   * Pioche : encore `left` carte(s) à prendre (dessus de la pioche ou du cimetière) ;
   * et pour chaque morceau de `needs`, 1 carte visible (rivière, dessus du cimetière) qui le donne.
   */
  | { type: 'piocher'; left: number; needs: Material[] }
  /** Créer : un monstre de la main, payé en sacrifiant d'autres cartes de la main (on peut y renoncer). */
  | { type: 'creer'; bonus?: boolean }
  /** Effrayer : choisis l'équipe et l'enfant (on peut y renoncer). */
  | { type: 'envoyer' }
  /**
   * Réactiver des monstres épuisés : une place par monstre (`null` : n'importe lequel).
   * Rangée ✚ : `orDraw` — au lieu de réactiver, on pioche ce nombre de cartes.
   */
  | { type: 'reactive'; slots: (Family | null)[]; orDraw?: number }
  /** Bonus d'un enfant : regarde N cartes, garde K. */
  | { type: 'regard'; cards: Card[]; keep: number }
  /** Fin de tour : défausser jusqu'à la limite de main. */
  | { type: 'defausse'; count: number }
  /** Tout est fait : le joueur passe la main (bouton « Fin de tour »). */
  | { type: 'fin' };

export interface BuildOption {
  card: Card;
  payment: Payment;
}

export interface Player {
  name: string;
  /** Main unique : chaque carte est un monstre à créer, une action à poser dans la rivière, ou un morceau à sacrifier. */
  hand: Card[];
  /** Monstres créés. */
  tableau: Monster[];
  /** Enfants effrayés : tes points. */
  children: Child[];
}

export class Game {
  readonly seed: number;
  private readonly rng: () => number;
  players: Player[];
  /** Index du joueur dont c'est le tour. */
  current = 0;
  /** La pioche ; le dessus est le dernier élément. */
  deck: Card[];
  /** Rivière de monstres : la file d'actions commune, lue de gauche à droite. */
  river: Card[] = [];
  /** Le dessus du cimetière (le dernier élément) est visible et se pioche. */
  graveyard: Card[] = [];
  /** Pioche des enfants (le dessus est le dernier élément). */
  kids: Child[];
  /** Rivière des enfants à effrayer. */
  kidRiver: Child[] = [];
  deckExhausted = 0;
  /** Nombre de tours joués au total. */
  turn = 1;
  round = 1;
  pending: Pending | null = { type: 'jouer' };
  over = false;
  endReason = '';
  log: string[] = [];

  /** La carte posée ce tour (on ne peut pas la reprendre). */
  played: number | null = null;
  /** Les actions de la rivière, figées quand la carte est posée. */
  steps: Step[] = [];
  /** L'étape en cours. */
  step = 0;
  /** L'action en cours (rangée, ou monstre activé) : ses passifs s'appliquent. */
  action: ActionId | null = null;
  /** Le monstre activé en cours (une Goule activée donne son bonus mais ne part pas). */
  boost: Monster | null = null;
  /** Rangée ■ : le morceau qu'offre la carte Golem de la rivière, déduit du coût de la création. */
  discount: Material[] = [];
  /** Rangée : cartes de la même couleur en plus dans la rivière (+1 à l'action par carte). */
  rowBoost = 0;
  /** Effrayer épuise l'équipe (règle) ; `false` : variante d'étude, l'équipe a seulement servi pour le tour. */
  exhaustOnScare = true;
  /** Les monstres qui ont servi ce tour (activés, ou partis effrayer) : chacun ne sert qu'une fois par tour. */
  usedThisTurn: number[] = [];
  /** Phase de ses monstres : la position dans la ligne (de gauche à droite). */
  private cursor = 0;
  /** Ce qu'il reste à faire dans l'étape en cours (après la réactivation, la pioche du repos…). */
  private todo: Pending[] = [];

  constructor(seed: number, names: string[] = ['Solo']) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.deck = shuffle(buildDeck(), this.rng);
    this.kids = shuffle(buildChildren(), this.rng);
    this.players = names.map((name) => ({ name, hand: [], tableau: [], children: [] }));
    this.refillRiver();
    this.refillKids();
    for (const p of this.players) p.hand.push(...this.drawMany(SETUP.hand));
    this.say(`Nouvelle partie (graine ${seed}), ${names.length} joueur(s).`);
  }

  // ------------------------------------------------- joueur dont c'est le tour

  get me(): Player {
    return this.players[this.current];
  }
  get hand(): Card[] {
    return this.me.hand;
  }
  get tableau(): Monster[] {
    return this.me.tableau;
  }
  get cards(): Card[] {
    return this.tableau.map((m) => m.card);
  }
  /** L'action en cours dans la rivière (ou null hors de la file). */
  get currentStep(): Step | null {
    return this.steps[this.step] ?? null;
  }

  // ---------------------------------------------------------------- score

  childScoreOf(i: number): number {
    return this.players[i].children.reduce((s, c) => s + c.points, 0);
  }
  monstersOf(i: number): Card[] {
    return this.players[i].tableau.map((m) => m.card);
  }
  collectionOf(i: number): number {
    return collectionScore(this.monstersOf(i));
  }
  /** Points imprimés sur les monstres créés. */
  monsterPointsOf(i: number): number {
    return this.monstersOf(i).reduce((s, c) => s + c.points, 0);
  }
  scoreOf(i: number): number {
    return this.childScoreOf(i) + this.monsterPointsOf(i) + this.collectionOf(i);
  }
  /** Ce joueur déclenche la fin (façon Zenith) : N enfants d'une même ville, ou un de chaque ville. Sinon null. */
  collectionEnd(i: number): string | null {
    const kids = this.players[i].children;
    if (CHILD_KINDS.every((k) => kids.some((c) => c.kind === k))) return 'un enfant de chaque ville';
    for (const k of CHILD_KINDS)
      if (kids.filter((c) => c.kind === k).length >= SETUP.sameKindToEnd) return `${SETUP.sameKindToEnd} enfants ${KIND_PLURAL[k]}`;
    return null;
  }

  get totalCards(): number {
    return (
      this.deck.length +
      this.river.length +
      this.graveyard.length +
      this.players.reduce((n, p) => n + p.hand.length + p.tableau.length, 0) +
      (this.pending?.type === 'regard' ? this.pending.cards.length : 0)
    );
  }

  // ---------------------------------------------------------------- règles

  monster(id: number): Monster | undefined {
    return this.tableau.find((m) => m.card.id === id);
  }
  get ready(): Monster[] {
    return this.tableau.filter((m) => !m.exhausted);
  }

  /** Ce monstre peut-il encore s'activer ce tour : actif (pas ∞), prêt, et pas encore utilisé ? */
  usable(m: Monster): boolean {
    return !m.exhausted && !m.card.effect.passive && m.card.effect.kind !== 'aucun' && !this.usedThisTurn.includes(m.card.id);
  }

  /** Le monstre qu'on peut activer maintenant (phase de ses monstres), en liste. */
  activable(): Monster[] {
    const p = this.pending;
    if (p?.type !== 'monstre') return [];
    return this.tableau.filter((m) => m.card.id === p.id);
  }

  /** Les passifs ∞ du joueur qui renforcent cette action (les convertisseurs : à chaque Créer, quelle que soit leur famille). */
  passives(action: ActionId): Effect[] {
    return this.tableau.filter((m) => m.card.effect.passive && effectAction(m.card.effect) === action).map((m) => m.card.effect);
  }

  /** Les effets qui s'appliquent à l'action en cours : le monstre activé + les passifs. */
  stepEffects(): Effect[] {
    if (!this.action) return [];
    const row: Effect[] =
      this.action === 'creer'
        ? this.discount.map((material) => ({ kind: 'gain', material }))
        : this.action === 'envoyer' && this.rowBoost
          ? [{ kind: 'envoyer', fear: this.rowBoost }]
          : [];
    return [...(this.boost ? [this.boost.card.effect] : []), ...row, ...this.passives(this.action)];
  }

  /** Règles de paiement : Golems activés et passifs. */
  payRules(): PayRules {
    return rulesFrom(this.stepEffects());
  }

  /** Les cartes visibles qu'on peut prendre : la rivière (sauf la carte posée ce tour) et le dessus du cimetière. */
  visible(): Card[] {
    const top = this.graveyard[this.graveyard.length - 1];
    return [...this.river.filter((c) => c.id !== this.played), ...(top ? [top] : [])];
  }
  visibleWith(need: Material): Card[] {
    return this.visible().filter((c) => c.back.includes(need));
  }

  /** Les monstres constructibles : depuis la main, payés avec les autres cartes de la main. */
  buildOptions(): BuildOption[] {
    const rules = this.payRules();
    const out: BuildOption[] = [];
    for (const card of this.hand) {
      const payment = findPayment(
        card.cost,
        this.hand.filter((c) => c.id !== card.id),
        rules,
        (c) => 1 + c.cost.length / 10 + (c.back.length - 1) / 20,
        card.famCost,
      );
      if (payment) out.push({ card, payment });
    }
    return out;
  }

  /** Ces cartes de la main paient-elles exactement ce monstre (sans carte en trop) ? */
  payWith(card: Card, ids: number[]): Payment | null {
    const chosen = this.hand.filter((c) => ids.includes(c.id) && c.id !== card.id);
    if (chosen.length !== new Set(ids).size) return null;
    const pay = findPayment(card.cost, chosen, this.payRules(), undefined, card.famCost);
    return pay && pay.used.length === chosen.length ? pay : null;
  }

  /** Monstres qui peuvent effrayer : prêts, hors Goules activées pour leur bonus. */
  senders(): Monster[] {
    return this.ready.filter((m) => m !== this.boost && !this.usedThisTurn.includes(m.card.id));
  }

  /** Symboles de famille donnés par les Goules. */
  envoyerSymbols(): Family[] {
    return this.stepEffects().flatMap((e) => (e.kind === 'envoyer' && e.symbol ? [e.symbol] : []));
  }

  /** Frayeur d'une équipe : ses monstres, + les bonus des Goules activées et des passifs. */
  teamFear(ids: number[]): number {
    const team = this.tableau.filter((m) => ids.includes(m.card.id));
    let fear = team.reduce((s, m) => s + m.card.fear, 0);
    for (const e of this.stepEffects()) {
      if (e.kind !== 'envoyer') continue;
      fear += e.fear;
      if (e.each) fear += team.filter((m) => m.card.family === e.each).length;
    }
    return fear;
  }

  /** Pourquoi cette équipe ne peut pas effrayer cet enfant (ou null). */
  whyNotSend(childId: number, ids: number[]): string | null {
    if (this.pending?.type !== 'envoyer') return 'Ce n’est pas le moment d’effrayer.';
    const child = this.kidRiver.find((k) => k.id === childId);
    if (!child) return 'Cet enfant n’est pas dans la rivière.';
    if (new Set(ids).size !== ids.length) return 'Monstre en double.';
    for (const id of ids) {
      const m = this.monster(id);
      if (!m) return 'Monstre inconnu.';
      if (m === this.boost) return `${m.card.name} donne son bonus, mais ne part pas.`;
      if (m.exhausted) return `${m.card.name} est épuisé.`;
      if (this.usedThisTurn.includes(id)) return `${m.card.name} a déjà servi ce tour.`;
    }
    if (!ids.length) return 'Il faut au moins un monstre.';
    const fear = this.teamFear(ids);
    if (fear < child.fear) return `Frayeur ${fear} / ${child.fear} : pas assez effrayant.`;
    const team = this.tableau.filter((m) => ids.includes(m.card.id)).map((m) => m.card);
    if (!phobiaMet(child, team, this.envoyerSymbols())) return 'Il manque la famille dont il a peur.';
    return null;
  }

  /** Ce monstre épuisé peut-il prendre une place de réactivation ? */
  canReactivate(id: number): boolean {
    const p = this.pending;
    const m = this.monster(id);
    return p?.type === 'reactive' && !!m?.exhausted && !m.hidden && p.slots.some((f) => f === null || f === m.card.family);
  }

  // ---------------------------------------------------------------- tour

  /** Pose une carte de la main à droite de la rivière, puis lance la rangée. */
  play(cardId: number): void {
    if (this.pending?.type !== 'jouer') throw new Error('Ce n’est pas le moment de poser une carte.');
    const at = this.hand.findIndex((c) => c.id === cardId);
    if (at < 0) throw new Error('Cette carte n’est pas dans ta main.');
    const [card] = this.hand.splice(at, 1);
    this.river.push(card);
    this.played = card.id;
    this.say(`Pose ${card.name} à droite de la rivière.`);
    this.startQueue();
  }

  /** Main vide : on ne peut rien poser, le tour passe (la pioche de fin de tour a lieu). */
  pass(): void {
    if (this.pending?.type !== 'jouer') throw new Error('Ce n’est pas le moment de passer.');
    if (this.hand.length) throw new Error('Tu dois poser une carte.');
    this.say('Main vide : passe son tour.');
    this.finish();
  }

  private startQueue() {
    // Une phase par couleur présente, dans l'ordre fixe ; plusieurs cartes d'une couleur renforcent l'action.
    this.steps = PHASES.flatMap((family) => {
      const ids = this.river.filter((c) => c.family === family).map((c) => c.id);
      return ids.length ? [{ cardId: ids[0], cardIds: ids, family, action: FAMILY_ACTION[family] }] : [];
    });
    this.step = 0;
    this.startStep();
  }

  /** 1. La rangée : chaque action de base, de gauche à droite (avec les passifs). 2. Puis ses monstres. */
  private startStep() {
    this.todo = [];
    this.boost = null;
    this.discount = [];
    this.rowBoost = 0;
    if (this.step < this.steps.length) {
      const s = this.steps[this.step];
      this.action = s.action;
      this.rowBoost = s.cardIds.length - 1;
      this.todo = this.baseAction(s.action, this.river.filter((c) => s.cardIds.includes(c.id)));
      return this.next();
    }
    this.action = null;
    this.cursor = 0;
    this.nextMonster();
  }

  /** L'action de base d'une carte de la rangée, avec les passifs du joueur. */
  private baseAction(action: ActionId, cards: Card[]): Pending[] {
    const effects = this.passives(action);
    const more = Math.max(0, cards.length - 1);
    const plus = more ? ` (+${more}, ${cards.length} cartes de cette couleur)` : '';
    switch (action) {
      case 'piocher': {
        // Regarde 2, garde 1 (un passif Charognard en ajoute une à regarder et à garder).
        let extra = more;
        const needs: Material[] = [];
        for (const e of effects)
          if (e.kind === 'piocher') {
            extra += e.cards;
            if (e.plus) needs.push(e.plus);
          }
        const out: Pending[] = [];
        const look = this.drawMany(BASE.drawLook + extra);
        if (look.length) {
          const keep = Math.min(BASE.drawKeep + extra, look.length);
          this.say(`Rangée · Pioche${plus} : regarde ${look.length} carte(s), en garde ${keep}.`);
          out.push({ type: 'regard', cards: look, keep });
        }
        if (needs.length) out.push({ type: 'piocher', left: 0, needs });
        return out;
      }
      case 'creer':
        // Le morceau qu'offre chaque carte Golem de la rivière paie un emplacement du coût.
        this.discount = cards.map((c) => c.back[0]);
        this.say(`Rangée · Créer, avec ${this.discount.map((m) => MAT_NAME[m]).join(', ')} offert(s).`);
        return [{ type: 'creer' }];
      case 'envoyer':
        this.say(`Rangée · Effrayer${more ? ` : +${more} Frayeur` : ''}.`);
        return [{ type: 'envoyer' }];
      case 'repos': {
        // Pioche N, ou redresse N monstres (N = cartes violettes), + les Dormeurs passifs.
        const slots: (Family | null)[] = Array.from({ length: cards.length }, () => null);
        for (const e of effects) if (e.kind === 'reactive') slots.push(e.family ?? null);
        this.say(`Rangée · Repos : pioche ${BASE.restDraw + more}, ou redresse ${slots.length} monstre(s) incliné(s) face visible.`);
        return [{ type: 'reactive', slots: sortSlots(slots), orDraw: BASE.restDraw + more }];
      }
    }
  }

  /** Phase de ses monstres : le prochain monstre de la ligne qui peut s'activer ; sinon, la fin du tour. */
  private nextMonster() {
    this.boost = null;
    this.action = null;
    while (this.cursor < this.tableau.length && !this.usable(this.tableau[this.cursor])) this.cursor++;
    const m = this.tableau[this.cursor];
    if (m) this.pending = { type: 'monstre', id: m.card.id };
    else this.finish();
  }

  /** Active le monstre en cours de la ligne : il fait l'action de sa famille avec son effet (sans s'épuiser). */
  activate(id: number): void {
    const p = this.pending;
    if (p?.type !== 'monstre') throw new Error('Ce n’est pas le moment d’activer un monstre.');
    if (p.id !== id) throw new Error('Les monstres s’activent dans l’ordre de la ligne, de gauche à droite.');
    const m = this.monster(id)!;
    this.cursor = this.tableau.indexOf(m) + 1;
    this.boost = m;
    this.usedThisTurn.push(m.card.id);
    const e = m.card.effect;
    // L'action que lance son effet (un Charognard qui gagne un morceau lance une création).
    this.action = effectAction(e) ?? FAMILY_ACTION[m.card.family];
    this.say(`Active ${m.card.name}.`);
    switch (e.kind) {
      case 'piocher':
        this.todo = [{ type: 'piocher', left: e.cards, needs: e.plus ? [e.plus] : [] }];
        break;
      case 'envoyer':
        this.todo = [{ type: 'envoyer' }];
        break;
      case 'substitute':
      case 'gain':
      case 'buildDraw':
        this.todo = [{ type: 'creer' }];
        break;
      case 'reactive':
        this.todo = [{ type: 'reactive', slots: [e.family ?? null] }];
        break;
      case 'rest':
        this.todo = [{ type: 'piocher', left: e.draw, needs: e.plus ? [e.plus] : [] }];
        break;
    }
    this.next();
  }

  /** Passe à la suite (ou à l'étape suivante), en sautant ce qui est impossible. */
  private next() {
    while (this.todo.length) {
      const p = this.todo.shift()!;
      if (this.possible(p)) {
        this.pending = p;
        return;
      }
      this.skipped(p);
    }
    if (this.step < this.steps.length) {
      this.step++;
      this.startStep();
    } else this.nextMonster();
  }

  private possible(p: Pending): boolean {
    switch (p.type) {
      case 'piocher':
        return this.canStillDraw(p);
      case 'creer':
        return this.buildOptions().length > 0;
      case 'envoyer':
        return this.kidRiver.length > 0 && this.senders().length > 0;
      case 'reactive':
        return (
          this.tableau.some((m) => m.exhausted && !m.hidden && p.slots.some((f) => f === null || f === m.card.family)) ||
          (!!p.orDraw && this.deck.length + this.graveyard.length > 0)
        );
      default:
        return true;
    }
  }

  private skipped(p: Pending) {
    if (p.type === 'creer') this.say('Rien à créer.');
    if (p.type === 'envoyer') this.say(this.kidRiver.length ? 'Aucun monstre prêt pour effrayer.' : 'Plus aucun enfant à effrayer.');
  }

  private canStillDraw(p: { left: number; needs: Material[] }): boolean {
    if (p.left > 0 && this.deck.length + this.graveyard.length > 0) return true;
    return p.needs.some((m) => this.visibleWith(m).length > 0);
  }

  /**
   * Renonce à la suite de l'action en cours (créer, effrayer, réactiver, piocher) ;
   * dans la ligne de ses monstres : passe ce monstre (`all` : tous les suivants aussi).
   */
  skip(all = false): void {
    const p = this.pending;
    if (!p || p.type === 'jouer' || p.type === 'defausse' || p.type === 'regard' || p.type === 'fin') throw new Error('Rien à passer ici.');
    if (p.type === 'monstre') {
      this.cursor = all ? this.tableau.length : this.tableau.findIndex((m) => m.card.id === p.id) + 1;
      return this.nextMonster();
    }
    this.next();
  }

  /** Piocher : le dessus de la pioche ou du cimetière, ou une carte visible qui donne un morceau demandé. */
  draw(from: DrawFrom, cardId?: number): void {
    const r = this.pending;
    // Rangée ✚ : piocher au lieu de réactiver.
    if (r?.type === 'reactive' && r.orDraw) this.pending = { type: 'piocher', left: r.orDraw, needs: [] };
    const p = this.pending;
    if (p?.type !== 'piocher') throw new Error('Rien à piocher.');
    const top = this.graveyard[this.graveyard.length - 1];
    let card: Card | undefined;
    if (from === 'pioche') {
      if (p.left <= 0) throw new Error('Il reste seulement des cartes visibles au morceau précis.');
      card = this.drawOne();
      if (card) p.left--;
    } else {
      const target = from === 'cimetiere' ? top : this.river.find((c) => c.id === cardId);
      if (!target) throw new Error('Il n’y a rien à prendre ici.');
      if (target.id === this.played) throw new Error('Tu ne peux pas reprendre la carte que tu viens de poser.');
      const need = p.needs.findIndex((m) => target.back.includes(m));
      if (from === 'riviere' && need < 0) throw new Error('Cette carte ne donne pas le morceau demandé.');
      if (from === 'cimetiere' && need < 0 && p.left <= 0) throw new Error('Cette carte ne donne pas le morceau demandé.');
      // Le cimetière sert d'abord pour une pioche simple ; sinon pour un morceau précis.
      if (from === 'cimetiere' && p.left > 0) p.left--;
      else p.needs.splice(need, 1);
      card = from === 'cimetiere' ? this.graveyard.pop() : this.river.splice(this.river.indexOf(target), 1)[0];
    }
    if (!card) throw new Error('Il n’y a rien à prendre ici.');
    this.hand.push(card);
    this.say(from === 'pioche' ? 'Pioche une carte.' : `Prend ${card.name} ${from === 'riviere' ? 'dans la rivière' : 'sur le cimetière'}.`);
    if (!this.canStillDraw(p)) this.next();
  }

  /** Créer : construit un monstre de la main, payé en sacrifiant des cartes de la main (`pay` : celles choisies). */
  build(cardId: number, pay?: number[]): void {
    const p = this.pending;
    if (p?.type !== 'creer') throw new Error('Ce n’est pas le moment de créer.');
    const opt = this.buildOptions().find((o) => o.card.id === cardId);
    if (!opt) throw new Error('Pas assez de morceaux en main pour ce monstre.');
    if (pay) {
      const custom = this.payWith(opt.card, pay);
      if (!custom) throw new Error('Ces cartes ne paient pas exactement ce monstre.');
      opt.payment = custom;
    }
    const draws = p.bonus ? 0 : this.stepEffects().filter((e) => e.kind === 'buildDraw').length;
    this.hand.splice(this.hand.indexOf(opt.card), 1);
    for (const used of opt.payment.used) {
      this.hand.splice(this.hand.indexOf(used), 1);
      this.graveyard.push(used);
    }
    this.tableau.push({ card: opt.card, exhausted: false });
    this.say(
      `Créé : ${opt.card.name}, en sacrifiant ${opt.payment.used.map((c) => c.name).join(', ') || 'rien'}` +
        (opt.payment.swapped.length ? ` (${opt.payment.swapped.length} morceau(x) obtenu(s) en transformant 2 cartes)` : '') +
        (opt.payment.gained.length ? `, ${opt.payment.gained.length} morceau(x) gagné(s)` : '') +
        '.',
    );
    for (let i = 0; i < draws; i++) {
      const c = this.drawOne();
      if (!c) break;
      this.hand.push(c);
      this.say('Puis pioche une carte (passif).');
    }
    this.next();
  }

  /** Effrayer : l'équipe effraie l'enfant ; ses monstres sont épuisés. Puis le bonus de l'enfant (⚡), s'il en a un. */
  send(childId: number, ids: number[]): void {
    const why = this.whyNotSend(childId, ids);
    if (why) throw new Error(why);
    const team = this.tableau.filter((m) => ids.includes(m.card.id));
    const fear = this.teamFear(ids);
    const child = this.kidRiver.splice(
      this.kidRiver.findIndex((k) => k.id === childId),
      1,
    )[0];
    for (const m of team) {
      m.exhausted = this.exhaustOnScare;
      m.hidden = this.exhaustOnScare;
      this.usedThisTurn.push(m.card.id);
    }
    this.me.children.push(child);
    this.refillKids();
    this.say(`${team.map((m) => m.card.name).join(' + ')} ${team.length > 1 ? 'effraient' : 'effraie'} ${child.name} (Frayeur ${fear}) : +${child.points}.`);
    const bonus = this.bonusPending(child.bonus);
    if (bonus) this.todo.unshift(bonus);
    this.next();
  }

  /** Le bonus immédiat d'un enfant (⚡). */
  private bonusPending(b?: ChildBonus): Pending | null {
    switch (b?.kind) {
      case 'pioche':
        this.say(`⚡ Bonus : pioche ${b.cards}.`);
        return { type: 'piocher', left: b.cards, needs: [] };
      case 'regard': {
        const cards = this.drawMany(b.look);
        if (!cards.length) return null;
        this.say(`⚡ Bonus : regarde ${cards.length} carte(s), en garde ${Math.min(b.keep, cards.length)}.`);
        return { type: 'regard', cards, keep: Math.min(b.keep, cards.length) };
      }
      case 'reactive':
        this.say('⚡ Bonus : réactive un monstre.');
        return { type: 'reactive', slots: [null] };
      case 'creer':
        this.say('⚡ Bonus : crée un monstre.');
        return { type: 'creer', bonus: true };
      default:
        return null;
    }
  }

  /** Bonus « regarde N, garde K » : garde ces cartes ; les autres vont au cimetière. */
  keep(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'regard') throw new Error('Rien à garder.');
    if (new Set(ids).size !== p.keep || ids.some((id) => !p.cards.some((c) => c.id === id)))
      throw new Error(`Garde exactement ${p.keep} carte(s).`);
    for (const c of p.cards) (ids.includes(c.id) ? this.hand : this.graveyard).push(c);
    this.say(`Garde ${p.cards.filter((c) => ids.includes(c.id)).map((c) => c.name).join(', ')}.`);
    this.next();
  }

  /** Repos : réactive ce monstre épuisé (il prend une place de réactivation). */
  reactivate(monsterId: number): void {
    const p = this.pending;
    if (p?.type !== 'reactive') throw new Error('Rien à réactiver.');
    const m = this.monster(monsterId);
    if (!m?.exhausted) throw new Error('Choisis un monstre épuisé.');
    if (m.hidden) throw new Error('Ce monstre a effrayé ce tour-ci (face cachée) : on ne peut pas encore le redresser.');
    const at = p.slots.findIndex((f) => f === m.card.family);
    const slot = at >= 0 ? at : p.slots.indexOf(null);
    if (slot < 0) throw new Error('Ce monstre n’est pas de la bonne famille.');
    p.slots.splice(slot, 1);
    p.orDraw = 0;
    m.exhausted = false;
    this.say(`${m.card.name} est de nouveau prêt.`);
    if (!p.slots.length || !this.possible(p)) this.next();
  }

  /** Fin de tour : défausse jusqu'à la limite de main. */
  discard(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'defausse') throw new Error('Rien à défausser.');
    if (new Set(ids).size !== p.count || ids.some((id) => !this.hand.some((c) => c.id === id)))
      throw new Error(`Défausse exactement ${p.count} carte(s).`);
    for (let i = this.hand.length - 1; i >= 0; i--) if (ids.includes(this.hand[i].id)) this.graveyard.push(...this.hand.splice(i, 1));
    this.say(`Défausse ${p.count} carte(s).`);
    this.pending = { type: 'fin' };
  }

  /** « Fin de tour » : le joueur passe la main au suivant. */
  endTurn(): void {
    if (this.pending?.type !== 'fin') throw new Error('Le tour n’est pas terminé.');
    this.nextPlayer();
  }

  // ---------------------------------------------------------------- interne

  /**
   * Fin du tour : la carte la plus à gauche de la rivière va au cimetière (elle revient à 3) ; s'il en manque, on complète
   * par la droite. Trois cartes de la même famille, ou du même morceau : on les défausse toutes et on en retourne 3.
   * Puis on redescend à la limite de main, et le joueur passe la main.
   */
  private finish() {
    while (this.river.length > BASE.river) this.graveyard.push(this.river.shift()!);
    this.refillRiver();
    for (let guard = 0; guard < 10 && this.riverClogged(); guard++) {
      this.say('Rivière bouchée (même famille ou même morceau) : elle part au cimetière, 3 nouvelles cartes.');
      this.graveyard.push(...this.river.splice(0));
      this.refillRiver();
    }
    const drawn = this.drawMany(BASE.endDraw);
    this.hand.push(...drawn);
    if (drawn.length) this.say(`Fin de tour : pioche ${drawn.length} carte(s).`);
    const excess = this.hand.length - BASE.handLimit;
    this.pending = excess > 0 ? { type: 'defausse', count: excess } : { type: 'fin' };
  }

  /** Les 3 cartes de la rivière ont toutes la même famille, ou toutes le même morceau. */
  riverClogged(): boolean {
    const r = this.river;
    if (r.length < BASE.river) return false;
    return r.every((c) => c.family === r[0].family) || r.every((c) => c.back[0] === r[0].back[0]);
  }

  private nextPlayer() {
    this.played = null;
    this.steps = [];
    this.step = 0;
    this.action = null;
    this.boost = null;
    this.discount = [];
    this.rowBoost = 0;
    this.usedThisTurn = [];
    this.cursor = 0;
    this.todo = [];
    this.turn++;
    if (!this.endReason) {
      const why = this.collectionEnd(this.current);
      if (why) this.endReason = `${this.players.length > 1 ? `${this.me.name} a` : 'tu as'} effrayé ${why}`;
      else if (this.kidRiver.length === 0) this.endReason = 'plus aucun enfant à effrayer';
      if (this.endReason && this.players.length > 1) this.say(`Fin déclenchée : ${this.endReason}. On finit le tour de table.`);
    }
    this.current = (this.current + 1) % this.players.length;
    if (this.current === 0) {
      if (this.endReason) {
        this.over = true;
        this.pending = null;
        const scores = this.players.map((p, i) => `${p.name} ${this.scoreOf(i)}`).join(', ');
        this.say(`Fin de partie : ${this.endReason}. Scores : ${scores}.`);
        return;
      }
      this.round++;
    }
    this.wakeUp();
    this.pending = { type: 'jouer' };
  }

  /** Début du tour : les monstres inclinés face visible se redressent, puis ceux face cachée se retournent (toujours inclinés). */
  private wakeUp() {
    const up = this.tableau.filter((m) => m.exhausted && !m.hidden);
    for (const m of up) m.exhausted = false;
    for (const m of this.tableau) m.hidden = false;
    if (up.length) this.say(`Début du tour : ${up.map((m) => m.card.name).join(', ')} se redresse${up.length > 1 ? 'nt' : ''}.`);
  }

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
    if (this.deck.length === 0 && this.graveyard.length > 0) {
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

  private refillKids() {
    while (this.kidRiver.length < BASE.children && this.kids.length) this.kidRiver.push(this.kids.pop()!);
  }

  private say(msg: string) {
    const who = this.players?.length > 1 ? `${this.me.name} · ` : '';
    this.log.unshift(`[T${this.turn}] ${who}${msg}`);
  }
}
