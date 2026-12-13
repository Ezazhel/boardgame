import type { ChildBonus, CostSlot, Effect, Family, Material } from '../engine/types.ts';
import { PART_PATHS } from './gameIcons.ts';

/**
 * Les effets s'écrivent en gabarits courts, avec des jetons entre accolades :
 *   « {card}{card} + {T} »  →  2 icônes de carte, puis un jeton Tête.
 * `formatEffect` remplace chaque jeton par son composant (icône, jeton de morceau, jeton de famille).
 *
 * Jetons :
 * - icônes : {card} pioche 1, {eye} regarde, {ready} réactive, {rest} repos, {create} créer,
 *   {trophy} trophée, {fear} Frayeur, {grave} cimetière, {bolt} bonus immédiat ;
 * - morceaux : {C} Corps, {T} Tête, {M} Main, {P} Pied, {X} n'importe lequel ;
 * - familles : {rond} {triangle} {carre} {croix}.
 */

export const MAT_LETTER: Record<CostSlot, string> = { corps: 'C', tete: 'T', main: 'M', pied: 'P', any: 'X' };
const LETTER_MAT: Record<string, CostSlot> = { C: 'corps', T: 'tete', M: 'main', P: 'pied', X: 'any' };
/** L'ordre fixe des morceaux, partout (coûts, sacrifices). */
export const MAT_ORDER: CostSlot[] = ['corps', 'tete', 'main', 'pied', 'any'];
export const MAT_LABEL: Record<CostSlot, string> = {
  corps: 'Corps',
  tete: 'Tête',
  main: 'Main',
  pied: 'Pied',
  any: 'N’importe quel morceau',
};
export const FAM_GLYPH: Record<Family, string> = { rond: '●', triangle: '▲', carre: '■', croix: '✚' };
export const FAM_LABEL: Record<Family, string> = { rond: 'Charognard', triangle: 'Goule', carre: 'Golem', croix: 'Dormeur' };

const svg = (body: string, extra = '', cls = 'ico') =>
  `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" ${extra}>${body}</svg>`;

/** Les icônes, dessinées au trait (couleur du texte autour). */
export const ICONS: Record<string, string> = {
  card: svg(
    '<rect x="5.5" y="2.5" width="13" height="19" rx="2.5"></rect><path d="M12 8.5v7M8.5 12h7"></path>',
    'fill="var(--ico-fill, none)" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"',
  ),
  eye: svg(
    '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"></path><circle cx="12" cy="12" r="3" fill="currentColor"></circle>',
    'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"',
  ),
  ready: svg(
    '<path d="M20 12a8 8 0 1 1-2.3-5.6"></path><path d="M20 4v5h-5"></path>',
    'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"',
  ),
  rest: svg('<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"></path>', 'fill="currentColor"'),
  create: svg(
    '<path d="m14 6 4 4M4 20l9-9"></path><path d="M13 3.5 20.5 11l-2.5 2.5L10.5 6Z" fill="currentColor"></path>',
    'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"',
  ),
  trophy: svg(
    '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0Z"></path><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"></path>',
    'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"',
  ),
  fear: svg(
    '<path d="M5 21V10a7 7 0 0 1 14 0v11l-2.3-1.6L14.3 21 12 19.4 9.7 21l-2.4-1.6Z"></path><circle cx="9.5" cy="10.5" r="1" fill="currentColor"></circle><circle cx="14.5" cy="10.5" r="1" fill="currentColor"></circle>',
    'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"',
  ),
  grave: svg(
    '<path d="M6 21V9a6 6 0 0 1 12 0v12Z"></path><path d="M12 9v6M9.5 11.5h5M3 21h18"></path>',
    'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"',
  ),
  bolt: svg('<path d="M13.5 2 4 13.5h6.5L9 22l10-12.5h-6.5Z"></path>', 'fill="#f2c14e" stroke="#2b2320" stroke-width="1.3" stroke-linejoin="round"', 'ico bolt'),
  tap: svg('<path d="M5 17A8 8 0 0 1 18 8"></path><path d="M19 3v5.5h-5.5"></path>', 'fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"'),
  /** Un enfant : tête et corps (le coût « rends un enfant effrayé »). */
  kid: svg(
    '<circle cx="12" cy="7" r="4"></circle><path d="M4.5 21a7.5 7.5 0 0 1 15 0Z"></path>',
    'fill="currentColor"',
  ),
  scissors: svg(
    '<circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M8.2 7.8 20 18M8.2 16.2 20 6"></path>',
    'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"',
  ),
};

