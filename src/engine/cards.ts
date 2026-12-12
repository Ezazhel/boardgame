import type { Card, Child, ChildBonus, CostSlot, DrawSource, Effect, Family, Material } from './types.ts';
import { CHILD_KINDS, FAMILIES, MATERIALS, VARIANT } from './types.ts';

// Raccourcis pour écrire la liste des cartes.
/** Pioche N (puis 1 carte visible qui donne ce morceau). */
const Pi = (cards: number, plus?: Material): Effect => (plus ? { kind: 'piocher', cards, plus } : { kind: 'piocher', cards });
/** Regarde N, garde K. */
const Re = (look: number, keep: number): Effect => ({ kind: 'regard', look, keep });
/** Goule : un symbole de famille pour la phobie de l'enfant (et parfois un peu de Frayeur). */
const Y = (symbol: Family, fear = 0): Effect => ({ kind: 'envoyer', fear, symbol });
/** Goule : de la Frayeur. */
const Fe = (fear: number): Effect => ({ kind: 'envoyer', fear });
const S = (from: Material, to: Material | '*'): Effect => ({ kind: 'substitute', from, to });
const I = (material: Material | '*', count = 1): Effect => (count > 1 ? { kind: 'ignore', material, count } : { kind: 'ignore', material });
/** Le même pouvoir, qui rapporte aussi des 🏆 quand il sert. */
const T = (e: Effect, trophies: number): Effect => ({ ...e, trophies });
const D = (from: DrawSource): Effect => ({ kind: 'buildDraw', from });
const Z = (draw: number, trophies = 0): Effect => ({ kind: 'rest', draw, trophies });

const LETTER: Record<string, CostSlot> = { C: 'corps', T: 'tete', P: 'pied', M: 'main', X: 'any' };
const cost = (s: string): CostSlot[] => [...s].map((c) => LETTER[c]);

/**
 * [nom, coût (C=Corps T=Tête P=Pied M=Main X=n'importe lequel), pouvoir]
 *
 * Coûts de 1 à 4. Pas de passif : un seul pouvoir, la version renforcée de l'action de sa famille,
 * plus forte quand le monstre coûte cher. Les deux monstres de départ font l'action de base.
 */
/** [nom, coût en morceaux, pouvoir, enfants à rendre] */
type Def = [string, string, Effect, number?];

/**
 * Courbe de coût, par famille de 20 : 6 à 1, 7 à 2, 4 à 3, 3 à 4. Le coût 2 est le cœur du jeu ;
 * les cartes chères sont rares, et plus fortes (pouvoir et points).
 */

/** ● Rond — Charognards : Pioche. */
const ROND: Def[] = [
  ['Rat-Glouton', 'C', Pi(2, 'tete')],
  ['Pie Voleuse', 'T', Pi(2, 'main')],
  ['Asticot', 'X', Re(3, 2)],
  ['Cafard', 'P', Pi(2, 'corps')],
  ['Musaraigne', 'M', Pi(2, 'tete')],
  ['Mulot Recousu', 'C', Pi(2, 'pied')],
  ['Corbeau Recousu', 'TM', Re(4, 3)],
  ['Chiffonnier', 'MM', Pi(3)],
  ['Charognard Errant', 'XX', Re(4, 3)],
  ['Goupil Recousu', 'CP', Pi(3)],
  ['Corneille', 'TX', Pi(3)],
  ['Fouine Cousue', 'CT', Pi(3)],
  ['Blaireau Fouisseur', 'PP', Re(4, 3)],
  ['Ramasse-Os', 'CCM', Pi(3, 'corps')],
  ['Hyène de Crypte', 'TPX', Re(5, 4)],
  ['Vautour Gris', 'TMX', T(Pi(2), 1)],
  ['Vautrin', 'CTP', Pi(3, 'tete')],
  ['Mille-Poches', 'CTP', T(Pi(4, 'main'), 1), 1],
  ['Grand Récupérateur', 'TTPM', Re(7, 5)],
  ['Roi des Rats', 'CCPM', T(Pi(3, 'tete'), 1)],
];

/** ▲ Triangle — Goules : Mission. On les active, leur bonus s'ajoute, puis l'équipe part sans elles. */
const TRIANGLE: Def[] = [
  ['Goule Pâle', 'C', Y('carre')],
  ['Fossoyeur', 'P', Y('croix')],
  ['Ver de Caveau', 'X', Y('rond')],
  ['Larve Blême', 'T', Y('triangle')],
  ['Chauve-Souris', 'M', Fe(1)],
  ['Feu Follet', 'X', Fe(1)],
  ['Taupe Nécrophage', 'PP', Fe(2)],
  ['Creuse-Tombe', 'CM', Y('carre', 1)],
  ['Rôdeur des Tombes', 'XX', Fe(2)],
  ['Pilleur de Linceuls', 'TP', Y('triangle', 1)],
  ['Rat de Bibliothèque', 'MX', Y('croix', 1)],
  ['Pleureuse', 'MM', Y('rond', 1)],
  ['Exhumeur', 'CT', Fe(2)],
  ["Liseur d'Épitaphes", 'TTM', Y('rond', 2)],
  ['Veuve Grise', 'TPX', Y('carre', 2)],
  ['Croque-Mort', 'CCT', T(Fe(2), 1)],
  ['Spectre Curieux', 'TPP', Y('croix', 2)],
  ['Grande Goule', 'CCTM', Fe(5)],
  ['Reine des Goules', 'TTPM', T(Y('triangle', 3), 1)],
  ['Nécrophage Ancien', 'CTP', T(Y('rond', 5), 1), 1],
];

