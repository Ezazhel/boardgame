/** Les 4 matériaux qu'on trouve au dos des cartes. */
export type Material = 'corps' | 'tete' | 'pied' | 'main';
export const MATERIALS: readonly Material[] = ['corps', 'tete', 'pied', 'main'];

/** Les 4 familles de monstres. */
export type Family = 'rond' | 'triangle' | 'carre' | 'croix';
export const FAMILIES: readonly Family[] = ['rond', 'triangle', 'carre', 'croix'];

/** Les 4 actions : Piocher, Envoyer en mission, Créer, Se reposer. */
export type ActionId = 'piocher' | 'envoyer' | 'creer' | 'repos';
export const ACTIONS: readonly ActionId[] = ['piocher', 'envoyer', 'creer', 'repos'];

/** Chaque action active les monstres d'une famille. */
export const ACTION_FAMILY: Record<ActionId, Family> = {
  piocher: 'rond',
  envoyer: 'triangle',
  creer: 'carre',
  repos: 'croix',
};
export const FAMILY_ACTION: Record<Family, ActionId> = {
  rond: 'piocher',
  triangle: 'envoyer',
  carre: 'creer',
  croix: 'repos',
};

/**
 * Les 6 pouvoirs du jeu. Un même pouvoir sert en passif (toujours actif)
 * ou en actif (quand on pose la carte action sur le monstre).
 */
export type Effect =
  /** Piocher : +cards cartes. */
  | { kind: 'piocher'; cards: number }
  /** Envoyer en mission : +fear Frayeur pour l'équipe. */
  /** Mission : +Frayeur, et/ou un symbole (famille ou morceau) qui compte pour la phobie de l'enfant. */
  | { kind: 'envoyer'; fear: number; symbol?: Trait }
  /** Créer : un matériau `from` peut payer un `to` ('*' = n'importe lequel). */
  | { kind: 'substitute'; from: Material; to: Material | '*' }
  /** Créer : ignorer un matériau du coût ('*' = au choix). */
  | { kind: 'ignore'; material: Material | '*' }
  /** Créer, puis piocher 1 carte : de la pioche ou du cimetière. */
  | { kind: 'buildDraw'; from: DrawSource }
  /** Repos : piocher +draw cartes et gagner des trophées (points). */
  | { kind: 'rest'; draw: number; trophies: number }
  /** Déclencheur : gagner des 🏆 quand une condition se produit. */
  | { kind: 'trophy'; when: TrophyWhen; points: number };

/** Quand un déclencheur de trophées se produit. */
export type TrophyWhen =
  /** Créer un monstre de cette famille. */
  | { on: 'buildFamily'; family: Family }
  /** Créer un monstre dont le coût contient ce matériau. */
  | { on: 'buildMaterial'; material: Material }
  /** Piocher : prendre au moins une carte qui donne ce matériau. */
  | { on: 'draw'; material: Material };

/** Ce que donne « Créer, puis pioche 1 » : le dessus de la pioche, ou celui du cimetière. */
export type DrawSource = 'pioche' | 'cimetiere';

/** L'action à laquelle un pouvoir s'applique. */
export function effectAction(e: Effect): ActionId {
  switch (e.kind) {
    case 'piocher':
      return 'piocher';
    case 'envoyer':
      return 'envoyer';
    case 'substitute':
    case 'ignore':
    case 'buildDraw':
      return 'creer';
    case 'rest':
      return 'repos';
    case 'trophy':
      return e.when.on === 'draw' ? 'piocher' : 'creer';
  }
}

/** Un emplacement de coût : un matériau précis, ou n'importe lequel. */
export type CostSlot = Material | 'any';

export interface Card {
  id: number;
  name: string;
  family: Family;
  /** Matériaux à payer (1 à 4) ; « any » = n'importe quel matériau. */
  cost: CostSlot[];
  /** Frayeur qu'apporte ce monstre dans une mission (1 à 3, selon son coût). */
  fear: number;
  /** Points en fin de partie (0 à 3, selon son coût) : un gros monstre vaut un enfant moyen. */
  points: number;
  /** Les Dormeurs (✚) n'ont pas de passif. */
  passive: Effect | null;
  active: Effect;
  /** Morceau que donne la carte quand on la sacrifie (1 matériau, ou 2 au choix). */
  back: Material[];
}

export interface Monster {
  card: Card;
  /**
   * Un monstre activé est épuisé jusqu'au prochain Repos : plus d'actif ni de passif.
   * Les Dormeurs (✚) ne s'épuisent jamais.
   */
  exhausted: boolean;
}

/** Ce qu'un enfant exige en plus de la Frayeur : une famille, ou un morceau dans l'équipe. */
export type Trait = { kind: 'family'; family: Family } | { kind: 'material'; material: Material };

/** Les 4 sortes d'enfants pas sages : on les collectionne. */
export type ChildKind = 'gourmand' | 'menteur' | 'capricieux' | 'vandale';
export const CHILD_KINDS: ChildKind[] = ['gourmand', 'menteur', 'capricieux', 'vandale'];

/** Un enfant pas sage, dans la rivière des enfants : on l'effraie en y envoyant une équipe. */
export interface Child {
  id: number;
  name: string;
  kind: ChildKind;
  /** Frayeur totale que doit atteindre l'équipe. */
  fear: number;
  /** Si présent : l'équipe doit compter un monstre de cette famille, ou avec ce morceau dans son coût. */
  trait?: Trait;
  /** Points rapportés. */
  points: number;
  /** 🏆 posés dessus tant qu'il attend dans la rivière : on les gagne en l'effrayant. */
  trophies: number;
  /** Une fois effrayé : les monstres de l'équipe, bloqués sous lui (ils comptent au score). */
  team: Card[];
}
