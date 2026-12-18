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
 * Le pouvoir d'un monstre : une version renforcée de l'action de sa famille.
 * Il sert quand on active le monstre (qui est ensuite grisé jusqu'au repos).
 */
export type Effect = EffectCore & {
  /** 🏆 gagnés quand le pouvoir sert : à l'activation (Pioche), en réussissant la mission (Goule), en créant (Golem), au repos (Dormeur). */
  trophies?: number;
};

type EffectCore =
  /** Pioche N : N cartes, chacune du dessus de la pioche, de la rivière ou du dessus du cimetière ; puis, avec `plus`, 1 carte visible qui donne ce morceau. */
  | { kind: 'piocher'; cards: number; plus?: Material }
  /** Regarde N, garde K : les N cartes du dessus de la pioche ; les autres vont au cimetière. */
  | { kind: 'regard'; look: number; keep: number }
  /** Mission (Goules) : +Frayeur, et/ou un symbole de famille qui compte pour la phobie de l'enfant. */
  | { kind: 'envoyer'; fear: number; symbol?: Family }
  /** Créer, sans bonus (le Golem de départ). */
  | { kind: 'creer' }
  /** Créer : un matériau `from` peut payer un `to` ('*' = n'importe lequel). */
  | { kind: 'substitute'; from: Material; to: Material | '*' }
  /** Créer : ignorer `count` matériau(x) du coût (1 par défaut ; '*' = au choix). */
  | { kind: 'ignore'; material: Material | '*'; count?: number }
  /** Créer, puis piocher 1 carte : de la pioche ou du cimetière. */
  | { kind: 'buildDraw'; from: DrawSource }
  /** Repos : +draw cartes (et des trophées, variantes) ; avec `plus`, puis 1 carte visible qui donne ce morceau. */
  | { kind: 'rest'; draw: number; trophies: number; plus?: Material }
  /**
   * Repos (Dormeurs) : réactive un monstre grisé, de cette famille (sans `family` : n'importe lequel).
   * Tant que le repos remet tous les monstres prêts, cet effet n'ajoute rien : il prendra son sens avec la nouvelle boucle de jeu.
   */
  | { kind: 'reactive'; family?: Family }
  /**
   * Passif ∞ (variante « ramp ») : le monstre ne s'active pas ; tant qu'il est dans ton tableau,
   * il réduit tes coûts (`ignore` : un morceau ignoré à chaque création), ajoute des cartes à tes Piocher (`draw`),
   * de la Frayeur à tes missions (`fear`) ou des cartes à tes repos (`rest`).
   */
  | { kind: 'passive'; action: ActionId; ignore?: Material; draw?: number; fear?: number; rest?: number };

/**
 * Variante de règles en test (simulateur) : « ramp ».
 * - le monstre activé fait son pouvoir et s'épuise ; chaque AUTRE monstre prêt de sa famille ajoute un petit bonus ;
 * - des monstres passifs ∞ ;
 * - mission : seul le plus effrayant reste sous l'enfant, les autres reviennent épuisés.
 */
export const VARIANT: { ramp: boolean; flow: false | 'A' | 'B' } = { ramp: false, flow: false };
/*
 * VARIANT.flow (avec ramp) : rien ne s'épuise ; toute l'équipe reste sous l'enfant ; Se reposer devient « Vacances » :
 * - A : 1 carte, et chaque Dormeur de ton tableau ajoute +1 🏆 (plus ses 🏆) ;
 * - B : un monstre part en vacances (il quitte ton tableau, ses points comptent toujours) pour un effet fort
 *   selon sa famille : ● pioche 4 · ■ crée un monstre en ignorant 2 morceaux · ▲ 🏆 = sa Frayeur · ✚ 3 🏆 + ses 🏆.
 *   Sans monstre : 1 carte.
 */

/** Ce que donne « Créer, puis pioche 1 » : le dessus de la pioche, ou celui du cimetière. */
export type DrawSource = 'pioche' | 'cimetiere';

/** L'action que fait ce pouvoir. */
export function effectAction(e: Effect): ActionId {
  switch (e.kind) {
    case 'piocher':
    case 'regard':
      return 'piocher';
    case 'envoyer':
      return 'envoyer';
    case 'creer':
    case 'substitute':
    case 'ignore':
    case 'buildDraw':
      return 'creer';
    case 'rest':
    case 'reactive':
      return 'repos';
    case 'passive':
      return e.action;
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
  /**
   * Enfants à rendre en plus des morceaux (façon œufs de Wingspan) : on rend un enfant effrayé,
   * il quitte la partie (ses points et sa sorte aussi) ; son équipe part en retraite et compte toujours.
   */
  kids?: number;
  /** Frayeur qu'apporte ce monstre dans une mission (1 à 3, selon son coût). */
  fear: number;
  /** Points en fin de partie (0 à 3, selon son coût) : un gros monstre vaut un enfant moyen. */
  points: number;
  /** Son pouvoir, quand on l'active. */
  effect: Effect;
  /** Morceau que donne la carte quand on la sacrifie (1 matériau, ou 2 au choix ; aucun pour un monstre de départ). */
  back: Material[];
  /** Monstre de départ : chacun en a deux (● Pioche, ■ Créer) ; ils ne partent pas en mission. */
  starter?: boolean;
}

export interface Monster {
  card: Card;
  /** Un monstre activé (ou dont la Goule a mené une mission) est grisé jusqu'au prochain repos. */
  exhausted: boolean;
}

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
  /** Si présent : il a peur de cette famille ; l'équipe doit en compter un (ou une Goule le donne). */
  phobia?: Family;
  /** Bonus immédiat (⚡) quand on l'effraie : une 2e action dans le tour. */
  bonus?: ChildBonus;
  /** Points rapportés. */
  points: number;
  /** Une fois effrayé : les monstres de l'équipe, bloqués sous lui (ils comptent au score). */
  team: Card[];
}

/** Bonus immédiat d'un enfant (⚡), au moment où on l'effraie. */
export type ChildBonus =
  | { kind: 'pioche'; cards: number }
  | { kind: 'regard'; look: number; keep: number }
  /** Un monstre grisé redevient utilisable. */
  | { kind: 'reactive' }
  /** Créer un monstre (sans bonus). */
  | { kind: 'creer' };
