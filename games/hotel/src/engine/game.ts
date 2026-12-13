import { makeRng, shuffle } from './rng.ts';
import { EFFECT_NAME, PASSIONS, TRAIT_NAME, passionOf, type Trait, FAMILIES, FAMILY_NAME, MOOD_MIN, MOOD_TOP, CLIENTS, client, moodValue, type Family, type Mood } from './tiles.ts';

/**
 * Plan de l'hôtel : 4 colonnes × 5 rangées, de gauche à droite puis de haut en bas.
 * R : chambre, X : mur (pas de chambre), D : la porte d'entrée (décor).
 */
export const LAYOUT = ['R.RR', 'RRR.', '.RRR', 'RR.R', 'DRRR'].join('').replace(/\./g, 'X');
export const COLS = 4;
export const ROWS = 5;
export const ROOMS = [...LAYOUT].flatMap((c, i) => (c === 'R' ? [i] : []));
export const HAND_SIZE = 3;
export const NIGHTS = 3;

export const isRoom = (pos: number) => LAYOUT[pos] === 'R';
/** La porte d'entrée (case D du plan). */
export const DOOR = LAYOUT.indexOf('D');
/** Chambres voisines (haut, bas, gauche, droite). Les murs ne sont pas des chambres. */
export const neighbors = (pos: number) => {
  const r = Math.floor(pos / COLS);
  const c = pos % COLS;
  const out: number[] = [];
  if (r > 0) out.push(pos - COLS);
  if (r < ROWS - 1) out.push(pos + COLS);
  if (c > 0) out.push(pos - 1);
  if (c < COLS - 1) out.push(pos + 1);
  return out.filter(isRoom);
};

/** Un client installé dans une chambre. */
export interface Guest {
  client: number;
  /** Humeur actuelle : la face visible (recto content +, verso mécontent −) × le nombre de visages. */
  mood: Mood;
}

export interface Player {
  name: string;
  hand: number[];
  /** Mode Influence de famille : +1 dans une famille à chaque client de cette famille posé. */
  influence: Record<Family, number>;
}

/** Score d'un joueur en fin de partie (mode Influence de famille). */
export interface Score {
  total: number;
  /** Points de chaque famille (0 si le joueur n'y est pas majoritaire). */
  byFamily: Record<Family, number>;
}

/** Variantes de règle, pour les essais. Seule la pose à côté fait partie de la règle de base. */
export interface Variants {
  /** Retourner un client (relation ou Rotation) donne 1 influence dans sa famille à celui qui le retourne. */
  sabotage: boolean;
  /** Un client posé pendant sa nuit de sortie arrive mécontent (verso). */
  nuitMecontent: boolean;
  /** Quand le sac est vide, on continue à jouer les mains jusqu'au bout. */
  mainsJusquauBout: boolean;
  /** La relation porte sur la passion des clients (qui traverse les familles) au lieu de leur famille. */
  passions: boolean;
  /**
   * Classement (à la Dracula vs Van Helsing, sans atout) au lieu du cercle : un client posé retourne
   * ses voisins classés plus bas que lui. L'effet Relations échange deux places du classement.
   */
  classement: boolean;
  /** Comme à Rolit : on pose à côté d'un client déjà installé, ou à côté de la porte d'entrée. */
  poseAdjacente: boolean;
}
export const BASE_RULES: Variants = { sabotage: false, nuitMecontent: false, mainsJusquauBout: false, passions: false, classement: false, poseAdjacente: true };

/** Compteurs pour les simulations. */
export interface Stats {
  /** Clients retournés par une relation. */
  relationFlips: number;
  /** Poses qui ont retourné au moins un client. */
  flippingPlacements: number;
  placements: number;
  rotations: number;
  /** Retournements faits par le joueur actif : mécontent → content dans une famille où il est majoritaire. */
  rescues: number;
  /** … content → mécontent dans une famille où il n'est pas majoritaire. */
  attacks: number;
}

const zeroByFamily = () => Object.fromEntries(FAMILIES.map((f) => [f, 0])) as Record<Family, number>;

/** Ce que le joueur actif doit faire maintenant. */
export type Pending =
  | { type: 'place' } // poser une tuile de sa main dans une chambre libre (ou refuser un client si l'hôtel est plein)
  | { type: 'rotation'; from: number } // retourner un client voisin
  | { type: 'relations'; from: number; first: Trait | null }; // échanger deux familles du cercle

/** Ce qui vient de se passer, pour l'animation de l'écran. */
export interface Flash {
  placed: number | null;
  flipped: number[];
  left: number[];
}

