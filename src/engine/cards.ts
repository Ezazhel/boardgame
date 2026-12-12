import type { Card, Child, CostSlot, DrawSource, Effect, Family, Material, Trait, TrophyWhen } from './types.ts';
import { CHILD_KINDS, FAMILIES, MATERIALS } from './types.ts';

// Raccourcis pour écrire la liste des cartes.
// Pouvoirs
// Anciennes valeurs Ramasser (pioche, gardée) → Piocher +1 ou +2 cartes.
const R = (draw: number, keep: number): Effect => ({ kind: 'piocher', cards: draw + keep >= 3 ? 2 : 1 });
// Anciennes valeurs Fouiller (regardée, prise) → Envoyer +1 à +3 Frayeur.
const F = (look: number, take: number): Effect => ({ kind: 'envoyer', fear: Math.min(3, Math.max(1, look + take)) });
const S = (from: Material, to: Material | '*'): Effect => ({ kind: 'substitute', from, to });
const I = (material: Material | '*'): Effect => ({ kind: 'ignore', material });
const D = (from: DrawSource): Effect => ({ kind: 'buildDraw', from });
const Z = (draw: number, trophies = 0): Effect => ({ kind: 'rest', draw, trophies });
const T = (when: TrophyWhen, points = 1): Effect => ({ kind: 'trophy', when, points });
// Ancien score fixe (ignoré : le scoring se fait en grille)
const P = (points: number): number => points;

const LETTER: Record<string, CostSlot> = { C: 'corps', T: 'tete', P: 'pied', M: 'main', X: 'any' };
const cost = (s: string): CostSlot[] => [...s].map((c) => LETTER[c]);

/**
 * [nom, coût (C=Corps T=Tête P=Pied M=Main X=n'importe lequel), score, passif, actif]
 *
 * Coûts de 1 à 4 : on peut foncer sur les petits monstres ou viser les gros.
 * Un ❔ (X) se paie avec n'importe quel matériau : ces monstres sont plus faciles,
 * mais leurs effets et leurs points sont plus faibles.
 *
 * Lien croisé : l'actif sert l'action de la famille, le passif sert
 * toujours une AUTRE action. Jouer un monstre l'épuise : il perd son passif
 * jusqu'au repos. Les Dormeurs coûtent cher (3-4), n'ont pas de passif, mais un
 * actif fort, des points fixes, et ne s'épuisent jamais.
 */
type Def = [string, string, number, Effect | null, Effect];

/** ● Rond — Charognards. Actif sur Ramasser ; passifs sur Fouiller / Créer / Repos. */
const ROND: Def[] = [
  ['Rat-Glouton', 'C', P(1), F(1, 0), R(1, 0)],
  ['Pie Voleuse', 'T', P(1), Z(1), R(1, 0)],
  ['Asticot', 'X', P(0), Z(1), R(1, 0)],
  ['Corbeau Recousu', 'TM', P(1), T({ on: 'buildFamily', family: 'triangle' }), R(1, 1)],
  ['Chiffonnier', 'MM', P(1), S('pied', 'main'), R(2, 1)],
  ['Charognard Errant', 'XX', P(1), F(1, 0), R(1, 1)],
  ['Fouine Cousue', 'CTP', P(2), T({ on: 'buildFamily', family: 'rond' }, 2), R(2, 1)],
  ['Ramasse-Os', 'CCM', P(2), I('corps'), R(3, 1)],
  ['Hyène de Crypte', 'TPX', P(2), D('cimetiere'), R(1, 1)],
  ['Mille-Poches', 'CTPM', P(4), F(1, 1), R(2, 2)],
  ['Vautrin', 'CCTP', P(5), Z(1), R(2, 1)],
  ['Grand Récupérateur', 'TTPM', P(4), T({ on: 'buildFamily', family: 'carre' }, 2), R(3, 2)],
  ['Cafard', 'P', P(1), D('pioche'), R(1, 0)],
  ['Musaraigne', 'M', P(1), F(1, 0), R(0, 1)],
  ['Goupil Recousu', 'CP', P(1), T({ on: 'buildMaterial', material: 'pied' }), R(1, 1)],
  ['Corneille', 'TX', P(1), Z(1), R(2, 0)],
  ['Blaireau Fouisseur', 'CPP', P(2), F(1, 0), R(2, 1)],
  ['Vautour Gris', 'TMX', P(2), T({ on: 'buildFamily', family: 'croix' }), R(1, 1)],
  ['Ogre Ramasseur', 'CCPM', P(4), D('pioche'), R(2, 2)],
  ['Roi des Rats', 'TTMM', P(5), Z(1), R(3, 1)],
];

