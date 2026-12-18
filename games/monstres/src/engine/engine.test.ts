import { describe, expect, it } from 'vitest';
import { botTurn } from './bot.ts';
import { apply, type Command } from './commands.ts';
import { buildChildren, buildDeck } from './cards.ts';
import { BASE, Game, SETUP, collectionScore, type Side } from './game.ts';
import { findPayment, rulesFrom } from './payment.ts';
import { FAMILY_ACTION, effectAction, type Card, type Child, type Effect, type Material, CHILD_KINDS } from './types.ts';

const res = (id: number, ...back: Material[]): Card => ({
  id,
  name: `r${id}`,
  family: 'rond',
  cost: [],
  fear: 1,
  effect: { kind: 'rest', draw: 0 },
  back,
});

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

  it('un effet ne pioche jamais plus d’une carte', () => {
    for (const c of buildDeck()) {
      const e = c.effect;
      if (e.kind === 'piocher') expect(e.cards + (e.plus ? 1 : 0), c.name).toBe(1);
      if (e.kind === 'rest') expect(e.draw + (e.plus ? 1 : 0), c.name).toBe(1);
    }
  });

  it('30 % de passifs ∞ : 6 par famille, sur des cartes à 2 ou 3, jamais celles qui demandent un enfant', () => {
    const deck = buildDeck();
    expect(deck.filter((c) => c.effect.passive)).toHaveLength(24);
    for (const f of ['rond', 'triangle', 'carre', 'croix']) {
      const of = deck.filter((c) => c.family === f && c.effect.passive);
      expect(of, f).toHaveLength(6);
      expect(of.filter((c) => c.cost.length === 2), f).toHaveLength(4);
      for (const c of of) expect(c.kids ?? 0, c.name).toBe(0);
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


/** Une carte de test : famille, effet, Frayeur, morceau. */
let nextId = 900;
const card = (family: Card['family'], effect: Effect = { kind: 'piocher', cards: 0 }, o: Partial<Card> = {}): Card => ({
  id: nextId++,
  name: `${family}${nextId}`,
  family,
  cost: ['corps'],
  fear: 1,
  effect,
  back: ['corps'],
  ...o,
});
const mon = (c: Card, exhausted = false) => ({ card: c, exhausted });

/** Une partie solo avec une rivière, une main, des monstres et des enfants choisis. */
function setup(o: { river: Card[]; hand?: Card[]; tableau?: Card[]; kids?: Child[]; tired?: boolean }) {
  const g = new Game(1);
  const used = new Set([...o.river, ...(o.hand ?? []), ...(o.tableau ?? [])].map((c) => c.id));
  g.deck = g.deck.concat(g.river, g.hand).filter((c) => !used.has(c.id));
  g.river = [...o.river];
  g.me.hand = [...(o.hand ?? [])];
  g.me.tableau = (o.tableau ?? []).map((c) => mon(c, !!o.tired));
  if (o.kids) g.kidRiver = [...o.kids];
  return g;
}

describe('partie', () => {
  it('mise en place : 6 cartes en main, aucun monstre, une rivière de 3 cartes', () => {
    const g = new Game(3, ['A', 'B', 'C']);
    for (const p of g.players) {
      expect(p.hand).toHaveLength(SETUP.hand);
      expect(p.tableau).toHaveLength(0);
    }
    expect(g.river).toHaveLength(3);
    expect(g.pending).toEqual({ type: 'jouer' });
    expect(g.totalCards).toBe(80);
  });

  it('poser une carte au début ou à la fin : la file se lit de gauche à droite', () => {
    for (const side of ['gauche', 'droite'] as Side[]) {
      const played = card('rond');
      const g = setup({ river: [card('carre'), card('carre'), card('carre')], hand: [played] });
      g.play(played.id, side);
      expect(g.steps.map((s) => s.action)).toEqual(side === 'gauche' ? ['piocher', 'creer', 'creer', 'creer'] : ['creer', 'creer', 'creer', 'piocher']);
    }
  });

  it('la rangée d’abord (actions de base, de gauche à droite), puis ses monstres', () => {
    const rat = card('rond', { kind: 'piocher', cards: 1 });
    const played = card('carre');
    const g = setup({ river: [card('rond'), card('carre'), card('carre')], hand: [played], tableau: [rat] });
    g.play(played.id, 'droite');
    // Rangée : la Pioche de base, le Charognard n'est pas encore activé.
    expect(g.pending).toEqual({ type: 'piocher', left: 1, needs: [] });
    g.draw('pioche');
    // Les Créer sont sautés (rien à créer), puis vient la phase des monstres.
    expect(g.pending).toEqual({ type: 'monstres' });
    expect(g.activable().map((m) => m.card.id)).toEqual([rat.id]);
    g.activate(rat.id);
    expect(g.monster(rat.id)!.exhausted).toBe(true);
    expect(g.pending).toEqual({ type: 'piocher', left: 1, needs: [] });
    g.draw('pioche');
    expect(g.pending).toEqual({ type: 'prendre' });
    expect(g.hand).toHaveLength(2);
  });

  it('un monstre ne s’active que si l’action de sa famille est dans la rangée', () => {
    const goule = card('triangle', { kind: 'envoyer', fear: 1 });
    const rat = card('rond', { kind: 'piocher', cards: 1 });
    const played = card('rond');
    const g = setup({ river: [card('croix'), card('croix'), card('croix')], hand: [played], tableau: [goule, rat] });
    g.play(played.id, 'droite');
    while (g.pending?.type === 'piocher') g.draw('pioche');
    expect(g.pending).toEqual({ type: 'monstres' });
    expect(g.activable().map((m) => m.card.id)).toEqual([rat.id]);
  });

  it('Pioche précise d’un monstre : 1 carte visible de la rivière qui donne ce morceau, jamais la carte posée', () => {
    const pie = card('rond', { kind: 'piocher', cards: 0, plus: 'main' });
    const played = card('rond', undefined, { back: ['main'] });
    const target = card('croix', undefined, { back: ['main'] });
    const g = setup({ river: [card('carre'), target, card('carre')], hand: [played], tableau: [pie] });
    g.graveyard = [];
    g.play(played.id, 'droite');
    g.draw('pioche');
    g.activate(pie.id);
    expect(g.pending).toEqual({ type: 'piocher', left: 0, needs: ['main'] });
    expect(() => g.draw('riviere', played.id)).toThrow();
    g.draw('riviere', target.id);
    expect(g.hand.map((c) => c.id)).toContain(target.id);
    // Une carte prise par un effet : la rivière se décale et se complète par la droite (après la reprise).
    expect(g.pending).toEqual({ type: 'prendre' });
    const first = g.river[0];
    g.take(first.id);
    expect(g.river).toHaveLength(3);
    expect(g.river[1].id).toBe(played.id);
  });

  it('un passif ∞ ne s’active pas, ne s’épuise pas, et s’ajoute à l’action de la rangée', () => {
    const corbeau = card('rond', { kind: 'piocher', cards: 1, passive: true });
    const played = card('rond');
    const g = setup({ river: [card('carre'), card('carre'), card('carre')], hand: [played], tableau: [corbeau] });
    g.play(played.id, 'droite');
    expect(g.pending).toEqual({ type: 'piocher', left: 2, needs: [] });
    expect(g.monster(corbeau.id)!.exhausted).toBe(false);
  });

  it('Créer : un Golem activé crée encore un monstre, en ignorant un morceau', () => {
    const golem = card('carre', { kind: 'ignore', material: 'tete' });
    const target = card('triangle', undefined, { cost: ['corps', 'tete'], back: ['pied'] });
    const pay = card('rond', undefined, { cost: ['main'], back: ['corps'] });
    const played = card('carre');
    const g = setup({ river: [card('croix'), card('croix'), card('croix')], hand: [target, pay, played], tableau: [golem] });
    g.play(played.id, 'droite');
    // Rangée : Créer sans le Golem, impossible (il manque la Tête) : sauté.
    expect(g.pending).toEqual({ type: 'monstres' });
    g.activate(golem.id);
    expect(g.pending?.type).toBe('creer');
    g.build(target.id, [pay.id]);
    expect(g.tableau.map((m) => m.card.id)).toContain(target.id);
    expect(g.graveyard.map((c) => c.id)).toContain(pay.id);
  });

  it('Effrayer : l’équipe est épuisée, pas bloquée sous l’enfant ; une Goule activée est épuisée, donne son bonus sans effrayer', () => {
    const goule = card('triangle', { kind: 'envoyer', fear: 1 });
    const a = card('rond', undefined, { fear: 1 });
    const b = card('carre', undefined, { fear: 1 });
    const child: Child = { id: 700, name: 'k', kind: 'gourmand', fear: 3, points: 3 };
    const played = card('triangle');
    const g = setup({ river: [card('croix'), card('croix'), card('croix')], hand: [played], tableau: [goule, a, b], kids: [child] });
    g.play(played.id, 'droite');
    // Rangée : Effrayer sans bonus (Frayeur 2 au mieux sans la Goule) : on passe.
    expect(g.pending).toEqual({ type: 'envoyer' });
    g.skip();
    g.activate(goule.id);
    expect(g.monster(goule.id)!.exhausted).toBe(true);
    expect(g.whyNotSend(child.id, [goule.id, a.id])).toMatch(/ne part pas|épuisé/);
    expect(g.teamFear([a.id, b.id])).toBe(3);
    g.send(child.id, [a.id, b.id]);
    expect(g.me.children.map((k) => k.id)).toEqual([child.id]);
    expect(g.tableau.every((m) => m.exhausted)).toBe(true);
    expect(g.tableau).toHaveLength(3);
  });

  it('passif « +1 par monstre de cette famille » dans l’équipe', () => {
    const pleureuse = card('triangle', { kind: 'envoyer', fear: 0, each: 'rond', passive: true });
    const a = card('rond');
    const b = card('rond');
    const played = card('triangle');
    const g = setup({ river: [card('croix'), card('croix'), card('croix')], hand: [played], tableau: [pleureuse, a, b], kids: [{ id: 701, name: 'k', kind: 'menteur', fear: 4, points: 4 }] });
    g.play(played.id, 'droite');
    expect(g.pending?.type).toBe('envoyer');
    expect(g.teamFear([a.id, b.id])).toBe(4);
  });

  it('Repos : la rangée réactive 1 monstre ; un Dormeur activé en réactive un de sa famille ; une seule activation par tour', () => {
    const marmotte = card('croix', { kind: 'reactive', family: 'carre' });
    const liche = card('croix', { kind: 'reactive' });
    const g1 = card('carre');
    const g2 = card('carre');
    const played = card('croix');
    const g = setup({ river: [card('triangle'), card('triangle'), card('triangle')], hand: [played], tableau: [marmotte, liche, g1, g2], tired: true });
    g.play(played.id, 'droite');
    expect(g.pending).toEqual({ type: 'reactive', slots: [null] });
    g.reactivate(marmotte.id);
    expect(g.pending).toEqual({ type: 'monstres' });
    g.activate(marmotte.id);
    expect(g.pending).toEqual({ type: 'reactive', slots: ['carre'] });
    expect(() => g.reactivate(liche.id)).toThrow();
    g.reactivate(g1.id);
    // La Marmotte a servi ce tour : même prête, elle ne s'active plus.
    g.monster(marmotte.id)!.exhausted = false;
    expect(g.activable().map((m) => m.card.id)).not.toContain(marmotte.id);
  });

  it('repos simple : au lieu de poser, tous les monstres redeviennent prêts et on pioche 1', () => {
    const g = setup({ river: [card('rond'), card('rond'), card('rond')], hand: [card('rond')], tableau: [card('rond'), card('triangle')], tired: true });
    const river = g.river.map((c) => c.id);
    g.pass();
    expect(g.tableau.every((m) => !m.exhausted)).toBe(true);
    expect(g.river.map((c) => c.id)).toEqual(river);
    expect(g.hand).toHaveLength(2);
  });

  it('fin de la file : 4 cartes, on en reprend 1 (pas celle qu’on vient de poser), elle revient à 3', () => {
    const [x, y, z] = [card('croix'), card('croix'), card('croix')];
    const played = card('croix');
    const g = setup({ river: [x, y, z], hand: [played] });
    g.play(played.id, 'droite');
    expect(g.pending).toEqual({ type: 'prendre' });
    expect(g.river.map((c) => c.id)).toEqual([x.id, y.id, z.id, played.id]);
    expect(() => g.take(played.id)).toThrow();
    expect(() => g.skip()).toThrow();
    g.take(y.id);
    expect(g.river.map((c) => c.id)).toEqual([x.id, z.id, played.id]);
    expect(g.pending).toEqual({ type: 'jouer' });
  });

  it('bonus ⚡ d’un enfant : immédiat, avant la suite', () => {
    const a = card('carre', undefined, { fear: 2 });
    const child: Child = { id: 702, name: 'k', kind: 'vandale', fear: 2, points: 1, bonus: { kind: 'pioche', cards: 1 } };
    const played = card('triangle');
    const g = setup({ river: [card('croix'), card('croix'), card('croix')], hand: [played], tableau: [a], kids: [child] });
    g.play(played.id, 'droite');
    g.send(child.id, [a.id]);
    expect(g.pending).toEqual({ type: 'piocher', left: 1, needs: [] });
  });

  it('limite de main : on défausse en fin de tour', () => {
    const hand = Array.from({ length: 10 }, () => card('croix'));
    const g = setup({ river: [card('croix'), card('croix'), card('croix')], hand });
    g.pass();
    expect(g.pending).toEqual({ type: 'defausse', count: 1 });
    g.discard([hand[0].id]);
    expect(g.hand).toHaveLength(BASE.handLimit);
  });

  it('coût en enfant : on rend l’enfant qui rapporte le moins', () => {
    const big = card('triangle', undefined, { cost: ['corps'], kids: 1 });
    const pay = card('rond', undefined, { cost: ['main'], back: ['corps'] });
    const played = card('carre');
    const g = setup({ river: [card('croix'), card('croix'), card('croix')], hand: [big, pay, played] });
    g.me.children = [
      { id: 710, name: 'a', kind: 'gourmand', fear: 1, points: 1 },
      { id: 711, name: 'b', kind: 'gourmand', fear: 3, points: 3 },
    ];
    g.play(played.id, 'droite');
    g.build(big.id, [pay.id]);
    expect(g.me.children.map((k) => k.id)).toEqual([711]);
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

  it('fin : 3 enfants d’une sorte ; le tour de table se termine', () => {
    const g = new Game(5, ['A', 'B']);
    g.players[0].children = [0, 1, 2].map((i) => ({ id: 720 + i, name: 'k', kind: 'menteur' as const, fear: 1, points: 1 }));
    g.pass();
    expect(g.endReason).toMatch(/menteurs/);
    expect(g.over).toBe(false);
    g.pass();
    expect(g.over).toBe(true);
  });

  it('fin déclenchée par le dernier joueur : personne ne rejoue', () => {
    const g = new Game(5, ['A', 'B']);
    g.pass();
    g.players[1].children = CHILD_KINDS.map((kind, i) => ({ id: 730 + i, name: 'k', kind, fear: 1, points: 1 }));
    g.pass();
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
    spy('play', (id: number, side?: Side) => ({ t: 'play', id, side }));
    spy('pass', () => ({ t: 'pass' }));
    spy('activate', (id: number) => ({ t: 'activate', id }));
    spy('draw', (from: 'pioche' | 'riviere' | 'cimetiere', id?: number) => ({ t: 'draw', from, id }));
    spy('send', (child: number, ids: number[]) => ({ t: 'send', child, ids }));
    spy('discard', (ids: number[]) => ({ t: 'discard', ids }));
    spy('build', (id: number, pay?: number[]) => ({ t: 'build', id, pay }));
    spy('keep', (ids: number[]) => ({ t: 'keep', ids }));
    spy('reactivate', (id: number) => ({ t: 'reactivate', id }));
    spy('take', (id: number) => ({ t: 'take', id }));
    spy('skip', () => ({ t: 'skip' }));
    for (let i = 0; i < 400 && !a.over; i++) botTurn(a);
    const b = new Game(77, names);
    for (const cmd of log) apply(b, cmd);
    expect(JSON.stringify({ p: b.players, d: b.deck, r: b.river, k: b.kidRiver })).toBe(
      JSON.stringify({ p: a.players, d: a.deck, r: a.river, k: a.kidRiver }),
    );
    expect(a.over).toBe(true);
  });

  it('le bot termine des parties (1 à 3 joueurs) sans perdre de carte', () => {
    for (let seed = 1; seed <= 45; seed++) {
      const g = new Game(seed, Array.from({ length: 1 + (seed % 3) }, (_, i) => `P${i}`));
      let guard = 0;
      while (!g.over && guard++ < 600) {
        botTurn(g);
        expect(g.totalCards).toBe(80);
      }
      expect(g.over, `graine ${seed}`).toBe(true);
      expect(g.endReason).not.toBe('');
    }
  }, 60_000);
});