export class Game {
  players: Player[];
  bag: number[];
  /** Une case par emplacement du plan (null : chambre libre, mur ou porte). */
  rooms: (Guest | null)[] = Array(LAYOUT.length).fill(null);
  /** Chambres bloquées par une Bombe : dernière manche pendant laquelle on ne peut pas s'y installer. */
  blocked: Record<number, number> = {};
  /**
   * Cercle des relations (haut → gauche → bas → droite → haut) : chaque famille retourne la suivante,
   * la dernière retourne la première. Tiré au hasard en début de partie ; l'effet Relations le modifie.
   */
  circle: Trait[];
  /** Case de chaque famille sur sa piste d'humeur, de MOOD_MIN à MOOD_TOP (0 au départ). */
  moods: Record<Family, number> = Object.fromEntries(FAMILIES.map((f) => [f, 0])) as Record<Family, number>;
  /** Clients partis (dans l'ordre), avec leur humeur au départ. */
  departed: Guest[] = [];
  discard: number[] = [];
  /** Nuit en cours, de 1 à 3, puis on recommence à 1. */
  night = 1;
  /** Manche, à partir de 1. */
  round = 1;
  first = 0;
  current = 0;
  /** Joueurs ayant joué pendant cette manche. */
  played = 0;
  pending: Pending = { type: 'place' };
  over = false;
  log: string[] = [];
  flash: Flash = { placed: null, flipped: [], left: [] };
  private rng: () => number;

  rules: Variants;
  stats: Stats = { relationFlips: 0, flippingPlacements: 0, placements: 0, rotations: 0, rescues: 0, attacks: 0 };

  constructor(seed: number, names: string[], rules: Partial<Variants> = {}) {
    if (names.length < 1 || names.length > 5) throw new Error('1 à 5 joueurs');
    this.rules = { ...BASE_RULES, ...rules };
    this.rng = makeRng(seed);
    this.circle = shuffle<Trait>(this.rules.passions ? PASSIONS : FAMILIES, this.rng);
    this.bag = shuffle(
      CLIENTS.map((t) => t.id),
      this.rng,
    );
    this.players = names.map((name) => ({ name, hand: this.bag.splice(0, HAND_SIZE), influence: zeroByFamily() }));
    this.first = Math.floor(this.rng() * names.length);
    this.current = this.first;
    this.log.push(`Nuit 1. ${this.players[this.first].name} commence.`);
  }

  get player() {
    return this.players[this.current];
  }

  /** La famille que f retourne. */
  beats(f: Trait): Trait {
    return this.circle[(this.circle.indexOf(f) + 1) % this.circle.length];
  }

  /** Famille, ou passion en variante : ce sur quoi porte la relation. */
  trait(id: number): Trait {
    return this.rules.passions ? passionOf(id) : client(id).family;
  }

  isBlocked(pos: number) {
    return (this.blocked[pos] ?? 0) >= this.round;
  }
  freeRooms() {
    return ROOMS.filter((p) => !this.rooms[p] && !this.isBlocked(p));
  }
  /** Chambres où l'on peut installer un client maintenant (variante pose adjacente : à côté d'un client ou de la porte). */
  placeable() {
    const free = this.freeRooms();
    if (!this.rules.poseAdjacente) return free;
    const near = free.filter((p) => neighbors(p).some((n) => this.rooms[n]) || neighbors(DOOR).includes(p));
    return near.length ? near : free; // rien à côté : on pose où l'on veut
  }
  occupied() {
    return ROOMS.filter((p) => this.rooms[p]);
  }
  hotelFull() {
    return this.freeRooms().length === 0;
  }

  /** Somme des humeurs des clients présents. */
  satisfaction() {
    return this.occupied().reduce((s, p) => s + this.rooms[p]!.mood, 0);
  }

  // -------------------------------------------------------------- influence de famille

  /** Joueurs majoritaires en influence dans une famille (tous les ex aequo ; personne si tout le monde est à 0). */
  leaders(f: Family): number[] {
    const top = Math.max(...this.players.map((p) => p.influence[f]));
    if (top === 0) return [];
    return this.players.flatMap((p, i) => (p.influence[f] === top ? [i] : []));
  }

  /**
   * Décompte (à la Red Outpost) : dans chaque famille, le ou les majoritaires en influence
   * gagnent la valeur de la case de la piste de la famille (ou la perdent si elle est négative).
   */
  scores(): Score[] {
    const out = this.players.map(() => ({ total: 0, byFamily: zeroByFamily() }));
    for (const f of FAMILIES) {
      const v = moodValue(this.moods[f]);
      for (const i of this.leaders(f)) {
        out[i].byFamily[f] = v;
        out[i].total += v;
      }
    }
    return out;
  }

  /** Gagnants (plusieurs en cas d'égalité). */
  winners(): number[] {
    const totals = this.scores().map((s) => s.total);
    const top = Math.max(...totals);
    return totals.flatMap((t, i) => (t === top ? [i] : []));
  }

