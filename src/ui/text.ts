import type { ActionId, Effect, Family, Material } from '../engine/types.ts';

export const MAT_ICON: Record<Material, string> = { corps: '🫀', tete: '💀', pied: '🦶', main: '✋' };
export const MAT_NAME: Record<Material, string> = { corps: 'Corps', tete: 'Tête', pied: 'Pied', main: 'Main' };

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
    case 'rest':
      return `Repos : +${e.draw} ressource${e.draw > 1 ? 's' : ''}`;
    case 'trophy':
      return `+${e.points} 🏆`;
  }
}

export const backText = (back: Material[]) => back.map((m) => MAT_ICON[m]).join(' / ');
