import { describe, expect, it } from 'vitest';
import { botTurn } from './bot.ts';
import { apply, type Command } from './commands.ts';
import { buildChildren, buildDeck } from './cards.ts';
import { Game, collectionScore } from './game.ts';
import { findPayment, rulesFrom } from './payment.ts';
import { FAMILY_ACTION, effectAction, type ActionId, type Card, type Child, type Material, CHILD_KINDS } from './types.ts';

/** Repos complet : prend les cartes dans la pioche, défausse les premières cartes au besoin. */
const rest = (g: Game, monster?: number) => {
  g.play('repos', monster);
  while (g.pending?.type === 'piocher') g.draw('pioche');
  const p = g.pending;
  if (p?.type === 'defausse') g.discard(g.hand.slice(0, p.count).map((c) => c.id));
};

const res = (id: number, ...back: Material[]): Card => ({
  id,
  name: `r${id}`,
  family: 'rond',
  cost: [],
  fear: 1,
  points: 0,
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

  it('transformer : 2 cartes quelconques paient un morceau qui manque', () => {
    const p = findPayment(['corps', 'main'], [res(1, 'corps'), res(2, 'tete'), res(3, 'pied')], rulesFrom([]));
    expect(p?.used).toHaveLength(3);
    expect(p?.swapped).toEqual(['main']);
    // On préfère le morceau exact quand on l'a.
    expect(findPayment(['main'], [res(1, 'main'), res(2, 'tete'), res(3, 'pied')], rulesFrom([]))?.used).toHaveLength(1);
    expect(findPayment(['main'], [res(2, 'tete')], rulesFrom([]))).toBeNull();
  });
});

const deck = buildDeck();
const byName = (n: string) => deck.find((c) => c.name === n)!;
const kid = (id: number, fear: number, extra: Partial<Child> = {}): Child => ({
  id: 500 + id,
  name: `k${id}`,
  kind: 'gourmand',
  fear,
  points: fear - 1,
  trophies: 0,
  team: [],
  ...extra,
});

describe('enfants', () => {
  it('36 enfants, Frayeur de 2 à 7 ; un trait rapporte 1 point de plus', () => {
    const kids = buildChildren();
    expect(kids).toHaveLength(36);
    for (const k of kids) {
      expect(k.fear).toBeGreaterThanOrEqual(2);
      expect(k.fear).toBeLessThanOrEqual(7);
      expect(k.points).toBe(k.fear - 1 + (k.trait ? 1 : 0));
    }
  });

  it('Frayeur des monstres : 1 (coût 1-2), 2 (coût 3), 3 (coût 4) ; points : coût − 1', () => {
    for (const c of deck) {
      expect(c.fear, c.name).toBe(c.cost.length <= 2 ? 1 : c.cost.length - 1);
      expect(c.points, c.name).toBe(c.cost.length - 1);
    }
  });

  it('4 sortes d’enfants, 9 de chaque, Frayeurs réparties', () => {
    const kids = buildChildren();
    for (const k of CHILD_KINDS) {
      const of = kids.filter((c) => c.kind === k);
      expect(of).toHaveLength(9);
      expect(of.some((c) => c.trait)).toBe(true);
      expect(of.reduce((s, c) => s + c.fear, 0) / 9).toBeGreaterThan(3.5);
    }
  });
});

