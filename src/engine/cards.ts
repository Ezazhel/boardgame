import type { Card, Child, ChildBonus, CostSlot, DrawSource, Effect, Family, Material } from './types.ts';
import { CHILD_KINDS, FAMILIES, MATERIALS } from './types.ts';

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
const I = (material: Material | '*'): Effect => ({ kind: 'ignore', material });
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
type Def = [string, string, Effect];

/** ● Rond — Charognards : Pioche. */
const ROND: Def[] = [
  ['Rat-Glouton', 'C', Pi(2, 'tete')],
  ['Pie Voleuse', 'T', Pi(2, 'main')],
  ['Asticot', 'X', Re(3, 2)],
  ['Cafard', 'P', Pi(2, 'corps')],
  ['Musaraigne', 'M', Pi(2, 'tete')],
  ['Corbeau Recousu', 'TM', Re(4, 2)],
  ['Chiffonnier', 'MM', Pi(3)],
  ['Charognard Errant', 'XX', Re(3, 2)],
  ['Goupil Recousu', 'CP', Pi(3)],
  ['Corneille', 'TX', Re(4, 2)],
  ['Fouine Cousue', 'CTP', Pi(3, 'main')],
  ['Ramasse-Os', 'CCM', Pi(3, 'corps')],
  ['Hyène de Crypte', 'TPX', Re(5, 3)],
  ['Blaireau Fouisseur', 'CPP', Pi(3, 'pied')],
  ['Vautour Gris', 'TMX', Re(5, 3)],
  ['Mille-Poches', 'CTPM', Pi(4)],
  ['Vautrin', 'CCTP', Pi(3, 'tete')],
  ['Grand Récupérateur', 'TTPM', Re(6, 4)],
  ['Ogre Ramasseur', 'CCPM', Pi(4)],
  ['Roi des Rats', 'TTMM', Pi(3, 'main')],
];

/** ▲ Triangle — Goules : Mission. On les active, leur bonus s'ajoute, puis l'équipe part sans elles. */
const TRIANGLE: Def[] = [
  ['Goule Pâle', 'C', Y('carre')],
  ['Fossoyeur', 'P', Y('croix')],
  ['Ver de Caveau', 'X', Y('rond')],
  ['Taupe Nécrophage', 'PP', Fe(2)],
  ['Creuse-Tombe', 'CM', Y('carre', 1)],
  ['Rôdeur des Tombes', 'XX', Fe(2)],
  ["Liseur d'Épitaphes", 'TTM', Y('rond', 1)],
  ['Exhumeur', 'CTP', Fe(2)],
  ['Veuve Grise', 'TPX', Y('carre', 1)],
  ['Archiviste Mort', 'CTTM', Fe(3)],
  ['Spectre Curieux', 'TPPM', Y('triangle', 2)],
  ['Grande Goule', 'CCTM', Fe(4)],
  ['Larve Blême', 'T', Y('rond')],
  ['Chauve-Souris', 'M', Y('rond')],
  ['Pilleur de Linceuls', 'TP', Y('triangle')],
  ['Rat de Bibliothèque', 'MX', Y('carre')],
  ['Croque-Mort', 'CCT', Fe(3)],
  ['Pleureuse', 'PMM', Y('croix', 1)],
  ['Nécrophage Ancien', 'CTPP', Y('rond', 2)],
  ['Reine des Goules', 'TTPM', Fe(4)],
];

/** ■ Carré — Golems : Créer. */
const CARRE: Def[] = [
  ["Golem d'Argile", 'C', I('corps')],
  ['Rapiéceur', 'M', I('main')],
  ['Pantin', 'X', D('pioche')],
  ['Couturier', 'MT', S('main', '*')],
  ['Greffeur', 'TC', D('pioche')],
  ['Bricoleur', 'XX', D('cimetiere')],
  ['Assembleur', 'CTM', I('*')],
  ['Chimère Boulonnée', 'CPP', I('*')],
  ['Mécanos', 'CTX', I('*')],
  ['Patchwork', 'CTPM', I('*')],
  ['Titan de Briques', 'CCPP', I('*')],
  ['Colosse', 'CTTM', I('*')],
  ['Boulon', 'T', I('tete')],
  ['Poupée Cousue', 'P', D('cimetiere')],
  ['Golem de Chiffons', 'PM', S('pied', '*')],
  ['Automate', 'CX', I('*')],
  ['Golem de Fer', 'CCM', D('pioche')],
  ['Horloger Mort', 'TPX', I('*')],
  ['Béhémoth', 'CCTP', I('*')],
  ['Golem Primordial', 'CTPP', D('pioche')],
];

