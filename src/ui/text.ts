import type { Condition } from '../engine/quartiers.ts';
import type { ActionId, CostSlot, DrawSource, Effect, Family, Material, Score, TrophyWhen } from '../engine/types.ts';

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
  ramasser: 'Ramasser des morceaux',
  fouiller: 'Fouiller le cimetière',
  creer: 'Créer un monstre',
  repos: 'Se reposer',
};

const DRAW_SOURCE: Record<DrawSource, string> = {
  ressource: 'ressource',
  monstre: 'monstre (en main)',
  cimetiere: 'du cimetière (en main)',
};

const mat = (m: Material | '*') => (m === '*' ? 'n’importe quel matériau' : MAT_ICON[m]);

export function effectText(e: Effect): string {
  switch (e.kind) {
    case 'ramasser':
      return `Ramasser : ${[e.draw && `+${e.draw} pioche`, e.keep && `+${e.keep} gardée`].filter(Boolean).join(', ')}`;
    case 'fouiller':
      return `Fouiller : ${[e.look && `+${e.look} regardée`, e.take && `+${e.take} prise`].filter(Boolean).join(', ')}`;
    case 'substitute':
      return `Créer : ${MAT_ICON[e.from]} peut remplacer ${mat(e.to)}`;
    case 'ignore':
      return `Créer : ignore 1 ${mat(e.material)}`;
    case 'buildDraw':
      return `Créer, puis pioche 1 ${DRAW_SOURCE[e.from]}`;
    case 'rest':
      return `Repos : ${[e.draw && `+${e.draw} ressource${e.draw > 1 ? 's' : ''}`, e.trophies && `+${e.trophies} 🏆`]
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
    case 'keep':
      return `Quand tu ramasses et gardes un ${MAT_ICON[w.material]}`;
  }
}

/** Pastille de score : « 5 », « 1×💀 », « 1×● ». */
export function scoreBadge(s: Score): string {
  switch (s.kind) {
    case 'fixed':
      return `${s.points}`;
    case 'perMaterial':
      return `${s.points}×${MAT_ICON[s.material]}`;
    case 'perFamily':
      return `${s.points}×${FAM_ICON[s.family]}`;
    case 'perMonster':
      return `${s.points}×👾`;
  }
}

export function scoreText(s: Score): string {
  switch (s.kind) {
    case 'fixed':
      return `${s.points} point${s.points > 1 ? 's' : ''}`;
    case 'perMaterial':
      return `${s.points} pt par ${MAT_ICON[s.material]} dans le coût de tes monstres`;
    case 'perFamily':
      return `${s.points} pt par monstre ${FAM_ICON[s.family]} ${FAM_NAME[s.family]}`;
    case 'perMonster':
      return `${s.points} pt par monstre posé`;
  }
}

export const backText = (back: Material[]) => back.map((m) => MAT_ICON[m]).join(' / ');

export function conditionText(c: Condition): string {
  switch (c.kind) {
    case 'family':
      return `${c.count} monstres ${FAM_ICON[c.family]} ${FAM_NAME[c.family]}`;
    case 'set':
      return `${c.count} série${c.count > 1 ? 's' : ''} des 4 familles ● ▲ ■ ✚`;
    case 'material':
      return `${c.count} ${MAT_ICON[c.material]} dans les coûts de tes monstres`;
    case 'big':
      return `${c.count} monstres à 4 matériaux`;
    case 'monsters':
      return `${c.count} monstres`;
  }
}
