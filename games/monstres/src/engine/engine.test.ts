import { describe, expect, it } from 'vitest';
import { botTurn } from './bot.ts';
import { apply, type Command } from './commands.ts';
import { buildChildren, buildDeck } from './cards.ts';
import { BASE, Game, collectionScore } from './game.ts';
import { findPayment, rulesFrom } from './payment.ts';
import { FAMILY_ACTION, VARIANT, effectAction, type ActionId, type Card, type Child, type Material, CHILD_KINDS } from './types.ts';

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
  effect: { kind: 'rest', draw: 0, trophies: 0 },
  back,
});

/** Les monstres de départ du joueur 0. */
const PIOCHE = 1000;
const CREER = 1001;

describe('deck', () => {
  it('a 80 cartes, 20 par famille, coûts de 1 à 4', () => {
    const deck = buildDeck();
    expect(deck).toHaveLength(80);
    for (const f of ['rond', 'triangle', 'carre', 'croix'])
      expect(deck.filter((c) => c.family === f)).toHaveLength(20);
    for (const c of deck) expect(c.cost.length).toBeGreaterThanOrEqual(1);
    for (const c of deck) expect(c.cost.length).toBeLessThanOrEqual(4);
  });

  it('courbe de coût 2 > 1 > 3 > 4 dans chaque famille : 7, 6, 4, 3', () => {
    const deck = buildDeck();
    for (const f of ['rond', 'triangle', 'carre', 'croix']) {
      const n = (k: number) => deck.filter((c) => c.family === f && c.cost.length + (c.kids ?? 0) === k).length;
      expect([n(1), n(2), n(3), n(4)], f).toEqual([6, 7, 4, 3]);
    }
  });

  it('les monstres ne rapportent pas de points', () => {
    for (const c of buildDeck()) expect(c.points, c.name).toBe(0);
  });

  it('un effet ne pioche jamais plus d’une carte ; pas de 🏆 sur les cartes', () => {
    for (const c of buildDeck()) {
      const e = c.effect;
      if (e.kind === 'piocher') expect(e.cards + (e.plus ? 1 : 0), c.name).toBe(1);
      if (e.kind === 'rest') expect(e.draw + (e.plus ? 1 : 0), c.name).toBe(1);
      expect(e.trophies ?? 0, c.name).toBe(0);
    }
  });

  it('chaque carte donne un seul morceau ; 5 de chaque morceau par famille', () => {
    const deck = buildDeck();
    for (const c of deck) expect(c.back, c.name).toHaveLength(1);
    for (const f of ['rond', 'triangle', 'carre', 'croix'])
      for (const m of ['corps', 'tete', 'main', 'pied'])
        expect(deck.filter((c) => c.family === f && c.back[0] === m)).toHaveLength(5);
  });

  it('joker : exactement un sur les cartes à 3 ou 4 (enfant compris), aucun sur les autres', () => {
    for (const c of buildDeck()) {
      const size = c.cost.length + (c.kids ?? 0);
      expect(c.cost.filter((m) => m === 'any').length, c.name).toBe(size >= 3 ? 1 : 0);
    }
  });

  it('Dormeurs : pioche ou réactivation ; précis à 1-2, au choix à 3-4', () => {
    for (const c of buildDeck().filter((c) => c.family === 'croix')) {
      const e = c.effect;
      const strong = c.cost.length + (c.kids ?? 0) >= 3;
      if (e.kind === 'rest') expect(!e.plus, c.name).toBe(strong);
      else if (e.kind === 'reactive') expect(!e.family, c.name).toBe(strong);
      else throw new Error(c.name);
    }
  });

  it('un seul pouvoir : la version renforcée de l’action de sa famille', () => {
    for (const c of buildDeck()) expect(effectAction(c.effect), c.name).toBe(FAMILY_ACTION[c.family]);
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
  points: fear,
  team: [],
  ...extra,
});

describe('enfants', () => {
  it('36 enfants ; points = Frayeur, +1 avec une phobie, −1 avec un bonus ⚡ ; à 4 : 7 points, 5 avec un bonus', () => {
    const kids = buildChildren();
    expect(kids).toHaveLength(36);
    for (const k of kids) {
      expect(k.fear).toBeGreaterThanOrEqual(1);
      expect(k.fear).toBeLessThanOrEqual(4);
      if (k.fear === 4) expect(k.phobia, k.name).toBeDefined(); // les enfants à 4 demandent une famille
      if (k.fear === 4) expect(k.points, k.name).toBe(k.bonus ? 5 : 7);
      else expect(k.points).toBe(Math.max(1, k.fear + (k.phobia ? 1 : 0) - (k.bonus ? 1 : 0)));
    }
    expect(kids.filter((k) => k.bonus)).toHaveLength(12);
    expect(new Set(kids.map((k) => k.bonus?.kind).filter(Boolean)).size).toBe(4);
  });

  it('Frayeur des monstres : 1 (coût 1-2), 2 (coût 3), 3 (coût 4)', () => {
    for (const c of deck) {
      const size = c.cost.length + (c.kids ?? 0);
      expect(c.fear, c.name).toBe(size <= 2 ? 1 : size - 1);
    }
  });

  it('4 sortes d’enfants, 9 de chaque, Frayeurs réparties', () => {
    const kids = buildChildren();
    for (const k of CHILD_KINDS) {
      const of = kids.filter((c) => c.kind === k);
      expect(of).toHaveLength(9);
      expect(of.some((c) => c.phobia)).toBe(true);
      expect(of.reduce((s, c) => s + c.fear, 0) / 9).toBeGreaterThan(2.3);
    }
  });
});

describe('partie', () => {
  it('mise en place : 5 cartes, et deux monstres de départ (● Pioche 1, ■ Créer)', () => {
    const g = new Game(42);
    expect(g.river).toHaveLength(4);
    expect(g.kidRiver).toHaveLength(4);
    expect(g.kids).toHaveLength(32);
    expect(g.hand).toHaveLength(5);
    expect(g.tableau.map((m) => m.card.name)).toEqual(['Charognard de départ', 'Golem de départ']);
    expect(g.totalCards).toBe(80);
    expect(g.monsterScoreOf(0)).toBe(0);
    expect(g.collectionOf(0)).toBe(0);
  });

  it('Piocher et Créer demandent d’activer un monstre ; Envoyer et Se reposer non', () => {
    const g = new Game(41);
    expect(g.whyNot('piocher')).toMatch(/Active un monstre/);
    expect(g.whyNot('creer')).toMatch(/Active un monstre/);
    expect(g.canPlay('repos')).toBe(true);
    expect(g.whyNot('envoyer')).toMatch(/Aucun monstre/); // les monstres de départ ne partent pas
  });

  it('Pioche 1 : au choix dans la pioche, la rivière ou sur le dessus du cimetière ; le monstre est grisé', () => {
    const g = new Game(43);
    g.graveyard.push(g.deck.pop()!);
    const top = g.graveyard[0];
    g.play('piocher', PIOCHE);
    g.draw('cimetiere');
    expect(g.pending).toBeNull();
    expect(g.hand.map((c) => c.id)).toContain(top.id);
    expect(g.hand).toHaveLength(6);
    expect(g.totalCards).toBe(80);
    expect(g.monster(PIOCHE)!.exhausted).toBe(true);
    expect(g.canPlay('piocher', PIOCHE)).toBe(false);
    rest(g);
    expect(g.canPlay('piocher', PIOCHE)).toBe(true);
    const fromRiver = g.river[2];
    g.play('piocher', PIOCHE);
    g.draw('riviere', fromRiver.id);
    expect(g.river).toHaveLength(4); // la rivière se remplit
    expect(g.hand.map((c) => c.id)).toContain(fromRiver.id);
  });

  it('Pioche N, puis 1 carte visible qui donne le morceau demandé', () => {
    const g = new Game(44);
    const rat: Card = { ...byName('Rat-Glouton'), effect: { kind: 'piocher', cards: 2, plus: 'tete' } }; // Pioche 2, puis 1 Tête
    g.tableau.push({ card: rat, exhausted: false });
    const tete = { ...rat, id: 700, name: 'tête', back: ['tete' as Material] };
    g.river[0] = tete;
    g.play('piocher', rat.id);
    g.draw('pioche');
    g.draw('pioche');
    expect(g.pending?.type === 'piocher' && g.pending.need).toBe('tete');
    expect(() => g.draw('pioche')).toThrow();
    g.draw('riviere', 700);
    expect(g.pending).toBeNull();
    expect(g.hand.some((c) => c.id === 700)).toBe(true);
  });

  it('Regarde N, garde K : les autres vont au cimetière', () => {
    const g = new Game(45);
    const asticot: Card = { ...byName('Asticot'), effect: { kind: 'regard', look: 3, keep: 2 } };
    g.tableau.push({ card: asticot, exhausted: false });
    g.play('piocher', asticot.id);
    const p = g.pending!;
    expect(p.type === 'regard' && p.cards.length).toBe(3);
    const cards = p.type === 'regard' ? p.cards : [];
    expect(() => g.keep([cards[0].id])).toThrow();
    g.keep([cards[0].id, cards[2].id]);
    expect(g.hand.map((c) => c.id)).toEqual(expect.arrayContaining([cards[0].id, cards[2].id]));
    expect(g.graveyard.map((c) => c.id)).toEqual([cards[1].id]);
  });

  it('Envoyer : la Frayeur et la phobie ; l’équipe reste bloquée sous l’enfant et compte au score', () => {
    const g = new Game(20);
    const vautrin = byName('Roi des Rats'); // ● coût 4 : 😱3, 4 pts
    const asticot = byName('Asticot'); // ● coût 1 : 😱1, 0 pt
    const goule = byName('Goule Pâle'); // ▲ coût 1 : 😱1
    g.tableau.push(...[vautrin, asticot, goule].map((card) => ({ card, exhausted: false })));
    g.kidRiver = [kid(1, 4), kid(2, 2, { phobia: 'triangle' })];
    g.play('envoyer');
    expect(g.whyNotSend(501, [vautrin.id])).toMatch(/Frayeur 3 \/ 4/);
    expect(g.whyNotSend(502, [vautrin.id])).toMatch(/peur/);
    expect(g.whyNotSend(502, [vautrin.id, goule.id])).toBeNull();
    expect(g.whyNotSend(501, [vautrin.id, PIOCHE])).toMatch(/départ/);
    g.send(501, [vautrin.id, asticot.id]);
    const child = g.players[0].children[0];
    expect(child.id).toBe(501);
    expect(child.team.map((c) => c.id)).toEqual([vautrin.id, asticot.id]);
    expect(g.tableau.map((m) => m.card.id)).toEqual([PIOCHE, CREER, goule.id]); // ils ne reviennent pas
    expect(g.childScoreOf(0)).toBe(4);
    expect(g.monsterScoreOf(0)).toBe(0); // les monstres ne rapportent plus de points
  });

  it('une Goule s’active (grisée), son bonus s’ajoute, puis seule l’équipe part', () => {
    const g = new Game(21);
    const grande = byName('Grande Goule'); // Mission +2 😱
    const vautrin = byName('Roi des Rats'); // 😱3
    g.tableau.push({ card: grande, exhausted: false }, { card: vautrin, exhausted: false });
    g.kidRiver = [kid(1, 5)];
    g.play('envoyer', grande.id);
    expect(g.monster(grande.id)!.exhausted).toBe(true);
    expect(g.teamFear([vautrin.id], grande.id)).toBe(5);
    expect(g.whyNotSend(501, [])).toMatch(/au moins un monstre/);
    expect(g.whyNotSend(501, [grande.id, vautrin.id])).toMatch(/ne part pas/);
    g.send(501, [vautrin.id]);
    expect(g.monster(grande.id)!.exhausted).toBe(true);
    expect(g.players[0].children[0].team.map((c) => c.name)).toEqual(['Roi des Rats']);
  });

  it('annuler une mission rend la Goule activée', () => {
    const g = new Game(24);
    const grande = byName('Grande Goule');
    g.tableau.push({ card: grande, exhausted: false }, { card: byName('Roi des Rats'), exhausted: false });
    g.play('envoyer', grande.id);
    g.cancel();
    expect(g.monster(grande.id)!.exhausted).toBe(false);
    expect(g.pending).toBeNull();
  });

  it('une Goule activée peut donner la famille dont l’enfant a peur', () => {
    const g = new Game(23);
    const goule = byName('Goule Pâle'); // +■
    const asticot = byName('Asticot');
    g.tableau.push({ card: goule, exhausted: false }, { card: asticot, exhausted: false });
    g.kidRiver = [kid(1, 1, { phobia: 'carre' })];
    g.play('envoyer');
    expect(g.whyNotSend(501, [asticot.id])).toMatch(/peur/);
    g.cancel();
    g.play('envoyer', goule.id);
    expect(g.whyNotSend(501, [asticot.id])).toBeNull();
  });

  it('bonus ⚡ des enfants : pioche, réactive, regarde, crée', () => {
    const setup = (seed: number, bonus: Child['bonus']) => {
      const g = new Game(seed);
      const vautrin = byName('Roi des Rats');
      g.tableau.push({ card: vautrin, exhausted: false });
      g.monster(PIOCHE)!.exhausted = true;
      g.kidRiver = [kid(1, 1, { bonus }), kid(2, 9)];
      g.play('envoyer');
      g.send(501, [vautrin.id]);
      return g;
    };
    const a = setup(30, { kind: 'pioche', cards: 2 });
    expect(a.pending?.type === 'piocher' && a.pending.left).toBe(2);
    const b = setup(31, { kind: 'reactive' });
    expect(b.pending?.type).toBe('reactive');
    b.reactivate(PIOCHE);
    expect(b.monster(PIOCHE)!.exhausted).toBe(false);
    expect(b.pending).toBeNull();
    const c = setup(32, { kind: 'regard', look: 3, keep: 2 });
    expect(c.pending?.type === 'regard' && c.pending.keep).toBe(2);
    const d = setup(33, { kind: 'creer' });
    expect(d.pending?.type).toBe('creer');
    d.cancel(); // on peut y renoncer : le tour se termine
    expect(d.pending).toBeNull();
    expect(d.turn).toBe(2);
  });

  it('repos avec un Dormeur précis : 1 carte, puis 1 carte visible qui donne le morceau', () => {
    const g = new Game(46);
    const somn = byName('Somnambule'); // Repos, puis 1 Tête
    g.tableau.push({ card: somn, exhausted: false });
    g.river[0] = { ...somn, id: 710, back: ['tete'] };
    g.play('repos', somn.id);
    g.draw('pioche');
    expect(g.pending?.type === 'piocher' && g.pending.need).toBe('tete');
    g.draw('riviere', 710);
    expect(g.hand.some((c) => c.id === 710)).toBe(true);
  });

  it('repos : les monstres sont prêts, on prend 1 carte, puis limite de 10', () => {
    const g = new Game(13);
    g.hand.push(...g.deck.splice(-7)); // 12 cartes
    g.tableau[0].exhausted = true;
    g.play('repos');
    expect(g.tableau[0].exhausted).toBe(false);
    g.draw('pioche'); // 13 cartes
    const p = g.pending!;
    expect(p.type === 'defausse' && p.count).toBe(3);
    expect(() => g.discard([g.hand[0].id])).toThrow();
    g.discard(g.hand.slice(0, 3).map((c) => c.id));
    expect(g.handSize).toBe(BASE.handLimit);
    expect(g.pending).toBeNull();
    expect(g.totalCards).toBe(80);
  });

  it('❔ se paie avec n’importe quel matériau', () => {
    const asticot: Card = { ...byName('Asticot'), cost: ['any'] };
    expect(findPayment(asticot.cost, [res(900, 'pied')], rulesFrom([]))?.used).toHaveLength(1);
    expect(findPayment(['tete', 'any'], [res(902, 'tete'), res(903, 'main')], rulesFrom([]))?.used).toHaveLength(2);
  });

  it('main unique : on paie en sacrifiant les cartes de son choix', () => {
    const g = new Game(16);
    const big = byName('Roi des Rats'); // CCPM
    const parts = (['corps', 'corps', 'main', 'pied', 'pied'] as const).map((m, i) => ({ ...big, id: 900 + i, name: `m${i}`, back: [m] }));
    g.hand.splice(0, g.hand.length, big, ...parts);
    g.play('creer', CREER);
    // 5 cartes pour 4 morceaux : une en trop, ça ne paie pas « exactement ».
    expect(() => g.build(big.id, parts.map((c) => c.id))).toThrow();
    // Il manque un Pied :
    expect(() => g.build(big.id, [900, 901, 902])).toThrow();
    g.build(big.id, [900, 901, 902, 904]);
    expect(g.hand.map((c) => c.id)).toEqual([903]); // le 1er Pied est gardé : c'est le joueur qui choisit
    expect(g.graveyard.map((c) => c.id).sort()).toEqual([900, 901, 902, 904]);
    expect(g.tableau.map((m) => m.card.id)).toEqual([PIOCHE, CREER, big.id]);
    expect(g.monster(CREER)!.exhausted).toBe(true);
  });

  it('un Golem renforcé ignore un morceau', () => {
    const g = new Game(17);
    const golem = byName("Golem d'Argile"); // Créer : ignore 1 Corps
    const big = byName('Roi des Rats'); // CCPM
    g.tableau.push({ card: golem, exhausted: false });
    const parts = (['corps', 'main', 'pied'] as const).map((m, i) => ({ ...big, id: 910 + i, back: [m] }));
    g.hand.splice(0, g.hand.length, big, ...parts);
    expect(g.buildOptions(CREER).some((o) => o.card.id === big.id)).toBe(false);
    g.play('creer', golem.id);
    g.build(big.id);
    expect(g.hand).toHaveLength(0);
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

  it('multijoueur : la fin déclenchée par le dernier joueur termine tout de suite', () => {
    const g = new Game(17, ['Ana', 'Bob']);
    rest(g);
    g.trophyPool = 0;
    rest(g);
    expect(g.over).toBe(true);
  });

  it('collection de monstres façon Wild Space : même famille dès le 3e, séries complètes cumulables', () => {
    const fam = (f: string, n: number) => deck.filter((c) => c.family === f).slice(0, n);
    expect(collectionScore(fam('rond', 2))).toBe(0);
    expect(collectionScore(fam('rond', 4))).toBe(2);
    const set = (k: number) => ['rond', 'triangle', 'carre', 'croix'].flatMap((f) => fam(f, k));
    expect(collectionScore(set(1))).toBe(3);
    expect(collectionScore(set(2))).toBe(6);
    expect(collectionScore(set(3))).toBe(9 + 4);
  });

  it('les monstres bloqués sous les enfants comptent pour la collection (pas ceux de départ)', () => {
    const g = new Game(49);
    const three = ['rond', 'triangle', 'carre'].map((f) => deck.find((c) => c.family === f)!);
    g.tableau.push(...three.map((card) => ({ card, exhausted: false })));
    g.players[0].children.push(kid(1, 2, { team: [deck.find((c) => c.family === 'croix')!] }));
    expect(g.collectionOf(0)).toBe(3);
  });

  it('3 enfants d’une même sorte terminent la partie', () => {
    const g = new Game(46);
    g.players[0].children.push(kid(8, 2), kid(9, 2));
    const vautrin = byName('Roi des Rats');
    const colosse = byName('Colosse');
    g.tableau.push({ card: vautrin, exhausted: false }, { card: colosse, exhausted: false });
    g.kidRiver = [kid(1, 2, { kind: 'menteur' }), kid(2, 2)];
    g.play('envoyer');
    g.send(501, [vautrin.id]);
    expect(g.over).toBe(false); // un menteur : pas encore
    rest(g);
    g.play('envoyer');
    g.send(502, [colosse.id]);
    expect(g.over).toBe(true);
    expect(g.endReason).toBe('tu as effrayé 3 enfants gourmands');
  });

  it('un enfant de chaque sorte termine la partie', () => {
    const g = new Game(47);
    const kinds = ['gourmand', 'menteur', 'capricieux'] as const;
    g.players[0].children.push(...kinds.map((kind, i) => kid(10 + i, 2, { kind })));
    const vautrin = byName('Roi des Rats');
    g.tableau.push({ card: vautrin, exhausted: false });
    g.kidRiver = [kid(1, 2, { kind: 'vandale' })];
    g.play('envoyer');
    g.send(501, [vautrin.id]);
    expect(g.endReason).toBe('tu as effrayé un enfant de chaque sorte');
    // Score = enfants + monstres (0 point) + collection + 🏆
    expect(g.scoreOf(0)).toBe(4 * 2 + 0 + 0 + g.players[0].trophies);
  });

  it('un Golem à 4 ignore plusieurs morceaux', () => {
    const g = new Game(31);
    const primordial: Card = { ...byName('Golem Primordial'), effect: { kind: 'ignore', material: '*', count: 3 } };
    const big = byName('Roi des Rats'); // CCPM
    g.tableau.push({ card: primordial, exhausted: false });
    const part = { ...big, id: 930, back: ['main' as const] };
    g.hand.splice(0, g.hand.length, big, part);
    g.play('creer', primordial.id);
    g.build(big.id);
    expect(g.hand).toHaveLength(0);
    expect(g.tableau.some((m) => m.card.id === big.id)).toBe(true);
  });

  it('des 🏆 sur d’autres pouvoirs que le repos : Golem, Goule, Charognard', () => {
    const g = new Game(32);
    const colosse: Card = { ...byName('Colosse'), effect: { kind: 'ignore', material: '*', trophies: 2 } };
    const asticot = byName('Asticot'); // coût 1
    const part = { ...asticot, id: 940, back: ['pied' as const] };
    g.tableau.push({ card: colosse, exhausted: false });
    g.hand.splice(0, g.hand.length, asticot, part);
    g.play('creer', colosse.id);
    g.build(asticot.id);
    expect(g.trophies).toBe(2);

    const h = new Game(33);
    const croque: Card = { ...byName('Croque-Mort'), effect: { kind: 'envoyer', fear: 2, trophies: 1 } };
    const roi = byName('Roi des Rats'); // 😱3
    h.tableau.push({ card: croque, exhausted: false }, { card: roi, exhausted: false });
    h.kidRiver = [kid(1, 5)];
    h.play('envoyer', croque.id);
    expect(h.trophies).toBe(0); // seulement si la mission réussit
    h.send(501, [roi.id]);
    expect(h.trophies).toBe(1);

    const k = new Game(34);
    const vautour: Card = { ...byName('Vautour Gris'), effect: { kind: 'piocher', cards: 2, trophies: 1 } };
    k.tableau.push({ card: vautour, exhausted: false });
    k.play('piocher', vautour.id);
    expect(k.trophies).toBe(1);
  });

  it('coût en enfant : une carte par famille ; on rend l’enfant qui rapporte le moins, son équipe part en retraite', () => {
    for (const f of ['rond', 'triangle', 'carre', 'croix'])
      expect(deck.filter((c) => c.family === f && c.kids).map((c) => c.cost.length), f).toEqual([3]);
    const g = new Game(35);
    const mp = byName('Mille-Poches'); // CTP + 1 enfant
    const parts = (['corps', 'tete', 'pied'] as const).map((m, i) => ({ ...mp, id: 950 + i, kids: undefined, back: [m] }));
    g.hand.splice(0, g.hand.length, mp, ...parts);
    expect(g.buildOptions(CREER).some((o) => o.card.id === mp.id)).toBe(false); // pas d'enfant à rendre
    const asticot = byName('Asticot');
    g.players[0].children.push(kid(1, 4, { team: [asticot] }), kid(2, 2, { kind: 'menteur' }));
    const before = g.totalCards;
    g.play('creer', CREER);
    g.build(mp.id);
    expect(g.players[0].children.map((k) => k.id)).toEqual([501]); // le moins cher (2 pts) est rendu
    expect(g.totalCards).toBe(before);
    const h2 = new Game(36);
    h2.hand.splice(0, h2.hand.length, mp, ...parts);
    h2.players[0].children.push(kid(3, 1, { team: [asticot] }));
    h2.play('creer', CREER);
    h2.build(mp.id);
    expect(h2.players[0].children).toHaveLength(0);
    expect(h2.players[0].retired.map((c) => c.name)).toEqual(['Asticot']); // l'équipe compte toujours
    expect(h2.monstersOf(0).map((c) => c.name)).toContain('Asticot');
  });

  it('on ne crée que depuis sa main, jamais depuis la rivière', () => {
    const g = new Game(37);
    const asticot = byName('Asticot'); // coût 1
    g.river[0] = asticot;
    g.hand.splice(0, g.hand.length, { ...asticot, id: 960, back: ['pied'] });
    g.play('creer', CREER);
    expect(g.buildOptions(CREER).some((o) => o.card.id === asticot.id)).toBe(false);
    expect(() => g.build(asticot.id)).toThrow();
  });

  it('la réserve de trophées vide termine la partie', () => {
    const g = new Game(13);
    const momie: Card = { ...byName('Momie Lasse'), effect: { kind: 'rest', draw: 1, trophies: 1 } };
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
    spy('keep', (ids: number[]) => ({ t: 'keep', ids }));
    spy('reactivate', (id: number) => ({ t: 'reactivate', id }));
    spy('cancel', () => ({ t: 'cancel' }));
    for (let i = 0; i < 400 && !a.over; i++) botTurn(a);
    const b = new Game(77, names);
    for (const cmd of log) apply(b, cmd);
    expect(JSON.stringify({ p: b.players, d: b.deck, r: b.river, k: b.kidRiver })).toBe(
      JSON.stringify({ p: a.players, d: a.deck, r: a.river, k: a.kidRiver }),
    );
    expect(a.over).toBe(true);
  });

  it('le bot termine des parties sans perdre de carte', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const g = new Game(seed);
      let guard = 0;
      while (!g.over && guard++ < 500) {
        botTurn(g);
        expect(g.pending).toBeNull();
        expect(g.totalCards).toBe(80);
      }
      expect(g.over).toBe(true);
      expect(g.endReason).not.toBe('');
    }
  }, 60_000);
});

describe('variante « ramp » (simulateur)', () => {
  const withRamp = (fn: () => void) => () => {
    VARIANT.ramp = true;
    try {
      fn();
    } finally {
      VARIANT.ramp = false;
    }
  };
  const rampDeck = () => {
    const before = VARIANT.ramp;
    VARIANT.ramp = true;
    const d = buildDeck();
    VARIANT.ramp = before;
    return d;
  };
  const card = (n: string) => rampDeck().find((c) => c.name === n)!;

  it('pioches réduites de 1, passifs, Frayeur détachée du coût', () => {
    expect(card('Rat-Glouton').effect).toEqual({ kind: 'piocher', cards: 1, plus: 'tete' });
    expect(card('Fouine Cousue').effect.kind).toBe('passive');
    expect(card('Colosse').fear).toBe(2);
    expect(card('Cafard').fear).toBe(2);
  });

  it(
    'les autres Charognards prêts ajoutent +1 carte ; un passif ∞ ne s’active pas mais ajoute +1',
    withRamp(() => {
      const g = new Game(60);
      const rat = card('Rat-Glouton'); // Pioche 1 + Tête (variante)
      const fouine = card('Fouine Cousue'); // ∞ +1 carte, ignore Tête
      g.tableau.push({ card: rat, exhausted: false }, { card: fouine, exhausted: false });
      expect(g.whyNot('piocher', fouine.id)).toMatch(/passif/);
      g.play('piocher', rat.id);
      const p = g.pending;
      // 1 (Rat) + 1 (Charognard de départ prêt) + 1 (passif) = 3
      expect(p?.type === 'piocher' && p.left).toBe(3);
    }),
  );

  it(
    'mission : seul le plus effrayant reste sous l’enfant, les autres reviennent épuisés',
    withRamp(() => {
      const g = new Game(61);
      const roi = card('Roi des Rats'); // 😱3
      const ast = card('Asticot'); // 😱1
      g.tableau.push({ card: roi, exhausted: false }, { card: ast, exhausted: false });
      g.kidRiver = [kid(1, 4)];
      g.play('envoyer');
      g.send(501, [roi.id, ast.id]);
      expect(g.players[0].children[0].team.map((c) => c.name)).toEqual(['Roi des Rats']);
      expect(g.monster(ast.id)?.exhausted).toBe(true);
    }),
  );

  it(
    'un passif ∞ réduit le coût de toutes les créations',
    withRamp(() => {
      const g = new Game(62);
      const fouine = card('Fouine Cousue'); // ignore 1 Tête
      g.tableau.push({ card: fouine, exhausted: false });
      const boulon = card('Boulon'); // coût T
      g.hand.splice(0, g.hand.length, boulon);
      expect(g.buildOptions(CREER).some((o) => o.card.id === boulon.id)).toBe(true); // gratuit
    }),
  );

  it(
    'les bots finissent leurs parties avec la variante',
    withRamp(() => {
      for (let s = 0; s < 15; s++) {
        const g = new Game(700 + s, ['A', 'B']);
        for (let i = 0; !g.over && i < 2000; i++) botTurn(g, i % 2 ? 'trophees' : 'petites');
        expect(g.over, `graine ${700 + s}`).toBe(true);
      }
    }),
    60_000,
  );
});

describe('variante « sans épuisement » + Vacances (simulateur)', () => {
  const withFlow = (mode: 'A' | 'B', fn: () => void) => () => {
    VARIANT.ramp = true;
    VARIANT.flow = mode;
    try {
      fn();
    } finally {
      VARIANT.ramp = false;
      VARIANT.flow = false;
    }
  };
  const deck = () => buildDeck();

  it(
    'activer un monstre ne l’épuise plus',
    withFlow('A', () => {
      const g = new Game(80);
      const starter = g.tableau[0];
      g.play('piocher', starter.card.id);
      expect(starter.exhausted).toBe(false);
    }),
  );

  it(
    'Vacances A : 1 carte, +1 🏆 par Dormeur (plus ses 🏆)',
    withFlow('A', () => {
      const g = new Game(81);
      const d = deck();
      g.tableau.push({ card: { ...d.find((c) => c.name === 'Linceul')!, effect: { kind: 'rest', draw: 1, trophies: 1 } }, exhausted: false }); // → 2
      g.tableau.push({ card: { ...d.find((c) => c.name === 'Gisant')!, effect: { kind: 'rest', draw: 2, trophies: 0 } }, exhausted: false }); // → 1
      const hand = g.hand.length;
      g.play('repos');
      g.draw('pioche');
      expect(g.players[0].trophies).toBe(3);
      expect(g.players[0].hand.length).toBe(hand + 1);
    }),
  );

  it(
    'Vacances B : un Dormeur part (ses points comptent) pour 3 🏆 + ses 🏆',
    withFlow('B', () => {
      const g = new Game(82);
      const linceul: Card = { ...deck().find((c) => c.name === 'Linceul')!, effect: { kind: 'rest', draw: 1, trophies: 1 } };
      g.tableau.push({ card: linceul, exhausted: false });
      g.play('repos', linceul.id);
      expect(g.players[0].trophies).toBe(4);
      expect(g.players[0].tableau.some((m) => m.card.id === linceul.id)).toBe(false);
      expect(g.monstersOf(0).some((c) => c.id === linceul.id)).toBe(true);
    }),
  );

  it(
    'les bots finissent leurs parties (A et B)',
    () => {
      for (const mode of ['A', 'B'] as const)
        withFlow(mode, () => {
          for (let s = 0; s < 10; s++) {
            const g = new Game(900 + s, ['A', 'B']);
            for (let i = 0; !g.over && i < 2000; i++) botTurn(g, (['trophees', 'moteur'] as const)[i % 2]);
            expect(g.over, `${mode} graine ${900 + s}`).toBe(true);
          }
        })();
    },
    60_000,
  );
});
