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
  /** Créer : après la création, piocher +draw ressources (façon Race for the Galaxy). */
  | { kind: 'buildDraw'; draw: number }
  /** Repos : piocher +draw ressources. */
  | { kind: 'rest'; draw: number }
  /** Repos : gagner des trophées (points). */
  | { kind: 'trophy'; points: number };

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
    case 'trophy':
      return 'repos';
  }
}

/** Comment un monstre rapporte des points en fin de partie. */
export type Score =
  /** Points fixes. */
  | { kind: 'fixed'; points: number }
  /** X points par matériau de ce type dans le coût de tes monstres (lui compris). */
  | { kind: 'perMaterial'; material: Material; points: number }
  /** X points par monstre de cette famille (lui compris). */
  | { kind: 'perFamily'; family: Family; points: number }
  /** X points par famille différente parmi tes monstres. */
  | { kind: 'perDistinctFamily'; points: number };

export interface Card {
  id: number;
  name: string;
  family: Family;
  /** Matériaux requis pour créer le monstre (2 à 4). */
  cost: Material[];
  score: Score;
  passive: Effect;
  active: Effect;
  /** Dos de la carte : la ressource qu'elle fournit (1 matériau, ou 2 au choix). */
  back: Material[];
}

export interface Monster {
  card: Card;
  /** Un monstre activé est épuisé jusqu'au prochain Repos : plus d'actif ni de passif. */
  exhausted: boolean;
}
