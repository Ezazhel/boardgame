import { describe, expect, it } from 'vitest';
import { botCommand } from './bot.ts';
import { apply } from './commands.ts';
import { Game, ROOMS, DOOR, neighbors, type Variants } from './game.ts';
import { makeRng } from './rng.ts';
import { FAMILIES, PASSIONS, passionOf, MOOD_MIN, MOOD_TOP, MOOD_VALUES, CLIENTS, moodValue } from './tiles.ts';

/** Premier client répondant au critère. */
const find = (f: (t: (typeof CLIENTS)[number]) => boolean) => CLIENTS.find(f)!.id;

/** Une partie à 2 où le joueur actif a exactement ces clients en main. */
function withHand(ids: number[], rules: Partial<Variants> = {}) {
  // Les tests de mécanique posent n'importe où : on coupe la règle « pose à côté ».
  const g = new Game(1, ['A', 'B'], { poseAdjacente: false, ...rules });
  g.circle = ['humain', 'loup', 'sorciere', 'squelette'];
  g.player.hand = [...ids];
  g.bag = g.bag.filter((id) => !ids.includes(id));
  return g;
}

describe('les clients', () => {
  it('36 clients recto-verso, 9 par famille, 3 par nuit, un effet de chaque sorte', () => {
    expect(CLIENTS).toHaveLength(36);
    for (const f of FAMILIES) {
      const fam = CLIENTS.filter((t) => t.family === f);
      expect(fam).toHaveLength(9);
      for (const n of [1, 2, 3]) expect(fam.filter((t) => t.night === n)).toHaveLength(3);
      expect(fam.map((t) => t.effect).filter(Boolean).sort()).toEqual(['bombe', 'musique', 'relations', 'rotation']);
    }
  });
  it('15 chambres', () => expect(ROOMS).toHaveLength(15));
});

describe('un tour', () => {
  it('poser retourne les voisins de la famille dominée, et seulement eux', () => {
    const victim = find((t) => t.family === 'loup' && t.faces === 1 && !t.effect);
    const friend = find((t) => t.family === 'humain' && t.faces === 1 && !t.effect);
    const attacker = find((t) => t.family === 'humain' && t.faces === 1 && !t.effect && t.id !== friend);
    const g = withHand([attacker]);
    const pos = ROOMS[5];
    const [a, b] = neighbors(pos);
    g.rooms[a] = { client: victim, mood: 1 };
    g.rooms[b] = { client: friend, mood: 1 };
    g.place(0, pos);
    expect(g.rooms[pos]).toEqual({ client: attacker, mood: 1 }); // posé sur son recto (content)
    expect(g.rooms[a]!.mood).toBe(-1);
    expect(g.rooms[b]!.mood).toBe(1);
    expect(g.current).not.toBe(g.first); // au suivant
    expect(g.players[g.first].hand).toHaveLength(1); // on repioche
  });

  it('Rotation retourne un client voisin, quelle que soit sa famille', () => {
    const fx = find((t) => t.effect === 'rotation');
    const other = find((t) => t.family === CLIENTS[fx].family && !t.effect && t.faces === 2); // même famille : la relation ne le retournerait pas
    const g = withHand([fx]);
    const pos = ROOMS[7];
    const [n] = neighbors(pos);
    g.rooms[n] = { client: other, mood: -2 };
    g.rooms[ROOMS[0]] = { client: other, mood: -2 }; // loin : pas une cible
    g.place(0, pos);
    expect(g.pending.type).toBe('rotation');
    expect(g.targets()).toEqual([n]);
    g.rotate(n);
    expect(g.rooms[n]!.mood).toBe(2);
    expect(g.pending.type).toBe('place');
  });

  it('Rotation sans voisin : rien à faire', () => {
    const g = withHand([find((t) => t.effect === 'rotation')]);
    g.place(0, ROOMS[7]);
    expect(g.pending.type).toBe('place');
  });

  it('Relations : deux familles échangent leur place dans le cercle', () => {
    const g = withHand([find((t) => t.effect === 'relations')]);
    expect(g.beats('humain')).toBe('loup');
    g.place(0, ROOMS[7]);
    g.pickFamily('humain');
    g.pickFamily('sorciere');
    expect(g.circle).toEqual(['sorciere', 'loup', 'humain', 'squelette']);
    expect(g.beats('humain')).toBe('squelette');
    expect(g.beats('squelette')).toBe('sorciere');
  });

  it('Musique : chaque client voisin fait avancer tout de suite la piste de sa famille, et reste', () => {
    const fx = find((t) => t.effect === 'musique' && t.family === 'humain'); // les Humains retournent les Loups-garous
    const g = withHand([fx]);
    const pos = ROOMS[7];
    const [a, b, c] = neighbors(pos);
    const wolf = find((t) => t.family === 'loup' && t.faces === 1 && !t.effect);
    const witch = find((t) => t.family === 'sorciere' && t.faces === 1 && !t.effect);
    g.rooms[a] = { client: wolf, mood: 1 }; // retourné par la relation avant la Musique : −1
    g.rooms[b] = { client: witch, mood: -1 };
    g.rooms[c] = { client: witch, mood: 2 };
    g.place(0, pos);
    expect(g.pending.type).toBe('place'); // pas de choix à faire
    expect(g.moods.loup).toBe(-1);
    expect(g.moods.sorciere).toBe(1); // −1 puis +2
    expect([g.rooms[a], g.rooms[b], g.rooms[c]].every(Boolean)).toBe(true); // personne ne part
  });

  it('la piste va de −3 à +4 et vaut −3 −2 −1 0 1 2 2 4', () => {
    expect(MOOD_MIN).toBe(-3);
    expect(MOOD_VALUES).toEqual([-3, -2, -1, 0, 1, 2, 2, 4]);
    expect(moodValue(0)).toBe(0);
    expect(moodValue(MOOD_TOP)).toBe(4);
    expect(moodValue(3)).toBe(2);
  });
});