/** Jeton de morceau : un disque de sa couleur avec son icône (game-icons.net) ; « ? » pour n'importe lequel. */
export const matToken = (m: CostSlot, cls = '') =>
  `<span class="tok mat mat-${m} ${cls}" title="${MAT_LABEL[m]}">${
    m === 'any' ? '?' : `<svg viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="${PART_PATHS[m]}"></path></svg>`
  }</span>`;

/** Jeton de famille (couleur de la famille, liseré blanc, forme selon la famille). */
export const famToken = (f: Family) => `<span class="tok fam fam-${f}" title="${FAM_LABEL[f]}">${FAM_GLYPH[f]}</span>`;

/** Remplace les jetons {…} d'un gabarit par leurs composants. */
export function formatEffect(tpl: string): string {
  return tpl.replace(/\{([A-Za-z]+)\}/g, (all, k: string) => {
    if (ICONS[k]) return ICONS[k];
    if (LETTER_MAT[k]) return matToken(LETTER_MAT[k]);
    if (k in FAM_GLYPH) return famToken(k as Family);
    return all;
  });
}

const cards = (n: number) => '{card}'.repeat(n);
const tok = (m: Material | '*') => `{${m === '*' ? 'X' : MAT_LETTER[m]}}`;

/** Le gabarit du pouvoir d'un monstre (avec ses 🏆, hors repos où ils sont déjà dans le gabarit). */
export function effectTemplate(e: Effect): string {
  const base = coreTemplate(e);
  return e.kind !== 'rest' && e.trophies ? `${base} +${e.trophies}{trophy}` : base;
}

function coreTemplate(e: Effect): string {
  switch (e.kind) {
    case 'piocher':
      return cards(e.cards) + (e.plus ? ` + ${tok(e.plus)}` : '');
    case 'regard':
      return `{eye} ${e.look} › ${cards(e.keep)}`;
    case 'envoyer':
      return [e.fear ? `+${e.fear}{fear}` : '', e.symbol ? `+{${e.symbol}}` : ''].filter(Boolean).join(' ');
    case 'creer':
      return '{create}';
    case 'ignore':
      return `{create} −${tok(e.material).repeat(e.count ?? 1)}`;
    case 'substitute':
      return `{create} ${tok(e.from)}→${tok(e.to)}`;
    case 'buildDraw':
      return `{create} + ${e.from === 'pioche' ? '{card}' : '{grave}'}`;
    case 'passive':
      return [
        '∞',
        e.ignore ? `{create} −${tok(e.ignore)}` : '',
        e.draw ? `+${'{card}'.repeat(e.draw)}` : '',
        e.fear ? `+${e.fear}{fear}` : '',
        e.rest ? `{rest} +${'{card}'.repeat(e.rest)}` : '',
      ]
        .filter(Boolean)
        .join(' ');
    case 'rest':
      return ['{rest}', e.draw ? `+ ${cards(e.draw)}` : '', e.trophies ? `+${e.trophies}{trophy}` : ''].filter(Boolean).join(' ');
  }
}

/** Le gabarit du bonus immédiat d'un enfant. */
export function bonusTemplate(b: ChildBonus): string {
  switch (b.kind) {
    case 'pioche':
      return cards(b.cards);
    case 'regard':
      return `{eye} ${b.look} › ${cards(b.keep)}`;
    case 'reactive':
      return '{ready} 1';
    case 'creer':
      return '{create}';
  }
}

/** Le jeton « rends un enfant effrayé », dans la colonne de coût. */
export const kidToken = (cls = '') => `<span class="tok kidcost ${cls}" title="Rends un enfant que tu as effrayé : il quitte la partie (son équipe part en retraite et compte toujours)">${ICONS.kid}</span>`;
