import type { ActionId, ChildBonus, ChildKind, Effect, Family, Material } from '../engine/types.ts';
import { FAM_GLYPH, FAM_LABEL, MAT_LABEL } from './effects.ts';

export const ACTION_NAME: Record<ActionId, string> = {
  piocher: 'Piocher',
  envoyer: 'Envoyer en mission',
  creer: 'Créer',
  repos: 'Se reposer',
};
/** Nom court de l'action d'une famille, dans le bandeau des cartes. */
export const FAMILY_ACTION_NAME: Record<Family, string> = { rond: 'Piocher', triangle: 'Mission', carre: 'Créer', croix: 'Repos' };

const mat = (m: Material | '*') => (m === '*' ? 'n’importe quel morceau' : MAT_LABEL[m]);
const cartes = (n: number) => `${n} carte${n > 1 ? 's' : ''}`;

/** Le pouvoir en mots (bulles d'aide, journal). */
export function effectText(e: Effect): string {
  const base = coreText(e);
  if (e.kind === 'rest' || !e.trophies) return base;
  const when = e.kind === 'envoyer' ? ' si la mission réussit' : e.kind === 'piocher' || e.kind === 'regard' ? '' : ' en créant';
  return `${base}, et +${e.trophies} trophée(s)${when}`;
}

function coreText(e: Effect): string {
  switch (e.kind) {
    case 'piocher':
      return `Pioche ${e.cards}${e.plus ? `, puis 1 carte visible qui donne : ${MAT_LABEL[e.plus]}` : ''}`;
    case 'regard':
      return `Regarde ${e.look} cartes de la pioche, garde-en ${e.keep}`;
    case 'envoyer':
      return `Mission : ${[e.fear && `+${e.fear} Frayeur`, e.symbol && `ton équipe compte un ${FAM_GLYPH[e.symbol]} ${FAM_LABEL[e.symbol]} de plus`]
        .filter(Boolean)
        .join(', ')}`;
    case 'creer':
      return 'Crée un monstre en sacrifiant des cartes de ta main';
    case 'substitute':
      return `Créer : ${MAT_LABEL[e.from]} peut remplacer ${mat(e.to)}`;
    case 'ignore':
      return (e.count ?? 1) > 1
        ? `Créer : ignore ${e.count} ${e.material === '*' ? 'morceaux au choix' : `${MAT_LABEL[e.material]}s`}`
        : `Créer : ignore 1 ${mat(e.material)}`;
    case 'buildDraw':
      return `Créer, puis prends 1 carte ${e.from === 'pioche' ? 'de la pioche' : 'du cimetière'}`;
    case 'passive':
      return `Passif ∞ (ne s’active pas) : ${[
        e.ignore && `tes créations ignorent 1 ${MAT_LABEL[e.ignore]}`,
        e.draw && `+${e.draw} carte(s) à chaque Piocher`,
        e.fear && `+${e.fear} Frayeur à tes missions`,
        e.rest && `+${e.rest} carte(s) à chaque repos`,
      ]
        .filter(Boolean)
        .join(', ')}`;
    case 'reactive':
      return `Repos, et réactive un monstre grisé${e.family ? ` : un ${FAM_LABEL[e.family]}` : ' au choix'}`;
    case 'rest':
      if (e.plus) return `Repos, puis 1 carte visible qui donne : ${MAT_LABEL[e.plus]}`;
      return `Repos${e.draw ? `, et ${cartes(e.draw)} de plus` : ''}${e.trophies ? `, et +${e.trophies} trophée(s)` : ''}`;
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