describe('mise en place', () => {
  it('le cercle des relations est tiré au hasard', () => {
    const circles = new Set(Array.from({ length: 20 }, (_, s) => new Game(s, ['A', 'B']).circle.join()));
    expect(circles.size).toBeGreaterThan(1);
    for (const c of circles) expect(c.split(',').sort()).toEqual([...FAMILIES].sort());
  });
});

describe('fin de manche', () => {
  it('les clients de la nuit partent ; la chambre d’une Bombe est bloquée une nuit', () => {
    const g = new Game(3, ['A', 'B'], { poseAdjacente: false });
    const bomb = find((t) => t.effect === 'bombe' && t.night === 1);
    const far = find((t) => t.night === 2 && !t.effect && t.family !== CLIENTS[bomb].family);
    const pos = ROOMS[7];
    g.rooms[pos] = { client: bomb, mood: 1 };
    g.rooms[ROOMS[0]] = { client: far, mood: 1 };
    g.departures();
    expect(g.rooms[pos]).toBeNull();
    expect(g.rooms[ROOMS[0]]).not.toBeNull();
    expect(g.moods[CLIENTS[bomb].family]).toBe(1); // parti content (1 visage)
    expect(g.moods[CLIENTS[far].family]).toBe(0); // resté
    g.round = 2; // la nuit suivante : bloquée
    expect(g.freeRooms()).not.toContain(pos);
    g.round = 3; // ensuite : libre
    expect(g.freeRooms()).toContain(pos);
  });

  it('après le tour de table : nuit suivante, premier joueur suivant', () => {
    const g = new Game(5, ['A', 'B', 'C'], { poseAdjacente: false });
    const first = g.first;
    const rng = makeRng(1);
    while (g.round === 1) apply(g, botCommand(g, rng)); // les automates résolvent aussi les effets
    expect(g.night).toBe(2);
    expect(g.first).toBe((first + 1) % 3);
    expect(g.current).toBe(g.first);
  });
});

describe('influence de famille', () => {
  it('poser un client donne 1 influence dans sa famille', () => {
    const id = find((t) => t.family === 'sorciere' && !t.effect);
    const g = withHand([id]);
    const me = g.current;
    g.place(0, ROOMS[3]);
    expect(g.players[me].influence.sorciere).toBe(1);
    expect(g.players[me].influence.humain).toBe(0);
  });

  it('le majoritaire marque la case de la piste, les ex aequo aussi, personne à 0', () => {
    const g = new Game(1, ['A', 'B', 'C'], { poseAdjacente: false });
    g.players[0].influence = { humain: 3, loup: 1, sorciere: 2, squelette: 0 };
    g.players[1].influence = { humain: 1, loup: 2, sorciere: 2, squelette: 0 };
    g.players[2].influence = { humain: 0, loup: 0, sorciere: 1, squelette: 0 };
    g.moods = { humain: 4, loup: -3, sorciere: 2, squelette: 1 }; // valeurs 4, −3, 2, 1
    const sc = g.scores();
    expect(sc.map((x) => x.total)).toEqual([4 + 2, -3 + 2, 0]);
    expect(sc[1].byFamily.loup).toBe(-3);
    expect(g.leaders('squelette')).toEqual([]);
    expect(g.winners()).toEqual([0]);
  });
});

