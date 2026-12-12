import { describe, expect, it } from 'vitest';
import { botTurn } from './bot.ts';
import { buildDeck } from './cards.ts';
import { Game, completeSets, monsterPoints } from './game.ts';
import { findPayment, rulesFrom } from './payment.ts';
import { FAMILY_ACTION, effectAction, type Card, type Material } from './types.ts';

const res = (id: number, ...back: Material[]): Card => ({
  id,
  name: `r${id}`,
  family: 'rond',
  cost: [],
  score: { kind: 'fixed', points: 0 },
  passive: null,
  active: { kind: 'rest', draw: 0, trophies: 0 },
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

  it('lien croisé : actif sur l’action de la famille, passif sur une autre', () => {
    for (const c of buildDeck()) {
      expect(effectAction(c.active), c.name).toBe(FAMILY_ACTION[c.family]);
      if (c.family === 'croix') expect(c.passive, c.name).toBeNull();
      else expect(effectAction(c.passive!), c.name).not.toBe(FAMILY_ACTION[c.family]);
    }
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

describe('score', () => {
  const deck = buildDeck();
  const byName = (n: string) => deck.find((c) => c.name === n)!;

  it('points fixes', () => {
    expect(monsterPoints(byName('Vautrin').score, [byName('Vautrin')])).toBe(5);
  });

  it('par matériau dans le coût de ses monstres', () => {
    // Ramasse-Os (CCM) : 1 pt par 🫀 ; Golem d'Argile (CC) ajoute deux 🫀.
    const cards = [byName('Ramasse-Os'), byName("Golem d'Argile")];
    expect(monsterPoints(byName('Ramasse-Os').score, cards)).toBe(4);
  });

  it('par famille et par ressources gardées', () => {
    const cards = [byName('Hyène de Crypte'), byName('Rat-Glouton'), byName('Goule Pâle')];
    expect(monsterPoints(byName('Hyène de Crypte').score, cards)).toBe(2);
    expect(monsterPoints(byName('Mille-Poches').score, cards, 5)).toBe(2);
  });

  it('série des 4 familles', () => {
    const one = (f: string) => deck.find((c) => c.family === f)!;
    expect(completeSets([one('rond'), one('triangle'), one('carre')])).toBe(0);
    expect(completeSets([one('rond'), one('triangle'), one('carre'), one('croix')])).toBe(1);
  });
});

describe('partie', () => {
  it('un monstre épuisé perd son passif', () => {
    const g = new Game(3);
    const rat = buildDeck().find((c) => c.name === 'Rat-Glouton')!; // passif : Fouiller +1 regardée
    g.tableau.push({ card: rat, exhausted: false });
    expect(g.fouillerStats().look).toBe(4);
    g.tableau[0].exhausted = true;
    expect(g.fouillerStats().look).toBe(3);
  });

  it('la partie s’arrête à l’objectif de monstres', () => {
    const g = new Game(5, 1);
    g.resources.push(...g.river.flatMap((c) => [c]));
    g.river.splice(0);
    g.hand.splice(0);
    const cheap = buildDeck().find((c) => c.name === "Golem d'Argile")!;
    g.hand.push(cheap);
    g.resources.push({ ...cheap, id: 900, back: ['corps'] }, { ...cheap, id: 901, back: ['corps'] });
    g.play('creer');
    g.build(cheap.id);
    expect(g.over).toBe(true);
  });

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
      expect(g.tableau.length).toBe(g.goal);
    }
  });
});
