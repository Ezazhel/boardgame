import type { Card, Child, ChildBonus, CostSlot, Effect, Family, Material } from './types.ts';
import { CHILD_KINDS, FAMILIES, MATERIALS } from './types.ts';

// Raccourcis pour écrire la liste des cartes.
/** Pioche 1 carte ; Pi(0, m) = plutôt 1 carte visible qui donne ce morceau. */
const Pi = (cards: number, plus?: Material): Effect => (plus ? { kind: 'piocher', cards, plus } : { kind: 'piocher', cards });
/** Goule : un symbole de famille pour la phobie de l'enfant. */
const Y = (symbol: Family): Effect => ({ kind: 'envoyer', fear: 0, symbol });
/** Goule : de la Frayeur. */
const Fe = (fear: number): Effect => ({ kind: 'envoyer', fear });
/** Goule (passif) : +1 Frayeur par monstre de cette famille dans l'équipe. */
const Ea = (each: Family): Effect => ({ kind: 'envoyer', fear: 0, each });
const S = (from: Material, to: Material | '*'): Effect => ({ kind: 'substitute', from, to });
const I = (material: Material | '*', count = 1): Effect => (count > 1 ? { kind: 'ignore', material, count } : { kind: 'ignore', material });
/** Golem (passif) : après chaque création, pioche 1. */
const B: Effect = { kind: 'buildDraw' };
const Z = (draw: number): Effect => ({ kind: 'rest', draw });
/** Repos : 1 carte visible qui donne ce morceau. */
const Zp = (plus: Material): Effect => ({ kind: 'rest', draw: 0, plus });
/** Repos : réactive un monstre de plus, de cette famille (sans famille : n'importe lequel). */
const W = (family?: Family): Effect => (family ? { kind: 'reactive', family } : { kind: 'reactive' });
/** Le même effet, en passif ∞ : il ne s'active pas, il s'ajoute à chaque fois que l'action a lieu. */
const P = (e: Effect): Effect => ({ ...e, passive: true });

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
 * plusieurs monstres. Coût faible, effet faible : un effet « fort » (moins de contrainte : n'importe quelle carte,
 * n'importe quel morceau, n'importe quel monstre, Frayeur +2) est porté par un monstre plus cher ; les plus chers
 * demandent un enfant. 30 % de passifs ∞ (6 par famille), sur les cartes à 2 (précis) et à 3 (plus larges).
 */

/** ● Rond — Charognards : Pioche. */
const ROND: Def[] = [
  ['Rat-Glouton', 'C', Pi(0, 'tete')],
  ['Pie Voleuse', 'T', Pi(0, 'main')],
  ['Asticot', 'T', Pi(0, 'pied')],
  ['Cafard', 'P', Pi(0, 'corps')],
  ['Musaraigne', 'M', Pi(0, 'tete')],
  ['Mulot Recousu', 'C', Pi(0, 'pied')],
  ['Corbeau Recousu', 'TM', P(Pi(0, 'corps'))],
  ['Chiffonnier', 'MM', P(Pi(0, 'main'))],
  ['Charognard Errant', 'PM', Pi(1)],
  ['Goupil Recousu', 'CP', P(Pi(0, 'tete'))],
  ['Corneille', 'TC', Pi(1)],
  ['Fouine Cousue', 'CT', P(Pi(0, 'pied'))],
  ['Blaireau Fouisseur', 'PP', Pi(1)],
  ['Ramasse-Os', 'CMX', P(Pi(1))],
  ['Hyène de Crypte', 'TPX', P(Pi(1))],
  ['Vautour Gris', 'TMX', Pi(1)],
  ['Vautrin', 'CTX', Pi(1)],
  ['Mille-Poches', 'TPX', Pi(1), 1],
  ['Grand Récupérateur', 'TPMX', Pi(1)],
  ['Roi des Rats', 'CCPX', Pi(1)],
];