/** ✚ Croix — Dormeurs : Repos. Chers (3-4) ; leur repos donne des cartes ou des trophées. */
const CROIX: Def[] = [
  ['Somnambule', 'CPT', Z(2)],
  ['Momie Lasse', 'CMM', Z(1, 1)],
  ['Gisant', 'CCT', Z(2)],
  ['Veilleur', 'TTP', Z(1, 1)],
  ['Linceul', 'CPM', Z(2, 1)],
  ['Berceuse', 'TMM', Z(3)],
  ['Dormeur du Caveau', 'CTX', Z(1, 1)],
  ['Sœur Requiem', 'PPMM', Z(3)],
  ['Vampire Repu', 'CTMM', Z(2, 1)],
  ['Liche Endormie', 'CTPM', Z(2, 2)],
  ['Sablier', 'TPMM', Z(3, 1)],
  ['Grand Sommeil', 'CCTT', Z(1, 2)],
  ['Rêveur', 'PPT', Z(2)],
  ['Insomniaque', 'CMX', Z(1, 1)],
  ['Marchand de Sable', 'TPM', Z(1, 1)],
  ['Belle Endormie', 'CTPP', Z(2, 1)],
  ['Ours Hibernant', 'CCPM', Z(3)],
  ['Dame Blanche', 'TTMM', Z(1, 2)],
  ['Gardien du Tombeau', 'CCTM', Z(2, 1)],
  ['Morphée Cousu', 'CPMM', Z(3, 1)],
];

const BY_FAMILY: [Family, Def[]][] = [
  ['rond', ROND],
  ['triangle', TRIANGLE],
  ['carre', CARRE],
  ['croix', CROIX],
];

/**
 * Le dos d'une carte : chaque famille a 3 dos de chaque matériau,
 * et une carte sur 6 a un dos double (« X / Y »).
 */
function backFor(index: number): Material[] {
  // Une carte sur 6 a un dos double ; ils tournent sur les 4 matériaux.
  if (index % 6 === 5) {
    const k = Math.floor(index / 6);
    return [MATERIALS[k % 4], MATERIALS[(k + 1) % 4]];
  }
  // Les dos simples tournent aussi, en sautant les doubles.
  const singlesBefore = index - Math.floor((index + 1) / 6);
  return [MATERIALS[singlesBefore % 4]];
}

/** Frayeur d'un monstre : 1 pour un coût de 1-2, 2 pour 3, 3 pour 4. */
export const pointsOf = (cost: CostSlot[]): number => cost.length - 1;
export const fearOf = (cost: CostSlot[]): number => (cost.length <= 2 ? 1 : cost.length - 1);

/** Les deux monstres de départ d'un joueur : ● Pioche 2 et ■ Créer. Hors pioche, jamais sacrifiés ni envoyés. */
export function starters(player: number): Card[] {
  const base = { cost: [], fear: 0, points: 0, back: [], starter: true };
  return [
    { ...base, id: 1000 + player * 2, name: 'Charognard de départ', family: 'rond', effect: { kind: 'piocher', cards: 2 } },
    { ...base, id: 1001 + player * 2, name: 'Golem de départ', family: 'carre', effect: { kind: 'creer' } },
  ];
}

export function buildDeck(): Card[] {
  const cards: Card[] = [];
  for (const [family, defs] of BY_FAMILY) {
    for (const [name, c, effect] of defs) {
      const id = cards.length;
      const slots = cost(c);
      cards.push({ id, name, family, cost: slots, fear: fearOf(slots), points: pointsOf(slots), effect, back: backFor(id) });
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
    return { id, name: CHILD_NAMES[id], kind, fear: fear - 1, phobia, bonus, points, trophies: 0, team: [] };
  });
}
