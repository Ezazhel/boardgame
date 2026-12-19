import type { ActionId, ChildBonus, ChildKind, Effect, Family, Material } from '../engine/types.ts';
import { FAM_GLYPH, FAM_LABEL, MAT_LABEL } from './effects.ts';

export const ACTION_NAME: Record<ActionId, string> = {
  piocher: 'Piocher',
  envoyer: 'Effrayer',
  creer: 'Créer',
  repos: 'Se reposer',
};
/** Nom court de l'action d'une famille, dans le bandeau des cartes. */
export const FAMILY_ACTION_NAME: Record<Family, string> = { rond: 'Piocher', triangle: 'Effrayer', carre: 'Créer', croix: 'Repos' };

const mat = (m: Material | '*') => (m === '*' ? 'n’importe quel morceau' : MAT_LABEL[m]);
const cartes = (n: number) => `${n} carte${n > 1 ? 's' : ''}`;

/** Le pouvoir en mots (bulles d'aide, journal). */
export function effectText(e: Effect): string {
  return (e.passive ? 'Convertisseur ∞ (ne s’active pas, sert à chaque création) : ' : '') + coreText(e);
}

function coreText(e: Effect): string {
  switch (e.kind) {
    case 'piocher':
      return e.plus ? `Pioche : +1 carte visible qui donne : ${MAT_LABEL[e.plus]}` : `Pioche : +${cartes(e.cards)}`;
    case 'envoyer':
      return `Effrayer : ${[
        e.fear && `+${e.fear} Frayeur`,
        e.symbol && `l’équipe compte un ${FAM_GLYPH[e.symbol]} ${FAM_LABEL[e.symbol]} de plus`,
        e.each && `+1 Frayeur par ${FAM_GLYPH[e.each]} ${FAM_LABEL[e.each]} de l’équipe`,
      ]
        .filter(Boolean)
        .join(', ')}`;
    case 'substitute':
      return e.from === '*'
        ? `Créer : 1 carte quelconque paie ${mat(e.to)} (une fois par création)`
        : `Créer : 1 ${MAT_LABEL[e.from]} paie ${mat(e.to)} (une fois par création)`;
    case 'ignore':
      return (e.count ?? 1) > 1
        ? `Créer : ignore ${e.count} ${e.material === '*' ? 'morceaux au choix' : `${MAT_LABEL[e.material]}s`}`
        : `Créer : ignore 1 ${mat(e.material)}`;
    case 'buildDraw':
      return 'Créer : après la création, pioche 1 carte';
    case 'aucun':
      return 'Sans effet : un monstre costaud, +1 Frayeur (déjà compté dans le losange)';
    case 'reactive':
      return `Repos : réactive un monstre de plus${e.family ? ` : un ${FAM_GLYPH[e.family]} ${FAM_LABEL[e.family]}` : ', au choix'}`;
    case 'rest':
      if (e.plus) return `Repos : +1 carte visible qui donne : ${MAT_LABEL[e.plus]}`;
      return `Repos : +${cartes(e.draw)}`;
  }
}

/** Le bonus immédiat d'un enfant en mots. */
export function bonusText(b: ChildBonus): string {
  switch (b.kind) {
    case 'pioche':
      return `Pioche ${b.cards}`;
    case 'regard':
      return `Regarde ${b.look}, garde ${b.keep}`;
    case 'reactive':
      return 'Réactive 1 monstre';
    case 'creer':
      return 'Crée 1 monstre';
  }
}

export const KIND_NAME: Record<ChildKind, string> = {
  gourmand: 'Gourmand',
  menteur: 'Menteur',
  capricieux: 'Capricieux',
  vandale: 'Vandale',
};
export const KIND_ICON: Record<ChildKind, string> = { gourmand: '🍭', menteur: '🤥', capricieux: '😤', vandale: '🖍️' };
