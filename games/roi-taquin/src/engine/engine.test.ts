import { describe, expect, it } from 'vitest';
import { botCommand } from './bot.ts';
import { CARDS } from './cards.ts';
import { apply } from './commands.ts';
import { Game, KING, scoreGrid } from './game.ts';
import { makeRng } from './rng.ts';

const BOUCLIER0 = 0; // .B. / .R. / .B.
const TAVERNE_BOUCLIER = 9;
const BLE = [18, 19, 20, 21];
const COURONNE = [27, 28, 29];

/** Une grille d'ids (KING pour le Roi), toute visible sauf mention contraire. */
const up = (hidden: number[] = []) => Array.from({ length: 9 }, (_, i) => !hidden.includes(i));

/** Termine la mise en place en retournant les deux premières cartes cachées de chacun. */
function skipSetup(g: Game) {
  while (g.pending.type === 'setup') g.reveal(g.hiddenOf()[0]);
}

describe('les cartes', () => {
  it('36 cartes, 9 par famille', () => {
    expect(CARDS).toHaveLength(36);
    for (const f of ['bouclier', 'taverne', 'ble', 'couronne']) expect(CARDS.filter((c) => c.family === f)).toHaveLength(9);
  });
  it('chaque Bouclier a une case à 5 pt et deux à 3 pt', () => {
    for (const c of CARDS.filter((c) => c.family === 'bouclier')) {
      expect(c.brown).toBeGreaterThanOrEqual(0);
      expect(c.blue).toHaveLength(2);
    }
  });
});

describe('mise en place', () => {
  it('9 cartes par joueur, le Roi au centre, la carte du milieu dans la rivière', () => {
    const g = new Game(1, ['A', 'B', 'C']);
    expect(g.river).toHaveLength(3);
    for (const p of g.players) {
      expect(p.grid[4]).toBe(KING);
      expect(p.up.filter(Boolean)).toHaveLength(1); // seul le Roi
    }
    skipSetup(g);
    expect(g.current).toBe(g.first);
    expect(g.pending.type).toBe('place');
    for (let i = 0; i < 3; i++) expect(g.hiddenOf(i)).toHaveLength(6);
  });
});

describe('tour de jeu', () => {
  it('remplacer une carte cachée : elle part dans la rivière, pas de carte à retourner', () => {
    const g = new Game(2, ['A', 'B']);
    skipSetup(g);
    const me = g.me;
    const target = g.placeTargets().find((p) => !me.up[p])!;
    const old = me.grid[target];
    const taken = g.river[0];
    g.place(taken, target);
    expect(me.grid[target]).toBe(taken);
    expect(g.river).toContain(old);
    expect(g.river).not.toContain(taken);
    expect(['move', 'swap']).toContain(g.pending.type);
  });

  it('remplacer une carte visible : on retourne une carte cachée', () => {
    const g = new Game(3, ['A', 'B']);
    skipSetup(g);
    const me = g.me;
    const target = g.placeTargets()[0];
    me.up[target] = true;
    const hidden = g.hiddenOf().length;
    g.place(g.river[0], target);
    expect(g.pending.type).toBe('flip');
    g.flip(g.hiddenOf()[0]);
    expect(g.hiddenOf()).toHaveLength(hidden - 1);
  });

  it('on ne pose qu’à côté du Roi', () => {
    const g = new Game(4, ['A', 'B']);
    skipSetup(g);
    expect(() => g.place(g.river[0], 0)).toThrow();
  });

  it('Botte : le Roi bouge et entraîne celui des autres tant qu’il reste 2 cartes cachées', () => {
    const g = new Game(5, ['A', 'B']);
    skipSetup(g);
    const me = g.current;
    const other = 1 - me;
    const card3 = g.players[other].grid[3];
    g.pending = { type: 'move' };
    g.move(3);
    expect(g.kingPos(me)).toBe(3);
    expect(g.kingPos(other)).toBe(3);
    expect(g.players[other].grid[4]).toBe(card3);
  });

  it('Botte avec moins de 2 cartes cachées : les autres Rois ne bougent pas', () => {
    const g = new Game(5, ['A', 'B']);
    skipSetup(g);
    const me = g.current;
    g.players[me].up = g.players[me].up.map((_, i) => i !== 0);
    g.pending = { type: 'move' };
    g.move(3);
    expect(g.kingPos(1 - me)).toBe(4);
  });

  it('Échange : deux cartes n’importe où, jamais le Roi, une carte cachée reste cachée', () => {
    const g = new Game(6, ['A']);
    skipSetup(g);
    g.pending = { type: 'swap' };
    const pl = g.me;
    const [a, b] = [0, 1];
    pl.up[a] = false;
    pl.up[b] = true;
    const [ca, cb] = [pl.grid[a], pl.grid[b]];
    g.swap(a, b);
    expect(pl.grid[a]).toBe(cb);
    expect(pl.grid[b]).toBe(ca);
    expect(pl.up[b]).toBe(false);
    g.pending = { type: 'swap' };
    expect(() => g.swap(1, 4)).toThrow();
    expect(() => g.swap(0, 0)).toThrow();
    expect(() => g.swap(0, 9)).toThrow();
    expect(g.swapPairs()).toHaveLength(28);
    const [first, last] = [g.players[g.current].grid[0], g.players[g.current].grid[8]];
    const p = g.current;
    g.swap(0, 8); // deux coins opposés
    expect([g.players[p].grid[0], g.players[p].grid[8]]).toEqual([last, first]);
  });
});