/** ■ Carré — Golems : Créer. */
const CARRE: Def[] = [
  ["Golem d'Argile", 'C', I('corps')],
  ['Rapiéceur', 'M', I('main')],
  ['Boulon', 'T', I('tete')],
  ['Pelote', 'P', I('pied')],
  ['Pantin', 'X', D('pioche')],
  ['Poupée Cousue', 'P', D('cimetiere')],
  ['Couturier', 'MT', S('main', '*')],
  ['Greffeur', 'TC', D('pioche')],
  ['Bricoleur', 'XX', D('cimetiere')],
  ['Golem de Chiffons', 'PM', S('pied', '*')],
  ['Automate', 'CX', S('corps', '*')],
  ['Ravaudeur', 'TP', S('tete', '*')],
  ['Mécanos', 'MX', D('pioche')],
  ['Assembleur', 'CTM', I('*')],
  ['Chimère Boulonnée', 'CPP', I('*')],
  ['Golem de Fer', 'CCM', I('*')],
  ['Horloger Mort', 'TPX', T(I('*'), 1)],
  ['Béhémoth', 'CTP', T(I('*', 2), 2), 1],
  ['Colosse', 'CTTM', T(I('*'), 2)],
  ['Golem Primordial', 'CTPP', I('*', 3)],
];

/** ✚ Croix — Dormeurs : Repos. Leur repos donne des cartes ; les trophées viennent des plus chers. */
const CROIX: Def[] = [
  ['Somnambule', 'C', Z(1)],
  ['Rêveur', 'T', Z(1)],
  ['Insomniaque', 'X', Z(1)],
  ['Veilleur', 'P', Z(1)],
  ['Berceuse', 'M', Z(1)],
  ['Marmotte', 'X', Z(1)],
  ['Momie Lasse', 'CM', Z(1, 1)],
  ['Gisant', 'CT', Z(2)],
  ['Linceul', 'PM', Z(1, 1)],
  ['Marchand de Sable', 'TP', Z(2)],
  ['Dormeur du Caveau', 'CX', Z(2)],
  ['Sablier', 'TM', Z(2)],
  ['Ours Hibernant', 'PP', Z(2)],
  ['Vampire Repu', 'CTM', Z(2, 1)],
  ['Belle Endormie', 'CPP', Z(3)],
  ['Gardien du Tombeau', 'CCT', Z(2, 1)],
  ['Sœur Requiem', 'PMM', Z(3)],
  ['Liche Endormie', 'CTPM', Z(2, 2)],
  ['Dame Blanche', 'TTMM', Z(1, 3)],
  ['Morphée Cousu', 'CPM', Z(4, 2), 1],
];

const BY_FAMILY: [Family, Def[]][] = [
  ['rond', ROND],
  ['triangle', TRIANGLE],
  ['carre', CARRE],
  ['croix', CROIX],
];

/** Le morceau qu'une carte donne quand on la sacrifie : un seul, et chaque famille a 5 cartes de chaque morceau. */
function backFor(index: number): Material[] {
  return [MATERIALS[index % 4]];
}

/** Points : 0, 1, 2 pour un coût de 1, 2, 3 ; un monstre à 4 en vaut 4 (rare et fort). */
export const pointsOf = (cost: CostSlot[]): number => (cost.length >= 4 ? 4 : cost.length - 1);
/** Frayeur d'un monstre : 1 pour un coût de 1-2, 2 pour 3, 3 pour 4. */
export const fearOf = (cost: CostSlot[]): number => (cost.length <= 2 ? 1 : cost.length - 1);

/** Les deux monstres de départ d'un joueur : ● Pioche 2 et ■ Créer. Hors pioche, jamais sacrifiés ni envoyés. */
export function starters(player: number): Card[] {
  const base = { cost: [], fear: 0, points: 0, back: [], starter: true };
  return [
    { ...base, id: 1000 + player * 2, name: 'Charognard de départ', family: 'rond', effect: { kind: 'piocher', cards: 2 } },
    { ...base, id: 1001 + player * 2, name: 'Golem de départ', family: 'carre', effect: { kind: 'creer' } },
  ];
}

