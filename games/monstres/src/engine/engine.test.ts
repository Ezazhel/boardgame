import { describe, expect, it } from 'vitest';
import { botTurn } from './bot.ts';
import { apply, type Command } from './commands.ts';
import { buildChildren, buildDeck, fearOf } from './cards.ts';
import { BASE, Game, SETUP } from './game.ts';
import { findPayment, rulesFrom } from './payment.ts';
import { FAMILIES, FAMILY_ACTION, effectAction, type Card, type Child, type Effect, type Material, CHILD_KINDS } from './types.ts';

const res = (id: number, ...back: Material[]): Card => ({
  id,
  name: `r${id}`,
  family: 'rond',
  cost: [],
  fear: 1,
  points: 0,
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
      const n = (k: number) => deck.filter((c) => c.family === f && c.cost.length + (c.famCost ? 1 : 0) === k).length;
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

  it('passifs ∞ (hors gain de morceau) : 4 convertisseurs à 2 par famille (Goules : améliorer une famille), + 2 « pioche après création » chez les Golems, + 3 grandes Goules', () => {
    const deck = buildDeck();
    const passive = (f: string) => deck.filter((c) => c.family === f && c.effect.passive && c.effect.kind !== 'gain');
    expect(passive('rond')).toHaveLength(4);
    expect(passive('croix')).toHaveLength(4);
    expect(passive('carre')).toHaveLength(6);
    expect(passive('triangle')).toHaveLength(7);
    for (const f of FAMILIES) expect(passive(f).filter((c) => c.cost.length === 2), f).toHaveLength(4);
  });

  it('points des monstres : 1 par morceau, −1 passif, +1 sans effet, +2 famille précise, −1 joker ; ils comptent au score', () => {
    const deck = buildDeck();
    const byName = (n: string) => deck.find((c) => c.name === n)!;
    expect(byName('Asticot').points).toBe(1);
    expect(byName('Boulon').points).toBe(0);
    expect(byName('Roi des Rats').points).toBe(4);
    expect(byName('Béhémoth').points).toBe(3);
    expect(byName('Mille-Poches').points).toBe(4);
    for (const c of deck) expect(c.points, c.name).toBeGreaterThanOrEqual(0);
    const g = new Game(1, ['A']);
    const before = g.scoreOf(0);
    g.players[0].tableau.push({ card: deck.find((c) => c.points === 3)!, exhausted: false });
    expect(g.scoreOf(0)).toBe(before + 3);
  });

  it('sans effet : au moins un par famille à 2, 3 et 4, sans Frayeur en plus ; aucun bonus de Frayeur actif', () => {
    const deck = buildDeck();
    for (const f of FAMILIES) {
      const plain = deck.filter((c) => c.family === f && c.effect.kind === 'aucun');
      for (const n of [2, 3, 4]) expect(plain.some((c) => c.cost.length === n), `${f} ${n}`).toBe(true);
      for (const c of plain) expect(c.fear, c.name).toBe(fearOf(c));
    }
    expect(deck.filter((c) => c.effect.kind === 'envoyer' && !c.effect.passive && c.effect.fear > 0)).toHaveLength(0);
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
      const size = c.cost.length + (c.famCost ? 1 : 0);
      expect(c.cost.filter((m) => m === 'any').length, c.name).toBe(size >= 3 ? 1 : 0);
    }
  });

  it('Dormeurs : pioche ou réactivation ; précis à 1-2, au choix à 3-4', () => {
    for (const c of buildDeck().filter((c) => c.family === 'croix' && !c.effect.passive)) {
      const e = c.effect;
      const strong = c.cost.length + (c.famCost ? 1 : 0) >= 3;
      if (e.kind === 'rest') expect(!e.plus, c.name).toBe(strong);
      else if (e.kind === 'reactive') expect(!e.family, c.name).toBe(strong);
      else if (e.kind !== 'aucun') throw new Error(c.name);
    }
  });

  it('un seul pouvoir : actif, la version renforcée de l’action de sa famille ; passif, un convertisseur', () => {
    for (const c of buildDeck()) {
      // Passifs : convertisseurs (Créer, toute famille), ou le passif de sa famille (+1 Frayeur par famille, pioche après création).
      if (c.effect.passive && c.effect.kind === 'substitute') expect(c.effect.to, c.name).toBe('*');
      // « Gagner 1 morceau » (Créer) : sur les Golems et quelques Charognards.
      else if (c.effect.kind === 'gain') expect(['carre', 'rond'], c.name).toContain(c.family);
      else if (c.effect.kind !== 'aucun') expect(effectAction(c.effect), c.name).toBe(FAMILY_ACTION[c.family]);
    }
  });

  it('convertisseurs : 12, tous à 2, un morceau précis ; plus 7 « famille +1 Frayeur » et 2 « pioche après création »', () => {
    const deck = buildDeck();
    const conv = deck.filter((c) => c.effect.passive && c.effect.kind === 'substitute');
    expect(conv).toHaveLength(12);
    for (const c of conv) expect((c.effect as { from: string }).from !== '*' && c.cost.length === 2, c.name).toBe(true);
    expect(deck.filter((c) => c.effect.passive && c.effect.kind === 'envoyer')).toHaveLength(7);
    expect(deck.filter((c) => c.effect.passive && c.effect.kind === 'buildDraw')).toHaveLength(2);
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

  it('convertisseur : une fois par création ; on peut en cumuler', () => {
    const one = rulesFrom([{ kind: 'substitute', from: 'main', to: '*' }]);
    expect(findPayment(['corps'], [res(1, 'main')], one)?.used).toHaveLength(1);
    // Un seul convertisseur ne paie pas deux morceaux.
    expect(findPayment(['corps', 'tete'], [res(1, 'main'), res(2, 'main')], one)).toBeNull();
    const two = rulesFrom([
      { kind: 'substitute', from: 'main', to: '*' },
      { kind: 'substitute', from: '*', to: '*' },
    ]);
    expect(findPayment(['corps', 'tete'], [res(1, 'main'), res(2, 'pied')], two)?.used).toHaveLength(2);
  });

  it('gagner un morceau : au choix, ou précis (qui paie aussi un joker)', () => {
    const p = findPayment(['corps', 'tete'], [res(1, 'corps')], rulesFrom([{ kind: 'gain', material: '*' }]));
    expect(p?.gained).toEqual(['tete']);
    expect(p?.used).toHaveLength(1);
    const q = findPayment(['corps', 'any'], [res(1, 'corps')], rulesFrom([{ kind: 'gain', material: 'tete' }]));
    expect(q?.gained).toEqual(['any']);
    expect(findPayment(['corps', 'main'], [res(1, 'corps')], rulesFrom([{ kind: 'gain', material: 'tete' }]))).toBeNull();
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
  it('enfants : Frayeur à atteindre 1/2/3/4 = 4/12/12/8, et chaque ville en a 1/3/3/2', () => {
    const kids = buildChildren();
    expect([1, 2, 3, 4].map((f) => kids.filter((k) => k.fear === f).length)).toEqual([4, 12, 12, 8]);
    for (const kind of CHILD_KINDS) expect([1, 2, 3, 4].map((f) => kids.filter((k) => k.kind === kind && k.fear === f).length), kind).toEqual([1, 3, 3, 2]);
  });

  it('36 enfants ; points = Frayeur, +1 avec une phobie, −1 avec un bonus ⚡ ; à 4 : 7 points, 5 avec un bonus', () => {
    const kids = buildChildren();
    expect(kids).toHaveLength(36);
    for (const k of kids) {
      expect(k.fear).toBeGreaterThanOrEqual(1);
      expect(k.fear).toBeLessThanOrEqual(4);
      expect(k.phobia, k.name).toBeDefined(); // chacun demande une famille
      if (k.fear === 4) expect(k.points, k.name).toBe(k.bonus ? 5 : 7);
      else expect(k.points).toBe(Math.max(1, k.fear + 1 - (k.bonus ? 1 : 0)));
    }
    // 9 enfants par famille, autant de chaque à chaque Frayeur.
    for (const f of FAMILIES)
      expect([1, 2, 3, 4].map((n) => kids.filter((k) => k.phobia === f && k.fear === n).length)).toEqual([1, 3, 3, 2]);
    expect(kids.filter((k) => k.bonus)).toHaveLength(12);
    expect(new Set(kids.map((k) => k.bonus?.kind).filter(Boolean)).size).toBe(4);
  });

  it('Frayeur des monstres : 1 (coût 1 à 3), 2 (coût 4, carte de famille comprise) — le joker coûte 1 Frayeur', () => {
    for (const c of deck) {
      const size = c.cost.length + (c.famCost ? 1 : 0);
      expect(c.fear, c.name).toBe(size === 4 ? 2 : 1);
    }
  });

  it('4 villes d’enfants, 9 de chaque, Frayeurs réparties', () => {
    const kids = buildChildren();
    for (const k of CHILD_KINDS) {
      const of = kids.filter((c) => c.kind === k);
      expect(of).toHaveLength(9);
      expect(new Set(of.map((c) => c.phobia)).size).toBe(4);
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
  points: 0,
  effect,
  back: [(['corps', 'tete', 'main', 'pied'] as const)[nextId % 4]],
  ...o,
});
const mon = (c: Card, exhausted = false) => ({ card: c, exhausted });

/** Une partie solo avec une rivière, une main, des monstres et des enfants choisis. */
/** Avance d'un pas : garde les premières cartes regardées, pioche sur la pioche, sinon passe. */
const adv = (g: Game) => {
  const p = g.pending;
  if (p?.type === 'regard') g.keep(p.cards.slice(0, p.keep).map((c) => c.id));
  else if (p?.type === 'piocher' && p.left > 0) g.draw('pioche');
  else g.skip();
};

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

  /** Termine le tour (défausse de limite de main, puis « Fin de tour »). */
  const endTurn = (g: Game) => {
    const p = g.pending;
    if (p?.type === 'defausse') g.discard(g.hand.slice(0, p.count).map((c) => c.id));
    g.endTurn();
  };

  it('on pose à droite ; la rangée se joue de gauche à droite ; en fin de tour la plus à gauche va au cimetière', () => {
    const [x, y, z] = [card('carre'), card('croix'), card('triangle')];
    const played = card('rond');
    const g = setup({ river: [x, y, z], hand: [played] });
    g.graveyard = [];
    g.play(played.id);
    expect(g.steps.map((s) => s.action)).toEqual(['creer', 'repos', 'envoyer', 'piocher']);
    while (g.pending?.type !== 'fin') adv(g);
    expect(g.river.map((c) => c.id)).toEqual([y.id, z.id, played.id]);
    expect(g.graveyard[g.graveyard.length - 1].id).toBe(x.id);
    g.endTurn();
    expect(g.pending).toEqual({ type: 'jouer' });
  });

  it('rivière bouchée (3 cartes de la même famille, ou du même morceau) : elle part au cimetière, 3 nouvelles', () => {
    const [x, y, z] = [card('rond'), card('croix'), card('croix')];
    const played = card('croix');
    const g = setup({ river: [x, y, z], hand: [played] });
    g.graveyard = [];
    g.play(played.id);
    while (g.pending?.type !== 'fin') adv(g);
    expect(g.river.map((c) => c.id)).not.toContain(y.id);
    expect(g.graveyard.map((c) => c.id)).toEqual(expect.arrayContaining([x.id, y.id, z.id, played.id]));
    expect(g.river).toHaveLength(3);
    expect(g.riverClogged()).toBe(false);
    const same = setup({ river: [card('rond', undefined, { back: ['main'] }), card('carre', undefined, { back: ['main'] }), card('croix', undefined, { back: ['main'] })] });
    expect(same.riverClogged()).toBe(true);
  });

  it('la rangée d’abord, puis ses monstres en ligne, de gauche à droite, sans exigence de famille dans la rangée', () => {
    const rat = card('rond', { kind: 'piocher', cards: 1 });
    const corbeau = card('rond', { kind: 'piocher', cards: 1, passive: true });
    const rat2 = card('rond', { kind: 'piocher', cards: 1 });
    const played = card('carre');
    const g = setup({ river: [card('croix'), card('triangle'), card('carre')], hand: [played], tableau: [rat, corbeau, rat2] });
    g.play(played.id);
    // Rien d'utile dans la rangée (pas d'enfant atteignable, rien à créer, la pioche du ✚ passée) : la ligne de monstres.
    while (g.pending?.type === 'envoyer' || g.pending?.type === 'reactive') adv(g);
    expect(g.pending).toEqual({ type: 'monstre', id: rat.id });
    expect(() => g.activate(rat2.id)).toThrow();
    g.activate(rat.id);
    // Activer n'épuise plus.
    expect(g.monster(rat.id)!.exhausted).toBe(false);
    g.draw('pioche');
    // Le passif est sauté : on arrive au 3e.
    expect(g.pending).toEqual({ type: 'monstre', id: rat2.id });
    g.skip();
    expect(g.pending).toEqual({ type: 'fin' });
  });

  it('Pioche précise d’un monstre : 1 carte visible de la rivière qui donne ce morceau, jamais la carte posée', () => {
    const pie = card('rond', { kind: 'piocher', cards: 0, plus: 'main' });
    const played = card('rond', undefined, { back: ['main'] });
    const target = card('croix', undefined, { back: ['main'] });
    const g = setup({ river: [card('carre'), target, card('carre', undefined, { back: ['pied'] })], hand: [played], tableau: [pie] });
    g.graveyard = [];
    g.play(played.id);
    while (g.pending?.type !== 'monstre') adv(g);
    expect(g.pending).toEqual({ type: 'monstre', id: pie.id });
    g.activate(pie.id);
    expect(g.pending).toEqual({ type: 'piocher', left: 0, needs: ['main'] });
    expect(() => g.draw('riviere', played.id)).toThrow();
    g.draw('riviere', target.id);
    expect(g.hand.map((c) => c.id)).toContain(target.id);
    // Une carte prise : en fin de tour on complète la rivière par la droite.
    expect(g.river).toHaveLength(3);
  });

  it('un convertisseur ∞ sert à chaque Créer, quelle que soit sa famille', () => {
    const corbeau = card('rond', { kind: 'substitute', from: 'main', to: '*', passive: true });
    const target = card('triangle', undefined, { cost: ['tete'] });
    const pay = card('croix', undefined, { cost: ['corps'], back: ['main'] });
    const played = card('carre');
    const g = setup({ river: [card('croix'), card('triangle'), card('rond')], hand: [target, pay, played], tableau: [corbeau] });
    g.play(played.id);
    while (g.pending?.type !== 'creer') adv(g);
    expect(g.buildOptions().map((o) => o.card.id)).toContain(target.id);
    g.build(target.id, [pay.id]);
    expect(g.tableau.map((m) => m.card.id)).toContain(target.id);
  });

  it('Créer : un Golem ∞ fait gagner son morceau à chaque création, même la 2e du tour', () => {
    const golem = card('carre', { kind: 'gain', material: 'tete', passive: true });
    const t1 = card('triangle', undefined, { cost: ['corps', 'tete'], back: ['pied'] });
    const t2 = card('triangle', undefined, { cost: ['corps', 'tete'], back: ['pied'] });
    const p1 = card('rond', undefined, { cost: ['main'], back: ['corps'] });
    const p2 = card('rond', undefined, { cost: ['main'], back: ['corps'] });
    const played = card('carre', undefined, { back: ['main'] });
    // Un monstre actif qui lance une 2e création (convertisseur actif).
    const conv = card('rond', { kind: 'substitute', from: 'pied', to: 'pied' });
    const g = setup({ river: [card('croix'), card('carre', undefined, { back: ['pied'] }), card('rond', undefined, { back: ['pied'] })], hand: [t1, t2, p1, p2, played], tableau: [golem, conv] });
    const pt = (): string | undefined => g.pending?.type;
    g.play(played.id);
    g.discount = [];
    while (pt() !== 'creer') adv(g);
    g.discount = [];
    g.build(t1.id, [p1.id]);
    while (pt() !== 'monstre' || (g.pending as { id: number }).id !== conv.id) adv(g);
    g.activate(conv.id);
    g.build(t2.id, [p2.id]);
    expect(g.tableau.map((m) => m.card.id)).toEqual([golem.id, conv.id, t1.id, t2.id]);
  });

  it('Goule ∞ : les monstres de sa famille ont +1 Frayeur, même quand elle n’est pas dans l’équipe', () => {
    const goule = card('triangle', { kind: 'envoyer', fear: 0, each: 'rond', passive: true });
    const r1 = card('rond', undefined, { fear: 1 });
    const r2 = card('rond', undefined, { fear: 1 });
    const c1 = card('carre', undefined, { fear: 1 });
    const g = setup({ river: [card('croix'), card('carre'), card('rond', undefined, { back: ['pied'] })], hand: [card('croix')], tableau: [goule, r1, r2, c1] });
    g.play(g.hand[0].id);
    g.action = 'envoyer';
    expect(g.teamFear([r1.id, r2.id, c1.id])).toBe(5);
  });

  it('un monstre épuisé perd son passif ∞, jusqu’à ce qu’il se redresse', () => {
    const conv = card('rond', { kind: 'substitute', from: 'main', to: '*', passive: true });
    const goule = card('triangle', { kind: 'envoyer', fear: 0, each: 'rond', passive: true });
    const golem = card('carre', { kind: 'buildDraw', passive: true });
    const g = setup({ river: [card('croix'), card('carre'), card('rond')], hand: [card('croix')], tableau: [conv, goule, golem] });
    expect(g.passives('creer')).toHaveLength(2);
    expect(g.passives('envoyer')).toHaveLength(1);
    // Face cachée, puis incliné face visible : pas de passif.
    for (const hidden of [true, false]) {
      for (const m of g.tableau) Object.assign(m, { exhausted: true, hidden });
      expect(g.passives('creer')).toEqual([]);
      expect(g.passives('envoyer')).toEqual([]);
    }
    g.monster(conv.id)!.exhausted = false;
    expect(g.passives('creer')).toEqual([conv.effect]);
  });

  it('une Goule ∞ qui part donne encore son bonus à cette équipe, puis le perd', () => {
    const goule = card('triangle', { kind: 'envoyer', fear: 0, each: 'rond', passive: true }, { fear: 1 });
    const a = card('rond', undefined, { fear: 1 });
    const b = card('rond', undefined, { fear: 1 });
    const kid: Child = { id: 705, name: 'k', kind: 'paris', fear: 3, points: 3 };
    const played = card('carre');
    const g = setup({ river: [card('triangle'), card('triangle'), card('carre')], hand: [played], tableau: [goule, a, b], kids: [kid] });
    g.play(played.id);
    expect(g.pending?.type).toBe('envoyer');
    g.send(kid.id, [goule.id, a.id]);
    g.action = 'envoyer';
    expect(g.teamFear([b.id])).toBe(1);
  });

  it('Effrayer épuise l’équipe, qui a servi pour le tour ; une Goule activée donne son bonus sans effrayer', () => {
    const goule = card('triangle', { kind: 'envoyer', fear: 1 });
    const a = card('rond', undefined, { fear: 1 });
    const b = card('carre', undefined, { fear: 1 });
    const c = card('rond', undefined, { fear: 1 });
    const k1: Child = { id: 700, name: 'k', kind: 'paris', fear: 3, points: 3 };
    const played = card('rond');
    const g = setup({ river: [card('croix'), card('carre'), card('carre', undefined, { back: ['pied'] })], hand: [played], tableau: [goule, a, b, c], kids: [k1] });
    g.play(played.id);
    while (g.pending?.type !== 'monstre') adv(g);
    g.activate(goule.id);
    expect(g.whyNotSend(k1.id, [goule.id, a.id])).toMatch(/ne part pas/);
    expect(g.teamFear([a.id, b.id])).toBe(3);
    g.send(k1.id, [a.id, b.id]);
    expect(g.monster(goule.id)!.exhausted).toBe(false);
    expect(g.monster(a.id)!.exhausted).toBe(true);
    // a et b ont servi ; c reste dans la ligne.
    expect(g.pending).toEqual({ type: 'monstre', id: c.id });
  });

  it('Repos : la rangée redresse 1 monstre ; un Dormeur activé en redresse un de sa famille', () => {
    const marmotte = card('croix', { kind: 'reactive', family: 'carre' });
    const g1 = card('carre');
    const g2 = card('carre');
    const played = card('croix');
    const g = setup({ river: [card('triangle'), card('rond'), card('carre')], hand: [played], tableau: [marmotte, g1, g2] });
    g.monster(g1.id)!.exhausted = true;
    g.monster(g2.id)!.exhausted = true;
    g.play(played.id);
    while (g.pending?.type !== 'reactive') adv(g);
    g.reactivate(g1.id);
    expect(g.monster(g2.id)!.exhausted).toBe(true);
    expect(g.pending).toEqual({ type: 'monstre', id: marmotte.id });
    g.activate(marmotte.id);
    expect(g.pending).toEqual({ type: 'reactive', slots: ['carre'] });
    g.reactivate(g2.id);
    expect(g.tableau.every((m) => !m.exhausted)).toBe(true);
  });

  it('fin de tour : le joueur pioche 2 ; main vide : il passe', () => {
    const played = card('triangle', undefined, { back: ['pied'] });
    const g = setup({ river: [card('triangle'), card('carre', undefined, { back: ['main'] }), card('carre', undefined, { back: ['tete'] })], hand: [played] });
    g.graveyard = [];
    g.play(played.id);
    while (g.pending?.type !== 'fin') adv(g);
    expect(g.hand).toHaveLength(BASE.endDraw);
    g.endTurn();
    const e = setup({ river: [card('rond'), card('carre'), card('croix')], hand: [] });
    expect(() => e.play(1)).toThrow();
    e.pass();
    expect(e.hand).toHaveLength(BASE.endDraw);
    expect(e.pending).toEqual({ type: 'fin' });
    const full = setup({ river: [card('rond'), card('carre'), card('croix')], hand: [card('rond')] });
    expect(() => full.pass()).toThrow();
  });

  it('bonus ⚡ d’un enfant : immédiat, avant ses monstres', () => {
    const a = card('carre', undefined, { fear: 2 });
    const child: Child = { id: 702, name: 'k', kind: 'quebec', fear: 2, points: 1, bonus: { kind: 'pioche', cards: 1 } };
    const played = card('triangle');
    const g = setup({ river: [card('croix'), card('rond'), card('carre')], hand: [played], tableau: [a], kids: [child] });
    g.play(played.id);
    while (g.pending?.type !== 'envoyer') adv(g);
    g.send(child.id, [a.id]);
    expect(g.pending).toEqual({ type: 'piocher', left: 1, needs: [] });
  });

  it('rangée ■ : Créer avec le morceau qu’offre la carte Golem en moins', () => {
    const golem = card('carre', undefined, { back: ['tete'] });
    const target = card('rond', undefined, { cost: ['tete', 'corps'] });
    const corps = card('croix', undefined, { back: ['corps'] });
    const played = card('rond', undefined, { back: ['pied'] });
    const g = setup({ river: [golem, card('triangle', undefined, { back: ['main'] }), card('triangle', undefined, { back: ['pied'] })], hand: [played, target, corps] });
    g.graveyard = [];
    g.play(played.id);
    while (g.pending?.type !== 'creer') adv(g);
    expect(g.discount).toEqual(['tete']);
    // La Tête est offerte : le Corps seul suffit.
    g.build(target.id, [corps.id]);
    expect(g.tableau.map((m) => m.card.id)).toEqual([target.id]);
    expect(g.discount).toEqual([]);
  });

  it('la rangée se joue carte par carte, de gauche à droite, sans renfort : deux ▲ = deux Effrayer', () => {
    const [a, b] = [card('carre', undefined, { fear: 1 }), card('carre', undefined, { fear: 1 })];
    const kid = (id: number): Child => ({ id, name: 'k', kind: 'quebec', fear: 1, points: 1 });
    const played = card('triangle', undefined, { back: ['pied'] });
    const river = [card('triangle'), card('rond'), card('carre', undefined, { back: ['main'] })];
    const g = setup({ river, hand: [played], tableau: [a, b], kids: [kid(703), kid(704)] });
    g.graveyard = [];
    g.play(played.id);
    expect(g.steps.map((s) => s.cardId)).toEqual([...river, played].map((c) => c.id));
    expect(g.steps.map((s) => s.action)).toEqual(['envoyer', 'piocher', 'creer', 'envoyer']);
    expect(g.teamFear([a.id])).toBe(1);
    g.send(703, [a.id]);
    while (g.pending?.type !== 'envoyer') adv(g);
    g.send(704, [b.id]);
    expect(g.me.children).toHaveLength(2);
  });

  it('✚ avant ▲ dans la ligne : on redresse un monstre, puis on effraie avec lui', () => {
    const a = card('carre', undefined, { fear: 1 });
    const child: Child = { id: 705, name: 'k', kind: 'quebec', fear: 1, points: 1 };
    const played = card('triangle');
    const g = setup({ river: [card('rond'), card('carre'), card('croix')], hand: [played], tableau: [a], kids: [child] });
    g.tableau[0].exhausted = true;
    g.pending = { type: 'jouer' };
    g.play(played.id);
    const at = () => (g.pending as { type: string } | null)?.type;
    while (at() !== 'reactive') adv(g);
    g.reactivate(a.id);
    while (at() !== 'envoyer') adv(g);
    g.send(child.id, [a.id]);
    expect(g.me.children).toHaveLength(1);
  });

  it('rangée ✚ : pioche 1 ou réactive 1, au choix', () => {
    const tired = card('rond');
    const mk = () => setup({ river: [card('rond'), card('triangle'), card('carre')], hand: [card('croix', undefined, { back: ['pied'] })], tableau: [tired], tired: true });
    // Réactiver.
    let g = mk();
    g.graveyard = [];
    g.play(g.hand[0].id);
    while (g.pending?.type !== 'reactive') adv(g);
    const before = g.hand.length;
    g.reactivate(tired.id);
    expect(g.monster(tired.id)!.exhausted).toBe(false);
    // Pas de pioche : seulement les cartes de la fin du tour.
    while ((g.pending as { type: string } | null)?.type !== 'fin') g.skip();
    expect(g.hand.length).toBe(before + BASE.endDraw);
    // Ou piocher 1 : le monstre reste épuisé.
    g = mk();
    g.graveyard = [];
    g.play(g.hand[0].id);
    while (g.pending?.type !== 'reactive') adv(g);
    const n = g.hand.length;
    g.draw('pioche');
    expect(g.pending?.type).not.toBe('reactive');
    while ((g.pending as { type: string } | null)?.type !== 'fin') g.skip();
    expect(g.hand.length).toBe(n + 1 + BASE.endDraw);
    expect(g.monster(tired.id)!.exhausted).toBe(true);
  });

  it('épuisement d’un tour : face cachée, puis inclinée face visible, puis redressée ; le ✚ ne redresse que les visibles', () => {
    const a = card('carre', undefined, { fear: 2 });
    const child: Child = { id: 704, name: 'k', kind: 'quebec', fear: 2, points: 1 };
    const g = new Game(3, ['A', 'B']);
    g.me.tableau = [{ card: a, exhausted: false }];
    g.kidRiver = [child];
    const goule = g.hand.find((c) => c.family === 'triangle') ?? card('triangle');
    if (!g.hand.includes(goule)) g.me.hand.push(goule);
    g.play(goule.id);
    while (g.pending?.type !== 'envoyer') adv(g);
    g.send(child.id, [a.id]);
    const ma = g.players[0].tableau[0];
    expect([ma.exhausted, ma.hidden]).toEqual([true, true]);
    const end = () => {
      while (g.pending?.type !== 'fin' && g.pending?.type !== 'defausse') adv(g);
      if (g.pending?.type === 'defausse') g.discard(g.hand.slice(0, g.pending.count).map((c) => c.id));
      g.endTurn();
    };
    const other = () => {
      g.play(g.hand[0].id);
      end();
    };
    end();
    other();
    // Début de son tour suivant : face visible, toujours inclinée.
    expect([ma.exhausted, ma.hidden]).toEqual([true, false]);
    g.play(g.hand[0].id);
    end();
    other();
    // Le tour d'après : redressée.
    expect(ma.exhausted).toBe(false);
  });

  it('le ✚ ne redresse pas un monstre face cachée', () => {
    const t = card('rond');
    const g = setup({ river: [card('rond'), card('triangle'), card('carre')], hand: [card('croix', undefined, { back: ['pied'] })], tableau: [t] });
    g.me.tableau[0].exhausted = true;
    g.me.tableau[0].hidden = true;
    g.graveyard = [];
    g.play(g.hand[0].id);
    while (g.pending?.type !== 'reactive') adv(g);
    expect(g.canReactivate(t.id)).toBe(false);
    expect(() => g.reactivate(t.id)).toThrow();
  });

  it('rangée ● : regarde 2, garde 1 (l’autre au cimetière)', () => {
    const played = card('rond');
    const g = setup({ river: [card('triangle'), card('triangle'), card('carre')], hand: [played] });
    g.graveyard = [];
    g.play(played.id);
    while (g.pending?.type !== 'regard') adv(g);
    const p = g.pending as { type: 'regard'; cards: Card[]; keep: number };
    expect(p.cards).toHaveLength(2);
    expect(p.keep).toBe(1);
    const [kept, left] = p.cards;
    g.keep([kept.id]);
    expect(g.hand.map((c) => c.id)).toContain(kept.id);
    expect(g.graveyard.map((c) => c.id)).toContain(left.id);
  });

  it('limite de main : on défausse avant la fin de tour', () => {
    const hand = Array.from({ length: 11 }, () => card('croix'));
    const g = setup({ river: [card('triangle'), card('triangle', undefined, { back: ['main'] }), card('carre', undefined, { back: ['main'] })], hand });
    g.play(hand[10].id);
    while (g.pending?.type !== 'defausse') adv(g);
    expect(g.pending).toEqual({ type: 'defausse', count: 2 });
    g.discard([hand[0].id, hand[1].id]);
    expect(g.hand).toHaveLength(BASE.handLimit);
    expect(g.pending).toEqual({ type: 'fin' });
  });

  it('coût en famille : il faut aussi sacrifier une carte de cette famille', () => {
    const big = card('triangle', undefined, { cost: ['corps'], famCost: 'croix' });
    const pay = card('rond', undefined, { cost: ['main'], back: ['corps'] });
    const croix = card('croix', undefined, { back: ['pied'] });
    const played = card('carre', undefined, { back: ['main'] });
    const g = setup({ river: [card('croix'), card('rond'), card('triangle')], hand: [big, pay, played] });
    g.play(played.id);
    while (g.pending?.type !== 'creer' && g.pending?.type !== 'monstre' && g.pending?.type !== 'fin') adv(g);
    // Sans carte ✚ en main : pas constructible.
    expect(g.buildOptions().map((o) => o.card.id)).not.toContain(big.id);
    g.me.hand.push(croix);
    expect(g.payWith(big, [pay.id])).toBeNull();
    g.build(big.id, [pay.id, croix.id]);
    expect(g.graveyard.map((c) => c.id)).toEqual(expect.arrayContaining([pay.id, croix.id]));
  });

  it('un monstre sans effet ne s’active pas', () => {
    const plain = card('rond', { kind: 'aucun' }, { fear: 2 });
    const played = card('rond');
    const g = setup({ river: [card('croix'), card('carre'), card('carre')], hand: [played], tableau: [plain] });
    g.play(played.id);
    while (g.pending?.type !== 'fin') adv(g);
    expect(g.log.some((l) => l.includes(`Active ${plain.name}`))).toBe(false);
  });

  it('fin : 10 monstres dans son équipe ; 3 enfants d’une ville ne suffisent plus ; on finit la manche', () => {
    const g = new Game(5, ['A', 'B']);
    g.players[0].children = [0, 1, 2].map((i) => ({ id: 720 + i, name: 'k', kind: 'tokyo' as const, fear: 1, points: 1 }));
    expect(g.collectionEnd(0)).toBeNull();
    g.players[0].tableau = Array.from({ length: SETUP.monstersToEnd }, () => mon(card('rond')));
    const rest = () => {
      g.play(g.hand[0].id);
      while (g.pending?.type !== 'fin' && g.pending?.type !== 'defausse') {
        const p = g.pending!;
        if (p.type === 'regard') g.keep(p.cards.slice(0, p.keep).map((c) => c.id));
        else g.skip();
      }
      endTurn(g);
    };
    rest();
    expect(g.endReason).toMatch(/10 monstres/);
    expect(g.over).toBe(false);
    rest();
    expect(g.over).toBe(true);
  });

  it('fin déclenchée par le dernier joueur : personne ne rejoue', () => {
    const g = new Game(5, ['A', 'B']);
    const rest = () => {
      g.play(g.hand[0].id);
      while (g.pending?.type !== 'fin' && g.pending?.type !== 'defausse') {
        const p = g.pending!;
        if (p.type === 'regard') g.keep(p.cards.slice(0, p.keep).map((c) => c.id));
        else g.skip();
      }
      endTurn(g);
    };
    rest();
    g.players[1].children = CHILD_KINDS.map((kind, i) => ({ id: 730 + i, name: 'k', kind, fear: 1, points: 1 }));
    rest();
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
    spy('play', (id: number) => ({ t: 'play', id }));
    spy('pass', () => ({ t: 'pass' }));
    spy('activate', (id: number) => ({ t: 'activate', id }));
    spy('draw', (from: 'pioche' | 'riviere' | 'cimetiere', id?: number) => ({ t: 'draw', from, id }));
    spy('send', (child: number, ids: number[]) => ({ t: 'send', child, ids }));
    spy('discard', (ids: number[]) => ({ t: 'discard', ids }));
    spy('build', (id: number, pay?: number[]) => ({ t: 'build', id, pay }));
    spy('keep', (ids: number[]) => ({ t: 'keep', ids }));
    spy('reactivate', (id: number) => ({ t: 'reactivate', id }));
    spy('skip', (all?: boolean) => ({ t: 'skip', all }));
    spy('endTurn', () => ({ t: 'end' }));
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