/** ▲ Triangle — Goules. Actif sur Fouiller ; passifs sur Ramasser / Créer / Repos. */
const TRIANGLE: Def[] = [
  ['Goule Pâle', 'C', P(1), R(1, 0), F(1, 0)],
  ['Fossoyeur', 'P', P(1), T({ on: 'draw', material: 'tete' }), F(1, 0)],
  ['Ver de Caveau', 'X', P(0), R(1, 0), F(1, 0)],
  ['Taupe Nécrophage', 'PP', P(1), S('corps', 'pied'), F(1, 1)],
  ['Creuse-Tombe', 'CM', P(1), D('pioche'), F(2, 1)],
  ['Rôdeur des Tombes', 'XX', P(1), Z(1), F(1, 1)],
  ["Liseur d'Épitaphes", 'TTM', P(2), Z(0, 1), F(1, 1)],
  ['Exhumeur', 'CTP', P(2), T({ on: 'buildMaterial', material: 'corps' }), F(1, 1)],
  ['Veuve Grise', 'TPX', P(2), S('main', 'tete'), F(1, 1)],
  ['Archiviste Mort', 'CTTM', P(4), I('tete'), F(2, 2)],
  ['Spectre Curieux', 'TPPM', P(4), T({ on: 'buildFamily', family: 'rond' }, 2), F(1, 1)],
  ['Grande Goule', 'CCTM', P(5), Z(2), F(3, 2)],
  ['Larve Blême', 'T', P(1), Z(1), F(1, 0)],
  ['Chauve-Souris', 'M', P(1), T({ on: 'draw', material: 'corps' }), F(1, 0)],
  ['Pilleur de Linceuls', 'TP', P(1), R(1, 0), F(1, 1)],
  ['Rat de Bibliothèque', 'MX', P(1), S('pied', '*'), F(1, 0)],
  ['Croque-Mort', 'CCT', P(2), T({ on: 'buildFamily', family: 'croix' }), F(2, 1)],
  ['Pleureuse', 'PMM', P(2), Z(1), F(1, 1)],
  ['Nécrophage Ancien', 'CTPP', P(4), R(1, 1), F(2, 1)],
  ['Reine des Goules', 'TTPM', P(5), T({ on: 'buildFamily', family: 'triangle' }, 2), F(2, 2)],
];

/** ■ Carré — Golems. Actif sur Créer ; passifs sur Ramasser / Fouiller / Repos. */
const CARRE: Def[] = [
  ["Golem d'Argile", 'C', P(1), R(1, 0), I('corps')],
  ['Rapiéceur', 'M', P(1), T({ on: 'draw', material: 'pied' }), I('main')],
  ['Pantin', 'X', P(0), F(1, 0), D('pioche')],
  ['Couturier', 'MT', P(1), F(1, 0), S('main', '*')],
  ['Greffeur', 'TC', P(1), F(0, 1), D('pioche')],
  ['Bricoleur', 'XX', P(1), Z(1), D('cimetiere')],
  ['Assembleur', 'CTM', P(2), R(0, 1), I('*')],
  ['Chimère Boulonnée', 'CPP', P(2), Z(1), I('*')],
  ['Mécanos', 'CTX', P(2), T({ on: 'draw', material: 'main' }), I('*')],
  ['Patchwork', 'CTPM', P(4), F(1, 1), I('*')],
  ['Titan de Briques', 'CCPP', P(5), Z(1), I('*')],
  ['Colosse', 'CTTM', P(4), R(1, 1), T({ on: 'buildFamily', family: 'triangle' }, 2)],
  ['Boulon', 'T', P(1), Z(1), I('tete')],
  ['Poupée Cousue', 'P', P(1), R(1, 0), D('cimetiere')],
  ['Golem de Chiffons', 'PM', P(1), T({ on: 'draw', material: 'corps' }), S('pied', '*')],
  ['Automate', 'CX', P(1), F(1, 0), I('*')],
  ['Golem de Fer', 'CCM', P(2), R(1, 0), D('pioche')],
  ['Horloger Mort', 'TPX', P(2), F(0, 1), I('*')],
  ['Béhémoth', 'CCTP', P(5), R(0, 1), I('*')],
  ['Golem Primordial', 'CTPP', P(4), T({ on: 'draw', material: 'tete' }), D('pioche')],
];

