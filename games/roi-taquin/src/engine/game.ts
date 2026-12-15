import { CARDS, card, type Family } from './cards.ts';
import { makeRng, shuffle } from './rng.ts';

/** Le Roi occupe une case de la grille à la place d'une carte. */
export const KING = -1;
/** Cartes cachées à partir desquelles un Roi qui bouge entraîne ceux des autres. */
export const PUSH_FROM = 2;

export interface Player {
  name: string;
  /** 9 cases, de gauche à droite puis de haut en bas : un numéro de carte, ou KING. */
  grid: number[];
  /** Carte face visible (le Roi est toujours visible). */
  up: boolean[];
}

/** Ce que le joueur actif doit faire maintenant. */
export type Pending =
  | { type: 'setup'; left: number } // retourner des cartes de départ
  | { type: 'place' } // prendre une carte de la rivière et la poser à côté du Roi
  | { type: 'flip' } // la carte remplacée était visible : retourner une carte cachée
  | { type: 'move' } // effet Botte
  | { type: 'swap' }; // effet Échange

export interface Score {
  couronne: number;
  ble: number;
  bouclier: number;
  taverne: number;
  total: number;
  /** Points de chaque case (le Blé compte ses lignes et colonnes, réparties sur ses cartes). */
  cells: number[];
}