describe('score', () => {
  it('Couronne : 2 pt, 4 pt à côté du Roi', () => {
    const grid = [COURONNE[0], COURONNE[1], 30, 31, KING, 32, 33, 34, 35];
    const s = scoreGrid(grid, up());
    // 4 couronnes adjacentes (1,3,5,7) et 4 dans les coins.
    expect(s.couronne).toBe(4 * 4 + 4 * 2);
  });

  it('Blé : chaque ligne et colonne rapporte 1, 4 ou 9', () => {
    // Trois Blés sur la ligne du haut, un quatrième sous le premier.
    const grid = [BLE[0], BLE[1], BLE[2], BLE[3], KING, 27, 28, 29, 30];
    const s = scoreGrid(grid, up());
    // ligne du haut : 9 ; ligne du milieu : 1 ; colonne de gauche : 4 ; colonnes 2 et 3 : 1 + 1.
    expect(s.ble).toBe(9 + 1 + 4 + 1 + 1);
  });

  it('Bouclier : 3 pt sur une case bleue, 5 pt sur la case marron, 0 ailleurs', () => {
    const at = (pos: number) => {
      const grid = [27, 28, 29, 30, 31, 32, 33, 34, 35];
      grid[pos === 8 ? 0 : 8] = KING;
      grid[pos] = BOUCLIER0;
      return scoreGrid(grid, up()).bouclier;
    };
    expect(at(1)).toBe(3);
    expect(at(7)).toBe(3);
    expect(at(4)).toBe(5);
    expect(at(0)).toBe(0);
  });

  it('Taverne : 3 pt par client adjacent ; une carte cachée ne compte pas', () => {
    // Taverne (clients Bouclier) au centre, Boucliers à gauche et à droite.
    const grid = [KING, 27, 28, 1, TAVERNE_BOUCLIER, 2, 29, 30, 31];
    expect(scoreGrid(grid, up()).taverne).toBe(6);
    expect(scoreGrid(grid, up([3])).taverne).toBe(3);
  });
});

describe('partie complète', () => {
  for (const n of [2, 3, 4]) {
    it(`${n} automates jouent jusqu’au bout en 6 tours chacun`, () => {
      const g = new Game(42 + n, Array.from({ length: n }, (_, i) => `Bot ${i}`));
      const rng = makeRng(7);
      let steps = 0;
      while (!g.over && steps++ < 1000) apply(g, botCommand(g, rng));
      expect(g.over).toBe(true);
      expect(g.round).toBe(6);
      for (let i = 0; i < n; i++) expect(g.hiddenOf(i)).toHaveLength(0);
      expect(g.river).toHaveLength(n);
    });
  }

  it('rejouer les mêmes commandes donne la même partie', () => {
    const a = new Game(99, ['A', 'B', 'C']);
    const rng = makeRng(3);
    const cmds = [];
    while (!a.over) {
      const c = botCommand(a, rng);
      cmds.push(c);
      apply(a, c);
    }
    const b = new Game(99, ['A', 'B', 'C']);
    for (const c of cmds) apply(b, c);
    expect(b.players).toEqual(a.players);
  });
});