describe('partie', () => {
  it('mise en place', () => {
    const g = new Game(42);
    expect(g.river).toHaveLength(4);
    expect(g.kidRiver).toHaveLength(4);
    expect(g.kids).toHaveLength(32);
    expect(g.hand).toHaveLength(5);
    expect(g.graveyard).toHaveLength(0);
    expect(g.totalCards).toBe(80);
  });

  it('Piocher : 2 cartes, au choix dans la pioche, la rivière ou sur le dessus du cimetière', () => {
    const g = new Game(43);
    g.graveyard.push(g.deck.pop()!);
    const top = g.graveyard[0];
    const fromRiver = g.river[2];
    g.play('piocher');
    g.draw('riviere', fromRiver.id);
    expect(g.river).toHaveLength(4); // la rivière se remplit
    g.draw('cimetiere');
    expect(g.pending).toBeNull();
    expect(g.hand.map((c) => c.id)).toEqual(expect.arrayContaining([fromRiver.id, top.id]));
    expect(g.hand).toHaveLength(7);
    expect(g.totalCards).toBe(80);
  });

  it('activer un Charognard : il pioche plus, puis il est épuisé jusqu’au repos', () => {
    const g = new Game(11);
    const fouine = byName('Fouine Cousue'); // actif : Piocher +2
    g.tableau.push({ card: fouine, exhausted: false });
    g.play('piocher', fouine.id);
    expect(g.pending?.type === 'piocher' && g.pending.left).toBe(4);
    while (g.pending?.type === 'piocher') g.draw('pioche');
    expect(g.monster(fouine.id)!.exhausted).toBe(true);
    expect(g.canPlay('piocher', fouine.id)).toBe(false);
    rest(g);
    expect(g.canPlay('piocher', fouine.id)).toBe(true);
  });

  it('un monstre épuisé perd son passif', () => {
    const g = new Game(3);
    const rat = byName('Rat-Glouton'); // passif : Mission +1
    g.tableau.push({ card: rat, exhausted: false });
    expect(g.envoyerBonus()).toBe(1);
    g.tableau[0].exhausted = true;
    expect(g.envoyerBonus()).toBe(0);
  });

  it('Envoyer : la Frayeur et la phobie ; l’équipe reste bloquée sous l’enfant et compte au score', () => {
    const g = new Game(20);
    const vautrin = byName('Vautrin'); // ● coût 4 : 😱3, 3 pts
    const asticot = byName('Asticot'); // ● coût 1 : 😱1, 0 pt
    const goule = byName('Goule Pâle'); // ▲ coût 1 : 😱1
    g.tableau.push(...[vautrin, asticot, goule].map((card) => ({ card, exhausted: false })));
    g.kidRiver = [kid(1, 4), kid(2, 2, { trait: { kind: 'family', family: 'triangle' } })];
    g.play('envoyer');
    expect(g.whyNotSend(501, [vautrin.id])).toMatch(/Frayeur 3 \/ 4/);
    expect(g.whyNotSend(502, [vautrin.id])).toMatch(/terrifie/);
    expect(g.whyNotSend(502, [vautrin.id, goule.id])).toBeNull();
    g.send(501, [vautrin.id, asticot.id]);
    const child = g.players[0].children[0];
    expect(child.id).toBe(501);
    expect(child.team.map((c) => c.id)).toEqual([vautrin.id, asticot.id]);
    expect(g.tableau.map((m) => m.card.id)).toEqual([goule.id]); // ils ne reviennent pas
    expect(g.childScoreOf(0)).toBe(3);
    expect(g.monsterScoreOf(0)).toBe(3); // Vautrin compte toujours
  });

  it('une Goule activée reste en retrait : elle donne sa Frayeur bonus sans partir', () => {
    const g = new Game(21);
    const grande = byName('Grande Goule'); // ▲ coût 4, actif Mission +4 😱
    const vautrin = byName('Vautrin'); // 😱3
    g.tableau.push({ card: grande, exhausted: false }, { card: vautrin, exhausted: false });
    g.kidRiver = [kid(1, 7)];
    g.play('envoyer', grande.id);
    expect(g.teamFear([vautrin.id], grande.id)).toBe(7);
    expect(g.whyNotSend(501, [])).toMatch(/au moins un monstre/);
    expect(g.whyNotSend(501, [grande.id, vautrin.id])).toMatch(/retrait/);
    g.send(501, [vautrin.id]);
    expect(g.monster(grande.id)!.exhausted).toBe(true);
    expect(g.players[0].children[0].team.map((c) => c.name)).toEqual(['Vautrin']);
  });

  it('une Goule activée peut donner le symbole qui terrifie l’enfant', () => {
    const g = new Game(23);
    const goule = byName('Goule Pâle'); // actif : compte comme 🫀
    const asticot = byName('Asticot'); // coût ❔
    g.tableau.push({ card: goule, exhausted: false }, { card: asticot, exhausted: false });
    g.kidRiver = [kid(1, 1, { trait: { kind: 'material', material: 'corps' } })];
    g.play('envoyer');
    expect(g.whyNotSend(501, [asticot.id])).toMatch(/terrifie/);
    g.cancel();
    g.play('envoyer', goule.id);
    expect(g.whyNotSend(501, [asticot.id])).toBeNull();
  });

  it('les Dormeurs ne s’épuisent pas au repos', () => {
    const g = new Game(22);
    const gisant = byName('Gisant');
    g.tableau.push({ card: gisant, exhausted: false });
    rest(g, gisant.id);
    expect(g.monster(gisant.id)!.exhausted).toBe(false);
  });

  it('repos : les monstres sont prêts, on prend 1 carte, puis limite de 6', () => {
    const g = new Game(13);
    g.hand.push(...g.deck.splice(-3)); // 8 cartes
    g.tableau.push({ card: g.hand.pop()!, exhausted: true }); // 7 en main
    g.play('repos');
    expect(g.tableau[0].exhausted).toBe(false);
    g.draw('pioche'); // 8 cartes
    const p = g.pending!;
    expect(p.type === 'defausse' && p.count).toBe(2);
    expect(() => g.discard([g.hand[0].id])).toThrow();
    g.discard(g.hand.slice(0, 2).map((c) => c.id));
    expect(g.handSize).toBe(6);
    expect(g.pending).toBeNull();
    expect(g.totalCards).toBe(80);
  });

  it('les Dormeurs coûtent 3 ou 4 et n’ont pas de passif', () => {
    for (const c of deck)
      if (c.family === 'croix') {
        expect(c.cost.length, c.name).toBeGreaterThanOrEqual(3);
        expect(c.passive, c.name).toBeNull();
      }
  });

  it('❔ se paie avec n’importe quel matériau', () => {
    const asticot = byName('Asticot');
    expect(asticot.cost).toEqual(['any']);
    expect(findPayment(asticot.cost, [res(900, 'pied')], rulesFrom([]))?.used).toHaveLength(1);
    expect(findPayment(['tete', 'any'], [res(902, 'tete'), res(903, 'main')], rulesFrom([]))?.used).toHaveLength(2);
  });

  it('main unique : on paie en sacrifiant les cartes de son choix', () => {
    const g = new Game(16);
    const big = byName('Vautrin'); // CCTP
    const parts = (['corps', 'corps', 'tete', 'pied', 'pied'] as const).map((m, i) => ({ ...big, id: 900 + i, name: `m${i}`, back: [m] }));
    g.hand.splice(0, g.hand.length, big, ...parts);
    g.play('creer');
    // 5 cartes pour 4 morceaux : une en trop, ça ne paie pas « exactement ».
    expect(() => g.build(big.id, parts.map((c) => c.id))).toThrow();
    // Il manque un 🦶 :
    expect(() => g.build(big.id, [900, 901, 902])).toThrow();
    g.build(big.id, [900, 901, 902, 904]);
    expect(g.hand.map((c) => c.id)).toEqual([903]); // le 1er 🦶 est gardé : c'est le joueur qui choisit
    expect(g.graveyard.map((c) => c.id).sort()).toEqual([900, 901, 902, 904]);
    expect(g.tableau.map((m) => m.card.id)).toEqual([big.id]);
  });

  it('déclencheur de trophées : créer un monstre d’une famille', () => {
    const g = new Game(14);
    const spectre = byName('Spectre Curieux'); // passif : créer un ●, +2 🏆
    const big = byName('Vautrin'); // CCTP
    g.tableau.push({ card: spectre, exhausted: false });
    g.hand.splice(0, g.hand.length, big);
    g.hand.push(...(['corps', 'corps', 'tete', 'pied'] as const).map((m, i) => ({ ...big, id: 800 + i, back: [m] })));
    g.play('creer');
    g.build(big.id);
    expect(g.players[0].trophies).toBe(2);
  });

  it('multijoueur : chacun son tour, fin au bout du tour de table', () => {
    const g = new Game(15, ['Ana', 'Bob']);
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

  it('collection de monstres façon Wild Space : même famille dès le 3e, séries complètes cumulables', () => {
    const fam = (f: string, n: number) => deck.filter((c) => c.family === f).slice(0, n);
    expect(collectionScore(fam('rond', 2))).toBe(0);
    expect(collectionScore(fam('rond', 4))).toBe(4); // 3e et 4e : +2 chacun
    const set = (k: number) => ['rond', 'triangle', 'carre', 'croix'].flatMap((f) => fam(f, k));
    expect(collectionScore(set(1))).toBe(5);
    expect(collectionScore(set(2))).toBe(10);
    expect(collectionScore(set(3))).toBe(15 + 4 * 2);
  });

  it('les monstres bloqués sous les enfants comptent pour la collection', () => {
    const g = new Game(49);
    const four = ['rond', 'triangle', 'carre'].map((f) => deck.find((c) => c.family === f)!);
    g.tableau.push(...four.map((card) => ({ card, exhausted: false })));
    g.players[0].children.push(kid(1, 2, { team: [deck.find((c) => c.family === 'croix')!] }));
    expect(g.collectionOf(0)).toBe(5);
  });

  it('3 enfants d’une même sorte terminent la partie', () => {
    const g = new Game(46);
    g.players[0].children.push(kid(8, 2), kid(9, 2));
    g.tableau.push({ card: byName('Vautrin'), exhausted: false }, { card: byName('Colosse'), exhausted: false });
    g.kidRiver = [kid(1, 2, { kind: 'menteur' }), kid(2, 2)];
    g.play('envoyer');
    g.send(501, [g.tableau[0].card.id]);
    expect(g.over).toBe(false); // un menteur : pas encore
    rest(g);
    g.play('envoyer');
    g.send(502, [g.tableau[0].card.id]);
    expect(g.over).toBe(true);
    expect(g.endReason).toBe('tu as effrayé 3 enfants gourmands');
  });

  it('un enfant de chaque sorte termine la partie', () => {
    const g = new Game(47);
    const kinds = ['gourmand', 'menteur', 'capricieux'] as const;
    g.players[0].children.push(...kinds.map((kind, i) => kid(10 + i, 2, { kind })));
    const vautrin = byName('Vautrin');
    g.tableau.push({ card: vautrin, exhausted: false });
    g.kidRiver = [kid(1, 2, { kind: 'vandale' })];
    g.play('envoyer');
    g.send(501, [vautrin.id]);
    expect(g.endReason).toBe('tu as effrayé un enfant de chaque sorte');
    // Score = enfants + monstres (Vautrin bloqué : 3) + collection + 🏆
    expect(g.scoreOf(0)).toBe(4 * 1 + 3 + 0 + g.players[0].trophies);
  });

  it('l’enfant le plus ancien prend 1 🏆 par tour de table ; on les gagne en l’effrayant', () => {
    const g = new Game(48, ['Ana', 'Bob']);
    const oldest = g.kidRiver[0];
    rest(g);
    expect(oldest.trophies).toBe(0); // le tour de table n'est pas fini
    rest(g);
    expect(oldest.trophies).toBe(1);
    rest(g);
    rest(g);
    rest(g);
    rest(g);
    rest(g);
    rest(g);
    expect(oldest.trophies).toBe(3); // 3 au plus
    g.current = 0;
    g.tableau.push({ card: byName('Vautrin'), exhausted: false });
    g.kidRiver[0] = { ...oldest, fear: 2, trait: undefined };
    g.play('envoyer');
    g.send(oldest.id, [g.tableau[0].card.id]);
    expect(g.players[0].trophies).toBe(3);
  });

  it('la réserve de trophées vide termine la partie', () => {
    const g = new Game(13);
    const momie = byName('Momie Lasse'); // Repos : +1 🏆
    g.tableau.push({ card: momie, exhausted: false });
    g.trophyPool = 1;
    rest(g, momie.id);
    expect(g.trophies).toBe(1);
    expect(g.over).toBe(true);
  });

  it('pair-à-pair : rejouer les mêmes commandes donne la même partie', () => {
    const names = ['Ana', 'Bob', 'Cid'];
    const a = new Game(77, names);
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
    spy('draw', (from: 'pioche' | 'riviere' | 'cimetiere', id?: number) => ({ t: 'draw', from, id }));
    spy('send', (child: number, ids: number[]) => ({ t: 'send', child, ids }));
    spy('discard', (ids: number[]) => ({ t: 'discard', ids }));
    spy('build', (id: number, pay?: number[]) => ({ t: 'build', id, pay }));
    for (let i = 0; i < 400 && !a.over; i++) botTurn(a);
    const b = new Game(77, names);
    for (const cmd of log) apply(b, cmd);
    expect(JSON.stringify({ p: b.players, d: b.deck, r: b.river, k: b.kidRiver })).toBe(
      JSON.stringify({ p: a.players, d: a.deck, r: a.river, k: a.kidRiver }),
    );
    expect(a.over).toBe(true);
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
