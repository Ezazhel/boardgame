/** Les 36 cartes du Roi Taquin (les 4 Rois sont à part : un par joueur). */

export type Family = 'bouclier' | 'taverne' | 'ble' | 'couronne';
/** Effet en haut à gauche : la Botte déplace le Roi, l'Échange permute deux cartes. */
export type Effect = 'botte' | 'echange';

export interface Card {
  id: number;
  family: Family;
  effect: Effect;
  /** Taverne : la famille de ses clients (3 pt par client adjacent). */
  client?: Family;
  /** Bouclier : cases (0 à 8, de gauche à droite puis de haut en bas) où il vaut 3 pt. */
  blue?: number[];
  /** Bouclier : la case où il vaut 5 pt. */
  brown?: number;
}

export const FAMILIES: Family[] = ['bouclier', 'taverne', 'ble', 'couronne'];

/**
 * Motifs des Boucliers, lus sur les visuels (B = 3 pt, R = 5 pt, . = 0).
 * Chaque chaîne décrit la grille ligne par ligne.
 */
const SHIELDS = [
  '.B. .R. .B.',
  '... BB. .R.',
  '... .BR .B.',
  '.B. RB. ...',
  '... .B. .BR',
  '... .B. RB.',
  '.BR .B. ...',
  '.R. .BB ...',
  'RB. .B. ...',
];

function shield(id: number, motif: string): Card {
  const cells = motif.replaceAll(' ', '').split('');
  return {
    id,
    family: 'bouclier',
    effect: 'botte',
    blue: cells.flatMap((c, i) => (c === 'B' ? [i] : [])),
    brown: cells.indexOf('R'),
  };
}

const TAVERN_CLIENTS: Family[] = ['bouclier', 'bouclier', 'bouclier', 'couronne', 'couronne', 'couronne', 'ble', 'ble', 'ble'];

export const CARDS: Card[] = [
  ...SHIELDS.map((m, i) => shield(i, m)),
  ...TAVERN_CLIENTS.map((client, i): Card => ({ id: 9 + i, family: 'taverne', effect: 'botte', client })),
  ...Array.from({ length: 9 }, (_, i): Card => ({ id: 18 + i, family: 'ble', effect: 'echange' })),
  ...Array.from({ length: 9 }, (_, i): Card => ({ id: 27 + i, family: 'couronne', effect: 'echange' })),
];

export const card = (id: number): Card => CARDS[id];
