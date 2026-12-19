import type { Card, Child, ChildBonus, CostSlot, Effect, Family, Material } from './types.ts';
import { CHILD_KINDS, FAMILIES, MATERIALS } from './types.ts';

// Raccourcis pour écrire la liste des cartes.
/** Pioche 1 carte ; Pi(0, m) = plutôt 1 carte visible qui donne ce morceau. */
const Pi = (cards: number, plus?: Material): Effect => (plus ? { kind: 'piocher', cards, plus } : { kind: 'piocher', cards });
/** Goule : un symbole de famille pour la phobie de l'enfant. */
const Y = (symbol: Family): Effect => ({ kind: 'envoyer', fear: 0, symbol });
/** Goule (passif) : les monstres de cette famille ont +1 Frayeur quand ils effraient, que la Goule soit dans l'équipe ou non. */
const Ea = (each: Family): Effect => ({ kind: 'envoyer', fear: 0, each });
const S = (from: Material | '*', to: Material | '*'): Effect => ({ kind: 'substitute', from, to });
/** Golem ou Charognard activé : gagne 1 morceau pour cette création ('*' : au choix). */
/** Passif ∞ : à chaque Créer, 1 morceau gagné (une réduction permanente). */
const G = (material: Material | '*'): Effect => ({ kind: 'gain', material, passive: true });
/** Golem (passif) : après chaque création, pioche 1. */
const B: Effect = { kind: 'buildDraw' };
/** Sans effet : +1 Frayeur. */
const N: Effect = { kind: 'aucun' };
const Z = (draw: number): Effect => ({ kind: 'rest', draw });
/** Repos : 1 carte visible qui donne ce morceau. */
const Zp = (plus: Material): Effect => ({ kind: 'rest', draw: 0, plus });
/** Repos : réactive un monstre de plus, de cette famille (sans famille : n'importe lequel). */
const W = (family?: Family): Effect => (family ? { kind: 'reactive', family } : { kind: 'reactive' });
/** Le même effet, en passif ∞ : il ne s'active pas, il s'ajoute à chaque fois que l'action a lieu. */
const P = (e: Effect): Effect => ({ ...e, passive: true });
/** Convertisseur passif ∞ (façon Gizmos) : à chaque Créer, 1 carte qui donne ce morceau ('*' : n'importe quelle carte) paie 1 morceau au choix. */
const C = (from: Material | '*'): Effect => P(S(from, '*'));

const LETTER: Record<string, CostSlot> = { C: 'corps', T: 'tete', P: 'pied', M: 'main', X: 'any' };
const cost = (s: string): CostSlot[] => [...s].map((c) => LETTER[c]);

/**
 * [nom, coût (C=Corps T=Tête P=Pied M=Main X=n'importe lequel), pouvoir]
 *
 * Coûts de 1 à 4. Pas de passif : un seul pouvoir, la version renforcée de l'action de sa famille,
 * plus forte quand le monstre coûte cher. Les deux monstres de départ font l'action de base.
 */
/** [nom, coût en morceaux, pouvoir, famille d'une carte à sacrifier en plus] */
type Def = [string, string, Effect, Family?];

/**
 * Courbe de coût, par famille de 20 : 6 à 1, 7 à 2, 4 à 3, 3 à 4. Le coût 2 est le cœur du jeu ;
 * les cartes chères sont rares et plus fortes. Joker (X) : exactement un sur les cartes à 3 ou 4 (enfant compris), aucun sur les autres.
 */

/*
 * Effets simplifiés (catalogue des effets) : un effet ne pioche jamais plus d'une carte ; on pioche plus en ayant
 * plusieurs monstres. Coût faible, effet faible : un effet « fort » (moins de contrainte : n'importe quelle carte,
 * n'importe quel morceau, n'importe quel monstre, Frayeur +2) est porté par un monstre plus cher ; les plus chers
 * demandent un enfant. Convertisseurs ∞ (façon Gizmos), à 2 : « 1 morceau précis → au choix ».
 */

/** ● Rond — Charognards : Pioche. */
const ROND: Def[] = [
  ['Rat-Glouton', 'C', Pi(0, 'tete')],
  ['Pie Voleuse', 'T', Pi(0, 'main')],
  ['Asticot', 'T', Pi(0, 'pied')],
  ['Cafard', 'P', Pi(0, 'corps')],
  ['Musaraigne', 'M', G('tete')],
  ['Mulot Recousu', 'C', G('pied')],
  ['Corbeau Recousu', 'TM', C('corps')],
  ['Chiffonnier', 'MM', C('main')],
  ['Charognard Errant', 'PM', Pi(1)],
  ['Goupil Recousu', 'CP', C('tete')],
  ['Corneille', 'TC', Pi(1)],
  ['Fouine Cousue', 'CT', C('pied')],
  ['Blaireau Fouisseur', 'PP', N],
  ['Ramasse-Os', 'CMX', N],
  ['Hyène de Crypte', 'TPX', N],
  ['Vautour Gris', 'TMX', G('*')],
  ['Vautrin', 'CTX', N],
  ['Mille-Poches', 'TPX', Pi(1), 'croix'],
  ['Grand Récupérateur', 'TPMX', Pi(1)],
  ['Roi des Rats', 'CCPX', N],
];

