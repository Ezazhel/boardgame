/** Les quatre familles de clients (couleur des tuiles, icône sous le numéro). */
export type Family = 'humain' | 'loup' | 'sorciere' | 'squelette';
export const FAMILIES: Family[] = ['humain', 'loup', 'sorciere', 'squelette'];

export const FAMILY_NAME: Record<Family, string> = {
  humain: 'Humains',
  loup: 'Loups-garous',
  sorciere: 'Sorcières',
  squelette: 'Squelettes',
};
/** Icône de la famille (public/familles). */
export const FAMILY_ICON: Record<Family, string> = { humain: 'f0', loup: 'f1', sorciere: 'f2', squelette: 'f3' };

/**
 * Effets imprimés dans le cadre blanc.
 * - relations, rotation, musique : à l'arrivée (icône porte) ;
 * - bombe : au départ (icône valise).
 */
export type Effect = 'relations' | 'rotation' | 'musique' | 'bombe';
export const EFFECTS: Effect[] = ['relations', 'rotation', 'musique', 'bombe'];
export const EFFECT_NAME: Record<Effect, string> = {
  relations: 'Relations',
  rotation: 'Rotation',
  musique: 'Musique',
  bombe: 'Bombe',
};
export const EFFECT_TEXT: Record<Effect, string> = {
  relations: 'À l’arrivée : échange deux familles dans le cercle des relations.',
  rotation: 'À l’arrivée : retourne un client voisin, quelle que soit sa famille.',
  musique: 'À l’arrivée : chaque client voisin fait tout de suite avancer la piste de sa famille, comme s’il partait (mais il reste).',
  bombe: 'Au départ : sa chambre est bloquée pendant une nuit.',
};
export const EFFECT_ICON: Record<Effect, string> = { relations: '↔', rotation: '↺', musique: '♪', bombe: '💣' };

/**
 * Piste d'humeur d'une famille (à la Red Outpost) : une case de −3 à +4, départ à 0.
 * MOOD_VALUES donne la valeur de chaque case, de la plus triste à la plus joyeuse.
 */
export const MOOD_MIN = -3;
export const MOOD_TOP = 4;
export const MOOD_VALUES = [-3, -2, -1, 0, 1, 2, 2, 4];
/** Valeur de la case où se trouve une famille. */
export const moodValue = (step: number) => MOOD_VALUES[step - MOOD_MIN];

/** Humeur d'un client installé : 1 ou 2 visages, contents (+, recto) ou mécontents (−, verso). */
export type Mood = -2 | -1 | 1 | 2;

/**
 * Un client : une tuile recto-verso. Les deux faces ne diffèrent que par l'état :
 * recto content, verso mécontent, avec le même nombre de visages.
 * Images : public/clients/c<id>-recto.png et c<id>-verso.png.
 */
export interface Client {
  id: number;
  family: Family;
  /** Nuit de sortie (1, 2 ou 3). */
  night: 1 | 2 | 3;
  /** Nombre de visages (sur chaque face). */
  faces: 1 | 2;
  effect: Effect | null;
}

const FAMILY_BY_LETTER: Record<string, Family> = { h: 'humain', l: 'loup', o: 'sorciere', s: 'squelette' };

/**
 * Les 36 clients, 9 par famille : famille, nuit de sortie, nombre de visages, effet.
 * Relevé sur les images (Client.zip), dans l'ordre des fichiers public/clients/c<id>.
 */
const RAW = [
  'h11:rotation h11:musique h12 h21 h21:bombe h22 h31 h31:relations h32',
  'l11:relations l11:bombe l12 l21:rotation l21:musique l22 l31 l31 l32',
  'o11 o11:musique o12 o21:relations o21:bombe o22 o31 o31:rotation o32',
  's11 s11:relations s12 s21 s21:rotation s22 s31:musique s31:bombe s32',
].join(' ');

export const CLIENTS: Client[] = RAW.split(' ').map((code, id) => {
  const [head, effect] = code.split(':');
  return {
    id,
    family: FAMILY_BY_LETTER[head[0]],
    night: Number(head[1]) as 1 | 2 | 3,
    faces: Number(head[2]) as 1 | 2,
    effect: (effect as Effect | undefined) ?? null,
  };
});

export const client = (id: number): Client => CLIENTS[id];

/**
 * Variante « passions » (à l'essai, pas encore imprimée) : chaque client a aussi une passion,
 * et la relation porte sur la passion au lieu de la famille. Répartition : 2 ou 3 de chaque passion par famille.
 */
export type Passion = 'gourmand' | 'sportif' | 'fetard' | 'reveur';
export const PASSIONS: Passion[] = ['gourmand', 'sportif', 'fetard', 'reveur'];
export const PASSION_NAME: Record<Passion, string> = { gourmand: 'Gourmands', sportif: 'Sportifs', fetard: 'Fêtards', reveur: 'Rêveurs' };
export const passionOf = (id: number): Passion => {
  const t = CLIENTS[id];
  const k = CLIENTS.filter((c) => c.family === t.family).indexOf(t);
  return PASSIONS[(k + FAMILIES.indexOf(t.family)) % PASSIONS.length];
};

/** Ce sur quoi porte la relation : la famille, ou la passion en variante. */
export type Trait = Family | Passion;
export const TRAIT_NAME: Record<Trait, string> = { ...FAMILY_NAME, ...PASSION_NAME };
/** Image de la face visible : recto si content, verso sinon. */
export const clientImage = (id: number, mood: Mood) => `clients/c${id}-${mood > 0 ? 'recto' : 'verso'}.png`;
