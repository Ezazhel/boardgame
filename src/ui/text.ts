import type { ActionId, Child, ChildKind, Trait, CostSlot, DrawSource, Effect, Family, Material, TrophyWhen } from '../engine/types.ts';

export const MAT_ICON: Record<CostSlot, string> = { corps: '🫀', tete: '💀', pied: '🦶', main: '✋', any: '❔' };
export const MAT_NAME: Record<CostSlot, string> = {
  corps: 'Corps',
  tete: 'Tête',
  pied: 'Pied',
  main: 'Main',
  any: 'N’importe quel matériau',
};

export const FAM_ICON: Record<Family, string> = { rond: '●', triangle: '▲', carre: '■', croix: '✚' };
export const FAM_NAME: Record<Family, string> = {
  rond: 'Charognard',
  triangle: 'Goule',
  carre: 'Golem',
  croix: 'Dormeur',
};

export const ACTION_NAME: Record<ActionId, string> = {
  piocher: 'Piocher',
  envoyer: 'Envoyer en mission',
  creer: 'Créer un monstre',
  repos: 'Se reposer',
};

const DRAW_SOURCE: Record<DrawSource, string> = {
  pioche: 'carte de la pioche',
  cimetiere: 'carte du cimetière',
};

const mat = (m: Material | '*') => (m === '*' ? 'n’importe quel matériau' : MAT_ICON[m]);

export function effectText(e: Effect): string {
  switch (e.kind) {
    case 'piocher':
      return `Piocher : +${e.cards} carte${e.cards > 1 ? 's' : ''}`;
    case 'envoyer':
      return `Mission${e.symbol ? ` : compte comme ${symbolText(e.symbol)}` : ''}${e.fear ? `${e.symbol ? ',' : ' :'} +${e.fear} 😱` : ''}`;
    case 'substitute':
      return `Créer : ${MAT_ICON[e.from]} peut remplacer ${mat(e.to)}`;
    case 'ignore':
      return `Créer : ignore 1 ${mat(e.material)}`;
    case 'buildDraw':
      return `Créer, puis pioche 1 ${DRAW_SOURCE[e.from]}`;
    case 'rest':
      return `Repos : ${[e.draw && `+${e.draw} carte${e.draw > 1 ? 's' : ''}`, e.trophies && `+${e.trophies} 🏆`]
        .filter(Boolean)
        .join(', ')}`;
    case 'trophy':
      return `${trophyWhenText(e.when)} : +${e.points} 🏆`;
  }
}

function trophyWhenText(w: TrophyWhen): string {
  switch (w.on) {
    case 'buildFamily':
      return `Quand tu crées un ${FAM_ICON[w.family]}`;
    case 'buildMaterial':
      return `Quand tu crées un monstre avec ${MAT_ICON[w.material]}`;
    case 'draw':
      return `Quand tu pioches un ${MAT_ICON[w.material]}`;
  }
}

/** Ce qui terrifie un enfant, en plus de la Frayeur : « a peur des ▲ », « un 💀 dans l'équipe ». */
export const symbolText = (t: Trait): string => (t.kind === 'family' ? `${FAM_ICON[t.family]} ${FAM_NAME[t.family]}` : MAT_ICON[t.material]);

export function traitText(c: Child): string {
  const t = c.trait;
  if (!t) return '';
  return t.kind === 'family' ? `a peur des ${FAM_ICON[t.family]} ${FAM_NAME[t.family]}s` : `un ${MAT_ICON[t.material]} dans l'équipe`;
}

export const backText = (back: Material[]) => back.map((m) => MAT_ICON[m]).join(' / ');


export const KIND_ICON: Record<ChildKind, string> = { gourmand: '🍭', menteur: '🤥', capricieux: '😤', vandale: '🖍️' };
export const KIND_NAME: Record<ChildKind, string> = {
  gourmand: 'Gourmand',
  menteur: 'Menteur',
  capricieux: 'Capricieux',
  vandale: 'Vandale',
};
