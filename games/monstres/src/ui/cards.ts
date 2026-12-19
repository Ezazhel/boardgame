import type { Card, Child, CostSlot, Effect, Family, Material } from '../engine/types.ts';
import { CARD_SVG, FAM_INK_SVG, FAM_OUT_SVG, FAM_SVG, MAT_SVG } from './cardSvg.ts';
import { FAM_LABEL, ICONS, MAT_LABEL, MAT_ORDER, bonusTemplate, famToken, formatEffect } from './effects.ts';
import { FAMILY_ACTION_NAME, KIND_NAME, bonusText, effectText } from './text.ts';

/**
 * Les cartes, au format de la maquette (5 × 7 pour les monstres, 7 × 5 pour les enfants).
 * Tout est en em : la largeur `w` fixe la taille de la police, donc de toute la carte.
 * Le survol (data-zoom) affiche la carte en grand dans le panneau de zoom.
 */

const sortMats = <T extends string>(list: T[]) =>
  [...list].sort((a, b) => MAT_ORDER.indexOf(a as never) - MAT_ORDER.indexOf(b as never));

/** Badge de Frayeur : fantôme + chiffre, le même sur les monstres et les enfants. */
export const fearPill = (n: number, title: string) =>
  `<span class="fearpill" title="${title}">${ICONS.fear}<b>${n}</b></span>`;

/** Losange des points de fin de partie. */
export const diamond = (n: number) => `<span class="diamond" title="Points en fin de partie"><b>${n}</b></span>`;

export interface CardOpts {
  /** Largeur en pixels. */
  w?: number;
  /** Carte grisée : le monstre est épuisé. */
  tired?: boolean;
  /** Classes en plus (anneau de sélection…). */
  cls?: string;
}

/** Les icônes d'un effet de monstre, au format du catalogue des effets. */
type Piece = { html: string; icon: boolean };
const ic = (html: string): Piece => ({ html: `<span class="pc">${html}</span>`, icon: true });
const tx = (t: string): Piece => ({ html: `<span class="pc-t">${t}</span>`, icon: false });
/** Bonus de Frayeur : le même losange que sur la carte. */
const fearGem = (v: string): Piece => ({ html: `<span class="pc-fear"><b>${v}</b></span>`, icon: true });
/** Une carte, avec le morceau qu'elle doit donner en pastille. */
const cardWith = (m: CostSlot): Piece => ({ html: `<span class="pc pc-badge">${CARD_SVG.card}<span>${MAT_SVG[m]}</span></span>`, icon: true });
const mat = (m: Material | '*'): CostSlot => (m === '*' ? 'any' : m);
/** Réactive un monstre : l'icône « prêt », avec la famille en pastille (même schéma que la carte au morceau précis). */
const readyFor = (f?: Family): Piece =>
  f ? { html: `<span class="pc pc-badge">${CARD_SVG.ready}<span>${FAM_SVG_BADGE(f)}</span></span>`, icon: true } : ic(CARD_SVG.ready);
/** Les monstres de cette famille ont +1 Frayeur : la famille, avec le losange +1 en pastille. */
const fearEach = (f: Family): Piece => ({ html: `<span class="pc pc-badge pc-each">${FAM_OUT_SVG[f]}<span class="pc-fear"><b>+1</b></span></span>`, icon: true });
/** Pastille de famille : le carré plein de la famille, son icône en blanc. */
const FAM_SVG_BADGE = (f: Family) => `<i class="fam-badge fam-${f}">${FAM_SVG[f]}</i>`;

function effectPieces(e: Effect): Piece[] {
  const p: Piece[] = [];
  const cards = (n: number) => Array.from({ length: n }, () => ic(CARD_SVG.card));
  switch (e.kind) {
    case 'piocher':
      p.push(...cards(e.cards));
      if (e.plus) p.push(cardWith(e.plus));
      break;
    case 'envoyer':
      if (e.fear) p.push(fearGem(`+${e.fear}`));
      if (e.symbol) p.push(tx('+'), ic(FAM_OUT_SVG[e.symbol]));
      if (e.each) p.push(fearEach(e.each));
      break;
    case 'gain':
      p.push(tx('+'), ic(MAT_SVG[mat(e.material)]));
      break;
    case 'substitute':
      p.push(ic(MAT_SVG[mat(e.from)]), tx('→'), ic(MAT_SVG[mat(e.to)]));
      break;
    case 'buildDraw':
      p.push(tx('›'), ic(CARD_SVG.card));
      break;
    case 'rest':
      p.push(...cards(e.draw));
      if (e.plus) p.push(cardWith(e.plus));
      break;
    case 'reactive':
      p.push(readyFor(e.family));
      break;
    case 'aucun':
      p.push(fearGem('+1'));
      break;
  }
  return p;
}

const INFINITY =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12c-2-2.6-3.6-4-5.5-4a4 4 0 0 0 0 8c1.9 0 3.5-1.4 5.5-4Zm0 0c2 2.6 3.6 4 5.5 4a4 4 0 0 0 0-8c-1.9 0-3.5 1.4-5.5 4Z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"></path></svg>';