/** Variante « ramp » : des passifs ∞ (une réduction sur une icône, ou un petit +). */
const RAMP_PASSIVES: Record<string, Effect> = {
  // ● Charognards : réduction passive sur une icône, +1 carte à chaque Piocher ; ils ne déclenchent pas de pioche.
  'Fouine Cousue': { kind: 'passive', action: 'piocher', ignore: 'tete', draw: 1 },
  'Blaireau Fouisseur': { kind: 'passive', action: 'piocher', ignore: 'pied', draw: 1 },
  // ▲ Goule : +1 Frayeur à toutes tes missions.
  Exhumeur: { kind: 'passive', action: 'envoyer', fear: 1 },
  // ■ Golem : tes créations ignorent 1 Main.
  Ravaudeur: { kind: 'passive', action: 'creer', ignore: 'main' },
  // ✚ Dormeur : +1 carte à chaque repos.
  Sablier: { kind: 'passive', action: 'repos', rest: 1 },
};
/** Variante : la Frayeur ne suit plus le coût sur quelques cartes (petites mais effrayantes, grosses mais calmes). */
const RAMP_FEAR: Record<string, number> = {
  'Larve Blême': 2,
  Cafard: 2,
  Boulon: 2,
  Rêveur: 2,
  'Grand Récupérateur': 2,
  Colosse: 2,
  'Liche Endormie': 2,
  'Dame Blanche': 2,
};

/** Variante « ramp » : pioches réduites de 1, passifs, Frayeur détachée du coût. */
function rampTweak(card: Card) {
  const e = card.effect;
  if (e.kind === 'piocher') card.effect = { ...e, cards: Math.max(1, e.cards - 1) };
  if (e.kind === 'regard') card.effect = { ...e, look: Math.max(2, e.look - 1), keep: Math.max(1, e.keep - 1) };
  if (RAMP_PASSIVES[card.name]) card.effect = RAMP_PASSIVES[card.name];
  if (RAMP_FEAR[card.name] !== undefined) card.fear = RAMP_FEAR[card.name];
}

export function buildDeck(): Card[] {
  const cards: Card[] = [];
  for (const [family, defs] of BY_FAMILY) {
    for (const [name, c, effect, kids] of defs) {
      const id = cards.length;
      const slots = cost(c);
      // Un enfant rendu compte comme un emplacement du coût (taille 4), et ajoute 2 points.
      const size = Array<CostSlot>(slots.length + (kids ?? 0)).fill('any');
      const card: Card = { id, name, family, cost: slots, fear: fearOf(size), points: pointsOf(size) + 2 * (kids ?? 0), effect, back: backFor(id) };
      if (kids) card.kids = kids;
      if (VARIANT.ramp) rampTweak(card);
      cards.push(card);
    }
  }
  return cards;
}

// ------------------------------------------------------------------ enfants

const CHILD_NAMES = [
  'Timothée, Lyon', 'Léonie, Paris', 'Kenji, Tokyo', 'Ava, Dublin', 'Mateo, Séville', 'Ingrid, Oslo',
  'Bastien, Lille', 'Zoé, Marseille', 'Ivan, Kiev', 'Amara, Lagos', 'Hugo, Bruxelles', 'Lina, Tunis',
  'Oscar, Stockholm', 'Chloé, Québec', 'Rafael, Lisbonne', 'Yuki, Kyoto', 'Noah, Genève', 'Emma, Rome',
  'Kofi, Accra', 'Maëlys, Brest', 'Sacha, Nantes', 'Elif, Istanbul', 'Diego, Mexico', 'Nina, Berlin',
  'Arthur, Bordeaux', 'Priya, Mumbai', 'Lucas, Rio', 'Sofia, Athènes', 'Théo, Toulouse', 'Mia, Vienne',
  'Gabriel, Montréal', 'Jade, Nice', 'Liam, Chicago', 'Inès, Alger', 'Paul, Dijon', 'Louise, Strasbourg',
];

/** Frayeur exigée par les 36 enfants : de 2 (facile) à 7 (terrible). */
const CHILD_FEARS = [2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 7, 7, 7];

/** Bonus immédiats (⚡), un enfant sur trois. */
const BONUSES: ChildBonus[] = [
  { kind: 'pioche', cards: 2 },
  { kind: 'reactive' },
  { kind: 'regard', look: 3, keep: 2 },
  { kind: 'creer' },
];

/**
 * Les enfants pas sages. Points = Frayeur, +1 s'il a peur d'une famille (plus dur à monter),
 * −1 s'il donne un bonus immédiat (une 2e action dans le tour).
 */
export function buildChildren(): Child[] {
  return CHILD_FEARS.map((fear, id) => {
    const phobia = id % 2 === 1 ? FAMILIES[Math.floor(id / 2) % 4] : undefined;
    const bonus = id % 3 === 2 ? BONUSES[Math.floor(id / 3) % 4] : undefined;
    // Chaque groupe de 4 enfants a une sorte de chaque : 9 par sorte, Frayeurs bien réparties.
    const kind = CHILD_KINDS[(id + Math.floor(id / 4)) % 4];
    // Une équipe ne revient pas : la Frayeur demandée est un cran sous la valeur imprimée.
    const points = Math.max(1, fear - 1 + (phobia ? 1 : 0) - (bonus ? 1 : 0));
    return { id, name: CHILD_NAMES[id], kind, fear: fear - 1, phobia, bonus, points, team: [] };
  });
}