describe('variantes', () => {
  it('sabotage : retourner un client donne 1 influence dans sa famille', () => {
    const attacker = find((t) => t.family === 'humain' && !t.effect);
    const victim = find((t) => t.family === 'loup' && !t.effect);
    const g = withHand([attacker]);
    g.rules.sabotage = true;
    const me = g.current;
    const pos = ROOMS[7];
    g.rooms[neighbors(pos)[0]] = { client: victim, mood: 1 };
    g.place(0, pos);
    expect(g.players[me].influence).toMatchObject({ humain: 1, loup: 1 });
  });

  it('nuit en cours : un client posé la nuit de sa sortie arrive mécontent', () => {
    const tonight = find((t) => t.night === 1 && !t.effect);
    const later = find((t) => t.night === 2 && !t.effect);
    const g = withHand([tonight, later]);
    g.rules.nuitMecontent = true;
    g.place(0, ROOMS[0]);
    expect(g.rooms[ROOMS[0]]!.mood).toBeLessThan(0);
    g.player.hand = [later];
    g.place(0, ROOMS[14]);
    expect(g.rooms[ROOMS[14]]!.mood).toBeGreaterThan(0);
  });

  it('mains jusqu’au bout : les 36 clients sont joués (posés ou refusés)', () => {
    for (const players of [2, 3, 4]) {
      const rng = makeRng(players + 10);
      const g = new Game(players, Array.from({ length: players }, (_, i) => `P${i}`), { mainsJusquauBout: true });
      while (!g.over) apply(g, botCommand(g, rng, 'hasard'));
      expect(g.players.every((p) => p.hand.length === 0)).toBe(true);
      expect(g.stats.placements + g.discard.length).toBe(36);
    }
  });
});

describe('variante passions', () => {
  it('2 ou 3 clients de chaque passion par famille ; la relation suit la passion', () => {
    for (const f of FAMILIES) {
      const counts = PASSIONS.map((p) => CLIENTS.filter((t) => t.family === f && passionOf(t.id) === p).length);
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(2);
    }
    const g = new Game(1, ['A', 'B'], { passions: true, poseAdjacente: false });
    expect([...g.circle].sort()).toEqual([...PASSIONS].sort());
    const placed = g.player.hand[0];
    const prey = g.beats(g.trait(placed));
    const victim = CLIENTS.find((t) => passionOf(t.id) === prey && !g.player.hand.includes(t.id))!.id;
    const pos = ROOMS[7];
    g.rooms[neighbors(pos)[0]] = { client: victim, mood: 1 };
    g.place(0, pos);
    expect(g.rooms[neighbors(pos)[0]]!.mood).toBe(-1);
  });
});

describe('variante classement', () => {
  it('un client posé retourne ses voisins classés plus bas, pas ceux classés plus haut ni de même rang', () => {
    const g = new Game(1, ['A', 'B'], { classement: true, poseAdjacente: false });
    g.circle = ['sorciere', 'humain', 'loup', 'squelette']; // du plus fort au plus faible
    const pick = (f: string) => CLIENTS.find((t) => t.family === f && !t.effect && !g.player.hand.includes(t.id))!.id;
    const human = CLIENTS.find((t) => t.family === 'humain' && !t.effect)!.id;
    g.player.hand = [human];
    const pos = ROOMS[7]; // 3 voisins
    const [a, b, c] = neighbors(pos);
    g.rooms[a] = { client: pick('loup'), mood: 1 }; // plus bas : retourné
    g.rooms[b] = { client: pick('sorciere'), mood: 1 }; // plus haut : non
    g.rooms[c] = { client: CLIENTS.find((t) => t.family === 'humain' && t.id !== human)!.id, mood: 1 }; // même rang : non
    g.place(0, pos);
    expect([g.rooms[a]!.mood, g.rooms[b]!.mood, g.rooms[c]!.mood]).toEqual([-1, 1, 1]);
  });
});

describe('variante pose adjacente', () => {
  it('au début, seulement à côté de la porte ; ensuite, à côté d’un client', () => {
    const g = new Game(1, ['A', 'B'], { poseAdjacente: true });
    expect(g.placeable().sort()).toEqual(neighbors(DOOR).sort());
    expect(() => g.place(0, ROOMS[0])).toThrow();
    const first = neighbors(DOOR)[0];
    g.place(0, first);
    for (const p of g.placeable()) expect(neighbors(p).some((n) => g.rooms[n]) || neighbors(DOOR).includes(p)).toBe(true);
    expect(g.placeable()).toContain(neighbors(first).find((n) => !g.rooms[n])!);
  });
});

describe('partie complète', () => {
  it('des automates vont au bout : le sac se vide, la partie s’arrête', () => {
    for (const players of [2, 3, 4]) {
      const rng = makeRng(players);
      const g = new Game(players * 7, Array.from({ length: players }, (_, i) => `P${i}`));
      let steps = 0;
      while (!g.over && steps++ < 1000) apply(g, botCommand(g, rng));
      expect(g.over).toBe(true);
      expect(g.winners().length).toBeGreaterThan(0);
      expect(g.bag).toHaveLength(0);
    }
  });
});