/**
 * Carte monstre (gabarit « Coins ») : en haut à gauche le carré de famille, et sous lui le coût en colonne
 * (enfants d'abord) ; le nom en étiquette à sa droite ; la Frayeur en losange noir en haut à droite ;
 * en bas l'effet (bloc plein = actif, contour en tirets ∞ = passif) et, dans le coin, le morceau donné au sacrifice.
 * Icônes d'effet : 96 px pour 1 ou 2 icônes, 80 px au-delà, sur une carte de 750 px de large.
 */
/** Le bloc d'effet du bas de la carte (plein = actif, tirets ∞ = passif, vide = sans effet). */
function effectArea(c: Card): string {
  const pieces = effectPieces(c.effect);
  const passive = !!c.effect.passive;
  const fs = pieces.filter((x) => x.icon).length <= 2 ? 2.2069 : 1.8391;
  return `<div class="mc-effect ${passive ? 'passive' : 'active'}" title="${effectText(c.effect)}">
        ${
          c.effect.kind === 'aucun'
            ? ''
            : `<span class="mc-tap" title="${passive ? 'Passif : sert à chaque fois, ne s’active pas' : 'Actif : on l’active une fois par tour, dans la ligne de ses monstres'}">${passive ? INFINITY : CARD_SVG.tap}</span>`
        }
        <div class="mc-pcs" style="font-size:${fs}em">${pieces.map((x) => x.html).join('')}</div>
      </div>`;
}

/** Le seul bloc d'effet d'une carte, à sa taille sur une carte de `w` px (pour l'index des effets des règles). */
export function effectStrip(c: Card, w = 150): string {
  return `<div class="mc mc-strip fam-${c.family}" style="--w:${w}px"><div class="mc-bottom">${effectArea(c)}</div></div>`;
}

export function monsterCard(c: Card, o: CardOpts = {}): string {
  const cost = sortMats(c.cost);
  const famTitle = `${FAM_LABEL[c.family]} · ${FAMILY_ACTION_NAME[c.family]}`;
  return `<div class="mc fam-${c.family} ${o.tired ? 'tired' : ''} ${o.cls ?? ''}" style="--w:${o.w ?? 150}px" data-zoom="m">
    <div class="mc-body">
      <div class="mc-left">
        <div class="mc-famsq" title="${famTitle}">${FAM_SVG[c.family]}</div>
        <div class="mc-cost" title="Coût : sacrifie des cartes qui donnent ces morceaux${c.famCost ? `, et une carte ${FAM_LABEL[c.famCost]}` : ''}">${c.famCost ? `<span class="mc-famcost fam-${c.famCost}">${FAM_OUT_SVG[c.famCost]}</span>` : ''}${cost.map((m) => MAT_SVG[m]).join('')}</div>
      </div>
      <div class="mc-mid">
        <div class="mc-art">${FAM_INK_SVG[c.family]}</div>
        <div class="mc-fear" title="Frayeur apportée quand il effraie"><b>${c.fear}</b></div>
        <div class="mc-pts" title="Points en fin de partie"><b>${c.points}</b></div>
        <div class="mc-label"><div class="mc-name">${c.name}</div></div>
      </div>
    </div>
    <div class="mc-bottom">
      ${effectArea(c)}
      ${c.back.length ? `<span class="mc-sac" title="Sacrifie cette carte depuis ta main pour obtenir : ${c.back.map((m) => MAT_LABEL[m]).join(' ou ')}">${c.back.map((m) => MAT_SVG[m]).join('')}</span>` : ''}
    </div>
  </div>`;
}

export function childCard(k: Child, o: CardOpts = {}): string {
  const [name, city] = k.name.split(', ');
  return `<div class="cc kind-${k.kind} ${o.cls ?? ''}" style="--w:${o.w ?? 236}px" data-zoom="c">
    <div class="cc-band"><span>${KIND_NAME[k.kind]}</span></div>
    <div class="cc-body">
      <div class="cc-head">
        <div class="cc-title"><div class="cc-name">${name}</div><div class="cc-city">${city ?? ''}</div></div>
        <div class="cc-need">
          ${k.phobia ? `<span class="phobia" title="A peur des ${FAM_LABEL[k.phobia]}s : il en faut un dans l’équipe">${famToken(k.phobia)}</span>` : ''}
          ${fearPill(k.fear, 'Frayeur que doit atteindre l’équipe')}
        </div>
      </div>
      <div class="cc-art"></div>
      <div class="cc-foot">
        <div class="cc-bonus" ${k.bonus ? `title="Bonus immédiat, quand tu l’effraies : ${bonusText(k.bonus)}"` : ''}>
          ${k.bonus ? `${ICONS.bolt}<b>:</b>${formatEffect(bonusTemplate(k.bonus))}` : ''}
        </div>
        <div class="cc-right">
          ${diamond(k.points)}
        </div>
      </div>
    </div>
  </div>`;
}

/** Dos de la pioche. */
export const deckBack = (n: number, w = 140) =>
  `<div class="mc back" style="--w:${w}px"><span>${n}</span><small>cartes</small></div>`;