  /** Copie indépendante, pour que les automates essaient des coups. */
  clone(): Game {
    const g = Object.create(Game.prototype) as Game;
    Object.assign(g, this);
    Object.assign(g, structuredClone({ ...this, rng: undefined }));
    (g as unknown as { rng: () => number }).rng = this.rng;
    return g;
  }

  // -------------------------------------------------------------- actions

  /** 1. Poser une tuile de sa main dans une chambre libre. */
  place(handIndex: number, pos: number) {
    this.expect('place');
    const hand = this.player.hand;
    if (handIndex < 0 || handIndex >= hand.length) throw new Error('Pas de tuile à cet endroit de la main');
    if (!this.placeable().includes(pos)) throw new Error(this.freeRooms().includes(pos) ? 'Il faut poser à côté d’un client ou de la porte' : 'Chambre occupée, bloquée ou inexistante');
    const id = hand.splice(handIndex, 1)[0];
    const t = client(id);
    this.player.influence[t.family]++;
    // Un client arrive content (recto)… sauf, en variante, s'il arrive la nuit même de sa sortie.
    const late = this.rules.nuitMecontent && t.night === this.night;
    this.rooms[pos] = { client: id, mood: (late ? -t.faces : t.faces) as Mood };
    this.stats.placements++;
    this.flash = { placed: pos, flipped: [], left: [] };
    this.draw();

    // 2. La famille posée retourne ses voisins de la famille qu'elle domine.
    const mine = this.trait(id);
    const prey = this.beats(mine);
    const loses = (other: Trait) => (this.rules.classement ? this.circle.indexOf(other) > this.circle.indexOf(mine) : other === prey);
    const flipped = neighbors(pos).filter((n) => this.rooms[n] && loses(this.trait(this.rooms[n]!.client)));
    for (const n of flipped) this.flip(n, true);
    this.stats.relationFlips += flipped.length;
    if (flipped.length) this.stats.flippingPlacements++;
    this.log.push(
      `${this.player.name} installe ${label(id)}` +
        (flipped.length ? ` et retourne ${flipped.length} client(s).` : '.'),
    );

    // 3. L'effet d'arrivée.
    if (t.effect === 'rotation' && this.targets('rotation', pos).length) this.pending = { type: 'rotation', from: pos };
    else if (t.effect === 'relations') this.pending = { type: 'relations', from: pos, first: null };
    else {
      if (t.effect === 'musique') this.music(pos);
      this.endTurn();
    }
  }

  /** L'hôtel est plein : le joueur refuse un client (la tuile est défaussée). */
  refuse(handIndex: number) {
    this.expect('place');
    if (!this.hotelFull()) throw new Error('Il reste une chambre libre');
    const id = this.player.hand.splice(handIndex, 1)[0];
    if (id === undefined) throw new Error('Pas de tuile à cet endroit de la main');
    this.discard.push(id);
    this.flash = { placed: null, flipped: [], left: [] };
    this.draw();
    this.log.push(`Hôtel complet : ${this.player.name} refuse ${label(id)}.`);
    this.endTurn();
  }

  /** Chambres cliquables pour l'action en cours. */
  targets(type = this.pending.type, from = 'from' in this.pending ? this.pending.from : -1): number[] {
    if (type === 'place') return this.placeable();
    if (type === 'rotation') return neighbors(from).filter((n) => this.rooms[n]);
    return [];
  }

  /** Rotation : retourner un client voisin, même si la relation ne le permet pas. */
  rotate(pos: number) {
    this.expect('rotation');
    if (!this.targets().includes(pos)) throw new Error('Pas un client voisin');
    this.flip(pos, true);
    this.stats.rotations++;
    const id = this.rooms[pos]!.client;
    this.log.push(`${EFFECT_NAME.rotation} : ${label(id)} est retourné${client(id).family === 'sorciere' ? 'e' : ''}.`);
    this.endTurn();
  }

  /** Relations : choisir une première famille, puis une seconde ; elles échangent leur place dans le cercle. */
  pickFamily(f: Trait) {
    const pend = this.expect('relations');
    if (pend.first === null) {
      pend.first = f;
      return;
    }
    if (pend.first === f) {
      pend.first = null; // reclic : on annule le premier choix
      return;
    }
    const i = this.circle.indexOf(pend.first);
    const j = this.circle.indexOf(f);
    [this.circle[i], this.circle[j]] = [this.circle[j], this.circle[i]];
    this.log.push(`${EFFECT_NAME.relations} : ${TRAIT_NAME[pend.first]} et ${TRAIT_NAME[f]} échangent leur place dans le cercle.`);
    this.endTurn();
  }