/** ✚ Croix — Dormeurs. Chers (3-4), points fixes, pas de passif ; actif fort sur Se reposer, jamais épuisés. */
const CROIX: Def[] = [
  ['Somnambule', 'CPT', P(2), null, Z(2)],
  ['Momie Lasse', 'CMM', P(2), null, Z(1, 1)],
  ['Gisant', 'CCT', P(2), null, Z(2)],
  ['Veilleur', 'TTP', P(2), null, Z(1, 1)],
  ['Linceul', 'CPM', P(2), null, Z(2, 1)],
  ['Berceuse', 'TMM', P(2), null, Z(3)],
  ['Dormeur du Caveau', 'CTX', P(1), null, Z(1, 1)],
  ['Sœur Requiem', 'PPMM', P(4), null, Z(3)],
  ['Vampire Repu', 'CTMM', P(4), null, Z(2, 1)],
  ['Liche Endormie', 'CTPM', P(4), null, Z(2, 2)],
  ['Sablier', 'TPMM', P(4), null, Z(3, 1)],
  ['Grand Sommeil', 'CCTT', P(4), null, Z(1, 2)],
  ['Rêveur', 'PPT', P(2), null, Z(2)],
  ['Insomniaque', 'CMX', P(1), null, Z(1, 1)],
  ['Marchand de Sable', 'TPM', P(2), null, Z(1, 1)],
  ['Belle Endormie', 'CTPP', P(4), null, Z(2, 1)],
  ['Ours Hibernant', 'CCPM', P(4), null, Z(3)],
  ['Dame Blanche', 'TTMM', P(4), null, Z(1, 2)],
  ['Gardien du Tombeau', 'CCTM', P(4), null, Z(2, 1)],
  ['Morphée Cousu', 'CPMM', P(4), null, Z(3, 1)],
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

export function buildDeck(): Card[] {
  const cards: Card[] = [];
  for (const [family, defs] of BY_FAMILY) {
    for (const [name, c, , passive, active] of defs) {
      const id = cards.length;
      const slots = cost(c);
      cards.push({ id, name, family, cost: slots, fear: fearOf(slots), points: pointsOf(slots), passive, active, back: backFor(id) });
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

/**
 * Les enfants pas sages. Points = Frayeur − 1, +1 s'ils ont un trait
 * (« a peur des ▲ », « un 💀 dans l'équipe ») : plus dur à monter, mieux payé.
 */
export function buildChildren(): Child[] {
  return CHILD_FEARS.map((fear, id) => {
    const traitAt = id % 2 === 1;
    const k = Math.floor(id / 2);
    const trait: Trait | undefined = !traitAt
      ? undefined
      : k % 2 === 0
        ? { kind: 'family', family: FAMILIES[(k / 2) % 3] } // ●▲■ : les Dormeurs ne font peur à personne
        : { kind: 'material', material: MATERIALS[((k - 1) / 2) % 4] };
    // Chaque groupe de 4 enfants a une sorte de chaque : 9 par sorte, Frayeurs bien réparties.
    const kind = CHILD_KINDS[(id + Math.floor(id / 4)) % 4];
    return { id, name: CHILD_NAMES[id], kind, fear, trait, points: fear - 1 + (trait ? 1 : 0), trophies: 0 };
  });
}
