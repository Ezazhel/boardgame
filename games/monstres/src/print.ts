import './style.css';
import { buildChildren, buildDeck, starters } from './engine/cards.ts';
import { childCard, monsterCard } from './ui/cards.ts';

/**
 * Print-and-play : toutes les cartes, sur des planches A4 de 3 × 3 cartes au format poker (63 × 88 mm),
 * avec traits de coupe. Avec `?solo`, chaque carte seule à 750 × 1050 px (les enfants à 1050 × 750),
 * pour l'export en images (`npm run pnp`).
 */

/** 1 mm en px CSS (96 dpi). */
const MM = 96 / 25.4;
const W = 63;
const H = 88;

type Item = { name: string; html: (px: number) => string; landscape: boolean };

const monsters = buildDeck();
const kids = buildChildren();
// Deux monstres de départ par joueur, jusqu'à 4 joueurs.
const starts = [0, 1, 2, 3].flatMap((p) => starters(p));

const items: Item[] = [
  ...monsters.map((c) => ({ name: c.name, html: (px: number) => monsterCard(c, { w: px }), landscape: false })),
  ...starts.map((c) => ({ name: c.name, html: (px: number) => monsterCard(c, { w: px }), landscape: false })),
  ...kids.map((k) => ({ name: `enfant ${k.name.split(',')[0]}`, html: (px: number) => childCard(k, { w: px }), landscape: true })),
];

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const app = document.getElementById('app')!;

if (new URLSearchParams(location.search).has('solo')) {
  document.body.classList.add('pnp-solo');
  app.innerHTML = items
    .map((it, i) => `<div class="pnp-one" data-file="${String(i + 1).padStart(3, '0')}-${slug(it.name)}">${it.html(it.landscape ? 1050 : 750)}</div>`)
    .join('');
} else {
  const pages: string[] = [];
  for (let i = 0; i < items.length; i += 9) {
    const slots = items
      .slice(i, i + 9)
      .map((it) =>
        it.landscape
          ? `<div class="pnp-slot"><div class="pnp-rot">${it.html(H * MM)}</div></div>`
          : `<div class="pnp-slot">${it.html(W * MM)}</div>`,
      )
      .join('');
    // Traits de coupe : dans la marge, au prolongement de chaque bord de carte.
    const marks = [0, 1, 2, 3]
      .flatMap((k) => [
        `<i class="cut v" style="left:${k * W}mm;top:-8mm"></i>`,
        `<i class="cut v" style="left:${k * W}mm;bottom:-8mm"></i>`,
        `<i class="cut h" style="top:${k * H}mm;left:-8mm"></i>`,
        `<i class="cut h" style="top:${k * H}mm;right:-8mm"></i>`,
      ])
      .join('');
    pages.push(`<section class="pnp-page"><div class="pnp-grid">${slots}${marks}</div></section>`);
  }
  app.innerHTML = pages.join('');
}
