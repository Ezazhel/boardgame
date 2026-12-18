import type { Card, Child, ChildBonus, CostSlot, Effect, Family, Material } from './types.ts';
import { CHILD_KINDS, FAMILIES, MATERIALS, VARIANT } from './types.ts';

// Raccourcis pour écrire la liste des cartes.
/** Pioche N ; Pi(0, m) = pioche 1 carte visible qui donne ce morceau. */
const Pi = (cards: number, plus?: Material): Effect => (plus ? { kind: 'piocher', cards, plus } : { kind: 'piocher', cards });
/** Goule : un symbole de famille pour la phobie de l'enfant (et parfois un peu de Frayeur). */
const Y = (symbol: Family, fear = 0): Effect => ({ kind: 'envoyer', fear, symbol });
/** Goule : de la Frayeur. */
const Fe = (fear: number): Effect => ({ kind: 'envoyer', fear });
const S = (from: Material, to: Material | '*'): Effect => ({ kind: 'substitute', from, to });
const I = (material: Material | '*', count = 1): Effect => (count > 1 ? { kind: 'ignore', material, count } : { kind: 'ignore', material });
const Z = (draw: number, trophies = 0): Effect => ({ kind: 'rest', draw, trophies });
/** Repos : puis 1 carte visible qui donne ce morceau. */
const Zp = (plus: Material): Effect => ({ kind: 'rest', draw: 0, trophies: 0, plus });
/** Repos : réactive un monstre de cette famille (sans famille : n'importe lequel). */
const W = (family?: Family): Effect => (family ? { kind: 'reactive', family } : { kind: 'reactive' });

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
 * les cartes chères sont rares et plus fortes. Joker (X) : exactement un sur les cartes à 3 ou 4 (enfant compris), aucun sur les autres.
 */

/*
 * Effets simplifiés (catalogue des effets) : un effet ne pioche jamais plus d'une carte ; on pioche plus en ayant
 * plusieurs monstres. Un effet « fort » (moins de contrainte : n'importe quelle carte, n'importe quel morceau,
 * Frayeur +2) est porté par un monstre plus cher ; les plus chers demandent un enfant.
 */

/** ● Rond — Charognards : Pioche 1 carte qui donne un morceau ; les plus chers piochent n'importe quelle carte. */
const ROND: Def[] = [
  ['Rat-Glouton', 'C', Pi(0, 'tete')],
  ['Pie Voleuse', 'T', Pi(0, 'main')],
  ['Asticot', 'T', Pi(0, 'pied')],
  ['Cafard', 'P', Pi(0, 'corps')],
  ['Musaraigne', 'M', Pi(0, 'tete')],
  ['Mulot Recousu', 'C', Pi(0, 'pied')],
  ['Corbeau Recousu', 'TM', Pi(0, 'corps')],
  ['Chiffonnier', 'MM', Pi(0, 'main')],
  ['Charognard Errant', 'PM', Pi(1)],
  ['Goupil Recousu', 'CP', Pi(0, 'tete')],
  ['Corneille', 'TC', Pi(1)],
  ['Fouine Cousue', 'CT', Pi(0, 'pied')],
  ['Blaireau Fouisseur', 'PP', Pi(1)],
  ['Ramasse-Os', 'CMX', Pi(1)],
  ['Hyène de Crypte', 'TPX', Pi(1)],
  ['Vautour Gris', 'TMX', Pi(1)],
  ['Vautrin', 'CTX', Pi(1)],
  ['Mille-Poches', 'TPX', Pi(1), 1],
  ['Grand Récupérateur', 'TPMX', Pi(1)],
  ['Roi des Rats', 'CCPX', Pi(1)],
];

/** ▲ Triangle — Goules : Mission. Un symbole de famille ou +1 Frayeur ; +2 Frayeur sur les plus chères. */
const TRIANGLE: Def[] = [
  ['Goule Pâle', 'C', Y('carre')],
  ['Fossoyeur', 'P', Y('croix')],
  ['Ver de Caveau', 'M', Y('rond')],
  ['Larve Blême', 'T', Y('triangle')],
  ['Chauve-Souris', 'M', Fe(1)],
  ['Feu Follet', 'C', Fe(1)],
  ['Taupe Nécrophage', 'PP', Fe(1)],
  ['Creuse-Tombe', 'CM', Y('carre')],
  ['Rôdeur des Tombes', 'TM', Fe(1)],
  ['Pilleur de Linceuls', 'TP', Y('triangle')],
  ['Rat de Bibliothèque', 'MP', Y('croix')],
  ['Pleureuse', 'MM', Y('rond')],
  ['Exhumeur', 'CT', Fe(1)],
  ["Liseur d'Épitaphes", 'TMX', Fe(2)],
  ['Veuve Grise', 'TPX', Fe(2)],
  ['Croque-Mort', 'CTX', Fe(2)],
  ['Spectre Curieux', 'PPX', Fe(2)],
  ['Grande Goule', 'CTMX', Fe(2)],
  ['Reine des Goules', 'TPMX', Fe(2)],
  ['Nécrophage Ancien', 'CPX', Fe(2), 1],
];

