import { describe, expect, it } from 'vitest';
import { botTurn } from './bot.ts';
import { apply, type Command } from './commands.ts';
import { buildDeck } from './cards.ts';
import { Game, monsterPoints, type Pile } from './game.ts';
import { QUARTIERS, conditionMet, progress } from './quartiers.ts';
import { findPayment, rulesFrom } from './payment.ts';
import { FAMILY_ACTION, effectAction, type ActionId, type Card, type Material } from './types.ts';

/** Repos complet : prend la 1re idée de la rivière, défausse les premières cartes au besoin. */
const rest = (g: Game, monster?: number) => {
  g.play('repos', monster);
  if (g.pending?.type === 'repos') g.idea(g.river[0].id);
  const p = g.pending;
  if (p?.type === 'defausse') g.discard([...g.resources, ...g.hand].slice(0, p.count).map((c) => c.id));
};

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
  it('a 80 cartes, 20 par famille, coûts de 1 à 4', () => {
    const deck = buildDeck();
    expect(deck).toHaveLength(80);
    for (const f of ['rond', 'triangle', 'carre', 'croix'])
      expect(deck.filter((c) => c.family === f)).toHaveLength(20);
    for (const c of deck) expect(c.cost.length).toBeGreaterThanOrEqual(c.family === 'croix' ? 3 : 1);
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
    // 1 pt par ✋ : Berceuse (TMM) + Chiffonnier (MM) = quatre ✋.
    const cards = [byName('Berceuse'), byName('Chiffonnier')];
    expect(monsterPoints({ kind: 'perMaterial', material: 'main', points: 1 }, cards)).toBe(4);
  });

  it('par famille', () => {
    const cards = [byName('Hyène de Crypte'), byName('Rat-Glouton'), byName('Goule Pâle')];
    expect(monsterPoints(byName('Hyène de Crypte').score, cards)).toBe(2);
  });
});

