import { describe, expect, it } from 'vitest';
import { botTurn } from './bot.ts';
import { buildDeck } from './cards.ts';
import { Game } from './game.ts';
import { findPayment, rulesFrom } from './payment.ts';
import type { Card, Material } from './types.ts';

const res = (id: number, ...back: Material[]): Card => ({
  id,
  name: `r${id}`,
  family: 'rond',
  cost: [],
  points: 0,
  passive: { kind: 'rest', draw: 0 },
  active: { kind: 'rest', draw: 0 },
  back,
});

describe('deck', () => {
  it('a 48 cartes, 12 par famille, coûts de 2 à 4', () => {
    const deck = buildDeck();
    expect(deck).toHaveLength(48);
    for (const f of ['rond', 'triangle', 'carre', 'croix'])
      expect(deck.filter((c) => c.family === f)).toHaveLength(12);
    for (const c of deck) expect(c.cost.length).toBeGreaterThanOrEqual(2);
    for (const c of deck) expect(c.cost.length).toBeLessThanOrEqual(4);
  });
});

describe('paiement', () => {
  it('paie avec les matériaux exacts', () => {
    const p = findPayment(['corps', 'tete'], [res(1, 'corps'), res(2, 'tete'), res(3, 'pied')], rulesFrom([]));
    expect(p?.used.map((c) => c.id).sort()).toEqual([1, 2]);
  });

  it('échoue sans le bon matériau', () => {
    expect(findPayment(['main'], [res(1, 'corps')], rulesFrom([]))).toBeNull();
  });

  it('un dos double paie l’un ou l’autre, mais on garde les doubles si possible', () => {
    const p = findPayment(['tete'], [res(1, 'corps', 'tete'), res(2, 'tete')], rulesFrom([]));
    expect(p?.used.map((c) => c.id)).toEqual([2]);
  });

  it('substitution', () => {
    const rules = rulesFrom([{ kind: 'substitute', from: 'pied', to: 'main' }]);
    expect(findPayment(['main'], [res(1, 'pied')], rules)?.used).toHaveLength(1);
  });

  it('substitution joker', () => {
    const rules = rulesFrom([{ kind: 'substitute', from: 'main', to: '*' }]);
    expect(findPayment(['corps', 'tete'], [res(1, 'main'), res(2, 'main')], rules)?.used).toHaveLength(2);
  });

  it('ignorer un matériau', () => {
    const rules = rulesFrom([{ kind: 'ignore', material: '*' }]);
    const p = findPayment(['corps', 'tete'], [res(1, 'corps')], rules);
    expect(p?.ignored).toEqual(['tete']);
    expect(p?.used).toHaveLength(1);
  });
});

describe('partie', () => {
  it('mise en place', () => {
    const g = new Game(42);
    expect(g.river).toHaveLength(4);
    expect(g.resources).toHaveLength(3);
    expect(g.hand).toHaveLength(2);
    expect(g.graveyard).toHaveLength(3);
    expect(g.totalCards).toBe(48);
  });

  it('une carte action ne sert qu’une fois avant le repos', () => {
    const g = new Game(1);
    g.play('ramasser');
    const p = g.pending!;
    g.keep(p.type === 'ramasser' ? p.drawn.slice(0, 2).map((c) => c.id) : []);
    expect(g.canPlay('ramasser')).toBe(false);
    g.play('repos');
    expect(g.canPlay('ramasser')).toBe(true);
  });

  it('le bot termine des parties sans perdre de carte', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const g = new Game(seed);
      let guard = 0;
      while (!g.over && guard++ < 500) {
        botTurn(g);
        expect(g.totalCards).toBe(48);
      }
      expect(g.over).toBe(true);
    }
  });
});