export const row = (pos: number) => Math.floor(pos / 3);
export const col = (pos: number) => pos % 3;
export const isAdjacent = (a: number, b: number) => Math.abs(row(a) - row(b)) + Math.abs(col(a) - col(b)) === 1;
export const neighbors = (pos: number) => [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((p) => isAdjacent(p, pos));
export const posName = (pos: number) =>
  ['en haut à gauche', 'en haut', 'en haut à droite', 'à gauche', 'au centre', 'à droite', 'en bas à gauche', 'en bas', 'en bas à droite'][pos];

/** « de Steven », « d’Invité ». */
export const de = (name: string) => (/^[aeiouyhàâéèêëîïôûü]/i.test(name) ? `d’${name}` : `de ${name}`);

export const FAMILY_NAME: Record<Family, string> = { bouclier: 'Bouclier', taverne: 'Taverne', ble: 'Blé', couronne: 'Couronne' };

export class Game {
  players: Player[];
  river: number[];
  current: number;
  /** Le premier joueur (l'étoile sur l'aide de jeu). */
  first: number;
  /** Tour de table, à partir de 1 (0 pendant la mise en place). */
  round = 0;
  pending: Pending;
  over = false;
  /** Journal, du plus ancien au plus récent. */
  log: string[] = [];
  /** Cases modifiées depuis le début du tour en cours (pour les montrer à l'écran). */
  touched: { p: number; pos: number }[] = [];
  /** La carte posée ce tour-ci (son effet est en attente). */
  placed: number | null = null;
  private kingMoved = false;

  constructor(seed: number, names: string[]) {
    if (names.length < 1 || names.length > 4) throw new Error('De 1 à 4 joueurs.');
    const rng = makeRng(seed);
    const deck = shuffle(
      CARDS.map((c) => c.id),
      rng,
    );
    this.river = [];
    this.players = names.map((name) => {
      const grid = deck.splice(0, 9);
      // La carte du milieu part dans la rivière, le Roi prend sa place.
      this.river.push(grid[4]);
      grid[4] = KING;
      return { name, grid, up: grid.map((c) => c === KING) };
    });
    this.first = Math.floor(rng() * names.length);
    this.current = this.first;
    this.pending = { type: 'setup', left: 2 };
    this.log.push(`${this.players[this.first].name} a l’étoile et commence.`);
  }

  get me(): Player {
    return this.players[this.current];
  }

  kingPos(p = this.current): number {
    return this.players[p].grid.indexOf(KING);
  }

  hiddenOf(p = this.current): number[] {
    return this.players[p].up.flatMap((u, i) => (u ? [] : [i]));
  }

  // ------------------------------------------------------------------ coups possibles

  /** Cases où poser une carte de la rivière : à côté du Roi. */
  placeTargets(): number[] {
    return neighbors(this.kingPos());
  }

  flipTargets(): number[] {
    return this.hiddenOf();
  }

  moveTargets(): number[] {
    return neighbors(this.kingPos());
  }

  /** Paires de cartes du tableau (sans le Roi) que l'Échange peut permuter. */
  swapPairs(): [number, number][] {
    const k = this.kingPos();
    const pairs: [number, number][] = [];
    for (let a = 0; a < 9; a++)
      for (let b = a + 1; b < 9; b++) if (a !== k && b !== k) pairs.push([a, b]);
    return pairs;
  }

  // ------------------------------------------------------------------ actions

  /** Mise en place : retourne une carte de son plateau. */
  reveal(pos: number) {
    const p = this.pending;
    if (p.type !== 'setup') throw new Error('La mise en place est terminée.');
    const pl = this.me;
    if (pl.up[pos]) throw new Error('Cette carte est déjà visible.');
    pl.up[pos] = true;
    this.touched.push({ p: this.current, pos });
    p.left--;
    if (p.left > 0) return;
    this.log.push(`${pl.name} retourne deux cartes.`);
    this.current = (this.current + 1) % this.players.length;
    if (this.current === this.first) {
      this.round = 1;
      this.startTurn();
    } else this.pending = { type: 'setup', left: 2 };
  }

  /** Prend une carte de la rivière et remplace une carte adjacente au Roi. */
  place(id: number, pos: number) {
    if (this.pending.type !== 'place') throw new Error('Ce n’est pas le moment de prendre une carte.');
    if (!this.river.includes(id)) throw new Error('Cette carte n’est pas dans la rivière.');
    if (!this.placeTargets().includes(pos)) throw new Error('Il faut remplacer une carte à côté de ton Roi.');
    const pl = this.me;
    const old = pl.grid[pos];
    const wasUp = pl.up[pos];
    this.river.splice(this.river.indexOf(id), 1, old);
    pl.grid[pos] = id;
    pl.up[pos] = true;
    this.placed = id;
    this.touched = [];
    this.touched.push({ p: this.current, pos });
    this.log.push(
      `${pl.name} prend la carte ${FAMILY_NAME[card(id).family]} et la pose ${posName(pos)} ; ${FAMILY_NAME[card(old).family]} ${wasUp ? '' : '(face cachée) '}part dans la rivière.`,
    );
    if (wasUp && this.hiddenOf().length) this.pending = { type: 'flip' };
    else this.startEffect();
  }

  /** La carte remplacée était visible : on retourne une carte cachée. */
  flip(pos: number) {
    if (this.pending.type !== 'flip') throw new Error('Pas de carte à retourner.');
    const pl = this.me;
    if (pl.up[pos] || pl.grid[pos] === KING) throw new Error('Choisis une carte cachée.');
    pl.up[pos] = true;
    this.touched.push({ p: this.current, pos });
    this.log.push(`${pl.name} retourne ${FAMILY_NAME[card(pl.grid[pos]).family]} ${posName(pos)}.`);
    this.startEffect();
  }

  /** Botte : le Roi va sur une case adjacente, la carte qui s'y trouvait prend sa place. */
  move(pos: number) {
    if (this.pending.type !== 'move') throw new Error('Pas de Botte à jouer.');
    if (!this.moveTargets().includes(pos)) throw new Error('Le Roi se déplace d’une case, pas en diagonale.');
    const from = this.kingPos();
    swapCells(this.me, from, pos);
    this.kingMoved = true;
    this.touched.push({ p: this.current, pos }, { p: this.current, pos: from });
    this.log.push(`Botte : le Roi ${de(this.me.name)} va ${posName(pos)}.`);
    this.endTurn();
  }

  /** Échange : deux cartes du tableau, n'importe où, échangent leur place (une carte cachée le reste). */
  swap(a: number, b: number) {
    if (this.pending.type !== 'swap') throw new Error('Pas d’Échange à jouer.');
    const k = this.kingPos();
    if (a === k || b === k) throw new Error('L’Échange ne touche pas le Roi.');
    if (!this.swapPairs().some(([x, y]) => (x === a && y === b) || (x === b && y === a))) throw new Error('Choisis deux cartes différentes de ton tableau.');
    swapCells(this.me, a, b);
    this.touched.push({ p: this.current, pos: a }, { p: this.current, pos: b });
    this.log.push(`Échange : ${this.me.name} permute les cartes ${posName(a)} et ${posName(b)}.`);
    this.endTurn();
  }

  // ------------------------------------------------------------------ déroulement

  private startTurn() {
    this.pending = { type: 'place' };
    this.kingMoved = false;
    this.placed = null;
  }

  private startEffect() {
    this.pending = { type: card(this.placed!).effect === 'botte' ? 'move' : 'swap' };
  }

  private endTurn() {
    const k = this.kingPos();
    if (this.kingMoved && this.hiddenOf().length >= PUSH_FROM) {
      const moved: string[] = [];
      this.players.forEach((pl, i) => {
        if (i === this.current) return;
        const from = this.kingPos(i);
        if (from === k) return;
        swapCells(pl, from, k);
        this.touched.push({ p: i, pos: from }, { p: i, pos: k });
        moved.push(de(pl.name));
      });
      if (moved.length) this.log.push(`Le Roi Taquin ! Le Roi ${moved.join(', ')} va ${posName(k)}.`);
    }
    if (this.players.every((_, i) => this.hiddenOf(i).length === 0)) {
      this.over = true;
      this.placed = null;
      const best = Math.max(...this.players.map((_, i) => this.score(i).total));
      const winners = this.players.filter((_, i) => this.score(i).total === best).map((p) => p.name);
      this.log.push(`Fin de partie : ${winners.join(' et ')} ${winners.length > 1 ? 'gagnent' : 'gagne'} avec ${best} pt.`);
      return;
    }
    this.current = (this.current + 1) % this.players.length;
    if (this.current === this.first) this.round++;
    // `touched` garde la trace du tour précédent jusqu'au prochain coup.
    this.startTurn();
  }

  // ------------------------------------------------------------------ score

  /**
   * Score d'un plateau. Une carte cachée ne compte pas (ni pour elle, ni pour ses voisines) :
   * en fin de partie tout est visible, en cours de partie c'est ce que tout le monde voit.
   */
  score(p: number): Score {
    return scoreGrid(this.players[p].grid, this.players[p].up);
  }

  clone(): Game {
    const g = Object.create(Game.prototype) as Game;
    Object.assign(g, structuredClone({ ...this }));
    return g;
  }
}

function swapCells(pl: Player, a: number, b: number) {
  [pl.grid[a], pl.grid[b]] = [pl.grid[b], pl.grid[a]];
  [pl.up[a], pl.up[b]] = [pl.up[b], pl.up[a]];
}

/** Score d'une grille (cartes visibles seulement). */
export function scoreGrid(grid: number[], up: boolean[]): Score {
  const fam = (pos: number): Family | null => (grid[pos] === KING || !up[pos] ? null : card(grid[pos]).family);
  const king = grid.indexOf(KING);
  const s: Score = { couronne: 0, ble: 0, bouclier: 0, taverne: 0, total: 0, cells: Array(9).fill(0) };
  const add = (pos: number, f: Family, pts: number) => {
    s[f] += pts;
    s.cells[pos] += pts;
  };
  // Blé : chaque ligne et chaque colonne rapporte (nombre de Blés)² — 1, 4 ou 9.
  for (let i = 0; i < 3; i++) {
    for (const line of [
      [3 * i, 3 * i + 1, 3 * i + 2],
      [i, i + 3, i + 6],
    ]) {
      const wheat = line.filter((pos) => fam(pos) === 'ble');
      // Chaque Blé de la ligne en porte une part égale (n² réparti sur n cartes = n chacun).
      for (const pos of wheat) add(pos, 'ble', wheat.length);
    }
  }
  for (let pos = 0; pos < 9; pos++) {
    const f = fam(pos);
    if (!f || f === 'ble') continue;
    const c = card(grid[pos]);
    if (f === 'couronne') add(pos, f, isAdjacent(pos, king) ? 4 : 2);
    else if (f === 'bouclier') add(pos, f, c.brown === pos ? 5 : c.blue!.includes(pos) ? 3 : 0);
    else if (f === 'taverne') add(pos, f, 3 * neighbors(pos).filter((n) => fam(n) === c.client).length);
  }
  s.total = s.couronne + s.ble + s.bouclier + s.taverne;
  return s;
}
