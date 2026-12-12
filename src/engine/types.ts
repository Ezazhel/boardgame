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
  /** Repos : piocher +draw ressources. */
  | { kind: 'rest'; draw: number }
  /** Gagner des trophées (points). */
  | { kind: 'trophy'; points: number };

export interface Card {
  id: number;
  name: string;
  family: Family;
  /** Matériaux requis pour créer le monstre (2 à 4). */
  cost: Material[];
  points: number;
  passive: Effect;
  active: Effect;
  /** Dos de la carte : la ressource qu'elle fournit (1 matériau, ou 2 au choix). */
  back: Material[];
}

export interface Monster {
  card: Card;
  /** Un monstre activé est inutilisable jusqu'au prochain Repos. */
  exhausted: boolean;
}
