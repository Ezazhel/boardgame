/** Les 4 matériaux qu'on trouve au dos des cartes. */
export type Material = 'corps' | 'tete' | 'pied' | 'main';
export const MATERIALS: readonly Material[] = ['corps', 'tete', 'pied', 'main'];

/** Les 4 familles de monstres. */
export type Family = 'rond' | 'triangle' | 'carre' | 'croix';
export const FAMILIES: readonly Family[] = ['rond', 'triangle', 'carre', 'croix'];

/** Les 4 actions : Piocher, Effrayer (envoyer en mission), Créer, Se reposer. */
export type ActionId = 'piocher' | 'envoyer' | 'creer' | 'repos';
export const ACTIONS: readonly ActionId[] = ['piocher', 'envoyer', 'creer', 'repos'];

/** Chaque carte de la rivière donne l'action de sa famille ; les monstres de cette famille la renforcent. */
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
 * L'effet d'un monstre, lié à l'action de sa famille.
 * - actif : quand la rivière donne cette action, on peut activer le monstre ; il ajoute son effet, puis il est épuisé ;
 * - passif (`passive`) : il ne s'active pas ; son effet s'ajoute à chaque fois que l'action a lieu, tant que le monstre n'est pas épuisé.
 */
export type Effect = EffectCore & { passive?: boolean };

type EffectCore =
  /** Pioche : +`cards` carte(s) ; avec `plus`, plutôt 1 carte visible (rivière, dessus du cimetière) qui donne ce morceau. */
  | { kind: 'piocher'; cards: number; plus?: Material }
  /** Effrayer : +Frayeur, un symbole de famille (pour la phobie), ou +1 Frayeur à chaque monstre de la famille `each` de l'équipe (passif : la Goule n'a pas à y être). */
  | { kind: 'envoyer'; fear: number; symbol?: Family; each?: Family }
  /**
   * Créer — convertisseur : 1 carte qui donne `from` ('*' : n'importe quelle carte) paie 1 morceau `to` ('*' : au choix).
   * Chaque convertisseur sert une fois par création ; on peut en cumuler plusieurs.
   */
  | { kind: 'substitute'; from: Material | '*'; to: Material | '*' }
  /** Créer (activé) : gagne 1 morceau (`'*'` : au choix), seulement pour cette création. */
  | { kind: 'gain'; material: Material | '*' }
  /** Créer : après avoir créé un monstre, pioche 1 carte. */
  | { kind: 'buildDraw' }
  /** Repos : +`draw` carte(s) ; avec `plus`, plutôt 1 carte visible qui donne ce morceau. */
  | { kind: 'rest'; draw: number; plus?: Material }
  /** Repos : réactive un monstre de plus, de cette famille (sans `family` : n'importe lequel). */
  | { kind: 'reactive'; family?: Family }
  /** Sans effet : il ne s'active pas, mais rapporte +1 point. */
  | { kind: 'aucun' };

/** L'action que renforce cet effet (aucune pour un monstre sans effet). */
export function effectAction(e: Effect): ActionId | null {
  switch (e.kind) {
    case 'piocher':
      return 'piocher';
    case 'envoyer':
      return 'envoyer';
    case 'substitute':
    case 'gain':
    case 'buildDraw':
      return 'creer';
    case 'rest':
    case 'reactive':
      return 'repos';
    case 'aucun':
      return null;
  }
}

/** Un emplacement de coût : un matériau précis, ou n'importe lequel. */
export type CostSlot = Material | 'any';

export interface Card {
  id: number;
  name: string;
  family: Family;
  /** Matériaux à payer (1 à 4) ; « any » = n'importe quel matériau (joker). */
  cost: CostSlot[];
  /** Une carte de cette famille à sacrifier en plus des morceaux (monstres chers). */
  famCost?: Family;
  /** Frayeur qu'apporte ce monstre quand il effraie (1 à 3, selon son coût). */
  fear: number;
  /** Points en fin de partie (hexagone sous la Frayeur) : 0 à 3, selon le coût. */
  points: number;
  effect: Effect;
  /** Morceau que donne la carte quand on la sacrifie. */
  back: Material[];
}

export interface Monster {
  card: Card;
  /**
   * Un monstre qui a effrayé est épuisé (incliné) : il ne s'active plus, ne part plus, et son passif ne sert plus.
   * Au début du tour de son joueur, un monstre incliné face visible se redresse ; puis ceux face cachée se retournent, toujours inclinés.
   */
  exhausted: boolean;
  /** Face cachée : épuisé ce tour-ci (il a effrayé). Le violet ne le redresse pas. */
  hidden?: boolean;
}

/** Les 4 villes des enfants pas sages : on les collectionne. */
export type ChildKind = 'paris' | 'tokyo' | 'rio' | 'quebec';
export const CHILD_KINDS: ChildKind[] = ['paris', 'tokyo', 'rio', 'quebec'];

/** Un enfant pas sage, dans la rivière des enfants : on l'effraie avec une équipe de monstres prêts. */
export interface Child {
  id: number;
  name: string;
  kind: ChildKind;
  /** Frayeur totale que doit atteindre l'équipe. */
  fear: number;
  /** Si présent : il a peur de cette famille ; l'équipe doit en compter un (ou une Goule le donne). */
  phobia?: Family; // toujours présent dans le paquet
  /** Bonus immédiat (⚡) quand on l'effraie. */
  bonus?: ChildBonus;
  /** Points rapportés. */
  points: number;
}

/** Bonus immédiat d'un enfant (⚡), au moment où on l'effraie. */
export type ChildBonus =
  | { kind: 'pioche'; cards: number }
  | { kind: 'regard'; look: number; keep: number }
  /** Un monstre épuisé redevient prêt. */
  | { kind: 'reactive' }
  /** Créer un monstre (sans bonus). */
  | { kind: 'creer' };