/** ▲ Triangle — Goules : Effrayer. Une Goule activée donne son bonus à l'équipe, mais ne part pas. */
const TRIANGLE: Def[] = [
  ['Goule Pâle', 'C', Y('carre')],
  ['Fossoyeur', 'P', Y('croix')],
  ['Ver de Caveau', 'M', Y('rond')],
  ['Larve Blême', 'T', Y('triangle')],
  ['Chauve-Souris', 'M', Fe(1)],
  ['Feu Follet', 'C', Fe(1)],
  ['Taupe Nécrophage', 'PP', Fe(1)],
  ['Creuse-Tombe', 'CM', P(Ea('carre'))],
  ['Rôdeur des Tombes', 'TM', Fe(1)],
  ['Pilleur de Linceuls', 'TP', P(Ea('triangle'))],
  ['Rat de Bibliothèque', 'MP', P(Ea('croix'))],
  ['Pleureuse', 'MM', P(Ea('rond'))],
  ['Exhumeur', 'CT', Fe(1)],
  ["Liseur d'Épitaphes", 'TMX', P(Fe(1))],
  ['Veuve Grise', 'TPX', P(Fe(1))],
  ['Croque-Mort', 'CTX', Fe(2)],
  ['Spectre Curieux', 'PPX', Fe(2)],
  ['Grande Goule', 'CTMX', Fe(2)],
  ['Reine des Goules', 'TPMX', Fe(2)],
  ['Nécrophage Ancien', 'CPX', Fe(2), 1],
];

/** ■ Carré — Golems : Créer. */
const CARRE: Def[] = [
  ["Golem d'Argile", 'C', I('corps')],
  ['Rapiéceur', 'M', I('main')],
  ['Boulon', 'T', I('tete')],
  ['Pelote', 'P', I('pied')],
  ['Pantin', 'T', S('corps', '*')],
  ['Poupée Cousue', 'P', S('pied', '*')],
  ['Couturier', 'MT', P(S('main', '*'))],
  ['Greffeur', 'TC', P(S('corps', '*'))],
  ['Bricoleur', 'CP', I('corps')],
  ['Golem de Chiffons', 'PM', P(S('pied', '*'))],
  ['Automate', 'CM', S('corps', '*')],
  ['Ravaudeur', 'TP', P(S('tete', '*'))],
  ['Mécanos', 'MP', I('main')],
  ['Assembleur', 'CTX', P(B)],
  ['Chimère Boulonnée', 'CPX', P(B)],
  ['Golem de Fer', 'CMX', I('*')],
  ['Horloger Mort', 'TPX', I('*')],
  ['Béhémoth', 'CTX', I('*'), 1],
  ['Colosse', 'CTMX', I('*')],
  ['Golem Primordial', 'CTPX', I('*')],
];

/**
 * ✚ Croix — Dormeurs : Repos. Deux effets : piocher, ou réactiver un monstre de plus.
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
  ['Gisant', 'CT', P(W('croix'))],
  ['Linceul', 'PM', Zp('tete')],
  ['Marchand de Sable', 'TP', P(W('rond'))],
  ['Dormeur du Caveau', 'CP', Zp('corps')],
  ['Sablier', 'TM', P(W('triangle'))],
  ['Ours Hibernant', 'PP', P(W('carre'))],
  ['Vampire Repu', 'CMX', Z(1)],
  ['Belle Endormie', 'CPX', P(W())],
  ['Gardien du Tombeau', 'CTX', Z(1)],
  ['Sœur Requiem', 'PMX', P(W())],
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

/** Frayeur d'un monstre : 1 pour un coût de 1-2, 2 pour 3, 3 pour 4 (un enfant à rendre compte dans le coût). */
export const fearOf = (cost: CostSlot[]): number => (cost.length <= 2 ? 1 : cost.length - 1);

export function buildDeck(): Card[] {
  const cards: Card[] = [];
  for (const [family, defs] of BY_FAMILY) {
    for (const [name, c, effect, kids] of defs) {
      const id = cards.length;
      const slots = cost(c);
      const size = Array<CostSlot>(slots.length + (kids ?? 0)).fill('any');
      const card: Card = { id, name, family, cost: slots, fear: fearOf(size), effect, back: backFor(id) };
      if (kids) card.kids = kids;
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
/** Frayeur imprimée (un cran au-dessus de celle à atteindre) : courbe lissée autour de 2-3 → à atteindre 1/2/3/4 = 4/12/12/8. */
const CHILD_FEARS = [...Array(4).fill(2), ...Array(12).fill(3), ...Array(12).fill(4), ...Array(8).fill(5)] as number[];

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
    return { id, name: CHILD_NAMES[id], kind, fear: need, phobia, bonus, points };
  });
}