  /**
   * Musique, le seul effet immédiat sur les pistes : chaque client voisin fait avancer la piste
   * de sa famille comme s'il partait (une case par visage, vers la joie s'il est content), mais il reste.
   */
  private music(pos: number) {
    const moves: string[] = [];
    for (const n of neighbors(pos)) {
      const g = this.rooms[n];
      if (!g) continue;
      const f = client(g.client).family;
      this.moveMood(f, g.mood);
      moves.push(`${FAMILY_NAME[f]} ${signed(g.mood)}`);
    }
    this.log.push(`${EFFECT_NAME.musique} : ${moves.length ? moves.join(', ') : 'aucun voisin'}.`);
  }

  // -------------------------------------------------------------- déroulement

  private moveMood(f: Family, d: number) {
    this.moods[f] = Math.max(MOOD_MIN, Math.min(MOOD_TOP, this.moods[f] + d));
  }

  /** Retourne un client ; byPlayer : retourné par le joueur actif (variante sabotage). */
  private flip(pos: number, byPlayer = false) {
    const g = this.rooms[pos]!;
    if (byPlayer) {
      const fam = client(g.client).family;
      if (this.rules.sabotage) this.player.influence[fam]++;
      const leads = this.leaders(fam).includes(this.current);
      if (g.mood < 0 && leads) this.stats.rescues++;
      if (g.mood > 0 && !leads) this.stats.attacks++;
    }
    g.mood = -g.mood as Mood;
    this.flash.flipped.push(pos);
  }

  private draw() {
    const id = this.bag.shift();
    if (id !== undefined) this.player.hand.push(id);
  }

  private endTurn() {
    this.pending = { type: 'place' };
    this.played++;
    // Joueur suivant (en variante « mains jusqu'au bout », on saute ceux qui n'ont plus de client).
    while (this.played < this.players.length) {
      this.current = (this.current + 1) % this.players.length;
      if (this.player.hand.length) return;
      this.played++;
    }
    // Chaque joueur a joué : les clients dont c'est la nuit de sortie partent.
    this.departures();
    const handsLeft = this.players.some((p) => p.hand.length);
    if (this.bag.length === 0 && (!this.rules.mainsJusquauBout || !handsLeft)) {
      this.over = true;
      const scores = this.scores();
      const ranking = this.players
        .map((p, i) => ({ name: p.name, total: scores[i].total }))
        .sort((a, b) => b.total - a.total)
        .map((r) => `${r.name} ${signed(r.total)}`);
      this.log.push(`Le sac est vide : fin de la partie. ${ranking.join(', ')}.`);
      return;
    }
    this.night = (this.night % NIGHTS) + 1;
    this.round++;
    this.played = 0;
    this.first = (this.first + 1) % this.players.length;
    this.current = this.first;
    // Mains jusqu'au bout : celui qui n'a plus de client passe.
    while (!this.player.hand.length) {
      this.played++;
      this.current = (this.current + 1) % this.players.length;
    }
    this.log.push(`Nuit ${this.night}. ${this.player.name} commence.`);
  }

  /** Les clients de la nuit partent ; la chambre d'une Bombe est bloquée pendant la nuit suivante. */
  departures() {
    const leaving = this.occupied().filter((p) => client(this.rooms[p]!.client).night === this.night);
    let bombs = 0;
    for (const p of leaving) {
      const g = this.rooms[p]!;
      const t = client(g.client);
      this.departed.push(g);
      this.rooms[p] = null;
      this.moveMood(t.family, g.mood); // un client content fait avancer sa famille d'autant de cases que de visages
      if (t.effect === 'bombe') {
        this.blocked[p] = this.round + 1;
        bombs++;
      }
    }
    this.flash.left = leaving;
    this.log.push(
      (leaving.length ? `Fin de la nuit ${this.night} : ${leaving.length} client(s) quittent l’hôtel.` : `Fin de la nuit ${this.night} : personne ne part.`) +
        (bombs ? ` ${EFFECT_NAME.bombe} : ${bombs} chambre(s) bloquée(s) pour la nuit.` : ''),
    );
  }

  private expect<T extends Pending['type']>(type: T): Extract<Pending, { type: T }> {
    if (this.over) throw new Error('La partie est finie');
    if (this.pending.type !== type) throw new Error(`Action attendue : ${this.pending.type}`);
    return this.pending as Extract<Pending, { type: T }>;
  }
}

export const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

const SINGULAR: Record<Family, string> = { humain: 'Humain', loup: 'Loup-garou', sorciere: 'Sorcière', squelette: 'Squelette' };

/** « un Loup-garou », « une Sorcière ». */
export function label(id: number) {
  const t = client(id);
  return `${t.family === 'sorciere' ? 'une' : 'un'} ${SINGULAR[t.family]}`;
}