describe('quartiers', () => {
  const deck = buildDeck();
  const fam = (f: string, n: number) => deck.filter((c) => c.family === f).slice(0, n);

  it('progression des conditions', () => {
    const cards = [...fam('rond', 3), ...fam('triangle', 1)];
    expect(progress({ kind: 'family', family: 'rond', count: 3 }, cards)).toEqual([3, 3]);
    expect(progress({ kind: 'set', count: 1 }, cards)).toEqual([0, 1]);
    expect(conditionMet({ kind: 'monsters', count: 4 }, cards)).toBe(true);
  });

  it('capturer un quartier retire le monstre du travail mais il compte toujours', () => {
    const g = new Game(7);
    g.quartiers = [{ quartier: QUARTIERS.find((q) => q.id === 'egouts')! }];
    for (const c of fam('rond', 3)) g.tableau.push({ card: c, exhausted: false });
    const before = g.monsterScore;
    const id = g.tableau[0].card.id;
    g.capture(0, id);
    expect(g.monster(id)!.quartier).toBe('egouts');
    expect(g.canPlay('ramasser', id)).toBe(false);
    expect(g.monsterScore).toBe(before);
    expect(g.quartierScore).toBe(6);
    expect(g.over).toBe(true); // le seul quartier est capturé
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

  it('un monstre fait l’action de sa famille sans dépenser la carte action', () => {
    const g = new Game(11);
    const rat = buildDeck().find((c) => c.name === 'Fouine Cousue')!; // actif : Ramasser +2 pioche, +1 gardée
    g.tableau.push({ card: rat, exhausted: false });
    g.play('ramasser', rat.id);
    const p = g.pending!;
    expect(p.type === 'ramasser' && p.keep).toBe(3);
    g.keep(p.type === 'ramasser' ? p.drawn.slice(0, 3).map((c) => c.id) : []);
    expect(g.available.ramasser).toBe(true);
    expect(g.monster(rat.id)!.exhausted).toBe(true);
  });

  it('repos : pas de ressource, une idée de la rivière, puis limite de 6', () => {
    const g = new Game(12);
    const res = g.resources.length;
    const pick = g.river[4];
    g.play('repos');
    expect(g.pending?.type).toBe('repos');
    g.idea(pick.id);
    expect(g.resources).toHaveLength(res);
    expect(g.hand.map((c) => c.id)).toContain(pick.id);
    expect(g.river).toHaveLength(6);
    expect(g.pending).toBeNull(); // 3 ressources + 3 idées : pile 6
  });

  it('limite de main au repos : on défausse le surplus au choix', () => {
    const g = new Game(13);
    g.resources.push(...g.piles[0].splice(-3)); // 6 ressources + 2 idées
    g.play('repos');
    g.idea(g.river[0].id);
    const p = g.pending!;
    expect(p.type === 'defausse' && p.count).toBe(3);
    expect(() => g.discard([g.hand[0].id])).toThrow();
    g.discard([g.hand[0].id, g.resources[0].id, g.resources[1].id]);
    expect(g.handSize).toBe(6);
    expect(g.pending).toBeNull();
    expect(g.totalCards).toBe(80);
  });

  it('points fixes ; les Dormeurs coûtent 3 ou 4 et n’ont pas de passif', () => {
    for (const c of buildDeck()) {
      expect(c.score.kind, c.name).toBe('fixed');
      if (c.family === 'croix') {
        expect(c.cost.length, c.name).toBeGreaterThanOrEqual(3);
        expect(c.passive, c.name).toBeNull();
      }
    }
  });

  it('❔ se paie avec n’importe quel matériau', () => {
    const asticot = buildDeck().find((c) => c.name === 'Asticot')!;
    expect(asticot.cost).toEqual(['any']);
    expect(findPayment(asticot.cost, [res(900, 'pied')], rulesFrom([]))?.used).toHaveLength(1);
    expect(findPayment(['tete', 'any'], [res(901, 'tete')], rulesFrom([]))).toBeNull();
    expect(findPayment(['tete', 'any'], [res(902, 'tete'), res(903, 'main')], rulesFrom([]))?.used).toHaveLength(2);
  });

  it('déclencheur de trophées : créer un monstre d’une famille', () => {
    const g = new Game(14);
    const deck = buildDeck();
    const spectre = deck.find((c) => c.name === 'Spectre Curieux')!; // passif : créer un ●, +2 🏆
    const big = deck.find((c) => c.name === 'Vautrin')!; // CCTP
    g.tableau.push({ card: spectre, exhausted: false });
    g.hand.push(big);
    g.resources.push(...(['corps', 'corps', 'tete', 'pied'] as const).map((m, i) => ({ ...big, id: 800 + i, back: [m] })));
    g.play('creer');
    g.build(big.id);
    expect(g.players[0].trophies).toBe(2);
  });

  it('multijoueur : chacun son tour, fin au bout du tour de table', () => {
    const g = new Game(15, ['Ana', 'Bob']);
    expect(g.players).toHaveLength(2);
    expect(g.quartiers).toHaveLength(3);
    expect(g.trophyPool).toBe(24);
    expect(g.totalCards).toBe(80);
    rest(g);
    expect(g.current).toBe(1);
    g.trophyPool = 0; // la fin se déclenche pendant le tour de Bob…
    rest(g);
    expect(g.over).toBe(true); // …et la partie s'arrête à la fin du tour de table
    expect(g.current).toBe(0);
  });

  it('multijoueur : la fin déclenchée par le 1er joueur laisse jouer les autres', () => {
    const g = new Game(16, ['Ana', 'Bob', 'Cid']);
    g.trophyPool = 0;
    rest(g);
    expect(g.over).toBe(false);
    rest(g);
    rest(g);
    expect(g.over).toBe(true);
  });

  it('pair-à-pair : rejouer les mêmes commandes donne la même partie', () => {
    const names = ['Ana', 'Bob', 'Cid'];
    const a = new Game(77, names);
    // On enregistre les décisions du bot sous forme de commandes.
    const log: Command[] = [];
    const rec = a as unknown as Record<string, (...args: never[]) => void>;
    const spy = (m: string, toCmd: (...args: never[]) => Command) => {
      const orig = rec[m].bind(a);
      rec[m] = (...args: never[]) => {
        log.push(toCmd(...args));
        orig(...args);
      };
    };
    spy('play', (action: ActionId, monster?: number, pile?: Pile) => ({ t: 'play', action, monster, pile }));
    spy('keep', (ids: number[]) => ({ t: 'keep', ids }));
    spy('take', (ids: number[]) => ({ t: 'take', ids }));
    spy('idea', (id: number) => ({ t: 'idea', id }));
    spy('follow', (id: number | null) => ({ t: 'follow', id }));
    spy('discard', (ids: number[]) => ({ t: 'discard', ids }));
    spy('build', (id: number) => ({ t: 'build', id }));
    spy('capture', (quartier: number, monster: number) => ({ t: 'capture', quartier, monster }));
    for (let i = 0; i < 300 && !a.over; i++) botTurn(a);
    const b = new Game(77, names);
    for (const cmd of log) apply(b, cmd);
    expect(JSON.stringify({ p: b.players, d: b.piles, r: b.rivers, q: b.quartiers })).toBe(
      JSON.stringify({ p: a.players, d: a.piles, r: a.rivers, q: a.quartiers }),
    );
    expect(a.over).toBe(true);
  });

  it('suivre : une action de base profite aux autres, pas une action de monstre', () => {
    const g = new Game(47, ['Ana', 'Bob', 'Cid']);
    const res = g.players.map((p) => p.resources.length);
    g.play('ramasser');
    const p = g.pending!;
    g.keep(p.type === 'ramasser' ? p.drawn.slice(0, p.keep).map((c) => c.id) : []);
    expect(g.players[1].resources).toHaveLength(res[1] + 1);
    expect(g.players[2].resources).toHaveLength(res[2] + 1);
    expect(g.totalCards).toBe(80);
    // Bob ramasse avec un monstre : Ana et Cid ne gagnent rien.
    const fouine = buildDeck().find((c) => c.name === 'Fouine Cousue')!;
    g.players[1].tableau.push({ card: fouine, exhausted: false });
    const before = [g.players[0].resources.length, g.players[2].resources.length];
    g.play('ramasser', fouine.id);
    const q = g.pending!;
    g.keep(q.type === 'ramasser' ? q.drawn.slice(0, q.keep).map((c) => c.id) : []);
    expect([g.players[0].resources.length, g.players[2].resources.length]).toEqual(before);
  });

  it('suivre : Créer laisse les autres créer un petit monstre de leur main', () => {
    const g = new Game(48, ['Ana', 'Bob']);
    const asticot = buildDeck().find((c) => c.name === 'Asticot')!; // ❔
    g.players[1].hand.push(asticot);
    g.players[0].hand.push(asticot.id === 999 ? asticot : { ...asticot, id: 999 });
    g.players[0].resources.push({ ...asticot, id: 998, back: ['corps'] });
    g.play('creer');
    g.build(999);
    expect(g.pending?.type).toBe('suivre');
    expect(g.current).toBe(1);
    g.follow(asticot.id);
    expect(g.players[1].tableau.map((m) => m.card.id)).toContain(asticot.id);
    expect(g.current).toBe(1); // c'est maintenant le tour de Bob
    expect(g.pending).toBeNull();
  });

  it('un joueur à 12 monstres termine la partie', () => {
    const g = new Game(46);
    for (const c of buildDeck().filter((c) => c.family === 'rond').slice(0, 11)) g.tableau.push({ card: c, exhausted: false });
    g.play('ramasser');
    const p = g.pending!;
    g.keep(p.type === 'ramasser' ? p.drawn.slice(0, p.keep).map((c) => c.id) : []);
    expect(g.over).toBe(false);
    g.tableau.push({ card: buildDeck().find((c) => c.name === 'Gisant')!, exhausted: false });
    rest(g);
    expect(g.over).toBe(true);
    expect(g.endReason).toBe('tu as 12 monstres');
  });

  it('la réserve de trophées vide termine la partie', () => {
    const g = new Game(13);
    const momie = buildDeck().find((c) => c.name === 'Momie Lasse')!; // Repos : +1 🏆
    g.tableau.push({ card: momie, exhausted: false });
    g.trophyPool = 1;
    rest(g, momie.id);
    expect(g.trophies).toBe(1);
    expect(g.over).toBe(true);
  });

  it('mise en place', () => {
    const g = new Game(42);
    expect(g.rivers[0]).toHaveLength(3);
    expect(g.rivers[1]).toHaveLength(3);
    expect(g.resources).toHaveLength(3);
    expect(g.hand).toHaveLength(2);
    expect(g.graveyard).toHaveLength(0);
    expect(Math.abs(g.piles[0].length - g.piles[1].length)).toBeLessThanOrEqual(1);
    expect(g.totalCards).toBe(80);
  });

  it('Ramasser pioche dans la pioche choisie', () => {
    const g = new Game(43);
    const top = g.piles[1][g.piles[1].length - 1];
    const left = g.piles[0].length;
    g.play('ramasser', undefined, 1);
    const p = g.pending!;
    expect(p.type === 'ramasser' && p.drawn[0].id).toBe(top.id);
    expect(g.piles[0]).toHaveLength(left);
  });

  it('Fouiller marche dès le premier tour : le cimetière est complété par la pioche', () => {
    const g = new Game(44);
    expect(g.graveyard).toHaveLength(0);
    expect(g.canPlay('fouiller')).toBe(true);
    g.play('fouiller');
    const p = g.pending!;
    expect(p.type === 'fouiller' && p.looked).toHaveLength(3);
    g.take(p.type === 'fouiller' ? [p.looked[0].id] : []);
    expect(g.hand).toHaveLength(3);
    expect(g.graveyard).toHaveLength(2);
    expect(g.totalCards).toBe(80);
  });

  it('chaque moitié de rivière se remplit avec sa pioche', () => {
    const g = new Game(45);
    const rightIds = new Set(g.piles[1].map((c) => c.id));
    const kept = g.rivers[0].map((c) => c.id);
    g.play('repos');
    g.idea(g.rivers[1][0].id); // l'idée est prise à droite : la case se remplit avec la pioche droite
    expect(rightIds.has(g.rivers[1][2].id)).toBe(true);
    expect(g.rivers[0].map((c) => c.id)).toEqual(kept); // le repos ne vide pas la rivière
    expect(g.graveyard).toHaveLength(0);
  });

  it('une carte action ne sert qu’une fois avant le repos', () => {
    const g = new Game(1);
    g.play('ramasser');
    const p = g.pending!;
    g.keep(p.type === 'ramasser' ? p.drawn.slice(0, 2).map((c) => c.id) : []);
    expect(g.canPlay('ramasser')).toBe(false);
    rest(g);
    expect(g.canPlay('ramasser')).toBe(true);
  });

  it('le bot termine des parties sans perdre de carte', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const g = new Game(seed);
      let guard = 0;
      while (!g.over && guard++ < 500) {
        botTurn(g);
        expect(g.totalCards).toBe(80);
      }
      expect(g.over).toBe(true);
      expect(g.endReason).not.toBe('');
    }
  });
});
