import type { Card, Child } from '../engine/types.ts';
import { FAM_GLYPH, FAM_LABEL, ICONS, MAT_ORDER, bonusTemplate, effectTemplate, famToken, formatEffect, matToken } from './effects.ts';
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
  /** Carte grisée : le monstre a déjà servi. */
  tired?: boolean;
  /** Classes en plus (anneau de sélection…). */
  cls?: string;
}

export function monsterCard(c: Card, o: CardOpts = {}): string {
  const cost = sortMats(c.cost);
  const part = sortMats(c.back);
  return `<div class="mc fam-${c.family} ${o.tired ? 'tired' : ''} ${o.cls ?? ''}" style="--w:${o.w ?? 150}px" data-zoom="m">
    <div class="mc-top">
      <div class="mc-rail" title="Coût : sacrifie des cartes qui donnent ces morceaux">
        ${cost.length ? cost.map((m) => matToken(m)).join('') : '<span class="mc-start">Départ</span>'}
      </div>
      <div class="mc-main">
        <div class="mc-head">
          <div class="mc-title"><div class="mc-fam">${FAM_GLYPH[c.family]} ${FAM_LABEL[c.family]}</div><div class="mc-name">${c.name}</div></div>
          ${c.starter ? '' : fearPill(c.fear, 'Frayeur apportée en mission')}
        </div>
        <div class="mc-art"><span>${FAM_GLYPH[c.family]}</span></div>
      </div>
    </div>
    <div class="mc-band" title="${effectText(c.effect)}">
      <span class="tap" title="Active ce monstre : il fait cet effet, puis il est grisé jusqu’au repos">${ICONS.tap}</span>
      <div class="mc-effwrap">
        <div class="mc-act">${FAMILY_ACTION_NAME[c.family]}</div>
        <div class="mc-eff">${formatEffect(effectTemplate(c.effect))}</div>
      </div>
    </div>
    <div class="mc-foot">
      ${part.length ? `<span class="sac" title="Sacrifie cette carte depuis ta main pour obtenir ce morceau">${ICONS.scissors}${part.map((m) => matToken(m)).join('')}</span>` : '<span></span>'}
      ${c.starter ? '' : diamond(c.points)}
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
          ${k.trophies ? `<span class="waiting" title="Trophées en attente : tu les gagnes en l’effrayant">${ICONS.trophy}+${k.trophies}</span>` : ''}
          ${diamond(k.points)}
        </div>
      </div>
    </div>
  </div>`;
}

/** Dos de la pioche. */
export const deckBack = (n: number, w = 140) =>
  `<div class="mc back" style="--w:${w}px"><span>${n}</span><small>cartes</small></div>`;