/**
 * ▲ Triangle — Goules : Effrayer. Une Goule activée ajoute un symbole de famille à l'équipe, mais ne part pas.
 * Pas de bonus de Frayeur actif : les petites Goules sont des monstres sans effet (+1), les grandes améliorent une famille (passif ∞).
 */
const TRIANGLE: Def[] = [
  ['Goule Pâle', 'C', Y('carre')],
  ['Fossoyeur', 'P', Y('croix')],
  ['Ver de Caveau', 'M', Y('rond')],
  ['Larve Blême', 'T', Y('triangle')],
  ['Chauve-Souris', 'M', N],
  ['Feu Follet', 'C', N],
  ['Taupe Nécrophage', 'PP', N],
  ['Creuse-Tombe', 'CM', P(Ea('carre'))],
  ['Rôdeur des Tombes', 'TM', N],
  ['Pilleur de Linceuls', 'TP', P(Ea('triangle'))],
  ['Rat de Bibliothèque', 'MP', P(Ea('croix'))],
  ['Pleureuse', 'MM', P(Ea('rond'))],
  ['Exhumeur', 'CT', N],
  ["Liseur d'Épitaphes", 'TMX', N],
  ['Veuve Grise', 'TPX', N],
  ['Croque-Mort', 'CTX', P(Ea('croix'))],
  ['Spectre Curieux', 'PPX', N],
  ['Grande Goule', 'CTMX', N],
  ['Reine des Goules', 'TPMX', P(Ea('triangle'))],
  ['Nécrophage Ancien', 'CPX', P(Ea('rond')), 'rond'],
];

/** ■ Carré — Golems : Créer. */
const CARRE: Def[] = [
  ["Golem d'Argile", 'C', G('corps')],
  ['Rapiéceur', 'M', G('main')],
  ['Boulon', 'T', G('tete')],
  ['Pelote', 'P', G('pied')],
  ['Pantin', 'T', G('tete')],
  ['Poupée Cousue', 'P', G('corps')],
  ['Couturier', 'MT', C('main')],
  ['Greffeur', 'TC', C('corps')],
  ['Bricoleur', 'CP', N],
  ['Golem de Chiffons', 'PM', C('pied')],
  ['Automate', 'CM', G('pied')],
  ['Ravaudeur', 'TP', C('tete')],
  ['Mécanos', 'MP', G('main')],
  ['Assembleur', 'CTX', P(B)],
  ['Chimère Boulonnée', 'CPX', P(B)],
  ['Golem de Fer', 'CMX', G('*')],
  ['Horloger Mort', 'TPX', N],
  ['Béhémoth', 'CTX', G('*'), 'triangle'],
  ['Colosse', 'CTMX', G('*')],
  ['Golem Primordial', 'CTPX', N],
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
  ['Gisant', 'CT', C('pied')],
  ['Linceul', 'PM', Zp('tete')],
  ['Marchand de Sable', 'TP', C('corps')],
  ['Dormeur du Caveau', 'CP', N],
  ['Sablier', 'TM', C('tete')],
  ['Ours Hibernant', 'PP', C('main')],
  ['Vampire Repu', 'CMX', Z(1)],
  ['Belle Endormie', 'CPX', N],
  ['Gardien du Tombeau', 'CTX', N],
  ['Sœur Requiem', 'PMX', N],
  ['Liche Endormie', 'CTPX', W()],
  ['Dame Blanche', 'TMMX', N],
  ['Morphée Cousu', 'PMX', Z(1), 'carre'],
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

/**
 * Points d'un monstre en fin de partie (hexagone) — barème :
 * - +1 par morceau du coût ;
 * - −1 s'il a un passif ∞ ;
 * - +1 s'il n'a pas d'effet ;
 * - +2 s'il demande une carte d'une famille précise.
 */
export const pointsOf = (c: Pick<Card, 'cost' | 'effect' | 'famCost'>): number =>
  c.cost.length - (c.effect.passive ? 1 : 0) + (c.effect.kind === 'aucun' ? 1 : 0) + (c.famCost ? 2 : 0);

export function buildDeck(): Card[] {
  const cards: Card[] = [];
  for (const [family, defs] of BY_FAMILY) {
    for (const [name, c, effect, fam] of defs) {
      const id = cards.length;
      const slots = cost(c);
      const size = Array<CostSlot>(slots.length + (fam ? 1 : 0)).fill('any');
      // Un monstre sans effet est costaud : +1 Frayeur.
      const fear = fearOf(size) + (effect.kind === 'aucun' ? 1 : 0);
      const card: Card = { id, name, family, cost: slots, fear, points: 0, effect, back: backFor(id) };
      if (fam) card.famCost = fam;
      card.points = pointsOf(card);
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
