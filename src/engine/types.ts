/** Les 4 matériaux qu'on trouve au dos des cartes. */
export type Material = 'corps' | 'tete' | 'pied' | 'main';
export const MATERIALS: readonly Material[] = ['corps', 'tete', 'pied', 'main'];

/** Les 4 familles de monstres. */
export type Family = 'rond' | 'triangle' | 'carre' | 'croix';
export const FAMILIES: readonly Family[] = ['rond', 'triangle', 'carre', 'croix'];

/** Les 4 cartes action de départ. */
export type ActionId = 'ramasser' | 'fouiller' | 'creer' | 'repos';
export const ACTIONS: readonly ActionId[] = ['ramasser', 'fouiller', 'creer', 'repos'];

/** Chaque action active les monstres d'une famille. */
export const ACTION_FAMILY: Record<ActionId, Family> = {
  ramasser: 'rond',
  fouiller: 'triangle',
  creer: 'carre',
  repos: 'croix',
};
export const FAMILY_ACTION: Record<Family, ActionId> = {
  rond: 'ramasser',
  triangle: 'fouiller',
  carre: 'creer',
  croix: 'repos',
};

/**
 * Les 6 pouvoirs du jeu. Un même pouvoir sert en passif (toujours actif)
 * ou en actif (quand on pose la carte action sur le monstre).
 */
export type Effect =
  /** Ramasser : piocher +draw cartes, en garder +keep. */
  | { kind: 'ramasser'; draw: number; keep: number }
  /** Fouiller : regarder +look cartes du cimetière, en prendre +take. */
  | { kind: 'fouiller'; look: number; take: number }
  /** Créer : un matériau `from` peut payer un `to` ('*' = n'importe lequel). */
  | { kind: 'substitute'; from: Material; to: Material | '*' }
  /** Créer : ignorer un matériau du coût ('*' = au choix). */
  | { kind: 'ignore'; material: Material | '*' }
  /** Créer, puis piocher 1 carte : une ressource, une idée de monstre, ou le dessus du cimetière. */
  | { kind: 'buildDraw'; from: DrawSource }
  /** Repos : piocher +draw ressources et gagner des trophées (points). */
  | { kind: 'rest'; draw: number; trophies: number }
  /** Déclencheur : gagner des 🏆 quand une condition se produit. */
  | { kind: 'trophy'; when: TrophyWhen; points: number };

/** Quand un déclencheur de trophées se produit. */
export type TrophyWhen =
  /** Créer un monstre de cette famille. */
  | { on: 'buildFamily'; family: Family }
  /** Créer un monstre dont le coût contient ce matériau. */
  | { on: 'buildMaterial'; material: Material }
  /** Ramasser : garder au moins une ressource de ce matériau. */
  | { on: 'keep'; material: Material };

/**
 * Ce que donne « Créer, puis… » :
 * - ressource : dessus de la pioche, dans tes ressources ;
 * - monstre : dessus de la pioche, dans ta main (idée) ;
 * - cimetiere : dessus du cimetière, dans ta main (idée).
 */
export type DrawSource = 'ressource' | 'monstre' | 'cimetiere';

/** L'action à laquelle un pouvoir s'applique. */
export function effectAction(e: Effect): ActionId {
  switch (e.kind) {
    case 'ramasser':
      return 'ramasser';
    case 'fouiller':
      return 'fouiller';
    case 'substitute':
    case 'ignore':
    case 'buildDraw':
      return 'creer';
    case 'rest':
      return 'repos';
    case 'trophy':
      return e.when.on === 'keep' ? 'ramasser' : 'creer';
  }
}

/** Un emplacement de coût : un matériau précis, ou n'importe lequel. */
export type CostSlot = Material | 'any';

/**
 * Condition d'un monstre (bord droit de la carte), façon Journey - Horizon :
 * elle se lit avec les points (bord gauche) de son voisin de droite dans la grille,
 * « N points par … » compté sur toute la grille.
 */
export type Condition =
  /** Par monstre de cette famille dans la grille. */
  | { kind: 'family'; family: Family }
  /** Par monstre de la grille dont le coût contient ce matériau. */
  | { kind: 'material'; material: Material };

export interface Card {
  id: number;
  name: string;
  family: Family;
  /** Matériaux à payer (1 à 4) ; « any » = n'importe quel matériau. */
  cost: CostSlot[];
  /** Bord gauche : points par occurrence de la condition du voisin de gauche (1 ou 2 selon le coût). */
  points: number;
  /** Bord droit : la condition que lit le voisin de droite. */
  condition: Condition;
  /** Les Dormeurs (✚) n'ont pas de passif. */
  passive: Effect | null;
  active: Effect;
  /** Dos de la carte : la ressource qu'elle fournit (1 matériau, ou 2 au choix). */
  back: Material[];
}

/** La grille de chaque joueur : 3 × 3 cases, numérotées ligne par ligne (0 à 8). */
export const GRID = 3;

export interface Monster {
  card: Card;
  /** Case de la grille (ligne × 3 + colonne). */
  slot: number;
  /**
   * Un monstre activé est épuisé jusqu'au prochain Repos : plus d'actif ni de passif.
   * Les Dormeurs (✚) ne s'épuisent jamais.
   */
  exhausted: boolean;
}
