import { describe, expect, it } from 'vitest';
import { botTurn } from './bot.ts';
import { apply, type Command } from './commands.ts';
import { buildDeck } from './cards.ts';
import { Game, gridScore } from './game.ts';
import { findPayment, rulesFrom } from './payment.ts';
import { FAMILY_ACTION, effectAction, type ActionId, type Card, type Material } from './types.ts';

/** Repos complet : prend la 1re idée de la rivière, défausse les premières cartes au besoin. */
const rest = (g: Game, monster?: number) => {
  g.play('repos', monster);
  if (g.pending?.type === 'repos') g.idea(g.river[0].id);
  const p = g.pending;
  if (p?.type === 'defausse') g.discard(g.hand.slice(0, p.count).map((c) => c.id));
};

const res = (id: number, ...back: Material[]): Card => ({
  id,
  name: `r${id}`,
  family: 'rond',
  cost: [],
  points: 1,
  condition: { kind: 'family', family: 'rond' },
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

describe('score en grille', () => {
  const deck = buildDeck();
  const byName = (n: string) => deck.find((c) => c.name === n)!;
  const at = (slot: number, name: string) => ({ card: byName(name), slot, exhausted: false });

  it('petits monstres : 1 pt, condition matériau ; gros : 2 pts, condition famille', () => {
    for (const c of deck) {
      expect(c.points, c.name).toBe(c.cost.length <= 2 ? 1 : 2);
      expect(c.condition.kind, c.name).toBe(c.cost.length <= 2 ? 'material' : 'family');
    }
  });

  it('le voisin de droite marque ses points × la condition de son voisin de gauche', () => {
    const left = deck.find((c) => c.condition.kind === 'family' && c.condition.family === 'rond')!;
    const right = deck.find((c) => c.family === 'rond' && c.points === 2 && c.id !== left.id)!;
    const third = deck.find((c) => c.family === 'triangle')!;
    const g = [
      { card: left, slot: 0, exhausted: false },
      { card: right, slot: 1, exhausted: false },
      { card: third, slot: 5, exhausted: false },
    ];
    const ronds = [left, right, third].filter((c) => c.family === 'rond').length;
    // Paire 0-1 : right marque 2 × ronds. Case 5 (bord droit de la 2e ligne) n'a pas de voisin de gauche.
    expect(gridScore(g)).toBe(2 * ronds);
  });

  it('seules les colonnes du milieu et de droite marquent ; pas de lien entre lignes', () => {
    expect(gridScore([at(2, 'Vautrin'), at(3, 'Roi des Rats')])).toBe(0);
    expect(gridScore([at(4, 'Vautrin')])).toBe(0);
  });
});

describe('partie', () => {
  it('un monstre épuisé perd son passif', () => {
    const g = new Game(3);
    const rat = buildDeck().find((c) => c.name === 'Rat-Glouton')!; // passif : Fouiller +1 regardée
    g.tableau.push({ card: rat, slot: g.tableau.length, exhausted: false });
    expect(g.fouillerStats().look).toBe(4);
    g.tableau[0].exhausted = true;
    expect(g.fouillerStats().look).toBe(3);
  });

  it('activer un monstre : action plus forte, monstre épuisé jusqu’au repos', () => {
    const g = new Game(11);
    const rat = buildDeck().find((c) => c.name === 'Fouine Cousue')!; // actif : Ramasser +2 pioche, +1 gardée
    g.tableau.push({ card: rat, slot: g.tableau.length, exhausted: false });
    g.play('ramasser', rat.id);
    const p = g.pending!;
    expect(p.type === 'ramasser' && p.keep).toBe(3);
    g.keep(p.type === 'ramasser' ? p.drawn.slice(0, 3).map((c) => c.id) : []);
    expect(g.monster(rat.id)!.exhausted).toBe(true);
    expect(g.canPlay('ramasser', rat.id)).toBe(false);
    rest(g);
    expect(g.canPlay('ramasser', rat.id)).toBe(true);
  });

  it('repos : un monstre de la rivière en main, puis limite de 6', () => {
    const g = new Game(12);
    const pick = g.river[3];
    g.play('repos');
    expect(g.pending?.type).toBe('repos');
    g.idea(pick.id);
    expect(g.hand.map((c) => c.id)).toContain(pick.id);
    expect(g.hand).toHaveLength(6);
    expect(g.river).toHaveLength(4);
    expect(g.pending).toBeNull(); // 5 + 1 : pile 6
  });

  it('limite de main au repos : on défausse le surplus au choix', () => {
    const g = new Game(13);
    g.hand.push(...g.deck.splice(-3)); // 8 cartes
    g.play('repos');
    g.idea(g.river[0].id);
    const p = g.pending!;
    expect(p.type === 'defausse' && p.count).toBe(3);
    expect(() => g.discard([g.hand[0].id])).toThrow();
    g.discard(g.hand.slice(0, 3).map((c) => c.id));
    expect(g.handSize).toBe(6);
    expect(g.pending).toBeNull();
    expect(g.totalCards).toBe(80);
  });

  it('les Dormeurs coûtent 3 ou 4 et n’ont pas de passif', () => {
    for (const c of buildDeck()) {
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

  it('main unique : on paie en sacrifiant les cartes de son choix', () => {
    const g = new Game(16);
    const deck = buildDeck();
    const big = deck.find((c) => c.name === 'Vautrin')!; // CCTP
    const parts = (['corps', 'corps', 'tete', 'pied', 'pied'] as const).map((m, i) => ({ ...big, id: 900 + i, name: `m${i}`, back: [m] }));
    g.hand.splice(0, g.hand.length, big, ...parts);
    g.play('creer');
    // 5 cartes en main pour 4 morceaux : une en trop, ça ne paie pas « exactement ».
    expect(() => g.build(big.id, 0, parts.map((c) => c.id))).toThrow();
    // Il manque un 🦶 :
    expect(() => g.build(big.id, 0, [900, 901, 902])).toThrow();
    g.build(big.id, 4, [900, 901, 902, 904]);
    expect(g.hand.map((c) => c.id)).toEqual([903]); // le 1er 🦶 est gardé : c'est le joueur qui choisit
    expect(g.graveyard.map((c) => c.id).sort()).toEqual([900, 901, 902, 904]);
    expect(g.tableau[0].slot).toBe(4);
  });

  it('déclencheur de trophées : créer un monstre d’une famille', () => {
    const g = new Game(14);
    const deck = buildDeck();
    const spectre = deck.find((c) => c.name === 'Spectre Curieux')!; // passif : créer un ●, +2 🏆
    const big = deck.find((c) => c.name === 'Vautrin')!; // CCTP
    g.tableau.push({ card: spectre, slot: g.tableau.length, exhausted: false });
    g.hand.splice(0, g.hand.length, big);
    g.hand.push(...(['corps', 'corps', 'tete', 'pied'] as const).map((m, i) => ({ ...big, id: 800 + i, back: [m] })));
    g.play('creer');
    g.build(big.id);
    expect(g.players[0].trophies).toBe(2);
  });

  it('multijoueur : chacun son tour, fin au bout du tour de table', () => {
    const g = new Game(15, ['Ana', 'Bob']);
    expect(g.players).toHaveLength(2);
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
    spy('play', (action: ActionId, monster?: number) => ({ t: 'play', action, monster }));
    spy('keep', (ids: number[]) => ({ t: 'keep', ids }));
    spy('take', (ids: number[]) => ({ t: 'take', ids }));
    spy('idea', (id: number) => ({ t: 'idea', id }));
    spy('discard', (ids: number[]) => ({ t: 'discard', ids }));
    spy('build', (id: number, slot?: number, pay?: number[]) => ({ t: 'build', id, slot, pay }));
    for (let i = 0; i < 300 && !a.over; i++) botTurn(a);
    const b = new Game(77, names);
    for (const cmd of log) apply(b, cmd);
    expect(JSON.stringify({ p: b.players, d: b.deck, r: b.river, t: b.trophyPool })).toBe(
      JSON.stringify({ p: a.players, d: a.deck, r: a.river, t: a.trophyPool }),
    );
    expect(a.over).toBe(true);
  });

  it('une grille pleine (9 monstres) termine la partie', () => {
    const g = new Game(46);
    for (const c of buildDeck().filter((c) => c.family === 'rond').slice(0, 8)) g.tableau.push({ card: c, slot: g.tableau.length, exhausted: false });
    g.play('ramasser');
    const p = g.pending!;
    g.keep(p.type === 'ramasser' ? p.drawn.slice(0, p.keep).map((c) => c.id) : []);
    expect(g.over).toBe(false);
    g.tableau.push({ card: buildDeck().find((c) => c.name === 'Gisant')!, slot: g.tableau.length, exhausted: false });
    rest(g);
    expect(g.over).toBe(true);
    expect(g.endReason).toBe('ta grille est pleine');
  });

  it('la réserve de trophées vide termine la partie', () => {
    const g = new Game(13);
    const momie = buildDeck().find((c) => c.name === 'Momie Lasse')!; // Repos : +1 🏆
    g.tableau.push({ card: momie, slot: g.tableau.length, exhausted: false });
    g.trophyPool = 1;
    rest(g, momie.id);
    expect(g.trophies).toBe(1);
    expect(g.over).toBe(true);
  });

  it('mise en place', () => {
    const g = new Game(42);
    expect(g.river).toHaveLength(4);
    expect(g.hand).toHaveLength(5);
    expect(g.graveyard).toHaveLength(0);
    expect(g.totalCards).toBe(80);
  });

  it('Ramasser pioche le dessus de la pioche', () => {
    const g = new Game(43);
    const top = g.deck[g.deck.length - 1];
    g.play('ramasser');
    const p = g.pending!;
    expect(p.type === 'ramasser' && p.drawn[0].id).toBe(top.id);
  });

  it('Fouiller marche dès le premier tour : le cimetière est complété par la pioche', () => {
    const g = new Game(44);
    expect(g.graveyard).toHaveLength(0);
    expect(g.canPlay('fouiller')).toBe(true);
    g.play('fouiller');
    const p = g.pending!;
    expect(p.type === 'fouiller' && p.looked).toHaveLength(3);
    g.take(p.type === 'fouiller' ? [p.looked[0].id] : []);
    expect(g.hand).toHaveLength(6);
    expect(g.graveyard).toHaveLength(2);
    expect(g.totalCards).toBe(80);
  });

  it('la rivière de 4 se remplit avec la pioche et n’est pas vidée au repos', () => {
    const g = new Game(45);
    const top = g.deck[g.deck.length - 1];
    const kept = g.river.slice(1).map((c) => c.id);
    g.play('repos');
    g.idea(g.river[0].id);
    expect(g.river.map((c) => c.id)).toEqual([...kept, top.id]);
    expect(g.graveyard).toHaveLength(0);
  });


  it('les actions par défaut sont toujours disponibles', () => {
    const g = new Game(1);
    g.play('ramasser');
    const p = g.pending!;
    g.keep(p.type === 'ramasser' ? p.drawn.slice(0, 2).map((c) => c.id) : []);
    expect(g.canPlay('ramasser')).toBe(true);
    expect(g.canPlay('repos')).toBe(true);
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
