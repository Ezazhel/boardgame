import { buildChildren, buildDeck, starters } from './cards.ts';
import { findPayment, rulesFrom, type Payment } from './payment.ts';
import { makeRng, shuffle } from './rng.ts';
import {
  VARIANT,
  ACTION_FAMILY,
  CHILD_KINDS,
  FAMILIES,
  FAMILY_ACTION,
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

/** Valeurs de base des actions, avant les pouvoirs des monstres. */
export const BASE = {
  /** Repos : on prend aussi cette quantité de cartes. */
  reposCards: 1,
  /** Au repos, on redescend à ce nombre de cartes en main. */
  handLimit: 10,
  /** Rivière de monstres. */
  river: 4,
  /** Rivière d'enfants à effrayer. */
  children: 4,
} as const;

/** Mise en place. */
export const SETUP = {
  /** Cartes en main par joueur. Chaque carte est un monstre… et le morceau qu'on obtient en la sacrifiant. */
  hand: 5,
  /** Un joueur a effrayé ce nombre d'enfants de la même sorte (ou un de chaque sorte) : la partie s'arrête. */
  sameKindToEnd: 3,
  /** Réserve de trophées 🏆 par joueur : vide, la partie s'arrête. */
  trophiesPerPlayer: 12,
} as const;

/**
 * Collection des monstres (créés ou bloqués sous les enfants), façon Wild Space :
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
  gourmand: 'gourmands',
  menteur: 'menteurs',
  capricieux: 'capricieux',
  vandale: 'vandales',
};

/** L'équipe (ou le symbole donné par une Goule) contient-elle la famille dont l'enfant a peur ? */
export function phobiaMet(child: Child, team: Card[], symbols: Family[] = []): boolean {
  const f = child.phobia;
  return !f || symbols.includes(f) || team.some((c) => c.family === f);
}

/** D'où l'on pioche : le dessus de la pioche (caché), une carte de la rivière, le dessus du cimetière. */
export type DrawFrom = 'pioche' | 'riviere' | 'cimetiere';

export type Pending =
  /**
   * Piocher (ou la pioche du repos, ou un bonus d'enfant) : encore `left` carte(s) à prendre ;
   * puis, avec `need`, 1 carte visible (rivière ou dessus du cimetière) qui donne ce morceau.
   */
  | { type: 'piocher'; left: number; need?: Material; rest?: string }
  /** Regarde N, garde K : les cartes regardées attendent qu'on en garde `keep`. */
  | { type: 'regard'; cards: Card[]; keep: number }
  /** Envoyer : choisir l'équipe et l'enfant. Une Goule activée ajoute son bonus et ne part pas. */
  | { type: 'envoyer'; monsterId?: number }
  /** Créer : avec un Golem activé, ou grâce au bonus d'un enfant (`bonus` : on peut y renoncer). */
  | { type: 'creer'; monsterId?: number; bonus?: boolean }
  /** Bonus d'un enfant : un monstre grisé redevient utilisable. */
  | { type: 'reactive' }
  /** Repos : défausser jusqu'à la limite de main. */
  | { type: 'defausse'; count: number; log: string };

export interface BuildOption {
  card: Card;
  payment: Payment;
}

export interface Player {
  name: string;
  /**
   * Main unique : chaque carte est un monstre à créer, ou un morceau à sacrifier
   * (son matériau) pour payer la création d'un autre.
   */
  hand: Card[];
  /** Monstres créés : tes ouvriers. */
  tableau: Monster[];
  /** Enfants effrayés : tes points. */
  children: Child[];
  /** Monstres en retraite : l'équipe d'un enfant rendu pour payer un monstre. Ils comptent au score. */
  retired: Card[];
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
  /** Rivière de monstres ; la plus vieille carte est à gauche. */
  river: Card[] = [];
  /** Le dessus du cimetière (le dernier élément) est visible et se pioche. */
  graveyard: Card[] = [];
  /** Pioche des enfants (le dessus est le dernier élément). */
  kids: Child[];
  /** Rivière des enfants à effrayer. */
  kidRiver: Child[] = [];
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
    this.kids = shuffle(buildChildren(), this.rng);
    this.trophyPool = SETUP.trophiesPerPlayer * names.length;
    this.players = names.map((name, i) => ({
      name,
      hand: [],
      tableau: starters(i).map((card) => ({ card, exhausted: false })),
      children: [],
      retired: [],
      trophies: 0,
    }));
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
  set tableau(t: Monster[]) {
    this.me.tableau = t;
  }
  get trophies(): number {
    return this.me.trophies;
  }
  get cards(): Card[] {
    return this.tableau.map((m) => m.card);
  }

  // ---------------------------------------------------------------- score

  childScoreOf(i: number): number {
    return this.players[i].children.reduce((s, c) => s + c.points, 0);
  }
  /** Tous les monstres créés par un joueur : en jeu, et bloqués sous les enfants (sans ceux de départ). */
  monstersOf(i: number): Card[] {
    const p = this.players[i];
    return [...p.tableau.map((m) => m.card).filter((c) => !c.starter), ...p.children.flatMap((c) => c.team), ...p.retired];
  }
  /** Points des monstres (selon leur coût), y compris ceux bloqués sous les enfants. */
  monsterScoreOf(i: number): number {
    return this.monstersOf(i).reduce((s, c) => s + c.points, 0);
  }
  /** Bonus de collection des monstres (familles). */
  collectionOf(i: number): number {
    return collectionScore(this.monstersOf(i));
  }
  scoreOf(i: number): number {
    return this.childScoreOf(i) + this.collectionOf(i) + this.monsterScoreOf(i) + this.players[i].trophies;
  }
  /** Ce joueur déclenche la fin (façon Zenith) : N enfants d'une même sorte, ou un de chaque sorte. Sinon null. */
  collectionEnd(i: number): string | null {
    const kids = this.players[i].children;
    if (CHILD_KINDS.every((k) => kids.some((c) => c.kind === k))) return 'un enfant de chaque sorte';
    for (const k of CHILD_KINDS)
      if (kids.filter((c) => c.kind === k).length >= SETUP.sameKindToEnd) return `${SETUP.sameKindToEnd} enfants ${KIND_PLURAL[k]}`;
    return null;
  }
  get score(): number {
    return this.scoreOf(this.current);
  }

  get totalCards(): number {
    return (
      this.deck.length +
      this.river.length +
      this.graveyard.length +
      this.players.reduce(
        (n, p) => n + p.hand.length + p.tableau.filter((m) => !m.card.starter).length + p.children.reduce((k, c) => k + c.team.length, 0) + p.retired.length,
        0,
      ) +
      (this.pending?.type === 'regard' ? this.pending.cards.length : 0)
    );
  }

  // ---------------------------------------------------------------- règles

  monster(id: number): Monster | undefined {
    return this.tableau.find((m) => m.card.id === id);
  }

  /** Un monstre peut-il travailler (action ou mission) ? */
  isReady(m: Monster): boolean {
    return !m.exhausted;
  }

  get ready(): Monster[] {
    return this.tableau.filter((m) => this.isReady(m));
  }

  /** Le pouvoir du monstre activé (aucun pour une action sans monstre). */
  effects(monsterId?: number): Effect[] {
    const m = monsterId === undefined ? undefined : this.monster(monsterId);
    return m ? [m.card.effect] : [];
  }

  // ---------------------------------------------------------------- variante « ramp »

  /** Vacances B d'un Golem : morceaux ignorés pour la création qui suit. */
  vacIgnore = 0;

  /** Vacances A : les 🏆 que rapporteraient des vacances maintenant (avant la limite de la réserve). */
  vacanceTrophies(): number {
    let n = 0;
    for (const m of this.tableau) if (m.card.effect.kind === 'rest' && !m.card.starter) n += 1 + m.card.effect.trophies;
    return n;
  }

  /** Vacances : A (tous les Dormeurs donnent des 🏆) ou B (un monstre part, effet fort selon sa famille). */
  private vacances(monsterId?: number) {
    if (VARIANT.flow === 'A' || monsterId === undefined) {
      const won = VARIANT.flow === 'A' ? this.takeTrophies(this.vacanceTrophies()) : 0;
      this.pending = { type: 'piocher', left: 1, rest: `Vacances : 1 carte${won ? `, +${won} 🏆` : ''}` };
      return this.endDrawIfDone();
    }
    const m = this.monster(monsterId)!;
    this.tableau = this.tableau.filter((x) => x !== m);
    this.me.retired.push(m.card);
    const by = `Vacances (${m.card.name} part)`;
    const e = m.card.effect;
    switch (m.card.family) {
      case 'rond':
        this.pending = { type: 'piocher', left: 4, rest: `${by} : 4 cartes` };
        return this.endDrawIfDone();
      case 'carre':
        this.vacIgnore = 2;
        this.say(`${by} : crée un monstre en ignorant 2 morceaux.`);
        this.pending = { type: 'creer', bonus: true };
        return;
      case 'triangle': {
        const won = this.takeTrophies(m.card.fear);
        this.say(`${by} : +${won} 🏆.`);
        return this.endTurn();
      }
      case 'croix': {
        const won = this.takeTrophies(3 + (e.kind === 'rest' ? e.trophies : 0));
        this.say(`${by} : +${won} 🏆.`);
        return this.endTurn();
      }
    }
  }

  /** Somme d'un champ des passifs ∞ de ton tableau (hors monstres exclus, ex. ceux qui partent en mission). */
  passiveSum(key: 'draw' | 'fear' | 'rest', exclude: Set<number> = new Set()): number {
    if (!VARIANT.ramp) return 0;
    let n = 0;
    for (const m of this.tableau) if (m.card.effect.kind === 'passive' && !exclude.has(m.card.id)) n += m.card.effect[key] ?? 0;
    return n;
  }

  /** Les autres monstres prêts de cette famille, qui ajoutent leur petit bonus à l'action activée (hors passifs). */
  helpers(family: Family, monsterId?: number, exclude: Set<number> = new Set()): Monster[] {
    if (!VARIANT.ramp || monsterId === undefined) return [];
    return this.tableau.filter(
      (m) => !m.exhausted && m.card.family === family && m.card.id !== monsterId && m.card.effect.kind !== 'passive' && !exclude.has(m.card.id),
    );
  }

  /** Les règles de paiement : le Golem activé, plus (variante) les passifs et les autres Golems prêts. */
  payRules(monsterId?: number) {
    const rules = rulesFrom(this.effects(monsterId));
    for (let i = 0; i < this.vacIgnore; i++) rules.ignores.push('*');
    if (!VARIANT.ramp) return rules;
    for (const m of this.tableau) if (m.card.effect.kind === 'passive' && m.card.effect.ignore) rules.ignores.push(m.card.effect.ignore);
    // Chaque autre Golem prêt : le morceau qu'il donne (son dos) devient un joker pour cette création.
    for (const g of this.helpers('carre', monsterId)) for (const from of g.card.back) rules.substitutes.push({ from, to: '*' });
    return rules;
  }

  /** Symboles donnés à la mission par la Goule activée. */
  envoyerSymbols(monsterId?: number): Family[] {
    return this.effects(monsterId).flatMap((e) => (e.kind === 'envoyer' && e.symbol ? [e.symbol] : []));
  }

  /** Frayeur ajoutée à la mission par la Goule activée. */
  envoyerBonus(monsterId?: number): number {
    let n = 0;
    for (const e of this.effects(monsterId)) if (e.kind === 'envoyer') n += e.fear;
    return n;
  }

  /** Bonus du repos : cartes et 🏆 donnés par le Dormeur joué. */
  reposStats(monsterId?: number) {
    let draw = 0;
    let trophies = 0;
    let need: Material | undefined;
    for (const e of this.effects(monsterId)) {
      if (e.kind === 'rest') {
        draw += e.draw;
        trophies += e.trophies;
        need ??= e.plus;
      }
    }
    return { draw, trophies, need };
  }

  /** Monstres qui peuvent partir en mission : prêts, hors monstres de départ, hors Goule activée. */
  senders(monsterId?: number): Monster[] {
    return this.ready.filter((m) => !m.card.starter && m.card.id !== monsterId);
  }

  /**
   * Pourquoi on ne peut pas jouer cette action (ou null). Piocher et Créer demandent d'activer un monstre
   * de la bonne famille ; Envoyer et Se reposer se font sans monstre (ou avec une Goule, un Dormeur).
   */
  whyNot(action: ActionId, monsterId?: number): string | null {
    if (this.over) return 'La partie est finie.';
    if (this.pending) return 'Termine d’abord le choix en cours.';
    if (monsterId !== undefined) {
      const m = this.monster(monsterId);
      if (!m) return 'Monstre inconnu.';
      const vacance = action === 'repos' && VARIANT.flow === 'B';
      if (m.card.family !== ACTION_FAMILY[action] && !vacance) return 'Ce monstre ne fait pas cette action.';
      if (vacance && (m.card.starter || m.card.effect.kind === 'passive')) return 'Ce monstre ne part pas en vacances.';
      if (m.exhausted) return 'Ce monstre a déjà servi : il attend le repos.';
      if (m.card.effect.kind === 'passive') return 'Ce monstre est passif (∞) : il ne s’active pas.';
    } else if (action === 'piocher' || action === 'creer') return 'Active un monstre pour cette action.';
    if (action === 'piocher' && this.deck.length + this.graveyard.length + this.river.length === 0)
      return 'Plus aucune carte à piocher.';
    if (action === 'envoyer') {
      if (!this.kidRiver.length) return 'Plus aucun enfant à effrayer.';
      if (!this.senders(monsterId).length) return 'Aucun monstre prêt à envoyer.';
    }
    return null;
  }

  canPlay(action: ActionId, monsterId?: number): boolean {
    return this.whyNot(action, monsterId) === null;
  }

  /** L'action que fait un monstre. */
  actionOf(m: Monster): ActionId {
    return FAMILY_ACTION[m.card.family];
  }

  /** Les monstres constructibles : seulement depuis la main (la rivière, elle, se pioche). */
  buildOptions(monsterId?: number): BuildOption[] {
    const rules = this.payRules(monsterId);
    const out: BuildOption[] = [];
    for (const card of this.hand) {
      if ((card.kids ?? 0) > this.me.children.length) continue;
      // On paie avec les AUTRES cartes de la main ; par défaut on propose
      // de sacrifier les petits monstres et de garder les doubles morceaux.
      const payment = findPayment(
        card.cost,
        this.hand.filter((c) => c.id !== card.id),
        rules,
        (c) => 1 + c.cost.length / 10 + (c.back.length - 1) / 20,
      );
      if (payment) out.push({ card, payment });
    }
    return out;
  }

  /** Les enfants qu'on rendrait pour ce monstre : ceux qui rapportent le moins (le plus ancien d'abord). */
  kidsToSpend(card: Card): Child[] {
    const n = card.kids ?? 0;
    if (!n) return [];
    return [...this.me.children].sort((a, b) => a.points - b.points).slice(0, n);
  }

  /** Ces cartes de la main paient-elles exactement ce monstre (sans carte en trop) ? */
  payWith(card: Card, ids: number[], monsterId?: number): Payment | null {
    const chosen = this.hand.filter((c) => ids.includes(c.id) && c.id !== card.id);
    if (chosen.length !== new Set(ids).size) return null;
    const pay = findPayment(card.cost, chosen, this.payRules(monsterId));
    return pay && pay.used.length === chosen.length ? pay : null;
  }

  /** L'équipe : les monstres choisis (la Goule activée n'en fait pas partie). */
  team(ids: number[], monsterId?: number): Monster[] {
    const all = new Set(ids);
    if (monsterId !== undefined) all.delete(monsterId);
    return this.tableau.filter((m) => all.has(m.card.id));
  }

  /** Frayeur d'une équipe : Frayeur de ses monstres + bonus de la Goule activée. */
  teamFear(ids: number[], monsterId?: number): number {
    const team = this.team(ids, monsterId);
    const out = new Set(team.map((m) => m.card.id));
    return (
      team.reduce((s, m) => s + m.card.fear, 0) +
      this.envoyerBonus(monsterId) +
      this.passiveSum('fear', out) +
      this.helpers('triangle', monsterId, out).length
    );
  }

  /** Pourquoi cette équipe ne peut pas effrayer cet enfant (ou null). */
  whyNotSend(childId: number, ids: number[]): string | null {
    const p = this.pending;
    if (p?.type !== 'envoyer') return 'Choisis d’abord l’action Envoyer.';
    const child = this.kidRiver.find((k) => k.id === childId);
    if (!child) return 'Cet enfant n’est pas dans la rivière.';
    if (new Set(ids).size !== ids.length) return 'Monstre en double.';
    for (const id of ids) {
      const m = this.monster(id);
      if (!m) return 'Monstre inconnu.';
      if (id === p.monsterId) return `${m.card.name} donne son bonus, mais ne part pas.`;
      if (m.card.starter) return 'Les monstres de départ ne partent pas en mission.';
      if (!this.isReady(m)) return `${m.card.name} a déjà servi.`;
    }
    const team = this.team(ids, p.monsterId);
    if (!team.length) return 'Il faut au moins un monstre.';
    const fear = this.teamFear(ids, p.monsterId);
    if (fear < child.fear) return `Frayeur ${fear} / ${child.fear} : pas assez effrayant.`;
    if (!phobiaMet(child, team.map((m) => m.card), this.envoyerSymbols(p.monsterId))) return 'Il manque la famille dont il a peur.';
    return null;
  }

  // ---------------------------------------------------------------- actions

  /** Joue une action : en activant un monstre prêt (grisé ensuite), ou sans monstre pour Envoyer et Se reposer. */
  play(action: ActionId, monsterId?: number): void {
    const why = this.whyNot(action, monsterId);
    if (why) throw new Error(why);
    const by = monsterId === undefined ? '' : ` (${this.monster(monsterId)!.card.name})`;

    switch (action) {
      case 'piocher': {
        const e = this.monster(monsterId!)!.card.effect;
        const extra = this.helpers('rond', monsterId).length + this.passiveSum('draw');
        this.use(monsterId);
        if (e.kind === 'regard') return this.startRegard(e.look + extra, e.keep + extra, by, this.powerTrophies(monsterId));
        const n = (e.kind === 'piocher' ? e.cards : 2) + extra;
        const need = e.kind === 'piocher' ? e.plus : undefined;
        const won = this.powerTrophies(monsterId);
        this.say(`Pioche${by} : ${n} carte(s)${need ? ', puis 1 carte visible qui donne ce morceau' : ''}${won ? `, +${won} 🏆` : ''}.`);
        this.pending = { type: 'piocher', left: n, need };
        this.endDrawIfDone();
        return;
      }
      case 'envoyer':
        // Une Goule activée est grisée : son bonus s'ajoute à l'équipe, elle ne part pas.
        this.use(monsterId);
        this.pending = { type: 'envoyer', monsterId };
        return;
      case 'creer':
        this.pending = { type: 'creer', monsterId };
        return;
      case 'repos': {
        if (VARIANT.flow) return this.vacances(monsterId);
        // Un Dormeur « réactive » ne change rien ici : le repos remet déjà tous les monstres prêts.
        const { draw: base, trophies, need } = this.reposStats(monsterId);
        const draw = base + this.helpers('croix', monsterId).length + this.passiveSum('rest');
        for (const m of this.tableau) m.exhausted = false;
        const won = this.takeTrophies(trophies);
        const log = `Repos${by} : tes monstres sont prêts` + (won ? `, +${won} 🏆` : '');
        this.pending = { type: 'piocher', left: BASE.reposCards + draw, need, rest: log };
        this.endDrawIfDone();
        return;
      }
    }
  }

  /** Regarde N, garde K : les cartes du dessus de la pioche attendent le choix du joueur. */
  private startRegard(look: number, keep: number, by = '', won = 0) {
    const cards = this.drawMany(look);
    if (!cards.length) return this.endTurn();
    this.say(`Regarde${by} ${cards.length} carte(s), en garde ${Math.min(keep, cards.length)}${won ? `, +${won} 🏆` : ''}.`);
    this.pending = { type: 'regard', cards, keep: Math.min(keep, cards.length) };
  }

  /** Regarde N, garde K : garde ces cartes ; les autres vont au cimetière. */
  keep(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'regard') throw new Error('Rien à garder.');
    if (new Set(ids).size !== p.keep || ids.some((id) => !p.cards.some((c) => c.id === id)))
      throw new Error(`Garde exactement ${p.keep} carte(s).`);
    for (const c of p.cards) (ids.includes(c.id) ? this.hand : this.graveyard).push(c);
    this.say(`Garde ${p.cards.filter((c) => ids.includes(c.id)).map((c) => c.name).join(', ')}.`);
    this.endTurn();
  }

  /** Bonus d'un enfant : réactive un monstre grisé. */
  reactivate(monsterId: number): void {
    const p = this.pending;
    if (p?.type !== 'reactive') throw new Error('Rien à réactiver.');
    const m = this.monster(monsterId);
    if (!m?.exhausted) throw new Error('Choisis un monstre grisé.');
    m.exhausted = false;
    this.say(`${m.card.name} est de nouveau prêt.`);
    this.endTurn();
  }

  /** Cartes visibles (rivière, dessus du cimetière) qui donnent ce morceau. */
  visibleWith(need: Material): Card[] {
    const top = this.graveyard[this.graveyard.length - 1];
    return [...this.river, ...(top ? [top] : [])].filter((c) => c.back.includes(need));
  }

  /** Piocher : prend une carte (dessus de la pioche, carte de la rivière, ou dessus du cimetière). */
  draw(from: DrawFrom, cardId?: number): void {
    const p = this.pending;
    if (p?.type !== 'piocher') throw new Error('Rien à piocher.');
    // Après les N cartes : 1 carte visible qui donne le morceau demandé.
    const special = p.left === 0 && p.need;
    if (special) {
      if (from === 'pioche') throw new Error('Cette carte se prend dans la rivière ou sur le cimetière.');
      const top = this.graveyard[this.graveyard.length - 1];
      const target = from === 'cimetiere' ? top : this.river.find((c) => c.id === cardId);
      if (!target?.back.includes(p.need!)) throw new Error('Cette carte ne donne pas le morceau demandé.');
    }
    let card: Card | undefined;
    if (from === 'pioche') card = this.drawOne();
    else if (from === 'cimetiere') card = this.graveyard.pop();
    else {
      const at = this.river.findIndex((c) => c.id === cardId);
      if (at < 0) throw new Error('Cette carte n’est pas dans la rivière.');
      card = this.river.splice(at, 1)[0];
      this.refillRiver();
    }
    if (!card) throw new Error('Il n’y a rien à prendre ici.');
    this.hand.push(card);
    if (special) p.need = undefined;
    else p.left--;
    this.say(
      from === 'pioche'
        ? 'Pioche une carte.'
        : `Prend ${card.name} ${from === 'riviere' ? 'dans la rivière' : 'sur le cimetière'}.`,
    );
    this.endDrawIfDone();
  }

  /** Termine la pioche quand tout est pris (ou qu'il n'y a plus rien). */
  private endDrawIfDone() {
    const p = this.pending;
    if (p?.type !== 'piocher') return;
    const nothing = this.deck.length + this.graveyard.length + this.river.length === 0;
    if (p.left > 0 && !nothing) return;
    if (p.need && this.visibleWith(p.need).length) return;
    if (p.rest !== undefined) this.afterRest(p.rest);
    else this.endTurn();
  }

  /**
   * Envoyer : l'équipe part effrayer l'enfant et ne revient pas : ses monstres restent bloqués
   * sous l'enfant (ils comptent au score). Puis le bonus immédiat de l'enfant (⚡), s'il en a un.
   */
  send(childId: number, ids: number[]): void {
    const why = this.whyNotSend(childId, ids);
    if (why) throw new Error(why);
    const p = this.pending as { type: 'envoyer'; monsterId?: number };
    const team = this.team(ids, p.monsterId);
    const fear = this.teamFear(ids, p.monsterId);
    const child = this.kidRiver.splice(
      this.kidRiver.findIndex((k) => k.id === childId),
      1,
    )[0];
    // Variante : seul le plus effrayant reste sous l'enfant ; les autres reviennent, épuisés.
    const stays = VARIANT.ramp && !VARIANT.flow ? [...team].sort((a, b) => b.card.fear - a.card.fear || b.card.points - a.card.points).slice(0, 1) : team;
    child.team = stays.map((m) => m.card);
    this.tableau = this.tableau.filter((m) => !stays.includes(m));
    for (const m of team) if (!stays.includes(m)) m.exhausted = true;
    this.me.children.push(child);
    this.refillKids();
    const won = this.powerTrophies(p.monsterId);
    const lead = p.monsterId === undefined ? '' : ` (avec ${this.monster(p.monsterId)!.card.name})`;
    this.say(
      `${team.map((m) => m.card.name).join(' + ')}${lead} ${team.length > 1 ? 'effraient' : 'effraie'} ${child.name} (Frayeur ${fear}) : +${child.points}${won ? `, +${won} 🏆` : ''}. ` +
        `${team.length > 1 ? 'Ils restent bloqués' : 'Il reste bloqué'} sous l’enfant.`,
    );
    this.pending = null;
    this.startBonus(child.bonus);
  }

  /** Le bonus immédiat d'un enfant (⚡) : une 2e action dans le tour. */
  private startBonus(b?: ChildBonus) {
    switch (b?.kind) {
      case 'pioche':
        this.say(`⚡ Bonus : pioche ${b.cards}.`);
        this.pending = { type: 'piocher', left: b.cards };
        return this.endDrawIfDone();
      case 'regard':
        return this.startRegard(b.look, b.keep, ' (⚡ bonus)');
      case 'reactive':
        if (!this.tableau.some((m) => m.exhausted)) return this.endTurn();
        this.say('⚡ Bonus : réactive un monstre.');
        this.pending = { type: 'reactive' };
        return;
      case 'creer':
        this.say('⚡ Bonus : crée un monstre.');
        this.pending = { type: 'creer', bonus: true };
        return;
      default:
        return this.endTurn();
    }
  }

  /**
   * Créer : construit un monstre de la main, payé en sacrifiant
   * des cartes de la main (`pay` : celles choisies ; sinon le paiement le plus simple).
   */
  build(cardId: number, pay?: number[]): void {
    const p = this.pending;
    if (p?.type !== 'creer') throw new Error('Choisis d’abord l’action Créer.');
    const opt = this.buildOptions(p.monsterId).find((o) => o.card.id === cardId);
    if (!opt) throw new Error('Pas assez de morceaux en main pour ce monstre.');
    if (pay) {
      const custom = this.payWith(opt.card, pay, p.monsterId);
      if (!custom) throw new Error('Ces cartes ne paient pas exactement ce monstre.');
      opt.payment = custom;
    }
    const draws = this.effects(p.monsterId).flatMap((e) => (e.kind === 'buildDraw' ? [e.from] : []));
    const won = this.powerTrophies(p.monsterId);

    this.use(p.monsterId);
    this.hand.splice(
      this.hand.findIndex((c) => c.id === cardId),
      1,
    );
    for (const used of opt.payment.used) {
      this.hand.splice(
        this.hand.findIndex((c) => c.id === used.id),
        1,
      );
      this.graveyard.push(used);
    }
    // Coût en enfants : ils quittent la partie, leur équipe part en retraite (elle compte toujours).
    const spent = this.kidsToSpend(opt.card);
    for (const k of spent) {
      this.me.children.splice(this.me.children.indexOf(k), 1);
      this.me.retired.push(...k.team);
    }
    this.tableau.push({ card: opt.card, exhausted: false });
    this.say(
      `Créé : ${opt.card.name}, en sacrifiant ${opt.payment.used.map((c) => c.name).join(', ') || 'rien'}` +
        (opt.payment.swapped.length ? ` (${opt.payment.swapped.length} morceau(x) obtenu(s) en transformant 2 cartes)` : '') +
        (opt.payment.ignored.length ? `, ${opt.payment.ignored.length} matériau(x) ignoré(s)` : '') +
        (spent.length ? `, en rendant ${spent.map((k) => `${k.name} (${k.points} pt)`).join(', ')} : son équipe part en retraite` : '') +
        (won ? `, +${won} 🏆.` : '.'),
    );
    // Créer, puis pioche 1 (après paiement : le cimetière contient les cartes sacrifiées).
    for (const from of draws) {
      const c = from === 'cimetiere' ? this.graveyard.pop() : this.drawOne();
      if (!c) continue;
      this.hand.push(c);
      this.say(`Puis pioche ${c.name} ${from === 'cimetiere' ? 'du cimetière' : 'de la pioche'}.`);
    }
    this.endTurn();
  }

  /** Repos : défausse des cartes pour revenir à la limite de main. */
  discard(ids: number[]): void {
    const p = this.pending;
    if (p?.type !== 'defausse') throw new Error('Rien à défausser.');
    if (new Set(ids).size !== p.count || ids.some((id) => !this.hand.some((c) => c.id === id)))
      throw new Error(`Défausse exactement ${p.count} carte(s).`);
    for (let i = this.hand.length - 1; i >= 0; i--)
      if (ids.includes(this.hand[i].id)) this.graveyard.push(...this.hand.splice(i, 1));
    this.say(`${p.log}, défausse ${p.count} carte(s).`);
    this.endTurn();
  }

  /** Nombre de cartes en main. */
  get handSize(): number {
    return this.hand.length;
  }

  private afterRest(log: string) {
    const excess = this.handSize - BASE.handLimit;
    if (excess > 0) this.pending = { type: 'defausse', count: excess, log };
    else {
      this.say(log + '.');
      this.endTurn();
    }
  }

  /**
   * Annule Créer ou Envoyer tant que rien n'a été fait (le monstre activé est rendu).
   * Le bonus « Crée un monstre » d'un enfant, lui, se refuse : le tour se termine.
   */
  cancel(): void {
    const p = this.pending;
    if (p?.type === 'creer' && p.bonus) return this.endTurn();
    if (p?.type === 'creer' || p?.type === 'envoyer') {
      if (p.type === 'envoyer' && p.monsterId !== undefined) this.monster(p.monsterId)!.exhausted = false;
      this.pending = null;
    }
  }

  // ---------------------------------------------------------------- interne

  /** Activer un monstre le grise jusqu'au repos. */
  private use(monsterId?: number) {
    if (VARIANT.flow) return;
    if (monsterId !== undefined) this.monster(monsterId)!.exhausted = true;
  }

  /** Les 🏆 que le pouvoir du monstre activé donne (hors Dormeurs, comptés avec le repos). */
  private powerTrophies(monsterId?: number): number {
    let n = 0;
    for (const e of this.effects(monsterId)) if (e.kind !== 'rest') n += e.trophies ?? 0;
    return n ? this.takeTrophies(n) : 0;
  }

  private takeTrophies(n: number): number {
    const won = Math.min(n, this.trophyPool);
    this.trophyPool -= won;
    this.me.trophies += won;
    return won;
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

  private endTurn() {
    this.pending = null;
    this.vacIgnore = 0;
    this.advance();
  }

  private advance() {
    this.turn++;
    if (!this.endReason) {
      const i = this.current;
      const why = this.collectionEnd(i);
      if (why) this.endReason = `${this.players.length > 1 ? `${this.me.name} a` : 'tu as'} effrayé ${why}`;
      else if (this.kidRiver.length === 0) this.endReason = 'plus aucun enfant à effrayer';
      else if (this.trophyPool === 0) this.endReason = 'la réserve de 🏆 est vide';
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