/** ■ Carré — Golems : Créer avec un morceau de moins, ou un morceau qui compte comme joker ; « n'importe lequel de moins » sur les plus chers. */
const CARRE: Def[] = [
  ["Golem d'Argile", 'C', I('corps')],
  ['Rapiéceur', 'M', I('main')],
  ['Boulon', 'T', I('tete')],
  ['Pelote', 'P', I('pied')],
  ['Pantin', 'T', S('corps', '*')],
  ['Poupée Cousue', 'P', S('pied', '*')],
  ['Couturier', 'MT', S('main', '*')],
  ['Greffeur', 'TC', S('tete', '*')],
  ['Bricoleur', 'CP', I('corps')],
  ['Golem de Chiffons', 'PM', S('pied', '*')],
  ['Automate', 'CM', S('corps', '*')],
  ['Ravaudeur', 'TP', S('tete', '*')],
  ['Mécanos', 'MP', I('main')],
  ['Assembleur', 'CTX', I('*')],
  ['Chimère Boulonnée', 'CPX', I('*')],
  ['Golem de Fer', 'CMX', I('*')],
  ['Horloger Mort', 'TPX', I('*')],
  ['Béhémoth', 'CTX', I('*'), 1],
  ['Colosse', 'CTMX', I('*')],
  ['Golem Primordial', 'CTPX', I('*')],
];

/**
 * ✚ Croix — Dormeurs : Repos. Deux effets : piocher, ou réactiver un monstre.
 * Les faibles (coût 1-2) sont précis : 1 carte qui donne un morceau, ou un monstre d'une famille ;
 * les forts (coût 3-4) : n'importe quelle carte, ou n'importe quel monstre.
 */
const CROIX: Def[] = [
  ['Somnambule', 'C', Zp('tete')],
  ['Rêveur', 'T', W('rond')],
  ['Insomniaque', 'P', Zp('main')],
  ['Veilleur', 'P', W('triangle')],
  ['Berceuse', 'M', Zp('corps')],
  ['Marmotte', 'M', W('carre')],
  ['Momie Lasse', 'CM', Zp('pied')],
  ['Gisant', 'CT', W('croix')],
  ['Linceul', 'PM', Zp('tete')],
  ['Marchand de Sable', 'TP', W('rond')],
  ['Dormeur du Caveau', 'CP', Zp('corps')],
  ['Sablier', 'TM', W('triangle')],
  ['Ours Hibernant', 'PP', W('carre')],
  ['Vampire Repu', 'CMX', Z(1)],
  ['Belle Endormie', 'CPX', W()],
  ['Gardien du Tombeau', 'CTX', Z(1)],
  ['Sœur Requiem', 'PMX', W()],
  ['Liche Endormie', 'CTPX', W()],
  ['Dame Blanche', 'TMMX', Z(1)],
  ['Morphée Cousu', 'PMX', Z(1), 1],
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

/** Les deux monstres de départ d'un joueur : ● Pioche 1 et ■ Créer. Hors pioche, jamais sacrifiés ni envoyés. */
export function starters(player: number): Card[] {
  const base = { cost: [], fear: 0, points: 0, back: [], starter: true };
  return [
    { ...base, id: 1000 + player * 2, name: 'Charognard de départ', family: 'rond', effect: { kind: 'piocher', cards: 1 } },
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
      // Un enfant rendu compte comme un emplacement du coût (taille 4). Les monstres ne rapportent plus de points.
      const size = Array<CostSlot>(slots.length + (kids ?? 0)).fill('any');
      const card: Card = { id, name, family, cost: slots, fear: fearOf(size), points: 0, effect, back: backFor(id) };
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

/** Frayeur exigée en jeu, au plus : au-delà, l'enfant demande une famille précise plutôt que plus de Frayeur. */
export const CHILD_FEAR_CAP = 4;
/** Frayeur de base des 36 enfants, de 2 (facile) à 7 (terrible) ; en jeu, un cran de moins, plafonné à CHILD_FEAR_CAP. */
const CHILD_FEARS = [2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 7, 7, 7];

/** Bonus immédiats (⚡), un enfant sur trois. */
const BONUSES: ChildBonus[] = [
  { kind: 'pioche', cards: 1 },
  { kind: 'reactive' },
  { kind: 'regard', look: 3, keep: 1 },
  { kind: 'creer' },
];

/**
 * Les enfants pas sages. Points = Frayeur, +1 s'il a peur d'une famille (plus dur à monter),
 * −1 s'il donne un bonus immédiat (une 2e action dans le tour).
 */
export function buildChildren(): Child[] {
  let hardSeen = 0;
  return CHILD_FEARS.map((fear, id) => {
    // Une équipe ne revient pas : la Frayeur demandée est un cran sous la valeur imprimée, plafonnée à 4.
    // Les enfants à 4 et plus demandent toujours une famille précise : c'est elle qui les rend durs.
    const hard = fear - 1 >= CHILD_FEAR_CAP;
    const phobia = hard ? FAMILIES[hardSeen++ % 4] : id % 2 === 1 ? FAMILIES[Math.floor(id / 2) % 4] : undefined;
    const bonus = id % 3 === 2 ? BONUSES[Math.floor(id / 3) % 4] : undefined;
    // Chaque groupe de 4 enfants a une sorte de chaque : 9 par sorte, Frayeurs bien réparties.
    const kind = CHILD_KINDS[(id + Math.floor(id / 4)) % 4];
    const need = Math.min(fear - 1, CHILD_FEAR_CAP);
    // Les enfants à 4 valent beaucoup plus, pour attirer les joueurs : +2, ou +3 s'ils demandent une famille,
    // plafonnés à 7 points (5 s'ils donnent un bonus immédiat).
    const big = need >= CHILD_FEAR_CAP ? (phobia ? 3 : 2) : 0;
    const cap = need >= CHILD_FEAR_CAP ? (bonus ? 5 : 7) : Infinity;
    const points = Math.min(cap, Math.max(1, need + (phobia ? 1 : 0) - (bonus ? 1 : 0)) + big);
    return { id, name: CHILD_NAMES[id], kind, fear: need, phobia, bonus, points, team: [] };
  });
}
